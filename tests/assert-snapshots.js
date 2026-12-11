// tests/assert-snapshots.js — N-086.1: the pure rules of the weekly Snapshots row (js/snapshots-logic.js) and the
// "one implementation" source guards. The worker, its Graph shim and the workflow are tests/snapshot-worker-check.js
// (Node-side, counted in run.js). Loads AFTER tests/assertions.js and pushes into ASSERTIONS.

function _n086Role(id, projectId, stage, extra) {
  return Object.assign({ id: id, ProjectIDLookupId: projectId, Stage: stage, Title: 'R' + id, OpenDate: '2026-10-01T12:00:00Z' }, extra || {});
}

ASSERTIONS.push(
  {
    name: 'N-086.1 AC2 lastCompletedWeekEnding — the Sunday on or before the UTC date; Monday writes the week just gone',
    fn: function () {
      const at = (y, m, d, h) => lastCompletedWeekEnding(Date.UTC(y, m - 1, d, h || 0, 0, 0));
      _assertEqual(at(2026, 12, 14, 8), '2026-12-13', 'Monday 14 Dec 08:00Z');
      _assertEqual(at(2026, 12, 14, 9), '2026-12-13', 'Monday 14 Dec 09:00Z (GMT run)');
      _assertEqual(at(2026, 12, 13, 23), '2026-12-13', 'a Sunday is itself');
      _assertEqual(at(2026, 12, 12, 12), '2026-12-06', 'Saturday');
      _assertEqual(at(2026, 6, 15, 8), '2026-06-14', 'Monday in BST (08:00Z = 09:00 London)');
      _assertEqual(at(2026, 3, 30, 8), '2026-03-29', 'Monday after the clocks go forward (29 Mar 2026)');
      _assertEqual(at(2026, 10, 26, 9), '2026-10-25', 'Monday after the clocks go back (25 Oct 2026)');
      _assertEqual(at(2027, 1, 4, 9), '2027-01-03', 'across a year boundary');
      _assertEqual(at(2024, 3, 4, 9), '2024-03-03', 'across a leap day (2024)');
    },
  },
  {
    name: 'N-086.1 AC2 lastCompletedWeekEnding — independent of the process timezone (UTC getters only)',
    fn: function () {
      // The same instant gives the same answer whatever TZ the runner uses (run.js is exercised in three zones).
      const t = Date.UTC(2026, 11, 14, 0, 30, 0);   // 00:30Z Monday: still Sunday evening in New York
      _assertEqual(lastCompletedWeekEnding(t), '2026-12-13', '00:30Z Monday');
      const t2 = Date.UTC(2026, 11, 13, 23, 30, 0); // 23:30Z Sunday: already Monday in Tokyo / Auckland
      _assertEqual(lastCompletedWeekEnding(t2), '2026-12-13', '23:30Z Sunday');
    },
  },
  {
    name: 'N-086.1 AC3 snapshotWeekWindow — weekStart is six days before the Sunday, across month, year and DST boundaries',
    fn: function () {
      _assertEqual(snapshotWeekWindow('2026-12-13'), { weekEnding: '2026-12-13', weekStart: '2026-12-07' }, 'ordinary week');
      _assertEqual(snapshotWeekWindow('2027-01-03').weekStart, '2026-12-28', 'year boundary');
      _assertEqual(snapshotWeekWindow('2026-03-29').weekStart, '2026-03-23', 'the Sunday the clocks go forward');
      _assertEqual(snapshotWeekWindow('2026-11-01').weekStart, '2026-10-26', 'month boundary, after the clocks go back');
    },
  },
  {
    name: 'N-086.1 AC9 isValidWeekEnding — a real Sunday as YYYY-MM-DD only',
    fn: function () {
      _assertEqual(['2026-12-13', '2026-12-06', '2027-01-03'].map(isValidWeekEnding), [true, true, true], 'Sundays');
      _assertEqual(['2026-12-14', '2026-12-12', '2026-02-30', '2026-13-01', '2026-12-13T00:00:00Z', 'last week', '', null, undefined, 20261213].map(isValidWeekEnding),
        [false, false, false, false, false, false, false, false, false, false], 'not Sundays / not days / not strings');
    },
  },
  {
    name: 'N-086.1 findSnapshotRow — matches on project and week (day-safe); a different week or project does not match',
    fn: function () {
      const rows = [
        { id: '1', ProjectIDLookupId: 101, WeekEndingDate: '2026-12-13T00:00:00Z' },
        { id: '2', ProjectIDLookupId: 101, WeekEndingDate: '2026-12-06T00:00:00Z' },
        { id: '3', ProjectIDLookupId: 102, WeekEndingDate: '2026-12-13T00:00:00Z' },
        { id: '4', ProjectIDLookupId: 101, WeekEndingDate: null },
      ];
      _assertEqual(findSnapshotRow(rows, '101', '2026-12-13').id, '1', 'project 101, 13 Dec');
      _assertEqual(findSnapshotRow(rows, 102, '2026-12-13').id, '3', 'project 102, numeric id');
      _assertEqual(findSnapshotRow(rows, '102', '2026-12-06'), undefined, 'no row for 102 on 6 Dec');
      _assertEqual(findSnapshotRow(null, '101', '2026-12-13'), undefined, 'no rows');
    },
  },
  {
    name: 'N-086.1 AC4 snapshotRowForProject — the Snapshots row for one project: metrics come from computeSnapshotMetrics; Utilisation null; week-windowed activity and placements',
    fn: function () {
      const p = { id: 101, CustomerName: 'Acme Bank' };
      const roles = [_n086Role(1, 101, 'Interview 1'), _n086Role(2, 101, 'Sourcing'), _n086Role(3, 101, 'Closed'), _n086Role(4, 999, 'Sourcing')];
      const wk = '2026-12-13', start = '2026-12-07';
      const act = [
        { RoleIDLookupId: 1, ProjectIDLookupId: 101, WeekEndingDate: '2026-12-13T12:00:00Z', Outreach: 10, Screened: 2 },   // in the week
        { RoleIDLookupId: 1, ProjectIDLookupId: 101, WeekEndingDate: '2026-12-06T12:00:00Z', Outreach: 99, Screened: 9 },   // an earlier week
        { RoleIDLookupId: 4, ProjectIDLookupId: 999, WeekEndingDate: '2026-12-13T12:00:00Z', Outreach: 500 },               // another project
      ];
      const pls = [
        { RoleIDLookupId: 3, OfferAcceptedDate: '2026-12-09T12:00:00Z' },   // in the window, this project
        { RoleIDLookupId: 3, OfferAcceptedDate: '2026-12-01T12:00:00Z' },   // before the window
        { RoleIDLookupId: 4, OfferAcceptedDate: '2026-12-09T12:00:00Z' },   // another project
      ];
      const data = { allRoles: roles, allActivity: act, allPlacements: pls, allHeadcount: [], stageHistory: {}, fillMap: new Map() };
      const f = snapshotRowForProject(p, wk, start, data, '2026-12-14T08:00:00.000Z');
      const direct = computeSnapshotMetrics(roles.filter(r => r.ProjectIDLookupId === 101), [act[0]], [pls[0]],
        act.filter(a => a.RoleIDLookupId !== 4), {}, { headcount: [], fillMap: new Map() });
      _assertEqual(Object.keys(f), ['Title', 'ProjectIDLookupId', 'WeekEndingDate', 'OpenRoles', 'RolesByStage', 'AvgDaysOpen', 'PlacementsInPeriod', 'ActivityTotals', 'FlaggedCount', 'Utilisation', 'CreatedAt'], 'the 11 columns, in order');
      _assertEqual(f.Title, 'Acme Bank — wk ending 2026-12-13', 'Title');
      _assertEqual(f.ProjectIDLookupId, 101, 'numeric project id');
      _assertEqual(f.Utilisation, null, 'Utilisation stays null (N-114)');
      _assertEqual(f.CreatedAt, '2026-12-14T08:00:00.000Z', 'CreatedAt is the passed instant');
      _assertEqual([f.OpenRoles, f.RolesByStage, f.AvgDaysOpen, f.PlacementsInPeriod, f.ActivityTotals, f.FlaggedCount],
        [direct.openRoles, JSON.stringify(direct.rolesByStage), direct.avgDaysOpen, direct.placementsInPeriod, JSON.stringify(direct.activityTotals), direct.flaggedCount],
        'every metric equals computeSnapshotMetrics over the project\'s own data');
      _assertEqual(f.PlacementsInPeriod, 1, 'only the in-window placement of this project');
      _assertEqual(Object.prototype.hasOwnProperty.call(JSON.parse(f.RolesByStage), 'Closed'), false, 'terminal stage excluded from RolesByStage (N-111)');
      _assertEqual(snapshotRowForProject({ id: 7 }, wk, start, data, 'x').Title, 'Project 7 — wk ending 2026-12-13', 'no customer name falls back to the id');
    },
  },
  {
    name: 'N-086.1 AC1 source guards: writeSnapshotsNow is only the button (no metrics, filters, reads or writes); the shared writer owns them',
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined') _skip('ALL_SOURCES not available (browser harness)');
      const a = ALL_SOURCES['admin.js'];
      const i = a.indexOf('async function writeSnapshotsNow(');
      const body = a.slice(i, a.indexOf('registerActions({', i));
      _assertEqual(i > -1, true, 'writeSnapshotsNow still exists in admin.js');
      _assertEqual(/writeSnapshotsForWeek\(getWeekEnding\(\)/.test(body), true, 'calls writeSnapshotsForWeek with the current week');
      ['computeSnapshotMetrics', 'isKpiExcludedProject', 'createItem', 'updateItem', 'getItems', 'getAllRoles', 'getWeeklyActivity', 'getPlacements', 'spDateIn', 'groupStageHistoryByRole']
        .forEach(t => _assertEqual(body.includes(t), false, 'writeSnapshotsNow must not contain ' + t));
      const w = ALL_SOURCES['api-snapshots.js'];
      _assertEqual(/snapshotRowForProject\(/.test(w) && /isKpiExcludedProject\(/.test(w) && /createItem\('Snapshots'/.test(w) && /updateItem\('Snapshots'/.test(w), true, 'api-snapshots.js owns the reads, the exclusion and the upsert');
    },
  },
  {
    name: 'N-086.1 AC11 one definition: computeSnapshotMetrics is called from snapshots-logic.js only (outside analytics.js); no copy of the open-role rule in the worker or workflow',
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined') _skip('ALL_SOURCES not available (browser harness)');
      const callers = Object.keys(ALL_SOURCES).filter(f => f !== 'analytics.js' && /\bcomputeSnapshotMetrics\s*\(/.test(ALL_SOURCES[f]));
      _assertEqual(callers, ['snapshots-logic.js'], 'the only caller outside analytics.js');
      if (typeof REPO_FILES !== 'undefined' && REPO_FILES.snapshotWorker !== undefined) {
        _assertEqual(REPO_FILES.snapshotWorker.length > 0, true, 'tools/snapshot-worker.js exists');
        const w = REPO_FILES.snapshotWorker;
        _assertEqual(/ACTIVE_STAGES|computeSnapshotMetrics|isRoleFlagged|RolesByStage/.test(w.replace(/^\s*\/\/.*$/gm, '')), false, 'the worker holds no metric or stage logic');
      }
      // N-605: the shared core and the reminder worker hold no metric, stage or reminder logic either.
      const bare = s => s.replace(/^\s*\/\/.*$/gm, '');
      if (typeof REPO_FILES !== 'undefined' && REPO_FILES.workerCore !== undefined) {
        _assertEqual(REPO_FILES.workerCore.length > 0, true, 'tools/worker-core.js exists');
        _assertEqual(/ACTIVE_STAGES|computeSnapshotMetrics|isRoleFlagged|RolesByStage|activityReminder|ROLE_STAGES/.test(bare(REPO_FILES.workerCore)), false, 'the shared core holds no metric, stage or reminder logic');
      }
      if (typeof REPO_FILES !== 'undefined' && REPO_FILES.reminderWorker !== undefined) {
        _assertEqual(REPO_FILES.reminderWorker.length > 0, true, 'tools/reminder-worker.js exists');
        const r = bare(REPO_FILES.reminderWorker);
        _assertEqual(/ACTIVE_STAGES|ROLE_STAGES|activityReminderPlan|activityReminderBody|activityReminderStages|activityReminderKey|computeSnapshotMetrics|isRoleFlagged|TalentPartner|\.Stage\b|You have/.test(r), false, 'the reminder worker holds no stage, plan, key or row-text logic');
      }
      _assertEqual(/N-086\.1/.test(ALL_SOURCES['analytics.js']), true, 'the analytics.js CONTRACT note names N-086.1');
    },
  },
  {
    name: 'N-614 skipExisting: an opt on writeSnapshotsForWeek (true only, off by default); the worker sets it for scheduled runs only; the Admin button never passes it',
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined') _skip('ALL_SOURCES not available (browser harness)');
      const w = ALL_SOURCES['api-snapshots.js'];
      _assertEqual(/opts\.skipExisting === true/.test(w), true, 'the writer acts on opts.skipExisting === true only');
      const a = ALL_SOURCES['admin.js'];
      const i = a.indexOf('async function writeSnapshotsNow(');
      _assertEqual(a.slice(i, a.indexOf('registerActions({', i)).includes('skipExisting'), false, 'the Admin button does not pass skipExisting');
      if (typeof REPO_FILES !== 'undefined' && REPO_FILES.snapshotWorker !== undefined) {
        const s = REPO_FILES.snapshotWorker;
        _assertEqual(/GITHUB_EVENT_NAME[^\n]*'schedule'/.test(s) && /skipExisting: __skip/.test(s), true, 'the worker derives skipExisting from the scheduled event');
      }
    },
  },
);
