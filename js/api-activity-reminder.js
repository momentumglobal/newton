// js/api-activity-reminder.js — N-604 (AR-1, epic N-603 "Activity Reminder"): clears a Talent Partner's own reminder from
// the bell once nothing is missing. N-605 (AR-2): writeActivityRemindersForWeek, the one place a reminder row is created.
// Declarations only; nothing runs at load.
//
// Rules are pure in activity-reminder.js (activityReminderPlan); this file reads, clears and writes. Two callers, never the
// same one: the pages call runActivityReminderClear (the signed-in user's own rows only); only tools/reminder-worker.js (the
// Friday GitHub Actions worker, app-only, behind its own Graph shim) calls writeActivityRemindersForWeek. No page does.
// Loaded on reporting.html and index.html after notifications.js, and started once per page load from app.js (reporting) and
// home.js (index). Depends at run time on getItems / createItem / updateItem (graph-client.js), getAllRoles / getRolesForUser /
// getWeeklyActivityForWeek (api.js), _ensureGhostGate (api-access.js), getGhostUser / localDayISO / addDaysISO /
// sundayOnOrAfterISO / odataStr (utils.js), getCurrentUser (auth.js) and renderNotificationBell (notifications.js).
// Pattern: the PDP reminder runner in api-pdp.js. Each session clears only the signed-in user's own rows.

let _activityReminderRan = false;   // once per page load (a variable, not storage)

// The signed-in user's own active reminder rows. Notifications is readable by every signed-in user, so the query is always
// filtered by recipient.
async function _activityReminderOwnRows(me) {
  const rows = await getItems('Notifications', `fields/RecipientEmail eq '${odataStr(me)}' and fields/Status eq 'active'`);
  return rows.filter(r => r.TriggerType === CONFIG.ACTIVITY_REMINDER.TYPE);
}

// Called once from app.js and home.js init. Never throws. No reminder rows -> no other read.
// Only the newest reminder stays: one for an earlier week than the user's newest is cleared outright (superseded), with no read
// for it (N-604 addendum 1). The newest is cleared outright when older than STALE_WEEKS weeks before this week; otherwise it is
// checked against the roles and that week's rows, and cleared when nothing is missing for the user any more. A key that does
// not parse is left alone and never counts as the newest.
async function runActivityReminderClear() {
  if (_activityReminderRan) return;
  _activityReminderRan = true;
  try {
    await _ensureGhostGate();
    if (getGhostUser()) return;
    const me = String((getCurrentUser() || {}).email || '').trim().toLowerCase();
    if (!me) return;
    const own = await _activityReminderOwnRows(me);
    if (!own.length) return;
    const byWeek = new Map();
    own.forEach(r => {
      const w = activityReminderWeekOfKey(r.TriggerKey);
      if (!w) return;
      if (!byWeek.has(w)) byWeek.set(w, []);
      byWeek.get(w).push(r);
    });
    const newest = [...byWeek.keys()].sort().pop();   // undefined when no key parsed: the loop below then never runs
    const oldest = addDaysISO(sundayOnOrAfterISO(localDayISO(new Date())), -7 * CONFIG.ACTIVITY_REMINDER.STALE_WEEKS);
    const toClear = [];
    let roles = null;
    for (const [week, rows] of byWeek) {
      if (week < newest || week < oldest) { toClear.push(...rows); continue; }
      if (roles === null) roles = await getRolesForUser(me);
      const weekRows = await getWeeklyActivityForWeek(week);
      const keep = new Set(activityReminderPlan({ roles, weekRows, week, email: me }).keep);
      rows.forEach(r => { if (!keep.has(r.TriggerKey)) toClear.push(r); });
    }
    for (const r of toClear) await updateItem('Notifications', r.id, { Status: 'cleared' });
    if (toClear.length && typeof renderNotificationBell === 'function') await renderNotificationBell();
  } catch (e) { console.warn('Activity reminder clear unavailable', e); }
}

// N-605: writes one reminder row per Talent Partner who is missing active-stage activity for `week` (a Sunday, 'YYYY-MM-DD').
// Called only by tools/reminder-worker.js, Friday 12:00 London. Who is missing and what the row says come from
// activityReminderPlan (N-604); this adds the reads and the create. No row is ever edited or cleared here: the TP's own page
// load clears (runActivityReminderClear).
//   opts.dryRun      read and count, create nothing
//   opts.nowIso()    optional CreatedAt source (tests)
// Idempotent: the key is ar:activityReminder:<email>:<week>, and an existing row with that key in ANY status (a re-run after the
// TP's page load cleared it must not recreate it) is left alone. All TPs: the worker passes every role, not getRolesForUser.
// Resolves { week, tps, created, wouldCreate, skipped, dryRun }: counts only, nothing a public log may not show. Throws on any
// failure, never swallowed; rows already written stay, and the next run skips them by key, so a re-run is the retry.
async function writeActivityRemindersForWeek(week, opts = {}) {
  if (!activityReminderWeekLabel(week)) throw new Error('writeActivityRemindersForWeek needs a Sunday, YYYY-MM-DD');
  const R = CONFIG.ACTIVITY_REMINDER;
  const nowIso = opts.nowIso || (() => new Date().toISOString());
  const [roles, weekRows, existing] = await Promise.all([
    getAllRoles(), getWeeklyActivityForWeek(week),
    getItems('Notifications', `fields/TriggerType eq '${odataStr(R.TYPE)}'`),
  ]);
  // N-617: a week with no activity rows at all is a read that failed to see them (N-617: the Friday 11 Dec 2026 cards chased
  // everyone), not a week nobody logged. Refuse before any create, in a dry run too; the worker logs the message and exits 1.
  if (!weekRows.length) throw new Error('no weekly activity rows were read for week ending ' + week + '; reminders not written');
  const plan = activityReminderPlan({ roles, weekRows, week });
  const have = new Set(existing.map(r => String(r.TriggerKey || '').toLowerCase()));
  let created = 0, wouldCreate = 0, skipped = 0;
  for (const item of plan.send) {
    if (have.has(item.key.toLowerCase())) { skipped++; continue; }
    if (opts.dryRun) { wouldCreate++; continue; }
    await createItem('Notifications', {
      Title: item.body, RecipientEmail: item.email, TriggerType: item.type, TriggerKey: item.key,
      Status: 'active', IsRead: false, Tone: item.tone, DeepLink: item.link, Body: item.body, CreatedAt: nowIso(),
    });
    created++;
  }
  return { week, tps: plan.send.length, created, wouldCreate, skipped, dryRun: !!opts.dryRun };
}
