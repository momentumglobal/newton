// js/config.js — App configuration and role helpers

// N-352: the one place a role id is typed for page access. Declared outside
// CONFIG because CONFIG.COMMAND_BAR_PAGES (inside the literal) needs it while
// the literal is still being built; everywhere else read CONFIG.ROLE_IDS.
// The values are the AssignedRole strings — keep them equal to ROLE_PRECEDENCE
// (an assertion pins it).
const _ROLE_IDS = Object.freeze({
  ADMIN:            'admin',
  LEADERSHIP:       'leadership',
  PEOPLE_OPS:       'people_ops',
  SALES:            'sales',
  DELIVERY_MANAGER: 'delivery_manager',
  TALENT_PARTNER:   'talent_partner',
  STAFF:            'staff',
  VIEWER:           'viewer',
});

// N-451 / N-452: every role can open My Momentum; the My Momentum Command Bar entries share this list.
const _MM_PAGE_ROLES = [_ROLE_IDS.ADMIN, _ROLE_IDS.LEADERSHIP, _ROLE_IDS.PEOPLE_OPS, _ROLE_IDS.SALES, _ROLE_IDS.DELIVERY_MANAGER, _ROLE_IDS.TALENT_PARTNER, _ROLE_IDS.STAFF];

const CONFIG = {
  TENANT_ID:    "b73023b1-298a-42a2-bed9-985e0a762054",
  CLIENT_ID:    "bf71f2b2-de80-4728-9189-af8659fbd2b6",
  AUTHORITY:    "https://login.microsoftonline.com/b73023b1-298a-42a2-bed9-985e0a762054",
  REDIRECT_URI: "https://momentumglobal.github.io/newton/",
  // N-290: v5 redirect bridge, used only as the redirectUri of SILENT token
  // requests (hidden-iframe renewal). Must be registered in Entra as a
  // Single-page application redirect URI alongside REDIRECT_URI.
  SILENT_REDIRECT_URI: "https://momentumglobal.github.io/newton/redirect.html",
  SP_SITE_URL:  "https://talentpoint.sharepoint.com/sites/SolutionsHubReporting",
  SP_SITE_ID:   "talentpoint.sharepoint.com,330e562f-0ba1-4fd8-ae06-ffe3a9287271,b864c9c9-6fe0-4837-9713-5aaa4530de0d",
  // N-259 (D19): the tenant's OneDrive host. Graph hands back file-content
  // downloadUrls and copy-monitor URLs here, so it is in CSP connect-src
  // (tests/lint-csp.js checks the two agree). Never sent a bearer token.
  SP_MY_SITE_ORIGIN: "https://talentpoint-my.sharepoint.com",
  GP_INVOICE_DRIVE_ID: 'b!L1YOM6EL2E-uBv_jqShyccnJZLjgbzdIlxNaqkUw3g1MjqGliBUrRY2BqPmtPnw5',
  // Notes preview: chars of the first line shown before a "See more" toggle appears.
  NOTES_PREVIEW_CHARS: 60,
  // Org Chart: a manager with this many direct reports (or more) renders them
  // stacked vertically off a single spine instead of side-by-side, to keep the
  // chart narrow enough for the one-page landscape PDF.
  // Stack at 2+ so every multi-report manager reads the same way down the chart.
  ORG_STACK_THRESHOLD: 2,
  // Node kinds that never stack their children, however many they have. The
  // leadership/CSD rows are few, wide and structural — stacking them buries the
  // top of the hierarchy. Width accumulates further down, so stack there instead.
  ORG_STACK_EXEMPT_KINDS: ['leader', 'csd'],
  // N-375: node kinds that collapse/expand their org on click (only when they
  // have reports). Project and internal-function bubbles stay static.
  ORG_COLLAPSIBLE_KINDS: ['leader', 'csd', 'person'],
  // Bubble type used for a synthetic (placeholder-only) team that has no Projects row.
  ORG_PLACEHOLDER_PROJECT_TYPE: 'Internal',
  // Written on every placeholder created in-app. SharePoint marks these People
  // columns required, but nothing ever reads them for a placeholder — getPeople()
  // filters placeholders out for every other consumer. Location must NOT be 'UK':
  // that is the value gating the salary and payroll paths. StartDate is historic
  // so it falls outside every joiner/payroll window; T12:00:00Z avoids the BST shift.
  ORG_PLACEHOLDER_DEFAULTS: {
    ContractType: 'Core',
    Location:     'Global',
    StartDate:    '2000-01-01T12:00:00Z',
  },
  // N-281: roles, highest first. Single source of truth for role precedence
  // (resolveRoleFromAssignments, permissions.js) and the known-role whitelist — an
  // AssignedRole value not listed here grants nothing. Admin is a
  // UserAssignments row (AssignedRole 'admin', ProjectID 0), never a list in
  // code: this file is public on GitHub Pages.
  // N-331: people_ops (People function), sales (Sales + Marketing) and staff
  // (Operations) are internal-staff roles — one UserAssignments row each,
  // ProjectID 0 (ORG_WIDE_ROLES below). Precedence decided in N-326 (D-7).
  ROLE_PRECEDENCE: ['admin', 'leadership', 'people_ops', 'sales', 'delivery_manager', 'talent_partner', 'staff', 'viewer'],
  // N-352: named role ids for router / Command Bar page access (see _ROLE_IDS above).
  ROLE_IDS: _ROLE_IDS,
  // N-282: roles that are NEVER served from a browser-writable cache
  // (sessionStorage is editable by the user, and the build stamp is public).
  // Always re-resolved from UserAssignments / LeadershipAccess. Must be a
  // subset of ROLE_PRECEDENCE. Read through isPrivilegedRole() (permissions.js).
  PRIVILEGED_ROLES: ['admin', 'leadership'],
  ROLE_LABELS: {
    admin:            'Admin',
    leadership:       'Leadership',
    people_ops:       'People Ops',
    sales:            'Sales & Marketing',
    delivery_manager: 'Delivery Manager',
    talent_partner:   'Talent Partner',
    staff:            'Staff',
    viewer:           'Viewer',
  },
  // N-331: roles whose UserAssignments row applies company-wide — always
  // ProjectID 0, never a project scope, and an inactive row grants nothing.
  // Read through isOrgWideRole() (permissions.js).
  ORG_WIDE_ROLES: ['admin', 'people_ops', 'sales', 'staff'],
  // N-331: Admin → User Assignments role dropdown, in display order. The
  // first entry is the Add form's default. Leadership is never assignable
  // here (it comes from the LeadershipAccess list).
  ASSIGNABLE_ROLES: ['talent_partner', 'delivery_manager', 'people_ops', 'sales', 'staff', 'viewer', 'admin'],
  // N-332: roles that can ANSWER the Engagement survey (survey.html access and
  // the home widget) — every internal-staff role plus TP / DM. Read through
  // isSurveyRespondentRole() (permissions.js); never re-list these at a call site.
  // admin and leadership are deliberately not respondents. Internal TA staff
  // are talent_partner. Each entry must be in ROLE_PRECEDENCE. This is NOT the
  // eligible-respondent COUNT, which comes from the People list (SURVEY.EXCLUDED_LEVELS).
  SURVEY_RESPONDENT_ROLES: ['talent_partner', 'delivery_manager', 'people_ops', 'sales', 'staff'],
  // N-331: capability → roles. Every in-page "can this role do X" check reads
  // this through roleCan() (permissions.js) — never a role literal at the call
  // site. Page access stays in the router files (*-router.js PAGES).
  ROLE_CAPABILITIES: {
    peopleFull:        ['admin', 'leadership', 'people_ops'], // full People pages, payroll view, Org Chart placeholders + reporting lines
    peopleEdit:        ['admin', 'people_ops'],               // Employee Tracker add/edit, Supplier Invoices edit
    engagementResults: ['admin', 'leadership', 'people_ops'], // Export Results, survey-closing notice
    engagementAdmin:   ['admin', 'people_ops'],               // Activate Run, Manage Template, Close Run
    salesManage:       ['admin', 'leadership', 'sales'],      // all LCI models, + New Model, assign DM
    // N-365 (PT-5, D-1): edit ANY project's Project Team (incl. rates / fees) and see
    // every project on Projects + the Project page. A DM edits only projects in their
    // own scope (canEditProjectTeam, permissions.js).
    projectTeamEdit:   ['admin', 'leadership', 'people_ops'],
    // N-382 (DA-2, DA-D7): SLA targets on the Project page. Edit = a project's OVERRIDES
    // (Admin, Leadership). Company DEFAULTS are Admin-only through the Config Panel's own
    // gate, deliberately not a capability here, so widening this list cannot widen defaults.
    // View = read-only for Delivery Managers as well (their own projects, via the page scope).
    slaTargetsEdit:    ['admin', 'leadership'],
    slaTargetsView:    ['admin', 'leadership', 'delivery_manager'],
    // N-384 (DA-4): the SLA panel on the Project page. Same people as slaTargetsView; the
    // Project dashboard panel uses that page's own DM / Admin flag (Leadership has no
    // Project dashboard). slaPortfolioView = the Company Dashboard summary tile: Admin and
    // Leadership only, DMs have no portfolio path.
    slaPanelView:      ['admin', 'leadership', 'delivery_manager'],
    slaPortfolioView:  ['admin', 'leadership'],
    // N-385 (DA-5): the Report Builder SLA Roll-up module (company scope). Admin sees every
    // project; a Delivery Manager sees only their own (scoped in getSlaRollupInputs by
    // getUserProjectIds). Talent Partners never. N-396: Leadership has no Report Library page, so
    // it is not listed; it reads the roll-up in the Command Centre (slaPortfolioView) instead.
    slaRollupReport:   ['admin', 'delivery_manager'],
    // N-388 (DA-8): Rejection Intelligence. View = the tab on the Rejected Offers page (Admin,
    // Leadership, and Delivery Managers on their own projects, scoped in getRejectionIntelInputs).
    // Figures = benchmark / offer amounts, Admin and Leadership only: a DM sees the % gap, never
    // an amount (N-387 decision). List = the candidate-level Rejected Offers list, which Leadership
    // deliberately does not get. Report = the company-scope Report Builder module (N-396: Admin and
    // Delivery Managers only; Leadership has no Report Library page and uses the tab).
    rejectionIntelView:    ['admin', 'leadership', 'delivery_manager'],
    rejectionIntelFigures: ['admin', 'leadership'],
    rejectionsList:        ['admin', 'delivery_manager', 'talent_partner'],
    rejectionIntelReport:  ['admin', 'delivery_manager'],
    // N-427 (TPL-D1): create, edit and delete Briefing Pack / Report TEMPLATES. Admin only —
    // Leadership deliberately not listed. Anyone with library access can USE a template.
    templatesManage:       ['admin'],
    // N-598 (MOB-8, MOB-D7): create, edit and switch off Director Mobile nudge templates. Admin only; the list itself is locked to
    // Newton Admins in SharePoint (NudgeTemplates, RESTRICTED_LISTS).
    nudgeTemplatesEdit:    ['admin'],
    // N-599 (MOB-9): send a nudge as a Teams message from Director Mobile. Admin only; the NudgeLog list is locked to Newton Admins too.
    nudgeSend:             ['admin'],
    // N-435 (PDP-3, PDP-D1): every PDP record, the Data Health PDP access check and re-point,
    // and later the framework / template editors and the cycle engine. Leadership deliberately
    // NOT listed: Leadership sees aggregate completion only (pdpAggregate, consumed by N-441).
    pdpAdmin:              ['admin', 'people_ops'],
    pdpAggregate:          ['admin', 'people_ops', 'leadership'],
    // N-445 (PDP-13, PDP-D13): change the PDP Off / Pilot / On switch and the pilot list. Admin
    // only. People Ops previews PDP through pdpAdmin but never flips the switch.
    pdpSwitch:             ['admin'],
    // N-496 (ONB-1, ONB-D11): change the onboarding Off / Pilot / On switch and the pilot list. Admin only.
    onbSwitch:             ['admin'],
    // N-497 (ONB-2): start, cancel / restart an onboarding plan and set its buddy (the CSD, who holds Admin).
    // Leadership and People Ops get no card and no plan read (ONB-D9).
    onbPlan:               ['admin'],
    // N-443 (PDP-11, D3): unlock a person's calibrated ratings (with a logged reason). Admin only: People Ops sits
    // on the calibration panel (pdpAdmin) and can lock, never unlock.
    pdpCalibrationUnlock:  ['admin'],
    // N-456 (MM-6, MM-D5): read and edit ANY person's My Details (on-behalf edits, stamped), create their rows and run the
    // Manage panel. Leadership deliberately NOT listed: it sees employment fields only (N-457) and nobody else's personal details.
    myDetailsAdmin:        ['admin', 'people_ops'],
    // N-530 (Chris, 24 Nov 2026): Config Panel for Delivery Managers. configPanelAccess = open the page (router.js,
    // Command Bar). The three below name the only tabs a DM sees: Functional Areas (add / remove), Delete Records
    // (Roles, Weekly Activity, Placements, Rejected Offers on projects they can write; never Projects) and Checklists
    // (edit Project / Role items; switch-on and the Onboarding track stay Admin). Every other tab stays Admin-only
    // through configPanelTabs() (permissions.js), deliberately not a capability.
    configPanelAccess:     ['admin', 'delivery_manager'],
    configFunctionalAreas: ['admin', 'delivery_manager'],
    configDeleteRecords:   ['admin', 'delivery_manager'],
    configChecklistItems:  ['admin', 'delivery_manager'],
    // N-532 (BG-1, BG-D11): Goals & Actions (business goals, Command Centre). bizgoalsEdit = add / edit goals, actions and update
    // entries (Admin + Leadership, the Command Centre audience, BG-D4). bizgoalsDelete = delete a goal or action: Admin only,
    // matching the SharePoint lock (Newton Leadership get Contribute without delete).
    bizgoalsEdit:          ['admin', 'leadership'],
    bizgoalsDelete:        ['admin'],
  },

  // People.Level enum, in display/sort-rank order (N-117). Single source of
  // truth for the Add/Edit Employee dropdown and for level sort order —
  // every levelOrder map in the codebase should read from this via
  // people-logic.js:levelSortIndex() rather than redeclaring its own copy.
    PEOPLE_LEVELS: ['CSD', 'SDM', 'PTP', 'STP', 'TP'],

  // N-304: People.StaffType / StaffFunction (Single line of text columns —
  // these arrays are the only list of valid values). Blank StaffType =
  // Deployable (every row created before N-304). Internal staff have no Level
  // and never count towards utilisation, bench or deployable headcount
  // (isDeployablePerson, people-logic.js). STAFF_TYPE_INTERNAL doubles as the
  // PROJECT_TYPE_COLOUR_VARS key for the Org Chart function bubbles — keep
  // the two equal (an assertion pins it).
  // N-402: 'External' = an outside partner on a Project Team (first user: a
  // Diamant partner). Not deployable: out of utilisation, bench, deployable and
  // billed headcount, segmentation, payroll and the survey count. Their revenue
  // still counts. The flag is copied onto Assignments.StaffType at create
  // (ptBuildMemberFields) because utilisation reads Assignments rows only.
  // EXTERNAL_LABEL is the UI word for them; the stored value stays 'External'.
  STAFF_TYPES:           ['Deployable', 'Internal', 'External'],
  STAFF_TYPE_DEPLOYABLE: 'Deployable',
  STAFF_TYPE_INTERNAL:   'Internal',
  STAFF_TYPE_EXTERNAL:   'External',
  EXTERNAL_LABEL:        'Partner',
  INTERNAL_FUNCTIONS:    ['Marketing', 'Sales', 'Internal TA', 'Operations', 'People'],

  // Roles.Stage enum, in pipeline order (N-149). Single source of truth for
  // the full role Stage <select> (forms-role.js) and the Roles-list inline stage
  // dropdown (pages.js) — never redeclare this list in a page file.
  ROLE_STAGES: ['Backlog', 'Planning', 'Sourcing', 'Submitted', 'Interview 1',
                'Interview 2+', 'Final Interview', 'Offered', 'Closed',
                'On-hold', 'Cancelled'],
  // Terminal stages — two intents, same set (N-305):
  //   (a) stages that carry side effects (the D-2 close rule and the D-1
  //       cancel cascade — N-307) and so must only ever be set via the full
  //       role form, never the inline dropdown;
  //   (b) a "finished" pipeline — command bar, mobile role list and pickers,
  //       Snapshot RolesByStage.
  // Deliberately narrower than analytics.js's ACTIVE_STAGES, which mixes
  // KPI/velocity scoping with a legacy 'Placed' and the pre-N-306 'Hired' —
  // still don't reuse it here.
  ROLE_STAGE_TERMINAL: ['Closed', 'Cancelled'],

  // Stages hidden from the weekly-activity role picker (single form and bulk
  // grid both read this — N-164). Deliberately distinct from ACTIVE_STAGES in
  // analytics.js, which carries a legacy 'Placed' and the pre-N-306 'Hired'
  // ('Closed' is live since N-306) — do not reuse it here. Currently equals
  // ROLE_STAGES_PARKED ∪ ROLE_STAGE_TERMINAL (pinned by assertion); kept as
  // its own key because the activity-picker intent may diverge.
  ROLE_STAGES_ACTIVITY_EXCLUDED: ['Backlog', 'Closed', 'On-hold', 'Cancelled'],

  // Parked — not yet started or paused; still a live pipeline (Roles page
  // "Backlog" filter). With ROLE_STAGE_TERMINAL it defines an open pipeline:
  // utils.js:isOpenPipelineStage() (N-305). Never redeclare a stage array in
  // a page file — tests/lint-stage-arrays.js fails the build.
  ROLE_STAGES_PARKED: ['Backlog', 'On-hold'],
  // Stages a role leaves the linear pipeline for (Role History timeline
  // 'branch' node — headcount.js:roleTimelineNodeClass, N-305 / N-313).
  ROLE_STAGES_BRANCH: ['On-hold', 'Cancelled'],
  // N-306: the "pipeline closed" stage (was 'Hired'). Read through this,
  // never a literal.
  ROLE_STAGE_CLOSED: 'Closed',
  // N-306: retired stage values still present in RoleHistory and in the
  // Roles list's SharePoint version history. Mapped on READ by
  // normaliseRoleStage() (headcount.js) — RoleHistory is never rewritten
  // (headcount model rule 5).
  ROLE_STAGE_LEGACY_ALIASES: { Hired: 'Closed' },

  // N-306 (HC-1): per-hire headcount (RoleHeadcount list). Status is stored;
  // "filled" is derived from Placements.HeadcountID and never stored (model
  // rule 4). The +45d target default is ANALYTICS_BENCHMARKS.timeToHireDays.
  HEADCOUNT: {
    STATUS_OPEN:      'Open',
    STATUS_CANCELLED: 'Cancelled',
    labelTemplate:    'Headcount {n}',
    // N-579: a new headcount whose number is taken (HeadcountKey unique clash) is re-read and renumbered;
    // this many create attempts in total, then the user sees headcountNumberClashError.
    keyClashAttempts: 3,
    // N-307: upper bound on how many headcount one Add Role / + Add
    // headcount submit creates.
    maxPerAdd:        20,
    // N-307 (D-3): default stage when adding headcount reopens a Closed or
    // Cancelled pipeline. Must be an open-pipeline stage (pinned by assertion).
    reopenStage:      'Sourcing',
  },

  // ── Project types (N-116) ─────────────────────────────────────────
  // ONE enum (N-362) for Projects.ProjectType and Assignments.ProjectType.
  // Surfaces that must not offer every value derive their list through the
  // project-types.js helpers (salesForecastTypes(), projectFormTypes()) — never by
  // redeclaring a list in a page file. Array order is the display / sort order.
  PROJECT_TYPES: ['Embedded', 'CoE', 'Transformation', 'LCI',
                  'Exec Search', 'MG AI', 'Internal'],

  // N-362 (D-4): types that are Projects but have no Project Dashboard (they
  // collect no recruitment data). Read ONLY through isNoDashboardType() /
  // isNoDashboardProject() / dashboardProjects() (project-types.js) — never compared at
  // a call site (tests/lint-project-types.js). Projects rows of these types are
  // created from the Project form (N-521) as well as by the N-363 migration.
  NO_DASHBOARD_PROJECT_TYPES: ['LCI', 'Transformation'],

  // Types that bill on a retainer + placement-fee split rather than a monthly
  // rate. Drives the conditional fee fields on the Assignment and Sales Forecast
  // forms, and the revenue-recognition branch in revenue-logic.js.
  SPLIT_FEE_PROJECT_TYPES: ['Exec Search', 'MG AI'],

  // ── Project & Role checklists (N-266a) ────────────────────────────
  // Content lives in the ChecklistTemplates SharePoint list; switch-on state
  // in AppSettings. Variants come from VARIANTS below (N-267), read through
  // checklistVariants() / checklistVariantForProjectType() in checklist-logic.js.
  CHECKLISTS: {
    // N-496 (ONB-1, ONB-D6): 'person' rows are the onboarding track (CONFIG.ONBOARDING,
    // onboarding-config.js); their progress rows key on the People item id.
    RECORD_TYPES:    ['project', 'role', 'person'],
    // The record types with the ID-watermark switch (AppSettings Checklist{Project|Role}*).
    // Onboarding has its own Off / Pilot / On switch (OnboardingMode / OnboardingPilot).
    SWITCH_TYPES:    ['project', 'role'],
    ITEM_TYPES:      ['tick', 'link', 'action'],
    DEFAULT_VARIANT: 'Default',
    // Checklist variants (N-267). `key` is what ChecklistTemplates.Variant
    // stores — never rename a key once items use it. `label` is display only.
    // `projectTypes` are the Projects.ProjectType values that use the
    // variant; a type listed nowhere (or blank) uses DEFAULT_VARIANT, and an
    // empty variant falls back to DEFAULT_VARIANT too. The first entry must be
    // DEFAULT_VARIANT. Deliberately NOT derived from SPLIT_FEE_PROJECT_TYPES —
    // that is a revenue rule; this grouping is a separate decision.
    VARIANTS: [
      { key: 'Default',        label: 'Embedded (default)',  projectTypes: ['Embedded'] },
      { key: 'CoE',            label: 'CoE',                 projectTypes: ['CoE'] },
      { key: 'ExecSearchMGAI', label: 'Exec Search & MG AI', projectTypes: ['Exec Search', 'MG AI'] },
    ],
    DEFAULT_SECTION: 'General',   // heading for items with a blank Section
    NEW_SECTION_VALUE: '__new__', // N-400: the Section dropdown's "+ New section…" option value
    LABEL_MAX:       255,
    HELP_MAX:        2000,
    BROWSER_VIEW_EXTS: ['pptx', 'ppt', 'docx', 'doc', 'xlsx', 'xls', 'pdf'], // N-510: file types an Open link opens in the browser (openInBrowserUrl)
  },

  // ── Starter folders (N-259 project; N-260 role) ───────────────────
  // A one-time Project or Role checklist action (CHECKLIST_ACTIONS 'newton.starterFolder',
  // starter-folders.js) copies a starter-pack template folder from the
  // 'Newton Templates' library on SolutionsHubReporting into the user's own
  // OneDrive, fills {{Placeholder}} tokens in every .docx and shares it.
  // The feature is OFF unless TEMPLATE_DRIVE_ID and TEMPLATES.<type>.Default are
  // both set (starterFoldersEnabled, starter-folder-logic.js). Live since N-376
  // for the Default packs. The Role CoE and ExecSearchMGAI ids are set (N-377);
  // the Project CoE and ExecSearchMGAI ids stay blank until N-426 (blank falls
  // back to Default). TEMPLATES keys
  // must be CHECKLISTS.VARIANTS keys (D22, asserted); a blank id falls back to
  // Default (D16). Pack content lives in SharePoint, so a content change needs
  // no release.
  STARTER_FOLDERS: {
    TEMPLATE_DRIVE_ID: 'b!L1YOM6EL2E-uBv_jqShyccnJZLjgbzdIlxNaqkUw3g20PVj-hEu4SpDzoShRG1uU',
    TEMPLATES: {
      project: { Default: '0136VJPWMZU5OBFHATVFC2BMT26WU2ZSR4', CoE: '', ExecSearchMGAI: '' },
      role:    { Default: '0136VJPWOY7PIU7XXX2FBJPNM7SBNMDFSU', CoE: '0136VJPWLSW3KZFD4AXJD2Q66RBOT2LOKH', ExecSearchMGAI: '0136VJPWPZ37AJIIIKVFCYS5WMQTTLEGNF' },   // N-260; variants N-377
    },
    PARENT_PATH:     { project: 'Newton/Projects', role: 'Newton/Roles' },
    SHARE_ROLE:      'write',
    SEND_INVITATION: false,
    // D11: the shared mailbox is never shared with. N-260 QA: its admin row is on
    // the old domain, and the tenant's own owner account (TP_Admin) is excluded too.
    SHARE_EXCLUDE:   ['admin@momentumglobal.co', 'admin@talentpoint.co', 'TP_Admin@talentpoint.onmicrosoft.com'],
    SHARE_RETRIES:   1,      // a failed invite is retried this many times (N-260 QA)
    SHARE_RETRY_MS:  3000,   // pause before each retry
    COPY_POLL_MS:    1500,
    COPY_TIMEOUT_MS: 120000,
    MAX_DOCX_BYTES:  4 * 1024 * 1024,   // simple-PUT limit; bigger .docx are copied unfilled
    // Lazy-loaded on first use. Vendored in js/vendor/ — never a CDN (N-289).
    JSZIP_SRC:       'js/vendor/jszip-3.10.1.min.js',
    NAME_MAX:        255,               // OneDrive: one path segment
    PATH_MAX:        400,               // OneDrive: whole path
    // Parts of a .docx that can hold tokens (regexes over the zip's paths).
    DOCX_PARTS:      [/^word\/document\.xml$/, /^word\/header\d*\.xml$/, /^word\/footer\d*\.xml$/,
                      /^word\/footnotes\.xml$/, /^word\/endnotes\.xml$/],
    PLACEHOLDERS: {
      project: ['CustomerName', 'ProjectType', 'DeliveryManager', 'StartDate', 'EndDate', 'CreatedBy', 'CreatedDate'],
      role:    ['RoleTitle', 'CustomerName', 'Location', 'Department', 'HiringManager', 'TalentPartners', 'DeliveryManager', 'CreatedBy', 'CreatedDate'],   // N-260
    },
  },

  // Types excluded from revenue reporting (People Dashboard "By project type").
  NON_REVENUE_PROJECT_TYPES: ['Internal'],

  // N-361 (PT-1): Project Team backfill (js/project-team.js, Admin > Data Health).
  //  BENCH_CUSTOMER          Customer value Sync Bench writes on bench rows. Also typed in
  //                          people-tracker.js (write) and utils.js (reads);
  //                          consolidating those is a separate tidy-up.
  //  BENCH_CUSTOMER_ALIASES  N-391: other Customer values that read as bench (trimmed, any
  //                          case) in isBenchAssignment() (project-team.js). Read side only —
  //                          Sync Bench writes BENCH_CUSTOMER.
  //  DISPLAY_ROWS            rows shown in each Data Health list before "+ n more".
  //  WRITE_GRACE_DAYS        N-368 (D-2): days after an Assignments row's EndDate that the
  //                          person stays in the project's TP / DM pickers
  //                          (projectTeamPickerRows, permissions.js). N-369's per-project
  //                          write gate reuses it.
  //  PROBE_RECENT_DAYS       N-373: the Data Health "no ProjectID" and "no UserEmail" probes
  //                          (ptCheckTeamIntegrity, project-team.js) report only rows that are
  //                          still open or ended within this many days. Older rows are historic
  //                          (customers with no Newton project, kept for utilisation).
  //  (A row typed LCI / Transformation with no Projects row is "deferred to N-363":
  //  isNoDashboardType() in project-types.js, N-362.)
  PROJECT_TEAM: {
    BENCH_CUSTOMER:         'Unassigned',
    BENCH_CUSTOMER_ALIASES: ['Bench'],
    DISPLAY_ROWS:           50,
    WRITE_GRACE_DAYS:       14,
    PROBE_RECENT_DAYS:      90,
    // N-363: Notes text on every Projects row the LCI / Transformation migration creates.
    LCI_MIGRATION_NOTE:     'Created by N-363 migration from LCI/Transformation assignments.',
  },

  // N-333: Projects.ProjectType of the Momentum-internal project (Internal TA
  // log Momentum's own hiring there as talent_partner). Its rows show on its
  // own project-scoped pages but never in a company figure, learned benchmark
  // or RAG. Read only through isInternalProject() / excludeInternalProjectData()
  // (project-types.js) — never compared at a call site. It is in PROJECT_TYPES; the
  // Sales Forecast dropdown drops it through salesForecastTypes(). Must stay in
  // PROJECT_TYPES and NON_REVENUE_PROJECT_TYPES (assertion).
  PROJECT_TYPE_INTERNAL: 'Internal',

  // Token NAMES, not hex — the values live in the :root block in style.css.
  // Consumed by the Deployment Timeline bars/legend and the Org Chart bubbles.
  PROJECT_TYPE_COLOUR_VARS: {
    'Embedded':       'var(--c-ptype-embedded)',
    'CoE':            'var(--c-ptype-coe)',
    'Transformation': 'var(--c-ptype-transformation)',
    'LCI':            'var(--c-ptype-lci)',
    'Exec Search':    'var(--c-ptype-exec-search)',
    'MG AI':          'var(--c-ptype-mg-ai)',
    'Internal':       'var(--c-ptype-internal)',
  },
  PROJECT_TYPE_COLOUR_FALLBACK: 'var(--c-ptype-fallback)',

  // RAG status colour map (N-123). Token NAMES, not hex — consolidates the
  // duplicated {green,amber,red,grey} object literal previously hardcoded in
  // cc-pages.js. mobile-scorecards.js keeps its own distinct amber
  // (var(--c-warn-text)) — do not repoint it at this map, its amber is a
  // different shade. mobile-analytics.js uses a different palette entirely
  // (Palette B) and is NOT consolidated here; placement-analytics.js moved to
  // the status set via .pa-rag-* classes in style.css (N-411).
  RAG_COLOUR_VARS: {
    green: 'var(--status-success)',
    amber: 'var(--status-warn-strong)',
    red:   'var(--status-danger)',
    grey:  'var(--text-muted)',
  },

  // RAG markers (N-254) — the non-colour cue for exception states, rendered by
  // ragMarkerHTML() in utils.js. Glyphs inherit currentColor from their host
  // element, so no colour lives here. Green / grey / neutral deliberately have
  // no entry (no marker). \uFE0E (VS15) forces text presentation of the
  // warning sign — without it Windows/iOS draw a colour emoji that ignores
  // currentColor and breaks dark mode and the CC banner's dark chrome.
  RAG_MARKERS: {
    red:   { glyph: '\u26A0\uFE0E', label: 'At risk' },
    amber: { glyph: '!',            label: 'Watch'   },
  },

  // Candidate briefing packs (N-211). CONFIDENTIAL_TEXT is fixed and prints on
  // every page of every pack — it is deliberately not editable per pack.
  BRIEFING_PACK: {
    // Fixed wording — only the client name varies. {client} is substituted at
    // render time by bpConfidentialText(); the NO_CLIENT variant is used
    // verbatim when a pack has no client name, so it never prints a stray "for".
        CONFIDENTIAL_TEXT: 'Confidential — prepared by Momentum Global for {client}. Not for onward distribution.',
    CONFIDENTIAL_TEXT_NO_CLIENT: 'Confidential — prepared by Momentum Global. Not for onward distribution.',
    CONTENTS_HEADING: 'Contents',
    // N-213 QA F3: `ch` is the width of "0"; at 75 Polymath rendered ~100
    // characters per line. 58 lands near the intended 65-75.
    MEASURE_CH: 48,
    // Cover and closing swirl. Tunable without a code change.
    SWIRL_OPACITY: 0.38,
    // Client logo upload cap. Base64 inflates by ~33%, and the row lives in
    // ClientLogos, never on the cached Projects payload.
    CLIENT_LOGO_MAX_BYTES: 150000,
    DEFAULT_CONTACT_TITLE: 'Talent Partner',
    TABLE_DEFAULT_ROWS: 3,
    TABLE_DEFAULT_COLS: 3,
  },

  // N-427 (TPL-1): Briefing Pack & Report templates. A template is an ordinary
  // BriefingPacks / SavedReports row with IsTemplate = Yes; TemplateName is the label
  // users pick it by, Title is what a clone starts with. Admin-only to change
  // (ROLE_CAPABILITIES.templatesManage) — UI-level plus a fresh re-check, because both
  // lists are plain Contribute. copyFields come from the template, overrideFields are the
  // only keys a caller may set on a clone. Neither may ever hold IsTemplate, TemplateName
  // or the owner field: _cloneTemplateItem (api-templates.js) forces those itself.
  TEMPLATES: {
    NAME_MAX_CHARS: 80,
    UNTITLED_NAME: 'Untitled template',
    BRIEFING_PACK: {
      list: 'BriefingPacks',
      ownerField: 'PackOwner',
      // Contact fields are never carried (N-428); the client logo lives on ClientLogos.
      copyFields: ['Pages'],
      overrideFields: ['Title', 'ProjectID', 'RoleID', 'ClientName', 'RoleTitle', 'RoleLocation', 'CoverDate'],
      // N-428 (TPL-D5): the only content a template row stores, and the scope blanked on
      // every template create AND update (saveTemplateItem, api-templates.js). null clears a Number.
      templateFields: ['Title', 'Pages'],
      stripFields: {
        ProjectID: null, RoleID: null, ClientName: '', RoleTitle: '', RoleLocation: '',
        ContactName: '', ContactTitle: '', ContactEmail: '',
      },
    },
    SAVED_REPORT: {
      list: 'SavedReports',
      ownerField: 'ReportOwner',
      copyFields: ['Scope', 'Period', 'KpiPeriod', 'ModuleOrder'],
      overrideFields: ['Title', 'Scope', 'ProjectID', 'RoleID'],
      // N-429 (TPL-D5, D6): a report template keeps its Scope; the project / role are
      // blanked on every template write. Candidate Pipeline Snapshot values are stripped
      // from ModuleOrder separately (templateModuleOrder, templates-logic.js).
      templateFields: ['Title', 'Scope', 'Period', 'KpiPeriod', 'ModuleOrder'],
      stripFields: { ProjectID: null, RoleID: null },
    },
    MESSAGES: {
      adminOnly:    'Only an Admin can change a template — nothing saved.',
      checkFailed:  "Couldn't check template permissions — nothing saved.",
      notTemplate:  'That item is not a template.',
      nameRequired: 'Please enter a template name.',
      // N-428
      noWritableProject:   "You don't have a project you can add a pack to.",
      rolesLoadFailed:     "Couldn't load roles — you can pick one in the builder.",
      createdFromTemplate: 'Created from the template — check the details, then Save.',
      savedAsTemplate:     'Saved as template "{name}".',
      scopeNote:           "Templates aren't tied to a project. Client, role and contact details are filled in when someone uses it.",
      bandEmptyAdmin:      'No templates yet — open a pack and use Save as template.',
      // N-429
      noWritableProjectReport: "You don't have a project you can add a report to.",
      bandEmptyAdminReport:    'No templates yet — open a report and use Save as template.',
      reportScopeNote:         "Templates aren't tied to a project. The project picked here is only for Preview — whoever uses the template picks their own.",
      snapshotTemplateNote:    'Filled in per report — candidate numbers are not saved in a template.',
    },
    // N-428 (TPL-D8–D11): UI labels for the Templates band, the Use template dialog and
    // Save as template. Shared with N-429 (Report Builder).
    LABELS: {
      band:               'Templates',
      badge:              'Template',
      use:                'Use template',
      edit:               'Edit',
      del:                'Delete',
      saveAs:             'Save as template',
      modalTitle:         'Use template',
      modalConfirm:       'Create',
      projectLabel:       'Project',
      projectPlaceholder: 'Select a project...',
      roleLabel:          'Role',
      roleNone:           'No role yet',
      rolesLoading:       'Loading roles...',
      nameLabel:          'Template name',
      namePromptTitle:    'Save as template',
      namePromptMessage:  'Users pick the template by this name. Project, role, client and contact details are not saved with it.',
      // N-429 (TPL-D12, D13)
      roleAll:            'All roles',
      previewProject:     'Preview with project',
      coeOnly:            '(CoE projects only)',
      namePromptMessageReport: 'Users pick the template by this name. The project, role and candidate numbers are not saved with it.',
    },
  },

    // Field projection manifest (F-1). Per-list array of INTERNAL SharePoint
  // column names to request via Graph $select — NOT the aliased names
  // normaliseFields()/FIELD_ALIASES produce. 'Id' is implied automatically
  // by getItems() if omitted; no need to list it here.
  // Any list absent from this map falls back to fields($select=*).
  //
  // Rules for adding a list (N-052/N-053):
  //  • Names are INTERNAL. The alias table in graph-client.js is the translation —
  //    e.g. Roles 'Title'→RoleTitle and 'Currency'→Location; WeeklyActivity
  //    'Yeare'→Year and 'InterviewTwoPlus'→Interview2Plus — the only list
  //    that still carries either alias (N-175 removed both from Roles and
  //    Placements, both confirmed dead there). Never put an aliased name
  //    in here.
  //  • Lookup columns need BOTH entries — Graph exposes 'ProjectID' and
  //    'ProjectIDLookupId' separately and Newton reads both.
  //  • List the FULL business-column set, not a minimal read set. The saving
  //    comes from excluding SharePoint's system columns (Created, Modified,
  //    Author, Editor, Attachments, ContentType, _UIVersion*, Compliance*,
  //    App*, OData__*), none of which Newton reads. Trimming business columns
  //    buys little and reintroduces silent-undefined risk.
  //  • An OMITTED field returns undefined silently; an UNKNOWN field makes
  //    Graph return 400. Verify every name against the live list before
  //    shipping, and do a key-set diff against $select=* after.
  LIST_FIELDS: {
    Roles: [
      // N-053: 'ProjectID' dropped — only 'ProjectIDLookupId' is ever read
      // (dashboard.js:103, pages.js:116-128, admin.js:220-250 all check
      // LookupId first; the display-name fallback is dead).
      'Title', 'ProjectIDLookupId', 'Stage', 'TalentPartner',
      'OpenDate', 'TargetHireDate', 'ActualHireDate', 'CurrentStartDate',
      'Budget', 'Currency', 'Priority', 'Backfill', 'Department',
      'HiringManager', 'Notes',
    ],
    WeeklyActivity: [
      // N-053: 'RoleID' and 'ProjectID' dropped — same dead-fallback reason.
      'Title', 'RoleIDLookupId', 'ProjectIDLookupId',
      'Yeare', 'WeekNumber', 'WeekEndingDate', 'TalentPartner',
      'Outreach', 'Responses', 'Screened', 'Submitted', 'Interview1',
      'InterviewTwoPlus', 'FinalInterview', 'Offers', 'Hires', 'SubmittedAt',
    ],
    Placements: [
      // N-053: 'RoleID' dropped — same dead-fallback reason.
      'Title', 'RoleIDLookupId', 'TalentPartner', 'SalaryAgreed',
      'Currency', 'OfferAcceptedDate', 'ProvisionalStartDate', 'TimeToHire',
      'Notes',
      // N-306: plain Number column (not a Lookup) — read/written as HeadcountID.
      'HeadcountID',
    ],
    // N-306 (HC-1): one row per hire slot. RoleID / ProjectID are plain
    // Number columns (Readme: no Lookups for ids Newton reads or writes).
    RoleHeadcount: [
      'Title', 'RoleID', 'ProjectID', 'Sequence', 'OpenDate',
      'TargetHireDate', 'Backfill', 'Notes', 'Status', 'CancelledDate',
      'HeadcountKey',   // N-579: roleId|sequence, Enforce unique values (headcountKey, headcount.js)
    ],
    // N-381 (DA-1): SLA targets - one row per project type (default) or per
    // project (override). ProjectID is a plain Number column (no Lookups).
    // Every CONFIG.SLA.METRICS column must be listed here (asserted).
    SLATargets: [
      'Title', 'ProjectType', 'ProjectID',
      'FirstSubmissionDays', 'SubmissionsPerWeek', 'TimeToOfferDays', 'TimeToHireDays',
    ],
    // N-566 (R4-4 / S-13): projection audit. Each list below was read with $select=* (every SharePoint system column;
    // ChecklistTemplates measured 158 KB in tier 2 against ~12 KB id-only, 1 Dec 2026). Column sets are the full business
    // set the code writes and reads (Gate A), NOT the Readme text, which is stale for SalesForecasts (ProjectType) and
    // Assignments (IsForecast). Lists still on * are named, with a reason, in tests/lint-list-projections.js.
    ChecklistTemplates: [
      'Title', 'ItemKey', 'RecordType', 'Variant', 'Section', 'SectionOrder', 'ItemOrder', 'ItemType',
      'HelpText', 'LinkUrl', 'ActionKey', 'Required', 'Active',
      'Owner', 'DueOffsetDays', 'StepMode', 'LevelTag', 'ContentUrl',   // N-496 onboarding columns, blank on project / role rows
    ],
    ChecklistProgress: ['Title', 'RecordId', 'ItemKey', 'Done', 'DoneByEmail', 'DoneDate'],
    UserAssignments: ['Title', 'UserName', 'AssignedRole', 'Active', 'ProjectID'],
    SalesForecasts: [
      'Title', 'ForecastStartDate', 'ForecastEndDate', 'ForecastedHeadcount', 'ProjectType',
      'ForecastMonthlyRevenuePerHead', 'RetainerFee', 'PlacementFee', 'Notes',
    ],
    Assignments: [
      'Title', 'EmployeeName', 'Level', 'StaffType', 'Customer', 'ProjectType', 'StartDate', 'EndDate',
      'MonthlyBillRate', 'RetainerFee', 'PlacementFee', 'Billed', 'Country', 'IsForecast', 'AutoGenerated',
      'ProjectID', 'UserEmail', 'IsLeadDM',
    ],
    Departments: ['Title'],
    RoleHistory: ['Title', 'RoleIDLookupId', 'Field', 'OldValue', 'NewValue', 'ChangedBy', 'ChangedAt', 'Source'],
    // N-434 (PDP-2): the seven PDP lists — full business-column set, Title first. Every name is
    // INTERNAL and must match the live list exactly (an unknown column is a 400 for every read).
    // Create the lists BEFORE deploying; Admin > Data Health > Schema Check is the gate.
    // N-435: the five personal lists end with ReadOnlyEmails + AccessKey (create both first).
    PDPFramework: [
      'Title', 'Level', 'Track', 'PillarKey', 'Pillar', 'Band', 'Descriptor', 'SortOrder', 'IsActive', 'UpdatedBy',   // N-436: UpdatedBy = editor's email (create the column BEFORE deploying)
    ],
    PDPTemplates: [
      'Title', 'MeetingType', 'VersionNo', 'Status', 'Definition', 'PublishedAt', 'PublishedBy',
    ],
    PDPCycles: [
      'Title', 'PersonID', 'PersonEmail', 'PersonName', 'CycleYear', 'Level', 'Track',
      'LineManagerEmail', 'CSDEmail', 'JoinDate', 'BiAnnualScored', 'ScoringLevel', 'Status',
      'ReadOnlyEmails', 'AccessKey',
    ],
    PDPMeetings: [
      'Title', 'PersonID', 'PersonEmail', 'PersonName', 'CycleYear', 'CycleID', 'MeetingType',
      'IsJoiner', 'Period', 'DueDate', 'MeetingDate', 'Status', 'SkipReason', 'TemplateID',
      'TemplateVersion', 'PrepEmployee', 'PrepManager', 'MeetingNotes', 'EmployeeSignedAt',
      'ManagerSignedAt', 'SelfScoredAt', 'ManagerScoredAt', 'ScoresRevealedAt', 'Assessment',   // N-442
      'RatingsLockedAt', 'RatingsLockedBy', 'RatingsReleasedAt', 'RatingsReleasedBy', 'Calibration',   // N-443
      'LineManagerEmail', 'CSDEmail', 'ReadOnlyEmails', 'AccessKey',
    ],
    PDPGoals: [
      'Title', 'PersonID', 'PersonEmail', 'CycleYear', 'LineManagerEmail', 'CSDEmail', 'GoalLevel',
      'Period', 'Category', 'ParentGoalID', 'MeetingID', 'WhyItMatters', 'SuccessMeasures',
      'Support', 'TargetDate', 'Rag', 'Status', 'ReadOnlyEmails', 'AccessKey',
    ],
    PDPActions: [
      'Title', 'PersonID', 'PersonEmail', 'LineManagerEmail', 'CSDEmail', 'MeetingID', 'GoalID',
      'OwnerRole', 'OwnerEmail', 'DueDate', 'IsDone', 'DoneAt', 'ReadOnlyEmails', 'AccessKey',
    ],
    PDPScores: [
      'Title', 'PersonID', 'PersonEmail', 'CycleYear', 'LineManagerEmail', 'CSDEmail', 'MeetingID',
      'PillarKey', 'Source', 'ScoringLevel', 'Score', 'Rationale', 'SubmittedAt', 'CalibratedScore',
      'CalibrationRationale', 'IsLocked', 'ReadOnlyEmails', 'AccessKey',
    ],
    // N-532 (BG-1): Goals & Actions. Columns are CONFIG.BIZGOALS' lists (js/bizgoals-config.js). Created / Modified are read by
    // api-bizgoals.js on top of these. A column missing in SharePoint makes the whole read fail with 400: create the lists first.
    BusinessGoals: [
      'Title', 'GoalYear', 'GoalLevel', 'Period', 'ParentGoalID', 'WhyItMatters', 'SuccessMeasures', 'TargetDate',
      'Rag', 'Status', 'OwnerEmail', 'OwnerName', 'CarriedFromID', 'AddedByEmail', 'ChangedByEmail',
    ],
    BusinessActions: [
      'Title', 'GoalID', 'OwnerEmail', 'OwnerName', 'DueDate', 'IsDone', 'DoneAt', 'AddedByEmail', 'ChangedByEmail',
    ],
    BusinessGoalUpdates: [
      'Title', 'GoalID', 'UpdateText', 'RagAtUpdate', 'StatusAtUpdate', 'AuthorEmail', 'AuthorName',
    ],
    // N-598 (MOB-8): nudge templates. Title = the template name, Body = the message with {placeholders}, IsActive = shown in the send picker.
    NudgeTemplates: ['Title', 'Body', 'IsActive'],
    // N-599 (MOB-9): the send log. One row per send attempt; Status is sending / sent / failed / unknown (CONFIG.NUDGE.STATUS), SentDay is a
    // UK 'YYYY-MM-DD' text day (the repeat guard), Message is the exact text sent, Detail a failure's status + Graph code only.
    NudgeLog: ['Title', 'RecipientEmail', 'TemplateId', 'TemplateName', 'SentDay', 'SentAt', 'SentBy', 'Message', 'Status', 'Detail'],
    // N-600 (MOB-10): the morning digest queue. Admin-only list written by tools/digest-worker.js, read by the N-611 Power Automate flow.
    DigestQueue: ['Title', 'TriggerKey', 'RecipientEmail', 'DigestDay', 'Status', 'EmailHtml', 'TeamsText', 'RiskState'],
    // N-094 (F-2b): this list had no entry at all, so it stayed on
    // fields($select=*). These are the complete read set across js/ —
    // 'Yeare' is deliberately absent: FIELD_ALIASES registers it, but no
    // writer sets it and no reader uses it. An UNKNOWN field returns 400 for
    // every fetch, so it stays out until the live list is checked.
    // N-153: 'RejectionDate' added — the list's first temporal column.
    RejectedOffers: [
      'Title', 'RoleIDLookupId', 'SalaryOffered', 'RejectionReason', 'Notes',
      'RejectionDate',
    ],
    // ── N-053 (F-1c) ──────────────────────────────────────────────────
    Projects: [
      'Title', 'DeliveryManager', 'Status', 'ProjectType', 'StartDate',
      'EndDate', 'Notes', 'CSDName',
    ],
    // N-286 (SEC-6): no Salary. People is read on TP/DM paths (Org Chart,
    // Scorecards, Command Bar), so anything projected here reaches every
    // user's browser. Salary lives only in PeoplePay (below) — never add it
    // back here.
    People: [
      'Title', 'Level', 'ContractType', 'Location', 'StartDate', 'EndDate',
      'IsActive', 'PhotoUrl', 'IsPlaceholder', 'PlaceholderProject',
      'PlaceholderCSD', 'ReportsTo',
      'StaffType', 'StaffFunction',   // N-304
      'WorkEmail',                    // N-433: the person's own work email (PDP identity). Create the column BEFORE deploying.
      'LevelSince',                   // N-437: date the person reached their current Level (PDP promotion rule). Date only; create the column BEFORE deploying.
    ],
    // N-286: one row per person. Title = People item id as text; PersonID
    // (Number) is the join key. Restricted list (admin + leadership) — read
    // only on payroll paths, via getPeoplePay() in api-people.js.
    PeoplePay: [
      'Title', 'PersonID', 'Salary',
    ],
    // N-456 (MM-6): one row per person. Personal data: restricted list, never cached beyond tier 1, never read by Newton for
    // Claude / the Command Bar / mobile / exports. Create every column BEFORE deploying (Schema Check is the gate). The
    // content columns are CONFIG.MY_MOMENTUM.DETAILS.FIELDS (a test keeps the two in step); AccessKey is written by the access flow only.
    PeopleDetails: [
      'Title', 'PersonID', 'PersonEmail',
      'EmergencyName', 'EmergencyRelationship', 'EmergencyPhone', 'EmergencyPhoneAlt',
      'PersonalMobile', 'PersonalEmail',
      'AddressLine1', 'AddressLine2', 'AddressTown', 'AddressPostcode', 'AddressCountry',
      'UpdatedBy', 'UpdatedAt', 'UpdatedOnBehalf', 'AccessKey',
    ],
    // N-300 (SEC-6b): one row per payroll summary sent. Title = dedupe key
    // 'payrollsummary-<year>-<month>'. Joiners / Leavers / BonusData are JSON
    // text (plain-text multi-line columns). Restricted list (admin +
    // leadership); it is the trigger list for the payroll Power Automate flow.
    PayrollSummaries: [
      'Title', 'Month', 'Year', 'Joiners', 'Leavers', 'BonusData',
    ],
    LCIModels: [
      'Title', 'Status', 'ClientName', 'ProjectID', 'Location',
      'LocalCurrency', 'DisplayCurrency', 'FXRateLocalToDisplay', 'StartMonth',
      'HorizonMonths', 'AssignedDMEmail', 'EmployerBurdenPct', 'SalaryMonths',
      'OfficeCostPerHead', 'EoRFeePerHead', 'SectionsEnabled', 'Assumptions',
      'NoticeMonths',
    ],
    LCIModelRows: [
      'Title', 'RowType', 'Team', 'CareerLevel', 'AnnualSalary', 'BonusPct',
      'Quantity', 'ExitMonth', 'LegacyCategory', 'NoticeMonthsOverride',
      'MonthValues', 'SortOrder', 'ModelIDLookupId',
    ],
    LCIMilestones: [
      'Title', 'StartMonth', 'EndMonth', 'SortOrder', 'ModelIDLookupId',
    ],
    LCIReports: [
      'Title', 'ModelIDs', 'Observations', 'CreatedByEmail',
    ],
    LCILocations: [
      'Title', 'EmployerBurdenPct', 'FXRateToGBP', 'Currency',
      'Sal_SoftwareEngineering', 'Sal_Technology', 'Sal_Product',
      'Sal_SalesGTM', 'Sal_CustomerSuccess', 'Sal_Finance', 'Sal_Marketing',
      'Sal_Operations', 'Sal_HR', 'Sal_Legal',
    ],
    CoEPlanRows: [
      'Title', 'ProjectID', 'TalentPartner', 'OpenDate', 'RecruitmentWeeks',
      'NoticeWeeks', 'OnboardingWeeks', 'LinkedRoleID', 'SortOrder',
      'LinkedHeadcountID',   // N-312: plain Number — the RoleHeadcount row the plan row tracks
    ],
    // N-317: no longer read — the Hiring Plan's Planned vs Actual Role Opens
    // view replaced the forecast table. Kept registered: data retained, and
    // Data Health still watches the list.
    CoEPlanForecast: [
      'ProjectID', 'ForecastMonth', 'ForecastedHires',
    ],
    Notifications: [
      'Title', 'RecipientEmail', 'CreatedAt', 'IsRead', 'Tone', 'Body',
      'Status', 'TriggerKey', 'TriggerType', 'DeepLink',
    ],
    // ── Time-series snapshots (N-085 / L-1a) ───────────────────
    Snapshots: [
      'Title', 'ProjectIDLookupId', 'WeekEndingDate', 'OpenRoles',
      'RolesByStage', 'AvgDaysOpen', 'PlacementsInPeriod', 'ActivityTotals',
      'FlaggedCount', 'Utilisation', 'CreatedAt',
    ],
    // ── Client-side error telemetry (N-172 / F-7a) ──────────────
    // Full business-column set, per the rules above. 'OccurredAt' is a TEXT
    // column holding an ISO 8601 string, deliberately not a SharePoint Date
    // and Time column — see the note in the N-172 spec. 'ErrorType' and
    // 'Status' are written by the engine and read by N-173.
    Diagnostics: [
      'Title', 'UserEmail', 'Module', 'Page', 'Message', 'Stack',
      'UserAgent', 'OccurredAt', 'ErrorType', 'Status',
      // N-563: Graph request tracing. Written only when a Graph failure carries them.
      'ClientRequestId', 'GraphRequestId', 'HttpStatus', 'GraphPath',
    ],
    // ── WeeklyActivity anomaly acknowledgements (N-273) ─────────
    // 'AcknowledgedAt' is a TEXT column holding an ISO 8601 instant, not a
    // SharePoint Date and Time column (same reasoning as Diagnostics.OccurredAt).
    // 'SubjectKey' is the role id as text — deliberately not a Lookup, so an
    // acknowledgement survives the role being deleted.
    AnomalyAcks: [
      'Title', 'CheckType', 'SubjectKey', 'Signature', 'Note',
      'AcknowledgedBy', 'AcknowledgedAt', 'Status',
    ],
    // ── List growth telemetry (N-565 / R4-3) ────────────────────
    // 'Title' is the month as 'YYYY-MM' TEXT; 'RecordedAt' a text ISO instant; 'Counts' and
    // 'BaselineBytes' are multi-line text columns holding compact JSON objects keyed by list name.
    ListGrowth: ['Title', 'RecordedAt', 'Counts', 'BaselineBytes'],
  },

  // ── SharePoint list-view threshold guard (F-10 / N-092) ────────────
  // Row-count warning threshold shown on Admin > Data Health. This is the
  // amber warning line, not the SharePoint hard limit — the hard limit
  // (5,000 rows scanned by a filtered/sorted query on an unindexed column)
  // is fixed by SharePoint itself and is not configurable.
  LIST_ROW_COUNT_WARNING_THRESHOLD: 4000,

  // N-565 (R4-3 / S-11). List growth telemetry on Admin > Data Health: one ListGrowth row per month
  // (first admin open of the month; manual cadence, R4-D6). The growth rate is the average change per
  // month across the last forecastWindow snapshots, shown from forecastMinSnapshots; "crosses N in ~M
  // months" is measured against LIST_ROW_COUNT_WARNING_THRESHOLD above (not repeated here) and is shown as
  // "More than 5 years" past forecastHorizonMonths. triggers = the recorded revisit triggers, evaluated
  // against live row counts and the last recorded delta-baseline sizes:
  //   metric 'rows'          at: null  -> LIST_ROW_COUNT_WARNING_THRESHOLD
  //   metric 'baselineBytes' list '*delta' -> every list in CONFIG.DELTA.enrolledLists, each on its own
  // Quoted from: N-140 / N-158 (WeeklyActivity past ~1,500 rows, Placements above 4,000) and R4-12 / N-574
  // (a delta baseline above ~1 MB).
  LIST_GROWTH: {
    forecastWindow:        3,
    forecastMinSnapshots:  2,
    forecastHorizonMonths: 60,
    triggers: [
      { id: 'wa-rows',     list: 'WeeklyActivity', metric: 'rows',          at: 1500,    ref: 'N-140 / N-158' },
      { id: 'pl-rows',     list: 'Placements',     metric: 'rows',          at: null,    ref: 'N-140' },
      { id: 'delta-bytes', list: '*delta',         metric: 'baselineBytes', at: 1048576, ref: 'R4-12 / N-574' },
    ],
  },

  // N-154 (F-10b). Data Health watches EVERY list registered in
  // FIELD_ALIASES. This is the opt-OUT, and it ships empty on purpose.
  //
  // Before N-154 the watched set was Object.keys(CONFIG.LIST_FIELDS) — a map
  // that exists for field projection, not monitoring — so a list was watched
  // only as a side effect of someone having optimised its payload, and 15 of
  // 29 lists were invisible to the threshold guard. Any opt-IN registry
  // recreates that: the next list gets added to FIELD_ALIASES and forgotten
  // here. Add a name below only with a comment saying why it does not need
  // watching, and expect it to be named on the Data Health tab.
  DATA_HEALTH_EXCLUDED_LISTS: [],

  // N-285 (SEC-5). Lists whose SharePoint read permission is withdrawn from
  // ordinary users by the Tier 2 lock (N-288; matrix C-2). For a name here,
  // getItems() (graph-client.js) treats an HTTP 403 as "no rows": it returns a fresh
  // empty array — no toast, no cache entry in either tier — and records the
  // denial so a caller that must not act on missing data can ask
  // wasListDenied(). A 403 on any list NOT named here, or any other error on
  // one that is, still throws. Keep in step with the N-288 runbook; adding a
  // list here is the whole opt-in. PeoplePay (N-286) and PayrollSummaries
  // (N-300) are locked at creation.
  RESTRICTED_LISTS: [
    'GPInvoices',
    'SalesForecasts',
    'LCILocations',
    'PeoplePay',
    'PayrollSummaries',
    // N-456 (MM-6): My Details. Each row is locked to its employee by the access flow; Newton Users have no list-level
    // access, so a 403 for an ordinary user means "no row yet". An Admin / People Ops 403 is a misconfiguration:
    // getMyDetails() reports it via wasListDenied(), never as zero rows.
    'PeopleDetails',
    'SurveyResponses',
    'AnomalyAcks',
    'Diagnostics',
    // N-435 (PDP-3): the five personal PDP lists (CONFIG.PDP.PERSONAL_LIST_KEYS, js/pdp-config.js). Items carry
    // per-item permissions set by the PDP access flow, so a user with nothing shared gets a 403
    // = "no records". An Admin / People Ops denial is a misconfiguration: getPdpAccessReport()
    // reports it via wasListDenied(), never as zero rows.
    'PDPCycles',
    'PDPMeetings',
    'PDPGoals',
    'PDPActions',
    'PDPScores',
    // N-532 (BG-1): Goals & Actions. Locked to Newton Admins + Newton Leadership; a 403 for anyone else means "no rows".
    'BusinessGoals',
    'BusinessActions',
    'BusinessGoalUpdates',
    // N-598 (MOB-8): Director Mobile nudge templates. Locked to Newton Admins; a 403 for anyone else means "no rows". An Admin 403 is a
    // misconfiguration: getNudgeTemplates() reports it via wasListDenied(), never as zero rows.
    'NudgeTemplates',
    // N-599 (MOB-9): the nudge send log (recipient, template, the exact text sent). Locked to Newton Admins; an Admin 403 is a
    // misconfiguration: getNudgeLog() throws it (the send fails closed), never reads it as an empty log.
    'NudgeLog',
  ],

  // N-285. Shown on the Command Centre Utilisation / Revenue tiles when the
  // signed-in account cannot read SalesForecasts (wasListDenied). Without it
  // an empty forecast list would read as a real, red result.
  CC_FORECAST_DENIED_TEXT: 'No access to forecast data',

  // N-336. Command Centre Project Health detail — scorecard window toggle.
  // First entry is the default on every page load.
  CC_HEALTH_WINDOWS: [
    { weeks: 4,  label: 'Rolling Monthly'   },
    { weeks: 13, label: 'Rolling Quarterly' },
  ],

  // N-286. Shown above the Employee Tracker when an admin/leadership account
  // cannot read PeoplePay (wasListDenied) — otherwise blank salaries would
  // read as "no salary on record".
  PEOPLE_PAY_DENIED_TEXT: 'Salary data unavailable — your account cannot read the PeoplePay list.',

  // N-457 (MM-7): the employee record page (employee-page.js), opened from the Employee Tracker name link. EMPLOYMENT is the
  // registry for the Employment card: key = the People column (or 'role' / 'ReportsTo' / 'Salary' for the derived rows), kind = how
  // the value is read ('text' / 'role' / 'date' / 'manager' / 'salary'), hideFor = staff kinds the row is left off for
  // ('internal' / 'external'; the Salary row is also left off for any role that may not see pay). SALARY_LOCATION = the only
  // location a salary is shown for (the tracker's rule). RECORD_HREF / EDIT_DETAILS_HREF = the two cross-page links; the person's
  // id is appended (employee-logic.js validates it). TEXT = every message, so no markup carries wording.
  EMPLOYEE_PAGE: {
    RECORD_HREF: 'people.html#peopleTracker?action=record&id=',
    EDIT_DETAILS_HREF: 'my-momentum.html#myDetails?person=',
    SALARY_LOCATION: 'UK',
    EMPLOYMENT: [
      { key: 'role',         label: 'Level / function', kind: 'role' },
      { key: 'StaffType',    label: 'Staff type',       kind: 'text' },
      { key: 'ContractType', label: 'Contract',         kind: 'text', hideFor: ['external'] },
      { key: 'Location',     label: 'Location',         kind: 'text' },
      { key: 'StartDate',    label: 'Start date',       kind: 'date' },
      { key: 'EndDate',      label: 'End date',         kind: 'date' },
      { key: 'LevelSince',   label: 'Level since',      kind: 'date', hideFor: ['internal', 'external'] },
      { key: 'ReportsTo',    label: 'Reports to',       kind: 'manager' },
      { key: 'WorkEmail',    label: 'Work email',       kind: 'text' },
      { key: 'Salary',       label: 'Salary',           kind: 'salary', hideFor: ['external'] },
    ],
    TEXT: {
      dash: '—',
      back: 'Back to Employee Tracker',
      edit: 'Edit employee',
      employment: 'Employment',
      unavailable: 'This employee isn’t available.',
      loadFailed: 'This employee couldn’t be loaded.',
      revealSalary: 'Reveal salary',
      hideSalary: 'Hide salary',
      detailsTitle: 'My Details',
      detailsHint: 'Only the employee, Admin and People Ops can see these. Edit details opens the form in My Momentum.',
      editDetails: 'Edit details',
      noDetails: 'No details recorded yet.',
      detailsLoadFailed: 'These details could not be loaded. Refresh the page to try again.',
      backToRecord: 'Back to {name}’s record',
    },
  },

  // N-300. Payroll Summary send. PAY_DENIED blocks a send that would email
  // blank salaries; ALREADY_SENT replaces the old silent no-op when a month
  // already has a PayrollSummaries row. {period} → e.g. "October 2026".
  PAYROLL_PAY_DENIED_TEXT: 'Payroll summary not sent — your account cannot read the PeoplePay list, so starters\' salaries would be blank.',
  PAYROLL_ALREADY_SENT_TEXT: 'A payroll summary for {period} was already sent. Nothing new was sent. To resend, ask an admin to delete that month\'s row in the PayrollSummaries list.',

  // N-271 (DS-3): WeeklyActivity anomaly flags — Admin > Data Health.
  // Read-only; every number below is a tunable, none is a SharePoint limit.
  //   funnelPairs   — cumulative per role: flag when the LATER stage's total
  //                   over all the role's rows exceeds the EARLIER stage's
  //                   (strict >). Hard-dependency pairs only; stages a role
  //                   can legitimately skip (Screened, Interview2Plus,
  //                   FinalInterview) are deliberately absent.
  //   noActivity    — open roles (TTF_CENSORED_STAGES) with no dated row in
  //                   the current in-progress week or the previous
  //                   recentWeeks - 1 weeks: recentWeeks COUNTS THE CURRENT
  //                   WEEK, so 2 = this week + last week. A role is judged
  //                   only once it has been open for the whole window.
  //   spikes        — per TP per week, summed across their roles: flag a
  //                   field whose value is > multiplier x the median of the
  //                   TP's previous baselineWeeks weeks that have rows (needs
  //                   minBaselineWeeks of them) AND >= minValue. Only the
  //                   last reportWeeks completed weeks are reported.
  //   displayRows   — rows shown per table; the rest collapse to "+N more".
  //   acknowledge   — (N-273) Impossible-funnel acknowledgements, stored in the
  //                   AnomalyAcks list. noteMaxChars caps the optional reason.
  //                   An acknowledgement hides a flag only while the role AND
  //                   its signature (the breaches, in funnelPairs order) both
  //                   match, so editing funnelPairs makes existing
  //                   acknowledgements stop matching and the flags return.
  WEEKLY_ANOMALIES: {
    funnelPairs: [
      { later: 'Responses',  earlier: 'Outreach'   },
      { later: 'Interview1', earlier: 'Submitted'  },
      { later: 'Offers',     earlier: 'Interview1' },
      { later: 'Hires',      earlier: 'Offers'     },
    ],
    noActivity: { recentWeeks: 2 },
    spikes: {
      fields: ['Outreach', 'Responses', 'Screened', 'Submitted'],
      baselineWeeks: 8, minBaselineWeeks: 4,
      multiplier: 3, minValue: 10,
      reportWeeks: 13,
    },
    displayRows: 50,
    acknowledge: { noteMaxChars: 500 },
  },

  // N-174 (F-11a). Columns the Schema Check panel never reports as
  // "Unexpected", regardless of whether a list's FIELD_ALIASES/LIST_FIELDS
  // entry mentions them. 'Title' physically exists on every SharePoint
  // list, but 9 lists register FIELD_ALIASES as {} (no alias) and
  // CoEPlanForecast's LIST_FIELDS entry omits it on purpose (never read) —
  // without this exclusion those rows would show a permanent false
  // "Unexpected: Title" that isn't a real schema problem.
  //
  // The rest of this array is SharePoint's own built-in list-item columns.
  // Originally this filter relied on getListColumns()'s `hidden` flag
  // instead (see api.js history) — that was proven wrong in QA (20 Aug
  // 2026): a live console check against Newton's own tenant showed
  // `_ColorTag` and `Author` — both genuine SharePoint system columns —
  // coming back `hidden: false`. `readOnly` doesn't substitute either
  // (`Attachments` is a real built-in field but `readOnly: false`). Name is
  // the only signal that actually works here. This list is small and
  // stable — Microsoft hasn't changed these internal names in years — so
  // the maintenance cost is low.
  SCHEMA_CHECK_IGNORE_COLUMNS: [
    'Title',
    'ID', 'ContentType', 'Created', 'Modified', 'Author', 'Editor',
    'Attachments', 'Edit', 'LinkTitle', 'LinkTitleNoMenu', 'DocIcon',
    'ItemChildCount', 'FolderChildCount', '_UIVersionString', '_ColorTag',
    'ComplianceAssetId', '_ComplianceFlags', '_ComplianceTag',
    '_ComplianceTagWrittenTime', '_ComplianceTagUserId', '_IsRecord',
    'AppAuthor', 'AppEditor',
  ],

  // Columns indexed so N-093 (F-2) can push filtering server-side.
  // These are the base SharePoint columns (the ones SharePoint indexes),
  // NOT the Graph shadow properties Newton reads data through — e.g.
  // 'ProjectID' here is the lookup column itself, distinct from
  // 'ProjectIDLookupId' in CONFIG.LIST_FIELDS.
  // Placements has no ProjectID column of its own (only RoleIDLookupId), so
  // it cannot be project-scoped server-side at all — N-093 confirmed this
  // against forms-placement.js:submitPlacementForm, which never persists the form's
  // project dropdown. Placements is date-scoped instead, on
  // OfferAcceptedDate, which is why that column joins this list.
  INDEX_TARGETS: [
    { list: 'Roles',           column: 'ProjectID' },
    { list: 'Roles',           column: 'Stage' },
    { list: 'WeeklyActivity',  column: 'WeekEndingDate' },
    // N-568: the idempotency key; SharePoint needs the index before Enforce unique values.
    { list: 'WeeklyActivity',  column: 'ActivityKey' },
    // N-580: the SurveyCompletions idempotency key; SharePoint needs the index before Enforce unique values.
    { list: 'SurveyCompletions', column: 'CompletionKey' },
    // N-581: CCStatus.Title is the tile key (Enforce unique values needs the index first).
    { list: 'CCStatus',        column: 'Title' },
    // N-579: the RoleHeadcount idempotency key; SharePoint needs the index before Enforce unique values.
    { list: 'RoleHeadcount',   column: 'HeadcountKey' },
    { list: 'Placements',      column: 'OfferAcceptedDate' },
    // N-094 (F-2b): the Project Dashboard scopes Placements and
    // RejectedOffers by the project's role-id set, because neither list has
    // a ProjectID column. That is an OR chain on a lookup column — index it
    // or it becomes the exact shape SharePoint degrades on.
    { list: 'Placements',      column: 'RoleID' },
    { list: 'RejectedOffers',  column: 'RoleID' },
    // N-153: the list's first date column, so N-152 can window on it.
    { list: 'RejectedOffers',  column: 'RejectionDate' },
    // N-306: headcount is scoped by role and by project; placements by
    // headcount (N-309 analytics). All three are plain Number columns.
    { list: 'RoleHeadcount',   column: 'RoleID' },
    { list: 'RoleHeadcount',   column: 'ProjectID' },
    { list: 'Placements',      column: 'HeadcountID' },
    // N-361 (PT-1): the Project Team columns on Assignments. N-367 scopes project
    // visibility by them, server-side. Plain Number / text columns.
    { list: 'Assignments',     column: 'ProjectID' },
    { list: 'Assignments',     column: 'UserEmail' },
  ],

  // N-093 (F-2a). Above this many assigned projects, getRolesForUser stops
  // fanning out one filtered request per project and falls back to a single
  // unfiltered fetch — past this point the request storm costs more than the
  // payload it saves.
  SCOPE_FANOUT_MAX: 25,

  // N-094 (F-2b). Ceiling on the role-id OR chain built by _odataIn(). Above
  // this many roles on one project, the query drops the clause and the
  // caller falls back to an unfiltered fetch plus its existing client-side
  // filter — past this point the URL length and the OR-chain scan cost more
  // than the payload they save.
  ROLE_ID_FILTER_MAX: 40,

  // N-093 (F-2a). Options for the Weekly Activity period selector, in weeks.
  // 0 means "All time" and must produce NO date clause at all.
  DATE_WINDOW_WEEKS: [13, 26, 52, 0],
  // N-158: a server-side `ge` bound cannot match a null WeekEndingDate, so
  // any non-zero default here SILENTLY DROPS every WeeklyActivity row with
  // no WeekEndingDate from the Activity list page — the four
  // weekEndingDate(Year, WeekNumber) fallback call sites (dashboard-core.js,
  // dashboard-company.js, dashboard-project-panels.js x2) exist because such
  // rows are expected. Measured 18 Aug 2026: WeeklyActivity 184 rows total —
  // nowhere near the volume a bound exists to protect against. Revisit once
  // WeeklyActivity passes ~1,500 rows, and only after the null case is
  // handled (see the Data Health "missing WeekEndingDate" probe in api.js).
  DATE_WINDOW_DEFAULT_WEEKS: 0,

  // N-151 (T-8a). Placements gets its OWN default, not Activity's: it is a
  // far lower-volume list. Must be one of DATE_WINDOW_WEEKS.
  // N-158: same null-drop rule as DATE_WINDOW_DEFAULT_WEEKS above — a bound
  // here cannot match a null OfferAcceptedDate. Measured 18 Aug 2026:
  // Placements 18 rows total, so a year-long default was hiding rows for no
  // payload gain. Set to All time; revisit alongside DATE_WINDOW_DEFAULT_WEEKS.
  PLACEMENTS_DEFAULT_WEEKS: 0,

  // N-152 (T-8b). Rejected Offers defaults to 0 = All time, and this must NOT
  // be changed to a bounded value without first solving the null problem:
  // getRejectedOffers({fromDay}) sends `RejectionDate ge ...`, and SharePoint
  // cannot match a null against `ge`, so any bounded default SILENTLY DROPS
  // every row with no RejectionDate — including the pre-N-153 rows that were
  // deliberately never backfilled. Client-side the rule is the opposite: null
  // is always-included. The list is small enough that there is no payload win
  // to trade for that risk. See the caution comment on getRejectedOffers().
  REJECTIONS_DEFAULT_WEEKS: 0,

  // N-152 (T-8b). Render-only page sizes for long tables — these NEVER reach
  // a $filter. 0 means "All", and must render every matching row.
  PAGE_SIZES: [25, 50, 100, 0],
  PAGE_SIZE_DEFAULT: 50,

  // Maps hire location (country) to ISO currency code.
  // Used to auto-derive currency when a role is created/edited,
  // and when a placement is recorded against a role.
  COUNTRY_CURRENCY: {
    "UK":              "GBP",
    "Ireland":         "EUR",
    "Croatia":         "EUR",
    "Germany":         "EUR",
    "France":          "EUR",
    "Netherlands":     "EUR",
    "Spain":           "EUR",
    "Portugal":        "EUR",
    "USA":             "USD",
    "Canada":          "CAD",
    "Australia":       "AUD",
    "Singapore":       "SGD",
    "UAE":             "AED",
    "South Africa":    "ZAR",
    "Sri Lanka":       "LKR",
    "Tunisia":         "TND",
    "Romania":         "RON",
    "Poland":          "PLN",
    "India":           "INR",
    "Philippines":     "PHP",
    "Mexico":          "MXN",
    "Brazil":          "BRL",
    "Vietnam":         "VND",
    "Egypt":           "EGP",
    "Turkey":          "TRY",
    "Bulgaria":        "BGN",
    "Hungary":         "HUF",
    "Czech Republic":  "CZK",
    "Colombia":        "COP",
    "Argentina":       "ARS",
    "Peru":            "PEN",
    "Costa Rica":      "CRC",
    "Denmark":         "DKK",
    "Serbia":          "RSD",
    "Estonia":         "EUR",
    "Sweden":          "SEK",
    "Belgium":         "EUR",
    "Slovakia":        "EUR",
    "Finland":         "EUR", 
    "Japan":           "JPY",
  },

  ANALYTICS_BENCHMARKS: {
  outreachConversion:   0.25,  // 25% — Outreach → Response
  submissionConversion: 0.80,  // 80% — Submitted → Interview 1
  interviewToOffer:     0.20,  // 20% (5:1) — Interview 1 → Offer
  offerSuccess:         0.80,  // 80% — Offer → Hire
  timeToHireDays:       45,    // 45 days
  flagThreshold:        0.80,  // flag at 80% of benchmark
},

  // N-381 (DA-1): SLA targets (Delivery Assurance epic, N-380). Stored in the
  // SLATargets list: a DEFAULT row per project type (ProjectType set) and an
  // OVERRIDE row per project (ProjectID > 0). A blank metric is "no target" on
  // a default row and "inherit" on an override row. Read through
  // slaTargetsFor() (sla-targets.js) - never by hand.
  SLA: {
    LIST: 'SLATargets',
    // Order = display order. key = the name used in code, column = SharePoint
    // column. Labels and units live here so the editor and panels do not
    // redeclare them.
    METRICS: [
      { key: 'firstSubmissionDays', column: 'FirstSubmissionDays', label: 'Time to first submission',      unit: 'days',     decimals: 0 },
      { key: 'submissionsPerWeek',  column: 'SubmissionsPerWeek',  label: 'Submissions per role per week', unit: 'per week', decimals: 2 },
      { key: 'timeToOfferDays',     column: 'TimeToOfferDays',     label: 'Time to offer',                 unit: 'days',     decimals: 0 },
      { key: 'timeToHireDays',      column: 'TimeToHireDays',      label: 'Time to hire',                  unit: 'days',     decimals: 0 },
    ],
    // Values written by Admin > Data Health > SLA targets > Seed defaults. A
    // metric not listed is seeded blank (not evaluated). Deliberately its own
    // literal and NOT ANALYTICS_BENCHMARKS.timeToHireDays: that one is the
    // flag / pace threshold, this is the contractual target, and neither may
    // move the other (N-381 decision). Asserted.
    SEED_DEFAULTS: { timeToHireDays: 45 },
    // N-382: ceiling for an SLA target typed into the editor (days or per week). A typo
    // guard, not a business rule.
    MAX_VALUE: 3650,
    // N-383 (DA-3): SLA calc engine (sla-engine.js computeProjectSla). Stage
    // names are anchors only - every band is expanded over ROLE_STAGES by
    // index (slaStageBand), never listed. Checked at load
    // (sla-engine.js slaEngineConfigCheck).
    ENGINE: {
      // DA-D6: stages that pause the per-hire clock.
      pauseStages: ['On-hold'],
      // RoleHistory evidence of a submission: a FORWARD entry into this band.
      submissionBand: { from: 'Submitted', to: 'Offered' },
      // RoleHistory evidence of an offer: a forward entry into this stage.
      offerStage: 'Offered',
      // N-383 decision (open point 3a): a week counts toward submissions per
      // week only when the role touches one of these stages during it.
      activeWeekBand: { from: 'Sourcing', to: 'Final Interview' },
      // N-383 decision (open point 3b): trailing ACTIVE weeks in the rolling
      // mean; a role is evaluated once it has this many active weeks.
      rollingWeeks: 4,
    },
    // N-384 (DA-4): SLA panel. RAG bands on attainment % (met / evaluated): >= green is
    // green, >= amber is amber, else red; no evaluated events is grey. Chris, 23 Oct 2026.
    // Checked at load (sla-engine.js slaPanelConfigCheck).
    RAG: {
      green: 80,
      amber: 60,
      LABELS: { green: 'On track', amber: 'Watch', red: 'At risk', grey: 'Not rated' },
    },
    // N-384: panel period toggle. days null = all time. The breach list ignores it.
    PERIODS: [
      { key: '90d', label: 'Last 90 days', days: 90 },
      { key: 'all', label: 'All time',     days: null },
    ],
    PERIOD_DEFAULT: '90d',
    // N-384: breach rows shown before "Show all".
    PANEL_BREACH_ROWS: 25,
    // N-385 (DA-5): the fixed period of the Command Centre section and the Report Builder
    // roll-up (Chris, 23 Oct 2026). A PERIODS key with a day count; the panel toggle never moves it.
    ROLLUP_PERIOD: '90d',
  },

  // N-387: the five offer-rejection reasons, in display order. Single source:
  // forms.js, mobile-reporting-ext.js, renderRejectionPanel and the engine.
  REJECTION_REASONS: ['Salary', 'Motivations', 'Counter-offer', 'Took another opportunity', 'Other'],

  // N-387 (DA-7): Rejection Intelligence engine (rejection-engine.js rejectionIntelSummary).
  // Minimum samples below which the engine returns the numbers but no headline
  // claim (Chris, 26 Oct 2026: "Standard"). Checked at load
  // (rejection-engine.js rejectionIntelConfigCheck).
  REJECTION_INTEL: {
    minRejections:    5,   // cluster / reason claim
    minMatchedOffers: 3,   // salary claim: offers with a usable benchmark
    minBenchmarkN:    3,   // an offer's benchmark needs >= this many LCI rows to count as matched
    minFunnelDen:     20,  // funnel step claim: denominator floor
    // Offer / benchmark ratio outside this band = data-entry slip ("45k" typed
    // as 45); counted as `implausible`, never compared.
    plausibleRatio:   { min: 0.25, max: 4 },
    // Free-text LCIModels.Location segment (lower-case) -> COUNTRY_CURRENCY key,
    // for spellings that are not the key itself. Every value must be a
    // COUNTRY_CURRENCY key.
    countryAliases: {
      'united kingdom': 'UK', 'england': 'UK', 'scotland': 'UK', 'wales': 'UK', 'northern ireland': 'UK',
      'united states': 'USA', 'us': 'USA', 'united states of america': 'USA',
      'united arab emirates': 'UAE', 'czechia': 'Czech Republic',
    },
  },

  // N-269: Kaplan–Meier time-to-hire (analytics.js computeTTFPrediction).
  TTF_SURVIVAL: {
    minEvents:   3,  // min completed hires before a pool is used (else fall back / 'Insufficient data')
    minBandDays: 7,  // floor for the ± band
    // N-276 (N-272 D2): roles in these stages are censored at the day they
    // left active work (RoleHistory), not excluded. Cancellation is always the
    // client's call, so it says nothing about how the role was going.
    closedStages:       ['On-hold', 'Cancelled'],
    closedLookbackDays: 365,  // mirrors getHistoricalPlacements()' 1-year placement window
  },

  // N-274 (N-272 D1): the at-risk flag on time-in-stage (analytics.js
  // roleFlagReasons / isRoleFlagged). The target is
  // ANALYTICS_BENCHMARKS.timeToHireDays — not repeated here.
  ROLE_FLAG: {
    // Relative weight of each pipeline stage's share of the target.
    // Budget (days) = weight / sum × target, so changing the target rescales
    // every budget. Order comes from ROLE_STAGES; stages not listed (Backlog,
    // Planning, Closed, On-hold, Cancelled) have no budget and are never
    // age-evaluated. Every key must be a ROLE_STAGES value (checked at load).
    stageWeights: {
      'Sourcing': 15, 'Submitted': 7, 'Interview 1': 7,
      'Interview 2+': 7, 'Final Interview': 5, 'Offered': 4,
    },
    // Count toward the pace signal, never flagged as stuck.
    noStuckStages: ['Final Interview', 'Offered'],
    // Flag when the last windowWeeks of activity hold >= minSubmitted
    // Submitted and Interview1 ÷ Submitted < minRate.
    conversion: { windowWeeks: 6, minSubmitted: 3, minRate: 0.50 },
    // CC Health tile + homepage Health pill, on flagged ÷ open roles:
    // < green → green; <= amber → amber; else red.
    healthRag: { green: 0.25, amber: 0.50 },
  },

  // N-270: learned funnel benchmarks (analytics.js learnFunnelBenchmarks).
  // Beta-binomial: each level's rate is shrunk toward its parent's with
  // priorStrength pseudo-trials; the top level shrinks toward
  // ANALYTICS_BENCHMARKS. Tunable — larger = trust the target more.
  LEARNED_BENCHMARKS: {
    priorStrength: {             // pseudo-trials, per rate (denominator scales differ ~100x)
      outreachConversion:   200,
      submissionConversion: 20,
      interviewToOffer:     20,
      offerSuccess:         10,
    },
    floorFraction: 0.80,         // learned rate never below 80% of the ANALYTICS_BENCHMARKS target
  },

  // N-277 (N-272 D4): stages whose WeeklyActivity feeds the funnel benchmarks
  // on Placement Analytics (analytics.js funnelLearningIndex), besides
  // pipelines with ≥1 fill in the window (N-309 D-8 — open ones included).
  // Cancellation is always the client's call, so the stage progress a cancelled
  // role completed is valid learning. Open / Backlog / On-hold stay out:
  // their funnels are unfinished, which would bias the benchmarks green.
  FUNNEL_LEARNING_EXTRA_STAGES: ['Cancelled'],

  UTILISATION_THRESHOLDS: {
  green: 0.85,  // >= 85% billed = healthy
  amber: 0.75,  // >= 75% billed = watch
  // < 75% = red — colour values in style.css as .cc-tile--red etc.
},

  // Monthly estimated revenue bands — Sales > Revenue Tracking chart
  REVENUE_THRESHOLDS: {
  green: 185000,  // >= £185k / month = healthy
  amber: 160000,  // >= £160k / month = watch
  // < £160k = red
},

  // CoE Hiring Plan — default phase lengths in weeks.
  // Per-row overrides live on the CoEPlanRows list.
  // Handover excluded from v1 (planned for later).
  COE_PHASE_DEFAULTS: {
    recruitmentWeeks: 7,   // R — Open Date → offer accepted
    noticeWeeks:      4,   // N — offer accepted → start
    onboardingWeeks:  6,   // O — start → fully onboarded
    weeksPerNoticeMonth: 4, // months→weeks for LCI notice carried into the plan (N-077)
    finalNoOpenWeeks: 6,    // N-317 / N-320: run rate expects no openings in the final N weeks before the latest planned hire
  },

  // N-318: most month columns in one strip of the Report Builder's Planned vs
  // Actual Role Opens table (months across). Longer plans wrap into evenly
  // sized strips stacked vertically, each repeating the row labels.
  COE_OPENS_STRIP_MONTHS: 18,

  // Graph request retry. maxAttempts = total attempts incl. the first; backoff doubles from
  // baseDelayMs unless the server sends Retry-After. 429/503 retry for every method (N-082).
  // GETs also retry network errors, 502 and 504, and give up on a hung request after timeoutMs
  // (N-569, R4-D4). A timed-out GET gets timeoutMaxAttempts total. Writes: no timeout, and no
  // retry beyond 429/503 (a timed-out write may have applied). timeoutMs 0 = no timeout (kill switch).
  // keyedCreates (N-570, R4-8): { list: key column }. A create on a listed list whose body carries a
  // non-blank key gets the GET timeout + retry rules, because a retry that finds the first attempt already
  // applied is refused by the unique key. Add a list only once Enforce unique values is on for its key
  // column, and give it a resolver for that refusal (see createWeeklyActivity). Remove an entry = off.
  GRAPH_RETRY: { maxAttempts: 4, baseDelayMs: 1000, timeoutMs: 30000, timeoutMaxAttempts: 2, keyedCreates: { WeeklyActivity: 'ActivityKey' } },

  // Optimistic concurrency (N-571, R4-9 / S-2, R4-D2). updateItem sends If-Match only when the caller
  // passes opts.ifMatch AND the list is in `lists` AND enabled is true; a 412 becomes a ConflictError
  // (err.conflict). The baseline is the row's eTag as the user opened it (form, list, grid, prompt, MCP
  // preview). enabled:false = every write blind, exactly as before (kill switch). message / reloadLabel are
  // the one conflict copy (conflictToast in ui-kit.js, the mobile toast, the bulk grid row note).
  CONCURRENCY: {
    enabled:     true,
    lists:       ['Roles', 'WeeklyActivity'],
    message:     'Changed by someone else — reload and make your change again.',
    reloadLabel: 'Reload',
  },

  // People photos (N-337): photos load through Graph download URLs, not a
  // cookie-authenticated <img src>. Those URLs last about an hour, so the
  // in-memory map is re-read after PHOTO_URL_TTL_MS (keep it below an hour).
  // PHOTO_SETTLE_MS caps how long hydratePhotoImgs() — and the Org Chart PDF
  // export waiting on it — will wait for a slow image.
  PHOTO_URL_TTL_MS: 45 * 60 * 1000,
  PHOTO_SETTLE_MS:  8000,

  // Build stamp (N-176 / F-3a). BUMP THIS BY HAND ON EVERY DEPLOY that
  // changes js/ or the shape of any list's data. Every sessionStorage cache
  // key embeds it, and graph-client.js discards on load any entry stamped with a
  // different build — that is the whole deploy-busts-the-cache mechanism.
  // Deliberately separate from sw.js's SW_VERSION: a service worker cannot
  // read config.js and the two have different lifecycles. Bump both.
  APP_BUILD: '2026-09-08a',

  // Two-tier read cache (N-176 / F-3a). Tier 1 is the 30s in-memory Map in
  // graph-client.js and is NOT configured here. This block configures tier 2, the
  // sessionStorage tier that survives navigation.
  // `enabled: false` is a live kill switch — it takes effect on the next
  // read, with no reload.
  // persistentLists (N-177 / F-3b): the REFERENCE lists — data that is read
  // on nearly every page and edited rarely, by an admin, from one place.
  // This array is the single source of truth for enrolment; no list name
  // appears in graph-client.js.
  //
  // NEVER ADD A TRANSACTIONAL LIST HERE. Roles, WeeklyActivity, Placements,
  // Assignments and RoleHistory are the lists a user edits and immediately
  // expects to see change; they stay on tier 1's 30s TTL. N-084 (assignments
  // edited, org chart still showing five people as Unassigned) is what this
  // rule exists to prevent, and a 10-minute TTL would make that class worse.
  //
  // Before enrolling anything new, confirm every write to it goes through
  // createItem/updateItem/deleteItem — those are the only paths that call
  // _cacheInvalidate(). A raw graphRequest('POST'|'PATCH'|'DELETE', ...)
  // against an enrolled list leaves stale data for the full TTL.
  CACHE: {
    enabled:         true,
    prefix:          'newton_cache',
    ttlMs:           600000,   // 10 minutes
    maxEntryBytes:   262144,   // skip persisting anything larger
    persistentLists: [
      // N-282: NEVER enrol an identity/access list (UserAssignments,
      // LeadershipAccess, and — from N-361 — Assignments: it now carries
      // UserEmail + ProjectID and becomes the project-access list in the
      // Project Team epic, N-360). sessionStorage is writable by the user, so a forged
      // tier-2 entry would be served as the real admin/leadership rows and
      // defeat role resolution. They stay on tier 1 (30s, in memory) only.
      'Projects',
      'People',
      'Departments',
      'LCILocations',
      // N-266a: checklist content — admin-edited from one place (Config
      // Panel, N-266b), every write via createItem/updateItem, read on every
      // Projects/Roles render. ChecklistProgress is transactional and must
      // NOT be added here.
      'ChecklistTemplates',
    ],
  },

  // Delta queries (N-186 / F-13a, N-187 / F-13b). Replaces a full
  // re-fetch-and-recache on a tier-1/tier-2 miss with an incremental sync:
  // only rows Graph says changed since the stored deltaLink come back over
  // the wire.
  //
  // A delta-enrolled list's unfiltered read (filter === "") is the only case
  // this engine touches — SharePoint list-item delta queries do not support
  // $filter. Any filtered read against an enrolled list is unaffected: it
  // falls through to the existing tier-1/tier-2/paginated-fetch path exactly
  // as it does today. This is a CLOSED design question, not a gap to revisit
  // — there is no partial $delta + $filter composition to build. A filtered
  // read either gets restructured to read unfiltered and filter client-side
  // (a page-level redesign, not this engine's job) or stays on the paged
  // path permanently.
  //
  // N-187 call-site catalogue — config.js is the single source of truth for
  // which lists are enrolled, so this is where a future reader should look
  // rather than re-deriving it from pages.js/api.js. Full reasoning +
  // measured row counts: newton-pipeline/specs/N-187.md.
  //
  // WeeklyActivity — delta-eligible (unfiltered): api.js getActivityAll (N-453,
  //   My Scorecard "All time"), admin.js:170 (Config Panel
  //   delete-records list), admin.js:326 (Data Health/Snapshots sweep),
  //   dashboard-company.js:160 (Company Dashboard), pages.js:390 (Activity
  //   page — eligible only while DATE_WINDOW_DEFAULT_WEEKS stays 0; a user
  //   narrowing the window re-introduces a filter for that one read),
  //   report-builder.js:411 (unscoped comparison pull).
  // WeeklyActivity — permanent paged fallback (always filtered):
  //   dashboard-core.js and report-builder.js project scope (RoleID-set-
  //   scoped via _odataIn since N-315; unfiltered above ROLE_ID_FILTER_MAX),
  //   market-report.js:128 (RoleID-scoped), getWeeklyActivityNullProjectCount
  //   / getWeeklyActivityNullWeekEndingCount (integrity probes — need the
  //   null filter), getWeeklyActivityForWeek (exact-week lookup; N-568 also
  //   runs it for the duplicate-week pre-check), every
  //   getActivityForAnalytics() caller (api.js resolveScorecardNav + analytics.js loadScorecardData, cc-pages.js x2,
  //   dashboard-project.js, mobile-analytics.js, mobile-scorecards.js,
  //   placement-analytics.js — all pass a real weeksBack, never 0).
  //
  // Placements — delta-eligible (unfiltered): admin.js:196 (Config Panel
  //   delete-records list), admin.js:326 (Data Health/Snapshots sweep),
  //   pages.js:565 (Placements page — eligible only while
  //   PLACEMENTS_DEFAULT_WEEKS stays 0 AND no month/quarter/year chip is
  //   picked), placement-analytics.js:22, report-builder.js:389 and :412.
  // Placements — permanent paged fallback (always filtered): coe-plan.js:139
  //   (RoleID-scoped), dashboard-core.js:98 (RoleID-set-scoped via
  //   _odataIn — Project Dashboard).
  //
  // NEVER add RejectedOffers (or any other list) here without a ticket that
  // names it — it shares getRejectedOffers()'s identical filter shape and is
  // tempting to add "while we're here," but it isn't in F-13's scope.
  DELTA: {
    enabled:       true,   // N-230 (10 Sep 2026): re-enabled. Live diagnosis found
                            // no reproducible defect in the request shape, $batch
                            // routing, or pagination/deltaLink carry-forward — see
                            // newton-pipeline/specs/N-230.md. _deltaMerge (graph-client.js)
                            // now throws on any fields-less item instead of
                            // silently merging it, so a recurrence degrades to a
                            // full resync rather than blank rows.
    enrolledLists: ['WeeklyActivity', 'Placements'],
  },

  // $batch request coalescing (N-188 / F-14). GET-only —
  // concurrent reads that land in the same macrotask window (e.g. Company
  // Dashboard's and Report Builder's Promise.all cohorts) are bundled into
  // one POST /$batch call instead of N separate round trips, each with its
  // own token acquisition. maxSubRequests is Graph's own documented
  // per-$batch limit, not a tuning knob — don't raise it chasing "more
  // savings". Full design: newton-pipeline/specs/N-188.md.
  BATCH: {
    enabled:        true,   // live kill switch — false makes every call go
                             // straight through _graphRequestSolo, exactly
                             // as before N-188, no $batch call ever made
    maxSubRequests: 20,
  },

  // Client-side error telemetry (N-172 / F-7a). js/diagnostics.js reads
  // these on EVERY captured error, so `enabled: false` is a live kill
  // switch — it takes effect with no reload.
  // maxPerSession is a HARD cap per browser-tab session, counted in
  // sessionStorage and spent even when the write itself fails: that is what
  // stops a broken write path becoming an unbounded loop against SharePoint.
  DIAGNOSTICS: {
    enabled:         true,
    maxPerSession:   20,
    maxMessageChars: 1000,
    maxStackChars:   2000,
    // N-563 (R4-1 / S-5). tracing: stamp a client-request-id header on every Graph call and
    // carry it (plus Graph's request-id, status and the path WITHOUT its query string) on a
    // failed call's Error; diagnostics.js writes them to four Diagnostics columns. Live
    // kill switch: false sends no header, and every call behaves exactly as before.
    tracing:         true,
    // metrics: js/graph-metrics.js counts requests / retries / 429s / timeouts and latency per
    // list on every page load; 1 in sampleOneIn sessions writes ONE row (ErrorType 'metrics',
    // Status 'info') flushAfterMs after the page loads. maxPerSession is its OWN cap, never
    // spent from the one above. throttleWatchPct is the S-10 circuit-breaker trigger: the
    // Graph health panel flags it when more than this % of sampled sessions saw a 429.
    metrics: {
      enabled:           true,
      sampleOneIn:       10,      // 0 = never write a row
      flushAfterMs:      60000,
      maxPerSession:     10,
      maxSamplesPerList: 200,     // latency samples kept per list per page load
      panelDays:         7,
      throttleWatchPct:  1,
      // N-572 (R4-10 / S-4) trigger: build in-flight read coalescing when sampled duplicate reads
      // exceed this % of getItems network reads (Graph health shows the figure, Amber above it).
      dupWatchPct:       10,
    },
    // N-564 (R4-2 / S-6): Diagnostics retention (R4-D3). Rows older than retentionDays can be purged by
    // an Admin from Data Health; manual only, nothing is scheduled (R4-D6). One purge run deletes at most
    // purgeMaxPerRun rows, oldest first; deletes go purgeChunkSize at a time (js/diag-retention.js).
    retentionDays:   90,
    purgeMaxPerRun:  1000,
    purgeChunkSize:  10,
  },

  // N-367 / N-368 (PT-7, PT-8): project visibility, the default Project Dashboard
  // project, the TP / DM pickers and the briefing-pack DM check come from the Project
  // Team: the user's non-forecast Assignments rows (Project Team epic, N-360).
  // 'assignments' is the only mode. N-472 (R3-D2) retired the 'legacy' kill switch;
  // rolling back means reverting the commit. Any other value fails closed (every
  // non-admin user has an empty scope and nothing writable) and writes a Diagnostics
  // row, ErrorType 'config' (accessScopeValid, permissions.js; _accessScopeOk, api-access.js).
  // Admin is decided from UserAssignments regardless.
  ACCESS_SCOPE: {
    mode: 'assignments',
  },
  
  // Single source of truth for the module switcher dropdown.
  // To add a new module, add it here only — all nav files reference this.
  // Home grid (index.html): a module gets a home tile only if it has homeOrder
  // (tile position) — its tile copy is `desc`. Command Centre has neither; the
  // home page shows it as a banner instead of a tile.
  // NOTE: People is visible to DM + TP so they can reach the Org Chart. Their
  // scorecards live in My Momentum since N-453 (My Scorecard / Team Scorecards);
  // the People module's own nav (people-router.js) restricts them to the Org Chart.
  // N-331: People Ops get the whole People module; Sales and Staff reach
  // the Org Chart only (people-router.js).
  OS_MODULES: [
    { key: 'reporting', name: 'Reporting',        icon: 'bar-chart-2', desc: 'Solutions Hub Reporting & Pipeline Analytics', homeOrder: 1,  href: 'reporting.html',        live: true, roles: ['admin','delivery_manager','talent_partner','leadership','people_ops'] },
    { key: 'marketing', name: 'Market Analytics', icon: 'brain', desc: 'Customer Market Reports & Placement Analytics', homeOrder: 4,        href: 'market-reporting.html', live: true, roles: ['admin','delivery_manager','talent_partner'] },
    { key: 'people',    name: 'People',           icon: 'users', desc: 'Headcount, Utilisation & Workforce Planning', homeOrder: 2,        href: 'people.html',           live: true, roles: ['admin','leadership','people_ops','sales','delivery_manager','talent_partner','staff'] },
    // NOTE: Sales is visible to DMs for the LCI Cost Models page only.
    // sales-router.js restricts DMs to that page; model visibility is
    // scoped to AssignedDMEmail in lci-pages.js. N-331: the sales role gets
    // the whole module, all models.
    { key: 'sales',     name: 'Sales & Consulting', icon: 'trending-up', desc: 'LCI Modeling, Sales Pipeline & Revenue Tracking', homeOrder: 3,  href: 'sales.html',            live: true, roles: ['admin','leadership','sales','delivery_manager'] },
    { key: 'command',   name: 'Command Centre',   icon: 'monitor',      href: 'command-centre.html',   live: true, roles: ['admin','leadership'] },
    // N-551 (AMCP-7): Newton for Claude install page for every role that can use the tools. Dropdown only: no desc / homeOrder, so no home tile; not on mobile (Windows desktop only).
    { key: 'claude',    name: 'Newton for Claude', icon: 'download',     href: 'newton-for-claude.html', live: true, roles: ['admin','leadership','delivery_manager','talent_partner'] },
    // N-451 (MM-1): My Momentum — the personal area. Listed in the dropdown for every role, no home-grid tile (no desc / homeOrder).
    { key: 'myMomentum', name: 'My Momentum',      icon: 'user-check',  href: 'my-momentum.html',      live: true, roles: ['admin','leadership','people_ops','sales','delivery_manager','talent_partner','staff'] },
  ],

  // N-451 (MM-1): My Momentum. TABS is the single registry — display order = landing order. A tab shows
  // only when `live` (its page exists; each later task flips its own flag in the diff that adds the page)
  // and relevant to the person (js/my-momentum-logic.js). My Team shows for the PDP signal (Development), for
  // anyone with reports and for ALL_STAFF_ROLES (MM-D8, Team Scorecards; N-453). Desktop only in v1:
  // the module is deliberately not on mobile (mobile is admin-only, N-591).
  MY_MOMENTUM: {
    TABS: [
      { key: 'myHistory',     label: 'My History',     live: true  },   // N-451 shell, N-455 content
      { key: 'myDetails',     label: 'My Details',     live: true  },   // N-456 (restricted PeopleDetails list)
      { key: 'myScorecard',   label: 'My Scorecard',   live: true  },   // N-453 (moved from People)
      { key: 'myDevelopment', label: 'My Development', live: true  },   // N-452 (moved from People)
      { key: 'myOnboarding',  label: 'My Onboarding',  live: true  },   // N-499 (shown only to a joiner with a plan of their own, ONB-D28; N-509)
      { key: 'myBuddying',    label: 'Buddying',       live: true  },   // N-509 (shown only to the buddy of an Active plan, ONB-D37, D38)
      { key: 'myTeam',        label: 'My Team',        live: true  },   // N-452 Development + N-453 Team Scorecards
    ],
    ALL_STAFF_ROLES: [_ROLE_IDS.ADMIN, _ROLE_IDS.LEADERSHIP, _ROLE_IDS.PEOPLE_OPS],
    // N-455 (MM-5): My History. STATUS = the three chips on the assignment record (my-momentum-logic.js mmHistoryRows picks one per row);
    // TILES = the KPI tile labels. Labels live here so no markup carries them.
    HISTORY: {
      STATUS: { completed: 'Completed', current: 'Current', upcoming: 'Upcoming' },
      TILES:  { since: '@ Momentum since', projects: 'Projects completed', hires: 'Total hires' },
    },
    // N-456 (MM-6): My Details. LIST = the restricted per-person list (one row per People row; a Power Automate flow locks each row
    // to its employee). FIELDS is the registry behind the form, the cleaner (mdSavePayload) and Clear: key = the column, group =
    // the form card, kind = how it is validated ('text' / 'phone' / 'email'), max = longest value kept, ac = the browser autofill
    // token on the employee's own form (the on-behalf form always sends 'off'). GROUPS: card title and hint, and `required` = the
    // columns that must ALL be set once ANY column of the group is. GRACE_MIN = minutes a row may stay unlocked before Manage lists
    // it; DISPLAY_ROWS caps the Manage name lists; PHONE_DIGITS = digits a phone must hold. TEXT = every message, so no markup
    // carries wording ({name} / {n} / {max} / {when} / {f} are filled by mdText).
    DETAILS: {
      LIST: 'PeopleDetails',
      GRACE_MIN: 15,
      DISPLAY_ROWS: 10,
      PHONE_DIGITS: { min: 6, max: 15 },
      FIELDS: [
        { key: 'EmergencyName',         label: 'Name',                group: 'emergency', kind: 'text',  max: 100, ac: 'off' },
        { key: 'EmergencyRelationship', label: 'Relationship',        group: 'emergency', kind: 'text',  max: 50,  ac: 'off' },
        { key: 'EmergencyPhone',        label: 'Phone',               group: 'emergency', kind: 'phone', max: 30,  ac: 'off' },
        { key: 'EmergencyPhoneAlt',     label: 'Alternative phone',   group: 'emergency', kind: 'phone', max: 30,  ac: 'off' },
        { key: 'PersonalMobile',        label: 'Personal mobile',     group: 'contact',   kind: 'phone', max: 30,  ac: 'tel' },
        { key: 'PersonalEmail',         label: 'Personal email',      group: 'contact',   kind: 'email', max: 254, ac: 'email' },
        { key: 'AddressLine1',          label: 'Address line 1',      group: 'address',   kind: 'text',  max: 150, ac: 'address-line1' },
        { key: 'AddressLine2',          label: 'Address line 2',      group: 'address',   kind: 'text',  max: 150, ac: 'address-line2' },
        { key: 'AddressTown',           label: 'Town / city',         group: 'address',   kind: 'text',  max: 100, ac: 'address-level2' },
        { key: 'AddressPostcode',       label: 'Postcode',            group: 'address',   kind: 'text',  max: 20,  ac: 'postal-code' },
        { key: 'AddressCountry',        label: 'Country',             group: 'address',   kind: 'text',  max: 80,  ac: 'country-name' },
      ],
      GROUPS: {
        emergency: { title: 'Emergency contact', hint: 'One primary contact. Name, relationship and phone are needed once you fill any of these in.', required: ['EmergencyName', 'EmergencyRelationship', 'EmergencyPhone'] },
        contact:   { title: 'Personal contact',  hint: 'How People Ops can reach you outside work.', required: [] },
        address:   { title: 'Home address',      hint: 'Address line 1, town / city and country are needed once you fill any of these in. Postcode is optional.', required: ['AddressLine1', 'AddressTown', 'AddressCountry'] },
      },
      STAMP: ['UpdatedBy', 'UpdatedAt', 'UpdatedOnBehalf'],
      TEXT: {
        title: 'My Details',
        privacyNote: 'Only you, Admin and People Ops can see these details.',
        save: 'Save',
        saved: 'Saved.',
        saveFailed: 'Your details could not be saved. Try again, and tell a Newton admin if it keeps happening.',
        invalid: 'Some details need fixing before they can be saved.',
        required: 'Needed once any detail in this card is filled in.',
        tooLong: 'Too long (most {max} characters).',
        badPhone: 'Enter a phone number with digits, spaces, + ( ) - or . only.',
        badEmail: 'Enter a valid email address.',
        lastUpdated: 'Last updated {when}.',
        byOnYourBehalf: 'Updated by {name} on your behalf.',
        byOnBehalf: 'Updated by {name} on behalf of the employee.',
        ghostTitle: 'Not available in Ghost Mode',
        ghost: 'My Details is not available in Ghost Mode. It shows real personal data, so it stays closed while you view Newton as someone else.',
        noOwnTitle: 'Choose a person',
        noOwn: 'You have no employee record, so there are no details of your own to enter. Choose a person above to view or edit theirs.',
        notAllowedTitle: 'Not available',
        notAllowed: 'You cannot open these details.',
        badPerson: 'That person could not be found.',
        notReadyTitle: 'Your details are not ready yet',
        notReady: 'Your details are not ready yet. Try again in a few minutes, or ask People Ops.',
        loadFailedTitle: 'We could not load these details',
        loadFailed: 'Refresh the page to try again. If it keeps happening, tell a Newton admin.',
        noAccessAdmin: 'No access to the PeopleDetails list. Check the list permissions (Owners, Newton Admins and Newton People).',
        pickerLabel: 'Whose details',
        pickerOwn: 'My own details',
        pickerSearch: 'Type a name to search',
        pickerLeft: 'Left',
        pickerNoMatch: 'No one matches that name.',
        pickerCount: '{n} people',
        pickerHint: 'Admin and People Ops can add or correct anyone’s details. Changes are stamped with who made them and when.',
        editingFor: 'Editing {name}’s details',
        noWorkEmailNote: 'This person has no work email yet. Their details are saved, but they cannot see them until it is set.',
        leaveTitle: 'Leave without saving?',
        leaveMsg: 'You have unsaved changes to these details.',
        leave: 'Leave',
        manageTitle: 'Manage',
        manageHint: 'Rows, locks and leavers. Reads run when you press Check, and only names are shown, never the details themselves.',
        check: 'Check',
        checkFailed: 'The check could not run. Try again.',
        denied: 'Denied',
        colCheck: 'Check',
        colPeople: 'People',
        chkMissing: 'People with no row',
        chkNoEmail: 'People with no work email (their row cannot be locked yet)',
        chkDrift: 'Row email needs setting to the work email',
        chkUnlocked: 'Rows not locked after the grace period',
        chkDuplicates: 'People with more than one row',
        chkLeavers: 'Leavers still holding details',
        unlockedHint: 'Check the flow’s run history (Power Automate, Newton My Details access). Until it locks a row, only Admin and People Ops can read it.',
        leaversHint: 'Clear contents blanks the details but keeps the row. Earlier versions stay in SharePoint’s version history until a site admin removes them.',
        createRows: 'Create {n} rows',
        createTitle: 'Create missing rows',
        createMsg: 'Create {n} empty My Details rows. Each is readable by Admin and People Ops only until the access flow locks it to its employee.',
        fixEmails: 'Fix {n} emails',
        fixTitle: 'Set row emails',
        fixMsg: 'Set the email on {n} rows to the person’s work email. The access flow then locks each row to that person.',
        clear: 'Clear contents',
        clearTitle: 'Clear these details',
        clearMsg: 'Blank every detail held for {name}? The row stays. This cannot be undone from Newton.',
        created: 'Created {n} rows.',
        fixed: 'Set {n} row emails.',
        cleared: 'Details cleared.',
        doneWithFailures: '{n} done, {f} failed. Check again for what is left.',
        actionFailed: 'That did not complete. Check again to see where it stopped.',
      },
    },
    // N-452 / N-453: old People deep links -> My Momentum tab keys. people-app.js sends the visitor on before sign-in
    // (my-momentum-logic.js mmRedirectTarget).
    REDIRECTS: { myDevelopment: 'myDevelopment', teamDevelopment: 'myTeam', scorecards: 'myScorecard' },
    // N-453: hash / Command Bar keys that name a sub-tab, not a tab. my-momentum-logic.js mmResolveDeepLink().
    DEEP_LINKS: { teamScorecards: { tab: 'myTeam', sub: 'scorecards' }, teamOnboarding: { tab: 'myTeam', sub: 'onboarding' }, onboardingRituals: { tab: 'myOnboarding', sub: 'rituals' }, onboardingExpectations: { tab: 'myOnboarding', sub: 'expectations' }, onboardingLibrary: { tab: 'myOnboarding', sub: 'library' } },   // N-500: Processes & Rituals sub-tab of My Onboarding; N-501: Expectations & SLAs; N-519: Learning Library
    // N-453: where a key lands when its own tab is not shown to this person (an old #scorecards link for a manager
    // or Admin with no activity of their own opens Team Scorecards, not the landing tab).
    DEEP_LINK_FALLBACKS: { myScorecard: 'teamScorecards' },
    // N-453 (MM-3): the scorecard periods, shared by My Scorecard and Team Scorecards (analytics.js scorecardPeriod).
    // `weeks` is the rolling window; no `weeks` = a calendar bound (ytd) or no bound (all). windowLabel is the card's
    // window line ('Rolling Quarterly View' is what People Scorecards always said). BENCHMARK_WEEKS is the learning
    // pool for every period (decision, 12 Nov: one stable 52-week benchmark, so RAG compares across periods).
    SCORECARD: {
      PERIODS: [
        { key: 'quarter', label: 'Rolling quarter', windowLabel: 'Rolling Quarterly View', weeks: 13 },
        { key: 'ytd',     label: 'Calendar YTD',    windowLabel: 'Calendar Year to Date' },
        { key: 'all',     label: 'All time',        windowLabel: 'All Time' },
      ],
      DEFAULT_PERIOD: 'quarter',
      BENCHMARK_WEEKS: 52,
      // N-454: the weekly trend charts on My Scorecard, in display order. `label` is the computeFunnelScorecard row that
      // is plotted (analytics.js buildScorecardTrend); `unit` is that row's unit. The reference line is `benchKey` read
      // from the person's learned benchmark (the card's own, scaled by `scale` into the row's unit) or `fixed` for a
      // limit that is not learned (Interview-to-offer's 7:1 green limit, as computeFunnelScorecard judges it). No
      // `benchKey` and no `fixed` = no reference line. `lower` = lower is better.
      TREND: [
        { label: 'Outreach conversion',   unit: '%',     benchKey: 'outreachConversion',   scale: 100 },
        { label: 'Submission conversion', unit: '%',     benchKey: 'submissionConversion', scale: 100 },
        { label: 'Interview-to-offer',    unit: ':1',    fixed: 7, lower: true },
        { label: 'Offer success',         unit: '%',     benchKey: 'offerSuccess',         scale: 100 },
        { label: 'Hires',                 unit: 'hires' },
        { label: 'Avg time to hire',      unit: 'days',  benchKey: 'timeToHireDays',       scale: 1, lower: true },
      ],
    },
    // N-459 (MM-9): the hero greeting bands, by the viewer's local hour — before afternoonFrom is morning, from eveningFrom is evening (my-momentum-logic.js greetingForHour).
    GREETING_HOURS: { afternoonFrom: 12, eveningFrom: 18 },
  },

  // Quick Links — declarative config for the homepage drawer.
  // To add a new link: add one entry here only. No other files need changing.
    QUICK_LINKS: [
    { label: 'Roles',              icon: 'briefcase',  href: 'reporting.html#roles',                roles: ['admin', 'delivery_manager', 'talent_partner'] },
    { label: '+ Log Activity',     icon: 'activity',   href: 'reporting.html#activity?action=add',  roles: ['admin', 'delivery_manager', 'talent_partner'] },
    { label: '+ Record Placement', icon: 'user-check', href: 'reporting.html#placements?action=add',roles: ['admin', 'delivery_manager', 'talent_partner'] },
    { label: 'Log Rejection',      icon: 'user-x',     href: 'reporting.html#rejections?action=add',roles: ['admin', 'delivery_manager', 'talent_partner'] },
  ],
  // Command Bar directory (N-144) — single source of truth for the ⌘K /
  // Ctrl+K overlay's cross-module page list (js/command-bar.js).
  // Deliberately duplicates label/roles already declared per-module in
  // router.js / people-router.js / sales-router.js / cc-router.js — same
  // shape of duplication QUICK_LINKS above already carries, for the same
  // reason (a different consumer needs the same data without loading
  // every module's own script). If a page is added/removed/renamed in
  // one of those four files, mirror the change here too.
  COMMAND_BAR_PAGES: [
    // router.js — Reporting (10)
    { key: 'companyDashboard', label: 'Company Dashboard', module: 'reporting', href: 'reporting.html#companyDashboard', roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.LEADERSHIP] },
    { key: 'projectDashboard', label: 'Project Dashboard',  module: 'reporting', href: 'reporting.html#projectDashboard',  roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.DELIVERY_MANAGER, _ROLE_IDS.TALENT_PARTNER] },
    { key: 'reportBuilder',    label: 'Report Library',     module: 'reporting', href: 'reporting.html#reportBuilder',     roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.DELIVERY_MANAGER, _ROLE_IDS.TALENT_PARTNER] },
    { key: 'projects',         label: 'Projects',           module: 'reporting', href: 'reporting.html#projects',          roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.DELIVERY_MANAGER, _ROLE_IDS.TALENT_PARTNER, _ROLE_IDS.LEADERSHIP, _ROLE_IDS.PEOPLE_OPS] },
    { key: 'roles',            label: 'Roles',              module: 'reporting', href: 'reporting.html#roles',             roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.DELIVERY_MANAGER, _ROLE_IDS.TALENT_PARTNER] },
    { key: 'activity',         label: 'Weekly Activity',    module: 'reporting', href: 'reporting.html#activity',          roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.DELIVERY_MANAGER, _ROLE_IDS.TALENT_PARTNER] },
    { key: 'placements',       label: 'Placements',         module: 'reporting', href: 'reporting.html#placements',        roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.DELIVERY_MANAGER, _ROLE_IDS.TALENT_PARTNER] },
    { key: 'rejections',       label: 'Rejected Offers',    module: 'reporting', href: 'reporting.html#rejections',        roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.DELIVERY_MANAGER, _ROLE_IDS.TALENT_PARTNER, _ROLE_IDS.LEADERSHIP] },
    { key: 'hiringPlan',       label: 'Hiring Plan',        module: 'reporting', href: 'reporting.html#hiringPlan',        roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.DELIVERY_MANAGER, _ROLE_IDS.TALENT_PARTNER, _ROLE_IDS.LEADERSHIP] },
    { key: 'adminPanel',       label: 'Config Panel',       module: 'reporting', href: 'reporting.html#adminPanel',        roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.DELIVERY_MANAGER] },
    // people-router.js — People (7)
    { key: 'peopleDashboard', label: 'People Dashboard',    module: 'people', href: 'people.html#peopleDashboard', roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.LEADERSHIP, _ROLE_IDS.PEOPLE_OPS] },
    { key: 'orgChart',        label: 'Org Chart',           module: 'people', href: 'people.html#orgChart',        roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.LEADERSHIP, _ROLE_IDS.PEOPLE_OPS, _ROLE_IDS.SALES, _ROLE_IDS.DELIVERY_MANAGER, _ROLE_IDS.TALENT_PARTNER, _ROLE_IDS.STAFF] },
    { key: 'peopleGantt',     label: 'Deployment Timeline', module: 'people', href: 'people.html#peopleGantt',     roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.LEADERSHIP, _ROLE_IDS.PEOPLE_OPS] },
    { key: 'peopleTracker',   label: 'Employee Tracker',    module: 'people', href: 'people.html#peopleTracker',   roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.LEADERSHIP, _ROLE_IDS.PEOPLE_OPS] },
    { key: 'gpInvoices',      label: 'Supplier Invoices',   module: 'people', href: 'people.html#gpInvoices',      roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.LEADERSHIP, _ROLE_IDS.PEOPLE_OPS] },
    { key: 'engagement',      label: 'Engagement',          module: 'people', href: 'people.html#engagement',      roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.LEADERSHIP, _ROLE_IDS.PEOPLE_OPS] },
    // N-436 (PDP-4): framework + template editors. Admin + People Ops only (pdpAdmin); Leadership deliberately not listed (PDP-D1).
    { key: 'pdpSetup',        label: 'PDP Setup',           module: 'people', href: 'people.html#pdpSetup',        roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.PEOPLE_OPS] },
    // sales-router.js — Sales (4)
    { key: 'revenueTracking', label: 'Revenue Tracking', module: 'sales', href: 'sales.html#revenueTracking', roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.LEADERSHIP, _ROLE_IDS.SALES] },
    { key: 'salesForecast',   label: 'Sales Forecast',   module: 'sales', href: 'sales.html#salesForecast',   roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.LEADERSHIP, _ROLE_IDS.SALES] },
    { key: 'lciModels',       label: 'LCI Cost Models',  module: 'sales', href: 'sales.html#lciModels',       roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.LEADERSHIP, _ROLE_IDS.SALES, _ROLE_IDS.DELIVERY_MANAGER] },
    { key: 'lciLeadMagnet',   label: 'LCI Lead Magnet',  module: 'sales', href: 'sales.html#lciLeadMagnet',   roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.LEADERSHIP, _ROLE_IDS.SALES] },
    // my-momentum-router.js — My Momentum (1). N-451: the landing page. Tab entries are added by the tasks that make each tab live.
    { key: 'myMomentum', label: 'My Momentum', module: 'myMomentum', href: 'my-momentum.html', roles: _MM_PAGE_ROLES },
    // N-452 (MM-2): the PDP pages moved here from People. The tabs show only when the PDP gate says so (resolvePdpNav); these entries only mirror the module roles.
    { key: 'myDevelopment', label: 'My Development', module: 'myMomentum', href: 'my-momentum.html#myDevelopment', roles: _MM_PAGE_ROLES },
    { key: 'myTeam',        label: 'My Team',        module: 'myMomentum', href: 'my-momentum.html#myTeam',        roles: _MM_PAGE_ROLES },
    // N-453 (MM-3): the scorecards moved here from People. The tabs show only when they apply (activity / reports / an all-staff role); these entries mirror the module roles.
    { key: 'myScorecard',    label: 'My Scorecard',    module: 'myMomentum', href: 'my-momentum.html#myScorecard',    roles: _MM_PAGE_ROLES },
    { key: 'teamScorecards', label: 'Team Scorecards', module: 'myMomentum', href: 'my-momentum.html#teamScorecards', roles: _MM_PAGE_ROLES },
    // N-500 (ONB-5, ONB-D36): My Onboarding went to all staff with the Processes & Rituals sub-tab. The tab shows only to those who have a plan or the reference tab (onbSubTabs); these entries mirror the module roles.
    { key: 'myOnboarding',      label: 'My Onboarding',        module: 'myMomentum', href: 'my-momentum.html#myOnboarding',      roles: _MM_PAGE_ROLES },
    { key: 'onboardingRituals', label: 'Processes & Rituals',  module: 'myMomentum', href: 'my-momentum.html#onboardingRituals', roles: _MM_PAGE_ROLES },
    { key: 'onboardingExpectations', label: 'Expectations & SLAs', module: 'myMomentum', href: 'my-momentum.html#onboardingExpectations', roles: _MM_PAGE_ROLES },   // N-501
    { key: 'onboardingLibrary', label: 'Learning Library', module: 'myMomentum', href: 'my-momentum.html#onboardingLibrary', roles: _MM_PAGE_ROLES },   // N-519
    // cc-router.js — Command Centre (3)
    { key: 'overview', label: 'Overview', module: 'command', href: 'command-centre.html', roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.LEADERSHIP] },
    // N-533 — business goals and actions (bizgoals-track-ui.js).
    { key: 'goals', label: 'Goals & Actions', module: 'command', href: 'command-centre.html#goals', roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.LEADERSHIP] },
    // N-401 — install guide + download for Newton for Claude (cc-claude.js).
    { key: 'claudeMcp', label: 'Newton for Claude', module: 'command', href: 'command-centre.html#claudeMcp', roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.LEADERSHIP] },
    // N-551 — the same install guide for every role that can use the tools (claude-router.js); Admin and Leadership see it twice by design.
    { key: 'claudeInstall', label: 'Newton for Claude', module: 'claude', href: 'newton-for-claude.html', roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.LEADERSHIP, _ROLE_IDS.DELIVERY_MANAGER, _ROLE_IDS.TALENT_PARTNER] },
    // mr-router.js — Market Analytics (2) — added 18 Aug 2026, folded into
    // N-144 after Chris asked to expand scope; fits the same page/role
    // shape as the four router files above (mrCanAccess(page, role)),
    // unlike survey-router.js which stays excluded (role-only, no pages).
    { key: 'placementAnalytics', label: 'Placement Analytics',   module: 'marketing', href: 'market-reporting.html#placementAnalytics', roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.DELIVERY_MANAGER, _ROLE_IDS.TALENT_PARTNER] },
    { key: 'marketReport',       label: 'Market Report Library', module: 'marketing', href: 'market-reporting.html#marketReport',       roles: [_ROLE_IDS.ADMIN, _ROLE_IDS.DELIVERY_MANAGER, _ROLE_IDS.TALENT_PARTNER] },
    // os-admin.js — Admin (4): one entry per sidebar page (N-585). Sub-tabs (User Assignments,
    // Leadership Access, Data Health groups) are reached through their page. Ghost Mode is
    // deliberately NOT listed here (N-246, Sep 2026) — Chris scoped it out of the searchable bar
    // because it's a sensitive impersonation action, not something that should be one keystroke
    // away by accident. It stays reachable via Access in the sidebar and via admin.html#ghost.
    { key: 'overview',    label: 'Admin Dashboard',   module: 'admin', href: 'admin.html#overview',    roles: [_ROLE_IDS.ADMIN] },
    { key: 'access',      label: 'Access',            module: 'admin', href: 'admin.html#access',      roles: [_ROLE_IDS.ADMIN] },
    { key: 'homepage',    label: 'Homepage',          module: 'admin', href: 'admin.html#homepage',    roles: [_ROLE_IDS.ADMIN] },
    { key: 'datahealth',  label: 'Data Health',       module: 'admin', href: 'admin.html#datahealth',  roles: [_ROLE_IDS.ADMIN] },
  ],
  // Command Bar cross-module badge labels for a module that has Command Bar
  // entries but is NOT in OS_MODULES (N-246). Admin deliberately stays out
  // of OS_MODULES — that array is the single source of truth for the
  // desktop module switcher, and admin.html is not meant to appear in
  // that switcher. This gives _cmdBarModuleName() a real label ("Admin") instead
  // of falling back to the raw key.
  COMMAND_BAR_EXTRA_MODULES: [
    { key: 'admin', name: 'Admin' },
  ],
  // Command Bar entity search (N-145) — maps an entity type to the
  // COMMAND_BAR_PAGES entry that owns it. Deliberately does NOT restate
  // module/roles here — command-bar.js looks those up from the matching
  // COMMAND_BAR_PAGES entry via pageKey at runtime, so there is exactly
  // one place role/module data lives per page (see command-bar.js for
  // why it can't call canAccess()/peopleCanAccess() directly instead).
    COMMAND_BAR_ENTITY_TYPES: [
    // N-146 — `actions` renders inline buttons (Log activity / Update stage /
    // Add placement) on this entity type's Command Bar rows, pre-scoped to
    // the row's record. Only Role declares any; Project/Person stay as-is.
    { type: 'role',    label: 'Role',    pageKey: 'roles',           activationKind: 'edit',   openerFn: 'showEditRoleForm',     titleField: 'RoleTitle',
      actions: [
        { key: 'logActivity',  label: 'Log activity',  icon: 'clock' },
        { key: 'updateStage',  label: 'Update stage',  icon: 'refresh-cw' },
        { key: 'addPlacement', label: 'Add placement', icon: 'user-check' },
      ] },
    // N-145 addendum (18 Aug 2026) — Project no longer opens an edit form.
    // It navigates to Project Dashboard with the filter pre-set via
    // setterFn (see js/dashboard-project.js) BEFORE navigating, not an
    // opener called after — see command-bar.js's activate() for why.
    { type: 'project', label: 'Project', pageKey: 'projectDashboard', activationKind: 'filter', setterFn: 'setDashProjectFilter', titleField: 'CustomerName' },
    { type: 'person',  label: 'Person',  pageKey: 'peopleTracker',   activationKind: 'edit',   openerFn: 'showEditPersonForm',   titleField: 'EmployeeName' },
  ],
  // Max entity results shown per type, and the minimum characters typed
  // before entity results appear at all (an empty/1-char query would
  // otherwise dump every role/person in the company into the list).
  COMMAND_BAR_ENTITY_RESULT_CAP:    8,
  COMMAND_BAR_ENTITY_MIN_QUERY_LEN: 2,
  // ── Employee Engagement ───────────────────────────────────────────────
  // Single source of truth for all survey constants.
  // No hardcoded values in engagement-pages.js, engagement-forms.js, or survey-app.js.
  SURVEY: {
    // N-289 (SEC-9): Chart.js for the engagement trends chart, lazy-loaded by
    // engagement-pages.js. Vendored in js/vendor/ — never a CDN.
    CHARTJS_SRC:          'js/vendor/chart.js-4.4.1.umd.js',
    QUESTION_TYPES:       ['Rating', 'SingleChoice', 'MultiChoice', 'FreeText'],
    STATUSES:             ['Draft', 'Active', 'Closed'],
    AUDIENCES:            ['All', 'TalentPartners', 'DeliveryManagers'],
    // N-332: People.Level values NOT counted as eligible respondents (the
    // run's EligibleCount — see isSurveyEligibleEmployee, permissions.js). Each must
    // be in PEOPLE_LEVELS.
    EXCLUDED_LEVELS:      ['CSD'],
    DEFAULT_DURATION_DAYS: 14,
    REMINDER_DAY:          7,
    RATING_SCALE_MIN:      1,
    RATING_SCALE_MAX:      5,
    // N-284 (S-5): the survey is CONFIDENTIAL, not anonymous — SharePoint
    // stamps Created By on every SurveyResponses item. One source for the
    // wording shown to respondents. N-288 / N-299: any claim about who can
    // read responses must match the list permissions (Users see only their own
    // rows; Leadership, People Ops (N-334), Admins and site Owners read all).
    // Re-check this copy and the people-user-guide.html FAQ if those
    // permissions change.
    CONFIRMATION_NOTE:     'Your response has been submitted. Your answers are confidential: only Leadership, People Ops and Admins can read survey responses, and results are reported in aggregate.',
    WIDGET_DESC:           'Your quarterly pulse survey is open \u2014 your answers are confidential and it takes ~3 minutes to complete.',
    WIDGET_DESC_REMINDER:  'Still time to complete \u2014 your answers are confidential and it takes ~3 minutes.',
  },

  // ── Upload checks (N-284 / audit S-16) ────────────────────────────
  // Checked in JS by validateUpload() (utils.js) BEFORE any bytes leave the
  // browser. This is a guard against mistakes and casual misuse, not a
  // security boundary — SharePoint will still store whatever a hand-built API
  // call sends. LOGO's size cap is CONFIG.BRIEFING_PACK.CLIENT_LOGO_MAX_BYTES
  // (logos are stored as base64 in a list column); do not duplicate it here.
  UPLOADS: {
    PHOTO:      { MAX_BYTES: 2 * 1024 * 1024,  EXTS: ['jpg', 'jpeg', 'png', 'webp'], NAME: 'Photos',       ALLOWED: 'JPG, PNG or WebP' },
    INVOICE:    { MAX_BYTES: 10 * 1024 * 1024, EXTS: ['pdf'],                        NAME: 'Invoices',     ALLOWED: 'PDF' },
    LOGO:       { MAX_BYTES: null,             EXTS: ['png', 'jpg', 'jpeg'],         NAME: 'Logos',        ALLOWED: 'PNG or JPG' },
    LCI_IMPORT: { MAX_BYTES: 10 * 1024 * 1024, EXTS: ['xlsx'],                       NAME: 'Import files', ALLOWED: '.xlsx (save older .xls files as .xlsx first)' },
    // The ONLY place an extension maps to a MIME type. validateUpload returns
    // these, never the browser-supplied file.type.
    MIME_BY_EXT: {
      jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
      pdf: 'application/pdf',
      xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    },
  },

  // ── Newton for Claude: MCP server (N-392 / Wishlist AI-5, decisions in specs/N-378.md) ──
  // Read by the local MCP server (mcp/bootstrap/*.js), which runs this file and the
  // scripts below in a Node vm context. No Newton page reads this block. Public repo:
  // nothing here is secret.
  //   contract      must equal MCP_CONTRACT in mcp/bootstrap/server-core.js. Bump BOTH when the
  //                 bootstrap <-> live-code contract changes (shim names, this block's shape);
  //                 an installed bundle with a different number tells the user to update.
  //   scripts       loaded after js/config.js, in this order (a subset of production order;
  //                 must stay loadable with no DOM). N-393/N-394 add files with a reason each.
  //   allowedLists  MCP-D7. The server's fetch shim refuses every other list for reads.
  //                 N-393/N-394 add lists with a reason each.
  //   allowedRoles  MCP-D5 / AMCP-A1. The outer usage gate; every tool also lists its own
  //                 `roles` (a subset). A usage gate, not a security boundary.
  //   gateTtlMs     how long a resolved role is reused before getEffectiveRole runs again
  //                 (a confirmed write always re-resolves it).
  //   confirmTtlMs  N-546 (AMCP-A4): how long a write preview's confirm token lives.
  //   guideCacheTtlMs  N-547 (AMCP-A11): how long mcp/newton-guides.js keeps a parsed guide before fetching it again.
  //   writeLists    N-546 (AMCP-A5): per list, the SharePoint internal field names each method
  //                 may send (create = POST, update = PATCH; no key = method refused). The shim
  //                 also needs the list in the bundle's WRITE_LIST_CEILING (loader.js), and
  //                 only writes while a confirmed commit has armed it. Never DELETE or PUT.
  //   outputDenyFields  N-393 (MCP-D6): field names (after FIELD_ALIASES) that may never be a
  //                 key in any tool output - read locally to compute, never returned.
  //                 mcpOutputGuard (mcp/newton-tools.js) enforces it on every result.
  //   windows       N-393: default / maximum week windows for the tools (mcp/newton-tools.js).
  //   maxRows       N-393: row cap for list tools; they report total + truncated.
  // The bundle reads contract/scripts/allowedLists/allowedRoles/gateTtlMs/confirmTtlMs/
  // writeLists; the N-393 keys are read by mcp/newton-tools.js alone, so adding them needs no
  // contract bump. Contract 2 (N-546, specs/N-545.md AMCP-A6): per-tool roles, the write
  // preview/commit entry shape, confirm tokens, writeLists + confirmTtlMs, fetchGuide.
  MCP: {
    contract: 2,
    scripts: [
      'js/actions.js', 'js/utils.js', 'js/templates-logic.js', 'js/project-types.js', 'js/people-logic.js', 'js/revenue-logic.js',
      'js/headcount.js', 'js/permissions.js',
      'js/coe-plan-logic.js',   // N-555: plan rows against reality (coePlanPosition) - hiring_plan calls the same code as the Hiring Plan page. Declarations only; after headcount.js.
      'js/project-team.js', 'js/graph-client.js', 'js/api.js', 'js/api-access.js', 'js/api-people.js', 'js/api-headcount.js', 'js/api-orgchart.js',   // N-394: api-orgchart.js for getCurrentAssignmentsByEmployee (bench)
      'js/bizgoals-config.js', 'js/bizgoals-data.js', 'js/bizgoals-track.js', 'js/api-bizgoals.js',   // N-535: business_goals - CONFIG.BIZGOALS; owner candidates; bizgoalsTrackerModel; the three getters
      'js/weekly-activity-logic.js', 'js/api-weekly.js',   // N-548: the weekly rules (pure) + saveWeeklyRow - log_weekly_activity calls the same code as the form and bulk grid
      'js/dashboard-core.js',   // N-550: the report period helpers (getDetailPeriodRange, activityInDetailPeriod, activityInKpiPeriod, getPreviousPeriod, hireKpisForPeriod). Only let / const / function declarations; no DOM, no call at load.
      'js/report-logic.js', 'js/api-reports.js',   // N-550: saved-report rules (pure) + the SavedReports reads / the one ModuleOrder write; report_facts and draft_report_narrative call the same code as Report Builder
      'js/notifications.js',   // N-548: fireNotification for the Hires > 0 placement prompt (AMCP-A9). Declarations + registerActions at load; no DOM until a render function runs.
      'js/analytics.js', 'mcp/newton-tools.js',
      'mcp/newton-guides.js',   // N-547: search_guides + read_guide_section; after newton-tools.js (pushes onto MCP_TOOLS). No DOM, no list reads.
      'mcp/newton-write-tools.js',   // N-548: write tools (preview + confirm, AMCP-A4); after newton-guides.js (pushes onto MCP_TOOLS).
      'mcp/newton-report-tools.js',   // N-550: report_facts + draft_report_narrative; after newton-write-tools.js (reuses mcpWeeklyStale; pushes onto MCP_TOOLS).
      'mcp/newton-plan-tools.js',   // N-555: hiring_plan + the Hiring Plan facts report_facts carries (mcpPlanForReport); last, read-only (pushes onto MCP_TOOLS).
    ],
    allowedLists: [
      'Projects', 'Roles', 'RoleHeadcount', 'RoleHistory', 'WeeklyActivity', 'Placements',
      'People', 'Assignments', 'SalesForecasts', 'UserAssignments', 'LeadershipAccess',
      'AnomalyAcks',   // N-393: activity_summary marks acknowledged funnel flags as Data Health does. Read only; Note never returned.
      'BusinessGoals', 'BusinessActions', 'BusinessGoalUpdates',   // N-535: business_goals. Admin + Leadership lists; goal free text is returned by design (BG-D21), emails never.
      'Notifications',   // N-546 (AMCP-A5): read only for fireNotification's dedupe check (N-548 hire prompt). Never returned.
      'SavedReports',    // N-550 (AMCP-E2): report_facts reads the report row; only its text blocks are returned, never ModuleOrder itself (outputDenyFields).
      'CoEPlanRows',     // N-555 (AMCP-F2): hiring_plan reads a CoE project's plan rows (title, TP, dates, links); talent partners are returned as names, never emails. No money field exists on the list.
    ],
    allowedRoles: ['admin', 'leadership', 'delivery_manager', 'talent_partner'],   // AMCP-A1: the outer gate; DM / TP reads are scoped in mcp/newton-tools.js mcpScope() (N-553)
    gateTtlMs: 600000,   // 10 minutes
    confirmTtlMs: 300000,   // 5 minutes (AMCP-A4)
    maxWeeklyEntries: 10,   // N-548 (AMCP-B1): most role-weeks one log_weekly_activity preview covers
    maxStageMoves: 10,      // N-549 (AMCP-C1): most role moves one update_role_stage preview covers
    maxNarrativeEdits: 6,   // N-550 (AMCP-E3): most text blocks one draft_report_narrative preview replaces
    maxNarrativeChars: 4000,   // N-550: longest text one block may be given, and the longest existing text report_facts returns per block
    guideCacheTtlMs: 3600000,   // 1 hour (N-547, Chris 27 Nov 2026): a deploy reaches Claude within the hour with no Desktop restart
    writeLists: {
      WeeklyActivity: {
        create: ['ProjectIDLookupId', 'RoleIDLookupId', 'TalentPartner', 'Yeare', 'WeekNumber', 'WeekEndingDate',
                 'Outreach', 'Responses', 'Screened', 'Submitted', 'Interview1', 'InterviewTwoPlus', 'FinalInterview',
                 'Offers', 'Hires', 'SubmittedAt', 'Source',
                 'ActivityKey'],   // N-568: createWeeklyActivity sets it on every create
        update: ['Outreach', 'Responses', 'Screened', 'Submitted', 'Interview1', 'InterviewTwoPlus', 'FinalInterview',
                 'Offers', 'Hires', 'SubmittedAt', 'Source',
                 'ProjectIDLookupId'],   // N-315 heal PATCH from createWeeklyActivity only
      },
      Roles:         { update: ['Stage'] },   // N-549: stage moves only
      RoleHistory:   { create: ['RoleIDLookupId', 'Field', 'OldValue', 'NewValue', 'ChangedBy', 'ChangedAt', 'Source'] },
      Notifications: { create: ['Title', 'RecipientEmail', 'TriggerType', 'TriggerKey', 'Status', 'IsRead', 'Tone',
                                'DeepLink', 'Body', 'CreatedAt'] },   // N-548 hire prompt (AMCP-A9)
      SavedReports:  { update: ['ModuleOrder'] },   // N-550 (AMCP-E1): text-block edits on an existing report only; no create list, so no new report
    },
    outputDenyFields: {
      Projects:       ['Notes'],
      Roles:          ['Budget', 'Currency', 'HiringManager', 'Notes'],
      Placements:     ['CandidateName', 'SalaryAgreed', 'Currency', 'Notes'],
      RejectedOffers: ['CandidateName', 'SalaryOffered', 'RejectionReason', 'Notes'],
      RoleHeadcount:  ['Notes'],
      RoleHistory:    ['OldValue', 'NewValue'],   // the stage timeline is re-keyed to from/to (Stage rows only)
      AnomalyAcks:    ['Note'],
      Assignments:    ['MonthlyBillRate', 'RetainerFee', 'PlacementFee', 'ProratedRevenue', 'BilledRevenue', 'UserEmail'],   // N-394: every money column, the computeMonthlyRows revenue columns, and staff emails (names only)
      SalesForecasts: ['ForecastedHeadcount'],   // N-394: read locally for the forecast %, never returned
      People:         ['WorkEmail', 'LevelSince'],   // N-433: staff work emails are never returned to Claude; N-437: nor the level-change date (an HR date behind PDP scoring)
      BusinessGoals:       ['OwnerEmail', 'AddedByEmail', 'ChangedByEmail'],   // N-535: owners are shown by name; no emails or who-changed stamps
      BusinessActions:     ['OwnerEmail', 'AddedByEmail', 'ChangedByEmail'],   // N-535
      BusinessGoalUpdates: ['AuthorEmail'],                                    // N-535: the author is shown by name
      Notifications:       ['RecipientEmail', 'Body', 'DeepLink'],             // N-546: backstop - no tool returns Notifications rows
      SavedReports:        ['ModuleOrder'],                                    // N-550: backstop - a Candidate Pipeline Snapshot block holds candidate values; only the text blocks are returned, as plain text
    },
    windows: {
      summaryWeeks:      13,   // project_summary hires window (default)
      flagActivityWeeks: 13,   // list_roles activity read - the CC Health tile's window (cc-pages.js renderCCOverview)
      roleWeeks:         12,   // role_detail funnel totals
      activityWeeks:     4,    // activity_summary (default)
      benchmarkWeeks:    52,   // project_scorecards learning window - as cc-pages.js renderHealthDetail
      maxWeeks:          52,   // upper bound for any weeks argument
    },
    maxRows: 200,
  },

  // ── Development & Performance: CONFIG.PDP lives in js/pdp-config.js (admin, reporting, people, my-momentum) ──

  // ── LCI Cost Model + Lead Magnet: CONFIG.LCI and CONFIG.LCI_DISCIPLINES live in js/lci-config.js (sales.html only) ──
};

// Async role check — resolves full role from SharePoint lists at runtime
// Use where accuracy matters (dashboard filtering, page access control)
async function getUserRoleAsync(email) {
  return getEffectiveRole(email);
}
