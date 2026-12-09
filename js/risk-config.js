// js/risk-config.js — Director Mobile Risk screen: configuration (N-594 / MOB-4)
// Extends CONFIG (config.js); declarations only, nothing here is read at load time. Loaded by mobile.html only. Two modules read
// it (risk-logic.js rules, mobile-risk.js screen) and both are mobile-only, so it stays out of config.js (lint-shared-files ratchets
// that file's top-level keys), the briefing-config.js pattern.
//
//   STATE_MAX_MINUTES  how long the screen keeps its loaded data for fold / unfold re-renders before it reads again. Pull-to-refresh
//                      always reads again.
//   CAPS               rows shown in a list section before "Show all" (SECTION_ROWS), in the project detail (DRILL_BREACHES,
//                      DRILL_ROLES), and the projects named on the portfolio rejection strip (TOP_PROJECTS).
//   SECTIONS           the four list sections in draw order. `empty` is the quiet line shown when a checked section has nothing.
//   TEXT               every sentence template. {name} placeholders are filled by risk-logic.js / mobile-risk.js; all values are escaped
//                      at the point they are drawn.
//   BUNDLES            scripts mobile-risk.js injects after the first paint (mobileLoadBundle), in order, each skipped when already on
//                      the page. Fixed same-origin paths only: script-src is 'self' and no src is ever built from data. `rejection` is
//                      the file-level closure of rejectionIntelScopeRows / rejectionIntelSummary / rejectionIntelPageModel /
//                      rejectionIntelProjectStrip and getRejectionIntelInputs beyond mobile.html's own scripts. Add a file here when
//                      those gain a dependency.
CONFIG.RISK = {
  STATE_MAX_MINUTES: 10,
  CAPS: { SECTION_ROWS: 5, DRILL_BREACHES: 8, DRILL_ROLES: 8, TOP_PROJECTS: 3 },
  SECTIONS: [
    { key: 'rejections', label: 'Rejection insight',      empty: 'No rejections recorded',    unavailable: 'Rejection insight unavailable. Pull down to retry.', pending: 'Loading rejection insight' },
    { key: 'sla',        label: 'Ongoing SLA breaches',   empty: 'No ongoing SLA breaches',   unavailable: 'SLA breaches unavailable. Pull down to retry.' },
    { key: 'flagged',    label: 'Flagged roles',          empty: 'No flagged roles',          unavailable: 'Flagged roles unavailable. Pull down to retry.' },
    { key: 'projects',   label: 'Projects',               empty: 'No active projects',        unavailable: 'Projects unavailable. Pull down to retry.' },
  ],
  TEXT: {
    loadError:     'Could not load Risk.',
    showAll:       'Show all {n}',
    projectTitle:  'Project',
    notFound:      'This project is no longer on the list.',
    otherProject:  'Other project',
    notRated:      'Not rated',
    noOpenRoles:   'No open roles',
    rag:           { red: 'At risk', amber: 'Watch', green: 'On track', grey: 'Not rated' },
    cardCounts:    '{open} open · {flagged} flagged · {behind} behind pace',
    cardHealth:    'Health',
    cardSla:       'SLA',
    cardOngoing:   '{n} ongoing',
    flagStalled:   '{days} days in {stage} (budget {budget})',
    flagConversion: 'Low conversion',
    slaOngoing:    'Ongoing{days}, target {target}',
    slaOngoingDays: ': {days} days so far',
    slaOngoingWeekly: 'Ongoing: {worst}target {target}',
    slaLate:       'Late{days}, target {target}',
    slaLateDays:   ': took {days} days',
    slaEnded:      'Ended: {worst}target {target}',
    slaWorst:      'worst average {avg}, ',
    slaCounts:     '{met} of {evaluated} {noun} on target{running}',
    slaCountsNone: 'No {noun} evaluated in this period{running}',
    slaRunning:    ' · {n} running',
    slaNoTargets:  'No SLA targets are set for this project type.',
    metricOngoing: '{n} ongoing',
    detailSla:     'SLA performance',
    detailBreaches: 'Breaches',
    detailFlagged: 'Flagged roles',
    detailRejections: 'Rejection insight',
    noBreaches:    'No breaches in this period',
    stripCount:    '{n} rejections, all time',
    stripCountOne: '1 rejection, all time',
    stripTopReason: 'Top reason: {reason} ({pct}% of {n})',
    stripNotEnough: 'Not enough rejections yet to draw conclusions (needs {min}).',
    stripNoBenchmark: 'Benchmark unavailable',
    stripOffers:   'Offers {gap}',
    stripOffersFig: 'Offers {gap} ({offer} vs {bench})',
    stripWeakest:  'Weakest funnel step: {from} → {to}: {pct}% (vs {prior}%)',
    stripProjectOne: '{n} rejection',
    stripProjectMany: '{n} rejections',
    stripGapBelow: '▼ ',
    stripGapAbove: '▲ ',
  },
  BUNDLES: {
    rejection: ['js/rejection-engine.js', 'js/api-lci.js'],
  },
};
