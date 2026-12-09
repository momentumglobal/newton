// js/mobile-team.js — Director Mobile Team screen (N-595 / MOB-5)
// The DOM side of Team. The rules are team-logic.js (teamModel, teamPersonDetail), the reads api-team.js, the copy, caps and orders
// CONFIG.TEAM. mobile-shell-logic.js already names mobileRenderTeam / mobileRefreshTeam; each fills the container it is handed. Every render
// appends its own wrapper node and every late paint targets that node, so a paint that arrives after the container was handed to another
// screen (a tab change, a drill-down) finds its wrapper detached and does nothing. No RAG pill on a person row until N-294.

let _mTeamState = null;   // { core, model, today, loadedAt, expanded:Set, pdp, onboarding, halves, listEl, detailEl, detailId }
let _mTeamLoad = null;    // the core read in flight (shared by the list pane and the detail pane)

function _mTeamReset() {
  _mTeamState = null;
  _mTeamLoad = null;
}

// N-597: a sign-off was given in the Actions tab. Drops the loaded state (Prep shares it) so the PDP and onboarding chips read again.
function mobileTeamStale() {
  _mTeamReset();
}

function _mTeamFresh() {
  return !!_mTeamState && (Date.now() - _mTeamState.loadedAt) < CONFIG.TEAM.STATE_MAX_MINUTES * 60000;
}

// The loaded screen state: the core read plus the model built from it (PDP and onboarding pending). A failed people read is kept (model
// state 'unavailable') until Retry / refresh.
function _mTeamEnsure() {
  if (_mTeamFresh()) return Promise.resolve(_mTeamState);
  if (_mTeamLoad) return _mTeamLoad;
  const load = getTeamCore().then(core => {
    const today = localDayISO();
    const st = { core, today, model: teamModel({ core, pdp: undefined, onboarding: undefined, today }), loadedAt: Date.now(),
      expanded: new Set(), pdp: undefined, onboarding: undefined, halves: null, listEl: null, detailEl: null, detailId: '' };
    if (_mTeamLoad === load) { _mTeamState = st; _mTeamLoad = null; }
    return st;
  });
  _mTeamLoad = load;
  return load;
}

// The PDP and onboarding halves: the shared sign-off bundle, then both reads. Runs once per loaded state; a failure only blanks that chip.
function _mTeamEnsureHalves(st) {
  if (!st.halves) {
    st.halves = (async () => {
      let pdp = null, onboarding = null;
      try {
        await mobileLoadBundle(CONFIG.BRIEFING.BUNDLES.signoffs);
        [pdp, onboarding] = await Promise.all([getTeamPdp(), getTeamOnboarding()]);
      } catch (e) {
        console.warn('Team: PDP and onboarding unavailable', e && e.message);
      }
      st.pdp = pdp;
      st.onboarding = onboarding;
      st.model = teamModel({ core: st.core, pdp, onboarding, today: st.today });
    })();
  }
  return st.halves;
}

// Empties the container and appends this render's wrapper node.
function _mTeamWrap(container, cls) {
  const wrap = document.createElement('div');
  wrap.className = cls;
  container.innerHTML = '';
  container.appendChild(wrap);
  return wrap;
}

// === Markup ===

const _MTEAM_CHEV = '<svg class="m-team-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';

// A chip: a dot (optional, repeats the words) and the words. `text` is plain; escaped here.
function _mTeamChipHtml(text, dot) {
  return `<span class="m-team-chip">${dot ? `<span class="m-an-dot m-an-dot--${dot}" aria-hidden="true"></span>` : ''}${escHtml(text)}</span>`;
}

function _mTeamPdpChip(p) {
  const T = CONFIG.TEAM.TEXT;
  if (p.state === 'pending') return _mTeamChipHtml('PDP · ' + T.pending, '');
  if (p.state === 'unavailable') return _mTeamChipHtml('PDP ' + T.unavailable, '');
  if (p.state === 'none') return p.off ? '' : _mTeamChipHtml(CONFIG.TEAM.PDP_CHIPS.none.text, CONFIG.TEAM.PDP_CHIPS.none.dot);
  const c = CONFIG.TEAM.PDP_CHIPS[p.attention] || CONFIG.TEAM.PDP_CHIPS.none;   // pdpAttention already ranks overdue, sign, prep, due
  return _mTeamChipHtml(c.text, c.dot);
}

function _mTeamOnbChip(o) {
  const T = CONFIG.TEAM.TEXT;
  if (o.state === 'pending') return _mTeamChipHtml('Onboarding · ' + T.pending, '');
  if (o.state === 'unavailable') return _mTeamChipHtml('Onboarding ' + T.unavailable, '');
  if (o.state === 'none') return '';
  let text = T.onbDay.replace('{day}', o.dayNumber == null ? '—' : o.dayNumber).replace('{pct}', o.pct);
  if (o.overdue) text += ' · ' + T.onbOverdue.replace('{n}', o.overdue);
  if (o.awaitsSignoff) text += ' · ' + T.onbSign;
  return _mTeamChipHtml(text, o.overdue ? 'red' : (o.awaitsSignoff ? 'amber' : 'green'));
}

function _mTeamRolesText(r) {
  const T = CONFIG.TEAM.TEXT;
  if (r.state !== 'ok') return T.rolesUnavailable;
  return r.health.total ? T.rolesCounts.replace('{open}', r.health.total).replace('{flagged}', r.health.flagged) : T.rolesNone;
}

function _mTeamScorecardLine(s, periodLabel) {
  const T = CONFIG.TEAM.TEXT;
  if (s.state === 'na') return T.scorecardNa;
  if (s.state === 'none') return T.scorecardNone;
  if (s.state === 'unavailable') return T.scorecardUnavailable;
  return periodLabel + ': ' + (s.headline.length ? s.headline.join(' · ') : T.scorecardNone);
}

function _mTeamRowHtml(r, periodLabel) {
  const chips = [_mTeamPdpChip(r.pdp), _mTeamOnbChip(r.onboarding)].join('');
  return `<button class="m-team-row"${act('mobileTeamPersonOpen', r.personId)}><span class="m-team-main">` +
    `<span class="m-team-title">${escHtml(r.name)}<span class="m-team-level">${escHtml(r.level)}</span></span>` +
    `<span class="m-team-meta">${escHtml(_mTeamScorecardLine(r.scorecard, periodLabel))}</span>` +
    `<span class="m-team-meta">${escHtml(_mTeamRolesText(r.roles))}</span>` +
    (chips ? `<span class="m-team-chips">${chips}</span>` : '') + `</span>${_MTEAM_CHEV}</button>`;
}

function _mTeamMoreHtml(key, total) {
  return `<button class="m-btn-secondary m-team-more"${act('mobileTeamMore', key)}>${escHtml(CONFIG.TEAM.TEXT.showAll.replace('{n}', String(total)))}</button>`;
}

function _mTeamQuiet(text) {
  return `<p class="m-team-empty">${escHtml(text)}</p>`;
}

// The rows of a capped list: all of them once expanded, else the first `cap`, then a Show all button.
function _mTeamCapped(st, key, rows, cap, rowFn) {
  const shown = st.expanded.has(key) ? rows : rows.slice(0, cap);
  return shown.map(rowFn).join('') + (rows.length > shown.length ? _mTeamMoreHtml(key, rows.length) : '');
}

function _mTeamListHtml(st) {
  const m = st.model;
  return m.groups.map(g => `<div class="m-section-header">${escHtml(g.label)} (${g.rows.length})</div>` + (g.rows.length
    ? _mTeamCapped(st, g.key, g.rows, CONFIG.TEAM.CAPS.GROUP_ROWS, r => _mTeamRowHtml(r, m.periodLabel))
    : _mTeamQuiet(g.empty))).join('');
}

function _mTeamSub(text) {
  return `<div class="m-section-header">${escHtml(text)}</div>`;
}

function _mTeamFact(text) {
  return `<div class="m-team-fact">${escHtml(text)}</div>`;
}

function _mTeamMetricHtml(m) {
  const T = CONFIG.TEAM.TEXT;
  const key = Object.prototype.hasOwnProperty.call(T.rag, m.rag) ? m.rag : 'grey';
  const rag = m.informational ? '' : `<span class="m-team-meta"><span class="m-an-dot m-an-dot--${key}" aria-hidden="true"></span>${escHtml(T.rag[key])}</span>`;
  return `<div class="m-team-card"><span class="m-team-main"><span class="m-team-title">${escHtml(m.label)}</span>` +
    `<span class="m-team-meta">${escHtml(teamMetricText(m))}</span>${rag}</span></div>`;
}

function _mTeamScorecardSection(d) {
  const T = CONFIG.TEAM.TEXT;
  const s = d.scorecard;
  if (s.state === 'ok') return s.metrics.map(_mTeamMetricHtml).join('');
  if (s.state === 'na') return _mTeamQuiet(T.scorecardNaNote);
  if (s.state === 'none') return _mTeamQuiet(T.scorecardNone);
  return _mTeamQuiet(T.scorecardUnavailable);
}

function _mTeamPdpSection(d) {
  const T = CONFIG.TEAM.TEXT;
  const p = d.pdp;
  if (p.state === 'pending') return _mTeamQuiet(T.pending);
  if (p.state === 'unavailable') return _mTeamQuiet('PDP ' + T.unavailable);
  if (p.state === 'none') return _mTeamQuiet(p.off ? T.pdpOff : T.noPdp);
  const s = p.summary;
  let html = _mTeamFact(T.pdpCounts.replace('{done}', s.done).replace('{total}', s.total).replace('{overdue}', s.overdue).replace('{due}', s.due));
  if (p.toSign) html += _mTeamFact(T.pdpToSign);
  if (p.next) html += _mTeamFact(T.pdpNext.replace('{label}', p.next.label).replace('{due}', p.next.due || '—'));
  return html;
}

function _mTeamOnbSection(d) {
  const T = CONFIG.TEAM.TEXT;
  const o = d.onboarding;
  if (o.state === 'pending') return _mTeamQuiet(T.pending);
  if (o.state === 'unavailable') return _mTeamQuiet('Onboarding ' + T.unavailable);
  if (o.state === 'none') return _mTeamQuiet(T.noOnboarding);
  let html = _mTeamFact(T.onbDay.replace('{day}', o.dayNumber == null ? '—' : o.dayNumber).replace('{pct}', o.pct));
  html += _mTeamFact(T.onbProgress.replace('{done}', o.done).replace('{total}', o.total).replace('{overdue}', o.overdue));
  if (o.next) html += _mTeamFact(T.onbNext.replace('{label}', o.next.label).replace('{due}', o.next.due || '—'));
  html += o.signoff.filter(s => s.key === 'day30lm' || (o.show && o.show[s.key === 'csd' ? 'countersign' : s.key])).map(s => _mTeamFact(s.label + ': ' + (s.signed ? T.signedBy : T.notSigned))).join('');
  if (o.awaitsSignoff) html += _mTeamFact(T.onbSign);
  return html;
}

function _mTeamRoleRow(r) {
  return `<div class="m-team-card"><span class="m-team-main"><span class="m-team-title">${escHtml(r.label)}</span>` +
    (r.project ? `<span class="m-team-meta">${escHtml(r.project)}</span>` : '') +
    (r.reasons.length ? `<span class="m-team-meta">${escHtml(r.reasons.join(' · '))}</span>` : '') + '</span></div>';
}

function _mTeamRolesSection(st, d) {
  const T = CONFIG.TEAM.TEXT;
  if (d.rolesHealth === null) return _mTeamQuiet(T.rolesUnavailable);
  if (!d.roles.length) return _mTeamQuiet(T.noRoles);
  return _mTeamFact(T.rolesCounts.replace('{open}', d.rolesHealth.total).replace('{flagged}', d.rolesHealth.flagged)) +
    _mTeamCapped(st, 'drill:roles', d.roles, CONFIG.TEAM.CAPS.DRILL_ROLES, _mTeamRoleRow);
}

function _mTeamDetailHtml(st) {
  const T = CONFIG.TEAM.TEXT;
  const d = teamPersonDetail(st.model, st.core, st.detailId, st.today);
  if (!d) return mobileEmptyState(T.notFound);
  const g = CONFIG.TEAM.GROUPS.find(x => x.key === d.group);
  let html = `<div class="m-team-head"><div class="m-team-head-name">${escHtml(d.name)}</div>` +
    `<div class="m-team-meta">${escHtml(d.level + (g ? ' · ' + g.label : ''))}</div>` +
    (d.lmName ? `<div class="m-team-meta">${escHtml(T.managerLine.replace('{name}', d.lmName))}</div>` : '') +
    (d.startDate ? `<div class="m-team-meta">${escHtml(T.startedLine.replace('{date}', d.startDate))}</div>` : '') +
    `<button class="m-btn-secondary m-team-more"${act('mobilePrepOpen', 'oneToOne', d.personId)}>${escHtml(CONFIG.PREP.TEXT.openFromTeam)}</button>` +
    `<button class="m-btn-secondary m-team-more"${act('mobileNudgeStart', d.personId)}>${escHtml(CONFIG.NUDGE.TEXT.openFromTeam)}</button></div>`;
  html += _mTeamSub(T.sections.scorecard) + _mTeamScorecardSection(d);
  html += _mTeamSub(T.sections.pdp) + _mTeamPdpSection(d);
  html += _mTeamSub(T.sections.onboarding) + _mTeamOnbSection(d);
  html += _mTeamSub(T.sections.roles) + _mTeamRolesSection(st, d);
  return html;
}

// === Painting (always from the state; a detached wrapper is skipped) ===

function _mTeamPaintList(st) {
  if (!st.listEl || !st.listEl.isConnected) return;
  st.listEl.innerHTML = _mTeamListHtml(st);
}

function _mTeamPaintDetail(st) {
  if (!st.detailEl || !st.detailEl.isConnected) return;
  st.detailEl.innerHTML = _mTeamDetailHtml(st);
}

function _mTeamPaintAll(st) {
  _mTeamPaintList(st);
  _mTeamPaintDetail(st);
}

// === Screens ===

async function mobileRenderTeam(container) {
  const wrap = _mTeamWrap(container, 'm-team-list');
  if (!_mTeamFresh()) wrap.innerHTML = mobileSkeletonBlock();
  const st = await _mTeamEnsure();
  if (!wrap.isConnected) return;
  if (st.model.state !== 'ok') { wrap.innerHTML = mobilePageError(CONFIG.TEAM.TEXT.loadError, ['mobileTeamRetry']); return; }
  st.listEl = wrap;
  _mTeamPaintList(st);
  if (!st.halves) _mTeamEnsureHalves(st).then(() => _mTeamPaintAll(st));
}

// Pull-to-refresh: drop the read cache and the loaded state, read again.
async function mobileRefreshTeam(container) {
  dropTodayCaches();
  _mTeamReset();
  return mobileRenderTeam(container);
}

// The person detail (the renderer handed to mobileOpenDetail): fills the container it is given, in the single column or the detail pane.
async function mobileTeamPerson(container, personId) {
  const wrap = _mTeamWrap(container, 'm-team-detail');
  wrap.innerHTML = mobileSkeletonBlock();
  const st = await _mTeamEnsure();
  if (!wrap.isConnected) return;
  if (st.model.state !== 'ok') { wrap.innerHTML = mobilePageError(CONFIG.TEAM.TEXT.loadError, ['mobileTeamRetry']); return; }
  st.detailEl = wrap;
  st.detailId = String(personId);
  _mTeamPaintDetail(st);
  if (!st.halves) _mTeamEnsureHalves(st).then(() => _mTeamPaintAll(st));
}

// === Actions ===

function mobileTeamPersonOpen(personId) {
  const st = _mTeamState;
  let name = '';
  if (st && st.model) st.model.groups.forEach(g => g.rows.forEach(r => { if (r.personId === String(personId)) name = r.name; }));
  mobileOpenDetail(name || CONFIG.TEAM.TEXT.personTitle, mobileTeamPerson, String(personId));
}

// Show all on a capped list; repaints in place so the scroll position stays.
function mobileTeamMore(key) {
  const st = _mTeamState;
  if (!st) return;
  st.expanded.add(String(key));
  _mTeamPaintAll(st);
}

function mobileTeamRetry() {
  _mTeamReset();
  mobileRenderShell();
}

registerActions({ mobileTeamPersonOpen, mobileTeamMore, mobileTeamRetry });
