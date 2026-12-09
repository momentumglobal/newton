// js/api-nudge.js — Director Mobile nudge templates and sending: the reads, the template write and the Teams send (N-598 / MOB-8, N-599 / MOB-9)
// Graph calls and the Admin gate only; every rule is pure in nudge-logic.js. The list (CONFIG.NUDGE.LIST) is locked by SharePoint to
// Newton Admins (Edit) and nobody else; it is in CONFIG.RESTRICTED_LISTS, so a 403 reads as no rows and is turned into an error here
// (for an Admin it is a misconfiguration, never an empty list). No delete exists: a template is switched off with IsActive. Nothing is
// cached beyond getItems' own 30 s cache, which every write drops. Loaded on mobile.html only, after nudge-logic.js; depends at run time
// on getItems / createItem / updateItem / wasListDenied / _cacheInvalidate (graph-client.js), _ensureGhostGate and getEffectiveRole
// (api-access.js), roleCan (permissions.js) and getCurrentUser (auth.js).
// N-599 adds the send at the end: the NudgeLog reads and writes go through graph-client.js like every list; the two chat calls cannot
// (graphRequest carries Newton's own token), so they use fetch with the Nudge Sender token from nudge-auth.js. Also needs, at run time,
// getGhostUser / localDayISO / odataStr (utils.js), getAllRoles (api.js), getWeeklyActivityForWeek, activityReminderPlan and the pure
// send rules in nudge-logic.js.

function _nudgeRow(r) {
  return { id: String(r.id), name: String(r.Title || ''), body: String(r.Body || ''), active: r.IsActive === true };
}

// Every template, active or not, by name. Throws when the list cannot be read (the section shows its error state).
async function getNudgeTemplates() {
  const list = CONFIG.NUDGE.LIST;
  const rows = await getItems(list, '', ['Id', ...CONFIG.LIST_FIELDS[list]].join(','));
  if (wasListDenied(list)) throw new Error(CONFIG.NUDGE.TEXT.denied);
  return nudgeOrder((rows || []).map(_nudgeRow));
}

// Create (no id) or update (id) one template. Admin only, re-checked here whatever the screen did; under Ghost Mode the ghost's role
// decides. IsActive is always written. Throws a plain sentence on a refusal; an invalid template performs no write.
// -> { id, name, body, active }
async function saveNudgeTemplate({ id, name, body, active } = {}) {
  const T = CONFIG.NUDGE.TEXT;
  await _ensureGhostGate();
  const user = getCurrentUser();
  const email = String(user && user.email || '').toLowerCase();
  if (!email) throw new Error(T.signIn);
  const role = await getEffectiveRole(email);
  if (!roleCan(role, 'nudgeTemplatesEdit')) throw new Error(T.notAllowed);
  const v = nudgeValidate({ name, body });
  if (!v.ok) throw new Error(v.errors.name || v.errors.body);
  const fields = { Title: v.clean.name, Body: v.clean.body, IsActive: active === true };
  const list = CONFIG.NUDGE.LIST;
  let saved;
  if (id === undefined || id === null || id === '') {
    const made = await createItem(list, fields);
    saved = { id: String(made.id), ...fields };
  } else {
    await updateItem(list, id, fields);
    saved = { id: String(id), ...fields };
  }
  _cacheInvalidate(list);
  return { id: saved.id, name: saved.Title, body: saved.Body, active: saved.IsActive };
}

// === Sending (N-599) ===

function _nudgeLogRow(r) {
  return { id: String(r.id), email: String(r.RecipientEmail || ''), templateId: String(r.TemplateId || ''), templateName: String(r.TemplateName || ''),
    day: String(r.SentDay || ''), at: String(r.SentAt || ''), status: String(r.Status || '') };
}

// One person's log rows for one UK day, read fresh (the cache is dropped first: the guard must never use a 30 s old answer). Throws the
// "can't check" sentence when the list cannot be read, so the send fails closed.
async function getNudgeLog(email, day) {
  const list = CONFIG.NUDGE.LOG_LIST;
  _cacheInvalidate(list);
  const filter = `fields/RecipientEmail eq '${odataStr(String(email).trim().toLowerCase())}' and fields/SentDay eq '${odataStr(day)}'`;
  const rows = await getItems(list, filter, ['Id', ...CONFIG.LIST_FIELDS[list]].join(','));
  if (wasListDenied(list)) throw new Error(CONFIG.NUDGE.TEXT.logDenied);
  return (rows || []).map(_nudgeLogRow);
}

// Who is missing weekly activity for `week` (a Sunday): the activityReminderPlan result for this one person, or null when the roles or
// the week's rows could not be read (nudgeContext then blocks {missingRoleCount} rather than saying 0).
async function getNudgeMissing(email, week) {
  try {
    const [roles, weekRows] = await Promise.all([getAllRoles(), getWeeklyActivityForWeek(week)]);
    return activityReminderPlan({ roles, weekRows, week, email });
  } catch (e) {
    console.warn('Nudge: weekly activity could not be read', e && e.message);
    return null;
  }
}

// One POST to Graph with the Nudge Sender token. Never retried (a send that got no answer may have been delivered). Throws an Error
// carrying `.nudge` = { stage, status, code, timedOut, networkError } for nudgeFailure; the body of a reply is never kept or logged.
async function _nudgeGraphPost(token, path, body, stage) {
  const ms = CONFIG.GRAPH_RETRY.timeoutMs;
  const ctl = typeof AbortController === 'function' && ms > 0 ? new AbortController() : null;
  let timedOut = false;
  const timer = ctl ? setTimeout(() => { timedOut = true; ctl.abort(); }, ms) : null;
  let res;
  try {
    res = await fetch(CONFIG.NUDGE.SEND.GRAPH + path, { method: 'POST', body: JSON.stringify(body), signal: ctl ? ctl.signal : undefined,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' } });
  } catch (e) {
    throw Object.assign(new Error('Teams call failed'), { nudge: { stage, timedOut, networkError: !timedOut } });
  } finally {
    if (timer) clearTimeout(timer);
  }
  let json = null;
  try { json = await res.json(); } catch (e) { /* no body */ }
  if (!res.ok) {
    throw Object.assign(new Error('Teams call failed'), { nudge: { stage, status: res.status, code: json && json.error && json.error.code ? String(json.error.code) : '' } });
  }
  return json;
}

// A refusal: nothing was written and nothing was sent.
function _nudgeRefused(text) {
  return { state: 'refused', text };
}

async function _nudgeSetStatus(id, status, detail) {
  try {
    await updateItem(CONFIG.NUDGE.LOG_LIST, id, { Status: status, Detail: detail || '' });
    _cacheInvalidate(CONFIG.NUDGE.LOG_LIST);
    return true;
  } catch (e) {
    console.warn('Nudge: could not update the log row', e && e.message);
    return false;
  }
}

// Send one nudge as the signed-in Admin. row: the Team roster row for the person (the caller finds it by id in the loaded roster; the
// recipient email is only ever row.email), templateId, expectText: the message the Preview showed (a different fill now = refused).
// Order: gate -> template -> fill -> guard -> log row 'sending' -> token -> chat -> message -> log row final. A refusal before the log
// row is created writes nothing and sends nothing. Resolves { state: 'sent' | 'failed' | 'unknown' | 'connect' | 'refused', text, at?,
// logWarn? } and does not throw for those; anything unexpected rejects.
async function sendNudge({ row, templateId, expectText } = {}) {
  const T = CONFIG.NUDGE.TEXT, S = CONFIG.NUDGE.STATUS, L = CONFIG.NUDGE.LOG_LIST;
  await _ensureGhostGate();
  if (getGhostUser()) return _nudgeRefused(T.ghost);
  const me = getCurrentUser();
  const myEmail = String(me && me.email || '').toLowerCase();
  if (!myEmail) return _nudgeRefused(T.signIn);
  const role = await getEffectiveRole(myEmail);
  if (!roleCan(role, 'nudgeSend')) return _nudgeRefused(T.sendNotAllowed);
  if (!CONFIG.NUDGE.SEND.CLIENT_ID) return _nudgeRefused(T.notSetUp);
  const to = String(row && row.email || '').trim().toLowerCase();
  if (!to) return _nudgeRefused(T.notFound);
  const first = String(row.name || '').trim().split(/\s+/)[0] || '';

  let templates;
  try { templates = await getNudgeTemplates(); } catch (e) { return _nudgeRefused(e.message || T.loadError); }
  const tpl = templates.find(t => t.id === String(templateId));
  if (!tpl || !tpl.active) return _nudgeRefused(T.notFound);

  const today = localDayISO();
  const missing = row.group === 'tp' ? await getNudgeMissing(to, nudgeWeek(today)) : null;
  const filled = nudgeFill(tpl.body, nudgeContext({ row, sender: me, missing, today }));
  if (filled.blocked.length) return _nudgeRefused(nudgeFormatText(T.blockedFill, { name: first || to }));
  if (expectText !== undefined && filled.text !== expectText) return _nudgeRefused(T.changed);

  let log;
  try { log = await getNudgeLog(to, today); } catch (e) { return _nudgeRefused(T.logDenied); }
  const g = nudgeGuard({ log, email: to, templateId: tpl.id, today });
  if (g.blocked) return _nudgeRefused(nudgeFormatText(T.guardLine, { time: nudgeClock(g.at) }));

  const at = new Date().toISOString();
  let rowId;
  try {
    const made = await createItem(L, nudgeLogFields({ email: to, templateId: tpl.id, templateName: tpl.name, day: today, at, by: myEmail, text: filled.text, status: S.SENDING }));
    rowId = made.id;
  } catch (e) {
    console.warn('Nudge: could not record the send', e && e.message);
    return _nudgeRefused(T.recordFail);
  }
  _cacheInvalidate(L);

  let token;
  try {
    token = await nudgeAuthToken(myEmail);
  } catch (e) {
    const needs = !!(e && e.needsConnect);
    await _nudgeSetStatus(rowId, S.FAILED, needs ? 'not connected' : (e && e.mismatch ? 'wrong account' : 'sign-in failed'));
    return { state: needs ? 'connect' : 'failed', text: needs ? T.failNoConnect : (e && e.mismatch ? T.failMismatch : T.failGeneric) };
  }

  let outcome = { status: S.SENT, text: '', detail: '' };
  try {
    const chat = await _nudgeGraphPost(token, '/chats', nudgeChatBody(myEmail, to), 'chat');
    if (!chat || !chat.id) throw Object.assign(new Error('no chat id'), { nudge: { stage: 'chat', status: 0, code: 'noChatId' } });
    await _nudgeGraphPost(token, '/chats/' + encodeURIComponent(chat.id) + '/messages', nudgeMessageBody(nudgeHtml(filled.text)), 'message');
  } catch (e) {
    outcome = nudgeFailure(e && e.nudge, first);
  }
  const logged = await _nudgeSetStatus(rowId, outcome.status, outcome.detail);
  if (outcome.status === S.SENT) return { state: 'sent', text: '', at: new Date().toISOString(), logWarn: !logged };
  return { state: outcome.status, text: outcome.text };
}
