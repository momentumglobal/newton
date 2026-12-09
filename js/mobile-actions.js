// js/mobile-actions.js — Director Mobile Actions tab: the Approvals inbox (N-597 / MOB-7)
// The DOM side of Actions. The rules are approvals-logic.js (approvalsModel, approvalsPdpDetail, approvalsOnboardingDetail), the reads and
// the one write dispatcher api-approvals.js, the copy and caps CONFIG.APPROVALS. mobile-shell-logic.js already names mobileRenderActions /
// mobileRefreshActions; each fills the container it is handed. Every render appends its own wrapper node and every late paint targets that
// node, so a paint that arrives after the container was handed to another screen finds its wrapper detached and does nothing.
// The inbox lists what Chris can sign NOW. A sign-off is two taps (Sign off, then Confirm sign-off); the write is the desktop function,
// unchanged. The Nudge section (N-598 / N-599) is added to this tab by those tasks: sections are painted from one ordered list.

let _mActState = null;   // { inputs, model, today, loadedAt, listEl, detailEl, detailId, details: Map(id -> view | { error }), confirming, busy }
let _mActLoad = null;    // the read in flight (shared by the list pane and the detail pane)
let _mActRun = 0;        // list render token: a late paint from an older render does nothing

function _mActReset() {
  _mActState = null;
  _mActLoad = null;
}

function _mActFresh() {
  return !!_mActState && (Date.now() - _mActState.loadedAt) < CONFIG.APPROVALS.STATE_MAX_MINUTES * 60000;
}

// The shared sign-off bundle, then both halves. A failed bundle rejects (the screen shows the page error with Retry).
async function _mActRead() {
  await mobileLoadBundle(CONFIG.BRIEFING.BUNDLES.signoffs);
  const inputs = await getApprovalsInputs();
  const today = localDayISO();
  return { inputs, today, model: approvalsModel({ pdp: inputs.pdp, onboarding: inputs.onboarding, today }), loadedAt: Date.now(),
    listEl: null, detailEl: null, detailId: '', details: new Map(), confirming: null, busy: false };
}

function _mActEnsure() {
  if (_mActFresh()) return Promise.resolve(_mActState);
  if (_mActLoad) return _mActLoad;
  const load = _mActRead().then(st => {
    if (_mActLoad === load) { _mActState = st; _mActLoad = null; }
    return st;
  }, e => {
    if (_mActLoad === load) _mActLoad = null;
    throw e;
  });
  _mActLoad = load;
  return load;
}

// Empties the container and appends this render's wrapper node.
function _mActWrap(container, cls) {
  const wrap = document.createElement('div');
  wrap.className = cls;
  container.innerHTML = '';
  container.appendChild(wrap);
  return wrap;
}

// The two page-level error states (one call site each, the Retry action is the same).
function _mActListError() {
  return mobilePageError(CONFIG.APPROVALS.TEXT.loadError, ['mobileApprovalsRetry']);
}

function _mActDetailError(text) {
  return mobilePageError(text, ['mobileApprovalsRetry']);
}

// The one "no longer waiting for you" state.
function _mActNotFound() {
  return mobileEmptyState(CONFIG.APPROVALS.TEXT.notFound);
}

function _mActItem(st, id) {
  let found = null;
  st.model.groups.forEach(g => g.items.forEach(i => { if (i.id === String(id)) found = i; }));
  return found;
}

// === Markup ===

const _MACT_CHEV = '<svg class="m-act-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';

function _mActQuiet(text) {
  return `<p class="m-act-empty">${escHtml(text)}</p>`;
}

function _mActFact(text) {
  return `<div class="m-act-fact">${escHtml(text)}</div>`;
}

function _mActSub(text) {
  return `<div class="m-section-header">${escHtml(text)}</div>`;
}

function _mActChip(text, dot) {
  return `<span class="m-act-chip">${dot ? `<span class="m-an-dot m-an-dot--${dot}" aria-hidden="true"></span>` : ''}${escHtml(text)}</span>`;
}

function _mActDay(iso) {
  return formatLongDay(iso) || iso || '';
}

function _mActPdpMeta(i) {
  const T = CONFIG.APPROVALS.TEXT;
  const parts = [i.label];
  parts.push(i.heldISO ? T.heldOn.replace('{date}', _mActDay(i.heldISO)) : T.heldNoDate);
  if (i.waitingDays != null) parts.push(i.waitingDays <= 0 ? T.waitingToday : (i.waitingDays === 1 ? T.waitingDay : T.waitingDays.replace('{n}', i.waitingDays)));
  return parts.filter(Boolean).join(' · ');
}

function _mActOnbMeta(i) {
  const T = CONFIG.APPROVALS.TEXT;
  if (i.dayNumber == null) return i.track ? T.onbTrack.replace('{track}', i.track) : '';
  return T.onbDay.replace('{day}', i.dayNumber).replace('{track}', i.track || '').replace(/ · $/, '');
}

function _mActRowHtml(i) {
  const T = CONFIG.APPROVALS.TEXT;
  const meta = i.kind === 'pdp' ? _mActPdpMeta(i) : _mActOnbMeta(i);
  const chips = i.kind === 'pdp'
    ? _mActChip(i.employeeSigned ? T.employeeSigned : T.employeeNotSigned, i.employeeSigned ? 'green' : 'amber')
    : i.signoffs.map(s => _mActChip(s.label, 'amber')).join('');
  return `<button class="m-act-row"${act('mobileApprovalOpen', i.id)}><span class="m-act-main">` +
    `<span class="m-act-name">${escHtml(i.personName)}${i.level ? `<span class="m-act-level">${escHtml(i.level)}</span>` : ''}</span>` +
    (meta ? `<span class="m-act-meta">${escHtml(meta)}</span>` : '') +
    `<span class="m-act-chips">${chips}</span></span>${_MACT_CHEV}</button>`;
}

function _mActGroupHtml(g) {
  const def = CONFIG.APPROVALS.GROUPS.find(x => x.key === g.key) || {};
  const T = CONFIG.APPROVALS.TEXT;
  let body;
  if (g.state === 'pending') body = _mActQuiet(T.pending);
  else if (g.state === 'unavailable') body = _mActQuiet(def.unavailable);
  else if (g.state === 'off') body = def.off ? _mActQuiet(def.off) : _mActQuiet(def.empty);
  else if (g.state === 'readonly') body = _mActQuiet(def.readonly);
  else body = g.items.length ? g.items.map(_mActRowHtml).join('') : _mActQuiet(def.empty);
  return `<div class="m-section-header">${escHtml(g.label)}${g.state === 'ok' ? ` (${g.items.length})` : ''}</div>${body}`;
}

// The sections of the tab, in order. N-598 adds the Nudge templates section (mobile-nudge.js); N-599 adds Send a nudge (mobile-nudge-send.js) above it.
const _MACT_SECTIONS = [
  { key: 'approvals', html: st => {
    const T = CONFIG.APPROVALS.TEXT;
    const empty = st.model.total === 0 && st.model.groups.every(g => g.state === 'ok');
    return `<div class="m-act-title">${escHtml(T.title)}</div>` + (empty ? _mActQuiet(T.allEmpty) : st.model.groups.map(_mActGroupHtml).join(''));
  } },
  { key: 'nudgeSend', html: () => mobileNudgeSendSectionHtml() },
  { key: 'nudgeTemplates', html: () => mobileNudgeSectionHtml() },
];

function _mActListHtml(st) {
  return _MACT_SECTIONS.map(s => s.html(st)).join('');
}

// --- Detail ---

function _mActSignControls(st, item, signoffKind, canSign) {
  const T = CONFIG.APPROVALS.TEXT;
  if (!canSign) return '';
  const key = item.kind === 'pdp' ? 'pdp' : signoffKind;
  const c = st.confirming;
  if (c && c.id === item.id && c.signoffKind === signoffKind) {
    return `<div class="m-act-confirm"><p class="m-act-note">${escHtml(CONFIG.APPROVALS.CONFIRM[key])}</p>` +
      `<button class="m-btn-primary"${act('mobileApprovalConfirm', item.id, signoffKind)}${st.busy ? ' disabled' : ''}>${escHtml(st.busy ? T.working : T.confirm)}</button>` +
      `<button class="m-btn-secondary m-act-cancel"${act('mobileApprovalCancel')}${st.busy ? ' disabled' : ''}>${escHtml(T.cancel)}</button></div>`;
  }
  return `<button class="m-btn-primary m-act-sign"${act('mobileApprovalAsk', item.id, signoffKind)}>${escHtml(CONFIG.APPROVALS.SIGN_LABELS[key])}</button>`;
}

function _mActPdpDetailHtml(st, item, view) {
  const T = CONFIG.APPROVALS.TEXT;
  const d = approvalsPdpDetail({ view, item });
  if (!d) return _mActNotFound();
  let html = `<div class="m-act-head"><div class="m-act-head-name">${escHtml(d.personName)}</div>` +
    `<div class="m-act-meta">${escHtml([d.level, d.label].filter(Boolean).join(' · '))}</div>` +
    (d.lineManagerName ? `<div class="m-act-meta">${escHtml(T.managerLine.replace('{name}', d.lineManagerName))}</div>` : '') +
    (d.heldISO ? `<div class="m-act-meta">${escHtml(T.heldLine.replace('{date}', _mActDay(d.heldISO)))}</div>` : '') +
    `<div class="m-act-meta">${escHtml(d.employeeSigned ? T.employeeYes : T.employeeNo)}</div></div>`;
  html += _mActSub(T.sections.goals) + (d.goals.items.length
    ? d.goals.items.map(g => `<div class="m-act-card"><span class="m-act-main"><span class="m-act-name">${escHtml(g.title)}</span></span></div>`).join('')
    : _mActQuiet(T.noGoals));
  if (d.goals.more) html += _mActQuiet(T.more.replace('{n}', d.goals.more));
  html += _mActSub(T.sections.actions) + (d.actions.items.length
    ? d.actions.items.map(a => `<div class="m-act-card"><span class="m-act-main"><span class="m-act-name">${escHtml(a.title)}</span>` +
      (a.dueISO ? `<span class="m-act-meta">${escHtml(T.actionDue.replace('{date}', _mActDay(a.dueISO)))}</span>` : '') + '</span></div>').join('')
    : _mActQuiet(T.noActions));
  if (d.actions.more) html += _mActQuiet(T.more.replace('{n}', d.actions.more));
  if (d.canSign && d.scored) html += _mActFact(T.scoredNote);
  html += d.canSign ? _mActSignControls(st, item, '', true) : _mActQuiet(T.reasons[d.reason]);
  return html;
}

function _mActOnbDetailHtml(st, item) {
  const T = CONFIG.APPROVALS.TEXT;
  const row = (st.inputs.onboarding && st.inputs.onboarding.rows || []).find(r => String(r.planId) === String(item.planId));
  const d = approvalsOnboardingDetail(row);
  if (!d) return _mActNotFound();
  let html = `<div class="m-act-head"><div class="m-act-head-name">${escHtml(d.personName)}</div>` +
    `<div class="m-act-meta">${escHtml(_mActOnbMeta(item))}</div>` +
    (d.lineManagerName ? `<div class="m-act-meta">${escHtml(T.managerLine.replace('{name}', d.lineManagerName))}</div>` : '') +
    (d.startDate ? `<div class="m-act-meta">${escHtml(T.startedLine.replace('{date}', _mActDay(d.startDate)))}</div>` : '') + '</div>';
  html += _mActSub(T.sections.plan) + _mActFact(T.progress.replace('{done}', d.done).replace('{total}', d.total).replace('{pct}', d.pct));
  if (d.overdue) html += _mActFact(T.overdue.replace('{n}', d.overdue));
  html += _mActSub(T.sections.signoffs);
  html += d.signoffs.map(s => {
    const state = s.signed ? (s.byName ? T.signedBy.replace('{name}', s.byName) : T.signed) : (s.canSign ? '' : T.notYours);
    return `<div class="m-act-card"><span class="m-act-main"><span class="m-act-name">${escHtml(s.label)}</span>` +
      (state ? `<span class="m-act-meta">${escHtml(state)}</span>` : '') + `</span></div>` + _mActSignControls(st, item, s.kind, s.canSign);
  }).join('');
  return html;
}

function _mActDetailHtml(st) {
  const T = CONFIG.APPROVALS.TEXT;
  const item = _mActItem(st, st.detailId);
  if (!item) return _mActNotFound();
  if (item.kind === 'onboarding') return _mActOnbDetailHtml(st, item);
  const view = st.details.get(item.id);
  if (!view) return `<div class="m-act-fact">${escHtml(T.pending)}</div>`;
  if (view.error) return _mActDetailError(T.detailError);
  return _mActPdpDetailHtml(st, item, view.view);
}

// === Painting (always from the state; a detached wrapper is skipped) ===

function _mActPaintList(st) {
  if (!st.listEl || !st.listEl.isConnected) return;
  st.listEl.innerHTML = _mActListHtml(st);
}

function _mActPaintDetail(st) {
  if (!st.detailEl || !st.detailEl.isConnected) return;
  st.detailEl.innerHTML = _mActDetailHtml(st);
}

// === Screens ===

async function mobileRenderActions(container) {
  const run = ++_mActRun;
  const wrap = _mActWrap(container, 'm-act-list');
  if (!_mActFresh()) wrap.innerHTML = mobileSkeletonBlock();
  let st;
  try {
    st = await _mActEnsure();
  } catch (e) {
    console.warn('Approvals: could not load', e && e.message);
    if (wrap.isConnected && run === _mActRun) _mActListFail(wrap);
    return;
  }
  if (!wrap.isConnected || run !== _mActRun) return;
  if (st.model.state !== 'ok') { _mActListFail(wrap); return; }
  st.listEl = wrap;
  _mActPaintList(st);
  mobileNudgeKick();
}

// The Approvals read failed: its error, then the templates section (its own read, so it still works).
function _mActListFail(wrap) {
  wrap.innerHTML = _mActListError() + mobileNudgeSendSectionHtml() + mobileNudgeSectionHtml();
  mobileNudgeKick();
}

// Pull-to-refresh: drop the read cache and the loaded state, read again.
async function mobileRefreshActions(container) {
  dropTodayCaches();
  _mActReset();
  mobileNudgeReset();
  return mobileRenderActions(container);
}

// The sign-off detail (the renderer handed to mobileOpenDetail): fills the container it is given, in the single column or the detail pane.
// A PDP item reads its meeting fresh on open; a fold / unfold repaints from the state without a read.
async function mobileApprovalDetail(container, id) {
  const wrap = _mActWrap(container, 'm-act-detail');
  wrap.innerHTML = mobileSkeletonBlock();
  let st;
  try {
    st = await _mActEnsure();
  } catch (e) {
    console.warn('Approvals: could not load', e && e.message);
    if (wrap.isConnected) wrap.innerHTML = _mActDetailError(CONFIG.APPROVALS.TEXT.detailError);
    return;
  }
  if (!wrap.isConnected) return;
  st.detailEl = wrap;
  st.detailId = String(id);
  const item = _mActItem(st, id);
  if (item && item.kind === 'pdp' && !st.details.has(item.id)) {
    st.details.set(item.id, null);
    _mActPaintDetail(st);
    try {
      st.details.set(item.id, { view: await loadApprovalPdp(item.meetingId) });
    } catch (e) {
      console.warn('Approvals: meeting read failed', e && e.message);
      st.details.set(item.id, { error: true });
    }
    if (_mActState !== st) return;
  }
  _mActPaintDetail(st);
}

// === Actions ===

function mobileApprovalOpen(id) {
  const st = _mActState;
  const item = st && st.model ? _mActItem(st, id) : null;
  mobileOpenDetail(item ? item.personName : CONFIG.APPROVALS.TEXT.itemTitle, mobileApprovalDetail, String(id));
}

// First tap: arm the confirm (no write).
function mobileApprovalAsk(id, signoffKind) {
  const st = _mActState;
  if (!st || st.busy) return;
  st.confirming = { id: String(id), signoffKind: signoffKind || '' };
  _mActPaintDetail(st);
}

function mobileApprovalCancel() {
  const st = _mActState;
  if (!st || st.busy) return;
  st.confirming = null;
  _mActPaintDetail(st);
}

// Second tap: the write. One at a time (a double tap is a no-op); the write function re-checks every rule, so a refusal ("already signed")
// is shown as it is, and the inbox is read again either way. Success returns to the list.
async function mobileApprovalConfirm(id, signoffKind) {
  const st = _mActState;
  const kind = signoffKind || '';
  if (!st || st.busy || !st.confirming || st.confirming.id !== String(id) || st.confirming.signoffKind !== kind) return;
  const item = _mActItem(st, id);
  if (!item) return;
  const T = CONFIG.APPROVALS.TEXT;
  st.busy = true;
  _mActPaintDetail(st);
  let ok = false;
  try {
    const r = await signApproval({ kind: item.kind, id: item.kind === 'pdp' ? item.meetingId : item.planId, signoffKind: kind });
    ok = true;
    mobileToast(r.warning === 'step' ? T.toasts.stepWarning : (kind === 'countersign' ? T.toasts.countersigned : T.toasts.signed));
  } catch (e) {
    console.warn('Approvals: sign-off refused', e && e.message);
    mobileToast((e && e.message) || T.toasts.failed, { type: 'error' });
  }
  _mActReset();
  ['mobileTeamStale'].forEach(n => { if (typeof window[n] === 'function') window[n](); });   // Team caches the PDP / onboarding chips
  if (ok) mobileBack(); else mobileRenderShell();
}

function mobileApprovalsRetry() {
  _mActReset();
  mobileRenderShell();
}

registerActions({ mobileApprovalOpen, mobileApprovalAsk, mobileApprovalCancel, mobileApprovalConfirm, mobileApprovalsRetry });
