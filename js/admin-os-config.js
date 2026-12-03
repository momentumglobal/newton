// js/admin-os-config.js — Admin OS page / sub-tab registry and guidance copy (N-583 / ADM-1).
// Extends CONFIG; loads on admin.html only, straight after config.js (pattern: lci-config.js, N-348).
// Pipeline-maintained copy (ADM-D5): edit here, never in a SharePoint list.
//   PAGES       — the sidebar pages and their sub-tabs. A page with one sub-tab shows no strip.
//   GUIDE       — per sub-tab: what it is for, and the admin routine (cadence + action).
//   PANEL_PURPOSE — one line per Data Health panel: what it is for / what to do when it flags.
CONFIG.ADMIN_OS = {
  DEFAULT_PAGE: 'access',
  PAGES: [
    { key: 'access', label: 'Access', subTabs: [
      { key: 'assignments', label: 'User Assignments' },
      { key: 'leadership',  label: 'Leadership Access' },
      { key: 'ghost',       label: 'Ghost Mode' },
    ] },
    { key: 'homepage', label: 'Homepage', subTabs: [
      { key: 'homepage', label: 'Homepage' },
    ] },
    { key: 'datahealth', label: 'Data Health', subTabs: [
      { key: 'dh-lists',   label: 'Lists & capacity',     panels: ['rowCounts', 'listGrowth', 'indexStatus', 'schemaCheck'] },
      { key: 'dh-quality', label: 'Data quality',         panels: ['dataIntegrity', 'headcountIntegrity', 'projectTeamIntegrity', 'weeklyAnomalies', 'slaTargets', 'onboardingPlans'] },
      { key: 'dh-people',  label: 'People & access data', panels: ['pdpIdentity', 'pdpAccess', 'projectTeamReport'] },
      { key: 'dh-system',  label: 'System health',        panels: ['graphHealth', 'errorTelemetry', 'diagRetention'] },
    ] },
  ],
  // Old hashes and action keys that still open the right place (ADM-D6).
  LEGACY_KEYS: { assignments: 'access', leadership: 'access', ghost: 'access', datahealth: 'datahealth' },
  GUIDE: {
    assignments: {
      purpose: 'Who can use Newton and with which role. Nobody has access until they have a row here. A user\'s projects come from the Project Team on each Project page.',
      routine: [
        { cadence: 'When someone joins', text: 'Add their assignment on day one.' },
        { cadence: 'When someone leaves', text: 'Set them Inactive the same day.' },
        { cadence: 'Monthly', text: 'Scan the list for leavers and wrong roles.' },   // [confirm]
      ],
    },
    leadership: {
      purpose: 'Company Dashboard access for leaders who do not have a full Newton role. Also the fallback for onboarding line managers and step assignees.',
      routine: [
        { cadence: 'Quarterly', text: 'Check the list against the leadership team and remove anyone who has left.' },   // [confirm]
      ],
    },
    ghost: {
      purpose: 'See Newton exactly as a real user sees it, to test a change or reproduce a bug. Admins only.',
      routine: [
        { cadence: 'Every use', text: 'Exit Ghost Mode when you are done. DM and TP ghosts need a project picked first.' },
      ],
    },
    homepage: {
      purpose: 'The scrolling announcement and the seasonal effect every user sees on the home screen.',
      routine: [
        { cadence: 'When an announcement expires', text: 'Clear it.' },
        { cadence: 'Each season', text: 'Switch the effect, or turn it off.' },   // [confirm]
      ],
    },
    'dh-lists': {
      purpose: 'SharePoint list size, growth and schema. Catches the 5,000-row limit and broken columns before users see errors.',
      routine: [
        { cadence: 'First working day of the month', text: 'Open this tab. It records the month\'s List Growth snapshot.' },   // [confirm]
        { cadence: 'Any Amber list', text: 'Index the columns shown in Index Status.' },
        { cadence: 'After any SharePoint column change', text: 'Check Schema Check is clean.' },
      ],
    },
    'dh-quality': {
      purpose: 'Checks that should read zero. A non-zero row is bad data to fix at its source.',
      routine: [
        { cadence: 'Weekly, Monday', text: 'After Friday activity logs, clear WeeklyActivity anomalies (fix with the TP, or Acknowledge) and confirm every integrity check reads zero.' },   // [confirm]
        { cadence: 'When a project type is added', text: 'Set its SLA targets.' },
      ],
    },
    'dh-people': {
      purpose: 'People identity (work emails, line managers) and PDP / Project Team access data that PDP, onboarding and My Team depend on.',
      routine: [
        { cadence: 'Monthly, and before each PDP cycle opens', text: 'Clear Identity and PDP access issues.' },   // [confirm]
        { cadence: 'After staffing changes', text: 'Run the Project Team report.' },
      ],
    },
    'dh-system': {
      purpose: 'Graph throttling, client errors and Diagnostics storage.',
      routine: [
        { cadence: 'Weekly', text: 'Review Error Telemetry. Acknowledge known groups and raise a backlog task for new ones.' },   // [confirm]
        { cadence: 'Monthly', text: 'Check Graph health for throttling. Purge Diagnostics if retention says so.' },
      ],
    },
  },
  PANEL_PURPOSE: {
    rowCounts:            'Watches every list against the 5,000-row limit. When a list goes Amber, index its filter columns (Index Status) before it breaks.',
    listGrowth:           'Shows how fast each list grows and when it will hit the limit. When a list is flagged, plan an archive or the delta baseline change.',
    indexStatus:          'Confirms the columns Newton filters on are indexed. When one is missing, index it in SharePoint list settings.',
    schemaCheck:          'Compares each list\'s columns with what Newton expects. When a row differs, fix the column in SharePoint (name, type or missing).',
    dataIntegrity:        'Counts WeeklyActivity rows with a missing project or week ending. Should be zero; when it is not, fix the rows at source.',
    headcountIntegrity:   'Checks role headcount rows against roles and placements. Should be zero; open Show on a flagged check to see the rows.',
    projectTeamIntegrity: 'Checks Project Team rows for gaps and clashes. Should be zero; open Show on a flagged check to see which projects.',
    weeklyAnomalies:      'Flags impossible funnels and quiet roles in logged activity. Fix with the Talent Partner, or Acknowledge a known case.',
    slaTargets:           'Company SLA defaults and per-project overrides. Seed defaults when a project type is added; fix any project with all-blank targets.',
    onboardingPlans:      'Checks onboarding plans for missing people, templates and assignees. Should be zero; open Show on a flagged check.',
    pdpIdentity:          'Makes sure each person has a WorkEmail and a line manager. Preview, then Apply, step 1 before step 2.',
    pdpAccess:            'Checks the PDP access flow has locked every record. Run the check; Re-point only when it lists drift.',
    projectTeamReport:    'Reconciles Project Team against User Assignments. Run it after staffing changes and download the CSV to fix.',
    graphHealth:          'Shows Graph throttling and duplicate-read rates over the last days. Watch the Amber flags; raise a backlog task if they persist.',
    errorTelemetry:       'Groups client errors by message. Acknowledge known ones; raise a backlog task for anything new.',
    diagRetention:        'Shows how much Diagnostics history is held. Purge old rows when the preview says so.',
  },
};
