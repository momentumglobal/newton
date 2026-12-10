// tools/digest-worker.js — N-600 (MOB-10, epic N-590 "Director Mobile"): the morning digest producer. Run by
// .github/workflows/morning-digest.yml at 08:00 London time on weekdays; queues ONE row a day in the Admin-only DigestQueue list holding
// the rendered email and the Teams text. A Power Automate flow (N-611) turns each row into the email and the Teams card; nothing here
// sends mail or posts to Teams. Node built-ins only: no npm install.
//
// NO SECOND IMPLEMENTATION. This file holds no briefing, baseline, skip-day or wording logic. It loads Newton's own scripts from this
// checkout into a vm context (tools/worker-core.js, shared with the other two workers) and calls writeDigestForDay() (js/api-digest.js),
// which calls buildBriefing() (js/briefing-logic.js) and digestRender() (js/digest-logic.js).
//
// Auth: the `Newton Digest Worker` Entra app, an app of its own (least privilege: list-level read grants on the lists the Today
// briefing reads, write on DigestQueue only). Client credentials, memory only. Env:
//   NEWTON_DIGEST_CLIENT_ID      the app (client) id (a GitHub repository variable)
//   NEWTON_DIGEST_CLIENT_SECRET  its client secret (a GitHub repository secret)
//   NEWTON_DIGEST_RECIPIENT      who the digest is for (a GitHub repository variable); also the viewer the reads are scoped for
//   GITHUB_EVENT_NAME            set by GitHub: 'schedule' = a scheduled run (weekends and SKIP_DAYS send nothing); anything else is a
//                                manual run, which bypasses both and says so in the log
//   DRY_RUN                      'true' = read, render and count, write nothing
//   RESEND                       'true' = a deliberate second row for the day (key gets the London HHMM)
//
// Public repo = public Actions logs. This file logs the day, the kind (digest or all clear) and counts ONLY: never a name, an email, a
// customer, a project, a key, a subject, a body, HTML, a row value, a token or the secret.
//
// The Graph shim (worker-core.js) is defence in depth on top of the Entra grants: GET / $batch of GETs for the lists below; POST (create
// only, never PATCH) to DigestQueue, and only a queued row with a dg: key for the one recipient; nothing else; all refused BEFORE any
// network call.
'use strict';

const path = require('path');
const core = require('./worker-core.js');

const TAG = 'digest-worker';
const CREDENTIAL_ENV = { id: 'NEWTON_DIGEST_CLIENT_ID', secret: 'NEWTON_DIGEST_CLIENT_SECRET' };
// Exactly the lists getTodayReads touches (the Today briefing's core, People, Goals and Actions reads), plus DigestQueue for the dedupe.
// No Notifications, no PDP or onboarding list: the digest has no sign-offs line.
const READ_LISTS = [
  'Projects', 'Roles', 'WeeklyActivity', 'Placements', 'RoleHeadcount', 'SLATargets', 'RoleHistory', 'RejectedOffers',
  'UserAssignments', 'People', 'BusinessGoals', 'BusinessActions', 'DigestQueue',
];
// Newton's scripts, in production order, from js/. config.js first. Declarations only; no DOM.
const SCRIPTS = [
  'config.js', 'actions.js', 'utils.js', 'project-types.js', 'headcount.js', 'permissions.js',
  'graph-client.js', 'api.js', 'api-access.js', 'analytics.js', 'api-headcount.js', 'sla-targets.js', 'sla-engine.js', 'api-sla.js',
  'people-logic.js', 'api-people.js', 'bizgoals-config.js', 'bizgoals-data.js', 'bizgoals-track.js', 'api-bizgoals.js',
  'briefing-config.js', 'briefing-logic.js', 'api-today.js', 'email-brand.js',
  'digest-config.js', 'digest-logic.js', 'api-digest.js',
];
// The only row this worker may create, for the one recipient. The values come from CONFIG.DIGEST (loaded above), never typed here.
function makeWrite(recipient) {
  const checkFields = (fields, cfg) => {
    const D = cfg && cfg.DIGEST;
    if (!D || !recipient) return false;
    return fields.Status === D.STATUS_QUEUED && typeof fields.TriggerKey === 'string' && fields.TriggerKey.startsWith(D.KEY_PREFIX + ':') &&
      String(fields.RecipientEmail || '').toLowerCase() === recipient;
  };
  return { list: 'DigestQueue', methods: ['POST'], checkFields };
}

function stderrLine(...args) { core.stderrLine(...args); }

// run({ env, jsDir, realFetch, log, now }) -> exit code (0 ok, 1 failure). Never throws.
async function run({ env = process.env, jsDir = path.join(__dirname, '..', 'js'), realFetch = (u, o) => fetch(u, o),
                     log = stderrLine, now = Date.now } = {}) {
  try {
    const recipient = String(env.NEWTON_DIGEST_RECIPIENT || '').trim().toLowerCase();
    const s = core.openSession({ env, jsDir, realFetch, log, now, tag: TAG, scripts: SCRIPTS, readLists: READ_LISTS,
      write: makeWrite(recipient), credentialEnv: CREDENTIAL_ENV });
    if (!s.ok) { log(s.message); return 1; }
    if (!recipient) { log(`[${TAG}] NEWTON_DIGEST_RECIPIENT is not set`); return 1; }
    const { ctx, call } = s;

    ctx.__ms = now();
    const day = call('digestLondonDay(__ms)');
    ctx.__day = day;
    const scheduled = String(env.GITHUB_EVENT_NAME || '') === 'schedule';
    const reason = call('digestSkipReason(__day)');
    if (reason && scheduled) {
      log(`[${TAG}] ${day}: skipped (${reason === 'weekend' ? 'weekend' : 'excluded day'}), nothing written`);
      return 0;
    }

    const flag = v => String(v || '').trim().toLowerCase() === 'true';
    ctx.__rcpt = recipient;
    ctx.__dry = flag(env.DRY_RUN);
    ctx.__resend = flag(env.RESEND);
    ctx.__hhmm = call('digestLondonHHMM(__ms)');
    const r = await call('writeDigestForDay(__day, { email: __rcpt, dryRun: __dry, resend: __resend, resendTag: __hhmm })');
    const c = r.counts;
    const counts = c ? `needsYou ${c.needsYou}, risk ${c.risk}, movement ${c.movement}, unavailable ${c.unavailable}` : 'already queued';
    const tail = reason ? `; ${reason === 'weekend' ? 'a weekend' : 'a skipped day'}, run by choice` : '';
    const kind = r.kind === 'allclear' ? 'all clear' : 'digest';
    log(r.dryRun
      ? `[${TAG}] ${r.day}: ${kind} (dry run: ${counts}; nothing written)${tail}`
      : `[${TAG}] ${r.day}: ${kind} (${counts}; ${r.created} created, ${r.skipped} skipped)${tail}`);
    return 0;
  } catch (e) {
    // Message only, capped: no stack. Graph error text can carry list names and ids, never row values.
    log(`[${TAG}] failed: ${String(e && e.message ? e.message : e).slice(0, 200)}`);
    return 1;
  }
}

if (require.main === module) {
  run().then(code => { process.exitCode = code; });
}

module.exports = { run, makeWrite, READ_LISTS, SCRIPTS, CREDENTIAL_ENV };
