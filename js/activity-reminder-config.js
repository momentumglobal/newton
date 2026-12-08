// js/activity-reminder-config.js — N-604 (AR-1, epic N-603 "Activity Reminder"): CONFIG.ACTIVITY_REMINDER.
//
// Declarations only. Extends CONFIG, so it loads after config.js and before activity-reminder.js (reporting.html and
// index.html, straight after notifications.js; the Friday worker, N-605, loads it too). Read by activity-reminder.js and
// api-activity-reminder.js only, which is why it is not in config.js (pattern: lci-config.js, onboarding-config.js).
//
// The Notifications list is readable by every signed-in user and project titles are customer names, so the reminder body is
// fixed text plus a count: never a role, project, name or email (AR decision, Chris, 8 Dec 2026).
//   KEY_PREFIX / TYPE   TriggerKey = <KEY_PREFIX>:<TYPE>:<lower email>:<week ending Sunday>. TYPE is the Notifications
//                       TriggerType; the Power Automate condition in N-606 matches it exactly (case-sensitive).
//   TEXT                the fixed body; {n} = the number of roles with no activity logged.
//   LINK                the bell row's DeepLink (the Log Activity page). The Teams card button target is N-606's.
//   STALE_WEEKS         a reminder for a week more than this many weeks before the current one is cleared on the next
//                       page load even if roles are still missing, so the bell never fills with old Fridays.

CONFIG.ACTIVITY_REMINDER = {
  KEY_PREFIX: 'ar',
  TYPE: 'activityReminder',
  TEXT: {
    one:  'You have 1 role with no activity logged for this week.',
    many: 'You have {n} roles with no activity logged for this week.',
  },
  LINK: 'reporting.html#activity',
  TONE: 'attention',
  STALE_WEEKS: 1,
};

// Throws on a broken block: a band stage that is not a role stage, an inverted band, text without its count, a bad
// stale window. Run at load, like slaEngineConfigCheck. Returns true.
function activityReminderConfigCheck(cfg = CONFIG.ACTIVITY_REMINDER) {
  const stages = CONFIG.ROLE_STAGES;
  const band = CONFIG.SLA && CONFIG.SLA.ENGINE && CONFIG.SLA.ENGINE.activeWeekBand;
  if (!cfg) throw new Error('ACTIVITY_REMINDER missing');
  if (!band) throw new Error('ACTIVITY_REMINDER: CONFIG.SLA.ENGINE.activeWeekBand missing');
  [band.from, band.to].forEach(s => {
    if (!stages.includes(s)) throw new Error(`ACTIVITY_REMINDER: band stage "${s}" is not in ROLE_STAGES`);
  });
  if (stages.indexOf(band.from) > stages.indexOf(band.to)) throw new Error('ACTIVITY_REMINDER: the active-week band is inverted');
  if (!cfg.KEY_PREFIX || !cfg.TYPE) throw new Error('ACTIVITY_REMINDER: KEY_PREFIX and TYPE are required');
  if (!cfg.TEXT || typeof cfg.TEXT.one !== 'string' || typeof cfg.TEXT.many !== 'string' || !cfg.TEXT.many.includes('{n}')) {
    throw new Error('ACTIVITY_REMINDER: TEXT.one and TEXT.many are required, and TEXT.many needs {n}');
  }
  if (!cfg.LINK || !cfg.TONE) throw new Error('ACTIVITY_REMINDER: LINK and TONE are required');
  if (!Number.isInteger(cfg.STALE_WEEKS) || cfg.STALE_WEEKS < 0) throw new Error('ACTIVITY_REMINDER.STALE_WEEKS must be an integer >= 0');
  return true;
}
activityReminderConfigCheck();
