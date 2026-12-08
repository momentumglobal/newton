// js/api-activity-reminder.js — N-604 (AR-1, epic N-603 "Activity Reminder"): clears a Talent Partner's own reminder from
// the bell once nothing is missing. Declarations only; nothing runs at load.
//
// Rules are pure in activity-reminder.js (activityReminderPlan); this file reads and clears. It writes no reminder: the Friday
// worker (N-605) does. Loaded on reporting.html and index.html after notifications.js, and started once per page load from
// app.js (reporting) and home.js (index). Depends at run time on getItems / updateItem (graph-client.js), getRolesForUser /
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
