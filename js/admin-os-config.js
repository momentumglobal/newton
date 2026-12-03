// js/admin-os-config.js — Admin OS page / sub-tab registry and guidance copy (N-583 / ADM-1).
// Extends CONFIG; loads on admin.html only, straight after config.js (pattern: lci-config.js, N-348).
// Pipeline-maintained copy (ADM-D5): edit here, never in a SharePoint list.
//   PAGES       — the sidebar pages and their sub-tabs. A page with one sub-tab shows no strip.
//   GUIDE       — per sub-tab: what it is for, and the admin routine (cadence + action).
//   PANEL_PURPOSE — one line per Data Health panel: what it is for / what to do when it flags.
CONFIG.ADMIN_OS = {
  // N-587 (ADM-5): columns the app WRITES but never reads, so no projection lists them. Schema Check treats them as expected:
  // never "Unexpected", and "Missing" if the column is deleted from SharePoint. Keyed by list (base column names). A diff that
  // starts writing a new column nobody reads adds it here. Legacy columns are deleted in SharePoint, never listed here.
  SCHEMA_KNOWN_WRITE_ONLY: {
    Notifications:  ['RoleTitle', 'CustomerName', 'TalentPartnerName', 'DeliveryManagerName', 'SamePerson'],
    WeeklyActivity: ['Source', CONFIG.GRAPH_RETRY.keyedCreates.WeeklyActivity],   // the key column is named once, in config.js (lint-weeklyactivity-writes, N-568)
  },
  DEFAULT_PAGE: 'overview',   // N-584 (ADM2-D4): Overview is the landing page
  PAGES: [
    { key: 'overview', label: 'Overview', subTabs: [
      { key: 'overview', label: 'Overview' },
    ] },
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
    overview: {
      purpose: 'Everything on the Newton backend that needs you, worst first, plus the headline numbers from Access, Homepage and Data Health. Click a flag to open the panel that fixes it.',
      routine: [
        { cadence: 'Each visit', text: 'Clear anything Red, then Amber. Info items can wait for the routine on their tab.' },
        { cadence: 'First visit of the month', text: 'Opening Overview also records the month\'s List Growth snapshot.' },
      ],
    },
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
  // N-584 (ADM-2): the Overview landing page. Severity order and the copy for each flag; thresholds are
  // read from their owners (LIST_ROW_COUNT_WARNING_THRESHOLD, LIST_GROWTH, DIAGNOSTICS) and not repeated here.
  //   CACHE_MS              re-entering Overview within this reuses the last run (Refresh bypasses it)
  //   LIST_HARD_LIMIT       SharePoint's list view threshold: a filtered read on an unindexed column fails past it
  //   LIST_TOP_N            lists shown in the List capacity block
  //   FORECAST_WARN_MONTHS  a list forecast to reach the warning threshold within this many months is Amber
  //   ERROR_RECENT_DAYS     an Error Telemetry group seen within this many days counts as a flag
  //   FLAGS                 key -> { severity, label, sub, panel }. sub = the routable key the flag opens.
  OVERVIEW: {
    CACHE_MS: 30000,
    LIST_HARD_LIMIT: 5000,
    LIST_TOP_N: 5,
    FORECAST_WARN_MONTHS: 6,
    ERROR_RECENT_DAYS: 7,
    SEVERITY_ORDER: ['red', 'amber', 'info'],
    FLAGS: {
      checkFailed:        { severity: 'red',   label: 'A check could not run',                     sub: 'dh-lists',   panel: '' },
      listOverLimit:      { severity: 'red',   label: 'Lists past the 5,000-row limit',             sub: 'dh-lists',   panel: 'rowCounts' },
      schemaDrift:        { severity: 'red',   label: 'Lists whose columns differ from Newton',     sub: 'dh-lists',   panel: 'schemaCheck' },
      waIntegrity:        { severity: 'red',   label: 'WeeklyActivity rows missing project or week', sub: 'dh-quality', panel: 'dataIntegrity' },
      headcountIntegrity: { severity: 'red',   label: 'Headcount integrity issues',                  sub: 'dh-quality', panel: 'headcountIntegrity' },
      teamIntegrity:      { severity: 'red',   label: 'Project Team integrity issues',               sub: 'dh-quality', panel: 'projectTeamIntegrity' },
      onboardingPlans:    { severity: 'red',   label: 'Onboarding plan issues',                      sub: 'dh-quality', panel: 'onboardingPlans' },
      listNearLimit:      { severity: 'amber', label: 'Lists at the warning threshold',              sub: 'dh-lists',   panel: 'rowCounts' },
      listForecast:       { severity: 'amber', label: 'Lists forecast to reach the threshold soon',  sub: 'dh-lists',   panel: 'listGrowth' },
      indexMissing:       { severity: 'amber', label: 'Filter columns not indexed',                  sub: 'dh-lists',   panel: 'indexStatus' },
      anomalies:          { severity: 'amber', label: 'Open WeeklyActivity anomalies',               sub: 'dh-quality', panel: 'weeklyAnomalies' },
      slaTargets:         { severity: 'amber', label: 'SLA targets need setting up',                 sub: 'dh-quality', panel: 'slaTargets' },
      pdpIdentity:        { severity: 'amber', label: 'People identity issues',                      sub: 'dh-people',  panel: 'pdpIdentity' },
      teamColumns:        { severity: 'amber', label: 'Assignments columns missing for Project Team', sub: 'dh-people',  panel: 'projectTeamReport' },
      graphThrottle:      { severity: 'amber', label: 'Graph throttling or duplicate reads over watch level', sub: 'dh-system', panel: 'graphHealth' },
      recentErrors:       { severity: 'amber', label: 'Client error groups seen recently',           sub: 'dh-system',  panel: 'errorTelemetry' },
      diagPurge:          { severity: 'info',  label: 'Diagnostics rows ready to purge',             sub: 'dh-system',  panel: 'diagRetention' },
      noAccess:           { severity: 'info',  label: 'Lists this account cannot read',              sub: 'dh-lists',   panel: 'rowCounts' },
    },
  },
};
