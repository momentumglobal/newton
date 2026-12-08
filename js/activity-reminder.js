// js/activity-reminder.js — N-604 (AR-1, epic N-603 "Activity Reminder"): pure rules for the Friday weekly-activity reminder.
//
// No DOM, no network, nothing runs at load. Depends on config.js and activity-reminder-config.js (CONFIG.ACTIVITY_REMINDER,
// CONFIG.SLA.ENGINE.activeWeekBand, CONFIG.ROLE_STAGES), api.js (tpList) and utils.js (spDateIn, addDaysISO, sundayOnOrAfterISO),
// all called at run time only. Loaded on reporting.html and index.html after activity-reminder-config.js, and by the Friday
// worker (N-605), which passes the same plain arrays. Reads, writes and clearing live in api-activity-reminder.js; this file
// only decides who is missing what. Pattern: pdp-reminders.js, onboarding-reminders.js.
//
// What "missing" means (specs/N-604.md):
//   * a role is in scope while its Stage is in the SLA active-week band (Sourcing -> Final Interview), AR-D1;
//   * a role-week is logged when ANY WeeklyActivity row exists for it, from any owner, all zeros included (AR-D2);
//   * every owner of a missing role is reminded; a role with no owner is skipped; no other exclusions (AR-D4);
//   * one digest per Talent Partner per week, a count in fixed text (the Notifications list is readable by everyone).

// The role stages a reminder is for: the SLA active-week band over CONFIG.ROLE_STAGES. Derived, never typed (lint-stage-arrays).
// Deliberately not sla-engine.js slaStageBand, which would put that file on index.html and in the worker; a test pins the two equal.
function activityReminderStages() {
  const band = CONFIG.SLA.ENGINE.activeWeekBand;
  const s = CONFIG.ROLE_STAGES;
  return s.slice(s.indexOf(band.from), s.indexOf(band.to) + 1);
}

function _arEmail(v) { return String(v === undefined || v === null ? '' : v).trim().toLowerCase(); }

// One reminder per person per week: <prefix>:<type>:<lower email>:<week ending Sunday>.
function activityReminderKey(email, week) {
  const R = CONFIG.ACTIVITY_REMINDER;
  return R.KEY_PREFIX + ':' + R.TYPE + ':' + _arEmail(email) + ':' + week;
}

// Fixed wording from CONFIG plus a count. Nothing from a record ever reaches the text.
function activityReminderBody(n) {
  const T = CONFIG.ACTIVITY_REMINDER.TEXT;
  return n === 1 ? T.one : T.many.replace('{n}', String(n));
}

// The week (a Sunday, 'YYYY-MM-DD') a reminder key is for, or null when the key is not one of ours or does not parse.
function activityReminderWeekOfKey(key) {
  const R = CONFIG.ACTIVITY_REMINDER;
  const prefix = R.KEY_PREFIX + ':' + R.TYPE + ':';
  const s = String(key === undefined || key === null ? '' : key);
  if (!s.startsWith(prefix)) return null;
  const cut = s.lastIndexOf(':');
  if (cut <= prefix.length) return null;   // no email between the prefix and the week
  const day = s.slice(cut + 1);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || addDaysISO(day, 0) !== day || sundayOnOrAfterISO(day) !== day) return null;
  return day;
}

// Who is missing what for one week.
//   opts: { roles, weekRows, week, email }
//     roles     Roles rows (id, Stage, TalentPartner; TalentPartner may hold 'a@x.com;b@x.com')
//     weekRows  WeeklyActivity rows for that week (read names: RoleIDLookupId or RoleID, WeekEndingDate)
//     week      the Sunday the reminder is for, 'YYYY-MM-DD' (never read from the clock)
//     email     optional: only this Talent Partner's item (the client); omitted = everyone (the worker)
//   -> { send: [{ email, type, n, key, body, link, tone, roleIds }], keep: [key] }
// Items are sorted by email and roleIds ascending, so the same input always gives the same output. roleIds is for tests and
// internal use: it is never written to a row or a log. Inputs are not mutated.
function activityReminderPlan(opts) {
  const o = opts || {};
  const R = CONFIG.ACTIVITY_REMINDER;
  const none = { send: [], keep: [] };
  if (!o.week) return none;
  const only = _arEmail(o.email);
  const stages = activityReminderStages();
  const logged = new Set();
  (o.weekRows || []).forEach(r => {
    if (!r || !r.WeekEndingDate || spDateIn(r.WeekEndingDate) !== o.week) return;
    const id = String(r.RoleIDLookupId || r.RoleID || '');
    if (id) logged.add(id);
  });
  const byTp = new Map();
  (o.roles || []).forEach(role => {
    if (!role || !stages.includes(role.Stage)) return;
    const id = String(role.id);
    if (logged.has(id)) return;
    new Set(tpList(role.TalentPartner)).forEach(tp => {
      if (only && tp !== only) return;
      if (!byTp.has(tp)) byTp.set(tp, []);
      byTp.get(tp).push(id);
    });
  });
  const byId = (a, b) => (Number(a) - Number(b)) || (a < b ? -1 : a > b ? 1 : 0);
  const send = [...byTp.keys()].sort().map(email => {
    const roleIds = byTp.get(email).sort(byId);
    return {
      email, type: R.TYPE, n: roleIds.length, key: activityReminderKey(email, o.week),
      body: activityReminderBody(roleIds.length), link: R.LINK, tone: R.TONE, roleIds,
    };
  });
  return { send, keep: send.map(s => s.key) };
}
