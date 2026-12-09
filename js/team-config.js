// js/team-config.js — Director Mobile Team screen: configuration (N-595 / MOB-5)
// Extends CONFIG (config.js); declarations only, nothing here is read at load time. Loaded by mobile.html only. Two modules read
// it (team-logic.js rules, mobile-team.js screen) and both are mobile-only, so it stays out of config.js (lint-shared-files ratchets
// that file's top-level keys), the risk-config.js pattern.
//
//   STATE_MAX_MINUTES  how long the screen keeps its loaded data for fold / unfold re-renders before it reads again. Pull-to-refresh
//                      always reads again.
//   PERIOD             the scorecard period (a CONFIG.MY_MOMENTUM.SCORECARD.PERIODS key): the desktop default, the rolling quarter.
//   GROUPS             the two groups in draw order and the People.Level values in each (Chris, 9 Dec 2026: DM = SDM; TP = PTP, STP, TP).
//                      A Level in no group (CSD) never appears.
//   ROW_METRICS        the computeFunnelScorecard row labels a TP row shows as its headline.
//   CAPS               rows shown in a group before "Show all" (GROUP_ROWS), roles and PDP meetings shown in the person detail.
//   ATTENTION_ORDER    the sort of rows inside a group, most urgent first: overdue = PDP meeting overdue, sign = a sign-off waits for the
//                      viewer (PDP or onboarding), flagged = at least one flagged open role, prep = employee prep submitted, due = PDP
//                      meeting due, onboardingOverdue = overdue onboarding steps.
//   PDP_CHIPS          the PDP chip per pdpTeamRows `attention`: words and the dot colour that repeats them.
//   TEXT               every sentence template. {name} placeholders are filled by team-logic.js / mobile-team.js; all values are escaped
//                      at the point they are drawn.
CONFIG.TEAM = {
  STATE_MAX_MINUTES: 10,
  PERIOD: 'quarter',
  GROUPS: [
    { key: 'dm', label: 'Delivery Managers', levels: ['SDM'],               empty: 'No Delivery Managers found' },
    { key: 'tp', label: 'Talent Partners',   levels: ['PTP', 'STP', 'TP'],  empty: 'No Talent Partners found' },
  ],
  ROW_METRICS: ['Hires', 'Submission conversion', 'Interview-to-offer'],
  CAPS: { GROUP_ROWS: 8, DRILL_ROLES: 8, DRILL_MEETINGS: 4 },
  ATTENTION_ORDER: ['overdue', 'sign', 'flagged', 'prep', 'due', 'onboardingOverdue', 'none'],
  PDP_CHIPS: {
    overdue:  { text: 'PDP overdue',     dot: 'red' },
    sign:     { text: 'PDP to sign',     dot: 'amber' },
    prep:     { text: 'PDP prep ready',  dot: 'amber' },
    due:      { text: 'PDP due',         dot: 'amber' },
    done:     { text: 'PDP on track',    dot: 'green' },
    upcoming: { text: 'PDP on track',    dot: 'green' },
    none:     { text: 'No PDP meetings', dot: 'grey' },
  },
  TEXT: {
    loadError:        'Could not load Team.',
    showAll:          'Show all {n}',
    personTitle:      'Person',
    notFound:         'That person is not in the list any more.',
    pending:          'Loading',
    unavailable:      'unavailable',
    scorecardNa:      '—',
    scorecardNaNote:  'Scorecards are talent-partner funnels.',
    scorecardNone:    'No activity this period',
    scorecardUnavailable: 'Scorecard unavailable',
    rolesNone:        'No open roles',
    rolesCounts:      '{open} open · {flagged} flagged',
    rolesUnavailable: 'Open roles unavailable',
    onbDay:           'Onboarding day {day} · {pct}%',
    onbOverdue:       '{n} overdue',
    onbSign:          'Needs your sign-off',
    sections:         { scorecard: 'Scorecard', pdp: 'Development & Performance', onboarding: 'Onboarding', roles: 'Open roles' },
    noPdp:            'No PDP meetings this cycle.',
    pdpOff:           'Development & Performance is not available.',
    noOnboarding:     'No onboarding plan.',
    noRoles:          'No open roles.',
    pdpCounts:        '{done} of {total} meetings held · {overdue} overdue · {due} due',
    pdpNext:          'Next: {label}, due {due}',
    pdpToSign:        'A held meeting needs your sign-off.',
    onbProgress:      '{done} of {total} steps done · {overdue} overdue',
    onbNext:          'Next: {label}, due {due}',
    signedBy:         'Signed',
    notSigned:        'Not signed',
    managerLine:      'Reports to {name}',
    startedLine:      'Started {date}',
    stalled:          '{days} days in {stage} (budget {budget})',
    lowConversion:    'Low conversion',
    rag:              { green: 'On track', amber: 'Watch', red: 'At risk', grey: 'Not rated' },
  },
};
