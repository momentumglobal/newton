// js/briefing-config.js — Director Mobile Today briefing: configuration (N-593 / MOB-3)
// Extends CONFIG (config.js); declarations only, nothing here is read at load time. Loaded by mobile.html only
// (the N-600 digest worker will load it from the repo checkout). One module reads it: briefing-logic.js (rules)
// and mobile-today.js (screen), so it stays out of config.js (lint-shared-files ratchets that file's top-level keys).
//
//   BASELINE   what "since you last opened" means. A visit starts on the first Today render after VISIT_GAP_MINUTES
//              without one; the baseline of a visit is the previous visit's start, held for the whole visit, clamped to
//              MAX_DAYS; no usable previous visit (first open, blocked storage, too old) = FALLBACK_HOURS ago.
//              STORAGE_PREFIX + lower-cased email is the one device-local key: timestamps only.
//   TOP_N      names listed on a line before "+N more".
//   WEEK_STARTS_ON  0 = Sunday ... 1 = Monday: the "this week" of the Joiners line.
//   GROUPS     the four groups, in draw order.
//   LINES      one row per briefing line, in draw order inside its group. `tab` is the MOBILE_SCREENS key a tap opens;
//              `detail.kind` is what that screen's drill-down will read (nothing consumes it before N-594/595/597);
//              `focus` (N-594) is the section of the target tab a tap lands on (Risk: 'sla', 'flagged').
//              Templates: {n} count, {new} newly counted, {stuck} / {conversion} flag reasons, {names} up to TOP_N names.
//   PARTS      the two halves of the Offers and rejections line.
//   BUNDLES    scripts mobile-today.js injects after the first paint, in order, each skipped when already on the page. Fixed
//              same-origin paths only: script-src is 'self' and no src is ever built from data. `signoffs` is the file-level
//              dependency closure of api-pdp.js / api-onboarding-team.js beyond mobile.html's own scripts, in my-momentum.html's
//              load order (pdp-seed.js left out: only the Seed defaults button reads it). Add a file here when those files gain a dependency.
CONFIG.BRIEFING = {
  BASELINE: { FALLBACK_HOURS: 24, MAX_DAYS: 7, VISIT_GAP_MINUTES: 120, STORAGE_PREFIX: 'newton_briefing_seen:' },
  TOP_N: 3,
  WEEK_STARTS_ON: 1,
  DAYS_SHORT: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  NAMES_MORE: ' +{n} more',
  TEXT: {
    visitCaption:    'Since you last opened',
    fallbackCaption: 'Last 24 hours',
    pending:         'Checking',
    unavailable:     'unavailable. Pull down to retry.',
    clearHead:       'Nothing to report',
    clearAll:        'Nothing needs you right now.',
    healthIdle:      'Data Health: tap to check',
    healthRunning:   'Data Health: checking',
    healthClear:     'Data Health: no flags',
    healthFlags:     'Data Health: {red} red, {amber} amber, {info} info',
    healthFailed:    'Data Health check could not run. Tap to retry.',
    healthChecked:   'Checked at {time}',
  },
  GROUPS: [
    { key: 'needsYou', label: 'Needs you' },
    { key: 'risk',     label: 'Delivery risk' },
    { key: 'movement', label: 'What moved' },
    { key: 'health',   label: 'System' },
  ],
  LINES: [
    { key: 'signoffs', group: 'needsYou', tab: 'actions', label: 'Sign-offs', severity: 'warn',
      detail: { kind: 'signoffs' }, names: true,
      one: '1 sign-off awaiting you', many: '{n} sign-offs awaiting you' },
    { key: 'actionsOverdue', group: 'needsYou', tab: 'prep', label: 'Goals & Actions', severity: 'warn',
      detail: { kind: 'goals' },
      one: '1 overdue goal or action', many: '{n} overdue goals and actions',
      newTail: ' · {new} newly overdue' },
    { key: 'slaBreaches', group: 'risk', tab: 'risk', label: 'SLA breaches', severity: 'danger',
      detail: { kind: 'project' }, names: true, focus: 'sla',
      one: '1 ongoing SLA breach', many: '{n} ongoing SLA breaches',
      zeroNew: '{new} new SLA breaches, none ongoing', zeroNewOne: '1 new SLA breach, none ongoing',
      newTail: ' · {new} new' },
    { key: 'flaggedRoles', group: 'risk', tab: 'risk', label: 'Flagged roles', severity: 'warn',
      detail: { kind: 'flagged' }, caption: 'Current state', focus: 'flagged',
      one: '1 open role flagged ({stuck} stalled in stage, {conversion} low conversion)',
      many: '{n} open roles flagged ({stuck} stalled in stage, {conversion} low conversion)' },
    { key: 'offersRejections', group: 'movement', tab: 'risk', label: 'Offers and rejections', severity: 'info',
      detail: { kind: 'movement' } },
    { key: 'joiners', group: 'movement', tab: 'team', label: 'Joiners', severity: 'info',
      detail: { kind: 'person' }, names: true,
      one: '1 joiner this week', many: '{n} joiners this week' },
    { key: 'dataHealth', group: 'health', tab: null, label: 'Data Health', severity: 'info',
      detail: { kind: 'health' } },
  ],
  PARTS: {
    offers:     { one: '1 offer accepted', many: '{n} offers accepted' },
    rejections: { one: '1 rejection', many: '{n} rejections', unavailable: 'rejections unavailable' },
  },
  BUNDLES: {
    signoffs: [
      'js/project-team.js', 'js/pdp-config.js', 'js/pdp-identity.js', 'js/onboarding-config.js', 'js/pdp-data.js',
      'js/pdp-cycle.js', 'js/pdp-prep.js', 'js/pdp-reminders.js', 'js/pdp-team.js', 'js/pdp-track.js',
      'js/pdp-assess.js', 'js/pdp-calibrate.js', 'js/checklist-logic.js', 'js/onboarding-logic.js',
      'js/onboarding-team.js', 'js/email-brand.js', 'js/onboarding-welcome.js', 'js/onboarding-reminders.js',
      'js/api-pdp-core.js', 'js/api-pdp.js', 'js/api-checklists.js', 'js/api-onboarding.js',
      'js/api-onboarding-team.js', 'js/notifications.js',
    ],
    // N-608: the tap-to-run Data Health row. Only what neither mobile.html nor the `signoffs` bundle has (the Admin Overview's
    // reads and rules); mobileTodayHealth waits for the signoffs bundle first, so project-team.js, pdp-identity.js, onboarding-logic.js
    // and api-onboarding.js come from there. Add a file here when health-reads.js gains a dependency.
    health: [
      'js/admin-os-config.js', 'js/list-growth.js', 'js/diag-retention.js', 'js/api-admin.js', 'js/api-home.js',
      'js/admin-overview-logic.js', 'js/health-reads.js',
    ],
  },
};
