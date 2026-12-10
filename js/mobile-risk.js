// js/mobile-risk.js — Director Mobile Risk screen (N-594 / MOB-4)
// The DOM side of Risk. The rules are risk-logic.js (riskModel, riskProjectDetail, riskRejectionStrip, riskProjectStrip), the reads
// api-risk.js, the copy, caps and orders CONFIG.RISK. mobile-shell-logic.js already names mobileRenderRisk / mobileRefreshRisk; each fills
// the container it is handed. Every render appends its own wrapper node and every late paint targets that node, so a paint that arrives
// after the container was handed to another screen (a tab change, a drill-down) finds its wrapper detached and does nothing.

let _mRiskState = null;   // { core, model, loadedAt, expanded:Set, rejection, rej, rejLoad, listEl, detailEl, detailId }
let _mRiskLoad = null;    // the core read in flight (shared by the list pane and the detail pane)
let _mRiskFocus = '';     // a section key Today asked for; consumed by the next list paint

function _mRiskReset() {
  _mRiskState = null;
  _mRiskLoad = null;
}

function _mRiskFresh() {
  return !!_mRiskState && (Date.now() - _mRiskState.loadedAt) < CONFIG.RISK.STATE_MAX_MINUTES * 60000;
}

// The loaded screen state: the portfolio read plus the model built from it. A failed read is kept (model null) until Retry / refresh.
function _mRiskEnsure() {
  if (_mRiskFresh()) return Promise.resolve(_mRiskState);
  if (_mRiskLoad) return _mRiskLoad;
  const load = getRiskCore(getCurrentUser().email).then(core => {
    const st = { core, model: core === null ? null : riskModel({ core, today: localDayISO() }), loadedAt: Date.now(),
      expanded: new Set(), rejection: undefined, rej: null, rejLoad: null, listEl: null, detailEl: null, detailId: '' };
    if (_mRiskLoad === load) { _mRiskState = st; _mRiskLoad = null; }
    return st;
  });
  _mRiskLoad = load;
  return load;
}

// The rejection insight: bundle, then the summary. Runs once per loaded state; a failure only blanks the strip.
function _mRiskEnsureRejection(st) {
  if (!st.rejLoad) {
    st.rejLoad = (async () => {
      let data = null;
      try {
        await mobileLoadBundle(CONFIG.RISK.BUNDLES.rejection);
        data = await getRiskRejection(getCurrentUser().email);
      } catch (e) {
        console.warn('Risk: rejection insight unavailable', e && e.message);
      }
      st.rej = data;
      st.rejection = data ? 'ok' : 'unavailable';
    })();
  }
  return st.rejLoad;
}

// Empties the container and appends this render's wrapper node.
function _mRiskWrap(container, cls) {
  const wrap = document.createElement('div');
  wrap.className = cls;
  container.innerHTML = '';
  container.appendChild(wrap);
  return wrap;
}

function _mRiskSectionDef(key) {
  return CONFIG.RISK.SECTIONS.find(s => s.key === key);
}

// === Markup ===

const _MRISK_CHEV = '<svg class="m-risk-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';

// A RAG as a dot plus its words, never colour alone.
function _mRiskRagHtml(rag, prefix) {
  const key = Object.prototype.hasOwnProperty.call(CONFIG.RISK.TEXT.rag, rag) ? rag : 'grey';
  return `<span class="m-risk-rag"><span class="m-an-dot m-an-dot--${key}" aria-hidden="true"></span>${prefix ? escHtml(prefix) + ': ' : ''}${escHtml(CONFIG.RISK.TEXT.rag[key])}</span>`;
}

// One row: a button into the project when it has an id, else a plain block. `lines` are already-escaped HTML.
function _mRiskRowHtml(title, lines, projectId) {
  const body = `<span class="m-risk-main"><span class="m-risk-title">${escHtml(title)}</span>` +
    lines.map(l => `<span class="m-risk-meta">${l}</span>`).join('') + '</span>';
  if (projectId) return `<button class="m-risk-row"${act('mobileRiskProjectOpen', String(projectId))}>${body}${_MRISK_CHEV}</button>`;
  return `<div class="m-risk-row m-risk-row--static">${body}</div>`;
}

function _mRiskMoreHtml(key, total) {
  return `<button class="m-btn-secondary m-risk-more"${act('mobileRiskMore', key)}>${escHtml(CONFIG.RISK.TEXT.showAll.replace('{n}', String(total)))}</button>`;
}

// The rows of a capped list: all of them once expanded, else the first `cap`, then a Show all button.
function _mRiskCapped(st, key, rows, cap, rowFn) {
  const shown = st.expanded.has(key) ? rows : rows.slice(0, cap);
  return shown.map(rowFn).join('') + (rows.length > shown.length ? _mRiskMoreHtml(key, rows.length) : '');
}

function _mRiskSlaRowHtml(r) {
  return _mRiskRowHtml(r.title, [escHtml(r.project + ' · ' + r.metricLabel), escHtml(r.status)], r.projectId);
}

function _mRiskFlagRowHtml(r) {
  return _mRiskRowHtml(r.title, [escHtml(r.project), escHtml(r.reasons.join(' · '))], r.projectId);
}

function _mRiskCardHtml(c) {
  const T = CONFIG.RISK.TEXT;
  const counts = c.open ? T.cardCounts.replace('{open}', c.open).replace('{flagged}', c.flagged).replace('{behind}', c.behind) : T.noOpenRoles;
  const sla = _mRiskRagHtml(c.slaRag, T.cardSla) + (c.ongoingBreaches ? ' · ' + escHtml(T.cardOngoing.replace('{n}', c.ongoingBreaches)) : '');
  const html = _mRiskRowHtml(c.name, [escHtml(counts), _mRiskRagHtml(c.healthRag, T.cardHealth) + ' · ' + sla], c.projectId);
  return c.quiet ? html.replace('class="m-risk-row', 'class="m-risk-row m-risk-row--quiet') : html;
}

function _mRiskHeaderHtml(key, count) {
  const def = _mRiskSectionDef(key);
  return `<div class="m-section-header" data-risk-sec="${key}">${escHtml(def.label)}${count === null ? '' : ' (' + count + ')'}</div>`;
}

function _mRiskQuiet(text) {
  return `<p class="m-risk-empty">${escHtml(text)}</p>`;
}

// A list section: header with count, rows (capped), or its quiet empty / unavailable line.
function _mRiskListSectionHtml(st, key, rowFn) {
  const def = _mRiskSectionDef(key);
  const sec = st.model[key];
  if (sec.state !== 'ok') return _mRiskHeaderHtml(key, null) + _mRiskQuiet(def.unavailable);
  return _mRiskHeaderHtml(key, sec.count) + (sec.rows.length
    ? _mRiskCapped(st, key, sec.rows, CONFIG.RISK.CAPS.SECTION_ROWS, rowFn)
    : _mRiskQuiet(def.empty));
}

// The portfolio rejection strip.
function _mRiskStripHtml(st) {
  const def = _mRiskSectionDef('rejections');
  const T = CONFIG.RISK.TEXT;
  const head = _mRiskHeaderHtml('rejections', null);
  if (st.rejection === undefined) return head + _mRiskQuiet(def.pending);
  if (st.rejection !== 'ok') return head + _mRiskQuiet(def.unavailable);
  const s = riskRejectionStrip({ summary: st.rej.summary, projects: st.rej.projects, includeFigures: st.rej.includeFigures,
    benchmarkUnavailable: st.rej.benchmarkUnavailable });
  if (s.empty) return head + _mRiskQuiet(def.empty);
  let html = `<div class="m-risk-strip"><div class="m-risk-strip-head">${escHtml(s.headline)}</div>`;
  if (s.notEnough) html += _mRiskQuiet(s.notEnough);
  if (s.topReason) html += `<div class="m-risk-fact">${escHtml(s.topReason)}</div>`;
  if (s.benchmarkUnavailable && s.claim) html += `<div class="m-risk-fact m-risk-fact--muted">${escHtml(T.stripNoBenchmark)}</div>`;
  html += '</div>';
  const known = new Set(st.model.projects.rows.map(c => c.projectId));
  html += s.topProjects.map(p => _mRiskRowHtml(p.label,
    [escHtml((p.n === 1 ? T.stripProjectOne : T.stripProjectMany).replace('{n}', p.n) + (p.reason ? ' · ' + p.reason : ''))]
      .concat(p.gap ? [escHtml(p.gap + (p.figures ? ' (' + p.figures + ')' : ''))] : []),
    p.projectId && known.has(p.projectId) ? p.projectId : null)).join('');
  return head + html;
}

function _mRiskListHtml(st) {
  return _mRiskStripHtml(st) +
    _mRiskListSectionHtml(st, 'sla', _mRiskSlaRowHtml) +
    _mRiskListSectionHtml(st, 'flagged', _mRiskFlagRowHtml) +
    _mRiskListSectionHtml(st, 'projects', _mRiskCardHtml);
}

function _mRiskMetricHtml(m) {
  const T = CONFIG.RISK.TEXT;
  const target = m.hasTarget ? 'Target ' + m.target : 'Target not set';
  const attain = m.rated ? m.pct + '% ' : '';
  const lines = [escHtml(target + (m.counts ? ' · ' + m.counts : ''))];
  if (m.rated) lines.push(_mRiskRagHtml(m.rag, attain.trim()) + (m.ongoing ? ' · ' + escHtml(T.metricOngoing.replace('{n}', m.ongoing)) : ''));
  else if (m.ongoing) lines.push(escHtml(T.metricOngoing.replace('{n}', m.ongoing)));
  return `<div class="m-risk-row m-risk-row--static"><span class="m-risk-main"><span class="m-risk-title">${escHtml(m.label)}</span>` +
    lines.map(l => `<span class="m-risk-meta">${l}</span>`).join('') + '</span></div>';
}

function _mRiskDetailSub(text) {
  return `<div class="m-section-header">${escHtml(text)}</div>`;
}

function _mRiskDetailHtml(st) {
  const T = CONFIG.RISK.TEXT;
  const d = riskProjectDetail(st.model, st.core, st.detailId, st.model.asOf);
  if (!d) return mobileEmptyState(T.notFound);
  const c = d.card;
  const counts = c.open ? T.cardCounts.replace('{open}', c.open).replace('{flagged}', c.flagged).replace('{behind}', c.behind) : T.noOpenRoles;
  let html = `<div class="m-risk-head"><div class="m-risk-head-name">${escHtml(d.name)}</div>` +
    `<div class="m-risk-meta">${escHtml(counts)}</div>` +
    `<div class="m-risk-meta">${_mRiskRagHtml(c.healthRag, T.cardHealth)} · ${_mRiskRagHtml(d.slaRag, T.cardSla)}</div>` +
    `<button class="m-btn-secondary m-team-more"${act('mobilePrepOpen', 'project', d.projectId)}>${escHtml(CONFIG.PREP.TEXT.openFromRisk)}</button></div>`;
  html += _mRiskDetailSub(T.detailSla);
  html += d.hasTargets ? d.metrics.map(_mRiskMetricHtml).join('') : _mRiskQuiet(T.slaNoTargets);
  if (d.gapNotes && d.gapNotes.length) html += d.gapNotes.map(n => _mRiskQuiet(n)).join('');
  html += _mRiskDetailSub(T.detailBreaches);
  html += d.breachRows.length
    ? _mRiskCapped(st, 'drill:breaches', d.breachRows, CONFIG.RISK.CAPS.DRILL_BREACHES,
      r => _mRiskRowHtml(r.title, [escHtml(r.metricLabel), escHtml(r.status)], null))
    : _mRiskQuiet(T.noBreaches);
  html += _mRiskDetailSub(T.detailFlagged);
  html += d.flaggedRows.length
    ? _mRiskCapped(st, 'drill:flagged', d.flaggedRows, CONFIG.RISK.CAPS.DRILL_ROLES,
      r => _mRiskRowHtml(r.title, [escHtml(r.reasons.join(' · '))], null))
    : _mRiskQuiet(_mRiskSectionDef('flagged').empty);
  html += _mRiskDetailSub(T.detailRejections);
  if (st.rejection === undefined) html += _mRiskQuiet(_mRiskSectionDef('rejections').pending);
  else if (st.rejection !== 'ok') html += _mRiskQuiet(_mRiskSectionDef('rejections').unavailable);
  else {
    const s = riskProjectStrip({ summary: st.rej.summary, projectId: st.detailId, includeFigures: st.rej.includeFigures,
      benchmarkUnavailable: st.rej.benchmarkUnavailable });
    if (s.empty) html += _mRiskQuiet(_mRiskSectionDef('rejections').empty);
    else if (s.notEnough) html += _mRiskQuiet(s.notEnough);
    else html += `<div class="m-risk-strip">${s.lines.map(l => `<div class="m-risk-fact">${escHtml(l)}</div>`).join('')}</div>`;
  }
  return html;
}

// === Painting (always from the state; a detached wrapper is skipped) ===

function _mRiskPaintList(st) {
  if (!st.listEl || !st.listEl.isConnected) return;
  st.listEl.innerHTML = _mRiskListHtml(st);
}

function _mRiskPaintDetail(st) {
  if (!st.detailEl || !st.detailEl.isConnected) return;
  st.detailEl.innerHTML = _mRiskDetailHtml(st);
}

function _mRiskPaintAll(st) {
  _mRiskPaintList(st);
  _mRiskPaintDetail(st);
}

// Today asked for a section: bring its header to the top once, then forget it.
function _mRiskScrollToFocus(wrap) {
  const key = _mRiskFocus;
  _mRiskFocus = '';
  if (!/^[a-z]+$/.test(key)) return;
  const el = wrap.querySelector('[data-risk-sec="' + key + '"]');
  if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' });
}

// === Screens ===

async function mobileRenderRisk(container) {
  const wrap = _mRiskWrap(container, 'm-risk-list');
  if (!_mRiskFresh()) wrap.innerHTML = mobileSkeletonBlock();
  const st = await _mRiskEnsure();
  if (!wrap.isConnected) return;
  if (!st.model) { wrap.innerHTML = mobilePageError(CONFIG.RISK.TEXT.loadError, ['mobileRiskRetry']); return; }
  st.listEl = wrap;
  _mRiskPaintList(st);
  _mRiskScrollToFocus(wrap);
  if (st.rejection === undefined) _mRiskEnsureRejection(st).then(() => _mRiskPaintAll(st));
}

// Pull-to-refresh: drop the read cache and the loaded state, read again.
async function mobileRefreshRisk(container) {
  dropTodayCaches();
  _mRiskReset();
  return mobileRenderRisk(container);
}

// The project detail (the renderer handed to mobileOpenDetail): fills the container it is given, in the single column or the detail pane.
async function mobileRiskProject(container, projectId) {
  const wrap = _mRiskWrap(container, 'm-risk-detail');
  wrap.innerHTML = mobileSkeletonBlock();
  const st = await _mRiskEnsure();
  if (!wrap.isConnected) return;
  if (!st.model) { wrap.innerHTML = mobilePageError(CONFIG.RISK.TEXT.loadError, ['mobileRiskRetry']); return; }
  st.detailEl = wrap;
  st.detailId = String(projectId);
  _mRiskPaintDetail(st);
  if (st.rejection === undefined) _mRiskEnsureRejection(st).then(() => _mRiskPaintAll(st));
}

// Today's entry: optionally a section to land on and optionally one project to open.
async function mobileRiskOpen(focus, projectId) {
  _mRiskFocus = focus || '';
  let name = '';
  if (projectId) {
    try {
      const p = (await getProjects(false)).find(x => String(x.id) === String(projectId));
      name = p ? (p.CustomerName || p.Title || '') : '';
    } catch (e) { /* the title falls back to the generic one */ }
  }
  mobileNav('risk');
  if (projectId) mobileOpenDetail(name || CONFIG.RISK.TEXT.projectTitle, mobileRiskProject, String(projectId));
}

// === Actions ===

function mobileRiskProjectOpen(projectId) {
  const st = _mRiskState;
  const card = st && st.model ? st.model.projects.rows.find(c => c.projectId === String(projectId)) : null;
  mobileOpenDetail(card ? card.name : CONFIG.RISK.TEXT.projectTitle, mobileRiskProject, String(projectId));
}

// Show all on a capped list; repaints in place so the scroll position stays.
function mobileRiskMore(key) {
  const st = _mRiskState;
  if (!st) return;
  st.expanded.add(String(key));
  _mRiskPaintAll(st);
}

function mobileRiskRetry() {
  _mRiskReset();
  mobileRenderShell();
}

registerActions({ mobileRiskProjectOpen, mobileRiskMore, mobileRiskRetry });
