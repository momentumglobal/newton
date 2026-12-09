// js/approvals-config.js — Director Mobile Approvals inbox: configuration (N-597 / MOB-7)
// Extends CONFIG (config.js); declarations only, nothing here is read at load time. Loaded by mobile.html only. Two modules read it
// (approvals-logic.js rules, mobile-actions.js screen) and both are mobile-only, so it stays out of config.js (lint-shared-files ratchets
// that file's top-level keys), the team-config.js pattern.
//
//   STATE_MAX_MINUTES  how long the screen keeps its loaded data for fold / unfold re-renders before it reads again. Pull-to-refresh and
//                      every write read again.
//   GROUPS             the two groups in draw order. `empty` is the quiet line for a settled group with nothing in it; `unavailable` a
//                      failed read; `off` the PDP gate being off; `readonly` Admin preview / Ghost Mode (nothing can be signed).
//   CAPS               goals and actions shown in the PDP detail before "+N more".
//   TEXT               every sentence. {name} placeholders are filled by mobile-actions.js; all values are escaped where they are drawn.
//                      Onboarding sign-off labels are not copied here: they come from CONFIG.ONBOARDING.TEAM_TEXT via onbTeamActions.
//   SIGN_LABELS        the button on the detail, per sign-off kind. CONFIRM is the sentence shown before the write, per kind (PDP uses the
//                      desktop words).
CONFIG.APPROVALS = {
  STATE_MAX_MINUTES: 5,
  GROUPS: [
    { key: 'pdp',        label: 'PDP sign-offs',
      empty: 'Nothing waiting for you', unavailable: 'Could not read PDP sign-offs.',
      off: 'PDP is not live yet.', readonly: 'PDP is in preview: sign-offs are read-only.' },
    { key: 'onboarding', label: 'Onboarding sign-offs',
      empty: 'Nothing waiting for you', unavailable: 'Could not read onboarding sign-offs.',
      off: '', readonly: 'Onboarding is in preview: sign-offs are read-only.' },
  ],
  CAPS: { DRILL_GOALS: 5, DRILL_ACTIONS: 5 },
  SIGN_LABELS: { pdp: 'Sign off', roleplay: 'Sign off role-play', day30: 'Sign off Day-30 review', countersign: 'Countersign plan' },
  CONFIRM: {
    pdp:         'You are confirming the agreed record is accurate. The record locks and this cannot be undone.',
    roleplay:    'This records your sign-off. You can withdraw it from Newton on desktop until the next sign-off is given.',
    day30:       'This records your sign-off. You can withdraw it from Newton on desktop until the countersign is given.',
    countersign: 'Countersigning closes the plan as Complete and cannot be undone.',
  },
  TEXT: {
    loadError:     'Could not load Approvals.',
    detailError:   'Could not open this sign-off.',
    title:         'Approvals',
    itemTitle:     'Sign-off',
    pending:       'Loading…',
    allEmpty:      'Nothing to sign off.',
    notFound:      'That item is no longer waiting for you.',
    heldOn:        'held {date}',
    heldNoDate:    'held',
    waitingToday:  'held today',
    waitingDay:    'waiting 1 day',
    waitingDays:   'waiting {n} days',
    employeeSigned:    'Employee signed',
    employeeNotSigned: 'Employee not signed',
    onbDay:        'Day {day} · {track}',
    onbTrack:      '{track}',
    sections:      { meeting: 'Meeting', goals: 'Goals agreed', actions: 'Actions agreed', plan: 'Plan', signoffs: 'Sign-offs' },
    managerLine:   'Line manager: {name}',
    heldLine:      'Held {date}',
    employeeYes:   'Employee has signed',
    employeeNo:    'Employee has not signed yet',
    noGoals:       'No goals recorded in this meeting.',
    noActions:     'No actions recorded in this meeting.',
    actionDue:     'due {date}',
    more:          '+{n} more on desktop',
    scoredNote:    'Signing locks the agreed scores.',
    startedLine:   'Started {date}',
    progress:      '{done} of {total} steps done ({pct}%)',
    overdue:       '{n} overdue',
    signed:        'Signed',
    signedBy:      'Signed by {name}',
    notSigned:     'Not signed',
    notYours:      'Not yours to sign',
    confirm:       'Confirm sign-off',
    cancel:        'Cancel',
    working:       'Signing…',
    reasons: {
      signed:   'This meeting is already signed off.',
      readOnly: 'Sign-offs are read-only right now.',
      notYours: 'You are not this person’s line manager or CSD.',
    },
    toasts: {
      signed:       'Signed off.',
      countersigned:'Countersigned. The plan is complete.',
      stepWarning:  'Signed off, but the linked checklist step was not ticked. Tick it on desktop.',
      failed:       'Could not sign off.',
    },
  },
};
