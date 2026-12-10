// js/activity-reminder.js — N-604 (AR-1, epic N-603 "Activity Reminder"): pure rules for the Friday weekly-activity reminder.
//
// No DOM, no network, nothing runs at load. Depends on config.js and activity-reminder-config.js (CONFIG.ACTIVITY_REMINDER,
// CONFIG.SLA.ENGINE.activeWeekBand, CONFIG.ROLE_STAGES), api.js (tpList) and utils.js (spDateIn, addDaysISO, sundayOnOrAfterISO,
// getISOWeek),
// all called at run time only. Loaded on reporting.html, index.html and mobile.html (N-599, the nudge send) after activity-reminder-config.js, and by the Friday
// worker (N-605), which passes the same plain arrays. Reads, writes and clearing live in api-activity-reminder.js; this file
// only decides who is missing what. Pattern: pdp-reminders.js, onboarding-reminders.js.
//
// What "missing" means (specs/N-604.md):
//   * a role is in scope while its Stage is in the SLA active-week band (Sourcing -> Final Interview), AR-D1;
//   * a role-week is logged when ANY WeeklyActivity row exists for it, from any owner, all zeros included (AR-D2);
//   * every owner of a missing role is reminded; a role with no owner is skipped; no other exclusions (AR-D4);
//   * one digest per Talent Partner per week, a count and the week in fixed text (the Notifications list is readable by everyone).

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

// The week a reminder is for, as it reads in the body: { num: ISO week number, date: '13 Dec' }, or null unless `week` is a real
// Sunday day string. The number is getISOWeek(day), the same call weeklyFields makes for WeekNumber, so it always equals the
// week the TP sees on the bulk grid. The month comes from CONFIG.ACTIVITY_REMINDER.MONTHS, not toLocaleDateString (ICU differs
// between a browser and the GitHub runner), built from the day string's own parts (no UTC or BST shift).
function activityReminderWeekLabel(week) {
  const s = String(week === undefined || week === null ? '' : week);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || addDaysISO(s, 0) !== s || sundayOnOrAfterISO(s) !== s) return null;
  return { num: getISOWeek(s), date: Number(s.slice(8, 10)) + ' ' + CONFIG.ACTIVITY_REMINDER.MONTHS[Number(s.slice(5, 7)) - 1] };
}

// Fixed wording from CONFIG plus a count and the week. Nothing from a record ever reaches the text. null when `week` is not a
// Sunday day string. Replacer functions, so a `$` in a future text can never act as a replace pattern.
function activityReminderBody(n, week) {
  const label = activityReminderWeekLabel(week);
  if (!label) return null;
  const T = CONFIG.ACTIVITY_REMINDER.TEXT;
  return (n === 1 ? T.one : T.many)
    .replace(/\{n\}/g, () => String(n))
    .replace(/\{week\}/g, () => String(label.num))
    .replace(/\{date\}/g, () => label.date);
}

// True when the Friday worker sends nothing for this week-ending Sunday (CONFIG.ACTIVITY_REMINDER.SKIP_WEEKS, AR-D12). The
// plan never reads it: only the worker's default-week path does, so an explicit week always plans.
function activityReminderWeekSkipped(week) {
  return (CONFIG.ACTIVITY_REMINDER.SKIP_WEEKS || []).includes(String(week === undefined || week === null ? '' : week));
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
//     week      the Sunday the reminder is for, 'YYYY-MM-DD' (never read from the clock); anything that is not a Sunday
//               day string gives { send: [], keep: [] }
//     email     optional: only this Talent Partner's item (the client); omitted = everyone (the worker)
//   -> { send: [{ email, type, n, key, body, link, tone, roleIds }], keep: [key] }
// Items are sorted by email and roleIds ascending, so the same input always gives the same output. roleIds is for tests and
// internal use: it is never written to a row or a log. Inputs are not mutated.
function activityReminderPlan(opts) {
  const o = opts || {};
  const R = CONFIG.ACTIVITY_REMINDER;
  const none = { send: [], keep: [] };
  if (!o.week || !activityReminderWeekLabel(o.week)) return none;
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
      body: activityReminderBody(roleIds.length, o.week), link: R.LINK, tone: R.TONE, roleIds,
    };
  });
  return { send, keep: send.map(s => s.key) };
}
