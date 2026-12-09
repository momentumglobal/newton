// js/nudge-logic.js — Director Mobile nudge templates and sending: pure rules (N-598 / MOB-8, N-599 / MOB-9)
// No DOM, no Graph, nothing runs at load. Loaded on mobile.html only, after nudge-config.js, team-config.js, team-logic.js and
// activity-reminder.js; calls CONFIG.NUDGE / CONFIG.TEAM and activityReminderWeekLabel, sundayOnOrAfterISO, addDaysISO at call time.
// nudgeFill is the one fill implementation: the editor preview uses it now, the send flow (N-599) uses it for the real message.
//
// A template message holds {tokens} from CONFIG.NUDGE.PLACEHOLDERS (exact, case-sensitive). Filling never half-fills: a token with no
// value for the chosen person BLOCKS the template for that person (Chris, 9 Dec 2026) and nothing is sent with a fallback.
// N-599 adds the send rules at the end of the file: the Teams HTML, the repeat guard, the log row, the picker list, the two Graph chat
// payloads, the failure mapping and the consent-redirect intent. Still no DOM, no Graph, no storage: api-nudge.js, nudge-auth.js and
// mobile-nudge-send.js call these.

const _NUDGE_TOKEN_RE = /\{([A-Za-z]+)\}/g;

function _nudgeFormat(text, vals) {
  return String(text).replace(/\{(\w+)\}/g, (m, k) => (vals && vals[k] !== undefined ? String(vals[k]) : m));
}

// The token names in a message, in order, repeats kept. Braces around anything but letters are plain text.
function nudgeTokens(text) {
  const out = [];
  String(text === undefined || text === null ? '' : text).replace(_NUDGE_TOKEN_RE, (m, k) => { out.push(k); return m; });
  return out;
}

function nudgeKnownKeys() {
  return CONFIG.NUDGE.PLACEHOLDERS.map(p => p.key);
}

// -> { ok, errors: { name?, body? }, clean: { name, body } }. Names and messages are trimmed; nothing is written when !ok.
function nudgeValidate(input) {
  const T = CONFIG.NUDGE.TEXT, L = CONFIG.NUDGE.LIMITS;
  const i = input || {};
  const name = String(i.name === undefined || i.name === null ? '' : i.name).trim();
  const body = String(i.body === undefined || i.body === null ? '' : i.body).trim();
  const errors = {};
  if (!name) errors.name = T.nameRequired;
  else if (name.length > L.NAME) errors.name = _nudgeFormat(T.nameLong, { max: L.NAME });
  if (!body) errors.body = T.bodyRequired;
  else if (body.length > L.BODY) errors.body = _nudgeFormat(T.bodyLong, { max: L.BODY });
  else {
    const known = nudgeKnownKeys();
    const bad = [];
    nudgeTokens(body).forEach(k => { if (!known.includes(k) && !bad.includes(k)) bad.push(k); });
    if (bad.length) errors.body = _nudgeFormat(T.unknownToken, { list: bad.map(k => '{' + k + '}').join(', ') });
  }
  return { ok: !Object.keys(errors).length, errors, clean: { name, body } };
}

// ctx: { key: value }. A value counts when it is not undefined, null or ''. -> { text, blocked }.
// blocked = the token names with no value, once each, in order of first appearance; text is '' whenever any is blocked.
function nudgeFill(body, ctx) {
  const c = ctx || {};
  const blocked = [];
  const text = String(body === undefined || body === null ? '' : body).replace(_NUDGE_TOKEN_RE, (m, k) => {
    const v = Object.prototype.hasOwnProperty.call(c, k) ? c[k] : undefined;
    if (v === undefined || v === null || v === '') { if (!blocked.includes(k)) blocked.push(k); return m; }
    return String(v);
  });
  return { text: blocked.length ? '' : text, blocked };
}

// The editor preview's made-up person: every placeholder's sample value.
function nudgeSampleContext() {
  const o = {};
  CONFIG.NUDGE.PLACEHOLDERS.forEach(p => { o[p.key] = p.sample; });
  return o;
}

// The week an ad hoc nudge talks about: this week's Sunday from Friday to Sunday, last week's Sunday from Monday to Thursday.
// Day strings only (addDaysISO / sundayOnOrAfterISO): no Date arithmetic, so no UTC / BST shift. Null for a bad day.
function nudgeWeek(today) {
  const sun = sundayOnOrAfterISO(today);
  if (!sun) return null;
  let toSunday = 0;
  while (addDaysISO(today, toSunday) !== sun) toSunday++;
  return toSunday <= 2 ? sun : addDaysISO(sun, -7);
}

function _nudgeFirst(name) {
  return String(name === undefined || name === null ? '' : name).trim().split(/\s+/)[0] || '';
}

// The placeholder values for one person, from a Team row (teamModel row) and what the caller already read. Makes no call and changes
// none of its inputs. A value that cannot be worked out is left out, so nudgeFill blocks it.
//   row      { name, email, group: 'dm' | 'tp', roles, pdp, onboarding }   (the teamModel row shapes)
//   sender   { name }  the signed-in user
//   missing  the activityReminderPlan({ roles, weekRows, week, email }) result for this week, or null / undefined when it could not be read
//   today    'YYYY-MM-DD'
function nudgeContext({ row, sender, missing, today } = {}) {
  const ctx = {};
  const r = row || {};
  const first = _nudgeFirst(r.name);
  if (first) ctx.firstName = first;
  const sFirst = _nudgeFirst(sender && sender.name);
  if (sFirst) ctx.senderFirstName = sFirst;
  const week = nudgeWeek(today);
  const label = week ? activityReminderWeekLabel(week) : null;
  if (label) { ctx.weekNumber = String(label.num); ctx.weekEnding = label.date; }
  if (r.group === 'tp' && label && missing && Array.isArray(missing.send)) {
    const mine = missing.send.find(s => s && String(s.email || '').toLowerCase() === String(r.email || '').toLowerCase());
    ctx.missingRoleCount = String(mine ? mine.n : 0);
  }
  if (r.roles && r.roles.state === 'ok' && r.roles.health) {
    ctx.openRoleCount = String(r.roles.health.total);
    ctx.flaggedRoleCount = String(r.roles.health.flagged);
  }
  if (r.pdp && r.pdp.state === 'ok') {
    const chip = CONFIG.TEAM.PDP_CHIPS[r.pdp.attention];
    if (chip) ctx.pdpStatus = chip.text;
  }
  if (r.onboarding && r.onboarding.state === 'ok') {
    ctx.onboardingProgress = _nudgeFormat(CONFIG.NUDGE.TEXT.progress, { done: r.onboarding.done, total: r.onboarding.total });
  }
  return ctx;
}

// Templates by name (locale compare, ties by id). opts.activeFirst puts the active ones first (the editor list). Not mutated.
function nudgeOrder(templates, opts) {
  const activeFirst = !!(opts && opts.activeFirst);
  return (templates || []).slice().sort((a, b) => {
    if (activeFirst && !!a.active !== !!b.active) return a.active ? -1 : 1;
    return String(a.name).localeCompare(String(b.name)) || String(a.id).localeCompare(String(b.id));
  });
}

// === Sending (N-599) ===

// The message as Teams shows it. Everything is escaped first (the filled text carries names from Newton data), then only the exact
// tag <br> / <br/> / <br /> (any case) is let back in as a line break, because the seeded templates are typed with it; newlines break
// too. Nothing else survives as markup.
function nudgeHtml(text) {
  return escHtmlLines(text).replace(/&lt;br\s*\/?&gt;/gi, '<br>');
}

// A CONFIG.NUDGE.TEXT sentence with its {name} / {time} / {list} slots filled (the public face of _nudgeFormat).
function nudgeFormatText(text, vals) {
  return _nudgeFormat(text, vals);
}

// 'HH:MM' UK time of an ISO instant, '' when it is not one.
function nudgeClock(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' });
}

// The repeat guard. log: [{ email, templateId, day, at, status }] (any days, any people); a row blocks when it is the same person, the same
// template, today's UK day, and its status is one of CONFIG.NUDGE.GUARD_STATUSES. -> { blocked, at } (at = the latest blocking row's SentAt).
function nudgeGuard({ log, email, templateId, today } = {}) {
  const want = String(email === undefined || email === null ? '' : email).trim().toLowerCase();
  const hits = (log || []).filter(r => r && String(r.email || '').trim().toLowerCase() === want && String(r.templateId) === String(templateId)
    && r.day === today && CONFIG.NUDGE.GUARD_STATUSES.includes(r.status));
  if (!want || !hits.length) return { blocked: false, at: '' };
  const at = hits.map(r => String(r.at || '')).sort().pop();
  return { blocked: true, at };
}

// One NudgeLog row's columns (CONFIG.LIST_FIELDS.NudgeLog). The message is cut to LIMITS.MESSAGE with an ellipsis: a long log text never
// fails a send. detail is a failure's status and Graph code only, never a name or a token.
function nudgeLogFields({ email, templateId, templateName, day, at, by, text, status, detail } = {}) {
  const max = CONFIG.NUDGE.LIMITS.MESSAGE;
  const msg = String(text === undefined || text === null ? '' : text);
  const cut = msg.length > max ? msg.slice(0, max - 1) + '\u2026' : msg;
  const lower = v => String(v === undefined || v === null ? '' : v).trim().toLowerCase();
  return { Title: lower(email), RecipientEmail: lower(email), TemplateId: String(templateId), TemplateName: String(templateName || ''), SentDay: String(day),
    SentAt: String(at), SentBy: lower(by), Message: cut, Status: String(status), Detail: String(detail || '') };
}

// The active templates for one person, by name, each filled from ctx (a nudgeContext result). A template with an unfilled token carries
// the blocked keys and their chip labels so the picker can grey it and say why. Inactive templates are left out. Inputs are not mutated.
function nudgePickList({ templates, ctx } = {}) {
  const label = k => { const p = CONFIG.NUDGE.PLACEHOLDERS.find(x => x.key === k); return p ? p.label : '{' + k + '}'; };
  return nudgeOrder((templates || []).filter(t => t && t.active === true)).map(t => {
    const r = nudgeFill(t.body, ctx);
    return { id: t.id, name: t.name, text: r.text, blocked: r.blocked, blockedLabels: r.blocked.map(label) };
  });
}

function _nudgeMember(upn) {
  return { '@odata.type': '#microsoft.graph.aadUserConversationMember', roles: ['owner'],
    'user@odata.bind': CONFIG.NUDGE.SEND.GRAPH + "/users('" + odataStr(String(upn).trim()) + "')" };
}

// POST /chats: the one-to-one chat between the sender and the recipient (Graph returns the existing chat when there is one).
function nudgeChatBody(me, them) {
  return { chatType: 'oneOnOne', members: [_nudgeMember(me), _nudgeMember(them)] };
}

// POST /chats/{id}/messages
function nudgeMessageBody(html) {
  return { body: { contentType: 'html', content: String(html) } };
}

// What a failed Graph call means. e: { stage: 'chat' | 'message', status, code, timedOut, networkError }, name: the recipient's first name.
// -> { status: 'failed' | 'unknown', text, detail }. Only a message that may have reached Teams (no answer, or the connection lost, after
// the message POST was sent) is 'unknown'; every other failure is 'failed' because nothing was delivered. detail never holds a name.
function nudgeFailure(e, name) {
  const T = CONFIG.NUDGE.TEXT, S = CONFIG.NUDGE.STATUS, x = e || {};
  const st = Number(x.status) || 0;
  if (x.timedOut || x.networkError) {
    const detail = x.timedOut ? 'timeout' : 'network';
    return x.stage === 'message' ? { status: S.UNKNOWN, text: T.unknownLine, detail } : { status: S.FAILED, text: T.failTimeout, detail };
  }
  const detail = [st || '', x.code || ''].join(' ').trim();
  let text = T.failGeneric;
  if (st === 401) text = T.failNoConnect;
  else if (st === 403) text = T.failRefused;
  else if ((st === 404 || st === 400) && x.stage === 'chat') text = _nudgeFormat(T.failNoUser, { name: name || '' });
  else if (st === 429 || st >= 500) text = T.failBusy;
  return { status: S.FAILED, text, detail };
}

// The consent-redirect intent kept in sessionStorage: { personId, templateId, at (epoch ms) }. Valid when it is well formed, no older than
// INTENT_MAX_MINUTES (and not from the future), the person is still on the roster (rows with a personId) and the template still exists
// and is Active. Whoever calls it must also know the user is an Admin (mobile only lets Admins in). Never holds an email or text.
function nudgeIntentValid(intent, roster, templates, now) {
  const i = intent || {};
  if (typeof i.personId !== 'string' || typeof i.templateId !== 'string' || !i.personId || !i.templateId || typeof i.at !== 'number') return false;
  const age = now - i.at;
  if (!(age >= 0) || age > CONFIG.NUDGE.SEND.INTENT_MAX_MINUTES * 60000) return false;
  if (!(roster || []).some(r => r && String(r.personId) === i.personId)) return false;
  return (templates || []).some(t => t && String(t.id) === i.templateId && t.active === true);
}
