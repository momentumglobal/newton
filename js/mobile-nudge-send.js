// js/mobile-nudge-send.js — Director Mobile Actions tab: Send a nudge as a Teams message (N-599 / MOB-9)
// The DOM side of sending. The rules are nudge-logic.js (nudgeContext, nudgePickList, nudgeHtml, nudgeGuard, nudgeIntentValid), the reads and
// the one send api-nudge.js (sendNudge), the Teams sign-in nudge-auth.js, the copy CONFIG.NUDGE.TEXT. Loaded on mobile.html only, after
// mobile-team.js (it shares Team's loaded roster: _mTeamEnsure, _mTeamEnsureHalves) and mobile-nudge.js, before mobile-actions.js, which
// lists this section above Nudge templates (_MACT_SECTIONS). Flow, one pushed detail per step so Back walks one step:
//   person list -> template list for that person -> preview (the exact message) -> Send -> result.
// The Nudge button on a Team person opens the template list for that person. The recipient is only ever read from the loaded Team roster
// by id, never from a screen value. Every late paint targets a node found at paint time and does nothing when it is gone. The one consent
// redirect keeps person + template ids (no email, no text) in sessionStorage; coming back reopens the preview and never sends by itself.

let _mNsView = null;   // the open preview: { personId, templateId, row, text, today, wrap, busy, result, guardAt, logDenied }

function _mNsT(key, vals) {
  return nudgeFormatText(CONFIG.NUDGE.TEXT[key], vals);
}

const _MNS_CHEV = '<svg class="m-act-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';

function _mNsWrap(container, cls) {
  const wrap = document.createElement('div');
  wrap.className = cls;
  container.innerHTML = '';
  container.appendChild(wrap);
  return wrap;
}

// === The section in the Actions list ===

function mobileNudgeSendSectionHtml() {
  return `<div class="m-nudge-send-section"><div class="m-section-header">${escHtml(_mNsT('sendTitle'))}</div>` +
    `<p class="m-act-empty">${escHtml(_mNsT('sendIntro'))}</p>` +
    `<button class="m-btn-primary m-nudge-send-start"${act('mobileNudgeStart')}>${escHtml(_mNsT('sendStart'))}</button></div>`;
}

// === The roster and what a nudge to one person needs ===

// Team's loaded state with the PDP and onboarding halves (the template fills need them). Resolves the state, or null when people could
// not be read.
async function _mNsRoster() {
  const st = await _mTeamEnsure();
  if (!st.model || st.model.state !== 'ok') return null;
  await _mTeamEnsureHalves(st);
  return st;
}

function _mNsRow(st, personId) {
  let hit = null;
  st.model.groups.forEach(g => g.rows.forEach(r => { if (r.personId === String(personId)) hit = r; }));
  return hit;
}

// One person: their roster row, the active templates filled for them (blocked ones say why). -> { row, today, list } or { error }.
// Never throws: anything unexpected becomes { error } so the screen ends on its Retry error, not on the loading skeleton.
async function _mNsPrepare(personId) {
  try {
    const st = await _mNsRoster();
    if (!st) return { error: _mNsT('peopleError') };
    const row = _mNsRow(st, personId);
    if (!row) return { error: _mNsT('notFound') };
    let templates;
    try { templates = await getNudgeTemplates(); } catch (e) { return { error: (e && e.message) || CONFIG.NUDGE.TEXT.loadError }; }
    const today = localDayISO();
    const missing = row.group === 'tp' ? await getNudgeMissing(row.email, nudgeWeek(today)) : null;
    const ctx = nudgeContext({ row, sender: getCurrentUser(), missing, today });
    return { row, today, list: nudgePickList({ templates, ctx }) };
  } catch (e) {
    console.warn('Nudge: could not prepare the message', e && e.message);
    return { error: _mNsT('prepareError') };
  }
}

// === Step 1: the person list ===

async function mobileNudgePeople(container) {
  const wrap = _mNsWrap(container, 'm-nudge-send-people');
  wrap.innerHTML = mobileSkeletonBlock();
  let st = null;
  try { st = await _mTeamEnsure(); } catch (e) { console.warn('Nudge: people could not load', e && e.message); }
  if (!wrap.isConnected) return;
  if (!st || !st.model || st.model.state !== 'ok') { wrap.innerHTML = mobilePageError(_mNsT('peopleError'), ['mobileNudgeSendRetry']); return; }
  const groups = st.model.groups.filter(g => g.rows.length);
  if (!groups.length) { wrap.innerHTML = mobileEmptyState(_mNsT('noPeople')); return; }
  wrap.innerHTML = groups.map(g => `<div class="m-section-header">${escHtml(g.label)} (${g.rows.length})</div>` +
    g.rows.map(r => `<button class="m-act-row"${act('mobileNudgePerson', r.personId)}><span class="m-act-main">` +
      `<span class="m-act-name">${escHtml(r.name)}</span><span class="m-act-meta">${escHtml(r.level)}</span></span>${_MNS_CHEV}</button>`).join('')).join('');
}

// === Step 2: the templates for one person ===

async function mobileNudgeTemplates(container, personId) {
  const wrap = _mNsWrap(container, 'm-nudge-send-templates');
  wrap.innerHTML = mobileSkeletonBlock();
  const p = await _mNsPrepare(personId);
  if (!wrap.isConnected) return;
  if (p.error) { wrap.innerHTML = mobilePageError(p.error, ['mobileNudgeSendRetry']); return; }
  const head = `<div class="m-act-head"><div class="m-act-head-name">${escHtml(p.row.name)}</div><div class="m-act-meta">${escHtml(p.row.level)}</div></div>`;
  if (!p.list.length) { wrap.innerHTML = head + `<p class="m-act-empty">${escHtml(_mNsT('noActive'))}</p>`; return; }
  wrap.innerHTML = head + p.list.map(t => {
    const body = `<span class="m-act-main"><span class="m-act-name">${escHtml(t.name)}</span>` +
      (t.blocked.length ? `<span class="m-act-meta">${escHtml(_mNsT('cantFill', { list: t.blockedLabels.join(', ') }))}</span>` : '') + '</span>';
    return t.blocked.length ? `<div class="m-act-row m-nudge-off">${body}</div>`
      : `<button class="m-act-row"${act('mobileNudgeTemplate', String(personId), t.id)}>${body}${_MNS_CHEV}</button>`;
  }).join('');
}

// === Step 3: the preview, Send and the result ===

function _mNsNode(sel) {
  const v = _mNsView;
  return v && v.wrap && v.wrap.isConnected ? v.wrap.querySelector(sel) : null;
}

// The controls under the message, from the view state alone.
function _mNsActionsHtml() {
  const v = _mNsView, T = CONFIG.NUDGE.TEXT, r = v.result;
  const back = `<button class="m-btn-secondary m-act-cancel"${act('mobileNudgeDone')}>${escHtml(T.done)}</button>`;
  if (r && r.state === 'sent') {
    return `<p class="m-act-note m-nudge-send-ok">${escHtml(_mNsT('sentLine', { name: v.row.name, time: nudgeClock(r.at) }))}</p>` +
      (r.logWarn ? `<p class="m-act-note">${escHtml(T.sentLogWarn)}</p>` : '') + back;
  }
  if (r && r.state === 'unknown') return `<p class="m-act-note m-nudge-send-warn">${escHtml(r.text)}</p>` + back;
  if (r && r.state === 'connect') {
    return `<div class="m-act-card m-nudge-send-connect"><div class="m-act-name">${escHtml(T.connectTitle)}</div>` +
      `<p class="m-act-note">${escHtml(T.connectBody)}</p></div>` +
      `<button class="m-btn-primary"${act('mobileNudgeConnect')}>${escHtml(T.connectButton)}</button>` + back;
  }
  if (r && (r.state === 'failed' || r.state === 'refused')) {
    return `<p class="m-act-note m-nudge-send-warn">${escHtml(r.text)}</p>` +
      (r.state === 'failed' ? `<button class="m-btn-primary"${act('mobileNudgeSend')}>${escHtml(T.tryAgain)}</button>` : '') + back;
  }
  const off = v.busy || v.guardAt || v.logDenied || !CONFIG.NUDGE.SEND.CLIENT_ID;
  const note = v.guardAt ? _mNsT('guardLine', { time: nudgeClock(v.guardAt) }) : v.logDenied ? T.logDenied : !CONFIG.NUDGE.SEND.CLIENT_ID ? T.notSetUp : '';
  return (note ? `<p class="m-act-note m-nudge-send-warn">${escHtml(note)}</p>` : '') +
    `<button class="m-btn-primary"${act('mobileNudgeSend')}${off ? ' disabled' : ''}>${escHtml(v.busy ? T.sending : T.sendButton)}</button>` + back;
}

function _mNsPaintActions() {
  const a = _mNsNode('.m-nudge-send-actions');
  if (a) a.innerHTML = _mNsActionsHtml();
}

// The preview (the renderer handed to mobileOpenDetail). The message shown is the filled template; the same text is checked again by
// sendNudge, so what is sent is what was shown.
async function mobileNudgePreview(container, personId, templateId) {
  const wrap = _mNsWrap(container, 'm-nudge-send-preview');
  wrap.innerHTML = mobileSkeletonBlock();
  const p = await _mNsPrepare(personId);
  if (!wrap.isConnected) return;
  const t = p.list ? p.list.find(x => x.id === String(templateId)) : null;
  if (p.error || !t || t.blocked.length) {
    wrap.innerHTML = mobilePageError(p.error || (t ? _mNsT('blockedFill', { name: p.row.name }) : _mNsT('notFound')), ['mobileNudgeSendRetry']);
    return;
  }
  // A fold / unfold repaints the same preview: keep a result already reached.
  const keep = _mNsView && _mNsView.personId === String(personId) && _mNsView.templateId === String(templateId) ? _mNsView : null;
  _mNsView = { personId: String(personId), templateId: String(templateId), row: p.row, text: t.text, today: p.today, wrap,
    busy: false, result: keep ? keep.result : null, guardAt: '', logDenied: false };
  wrap.innerHTML = `<div class="m-act-head"><div class="m-act-head-name">${escHtml(_mNsT('toLine', { name: p.row.name }))}</div>` +
    `<div class="m-act-meta">${escHtml(t.name)}</div></div>` +
    `<div class="m-act-card m-nudge-send-msg">${nudgeHtml(t.text)}</div><div class="m-nudge-send-actions"></div>`;
  _mNsPaintActions();
  if (_mNsView.result) return;
  // The repeat guard, read fresh. A failed read blocks Send (fail closed), the same as sendNudge.
  const v = _mNsView;
  try {
    const g = nudgeGuard({ log: await getNudgeLog(p.row.email, p.today), email: p.row.email, templateId: t.id, today: p.today });
    if (_mNsView === v) v.guardAt = g.blocked ? g.at : '';
  } catch (e) {
    if (_mNsView === v) v.logDenied = true;
  }
  if (_mNsView === v) _mNsPaintActions();
}

// === Actions ===

// From the Actions section (no person: the person list) or a Team person's Nudge button (their template list).
function mobileNudgeStart(personId) {
  if (personId) mobileOpenDetail(_mNsT('pickTemplateTitle'), mobileNudgeTemplates, String(personId));
  else mobileOpenDetail(_mNsT('pickPersonTitle'), mobileNudgePeople);
}

function mobileNudgePerson(personId) {
  mobileOpenDetail(_mNsT('pickTemplateTitle'), mobileNudgeTemplates, String(personId));
}

function mobileNudgeTemplate(personId, templateId) {
  _mNsView = null;
  mobileOpenDetail(_mNsT('previewTitle'), mobileNudgePreview, String(personId), String(templateId));
}

async function mobileNudgeSend() {
  const v = _mNsView;
  if (!v || v.busy || v.guardAt || v.logDenied) return;
  v.busy = true;
  v.result = null;
  _mNsPaintActions();
  let r;
  try {
    r = await sendNudge({ row: v.row, templateId: v.templateId, expectText: v.text });
  } catch (e) {
    console.warn('Nudge: send failed', e && e.message);
    r = { state: 'failed', text: CONFIG.NUDGE.TEXT.failGeneric };
  }
  v.busy = false;
  v.result = r;
  if (r.state === 'sent' || r.state === 'unknown') v.guardAt = r.at || new Date().toISOString();
  _mNsPaintActions();
}

// The one redirect to Microsoft. The ids are saved first; coming back reopens this preview (mobileNudgeResume).
async function mobileNudgeConnect() {
  const v = _mNsView;
  if (!v || v.busy) return;
  try {
    sessionStorage.setItem(CONFIG.NUDGE.SEND.INTENT_KEY, JSON.stringify({ personId: v.personId, templateId: v.templateId, at: Date.now() }));
  } catch (e) { /* storage blocked: the user reopens the preview after connecting */ }
  v.busy = true;
  _mNsPaintActions();
  try {
    await nudgeAuthConnect(getCurrentUser().email);
  } catch (e) {
    console.warn('Nudge: could not start the Teams sign-in', e && (e.errorCode || e.message));
    v.busy = false;
    _mNsPaintActions();
    mobileToast(CONFIG.NUDGE.TEXT.failGeneric, { type: 'error' });
  }
}

function mobileNudgeDone() {
  _mNsView = null;
  mobileNav('actions');
}

function mobileNudgeSendRetry() {
  mobileRenderShell();
}

// Called by mobile-app.js once signed in as an Admin: back from the consent redirect, reopen the preview that started it. The saved intent
// is read once and removed; it is used only when still fresh and when the person and an Active template still exist. Never sends.
async function mobileNudgeResume() {
  let intent = null;
  try {
    const raw = sessionStorage.getItem(CONFIG.NUDGE.SEND.INTENT_KEY);
    sessionStorage.removeItem(CONFIG.NUDGE.SEND.INTENT_KEY);
    intent = raw ? JSON.parse(raw) : null;
  } catch (e) { return; }
  if (!intent) return;
  try {
    const st = await _mNsRoster();
    if (!st) return;
    const templates = await getNudgeTemplates();
    const roster = [];
    st.model.groups.forEach(g => g.rows.forEach(r => roster.push(r)));
    if (!nudgeIntentValid(intent, roster, templates, Date.now())) return;
    mobileNav('actions');
    mobileOpenDetail(_mNsT('previewTitle'), mobileNudgePreview, intent.personId, intent.templateId);
  } catch (e) {
    console.warn('Nudge: could not reopen the preview', e && e.message);
  }
}

registerActions({ mobileNudgeStart, mobileNudgePerson, mobileNudgeTemplate, mobileNudgeSend, mobileNudgeConnect, mobileNudgeDone, mobileNudgeSendRetry });
