// tools/snapshot-worker.js — N-086.1: the weekly Snapshots writer. Run by .github/workflows/snapshots-weekly.yml
// on Mondays from 09:07 UK time (five slots, N-614); writes the week that has just ended. Node built-ins only: no npm install.
//
// NO SECOND IMPLEMENTATION. This file contains no metric, filter or row logic. It loads Newton's own scripts
// from this checkout into a vm context (tools/worker-core.js, N-605: shared with tools/reminder-worker.js) and calls
// writeSnapshotsForWeek() (js/api-snapshots.js) — the function the Admin "Write Snapshot Now" button calls.
//
// Auth: an Entra app registration of its own, client credentials, access token in memory only. The
// credential is NEVER written anywhere. Env:
//   NEWTON_WORKER_CLIENT_ID      the app (client) id (a GitHub repository variable)
//   NEWTON_WORKER_CLIENT_SECRET  its client secret (a GitHub repository secret)
//   WEEK_ENDING                  optional 'YYYY-MM-DD' Sunday; default = the Sunday just gone
//   GITHUB_EVENT_NAME            set by Actions; 'schedule' or 'repository_dispatch' (the Power Automate trigger, N-618) = skipExisting
//                                (N-614): rows that already exist are left alone, so only the first slot writes. Anything else (a manual
//                                run) updates the rows as before.
//
// Public repo = public Actions logs. This file logs the week, counts and project ids ONLY: never a customer
// name (project titles are customer names), a row value, a token or the secret.
//
// The Graph shim (worker-core.js) is defence in depth on top of the Entra grant: GET / $batch of GETs for the read lists,
// POST / PATCH to Snapshots only, nothing else, all refused BEFORE any network call.
'use strict';

const path = require('path');
const core = require('./worker-core.js');

const TAG = 'snapshot-worker';
const WRITE_LIST = 'Snapshots';
// The lists the worker may read: exactly what writeSnapshotsForWeek() reads.
const READ_LISTS = ['Projects', 'Roles', 'RoleHeadcount', 'RoleHistory', 'WeeklyActivity', 'Placements', 'Snapshots'];
// Newton's scripts, in production order, from js/. config.js first. Declarations only; no DOM.
const SCRIPTS = [
  'config.js', 'actions.js', 'utils.js', 'project-types.js', 'headcount.js', 'permissions.js',
  'graph-client.js', 'api.js', 'api-headcount.js', 'analytics.js',
  'snapshots-logic.js', 'api-snapshots.js',
];
const WRITE = { list: WRITE_LIST, methods: ['POST', 'PATCH'] };

function stderrLine(...args) { core.stderrLine(...args); }

// The Snapshots shim and token source, with this worker's lists filled in (the signatures the N-086.1 checks use).
function createWorkerFetch({ getConfig, realFetch, log = stderrLine }) {
  return core.createWorkerFetch({ getConfig, realFetch, log, tag: TAG, readLists: READ_LISTS, write: WRITE });
}
const createTokenSource = core.createTokenSource;

// run({ env, jsDir, realFetch, log, now }) -> exit code (0 ok, 1 failure). Never throws.
async function run({ env = process.env, jsDir = path.join(__dirname, '..', 'js'), realFetch = (u, o) => fetch(u, o),
                     log = stderrLine, now = Date.now } = {}) {
  try {
    const s = core.openSession({ env, jsDir, realFetch, log, now, tag: TAG, scripts: SCRIPTS, readLists: READ_LISTS, write: WRITE });
    if (!s.ok) { log(s.message); return 1; }
    const { ctx, call } = s;

    let weekEnding = env.WEEK_ENDING ? String(env.WEEK_ENDING).trim() : '';
    if (weekEnding) {
      ctx.__we = weekEnding;
      if (!call('isValidWeekEnding(__we)')) { log('[snapshot-worker] WEEK_ENDING must be a Sunday, YYYY-MM-DD'); return 1; }
    } else {
      ctx.__now = now();
      weekEnding = call('lastCompletedWeekEnding(__now)');
    }

    ctx.__we = weekEnding;
    const ev = String(env.GITHUB_EVENT_NAME || ''), automatic = ev === 'schedule' || ev === 'repository_dispatch';
    ctx.__skip = automatic;
    const res = await call('writeSnapshotsForWeek(__we, { skipExisting: __skip })');
    log(`[snapshot-worker] week ending ${res.weekEnding}: ${res.written} projects (${res.created} created, ${res.updated} updated, ${res.skipped} skipped); project ids ${res.projectIds.join(',') || 'none'}`);
    return 0;
  } catch (e) {
    // Message only, capped: no stack. Graph error text can carry list names and ids, never row values.
    log(`[snapshot-worker] failed: ${String(e && e.message ? e.message : e).slice(0, 200)}`);
    return 1;
  }
}

if (require.main === module) {
  run().then(code => { process.exitCode = code; });
}

module.exports = { run, createWorkerFetch, createTokenSource, SCRIPTS, READ_LISTS };
