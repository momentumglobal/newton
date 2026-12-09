// js/prep-config.js — Director Mobile Prep tab: configuration (N-596 / MOB-6)
// Extends CONFIG (config.js); declarations only, nothing here is read at load time. Loaded by mobile.html only. Two modules read it
// (prep-logic.js rules, mobile-prep.js screen) and both are mobile-only, so it stays out of config.js (lint-shared-files ratchets that
// file's top-level keys), the team-config.js pattern.
//
//   SECTIONS         the Prep list in draw order: { key, label, task, ready }. `ready: false` draws a "built in <task>" placeholder row;
//                    N-609 (Project) and N-610 (Board) flip their own entry.
//   ACTIVITY_WEEKS   how many week-ending rows the 1:1 recent-activity block shows, counting the week in progress (Chris, 9 Dec 2026: 4).
//   CAPS             rows shown before "Show all": goals, open roles, stage moves.
//   TEXT             every sentence template. {name} placeholders are filled by prep-logic.js / mobile-prep.js; all values are escaped
//                    where they are drawn.
CONFIG.PREP = {
  SECTIONS: [
    { key: 'oneToOne', label: '1:1',     task: 'N-596', ready: true },
    { key: 'project',  label: 'Project', task: 'N-609', ready: false },
    { key: 'board',    label: 'Board',   task: 'N-610', ready: false },
  ],
  ACTIVITY_WEEKS: 4,
  CAPS: { GOALS: 6, ROLES: 6, STAGE_MOVES: 8 },
  TEXT: {
    loadError:       'Could not load Prep.',
    showAll:         'Show all {n}',
    pageTitle:       'Prep',
    personTitle:     'Person',
    notFound:        'That person is not in the list any more.',
    pending:         'Loading',
    unavailable:     'unavailable',
    oneToOneEmpty:   'No Delivery Managers or Talent Partners found',
    soon:            'Built in {task}',
    soonTitle:       { project: 'Project one-pager', board: 'Board one-pager' },
    openFromTeam:    'Open 1:1 prep',
    sections:        { scorecard: 'Scorecard', goals: 'PDP goals', onboarding: 'Onboarding', roles: 'Open roles', recent: 'Recent activity', moves: 'Stage moves' },
    goalsUnavailable: 'PDP goals unavailable',
    noGoals:         'No open goals.',
    goalMeta:        '{category} · target {date}',
    goalMetaNoDate:  '{category}',
    pdpNext:         'Next meeting: {label}, due {due}',
    noRoles:         'No open roles.',
    rolesUnavailable: 'Open roles unavailable',
    rolesCounts:     '{open} open · {flagged} flagged',
    recentNa:        'Activity is logged by Talent Partners.',
    recentUnavailable: 'Activity unavailable',
    weekLabel:       'Week ending {day}',
    weekNow:         'Week ending {day} (this week)',
    weekNone:        'No activity logged',
    weekZero:        'No counts logged',
    movesNone:       'No stage moves in the last {weeks} weeks.',
    movesUnavailable: 'Stage moves unavailable',
    moveLine:        '{role}: {from} → {to}',
    moveStart:       '{role}: started in {to}',
    moveDay:         '{day}',
    managerLine:     'Reports to {name}',
    startedLine:     'Started {date}',
  },
};
