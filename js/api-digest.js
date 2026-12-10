// js/api-digest.js — N-600 (MOB-10, epic N-590 "Director Mobile"): the morning digest's reads and its one write.
// Declarations only; nothing runs at load. Placement rule: Graph reads and writes live in the domain's api-<domain>.js.
//
// One caller, never a page: tools/digest-worker.js (the 08:00 GitHub Actions worker, app-only, behind its own Graph shim) calls
// writeDigestForDay. No page loads this file.
//
// NO SECOND IMPLEMENTATION. The reads are getTodayReads (api-today.js, N-593) unchanged; every line is decided by buildBriefing
// (briefing-logic.js); the wording is digestRender (digest-logic.js). The sign-offs line is not read at all (signoffs: false): the
// digest never loads the PDP or onboarding code, and the worker app has no grant on those lists. Data Health is not offered either.
// Needs, at call time: getItems / createItem / graphIsUniqueClash (graph-client.js), odataStr (utils.js), getTodayReads (api-today.js),
// buildBriefing (briefing-logic.js), digest-logic.js, digest-config.js.

// Queues one digest for London day `day` ('YYYY-MM-DD') for `opts.email`.
//   opts.email     required: who it is for (also the viewer the portfolio reads are scoped for; Admin sees every project)
//   opts.dryRun    read, render and count; create nothing
//   opts.resend    a deliberate second row for the same day: its key gets :<opts.resendTag> (the London HHMM)
// Idempotent: a row with the same TriggerKey in ANY status is left alone (a re-run must never trigger the flow twice), checked before
// the heavy reads. Throws when all four read slots fail (a grant or outage problem, not a briefing); one failed slot gives a digest
// whose line says "unavailable" (N-138). Never swallows a create failure: rows already written stay, and a re-run finishes the rest.
// Resolves { day, baselineDay, kind, counts, created, skipped, dryRun }: numbers and fixed words only, safe for a public log.
async function writeDigestForDay(day, opts = {}) {
  const D = CONFIG.DIGEST;
  const email = String(opts.email || '').trim().toLowerCase();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day))) throw new Error('writeDigestForDay needs a day, YYYY-MM-DD');
  if (!email) throw new Error('writeDigestForDay needs a recipient');
  const key = digestKey(day, opts.resend ? String(opts.resendTag || '') : '');
  const baselineDay = digestBaselineDay(day);
  const done = { day, baselineDay, kind: 'digest', counts: null, created: 0, skipped: 0, dryRun: !!opts.dryRun };

  // Select the key only: the rows hold the whole email, which this read must never pull.
  const have = await getItems(D.LIST, `fields/TriggerKey eq '${odataStr(key)}'`, 'TriggerKey');
  if (have.length) return Object.assign(done, { skipped: 1 });

  const reads = getTodayReads(email);
  const [core, people, goals, actions] = await Promise.all([reads.core, reads.people, reads.goals, reads.actions]);
  if (core === null && people === null && goals === null && actions === null) throw new Error('digest reads all failed');
  const briefing = buildBriefing({
    today: day, baseline: { day: baselineDay, kind: 'digest' },
    core, people, goals, actions, signoffs: false, health: false,
  });
  const r = digestRender(briefing, { day, baselineDay });
  done.kind = r.clear ? 'allclear' : 'digest';
  done.counts = r.counts;
  if (opts.dryRun) return done;

  try {
    await createItem(D.LIST, {
      Title: r.subject, TriggerKey: key, RecipientEmail: email, DigestDay: day, Status: D.STATUS_QUEUED,
      EmailHtml: r.emailHtml, TeamsText: r.teamsText,
    });
    done.created = 1;
  } catch (e) {
    // The unique TriggerKey refused a second row for the key: another run queued it between the check and the create. Already queued.
    if (!graphIsUniqueClash(e)) throw e;
    done.skipped = 1;
  }
  return done;
}
