// tests/assert-roles-people.js — role resolution/capabilities, internal staff/projects, respondent roles, role-id single source, router/Command Bar matrix, role-literal and internal-KPI lints.
// N-353 split of the former single-array tests/assertions.js. Loads AFTER tests/assertions.js
// (which declares ASSERTIONS and the shared helpers) and pushes this domain's entries into it.
// Entries are unchanged from the pre-split file; names are referenced by CI logs and QA docs.

// N-401: Command Centre now has more than one page; the matrix tests read them all by key.
function _ccPagesByKey(pages) { return pages.reduce((m, p) => { m[p.key] = p; return m; }, {}); }

ASSERTIONS.push(
  {
    name: "_ROLE_COPY_FIELDS stays in sync with submitRoleForm's write set (N-150)",
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined') {
        _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
      }
      const { missingFromCopyFields, extraInCopyFields } = checkRoleFormFieldSync(
        ALL_SOURCES, _ROLE_COPY_FIELDS, _ROLE_RESET_FIELDS
      );
      _assertEqual(missingFromCopyFields, [], 'fields submitRoleForm writes that _ROLE_COPY_FIELDS/_ROLE_RESET_FIELDS does not account for');
      _assertEqual(extraInCopyFields, [], 'fields in _ROLE_COPY_FIELDS/_ROLE_RESET_FIELDS that submitRoleForm no longer writes');
    },
  },
  {
    name: 'FIELD_ALIASES entries have at least one consumer (N-175 — F-11b guard)',
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined') {
        _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
      }
      const found = checkAliasConsumers(ALL_SOURCES, FIELD_ALIASES);
      _assertEqual(
        found.map(v => `${v.list}.${v.internal} → ${v.display}`),
        [],
        'FIELD_ALIASES entries with no consumers found in js/'
      );
    },
  },
  {
    name: 'N-281 resolveRoleFromAssignments — precedence, whitelist, order-independence',
    fn: function () {
      const A = { AssignedRole: 'admin' }, AX = { AssignedRole: 'admin', Active: false };
      const DM = { AssignedRole: 'delivery_manager' }, TP = { AssignedRole: 'talent_partner' };
      _assertEqual(resolveRoleFromAssignments([A], false), 'admin', 'AC3a admin row');
      _assertEqual(resolveRoleFromAssignments([AX, DM], false), 'delivery_manager', 'AC3b inactive admin grants nothing');
      _assertEqual(resolveRoleFromAssignments([AX], true), 'leadership', 'AC3c inactive admin + leadership');
      _assertEqual(resolveRoleFromAssignments([DM, DM, A], false), 'admin', 'AC3d admin last');
      _assertEqual(resolveRoleFromAssignments([A, DM, DM], false), 'admin', 'AC3d admin first');
      _assertEqual(resolveRoleFromAssignments([TP, DM], false), 'delivery_manager', 'AC3d TP then DM');
      _assertEqual(resolveRoleFromAssignments([DM, TP], false), 'delivery_manager', 'AC3d DM then TP');
      _assertEqual(resolveRoleFromAssignments([A], true), 'admin', 'AC3e admin outranks leadership');
      _assertEqual(resolveRoleFromAssignments([{ AssignedRole: 'superuser' }], false), 'viewer', 'AC3f unknown role ignored');
      _assertEqual(resolveRoleFromAssignments([{ AssignedRole: 'leadership' }], false), 'viewer', 'AC3f leadership never from a row');
      _assertEqual(resolveRoleFromAssignments([{ AssignedRole: 'Admin ' }], false), 'viewer', 'AC3f near-miss admin string ignored');
      _assertEqual(resolveRoleFromAssignments([], false), 'viewer', 'AC3g no rows');
      _assertEqual(resolveRoleFromAssignments([], true), 'leadership', 'AC3g leadership only');
      _assertEqual(resolveRoleFromAssignments([{ AssignedRole: 'talent_partner', Active: false }], false), 'talent_partner', 'AC3h lower roles ignore Active');
      _assertEqual(resolveRoleFromAssignments(undefined, false), 'viewer', 'non-array input is safe');
      _assertEqual([A, AX, { AssignedRole: 'admin', Active: true }, TP, null].map(isAdminAssignment),
        [true, false, true, false, false], 'isAdminAssignment');
    },
  },
  {
    name: 'N-331 internal-staff roles — precedence, labels, config cross-checks',
    fn: function () {
      _assertEqual(CONFIG.ROLE_PRECEDENCE,
        ['admin', 'leadership', 'people_ops', 'sales', 'delivery_manager', 'talent_partner', 'staff', 'viewer'], 'AC1 precedence (N-326 D-7)');
      const known = r => CONFIG.ROLE_PRECEDENCE.includes(r);
      CONFIG.ROLE_PRECEDENCE.forEach(r => _assertEqual(typeof CONFIG.ROLE_LABELS[r], 'string', r + ' has a label'));
      CONFIG.ASSIGNABLE_ROLES.forEach(r => _assertEqual(known(r), true, 'assignable ' + r + ' is a known role'));
      CONFIG.ORG_WIDE_ROLES.forEach(r => _assertEqual(known(r), true, 'org-wide ' + r + ' is a known role'));
      _assertEqual(CONFIG.ASSIGNABLE_ROLES.includes('leadership'), false, 'leadership is never assignable');
      Object.keys(CONFIG.ROLE_CAPABILITIES).forEach(cap => {
        CONFIG.ROLE_CAPABILITIES[cap].forEach(r => _assertEqual(known(r), true, cap + ' role ' + r + ' is known'));
        _assertEqual(CONFIG.ROLE_CAPABILITIES[cap].includes('viewer'), false, cap + ' never grants viewer');
        _assertEqual(CONFIG.ROLE_CAPABILITIES[cap].includes('staff'), false, cap + ' never grants staff');
      });
      CONFIG.OS_MODULES.concat(CONFIG.COMMAND_BAR_PAGES).forEach(m =>
        m.roles.forEach(r => _assertEqual(known(r), true, m.key + ' role ' + r + ' is known')));
      const mod = k => CONFIG.OS_MODULES.find(m => m.key === k).roles;
      ['people_ops', 'sales', 'staff'].forEach(r => _assertEqual(mod('people').includes(r), true, 'People module has ' + r));
      _assertEqual(mod('sales').includes('sales'), true, 'Sales module has sales');
      ['people_ops', 'staff'].forEach(r => _assertEqual(mod('sales').includes(r), false, 'Sales module excludes ' + r));
      ['marketing', 'command'].forEach(k => ['people_ops', 'sales', 'staff'].forEach(r =>
        _assertEqual(mod(k).includes(r), false, k + ' excludes ' + r)));
      // N-365 (PT-5): People Ops reach Reporting for the Projects page (Project Team edits).
      _assertEqual(mod('reporting').includes('people_ops'), true, 'reporting has people_ops (N-365)');
      ['sales', 'staff'].forEach(r => _assertEqual(mod('reporting').includes(r), false, 'reporting excludes ' + r));
    },
  },
  {
    name: 'N-331 roleCan / isOrgWideRole — capability table, fails closed',
    fn: function () {
      const roles = ['admin', 'leadership', 'people_ops', 'sales', 'delivery_manager', 'talent_partner', 'staff', 'viewer'];
      const expect = {
        peopleFull:        ['admin', 'leadership', 'people_ops'],
        peopleEdit:        ['admin', 'people_ops'],
        engagementResults: ['admin', 'leadership', 'people_ops'],
        engagementAdmin:   ['admin', 'people_ops'],
        salesManage:       ['admin', 'leadership', 'sales'],
        projectTeamEdit:   ['admin', 'leadership', 'people_ops'],                 // N-365
        slaTargetsEdit:    ['admin', 'leadership'],                               // N-382
        slaTargetsView:    ['admin', 'leadership', 'delivery_manager'],           // N-382
        slaPanelView:      ['admin', 'leadership', 'delivery_manager'],           // N-384
        slaPortfolioView:  ['admin', 'leadership'],                               // N-384
        slaRollupReport:   ['admin', 'delivery_manager'],                         // N-385, N-396
        rejectionIntelView:    ['admin', 'leadership', 'delivery_manager'],       // N-388
        rejectionIntelFigures: ['admin', 'leadership'],                           // N-388
        rejectionsList:        ['admin', 'delivery_manager', 'talent_partner'],   // N-388
        rejectionIntelReport:  ['admin', 'delivery_manager'],                     // N-388, N-396
        templatesManage:       ['admin'],                                         // N-427
        pdpAdmin:              ['admin', 'people_ops'],                           // N-435
        pdpAggregate:          ['admin', 'people_ops', 'leadership'],             // N-435
        pdpSwitch:             ['admin'],                                         // N-445
        onbSwitch:             ['admin'],                                         // N-496
        onbPlan:               ['admin'],                                         // N-497
        pdpCalibrationUnlock:  ['admin'],                                         // N-443
        myDetailsAdmin:        ['admin', 'people_ops'],                           // N-456
        configPanelAccess:     ['admin', 'delivery_manager'],                     // N-530
        configFunctionalAreas: ['admin', 'delivery_manager'],                     // N-530
        configDeleteRecords:   ['admin', 'delivery_manager'],                     // N-530
        configChecklistItems:  ['admin', 'delivery_manager'],                     // N-530
        bizgoalsEdit:          ['admin', 'leadership'],                           // N-532
        bizgoalsDelete:        ['admin'],                                         // N-532
        nudgeTemplatesEdit:    ['admin'],                                         // N-598
        nudgeSend:             ['admin'],                                         // N-599
      };
      _assertEqual(Object.keys(CONFIG.ROLE_CAPABILITIES).sort(), Object.keys(expect).sort(), 'capability set');
      Object.keys(expect).forEach(cap => roles.forEach(r =>
        _assertEqual(roleCan(r, cap), expect[cap].includes(r), 'roleCan(' + r + ', ' + cap + ')')));
      _assertEqual(roleCan('admin', 'noSuchCap'), false, 'unknown cap');
      _assertEqual(roleCan('superuser', 'peopleFull'), false, 'unknown role');
      _assertEqual(roleCan(undefined, 'peopleFull'), false, 'undefined role');
      _assertEqual(roleCan('admin', undefined), false, 'undefined cap');
      _assertEqual(roleCan('admin', 'constructor'), false, 'prototype key is not a capability');
      _assertEqual(roleCan('admin', 'peopleFull', {}), false, 'cfg without ROLE_CAPABILITIES');
      _assertEqual(['admin', 'people_ops', 'sales', 'staff', 'leadership', 'delivery_manager', 'talent_partner', 'viewer', undefined].map(r => isOrgWideRole(r)),
        [true, true, true, true, false, false, false, false, false], 'isOrgWideRole');
    },
  },
  {
    name: 'N-331 resolveRoleFromAssignments — internal-staff roles, inactive org-wide rows grant nothing',
    fn: function () {
      const R = (role, active) => (active === undefined ? { AssignedRole: role } : { AssignedRole: role, Active: active });
      const res = resolveRoleFromAssignments;
      _assertEqual(res([R('people_ops')], false), 'people_ops', 'people_ops alone');
      _assertEqual(res([R('sales'), R('delivery_manager')], false), 'sales', 'sales outranks DM');
      _assertEqual(res([R('talent_partner'), R('staff')], false), 'talent_partner', 'TP outranks staff');
      _assertEqual(res([R('staff')], false), 'staff', 'staff alone');
      _assertEqual(res([R('people_ops'), R('sales')], false), 'people_ops', 'people_ops then sales');
      _assertEqual(res([R('sales'), R('people_ops')], false), 'people_ops', 'sales then people_ops');
      _assertEqual(res([R('people_ops', false)], false), 'viewer', 'A-2 inactive people_ops grants nothing');
      _assertEqual(res([R('sales', false), R('talent_partner')], false), 'talent_partner', 'A-2 inactive sales falls through to TP');
      _assertEqual(res([R('staff', false)], false), 'viewer', 'A-2 inactive staff grants nothing');
      _assertEqual(res([R('sales', true)], false), 'sales', 'Active true still grants');
      _assertEqual(res([R('talent_partner', false)], false), 'talent_partner', 'N-233 TP still ignores Active');
      _assertEqual(res([R('people_ops')], true), 'leadership', 'leadership outranks people_ops');
      _assertEqual(res([R('sales'), R('admin')], false), 'admin', 'admin outranks sales');
    },
  },
  {
    name: 'N-332 CONFIG.SURVEY_RESPONDENT_ROLES — respondent roles, helpers fail closed',
    fn: function () {
      _assertEqual(CONFIG.SURVEY_RESPONDENT_ROLES, ['talent_partner', 'delivery_manager', 'people_ops', 'sales', 'staff'], 'respondent roles');
      CONFIG.SURVEY_RESPONDENT_ROLES.forEach(r =>
        _assertEqual(CONFIG.ROLE_PRECEDENCE.includes(r), true, r + ' is in ROLE_PRECEDENCE'));
      const yes = ['talent_partner', 'delivery_manager', 'people_ops', 'sales', 'staff'];
      yes.forEach(r => {
        _assertEqual(isSurveyRespondentRole(r), true, 'isSurveyRespondentRole(' + r + ')');
      });
      ['admin', 'leadership', 'viewer', undefined, null, 'superuser', 'constructor'].forEach(r =>
        _assertEqual(isSurveyRespondentRole(r), false, 'isSurveyRespondentRole(' + String(r) + ')'));
      _assertEqual(isSurveyRespondentRole('sales', {}), false, 'cfg without SURVEY_RESPONDENT_ROLES');
    },
  },
  {
    name: 'N-332 isSurveyEligibleEmployee — all active People except CSD, internal staff included',
    fn: function () {
      const P = (level, extra) => Object.assign({ EmployeeName: 'X', IsActive: true, Level: level }, extra || {});
      const e = isSurveyEligibleEmployee;
      _assertEqual(CONFIG.SURVEY.EXCLUDED_LEVELS, ['CSD'], 'excluded levels');
      CONFIG.SURVEY.EXCLUDED_LEVELS.forEach(l =>
        _assertEqual(CONFIG.PEOPLE_LEVELS.includes(l), true, l + ' is in PEOPLE_LEVELS'));
      ['SDM', 'PTP', 'STP', 'TP'].forEach(l => _assertEqual(e(P(l)), true, l + ' counts'));
      _assertEqual(e(P('CSD')), false, 'CSD excluded');
      _assertEqual(e(P(undefined, { StaffType: 'Internal' })), true, 'internal staff (no Level) counts');
      _assertEqual(e(P('', { StaffType: CONFIG.STAFF_TYPE_EXTERNAL })), false, 'N-402: an External partner never counts');
      _assertEqual(e(P('')), true, 'blank Level counts');
      _assertEqual(e(P('TP', { IsActive: false })), false, 'inactive excluded');
      _assertEqual(e(P('TP', { IsActive: undefined })), true, 'IsActive undefined (getPeople already filtered)');
      _assertEqual(e(P('TP', { IsPlaceholder: true })), false, 'placeholder excluded');
      _assertEqual(e(null), false, 'null');
      _assertEqual(e(undefined), false, 'undefined');
      _assertEqual(e(P('CSD'), {}), true, 'cfg without SURVEY.EXCLUDED_LEVELS excludes nothing');
    },
  },
  {
    name: 'N-332 no respondent-role literal left in survey-router.js, api-engagement.js or home.js',
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined') {
        _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
      }
      const files = ['survey-router.js', 'api-engagement.js', 'home.js'];
      const hits = [];
      files.forEach(f => {
        _assertEqual(typeof ALL_SOURCES[f], 'string', f + ' is in ALL_SOURCES');
        // code lines only — comments may still name the roles in words
        const code = ALL_SOURCES[f].split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n');
        if (/['"]delivery_manager['"]/.test(code)) hits.push(f);
      });
      _assertEqual(hits, [], 'files still hard-coding a respondent role');
    },
  },
  // ---- N-304: internal (non-deployable) staff ---------------------------------
  {
    name: 'N-304: isInternalStaff / isDeployablePerson / personRoleLabel',
    fn: function () {
      const I = CONFIG.STAFF_TYPE_INTERNAL, D = CONFIG.STAFF_TYPE_DEPLOYABLE;
      _assertEqual(isInternalStaff({ StaffType: I }), true, 'Internal');
      _assertEqual(isInternalStaff({ StaffType: D }), false, 'Deployable');
      _assertEqual(isInternalStaff({}), false, 'blank StaffType = Deployable');
      _assertEqual(isInternalStaff(null), false, 'null');
      _assertEqual(isBillableLevel(undefined), true, 'premise: a blank Level is billable, so the People-row check must not be isBillableLevel');
      _assertEqual(isDeployablePerson({ StaffType: I, StaffFunction: 'Sales' }), false, 'internal, blank Level');
      _assertEqual(isDeployablePerson({ StaffType: I, Level: 'TP' }), false, 'internal wins over a stray Level');
      _assertEqual(isDeployablePerson({ StaffType: D, Level: 'CSD' }), false, 'Deployable CSD');
      _assertEqual(isDeployablePerson({ StaffType: D, Level: 'TP' }), true, 'Deployable TP');
      _assertEqual(isDeployablePerson({ Level: 'TP' }), true, 'blank StaffType + TP');
      _assertEqual(isDeployablePerson(null), false, 'null');
      _assertEqual(personRoleLabel({ StaffType: I, StaffFunction: 'Marketing' }), 'Internal · Marketing', 'internal label');
      _assertEqual(personRoleLabel({ StaffType: I }), 'Internal · —', 'internal, missing function');
      _assertEqual(personRoleLabel({ Level: 'STP' }), 'STP', 'deployable label = Level');
      _assertEqual(personRoleLabel({}), '', 'no level');
      _assertEqual(CONFIG.STAFF_TYPES.includes(I) && CONFIG.STAFF_TYPES.includes(D) && CONFIG.STAFF_TYPES.includes(CONFIG.STAFF_TYPE_EXTERNAL), true, 'STAFF_TYPES holds all three values (N-402)');
      _assertEqual(typeof CONFIG.PROJECT_TYPE_COLOUR_VARS[I], 'string', 'STAFF_TYPE_INTERNAL is also a project-type colour key (Org Chart function bubbles)');
      _assertEqual(CONFIG.LIST_FIELDS.People.includes('StaffType') && CONFIG.LIST_FIELDS.People.includes('StaffFunction'), true, 'People projection carries StaffType + StaffFunction');
    },
  },
  // ---- N-422: staff who have not started yet ---------------------------------
  {
    name: 'N-422: isStartedPerson — future StartDate hidden, start day shown; blank / garbage / placeholder pass; Org Chart filters with it',
    fn: function () {
      const today = new Date(2026, 10, 3);                       // 3 Nov 2026, local
      const p = (s, extra) => Object.assign({ EmployeeName: 'X', StartDate: s }, extra);
      _assertEqual(isStartedPerson(p('2026-11-02T12:00:00Z'), today), true,  'yesterday');
      _assertEqual(isStartedPerson(p('2026-11-03T12:00:00Z'), today), true,  'today: visible on the start date');
      _assertEqual(isStartedPerson(p('2026-11-04T12:00:00Z'), today), false, 'tomorrow');
      _assertEqual(isStartedPerson(p('2027-01-01'), today),           false, 'bare date, far future');
      _assertEqual(isStartedPerson(p(undefined), today),              true,  'blank StartDate counts as started');
      _assertEqual(isStartedPerson(p(null), today),                   true,  'null StartDate');
      _assertEqual(isStartedPerson(p('not a date'), today),           true,  'unparseable StartDate');
      _assertEqual(isStartedPerson(p('2030-01-01T12:00:00Z', { IsPlaceholder: true }), today), true, 'a placeholder always passes');
      _assertEqual(isStartedPerson(null, today), false, 'null person');
      const next = new Date(); next.setFullYear(next.getFullYear() + 1);
      const last = new Date(); last.setFullYear(last.getFullYear() - 1);
      _assertEqual(isStartedPerson(p(localDayISO(next))), false, 'default today: a year ahead is hidden');
      _assertEqual(isStartedPerson(p(localDayISO(last))), true,  'default today: a year ago is shown');
      // The Org Chart bench pool: positive control first (unfiltered, the joiner IS on the bench), then filtered.
      const ppl = [
        { EmployeeName: 'Here', Level: 'TP', StartDate: '2026-10-01T12:00:00Z', IsActive: true },
        { EmployeeName: 'Soon', Level: 'TP', StartDate: '2026-12-01T12:00:00Z', IsActive: true },
      ];
      const names = list => list.map(x => x.EmployeeName);
      _assertEqual(names(buildBenchPool(ppl, {})), ['Here', 'Soon'], 'control: without the filter the future starter is on the bench');
      _assertEqual(names(buildBenchPool(ppl.filter(x => isStartedPerson(x, today)), {})), ['Here'], 'filtered: only the started person');
      const oc = _vendorStripJsComments(ALL_SOURCES['org-chart.js']).join('\n');
      _assertEqual(/const people = allPeople\.filter\(p => isStartedPerson\(p\)\);/.test(oc), true, 'renderOrgChart filters the People read once');
      _assertEqual(/buildOrgTree\(\{ people,/.test(oc) && /buildBenchPool\(people, currentAssign\)/.test(oc), true, 'the tree and the bench both get the filtered list');
    },
  },
  {
    name: 'N-424: staff who have not started are left out of segmentation, internal-by-function, the survey eligible count and utilisation denominators (month-aware); Sync Bench pool unchanged',
    fn: function () {
      const now = new Date();
      const mStart = k => new Date(now.getFullYear(), now.getMonth() + k, 1);
      const mEnd = k => new Date(now.getFullYear(), now.getMonth() + k + 1, 0);
      const stamp = d => localDayISO(d) + 'T12:00:00Z';
      const old = '2024-01-15T12:00:00Z';
      const ann = { EmployeeName: 'Ann', Level: 'TP', StartDate: old };
      const bob = { EmployeeName: 'Bob', Level: 'TP', StartDate: old };
      const gus = { EmployeeName: 'Gus', Level: 'TP', StartDate: stamp(mStart(2)) };    // first day of the month after next
      const far = { EmployeeName: 'Far', Level: 'TP', StartDate: stamp(mStart(14)) };
      // activeDeployableCount(people, asOf)
      _assertEqual(activeDeployableCount([ann, bob, gus], mEnd(1)), 2, 'not started by the end of next month: left out');
      _assertEqual(activeDeployableCount([ann, bob, gus], mStart(2)), 3, 'start day inclusive');
      _assertEqual(activeDeployableCount([ann, bob, gus], mEnd(2)), 3, 'started by that month end: counted');
      _assertEqual(activeDeployableCount([ann, bob, far]), 2, 'default asOf is today');
      _assertEqual(activeDeployableCount([ann, bob, far], mEnd(14)), 3, 'counted once asOf reaches the start');
      _assertEqual(activeDeployableCount(null), 0, 'null people');
      _assertEqual(activeDeployablePeople([ann, bob, far]).length, 3, 'activeDeployablePeople unchanged: Sync Bench still sees the future starter');
      // countInternalByFunction
      const I = CONFIG.STAFF_TYPE_INTERNAL, F = CONFIG.INTERNAL_FUNCTIONS[0];
      const internal = (name, start) => ({ EmployeeName: name, StaffType: I, StaffFunction: F, IsActive: true, StartDate: start });
      _assertEqual(countInternalByFunction([internal('Ina', old), internal('Ivo', stamp(mStart(14)))]), [[F, 1]], 'internal future starter not counted');
      _assertEqual(countInternalByFunction([internal('Ina', old), internal('Ivy', stamp(mStart(-1)))]), [[F, 2]], 'internal started staff counted');
      // utilisationOutlook: Gus joins at the start of month +2
      const A = (name, s, e) => ({ AssignmentID: 'x-' + name, EmployeeName: name, Level: 'TP', Customer: 'Acme', StartDate: localDayISO(s), EndDate: localDayISO(e), Billed: 'No', MonthlyBillRate: 1000 });
      const assigns = [A('Ann', mStart(-1), mEnd(4))];
      const fc = [{ ForecastStartDate: localDayISO(mStart(1)), ForecastEndDate: localDayISO(mEnd(3)), ForecastedHeadcount: 1 }];
      const out = utilisationOutlook(fc, assigns, [ann, bob, gus], now, 3);
      const hcs = [2, 3, 3];
      _assertEqual(out.map(x => x.forecast), out.map((x, i) => Math.min(x.planned + 1 / hcs[i], 1)), 'outlook: Gus is in the denominator from month +2, not month +1');
      const without = utilisationOutlook(fc, assigns, [ann, bob], now, 3);
      _assertEqual(out[0].forecast, without[0].forecast, 'month +1 unaffected by a later joiner');
      _assertEqual(out[1].forecast !== without[1].forecast, true, 'control: month +2 does move');
      // utilisationYearSeries: number or function headcount
      const y = now.getFullYear(), cur = now.getMonth();
      const yfc = [{ ForecastStartDate: y + '-01-01', ForecastEndDate: y + '-12-31', ForecastedHeadcount: 1 }];
      const rows = computeMonthlyRows([]);
      const byNum = utilisationYearSeries(rows, [], yfc, 2, now);
      _assertEqual(utilisationYearSeries(rows, [], yfc, () => 2, now), byNum, 'constant function equals the number form');
      const perMonth = utilisationYearSeries(rows, [], yfc, i => (i === cur ? 1 : 2), now);
      _assertEqual([byNum.salesPoints[cur].util, perMonth.salesPoints[cur].util], [0.5, 1], 'current month uses the function value (D2)');
      // 13-week headline stays on today (D3)
      const f13 = [{ ForecastStartDate: now.toISOString(), ForecastEndDate: new Date(now.getTime() + 60 * 86400000).toISOString(), ForecastedHeadcount: 1 }];
      _assertEqual(JSON.stringify(utilisationForecastCalc(f13, [], [ann, bob, far])), JSON.stringify(utilisationForecastCalc(f13, [], [ann, bob])), '13-week headline: a future starter does not lower the forecast');
      if (typeof ALL_SOURCES !== 'undefined') {
        _assertEqual(/isSurveyEligibleEmployee\(p\) && isStartedPerson\(p\)/.test(ALL_SOURCES['api-engagement.js']), true, 'survey eligible count filters on isStartedPerson');
        const seg = ALL_SOURCES['people-dashboard.js'].match(/function _renderSegmentationPanel[\s\S]*?const internalByFn/);
        _assertEqual(!!seg && /workforceSegmentation\(people\)/.test(seg[0]), true, 'Workforce Segmentation panel counts through workforceSegmentation (N-466)');
        _assertEqual(!!seg && !/isInternalStaff/.test(seg[0]), true, 'the panel does not filter on isInternalStaff itself (N-468)');
        const wf = ALL_SOURCES['people-logic.js'].match(/function workforceSegmentation\([\s\S]*?\n\}\n/);
        _assertEqual(!!wf && /isStartedPerson\(p, asOf\)/.test(wf[0]), true, 'workforceSegmentation filters on isStartedPerson (N-424)');
        _assertEqual((ALL_SOURCES['people-logic.js'].match(/function workforceSegmentation\(/g) || []).length, 1, 'workforceSegmentation defined once (people-logic.js)');
        const body = ALL_SOURCES['people-logic.js'].match(/function activeDeployablePeople\([\s\S]*?\n\}\n/);
        _assertEqual(!!body && !/isStartedPerson/.test(body[0]), true, 'activeDeployablePeople() carries no start-date filter');
      }
    },
  },
  {
    name: 'N-466 / N-468: workforceSegmentation — location and contract type count deployable + internal staff, level deployable only; Unknown for blanks, sort orders, internal by function, asOf for month ends',
    fn: function () {
      const now = new Date();
      const mStart = k => new Date(now.getFullYear(), now.getMonth() + k, 1);
      const mEnd = k => new Date(now.getFullYear(), now.getMonth() + k + 1, 0);
      const stamp = d => localDayISO(d) + 'T12:00:00Z';
      const old = '2024-01-15T12:00:00Z';
      const FN = CONFIG.INTERNAL_FUNCTIONS[0];
      const P = (name, level, loc, contract, extra) => Object.assign({ EmployeeName: name, Level: level, Location: loc, ContractType: contract, StartDate: old, IsActive: true }, extra);
      const INT = { StaffType: CONFIG.STAFF_TYPE_INTERNAL, StaffFunction: FN };
      const deployableOnly = [
        P('A', 'TP', 'Lisbon', 'Permanent'), P('B', 'TP', 'Lisbon', 'Contractor'), P('C', 'SDM', 'Porto', 'Permanent'),
        P('D', 'STP', '', ''), P('E', '', 'Porto', 'Permanent'),
        P('F', 'TP', 'Oslo', 'Permanent', { IsActive: false }),
        P('G', 'TP', 'Oslo', 'Permanent', { StartDate: stamp(mStart(2)) }),
        P('H', '', 'Berlin', '', { StaffType: CONFIG.STAFF_TYPE_EXTERNAL }),
      ];
      // The N-466 code verbatim, as the oracle for data with no internal staff (N-468 AC3).
      const oldPanel = ppl => {
        const active = ppl.filter(p => p.IsActive !== false && !isInternalStaff(p) && !isExternalStaff(p) && isStartedPerson(p));
        const groupBy = key => {
          const map = {};
          active.forEach(p => { const v = p[key] || 'Unknown'; map[v] = (map[v] || 0) + 1; });
          return Object.entries(map).sort((a, b) => b[1] - a[1]);
        };
        const byLevel = Object.entries(active.reduce((m, p) => { m[p.Level || 'Unknown'] = (m[p.Level || 'Unknown'] || 0) + 1; return m; }, {}))
          .sort((a, b) => levelSortIndex(a[0]) - levelSortIndex(b[0]));
        return { total: active.length, byLocation: groupBy('Location'), byContractType: groupBy('ContractType'), byLevel, internalByFunction: countInternalByFunction(ppl) };
      };
      const g0 = workforceSegmentation(deployableOnly);
      const o0 = oldPanel(deployableOnly);
      _assertEqual([g0.total, g0.byLocation, g0.byContractType, g0.byLevel, g0.internalByFunction], [o0.total, o0.byLocation, o0.byContractType, o0.byLevel, o0.internalByFunction], 'no internal staff: every table equals the N-466 output');
      _assertEqual([g0.deployableTotal, g0.internalTotal], [5, 0], 'no internal staff: deployableTotal = total, internalTotal 0');
      // Positive control: the oracle really does see internal staff leave the tables (it would catch a regression to the old rule).
      const withInternal = deployableOnly.concat([
        P('K', 'TP', 'Rome', 'Permanent', { IsPlaceholder: true }),
        P('I', '', 'London', 'Core', INT),
        P('J', '', '', '', Object.assign({}, INT, { StaffFunction: '' })),
        P('L', '', 'Oslo', 'Core', Object.assign({}, INT, { IsActive: false })),
        P('M', '', 'Oslo', 'Core', Object.assign({}, INT, { StartDate: stamp(mStart(2)) })),
        P('N', '', 'Rome', 'Core', Object.assign({}, INT, { IsPlaceholder: true })),
        P('O', '', 'Berlin', 'Core', Object.assign({}, INT, { StaffType: CONFIG.STAFF_TYPE_EXTERNAL })),
      ]);
      const got = workforceSegmentation(withInternal);
      // The N-466 rule left internal staff out (and had no placeholder filter: the dashboard feeds getPeople(false)), so 5 + placeholder K = 6; the new rule gives 7.
      _assertEqual([oldPanel(withInternal).total, got.total], [6, 7], 'control: the N-466 rule ignores internal staff, so its total differs from the N-468 total');
      _assertEqual([got.total, got.deployableTotal, got.internalTotal], [7, 5, 2], 'fixture truth: 5 deployable + 2 internal; inactive, future starter, placeholder and partner left out of all');
      _assertEqual(got.total, got.deployableTotal + got.internalTotal, 'total = deployableTotal + internalTotal');
      _assertEqual(got.byLocation, [['Lisbon', 2], ['Porto', 2], ['Unknown', 2], ['London', 1]], 'location counts deployable + internal; blanks are Unknown; ties keep first-seen order');
      _assertEqual(got.byContractType, [['Permanent', 3], ['Unknown', 2], ['Contractor', 1], ['Core', 1]], 'contract type counts deployable + internal');
      _assertEqual(got.byLocation.reduce((s, e) => s + e[1], 0), got.total, 'location sums to total');
      _assertEqual(got.byContractType.reduce((s, e) => s + e[1], 0), got.total, 'contract type sums to total');
      _assertEqual(got.byLevel, g0.byLevel, 'level table is deployable only: unchanged by internal staff');
      _assertEqual(got.byLevel.reduce((s, e) => s + e[1], 0), got.deployableTotal, 'level sums to deployableTotal');
      _assertEqual(got.byLevel.map(e => e[0]), got.byLevel.map(e => e[0]).slice().sort((a, b) => levelSortIndex(a) - levelSortIndex(b)), 'levels in levelSortIndex order');
      _assertEqual(got.internalByFunction, [[FN, 1], ['Unknown', 1]], 'internal staff by function');
      _assertEqual(got.internalTotal, got.internalByFunction.reduce((s, e) => s + e[1], 0), 'internalTotal = sum of internalByFunction');
      // asOf: start day inclusive; counted once asOf reaches the start; default today
      _assertEqual([workforceSegmentation(withInternal, mEnd(1)).total, workforceSegmentation(withInternal, mEnd(1)).internalTotal], [7, 2], 'not started by the end of next month: left out');
      const at = workforceSegmentation(withInternal, mStart(2));
      _assertEqual([at.total, at.deployableTotal, at.internalTotal], [9, 6, 3], 'start day inclusive: the deployable and the internal joiner both count');
      _assertEqual(at.byLocation.find(e => e[0] === 'Oslo'), ['Oslo', 2], 'joiners counted at that month end');
      _assertEqual(workforceSegmentation(withInternal).total, 7, 'default asOf is today');
      _assertEqual(countInternalByFunction([P('J2', '', '', '', Object.assign({}, INT, { StartDate: stamp(mStart(2)) }))], mEnd(1)), [], 'countInternalByFunction(asOf): a later internal starter is left out');
      _assertEqual(workforceSegmentation(null).total, 0, 'null people');
      _assertEqual([workforceSegmentation(null).deployableTotal, workforceSegmentation(null).internalTotal], [0, 0], 'null people: both totals 0');
    },
  },
  {
    name: 'N-524: workforceSegmentation staffType — all = the N-468 output; deployable = utilisation population in all three tables (no CSD, internal or partner); internal = internal staff, no level; bad value throws',
    fn: function () {
      const now = new Date();
      const mStart = k => new Date(now.getFullYear(), now.getMonth() + k, 1);
      const mEnd = k => new Date(now.getFullYear(), now.getMonth() + k + 1, 0);
      const stamp = d => localDayISO(d) + 'T12:00:00Z';
      const old = '2024-01-15T12:00:00Z';
      const FN = CONFIG.INTERNAL_FUNCTIONS[0];
      const P = (name, level, loc, contract, extra) => Object.assign({ EmployeeName: name, Level: level, Location: loc, ContractType: contract, StartDate: old, IsActive: true }, extra);
      const INT = { StaffType: CONFIG.STAFF_TYPE_INTERNAL, StaffFunction: FN };
      const people = [
        P('A', 'TP', 'Lisbon', 'Permanent'), P('B', 'TP', 'Lisbon', 'Contractor'), P('C', 'SDM', 'Porto', 'Permanent'),
        P('D', 'STP', '', ''), P('CSD1', 'CSD', 'Lisbon', 'Permanent'), P('CSD2', 'CSD', 'Porto', 'Core'),
        P('F', 'TP', 'Oslo', 'Permanent', { IsActive: false }),
        P('G', 'TP', 'Oslo', 'Permanent', { StartDate: stamp(mStart(2)) }),
        P('H', '', 'Berlin', '', { StaffType: CONFIG.STAFF_TYPE_EXTERNAL }),
        P('K', 'TP', 'Rome', 'Permanent', { IsPlaceholder: true }),
        P('I', '', 'London', 'Core', INT), P('J', '', '', '', Object.assign({}, INT, { StaffFunction: '' })),
        P('L', '', 'Oslo', 'Core', Object.assign({}, INT, { IsActive: false })),
        P('M', '', 'Oslo', 'Core', Object.assign({}, INT, { StartDate: stamp(mStart(2)) })),
      ];
      // The N-468 code verbatim, as the oracle for the default path (AC1).
      const oracle = (ppl, asOf) => {
        const counted = (ppl || []).filter(p => p && p.IsActive !== false && !p.IsPlaceholder && !isExternalStaff(p) && isStartedPerson(p, asOf));
        const deployable = counted.filter(p => !isInternalStaff(p));
        const group = (list, key) => { const map = {}; list.forEach(p => { const v = p[key] || 'Unknown'; map[v] = (map[v] || 0) + 1; }); return Object.entries(map); };
        const ibf = countInternalByFunction(ppl, asOf);
        return { total: counted.length, deployableTotal: deployable.length, internalTotal: ibf.reduce((s, e) => s + e[1], 0),
          byLocation: group(counted, 'Location').sort((a, b) => b[1] - a[1]), byContractType: group(counted, 'ContractType').sort((a, b) => b[1] - a[1]),
          byLevel: group(deployable, 'Level').sort((a, b) => levelSortIndex(a[0]) - levelSortIndex(b[0])), internalByFunction: ibf };
      };
      const strip = r => { const c = Object.assign({}, r); delete c.staffType; return c; };
      const when = new Date();
      _assertEqual(strip(workforceSegmentation(people, when)), oracle(people, when), 'no staffType = the N-468 output');
      _assertEqual(strip(workforceSegmentation(people, when, 'all')), oracle(people, when), "'all' = the N-468 output");
      _assertEqual([workforceSegmentation(people, when).staffType, workforceSegmentation(people, when, 'deployable').staffType, workforceSegmentation(people, when, 'internal').staffType], ['all', 'deployable', 'internal'], 'staffType echoed');
      const all = workforceSegmentation(people, when);
      _assertEqual([all.total, all.deployableTotal, all.internalTotal], [8, 6, 2], 'control: all mode counts 4 deployable + 2 CSD + 2 internal (CSDs sit inside deployableTotal)');
      // deployable
      const dep = workforceSegmentation(people, when, 'deployable');
      _assertEqual([dep.total, dep.deployableTotal, dep.internalTotal, dep.internalByFunction], [4, 4, 0, []], 'deployable: 4 people (A, B, C, D); CSDs, internal, partner, placeholder, inactive, future starter out');
      _assertEqual(dep.byLocation, [['Lisbon', 2], ['Porto', 1], ['Unknown', 1]], 'deployable location');
      _assertEqual(dep.byContractType, [['Permanent', 2], ['Contractor', 1], ['Unknown', 1]], 'deployable contract type');
      _assertEqual(dep.byLevel.map(e => e[0]).includes('CSD'), false, 'deployable level has no CSD');
      _assertEqual(dep.byLevel.reduce((s, e) => s + e[1], 0), 4, 'level sums to total');
      _assertEqual([dep.byLocation, dep.byContractType, dep.byLevel].map(t => t.reduce((s, e) => s + e[1], 0)), [4, 4, 4], 'all three tables sum to total');
      _assertEqual(dep.byLevel.map(e => e[0]), dep.byLevel.map(e => e[0]).slice().sort((a, b) => levelSortIndex(a) - levelSortIndex(b)), 'levels in levelSortIndex order');
      // internal
      const int = workforceSegmentation(people, when, 'internal');
      _assertEqual([int.total, int.internalTotal, int.deployableTotal, int.byLevel], [2, 2, 0, []], 'internal: I and J only, no level');
      _assertEqual(int.byLocation, [['London', 1], ['Unknown', 1]], 'internal location');
      _assertEqual(int.byContractType, [['Core', 1], ['Unknown', 1]], 'internal contract type');
      _assertEqual(int.internalByFunction, all.internalByFunction, 'internal by function as today');
      // asOf and blanks in every mode
      ['deployable', 'internal'].forEach(m => {
        _assertEqual(workforceSegmentation(people, mEnd(1), m).total, workforceSegmentation(people, when, m).total, m + ': a starter after asOf is left out');
        _assertEqual(workforceSegmentation(people, mStart(2), m).total, workforceSegmentation(people, when, m).total + 1, m + ': counted once asOf reaches the start day');
      });
      _assertEqual(workforceSegmentation(people, when, 'deployable').byLocation.some(e => e[0] === 'Unknown'), true, 'blank location groups as Unknown');
      // bad value / null
      ['', 'Deployable', 'csd', 7, null].forEach(v => {
        let msg = null;
        try { workforceSegmentation(people, when, v); } catch (e) { msg = e.message; }
        _assertEqual(msg, 'staffType must be all, deployable or internal', 'throws for ' + JSON.stringify(v));
      });
      _assertEqual([workforceSegmentation(null, when, 'deployable').total, workforceSegmentation(null, when, 'internal').total], [0, 0], 'null people');
      _assertEqual((ALL_SOURCES['people-logic.js'].match(/function workforceSegmentation\(/g) || []).length, 1, 'still defined once');
      _assertEqual(/isDeployablePerson/.test(ALL_SOURCES['people-logic.js'].match(/function workforceSegmentation\([\s\S]*?\n\}\n/)[0]), true, 'uses the one predicate (isDeployablePerson)');
      _assertEqual(/workforceSegmentation\(people\)/.test(ALL_SOURCES['people-dashboard.js']), true, 'the dashboard still calls it with people only (panel unchanged)');
    },
  },
  {
    name: 'N-467: peopleJoiners — first and last day of the month in, neighbours out; placeholder / partner / inactive / blank start out; internal staff in; sorted by start then name; BST and leap-year month ends',
    fn: function () {
      const D = d => d + 'T12:00:00Z';
      const P = (name, start, extra) => Object.assign({ EmployeeName: name, Level: 'TP', Location: 'Lisbon', StartDate: start, IsActive: true }, extra);
      const names = list => list.map(p => p.EmployeeName);
      const people = [
        P('Mid', D('2026-10-15')), P('First', D('2026-10-01')), P('Last', D('2026-10-31')), P('Same Day', D('2026-10-15')),
        P('Before', D('2026-09-30')), P('After', D('2026-11-01')), P('Other Year', D('2025-10-15')),
        P('Int', D('2026-10-20'), { Level: '', StaffType: CONFIG.STAFF_TYPE_INTERNAL, StaffFunction: CONFIG.INTERNAL_FUNCTIONS[0] }),
        P('Partner', D('2026-10-10'), { StaffType: CONFIG.STAFF_TYPE_EXTERNAL }),
        P('Holder', D('2026-10-10'), { IsPlaceholder: true }),
        P('Left', D('2026-10-10'), { IsActive: false }),
        P('No Start', ''), P('No Start 2', undefined), P('Bad Start', 'soon'), null,
      ];
      _assertEqual(names(peopleJoiners(people, 2026, 10)), ['First', 'Mid', 'Same Day', 'Int', 'Last'], 'October 2026: both ends in, sorted by start day then name, excluded rows out');
      _assertEqual(peopleJoiners(people, 2026, 10)[3].StaffFunction, CONFIG.INTERNAL_FUNCTIONS[0], 'internal joiner row returned');
      _assertEqual(names(peopleJoiners(people, 2026, 9)), ['Before'], 'September: the 30th is in');
      _assertEqual(names(peopleJoiners(people, 2026, 11)), ['After'], 'November: the 1st is in');
      _assertEqual(names(peopleJoiners(people, 2025, 10)), ['Other Year'], 'the same month in another year is separate');
      _assertEqual(names(peopleJoiners([P('A', D('2026-03-29')), P('B', D('2026-03-31')), P('C', D('2026-04-01'))], 2026, 3)), ['A', 'B'], 'March (clock change): the 31st in, 1 April out');
      _assertEqual(names(peopleJoiners([P('L', D('2028-02-29')), P('M', D('2028-03-01'))], 2028, 2)), ['L'], 'leap-year 29 Feb is the last day');
      _assertEqual(names(peopleJoiners([P('N', D('2026-12-31')), P('J', D('2027-01-01'))], 2026, 12)), ['N'], 'December: the 31st in, 1 January out');
      _assertEqual([peopleJoiners(null, 2026, 10), peopleJoiners([], 2026, 10)], [[], []], 'null / empty people');
      if (typeof ALL_SOURCES !== 'undefined') {
        _assertEqual((ALL_SOURCES['people-logic.js'].match(/function peopleJoiners\(/g) || []).length, 1, 'peopleJoiners defined once (people-logic.js)');
      }
    },
  },
  {
    name: 'N-304: groupInternalByFunction / countInternalByFunction — config order, Unknown last, inactive / placeholder / deployable excluded',
    fn: function () {
      const I = CONFIG.STAFF_TYPE_INTERNAL;
      // Read the functions from config, never a hardcoded copy — the list is
      // Chris's to extend. Needs at least three; OFF_LIST is never one of them.
      _assertEqual(CONFIG.INTERNAL_FUNCTIONS.length >= 3, true, 'at least three internal functions configured');
      const [F1, F2, F3] = CONFIG.INTERNAL_FUNCTIONS;
      const OFF_LIST = 'zz-not-a-configured-function';
      _assertEqual(CONFIG.INTERNAL_FUNCTIONS.includes(OFF_LIST), false, 'OFF_LIST is not configured');
      const p = (name, fn, extra) => Object.assign({ EmployeeName: name, StaffType: I, StaffFunction: fn, IsActive: true }, extra);
      const people = [
        p('Zed', F2), p('Amy', F2), p('Bo', F3), p('Cy', ''), p('Di', F1, { IsActive: false }),
        p('Ed', F1, { IsPlaceholder: true }), { EmployeeName: 'Tp', Level: 'TP', IsActive: true }, p('Fi', OFF_LIST),
      ];
      _assertEqual(countInternalByFunction(people), [[F2, 2], [F3, 1], [OFF_LIST, 1], ['Unknown', 1]], 'counts');
      const g = groupInternalByFunction(people);
      _assertEqual(g.map(x => x[0]), [F1, F2, F3, OFF_LIST, 'Unknown'], 'grouping keeps inactive (the caller filters)');
      _assertEqual(g[1][1].map(x => x.EmployeeName), ['Amy', 'Zed'], 'members by name');
      _assertEqual(countInternalByFunction([]), [], 'none');
      _assertEqual(countInternalByFunction(undefined), [], 'undefined');
    },
  },
  {
    name: 'N-304: no People-row check calls isBillableLevel(p.Level) directly — use isDeployablePerson',
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
      const scan = src => {
        const hits = [];
        Object.keys(src).forEach(f => src[f].split('\n').forEach((line, i) => {
          if (/^\s*\/\//.test(line)) return;   // comments may name the old pattern
          if (/isBillableLevel\(\s*(p|person)\.Level\s*\)/.test(line) && !/!isInternalStaff\(p\)/.test(line)) hits.push(f + ':' + (i + 1));
        }));
        return hits;
      };
      _assertEqual(scan(ALL_SOURCES), [], 'People-row isBillableLevel calls');
      const bumped = Object.assign({}, ALL_SOURCES, { 'pages.js': ALL_SOURCES['pages.js'] + '\nconst _n = people.filter(p => isBillableLevel(p.Level));' });
      _assertEqual(scan(bumped).length, 1, 'mutation: a new People-row isBillableLevel call is flagged');
    },
  },
  // ── N-333: internal project excluded from client KPIs ─────────────────
  {
    name: 'N-333 CONFIG.PROJECT_TYPE_INTERNAL pinned; in PROJECT_TYPES (N-362); Sales Forecast drops it; projectFormTypes lists it last',
    fn: function () {
      _assertEqual(CONFIG.PROJECT_TYPE_INTERNAL, 'Internal', 'value');
      _assertEqual(CONFIG.PROJECT_TYPES.includes(CONFIG.PROJECT_TYPE_INTERNAL), true, 'in PROJECT_TYPES');
      _assertEqual(CONFIG.NON_REVENUE_PROJECT_TYPES.includes(CONFIG.PROJECT_TYPE_INTERNAL), true, 'in NON_REVENUE_PROJECT_TYPES');
      _assertEqual(salesForecastTypes(), ['Embedded', 'CoE', 'Transformation', 'LCI', 'Exec Search', 'MG AI'], 'Sales Forecast dropdown has no Internal');
      _assertEqual(projectFormTypes(), ['Embedded', 'CoE', 'Transformation', 'LCI', 'Exec Search', 'MG AI', 'Internal'], 'Project form options');
      _assertEqual(projectFormTypes() === projectFormTypes(), false, 'a fresh array each call');
    },
  },
  {
    name: 'N-333 isInternalProject / kpiExcludedProjectIdSet / kpiExcludedRoleIdSet (N-362 rename)',
    fn: function () {
      _assertEqual([null, {}, { ProjectType: 'Embedded' }, { ProjectType: 'Internal' }].map(isInternalProject), [false, false, false, true], 'isInternalProject');
      const projects = [{ id: 1, ProjectType: 'CoE' }, { id: 2, ProjectType: 'Internal', Status: 'Completed' }, { id: 3, ProjectType: 'Internal' }];
      _assertEqual([...kpiExcludedProjectIdSet(projects)], ['2', '3'], 'archived internal project included');
      _assertEqual(kpiExcludedProjectIdSet(undefined).size, 0, 'no projects');
      const roles = [{ id: 10, ProjectIDLookupId: 1 }, { id: 20, ProjectIDLookupId: '2' }, { id: 30, ProjectID: 3 }, null];
      _assertEqual([...kpiExcludedRoleIdSet(roles, projects)], ['20', '30'], 'via ProjectIDLookupId or ProjectID');
      _assertEqual(kpiExcludedRoleIdSet(roles, [{ id: 1, ProjectType: 'CoE' }]).size, 0, 'no internal project → empty');
    },
  },
  {
    name: 'N-333 excludeInternalProjectData — every key, role-keyed (not WeeklyActivity.ProjectID), fast path, no mutation, null pass-through, throws',
    fn: function () {
      const projects = [{ id: 1, ProjectType: 'Embedded' }, { id: 2, ProjectType: 'Internal' }];
      const roles = [{ id: 10, ProjectIDLookupId: 1 }, { id: 20, ProjectIDLookupId: 2 }, { id: 21, ProjectID: 2 }];
      const data = {
        projects,
        roles,
        // Row 1 is a CLIENT role with a wrong ProjectID copy; row 2 is internal
        // with a blank one — keyed by role, both land correctly.
        activity:   [{ id: 'a1', RoleIDLookupId: 10, ProjectIDLookupId: 2 }, { id: 'a2', RoleIDLookupId: 20, ProjectIDLookupId: null }, { id: 'a3', RoleID: 21 }],
        placements: [{ id: 'p1', RoleIDLookupId: 10 }, { id: 'p2', RoleIDLookupId: 21 }],
        rejections: [{ id: 'r1', RoleID: 10 }, { id: 'r2', RoleIDLookupId: 20 }],
        stageRows:  [{ id: 's1', RoleIDLookupId: 10 }, { id: 's2', RoleIDLookupId: 20 }],
        headcount:  [{ id: 'h1', RoleID: 10 }, { id: 'h2', RoleID: 21 }],
        historical: [{ id: 10, placementId: 'x1' }, { id: 20, placementId: 'x2' }],
      };
      const before = JSON.stringify(data);
      const out = excludeInternalProjectData(data, { projects });
      _assertEqual(Object.keys(out), Object.keys(data), 'same keys');
      _assertEqual(out.projects.map(p => p.id), [1], 'projects');
      _assertEqual(out.roles.map(r => r.id), [10], 'roles');
      _assertEqual(out.activity.map(r => r.id), ['a1'], 'activity by role, not ProjectID');
      _assertEqual(out.placements.map(r => r.id), ['p1'], 'placements');
      _assertEqual(out.rejections.map(r => r.id), ['r1'], 'rejections');
      _assertEqual(out.stageRows.map(r => r.id), ['s1'], 'stageRows');
      _assertEqual(out.headcount.map(r => r.id), ['h1'], 'headcount');
      _assertEqual(out.historical.map(r => r.placementId), ['x1'], 'historical');
      _assertEqual(JSON.stringify(data), before, 'inputs not mutated');
      _assertEqual(out.activity === data.activity, false, 'slow path returns new arrays');

      // Fast path: no internal project → the very same arrays.
      const client = [{ id: 1, ProjectType: 'Embedded' }];
      const fast = excludeInternalProjectData({ roles, activity: data.activity }, { projects: client });
      _assertEqual(fast.roles === roles && fast.activity === data.activity, true, 'fast path returns inputs as-is');

      // null / undefined pass through (degraded reads).
      const deg = excludeInternalProjectData({ roles, headcount: null, placements: undefined }, { projects });
      _assertEqual([deg.headcount, deg.placements, deg.roles.length], [null, undefined, 1], 'null passes through');

      // ctx.roles wins over data.roles: a filtered subset can't identify row 21.
      const sub = excludeInternalProjectData({ roles: [roles[0]], activity: data.activity }, { projects, roles });
      _assertEqual(sub.activity.map(r => r.id), ['a1'], 'ctx.roles maps rows outside data.roles');

      const throws = (fn) => { try { fn(); return false; } catch (e) { return true; } };
      _assertEqual(throws(() => excludeInternalProjectData({ activty: [] }, { projects, roles })), true, 'unknown key throws');
      _assertEqual(throws(() => excludeInternalProjectData({ activity: [] }, { projects })), true, 'role-keyed rows with no roles throw');
      _assertEqual(throws(() => excludeInternalProjectData({ roles }, {})), true, 'missing ctx.projects throws');
      _assertEqual(throws(() => excludeInternalProjectData({ roles, activity: null }, { projects: client })), false, 'null role-keyed value needs no roles mapping');
    },
  },
  {
    name: 'N-333 every client-KPI consumer filters the internal project (lint-internal-kpi)',
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined') {
        _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
      }
      _assertEqual(
        lintInternalKpiConsumers(ALL_SOURCES, INTERNAL_KPI_CONSUMERS).map(v => `${v.file} ${v.fn}: ${v.problem}`),
        [],
        'client-KPI consumers missing the internal-project filter (see Readme → Internal project)'
      );
    },
  },
  {
    name: 'lint-internal-kpi control: flags a missing call, a renamed / duplicated function, a missing file; braces in strings and templates',
    fn: function () {
      const C = [{ file: 'a.js', fn: 'f', call: 'excludeInternalProjectData' }];
      const lint = src => lintInternalKpiConsumers(src, C).map(v => v.problem);
      _assertEqual(lint({ 'a.js': 'async function f(x = {}) {\n  const s = "}"; const t = `${ { a: 1 }.a }}`;\n  // }\n  return excludeInternalProjectData(x, {});\n}\n' }), [], 'call present, braces in string/template/comment ignored');
      _assertEqual(lint({ 'a.js': 'function f() {\n  return 1;\n}\nfunction g() { excludeInternalProjectData(); }\n' }), ['does not call excludeInternalProjectData()'], 'call in a different function does not count');
      _assertEqual(lint({ 'a.js': 'function g() { excludeInternalProjectData(); }\n' }), ['matched 0 function declarations (expected exactly 1)'], 'renamed');
      _assertEqual(lint({ 'a.js': 'function f() { excludeInternalProjectData(); }\nfunction f() {}\n' }), ['matched 2 function declarations (expected exactly 1)'], 'duplicated');
      _assertEqual(lint({ 'a.js': 'x.function f() {}\nconst y = 1;\n' }), ['matched 0 function declarations (expected exactly 1)'], 'member access is not a declaration');
      _assertEqual(lint({}), ['file not found'], 'missing file');
    },
  },
  // ── N-352 (R2-9): role constants single source ────────────────────────
  {
    name: 'N-352: CONFIG.ROLE_IDS values are exactly ROLE_PRECEDENCE, and every label key is a role id',
    fn: function () {
      const ids = Object.values(CONFIG.ROLE_IDS);
      _assertEqual(ids.slice().sort(), CONFIG.ROLE_PRECEDENCE.slice().sort(), 'ROLE_IDS values == ROLE_PRECEDENCE');
      _assertEqual(new Set(ids).size, ids.length, 'ROLE_IDS values are unique');
      Object.keys(CONFIG.ROLE_LABELS).forEach(k => _assertEqual(ids.includes(k), true, k + ' is a role id'));
    },
  },
  {
    name: 'N-352: router / Command Bar access matrix is unchanged (plain-string pin, evaluated from source)',
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined') {
        _skip('Router sources need filesystem access — runs under node tests/run.js, not in the browser runner.');
      }
      // Deliberately plain strings: this pins today's behaviour independently of CONFIG.ROLE_IDS.
  const EXPECTED = {
    reporting: {
      companyDashboard: ['admin', 'leadership'],
      projectDashboard: ['admin', 'delivery_manager', 'talent_partner'],
      reportBuilder: ['admin', 'delivery_manager', 'talent_partner'],
      projects: ['admin', 'delivery_manager', 'leadership', 'people_ops', 'talent_partner'],
      roles: ['admin', 'delivery_manager', 'talent_partner'],
      activity: ['admin', 'delivery_manager', 'talent_partner'],
      placements: ['admin', 'delivery_manager', 'talent_partner'],
      rejections: ['admin', 'delivery_manager', 'leadership', 'talent_partner'],   // N-388
      hiringPlan: ['admin', 'delivery_manager', 'leadership', 'talent_partner'],
      adminPanel: ['admin', 'delivery_manager'],   // N-530
    },
    marketing: {
      placementAnalytics: ['admin', 'delivery_manager', 'talent_partner'],
      marketReport: ['admin', 'delivery_manager', 'talent_partner'],
    },
    people: {
      peopleDashboard: ['admin', 'leadership', 'people_ops'],
      orgChart: ['admin', 'delivery_manager', 'leadership', 'people_ops', 'sales', 'staff', 'talent_partner'],
      peopleGantt: ['admin', 'leadership', 'people_ops'],
      peopleTracker: ['admin', 'leadership', 'people_ops'],
      gpInvoices: ['admin', 'leadership', 'people_ops'],
      engagement: ['admin', 'leadership', 'people_ops'],
      pdpSetup: ['admin', 'people_ops'],   // N-436
    },
    sales: {
      revenueTracking: ['admin', 'leadership', 'sales'],
      salesForecast: ['admin', 'leadership', 'sales'],
      lciModels: ['admin', 'delivery_manager', 'leadership', 'sales'],
      lciLeadMagnet: ['admin', 'leadership', 'sales'],
    },
    command: {
      overview: ['admin', 'leadership'],
      goals: ['admin', 'leadership'],
      claudeMcp: ['admin', 'leadership'],
    },
    claude: {   // N-551: the install page for every role that can use the tools
      claudeInstall: ['admin', 'delivery_manager', 'leadership', 'talent_partner'],
    },
  };
  const LANDING = {
    people: {
      admin: 'peopleDashboard',
      leadership: 'peopleDashboard',
      people_ops: 'peopleDashboard',
      sales: 'orgChart',
      delivery_manager: 'orgChart',   // N-453: the scorecards moved to My Momentum
      talent_partner: 'orgChart',
      staff: 'orgChart',
      viewer: null,
    },
    sales: {
      admin: 'revenueTracking',
      leadership: 'revenueTracking',
      people_ops: null,
      sales: 'revenueTracking',
      delivery_manager: 'lciModels',
      talent_partner: null,
      staff: null,
      viewer: null,
    },
  };
      const load = (file, expr) => new Function('CONFIG', ALL_SOURCES[file] + '\nreturn ' + expr + ';')(CONFIG);
      const matrix = pages => Object.keys(pages).reduce((m, k) => { m[k] = pages[k].roles.slice().sort(); return m; }, {});
      const actual = {
        reporting: matrix(load('router.js', 'PAGES')),
        marketing: matrix(load('mr-router.js', 'MR_PAGES')),
        people:    matrix(load('people-router.js', 'PEOPLE_PAGES')),
        sales:     matrix(load('sales-router.js', 'SALES_PAGES')),
        command:   matrix(_ccPagesByKey(load('cc-router.js', 'CC_PAGES'))),
        claude:    matrix(_ccPagesByKey(load('claude-router.js', 'CLAUDE_PAGES'))),   // N-551
      };
      Object.keys(EXPECTED).forEach(mod => {
        Object.keys(EXPECTED[mod]).forEach(k => EXPECTED[mod][k].sort());
        _assertEqual(actual[mod], EXPECTED[mod], mod + ' page roles');
      });
      const ids = Object.values(CONFIG.ROLE_IDS);
      const cc = load('cc-router.js', 'ccCanAccess');
      _assertEqual(ids.filter(r => cc(r)).sort(), ['admin', 'leadership'], 'ccCanAccess');
      const cl = load('claude-router.js', 'claudeCanAccess');   // N-551: the same four roles as CONFIG.MCP.allowedRoles and the OS_MODULES entry
      _assertEqual(ids.filter(r => cl(r)).sort(), ['admin', 'delivery_manager', 'leadership', 'talent_partner'], 'claudeCanAccess');
      _assertEqual(ids.filter(r => cl(r)).sort(), CONFIG.MCP.allowedRoles.slice().sort(), 'claudeCanAccess = CONFIG.MCP.allowedRoles');
      _assertEqual(CONFIG.OS_MODULES.find(m => m.key === 'claude').roles.slice().sort(), ids.filter(r => cl(r)).sort(), 'OS_MODULES claude roles = router roles');
      _assertEqual(CONFIG.OS_MODULES.find(m => m.key === 'claude').homeOrder, undefined, 'no home tile for the install page');
      ids.forEach(r => {
        _assertEqual(load('people-router.js', 'getPeopleLandingPage')(r), LANDING.people[r], 'people landing for ' + r);
        _assertEqual(load('sales-router.js', 'getSalesLandingPage')(r), LANDING.sales[r], 'sales landing for ' + r);
      });
    },
  },
  {
    name: 'N-352: every router page has a Command Bar entry with the same roles (and vice versa)',
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined') {
        _skip('Router sources need filesystem access — runs under node tests/run.js, not in the browser runner.');
      }
      const load = (file, expr) => new Function('CONFIG', ALL_SOURCES[file] + '\nreturn ' + expr + ';')(CONFIG);
      const byModule = {
        reporting: load('router.js', 'PAGES'),
        marketing: load('mr-router.js', 'MR_PAGES'),
        people:    load('people-router.js', 'PEOPLE_PAGES'),
        sales:     load('sales-router.js', 'SALES_PAGES'),
        command:   _ccPagesByKey(load('cc-router.js', 'CC_PAGES')),
        claude:    _ccPagesByKey(load('claude-router.js', 'CLAUDE_PAGES')),   // N-551
      };
      Object.keys(byModule).forEach(mod => {
        const bar = CONFIG.COMMAND_BAR_PAGES.filter(p => p.module === mod);
        _assertEqual(bar.map(p => p.key).sort(), Object.keys(byModule[mod]).sort(), mod + ' page keys match the Command Bar');
        bar.forEach(p => _assertEqual(p.roles.slice().sort(), byModule[mod][p.key].roles.slice().sort(), mod + '/' + p.key + ' roles match the Command Bar'));
      });
    },
  },
  {
    name: 'no router or Command Bar page list types a role id (N-352 — lint-role-literals guard)',
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined') {
        _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
      }
      const found = lintRoleLiterals(ALL_SOURCES, Object.values(CONFIG.ROLE_IDS));
      _assertEqual(
        found.map(v => `${v.file}:${v.line}  ${v.text}`),
        [],
        'role id literals in router files / COMMAND_BAR_PAGES (use CONFIG.ROLE_IDS.*)'
      );
    },
  },
  {
    name: 'lint-role-literals control: flags router and Command Bar literals, ignores comments, keys and CONFIG.ROLE_IDS (N-352)',
    fn: function () {
      const roles = ['admin', 'leadership', 'talent_partner'];
      const lint = src => lintRoleLiterals(src, roles).map(v => `${v.file}:${v.line}`);
      _assertEqual(lint({ 'router.js': "const P = { a: { roles: ['admin'] } };\n" }), ['router.js:1'], 'single-quoted literal in a router');
      _assertEqual(lint({ 'cc-router.js': 'x();\nreturn role === "leadership";\n' }), ['cc-router.js:2'], 'double-quoted, correct line');
      _assertEqual(lint({ 'router.js': "// 'admin' was here\n/* 'leadership' */\nconst P = { roles: [CONFIG.ROLE_IDS.ADMIN] };\n" }), [], 'comments and CONFIG.ROLE_IDS are fine');
      const cfg = "x\n  COMMAND_BAR_PAGES: [\n    { key: 'leadership', module: 'admin', roles: ['admin', 'talent_partner'] },\n    { key: 'ok', roles: [_ROLE_IDS.ADMIN] },\n  ],\n  OTHER: ['admin'],\n";
      _assertEqual(lint({ 'config.js': cfg }), ['config.js:3', 'config.js:3'], 'only roles: [...] inside COMMAND_BAR_PAGES; key/module/OTHER ignored');
    },
  },
  // ── N-337: People photos load through Graph download URLs ────────────────
  {
    name: 'N-337 photoFileName — full URL, ?v= cache-bust, encoded and bare filenames, junk',
    fn: function () {
      _assertEqual(photoFileName('https://talentpoint.sharepoint.com/sites/SolutionsHubReporting/PeoplePhotos/person-1.png?v=1784901800'), 'person-1.png', 'full URL with ?v=');
      _assertEqual(photoFileName('https://talentpoint.sharepoint.com/sites/SolutionsHubReporting/PeoplePhotos/EM%201.png'), 'EM 1.png', 'encoded space in a full URL');
      _assertEqual(photoFileName('EM%201.png'), 'EM 1.png', 'encoded bare filename');
      _assertEqual(photoFileName('SWE 1.png'), 'SWE 1.png', 'bare filename with a space');
      _assertEqual(photoFileName('/person-2.jpg'), 'person-2.jpg', 'leading slash');
      _assertEqual(photoFileName('person-3.jpg#frag'), 'person-3.jpg', 'fragment');
      _assertEqual([photoFileName(''), photoFileName(null), photoFileName(undefined), photoFileName('   '), photoFileName('https://x.sharepoint.com/lib/'), photoFileName('https://x.sharepoint.com')],
        ['', '', '', '', '', ''], 'blank / unusable gives an empty string');
      _assertEqual(photoFileName('100%.png'), '100%.png', 'malformed % escape does not throw — kept raw');
    },
  },
  {
    name: 'N-337 buildPhotoUrlMap — keys by lower-cased name, skips folders and items with no download URL, tolerates junk input',
    fn: function () {
      const U = '@microsoft.graph.downloadUrl';
      const items = [
        { name: 'Person-1.PNG', file: {}, [U]: 'https://sp/a' },
        { name: 'sub', folder: {}, [U]: 'https://sp/folder' },
        { name: 'no-url.png', file: {} },
        { file: {}, [U]: 'https://sp/nameless' },
        null,
      ];
      const map = buildPhotoUrlMap(items);
      _assertEqual(Array.from(map.keys()), ['person-1.png'], 'only the usable file, lower-cased');
      _assertEqual(map.get('person-1.png'), 'https://sp/a', 'download URL kept');
      _assertEqual([buildPhotoUrlMap(undefined).size, buildPhotoUrlMap([]).size, buildPhotoUrlMap('x').size], [0, 0, 0], 'empty / junk input gives an empty Map');
    },
  },
  {
    name: 'N-337 photoMapFresh — true inside the TTL, false at or after it, with no build time, or if the clock went backwards',
    fn: function () {
      const ttl = CONFIG.PHOTO_URL_TTL_MS;
      _assertEqual(photoMapFresh(1000, 1000 + ttl - 1, ttl), true, 'just inside');
      _assertEqual(photoMapFresh(1000, 1000 + ttl, ttl), false, 'at the TTL');
      _assertEqual(photoMapFresh(null, 5000, ttl), false, 'never built');
      _assertEqual(photoMapFresh(5000, 1000, ttl), false, 'clock went backwards');
      _assertEqual(ttl > 0 && ttl < 60 * 60 * 1000, true, 'TTL stays below the ~1 h life of a download URL');
    },
  },
  {
    name: 'N-337 wiring — no PhotoUrl feeds an <img src>; the four consumers render data-photo and hydrate; upload clears the map; PDF export waits; people.css hides a src-less avatar',
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined') {
        _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
      }
      const srcFed = s => /<img[^>]*\ssrc=['"]\$\{[^}]*PhotoUrl/.test(s);
      // Positive control: the check must flag the two old markup shapes and pass the new one.
      _assertEqual(srcFed('`<img src="${escAttr(p.PhotoUrl)}" alt="">`'), true, 'control: tracker shape');
      _assertEqual(srcFed("`<img src='${escHtml(existingData.PhotoUrl)}' alt=''>`"), true, 'control: form shape');
      _assertEqual(srcFed('`<img data-photo="${escAttr(photoFileName(p.PhotoUrl))}" alt="">`'), false, 'control: new shape passes');
      const strip = f => _vendorStripJsComments(ALL_SOURCES[f]).join('\n');
      Object.keys(ALL_SOURCES).forEach(f => {
        _assertEqual(srcFed(strip(f)), false, f + ' must not put PhotoUrl in an <img src> (use data-photo + hydratePhotoImgs, N-337)');
      });
      ['org-chart.js', 'people-tracker.js', 'people-forms.js', 'os-admin.js'].forEach(f => {
        const s = strip(f);
        _assertEqual(/data-photo=/.test(s) && /photoFileName\(/.test(s), true, f + ' renders data-photo from photoFileName()');
        _assertEqual(/hydratePhotoImgs\(/.test(s), true, f + ' calls hydratePhotoImgs()');
      });
      const oc = strip('org-chart.js');
      _assertEqual(oc.indexOf('_ocPhotoSrc') === -1, true, 'org-chart.js: _ocPhotoSrc is gone');
      _assertEqual(/async function exportOrgChartPdf[\s\S]*?await _ocPhotosReady/.test(oc), true, 'exportOrgChartPdf waits for the photos');
      const up = strip('api-people.js').match(/async function uploadPeoplePhoto[\s\S]*?\n}/);
      _assertEqual(!!up && up[0].indexOf('_photoMapInvalidate()') !== -1, true, 'uploadPeoplePhoto clears the photo map');
      _assertEqual(/\.org-avatar--img:not\(\[src\]\)\s*\{\s*visibility:\s*hidden/.test(ALL_CSS['people.css']), true, 'people.css hides an org avatar that has no src yet');
    },
  },
  {
    name: 'N-375 orgSubtreePeopleCount — unique real people beneath a node',
    fn: function () {
      const P = (name, kids, extra) => Object.assign({ kind: 'person', _key: 'p:' + name, children: kids || [] }, extra);
      const bubble = (kids) => ({ kind: 'project', children: kids });
      const dup = P('ana');
      const csd = { kind: 'csd', _key: 'p:csd', children: [
        bubble([P('sdm1', [dup, P('bo')])]),
        bubble([P('sdm2', [P('ana'), P('tbh', [], { _placeholder: true })])]),
      ] };
      _assertEqual(orgSubtreePeopleCount(csd), 4, 'sdm1, sdm2, ana (once across two bubbles), bo — placeholder and the CSD itself excluded');
      const leader = { kind: 'leader', _key: 'l:x@mg.com', children: [csd, { kind: 'leader', _key: 'l:p:csd', children: [] },
        { kind: 'function', children: [P('ops')] }] };
      _assertEqual(orgSubtreePeopleCount(leader), 7, 'leader counts CSD, nested leader (own namespace), function-bubble staff');
      _assertEqual(orgSubtreePeopleCount(bubble([P('x'), P('x')])), 1, 'bubble walked, not counted; duplicate key once');
      _assertEqual(orgSubtreePeopleCount(P('leaf')), 0, 'leaf');
      _assertEqual(orgSubtreePeopleCount(null), 0, 'null');
      _assertEqual(orgSubtreePeopleCount({ kind: 'csd', _key: 'p:c', children: [P('only', [], { _placeholder: true })] }), 0, 'placeholders only');
    },
  },
  {
    name: 'N-375 org chart collapse wiring — config-driven, actions registered, collapsed ul hidden',
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
      _assertEqual(CONFIG.ORG_COLLAPSIBLE_KINDS, ['leader', 'csd', 'person'], 'collapsible kinds (bubbles excluded, D-1)');
      const oc = _vendorStripJsComments(ALL_SOURCES['org-chart.js']).join('\n');
      _assertEqual(/CONFIG\.ORG_COLLAPSIBLE_KINDS\.includes\(n\.kind\)/.test(oc), true, 'renderTreeHtml reads ORG_COLLAPSIBLE_KINDS');
      _assertEqual(/orgSubtreePeopleCount\(n\)/.test(oc), true, 'count comes from the shared people-logic.js function');
      const reg = oc.match(/registerActions\(\{[\s\S]*?\}\);/);
      ['ocToggleNode', 'ocToggleNodeKey', 'ocSetAllCollapsed'].forEach(a =>
        _assertEqual(!!reg && new RegExp('\\b' + a + '\\b').test(reg[0]), true, a + ' registered'));
      _assertEqual(/li\.org-collapsed\s*>\s*ul\s*\{\s*display:\s*none/.test(ALL_CSS['people.css']), true, 'people.css hides a collapsed node\'s child ul');
    },
  }
);

// ── N-402: External partners ───────────────────────────────────────────
ASSERTIONS.push(
  {
    name: 'N-402: isExternalStaff / isDeployablePerson / personRoleLabel / assignmentLevelLabel / isPayrollPerson',
    fn: function () {
      const E = CONFIG.STAFF_TYPE_EXTERNAL, I = CONFIG.STAFF_TYPE_INTERNAL, D = CONFIG.STAFF_TYPE_DEPLOYABLE;
      _assertEqual([CONFIG.STAFF_TYPES, E, CONFIG.EXTERNAL_LABEL], [['Deployable', 'Internal', 'External'], 'External', 'Partner'], 'config');
      _assertEqual(isExternalStaff({ StaffType: E }), true, 'People / Assignments / monthly row shape');
      _assertEqual([isExternalStaff({ StaffType: D }), isExternalStaff({ StaffType: I }), isExternalStaff({}), isExternalStaff(null)], [false, false, false, false], 'Deployable, Internal, blank, null');
      _assertEqual(isDeployablePerson({ StaffType: E, Level: '' }), false, 'external, blank Level');
      _assertEqual(isDeployablePerson({ StaffType: E, Level: 'TP' }), false, 'external wins over a stray Level');
      _assertEqual(isDeployablePerson({ StaffType: D, Level: 'TP' }), true, 'Deployable TP unchanged');
      _assertEqual(activeDeployableCount([{ StaffType: E, IsActive: true }, { Level: 'TP', IsActive: true }]), 1, 'an active External is not deployable headcount');
      _assertEqual(personRoleLabel({ StaffType: E }), 'Partner', 'person label');
      _assertEqual([assignmentLevelLabel({ StaffType: E, Level: '' }), assignmentLevelLabel({ Level: 'STP' }), assignmentLevelLabel({}), assignmentLevelLabel(null)],
        ['Partner', 'STP', '—', '—'], 'Assignments row label');
      _assertEqual([isPayrollPerson({ Location: 'UK', Level: 'TP' }), isPayrollPerson({ Location: 'UK', StaffType: I }), isPayrollPerson({ Location: 'UK', StaffType: E }),
        isPayrollPerson({ Location: 'Spain', Level: 'TP' }), isPayrollPerson(null)], [true, true, false, false, false], 'payroll population');
    },
  },
  {
    name: 'N-402: isSurveyEligibleEmployee leaves External partners out; an injected cfg without the constant changes nothing',
    fn: function () {
      const P = extra => Object.assign({ EmployeeName: 'X', IsActive: true, Level: '' }, extra);
      _assertEqual(isSurveyEligibleEmployee(P({ StaffType: CONFIG.STAFF_TYPE_EXTERNAL })), false, 'external excluded');
      _assertEqual(isSurveyEligibleEmployee(P({ Level: 'TP' })), true, 'Deployable TP counts');
      _assertEqual(isSurveyEligibleEmployee(P({ Level: 'CSD' })), false, 'CSD rule unchanged');
      const cfg = { SURVEY: { EXCLUDED_LEVELS: ['CSD'] } };
      _assertEqual(isSurveyEligibleEmployee(P({ Level: 'TP' }), cfg), true, 'cfg without STAFF_TYPE_EXTERNAL: a blank StaffType still counts');
      _assertEqual(isSurveyEligibleEmployee(P({ StaffType: 'External' }), Object.assign({ STAFF_TYPE_EXTERNAL: 'External' }, cfg)), false, 'injected cfg honoured');
    },
  },
  {
    name: 'N-402: payroll, Workforce Segmentation and Deployable Resources leave External partners out (source)',
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
      const pay = ALL_SOURCES['people-payroll.js'];
      _assertEqual((pay.match(/all\.filter\(isPayrollPerson\)/g) || []).length, 2, 'both payroll call sites use isPayrollPerson');
      _assertEqual(/Location\s*===\s*'UK'/.test(pay), false, 'no local UK filter left in people-payroll.js');
      const wf = ALL_SOURCES['people-logic.js'].match(/function workforceSegmentation\([\s\S]*?\n\}\n/);
      _assertEqual(!!wf && /!isExternalStaff\(p\)/.test(wf[0]), true, 'Workforce Segmentation excludes External (workforceSegmentation, N-466)');
      const dep = ALL_SOURCES['people-views-logic.js'].match(/const deployable = assignments\.filter[\s\S]*?\n  \}\);/);
      _assertEqual(!!dep && /if \(isExternalStaff\(a\)\) return false;/.test(dep[0]), true, 'Deployable Resources excludes External rows');
    },
  },
  {
    name: 'N-402: personUtilisation / utilisationBandRollup filter rows with countsForUtilisation, never isBillableLevel alone',
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
      const body = (src, name) => { const m = src.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n\\}\\n')); return m ? m[0] : ''; };
      const scan = src => ['personUtilisation', 'utilisationBandRollup'].filter(n => {
        const b = body(src, n);
        return !b || /isBillableLevel\(/.test(b) || !/countsForUtilisation\(/.test(b);
      });
      _assertEqual(scan(ALL_SOURCES['people-logic.js']), [], 'helpers that call isBillableLevel or lack countsForUtilisation');
      const bumped = ALL_SOURCES['people-logic.js'].replace('if (!countsForUtilisation(r) ||', 'if (!isBillableLevel(r.Level) || !countsForUtilisation(r) ||');
      _assertEqual(scan(bumped), ['personUtilisation'], 'mutation: an isBillableLevel call inside personUtilisation is flagged');
    },
  }
);
