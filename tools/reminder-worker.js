// tools/reminder-worker.js — N-605 (AR-2, epic N-603 "Activity Reminder"): the Friday reminder writer. Run by
// .github/workflows/activity-reminder-weekly.yml on Fridays at 12:00 London time; writes one `activityReminder` Notifications row
// per Talent Partner with active-stage roles and no weekly activity row for that week (the week ending that Sunday). Power
// Automate (N-606) turns each row into a Teams card; the row also shows in the TP's bell. Node built-ins only: no npm install.
//
// NO SECOND IMPLEMENTATION. This file holds no reminder rule, stage, week-label or row-text logic. It loads Newton's own
// scripts from this checkout into a vm context (tools/worker-core.js, shared with tools/snapshot-worker.js) and calls
// writeActivityRemindersForWeek() (js/api-activity-reminder.js), which calls activityReminderPlan() (js/activity-reminder.js).
//
// Auth: the existing `Newton Snapshots Worker` Entra app (client credentials, memory only), with read on Roles and WeeklyActivity
// and write on Notifications. Env:
//   NEWTON_WORKER_CLIENT_ID      the app (client) id (a GitHub repository variable)
//   NEWTON_WORKER_CLIENT_SECRET  its client secret (a GitHub repository secret)
//   WEEK_ENDING                  optional 'YYYY-MM-DD' Sunday, this week's or last week's; default = this week's Sunday for
//                                today's London date. A named week bypasses CONFIG.ACTIVITY_REMINDER.SKIP_WEEKS (AR-D12).
//   DRY_RUN                      'true' = read and count, write nothing
//
// Public repo = public Actions logs. This file logs the week and counts ONLY: never an email, a name, a role id, a project, a
// TriggerKey (it holds an email), a body, a row value, a token or the secret.
//
// The Graph shim (worker-core.js) is defence in depth on top of the Entra grant: GET / $batch of GETs for Roles, WeeklyActivity
// and Notifications; POST (create only, never PATCH) to Notifications, and only an active, unread activityReminder row with an
// activityReminder key; nothing else; all refused BEFORE any network call.
'use strict';

const path = require('path');
const core = require('./worker-core.js');

const TAG = 'reminder-worker';
const READ_LISTS = ['Roles', 'WeeklyActivity', 'Notifications'];
// Newton's scripts, in production order, from js/. config.js first. Declarations only; no DOM.
const SCRIPTS = [
  'config.js', 'actions.js', 'utils.js', 'project-types.js', 'headcount.js', 'permissions.js',
  'graph-client.js', 'api.js', 'weekly-activity-logic.js',
  'activity-reminder-config.js', 'activity-reminder.js', 'api-activity-reminder.js',
];
// The only row this worker may create. The values come from CONFIG.ACTIVITY_REMINDER (loaded above), never typed here.
function reminderFieldsOk(fields, cfg) {
  const R = cfg && cfg.ACTIVITY_REMINDER;
  if (!R) return false;
  return fields.TriggerType === R.TYPE && fields.Status === 'active' && fields.IsRead === false &&
    typeof fields.TriggerKey === 'string' && fields.TriggerKey.startsWith(R.KEY_PREFIX + ':' + R.TYPE + ':');
}
const WRITE = { list: 'Notifications', methods: ['POST'], checkFields: reminderFieldsOk };

function stderrLine(...args) { core.stderrLine(...args); }

// Today's date in London as 'YYYY-MM-DD', whatever the runner's TZ (a test in any timezone gets the same answer).
function londonDay(ms) {
  const p = {};
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(ms)).forEach(x => { p[x.type] = x.value; });
  return `${p.year}-${p.month}-${p.day}`;
}

// run({ env, jsDir, realFetch, log, now }) -> exit code (0 ok, 1 failure). Never throws.
async function run({ env = process.env, jsDir = path.join(__dirname, '..', 'js'), realFetch = (u, o) => fetch(u, o),
                     log = stderrLine, now = Date.now } = {}) {
  try {
    const s = core.openSession({ env, jsDir, realFetch, log, now, tag: TAG, scripts: SCRIPTS, readLists: READ_LISTS, write: WRITE });
    if (!s.ok) { log(s.message); return 1; }
    const { ctx, call } = s;

    ctx.__today = londonDay(now());
    const named = env.WEEK_ENDING ? String(env.WEEK_ENDING).trim() : '';
    let week;
    if (named) {
      ctx.__we = named;
      // A real Sunday (activityReminderWeekLabel is null for anything else), no later than this week's, no earlier than last
      // week's (an older reminder is cleared on the TP's first page load, N-604 STALE_WEEKS).
      const okWeek = call('activityReminderWeekLabel(__we) !== null && weeklyWeekRefusal(__we, __today) === null && ' +
        '__we >= addDaysISO(weeklyResolveWeek("this week", __today), -7)');
      if (!okWeek) { log('[reminder-worker] WEEK_ENDING must be a Sunday (YYYY-MM-DD), this week or last week'); return 1; }
      week = named;
    } else {
      week = call('weeklyResolveWeek("this week", __today)');
    }

    ctx.__week = week;
    const skipped = call('activityReminderWeekSkipped(__week)');
    if (skipped && !named) {
      log(`[reminder-worker] week ending ${week}: skipped (excluded week), nothing written`);
      return 0;
    }

    ctx.__dry = String(env.DRY_RUN || '').trim().toLowerCase() === 'true';
    ctx.__nowIso = new Date(now()).toISOString();
    const r = await call('writeActivityRemindersForWeek(__week, { dryRun: __dry, nowIso: () => __nowIso })');
    const tail = skipped ? '; listed as skipped, run by choice' : '';
    log(r.dryRun
      ? `[reminder-worker] week ending ${r.week}: ${r.tps} TPs (dry run: ${r.wouldCreate} would be created, ${r.skipped} skipped, nothing written)${tail}`
      : `[reminder-worker] week ending ${r.week}: ${r.tps} TPs (${r.created} created, ${r.skipped} skipped)${tail}`);
    return 0;
  } catch (e) {
    // Message only, capped: no stack. Graph error text can carry list names and ids, never row values.
    log(`[reminder-worker] failed: ${String(e && e.message ? e.message : e).slice(0, 200)}`);
    return 1;
  }
}

if (require.main === module) {
  run().then(code => { process.exitCode = code; });
}

module.exports = { run, londonDay, SCRIPTS, READ_LISTS, WRITE };
