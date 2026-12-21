#!/usr/bin/env node
// tests/run.js — Node CLI test runner. No dependencies (uses Node's built-in
// `vm` module) — nothing to `npm install` in CI.
//
// N-096: force the timezone to Europe/London before anything else runs.
// The coeWeekIndex GMT/BST Gantt regression (N-081 class) only reproduces
// under a DST-observing timezone — GitHub Actions' Node defaults to UTC,
// where there's no skew to catch a regression against. Must be the very
// first statement, before any Date is constructed anywhere in this
// process (including inside the files loaded below).
process.env.TZ = process.env.NEWTON_TZ || 'Europe/London';
//
// N-130: the default is still forced, so CI and a bare `node tests/run.js` are
// unchanged. NEWTON_TZ overrides it so a timezone-dependence bug can actually
// be exercised — `NEWTON_TZ=America/New_York node tests/run.js`. A plain TZ=...
// prefix would NOT work: the line above overwrites it, so such a run would
// report a pass that proves nothing. Any assertion claiming timezone
// independence must be checked this way.
//
// utils.js / ui-kit.js / richtext.js / headcount.js / permissions.js / checklist-logic.js / graph-client.js / api.js / api-headcount.js /
// analytics.js / lci-config.js / lci-model.js / coe-plan.js declare
// plain global functions (<script>-tag style, not CommonJS modules), so
// they're loaded as scripts into one shared vm context in production
// script order rather than `require()`d. Same approach as the Node-VM rig
// built for N-030's Excel export testing. graph-client.js, api.js (N-097) and
// api-headcount.js are entirely network-calling functions except a few pure
// helpers (_pickFields in api.js; N-176's _ssKey / _ssIsCacheKey / _ssKeyBuild /
// _ssKeyMatchesList in graph-client.js). N-176 also added the ONE thing
// graph-client.js (api.js until N-347) executes at load time: the
// _ssPurgeStaleBuilds() cache sweep, which returns immediately when
// sessionStorage is undefined — as it is here. Loading the whole file
// still touches no network.

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const TESTS_DIR = __dirname;
const JS_DIR = path.join(TESTS_DIR, '..', 'js');

// Production script order (index.html / reporting.html): config.js before
// actions.js (N-301) before utils.js before ui-kit.js before richtext.js before headcount.js before permissions.js before
// checklist-logic.js before graph-client.js before api.js before api-headcount.js before analytics.js before lci-config.js before lci-model.js
// before coe-plan.js. Fixtures load next, then assertions.js (ASSERTIONS + shared helpers), then the 12
// assert-<domain>.js files (N-353), which push their entries into ASSERTIONS. Assertions load last. (In production api-headcount.js loads straight after
// diagnostics.js, which this runner does not load.)
// (checklist-logic.js loads only on reporting.html in production, before api-checklists.js; both new files are
// declarations only, so loading it here ahead of api.js is harmless.)
// pdp-config.js (N-475, CONFIG.PDP) loads directly before pdp-identity.js, as on the four PDP shells.
const SOURCE_FILES = [
  path.join(JS_DIR, 'config.js'),
  path.join(JS_DIR, 'actions.js'),
  path.join(JS_DIR, 'utils.js'),
  path.join(JS_DIR, 'templates-logic.js'),  // N-474: template rules (pure; after utils.js)
  path.join(JS_DIR, 'project-types.js'),    // N-474: project-type / KPI-exclusion rules (pure)
  path.join(JS_DIR, 'people-logic.js'),     // N-474: People / workforce rules (pure)
  path.join(JS_DIR, 'revenue-logic.js'),    // N-474: assignment revenue maths (pure)
  path.join(JS_DIR, 'mobile-shell-logic.js'),   // N-592: Director Mobile shell rules (pure; declarations only; mobile.html only)
  path.join(JS_DIR, 'people-views-logic.js'),   // N-477: Deployment Timeline + Assignments tab shaping (pure; calls list-controls.js at run time)
  path.join(JS_DIR, 'ui-kit.js'),
  path.join(JS_DIR, 'template-picker.js'),   // N-478: Use template picker (declarations only; pairSelectModal is stubbed in tests)
  path.join(JS_DIR, 'richtext.js'),
  path.join(JS_DIR, 'headcount.js'),
  path.join(JS_DIR, 'permissions.js'),
  path.join(JS_DIR, 'project-team.js'),
  path.join(JS_DIR, 'admin-os-config.js'),  // N-583: CONFIG.ADMIN_OS (declarations only; extends CONFIG; admin.html only)
  path.join(JS_DIR, 'pdp-config.js'),       // N-475: CONFIG.PDP (declarations only; extends CONFIG; loads before pdp-identity.js)
  path.join(JS_DIR, 'pdp-identity.js'),     // N-433: pure PDP identity rules (loads after project-team.js)
  path.join(JS_DIR, 'onboarding-config.js'),   // N-496: CONFIG.ONBOARDING (declarations only; extends CONFIG)
  path.join(JS_DIR, 'onboarding-content-config.js'), // N-500: CONFIG.ONBOARDING.RITUALS, the Processes & Rituals content (declarations only; extends CONFIG.ONBOARDING)
  path.join(JS_DIR, 'onboarding-standards-config.js'), // N-501: CONFIG.ONBOARDING.STANDARDS, the Expectations & SLAs content (declarations only; extends CONFIG)
  path.join(JS_DIR, 'pdp-data.js'),         // N-434: pure PDP list rules (after pdp-identity.js)
  path.join(JS_DIR, 'pdp-seed.js'),         // N-436: default framework + template content (pure data, after pdp-data.js)
  path.join(JS_DIR, 'pdp-cycle.js'),        // N-437: pure PDP cycle engine (after pdp-data.js)
  path.join(JS_DIR, 'pdp-prep.js'),         // N-438: pure My Development rules (after pdp-cycle.js)
  path.join(JS_DIR, 'pdp-reminders.js'),    // N-441: pure PDP reminder rules (after pdp-prep.js)
  path.join(JS_DIR, 'pdp-team.js'),         // N-439: pure Team Development rules (after pdp-prep.js)
  path.join(JS_DIR, 'pdp-track.js'),        // N-440: pure Goals & actions tracker rules (after pdp-team.js)
  path.join(JS_DIR, 'pdp-assess.js'),       // N-442: pure Bi-Annual assessment rules (after pdp-track.js)
  path.join(JS_DIR, 'pdp-calibrate.js'),    // N-443: pure calibration rules (after pdp-assess.js)
  path.join(JS_DIR, 'my-details-logic.js'), // N-456: My Details rules (pure; loads before graph-client.js)
  path.join(JS_DIR, 'employee-logic.js'),   // N-457: employee record page rules (pure; after my-details-logic.js)
  path.join(JS_DIR, 'checklist-logic.js'),
  path.join(JS_DIR, 'onboarding-logic.js'),    // N-496: pure onboarding rules (after checklist-logic.js and pdp-identity.js)
  path.join(JS_DIR, 'onboarding-team.js'),     // N-502: pure My Team > Onboarding rules (straight after onboarding-logic.js)
  path.join(JS_DIR, 'email-brand.js'),         // N-517: email-safe brand kit + CONFIG.EMAIL_BRAND (straight before onboarding-welcome.js)
  path.join(JS_DIR, 'onboarding-welcome.js'),  // N-516: pure welcome-email builder (straight after onboarding-team.js)
  path.join(JS_DIR, 'onboarding-reminders.js'), // N-503: pure onboarding reminder rules (straight after onboarding-team.js)
  path.join(JS_DIR, 'starter-folder-logic.js'),
  path.join(JS_DIR, 'graph-metrics.js'),   // N-563: Graph request counters + metrics maths (pure); straight before graph-client.js
  path.join(JS_DIR, 'graph-client.js'),
  path.join(JS_DIR, 'api.js'),
  path.join(JS_DIR, 'api-access.js'),
  path.join(JS_DIR, 'weekly-activity-logic.js'),   // N-548: the weekly-activity rules (pure; declarations only; calls tpList / getISOWeek at run time)
  path.join(JS_DIR, 'api-weekly.js'),   // N-548: saveWeeklyRow (declarations only)
  path.join(JS_DIR, 'activity-reminder-config.js'),   // N-604: CONFIG.ACTIVITY_REMINDER (declarations only; extends CONFIG)
  path.join(JS_DIR, 'activity-reminder.js'),   // N-604: pure Activity Reminder rules (after activity-reminder-config.js; calls tpList / spDateIn at run time)
  path.join(JS_DIR, 'api-activity-reminder.js'),   // N-604: clears the user's own reminder from the bell (declarations only)
  path.join(JS_DIR, 'api-people.js'),
  path.join(JS_DIR, 'api-sla.js'),
  path.join(JS_DIR, 'api-templates.js'),
  path.join(JS_DIR, 'api-lci.js'),
  path.join(JS_DIR, 'survey-logic.js'),   // N-580: SurveyCompletions key rules (pure; declarations only; straight before api-engagement.js)
  path.join(JS_DIR, 'api-engagement.js'),
  path.join(JS_DIR, 'api-headcount.js'),
  path.join(JS_DIR, 'bizgoals-config.js'),   // N-532: CONFIG.BIZGOALS (declarations only; extends CONFIG)
  path.join(JS_DIR, 'bizgoals-data.js'),     // N-532: pure Goals & Actions rules (after bizgoals-config.js)
  path.join(JS_DIR, 'bizgoals-track.js'),    // N-533: pure Goals & Actions tracker rules (after bizgoals-data.js)
  path.join(JS_DIR, 'api-bizgoals.js'),      // N-532: declarations only (Graph calls run only when a function is called)
  path.join(JS_DIR, 'briefing-config.js'),   // N-593: CONFIG.BRIEFING (declarations only; extends CONFIG)
  path.join(JS_DIR, 'briefing-logic.js'),    // N-593: Today briefing rules (pure; declarations only; also the N-600 worker's)
  path.join(JS_DIR, 'digest-config.js'),     // N-600: CONFIG.DIGEST (declarations only; extends CONFIG; the load check calls addDaysISO)
  path.join(JS_DIR, 'digest-logic.js'),      // N-600: morning digest rules + rendering (pure; declarations only; after email-brand.js and briefing-config.js)
  path.join(JS_DIR, 'api-digest.js'),        // N-600: the digest writer (declarations only; the worker is its one caller)
  path.join(JS_DIR, 'risk-config.js'),       // N-594: CONFIG.RISK (declarations only; extends CONFIG)
  path.join(JS_DIR, 'risk-logic.js'),        // N-594: Risk screen rules (pure; declarations only; after briefing-logic.js)
  path.join(JS_DIR, 'team-config.js'),       // N-595: CONFIG.TEAM (declarations only; extends CONFIG)
  path.join(JS_DIR, 'team-logic.js'),        // N-595: Team screen rules (pure; declarations only; after analytics.js, permissions.js and the PDP / onboarding rules)
  path.join(JS_DIR, 'prep-config.js'),       // N-596: CONFIG.PREP (declarations only; extends CONFIG)
  path.join(JS_DIR, 'prep-logic.js'),        // N-596: Prep tab rules (pure; declarations only; after team-logic.js and weekly-activity-logic.js)
  path.join(JS_DIR, 'approvals-config.js'),  // N-597: CONFIG.APPROVALS (declarations only; extends CONFIG)
  path.join(JS_DIR, 'nudge-config.js'),      // N-598: CONFIG.NUDGE (declarations only; extends CONFIG)
  path.join(JS_DIR, 'nudge-logic.js'),       // N-598: nudge template rules (pure; declarations only; after team-logic.js and activity-reminder.js)
  path.join(JS_DIR, 'nudge-auth.js'),        // N-599: the Nudge Sender sign-in (second MSAL instance; declarations only, nothing runs at load)
  path.join(JS_DIR, 'approvals-logic.js'),   // N-597: Approvals inbox rules (pure; declarations only; calls the PDP / onboarding rules at call time)
  path.join(JS_DIR, 'diag-retention.js'),   // N-564: Diagnostics retention rules (pure; declarations only; straight before api-admin.js)
  path.join(JS_DIR, 'list-growth.js'),   // N-565: list growth telemetry rules (pure; declarations only; before api-admin.js)
  path.join(JS_DIR, 'admin-overview-logic.js'),   // N-584: Admin Overview flags + KPIs (pure; admin.html only)
  path.join(JS_DIR, 'api-admin.js'),   // N-381: declarations only; createSlaDefaultRows is asserted
  path.join(JS_DIR, 'health-reads.js'),   // N-608: the Data Health reads moved out of os-admin.js (declarations only; admin.html and the mobile health bundle)
  path.join(JS_DIR, 'fee-backfill.js'),   // N-623: one-off fee backfill — the planner is asserted (declarations + registerActions; admin.html only; retired by N-624)
  path.join(JS_DIR, 'api-pdp-core.js'), // N-479: PDP switch, access report / re-point, update writers (before api-pdp.js)
  path.join(JS_DIR, 'api-pdp.js'),     // N-433: declarations only
  path.join(JS_DIR, 'api-onboarding-team.js'), // N-502: declarations only (loaded after api-pdp.js, whose status reader it calls)
  path.join(JS_DIR, 'api-my-details.js'),  // N-456: declarations only
  path.join(JS_DIR, 'list-controls.js'),
  path.join(JS_DIR, 'pages-model.js'),
  path.join(JS_DIR, 'analytics.js'),
  path.join(JS_DIR, 'snapshots-logic.js'),   // N-086.1: pure weekly Snapshots row rules (declarations only; calls utils.js / analytics.js at run time)
  path.join(JS_DIR, 'api-snapshots.js'),     // N-086.1: writeSnapshotsForWeek (declarations only; Graph calls run only when called)
  path.join(JS_DIR, 'sla-targets.js'),      // N-473: SLA targets / editor helpers; loads before sla-engine.js and rejection-engine.js
  path.join(JS_DIR, 'sla-engine.js'),       // N-473: SLA calc engine, panel model, roll-up
  path.join(JS_DIR, 'rejection-engine.js'), // N-473: Rejection Intelligence engine and view model
  path.join(JS_DIR, 'market-report.js'),
  path.join(JS_DIR, 'lci-config.js'),
  path.join(JS_DIR, 'lci-model.js'),
  path.join(JS_DIR, 'coe-plan-logic.js'),   // N-555: pure plan logic (declarations only); before coe-plan.js
  path.join(JS_DIR, 'coe-plan.js'),
  path.join(JS_DIR, 'dashboard-core.js'),   // N-384: periodButtons() for the SLA panel markup (declarations only)
  path.join(JS_DIR, 'report-logic.js'),     // N-550: pure Report Library rules (visibility, blocks, text <-> HTML, KPI numbers); after dashboard-core.js (DETAIL_PERIOD_OPTIONS)
  path.join(JS_DIR, 'api-reports.js'),      // N-550: SavedReports reads / writes (declarations only)
  path.join(JS_DIR, 'placement-analytics.js'),   // N-477: Placement Analytics view-model functions are tested (declarations only)
  path.join(JS_DIR, 'dashboard-project.js'),     // N-477: dashProjectSelectorModel is tested (declarations only)
  path.join(JS_DIR, 'sla-rollup.js'),       // N-385: roll-up markup (declarations only); loads before sla-panel.js
  path.join(JS_DIR, 'sla-panel.js'),        // N-384: markup + render-from-cache are asserted; mounts need a DOM
  path.join(JS_DIR, 'rejection-intel.js'),  // N-388: Rejection Intelligence markup (declarations only)
  path.join(JS_DIR, 'pdp-ui-common.js'),    // N-452: shared PDP markup helpers (declarations only); loads before pdp-track-ui.js / pdp-assess-ui.js
  path.join(JS_DIR, 'pdp-track-ui.js'),     // N-440: shared tracker markup is asserted (declarations only; DOM only inside the handlers; loads before pdp-my.js)
  path.join(JS_DIR, 'pdp-assess-ui.js'),    // N-442: shared scoring block markup (declarations only; DOM only inside the handlers; loads before pdp-my.js)
  path.join(JS_DIR, 'pdp-calibrate-ui.js'), // N-443: Calibration tab markup (declarations only; DOM only inside the handlers)
  path.join(JS_DIR, 'bizgoals-track-ui.js'), // N-533: Goals & Actions page markup is asserted (declarations only; DOM only inside the handlers)
  path.join(JS_DIR, 'pdp-my.js'),           // N-438: My Development markup is asserted (declarations only; needs the DOM only inside the render/handler functions)
  path.join(JS_DIR, 'pdp-team-page.js'),    // N-439: Team Development markup is asserted (declarations only; needs the DOM only inside the render/handler functions)
  path.join(JS_DIR, 'my-momentum-logic.js'),   // N-451: pure My Momentum tab rules (declarations only)
  path.join(JS_DIR, 'my-momentum-router.js'),  // N-451: access from the OS_MODULES role list
  path.join(JS_DIR, 'my-momentum-pages.js'),   // N-451: markup is asserted (declarations only; DOM only inside the render functions)
  path.join(JS_DIR, 'my-details-ui.js'),       // N-456: markup is asserted (declarations only; DOM only inside the render functions)
  path.join(JS_DIR, 'employee-page.js'),       // N-457: markup is asserted (declarations only; DOM only inside the render functions)
  path.join(JS_DIR, 'onboarding-plan-ui.js'),  // N-497: the employee-record Onboarding card markup is asserted (declarations only; DOM only inside the functions)
  path.join(JS_DIR, 'onboarding-my-ui.js'),    // N-499: the My Onboarding page markup is asserted (declarations only; DOM only inside the functions)
  path.join(JS_DIR, 'onboarding-buddy-ui.js'), // N-509: the Buddying page markup is asserted (declarations only; DOM only inside the functions)
  path.join(JS_DIR, 'onboarding-rituals-ui.js'), // N-500: the Processes & Rituals page markup is asserted (declarations only; DOM only inside the functions)
  path.join(JS_DIR, 'onboarding-expectations-ui.js'), // N-501: the Expectations & SLAs page markup is asserted (declarations only; DOM only inside the functions)
  path.join(JS_DIR, 'onboarding-library-ui.js'),      // N-518: the Learning Library page markup is asserted (declarations only; DOM only inside the functions)
  path.join(JS_DIR, 'onboarding-team-ui.js'),   // N-502: the My Team > Onboarding page markup is asserted (declarations only; DOM only inside functions)
  path.join(JS_DIR, 'onboarding-welcome-ui.js'), // N-516: the welcome email modal (declarations + ONB_STEP_ACTION_RUN; DOM only inside the functions)
  path.join(TESTS_DIR, '..', 'mcp', 'newton-tools.js'),   // N-393: Newton for Claude tools (declarations + MCP_TOOLS only)
  path.join(TESTS_DIR, '..', 'mcp', 'newton-guides.js'),  // N-547: guide Q&A tools; after newton-tools.js (pushes onto MCP_TOOLS)
  path.join(TESTS_DIR, '..', 'mcp', 'newton-write-tools.js'),  // N-548: write tools (log_weekly_activity); after newton-guides.js (pushes onto MCP_TOOLS)
  path.join(TESTS_DIR, '..', 'mcp', 'newton-report-tools.js'),  // N-550: report tools (report_facts, draft_report_narrative); after newton-write-tools.js (pushes onto MCP_TOOLS)
  path.join(TESTS_DIR, '..', 'mcp', 'newton-plan-tools.js'),    // N-555: hiring_plan + report_facts' hiringPlan helper; last (pushes onto MCP_TOOLS)
  path.join(TESTS_DIR, 'lint-dates.js'),
  path.join(TESTS_DIR, 'lint-role-copy-fields.js'),
  path.join(TESTS_DIR, 'lint-alias-consumers.js'),
  path.join(TESTS_DIR, 'lint-escaping.js'),
  path.join(TESTS_DIR, 'lint-vendor.js'),
  path.join(TESTS_DIR, 'lint-shared-files.js'),   // N-470 (reuses _vendorStripJsComments)
  path.join(TESTS_DIR, 'lint-list-projections.js'),   // N-566
  path.join(TESTS_DIR, 'lint-graph-crud.js'),     // N-470
  path.join(TESTS_DIR, 'lint-load-lists.js'),     // N-470
  path.join(TESTS_DIR, 'lint-icons.js'),
  path.join(TESTS_DIR, 'lint-css-split.js'),
  path.join(TESTS_DIR, 'lint-readme-files.js'),
  path.join(TESTS_DIR, 'lint-csp.js'),
  path.join(TESTS_DIR, 'lint-stage-arrays.js'),
  path.join(TESTS_DIR, 'lint-role-literals.js'),
  path.join(TESTS_DIR, 'lint-headcount-writes.js'),
  path.join(TESTS_DIR, 'lint-weeklyactivity-writes.js'),
  path.join(TESTS_DIR, 'lint-etag-writes.js'),       // N-571
  path.join(TESTS_DIR, 'lint-inline-handlers.js'),
  path.join(TESTS_DIR, 'lint-inline-styles.js'),
  path.join(TESTS_DIR, 'lint-chart-colours.js'),   // N-416
  path.join(TESTS_DIR, 'lint-mobile-tokens.js'),   // N-418
  path.join(TESTS_DIR, 'lint-desktop-contrast.js'), // N-419
  path.join(TESTS_DIR, 'lint-internal-kpi.js'),
  path.join(TESTS_DIR, 'lint-project-types.js'),
  path.join(TESTS_DIR, 'lint-mcp.js'),            // N-393
  path.join(TESTS_DIR, 'fixtures.js'),
  path.join(TESTS_DIR, 'assertions.js'),
  path.join(TESTS_DIR, 'assert-dates.js'),
  path.join(TESTS_DIR, 'assert-revenue.js'),
  path.join(TESTS_DIR, 'assert-lci.js'),
  path.join(TESTS_DIR, 'assert-api-cache.js'),
  path.join(TESTS_DIR, 'assert-security.js'),
  path.join(TESTS_DIR, 'assert-actions-lints.js'),
  path.join(TESTS_DIR, 'assert-analytics.js'),
  path.join(TESTS_DIR, 'assert-headcount.js'),
  path.join(TESTS_DIR, 'assert-checklists.js'),
  path.join(TESTS_DIR, 'assert-roles-people.js'),
  path.join(TESTS_DIR, 'assert-list-ui.js'),
  path.join(TESTS_DIR, 'assert-mobile-shell.js'),   // N-592
  path.join(TESTS_DIR, 'assert-pages.js'),
  path.join(TESTS_DIR, 'assert-project-team.js'),
  path.join(TESTS_DIR, 'assert-pdp-identity.js'),   // N-433
  path.join(TESTS_DIR, 'assert-pdp-data.js'),       // N-434
  path.join(TESTS_DIR, 'assert-pdp-access.js'),     // N-435
  path.join(TESTS_DIR, 'assert-pdp-switch.js'),     // N-445
  path.join(TESTS_DIR, 'assert-pdp-setup.js'),      // N-436
  path.join(TESTS_DIR, 'assert-pdp-cycle.js'),      // N-437
  path.join(TESTS_DIR, 'assert-pdp-prep.js'),       // N-438
  path.join(TESTS_DIR, 'assert-pdp-team.js'),       // N-439
  path.join(TESTS_DIR, 'assert-pdp-track.js'),      // N-440
  path.join(TESTS_DIR, 'assert-pdp-assess.js'),     // N-442
  path.join(TESTS_DIR, 'assert-pdp-calibrate.js'),  // N-443
  path.join(TESTS_DIR, 'assert-pdp-reminders.js'),  // N-441
  path.join(TESTS_DIR, 'assert-project-types.js'),
  path.join(TESTS_DIR, 'assert-starter-folders.js'),
  path.join(TESTS_DIR, 'assert-sla.js'),
  path.join(TESTS_DIR, 'assert-sla-editor.js'),
  path.join(TESTS_DIR, 'assert-sla-engine.js'),   // N-383
  path.join(TESTS_DIR, 'assert-sla-panel.js'),    // N-384
  path.join(TESTS_DIR, 'assert-sla-rollup.js'),   // N-385
  path.join(TESTS_DIR, 'assert-rejection-intel.js'),   // N-387
  path.join(TESTS_DIR, 'assert-rejection-intel-ui.js'),   // N-388
  path.join(TESTS_DIR, 'assert-mcp.js'),          // N-393 (sync checks; the handlers run in mcp-tools-check.js)
  path.join(TESTS_DIR, 'assert-md-guide.js'),     // N-401
  path.join(TESTS_DIR, 'assert-notifications.js'),   // N-425
  path.join(TESTS_DIR, 'assert-weekly-activity.js'),   // N-548
  path.join(TESTS_DIR, 'assert-graph-metrics.js'),     // N-563 (pure parts; the fetch-level checks are tests/graph-trace-check.js)
  path.join(TESTS_DIR, 'assert-diag-retention.js'),   // N-564 (pure parts; the purge / audit / gate checks are tests/diag-retention-check.js)
  path.join(TESTS_DIR, 'assert-admin-os.js'),   // N-583
  path.join(TESTS_DIR, 'assert-admin-overview.js'),   // N-584
  path.join(TESTS_DIR, 'assert-list-growth.js'),   // N-565 (pure parts; the record / gate / Data Health checks are tests/list-growth-check.js)
  path.join(TESTS_DIR, 'assert-wa-keys.js'),   // N-568 (pure parts + lints; the writers and refusals are tests/wa-keys-check.js)
  path.join(TESTS_DIR, 'assert-concurrency.js'),   // N-571 (pure parts + lint; the transport, writers and MCP commit are tests/concurrency-check.js)
  path.join(TESTS_DIR, 'assert-survey-completions.js'),   // N-580 (pure parts + source guards; the writers and _submit are tests/survey-completions-check.js)
  path.join(TESTS_DIR, 'assert-cc-status.js'),   // N-581
  path.join(TESTS_DIR, 'assert-headcount-keys.js'),   // N-579 (pure parts + source guards; the writers are tests/headcount-keys-check.js)
  path.join(TESTS_DIR, 'assert-list-projections.js'),   // N-566
  path.join(TESTS_DIR, 'assert-role-stage.js'),        // N-549
  path.join(TESTS_DIR, 'assert-report-narrative.js'),  // N-550
  path.join(TESTS_DIR, 'assert-coe-plan-logic.js'),    // N-555
  path.join(TESTS_DIR, 'assert-templates.js'),       // N-427
  path.join(TESTS_DIR, 'assert-config-panel.js'),    // N-530
  path.join(TESTS_DIR, 'assert-bizgoals.js'),        // N-532
  path.join(TESTS_DIR, 'assert-bizgoals-track.js'),  // N-533
  path.join(TESTS_DIR, 'assert-briefing.js'),        // N-593
  path.join(TESTS_DIR, 'assert-risk.js'),            // N-594 (after assert-briefing.js: reuses its SLA scenario)
  path.join(TESTS_DIR, 'assert-team.js'),            // N-595 (after assert-risk.js)
  path.join(TESTS_DIR, 'assert-prep.js'),            // N-596 (after assert-team.js)
  path.join(TESTS_DIR, 'assert-approvals.js'),       // N-597 (after assert-prep.js)
  path.join(TESTS_DIR, 'assert-nudge.js'),           // N-598 (after assert-approvals.js)
  path.join(TESTS_DIR, 'assert-drift-duplicates.js'),   // N-478
  path.join(TESTS_DIR, 'assert-my-momentum.js'),     // N-451
  path.join(TESTS_DIR, 'assert-scorecard.js'),       // N-453
  path.join(TESTS_DIR, 'assert-scorecard-detail.js'),   // N-454
  path.join(TESTS_DIR, 'assert-my-history.js'),         // N-455
  path.join(TESTS_DIR, 'assert-my-details.js'),         // N-456
  path.join(TESTS_DIR, 'assert-employee-page.js'),      // N-457
  path.join(TESTS_DIR, 'assert-onboarding.js'),         // N-496
  path.join(TESTS_DIR, 'assert-onboarding-team.js'),    // N-502
  path.join(TESTS_DIR, 'assert-onboarding-reminders.js'), // N-503
  path.join(TESTS_DIR, 'assert-activity-reminder.js'),   // N-604
  path.join(TESTS_DIR, 'assert-digest.js'),             // N-600
  path.join(TESTS_DIR, 'assert-long-functions.js'),     // N-477
  path.join(TESTS_DIR, 'assert-snapshots.js'),          // N-086.1 (pure parts + source guards; the worker, its shim and the workflow are tests/snapshot-worker-check.js)
];
// N-259: starter-folder-logic.js (pure) loads straight after checklist-logic.js, which it calls.
// N-361: project-team.js (pure) loads straight after permissions.js; assert-project-team.js is the last assertion file.
const sandbox = {};

// N-091: the F-12 date guard lints SOURCE TEXT, not runtime behaviour, so it
// needs every js/ file as a string — not just the six loaded above for their
// functions. Read them here (fs is unavailable inside the vm) and expose the
// map as ALL_SOURCES; lint-dates.js is a pure function over it. The guard
// assertion skips when ALL_SOURCES is undefined, which is how tests/index.html
// (no filesystem) stays honest rather than reporting a meaningless PASS.
sandbox.ALL_SOURCES = fs.readdirSync(JS_DIR)
  .filter(f => f.endsWith('.js'))
  .sort()
  .reduce((acc, f) => {
    acc[f] = fs.readFileSync(path.join(JS_DIR, f), 'utf8');
    return acc;
  }, {});

// N-289 (SEC-9): lint-vendor.js guards "no third-party script from a CDN" and
// "every js/vendor/ file matches its VERSIONS.md row". Like ALL_SOURCES these
// are read here because fs is unavailable inside the vm. If js/vendor/ is
// missing, VENDOR_FILES is {} and the lint FAILS ("contains no .js files") —
// it must never pass vacuously.
const ROOT_DIR = path.join(TESTS_DIR, '..');
const VENDOR_DIR = path.join(JS_DIR, 'vendor');
const _readIfExists = p => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '');
sandbox.ALL_HTML = fs.readdirSync(ROOT_DIR)
  .filter(f => f.endsWith('.html'))
  .sort()
  .reduce((acc, f) => {
    acc[f] = fs.readFileSync(path.join(ROOT_DIR, f), 'utf8');
    return acc;
  }, {});
// N-324: page CSS moved out of <style> blocks into css/ files, so assertions that
// check a page's own rules (and that every linked stylesheet exists) read them here.
const CSS_DIR = path.join(ROOT_DIR, 'css');
sandbox.ALL_CSS = (fs.existsSync(CSS_DIR) ? fs.readdirSync(CSS_DIR) : [])
  .filter(f => f.endsWith('.css'))
  .sort()
  .reduce((acc, f) => {
    acc[f] = fs.readFileSync(path.join(CSS_DIR, f), 'utf8');
    return acc;
  }, {});
sandbox.VENDOR_FILES = (fs.existsSync(VENDOR_DIR) ? fs.readdirSync(VENDOR_DIR) : [])
  .filter(f => f.endsWith('.js'))
  .sort()
  .reduce((acc, f) => {
    acc[f] = 'sha384-' + crypto.createHash('sha384').update(fs.readFileSync(path.join(VENDOR_DIR, f))).digest('base64');
    return acc;
  }, {});
sandbox.VENDOR_MANIFEST = _readIfExists(path.join(VENDOR_DIR, 'VERSIONS.md'));
sandbox.VENDOR_PACKAGE_JSON = _readIfExists(path.join(ROOT_DIR, 'package.json'));
// N-349a: lint-icons.js / lintLucideSubset. The icon list is the single source for the
// subset build and the lint; its SHA-256 must equal the hash in the subset file's banner,
// so the banner (first 300 chars of each vendor file) is read here too. A missing list
// reads as '' and FAILS the lint rather than passing vacuously.
sandbox.ICON_SUBSET_LIST = _readIfExists(path.join(VENDOR_DIR, 'lucide-subset-icons.txt'));
sandbox.ICON_SUBSET_LIST_SHA256 = crypto.createHash('sha256').update(sandbox.ICON_SUBSET_LIST).digest('hex');
sandbox.VENDOR_HEADS = Object.keys(sandbox.VENDOR_FILES).reduce((acc, f) => {
  acc[f] = fs.readFileSync(path.join(VENDOR_DIR, f), 'utf8').slice(0, 300);
  return acc;
}, {});
// N-293 (SEC-13): the repo-exposure guard reads the secret-scan workflow and the
// README as text, and checks the retired /v2/ workflow stays gone. Missing files
// read as '' / false so the assertion FAILS rather than passing vacuously.
sandbox.REPO_FILES = {
  gitleaksWorkflow: _readIfExists(path.join(ROOT_DIR, '.github', 'workflows', 'gitleaks.yml')),
  staticV2Exists: fs.existsSync(path.join(ROOT_DIR, '.github', 'workflows', 'static-v2.yml')),
  readme: _readIfExists(path.join(ROOT_DIR, 'README.md')),
  // N-395: the leadership install guide and the bootstrap constants it must quote.
  mcpReadme: _readIfExists(path.join(ROOT_DIR, 'mcp', 'README.md')),
  mcpServerCore: _readIfExists(path.join(ROOT_DIR, 'mcp', 'bootstrap', 'server-core.js')),
  mcpLoader: _readIfExists(path.join(ROOT_DIR, 'mcp', 'bootstrap', 'loader.js')),   // N-547: GUIDE_FILES must match MCP_GUIDE_FILES
  workerCore: _readIfExists(path.join(ROOT_DIR, 'tools', 'worker-core.js')),   // N-605: assert-snapshots.js checks the shared core holds no row logic
  reminderWorker: _readIfExists(path.join(ROOT_DIR, 'tools', 'reminder-worker.js')),   // N-605: ...nor does the Friday reminder worker; assert-activity-reminder.js checks it is the writer's only caller
  digestWorker: _readIfExists(path.join(ROOT_DIR, 'tools', 'digest-worker.js')),   // N-600: assert-digest.js checks it builds no briefing and calls the one writer
  snapshotWorker: _readIfExists(path.join(ROOT_DIR, 'tools', 'snapshot-worker.js')),   // N-086.1: assert-snapshots.js checks it holds no metric logic
};

// N-393: lint-mcp.js / assert-mcp.js scan the Newton for Claude tools file's source text.
sandbox.MCP_SOURCES = {
  'newton-tools.js': fs.readFileSync(path.join(ROOT_DIR, 'mcp', 'newton-tools.js'), 'utf8'),
  'newton-guides.js': fs.readFileSync(path.join(ROOT_DIR, 'mcp', 'newton-guides.js'), 'utf8'),   // N-547
};
// N-547: the real guide pages, so assert-mcp.js can run the parsers over them (the drift canary).
sandbox.MCP_GUIDE_TEXTS = {};
['user-guide.html', 'people-user-guide.html', 'sales-user-guide.html', 'market-reporting-user-guide.html', 'my-momentum-user-guide.html', 'README.md']
  .forEach(f => { sandbox.MCP_GUIDE_TEXTS[f] = fs.readFileSync(path.join(ROOT_DIR, f), 'utf8'); });
// N-546: the write tools file arrives in N-548; lintMcpWriteTools runs on it once it exists.
if (fs.existsSync(path.join(ROOT_DIR, 'mcp', 'newton-write-tools.js'))) {
  sandbox.MCP_SOURCES['newton-write-tools.js'] = fs.readFileSync(path.join(ROOT_DIR, 'mcp', 'newton-write-tools.js'), 'utf8');
}
// N-550: the report tools file; lintMcpWriteTools runs on it.
if (fs.existsSync(path.join(ROOT_DIR, 'mcp', 'newton-report-tools.js'))) {
  sandbox.MCP_SOURCES['newton-report-tools.js'] = fs.readFileSync(path.join(ROOT_DIR, 'mcp', 'newton-report-tools.js'), 'utf8');
}
// N-555: the plan tools file; lintMcpTools runs on it (read-only).
if (fs.existsSync(path.join(ROOT_DIR, 'mcp', 'newton-plan-tools.js'))) {
  sandbox.MCP_SOURCES['newton-plan-tools.js'] = fs.readFileSync(path.join(ROOT_DIR, 'mcp', 'newton-plan-tools.js'), 'utf8');
}

// N-470: lint-shared-files.js / lint-load-lists.js. TEST_RUN_FILES is SOURCE_FILES as repo-relative
// 'js/x.js' / 'mcp/x.js'; TEST_INDEX_HTML is the browser harness page; ROOT_FILE_SET is every file
// in js/ and mcp/ (existence checks); CONFIG_KEYS_ISOLATED is config.js evaluated ALONE in a fresh
// context (the sandbox's CONFIG is extended by lci-config.js etc., so it cannot be used) - the ground
// truth the lint's key scanner is compared with.
sandbox.TEST_RUN_FILES = SOURCE_FILES
  .map(f => path.relative(ROOT_DIR, f).split(path.sep).join('/'))
  .filter(f => /^(js|mcp)\/[^/]+\.js$/.test(f));
sandbox.TEST_INDEX_HTML = _readIfExists(path.join(TESTS_DIR, 'index.html'));
sandbox.ROOT_FILE_SET = ['js', 'mcp'].reduce((acc, d) => acc.concat(
  fs.readdirSync(path.join(ROOT_DIR, d)).filter(f => f.endsWith('.js')).map(f => d + '/' + f)), []);
sandbox.CONFIG_KEYS_ISOLATED = (() => {
  const iso = { window: {}, document: {}, localStorage: {}, sessionStorage: {}, console };
  vm.createContext(iso);
  vm.runInContext(fs.readFileSync(path.join(JS_DIR, 'config.js'), 'utf8') + '\n;this.__KEYS = Object.keys(CONFIG);', iso);
  return iso.__KEYS;
})();

vm.createContext(sandbox);

for (const file of SOURCE_FILES) {
  const code = fs.readFileSync(file, 'utf8');
  vm.runInContext(code, sandbox, { filename: file });
}

const assertions = sandbox.ASSERTIONS || [];
if (assertions.length === 0) {
  console.error('No assertions found — tests/assertions.js did not populate ASSERTIONS.');
  process.exit(1);
}

let failures = 0;
let skipped = 0;
for (const { name, fn } of assertions) {
  try {
    fn();
    console.log(`PASS  ${name}`);
  } catch (err) {
    if (err && err.__skip) {
      skipped++;
      console.log(`SKIP  ${name}`);
      console.log(`      ${err.message}`);
    } else {
      failures++;
      console.log(`FAIL  ${name}`);
      console.log(`      ${err.message}`);
    }
  }
}

// N-392: Node-side checks of the Newton for Claude bootstrap (mcp/bootstrap/*.js). Those
// are CommonJS Node modules (http, child_process), so they cannot run in the vm above:
// tests/mcp-bootstrap-check.js requires them with fakes (no network, no Windows) and the
// results are counted here, in the same totals and exit code.
// The watchdog is a live timer on purpose: if a check ever awaited something that can
// never settle, Node would otherwise exit 0 here with nothing printed - a silent pass.
// N-393: tests/mcp-tools-check.js runs the reporting tools' handlers through the real loader
// against a fixture Graph, after the bootstrap checks; the watchdog covers both.
const mcpWatchdog = setTimeout(() => {
  console.log('FAIL  N-392/N-393 Newton for Claude checks did not finish within 90 s');
  process.exit(1);
}, 90000);
(async () => {
  const mcpChecks = (await require('./mcp-bootstrap-check.js').run())
    .concat(await require('./mcp-tools-check.js').run())
    .concat(await require('./mcp-weekly-check.js').run())   // N-548: log_weekly_activity through the real loader + armed write shim
    .concat(await require('./mcp-stage-check.js').run())   // N-549: update_role_stage + the shared Stage sequence through the same loader and shim
    .concat(await require('./mcp-report-check.js').run())   // N-550: report_facts + draft_report_narrative through the same loader and shim
    .concat(await require('./mcp-plan-check.js').run())   // N-555: hiring_plan + report_facts' hiringPlan section through the same loader
    .concat(await require('./graph-trace-check.js').run())   // N-563: client-request-id on the wire, error trace fields, the sampled metrics row
    .concat(await require('./graph-retry-check.js').run())   // N-569: GET timeout, transient retry, $batch fallback to solo GETs
    .concat(await require('./diag-retention-check.js').run())   // N-564: purge chunks / abort / 404, the audit row, the Admin gate, the unfiltered read
    .concat(await require('./list-growth-check.js').run())   // N-565: monthly snapshot create / baseline-add / exists, the Admin gate, the Data Health recording
    .concat(await require('./health-reads-check.js').run())   // N-608: the moved Data Health reads, getTodayHealth and the Today Data Health row
    .concat(await require('./wa-keys-check.js').run())   // N-568: WeeklyActivity key writers, clash handling, refusals, optimisticWrite noRetry
    .concat(await require('./survey-completions-check.js').run())   // N-580: createSurveyCompletion key + clash, the _submit order and retry
    .concat(await require('./headcount-keys-check.js').run())   // N-579: RoleHeadcount key on create, clash renumber + retry
    .concat(await require('./placement-clash-check.js').run())   // N-582: createPlacement / updatePlacement clash mapping, optimisticWrite noRetry, writer call sites
    .concat(await require('./role-headcount-delete-check.js').run())   // N-586: deleteRoleHeadcount - cascade, placement refusal, part-way failure + retry
    .concat(await require('./schema-write-only-check.js').run())   // N-587: Schema Check known write-only columns - expected, Missing if deleted, legacy still Unexpected
    .concat(await require('./activity-reminder-check.js').run())   // N-604: runActivityReminderClear against stubbed Graph helpers - reads, clears, stale weeks, ghost, never throws
    .concat(await require('./concurrency-check.js').run())   // N-571: If-Match on the wire, ConflictError, writers pass / return eTags, optimisticWrite conflict branch
    .concat(await require('./snapshot-worker-check.js').run())   // N-086.1: the weekly Snapshots worker end to end against the fixture Graph, the Graph shim, failure paths, log hygiene, the workflow file
    .concat(await require('./reminder-worker-check.js').run())   // N-605: the Friday reminder worker end to end against the fixture Graph, its shim, the skipped week, dry run, failure paths, log hygiene, the workflow file
    .concat(await require('./digest-worker-check.js').run())   // N-600: the morning digest producer end to end against the fixture Graph, its shim, skipped days, dry run, failure paths, log hygiene, the workflow file
    .concat(await require('./nudge-send-check.js').run());   // N-599: sendNudge against stubbed Graph / fetch / token (order, guard, refusals, failure mapping, timeouts, no retry) and the second sign-in
  clearTimeout(mcpWatchdog);
  for (const c of mcpChecks) {
    if (c.ok) {
      console.log(`PASS  ${c.name}`);
    } else {
      failures++;
      console.log(`FAIL  ${c.name}`);
      console.log(`      ${c.message}`);
    }
  }
  const total = assertions.length + mcpChecks.length;
  console.log('');
  const passed = total - failures - skipped;
  console.log(`${passed}/${total} passed${skipped ? `, ${skipped} skipped` : ''}`);

  if (failures > 0) process.exit(1);
})().catch(err => {
  console.log('FAIL  N-392/N-393 Newton for Claude checks did not run');
  console.log(`      ${err && err.stack ? err.stack : err}`);
  process.exit(1);
});
