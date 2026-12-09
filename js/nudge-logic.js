// js/nudge-logic.js — Director Mobile nudge templates: pure rules (N-598 / MOB-8)
// No DOM, no Graph, nothing runs at load. Loaded on mobile.html only, after nudge-config.js, team-config.js, team-logic.js and
// activity-reminder.js; calls CONFIG.NUDGE / CONFIG.TEAM and activityReminderWeekLabel, sundayOnOrAfterISO, addDaysISO at call time.
// nudgeFill is the one fill implementation: the editor preview uses it now, the send flow (N-599) uses it for the real message.
//
// A template message holds {tokens} from CONFIG.NUDGE.PLACEHOLDERS (exact, case-sensitive). Filling never half-fills: a token with no
// value for the chosen person BLOCKS the template for that person (Chris, 9 Dec 2026) and nothing is sent with a fallback.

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
