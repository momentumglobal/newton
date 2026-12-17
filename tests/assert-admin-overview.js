// tests/assert-admin-overview.js — N-584 (ADM-2): Admin OS Overview. Pure checks on admin-overview-logic.js
// (flags + KPIs) and the shell / render wiring. Source scans skip in the browser runner.
// Loads AFTER tests/assertions.js and pushes into ASSERTIONS.

const _N584_NOW = Date.parse('2026-12-03T12:00:00Z');
// A fully clean input: every slot ran and nothing is wrong.
function _n584Clean() {
  const idx = {};
  CONFIG.INDEX_TARGETS.forEach(t => { (idx[t.list] = idx[t.list] || []).push({ name: t.column, indexed: true }); });
  const zero = { ok: true, checks: [{ key: 'a', label: 'A', count: 0 }] };
  return {
    lists: { ok: true, lists: ['Roles', 'Placements'], counts: [100, 200], deniedLists: [false, false], growth: { rows: [] },
      statusByList: idx, schemaResults: [{ list: 'Roles', checked: true, missing: [], unexpected: [] }] },
    quality: { ok: true, nullProjectOk: true, nullProjectCount: 0, nullWeekEndingOk: true, nullWeekEndingCount: 0,
      anomalies: { ok: true, result: { noActivity: [], spikes: [] }, partition: { open: [] } },
      headcountIntegrity: zero, projectTeamIntegrity: zero, onboardingPlans: zero,
      slaTargets: { ok: true, missing: [], rows: slaSeedPlan([]) } },   // the seeded defaults: no type missing
    people: { ok: true, ptColumns: { ok: true, missing: [] }, pdpIdentity: zero },
    system: { ok: true, diagList: [], graphMetrics: { ok: true, agg: { over: false, dupOver: false, pct429: 0, dupPct: 0 } } },
    access: { ok: true, assignments: [{ AssignedRole: 'admin', Active: true }, { AssignedRole: 'tp', Active: true }, { AssignedRole: 'tp', Active: false }], leadership: [{}] },
    homepage: { ok: true, announcement: '', effect: 'none' },
    retention: { ok: true, total: 10, eligible: 0 },
  };
}
function _n584Flags(d) { return adminOverviewFlags(d, _N584_NOW); }

ASSERTIONS.push(
  {
    name: 'N-584 AC10 adminOverviewFlags — all clean → no flags; every flag key has config copy',
    fn: function () {
      const d = _n584Clean();
      _assertEqual(_n584Flags(d), [], 'no flags');
      Object.values(CONFIG.ADMIN_OS.OVERVIEW.FLAGS).forEach(f => _assertEqual(CONFIG.ADMIN_OS.OVERVIEW.SEVERITY_ORDER.includes(f.severity) && f.label.length > 5, true, 'flag copy ' + f.label));
      Object.values(CONFIG.ADMIN_OS.OVERVIEW.FLAGS).filter(f => f.panel).forEach(f => {
        const sub = CONFIG.ADMIN_OS.PAGES.flatMap(p => p.subTabs).find(t => t.key === f.sub);
        _assertEqual(!!sub && (sub.panels || []).includes(f.panel), true, f.panel + ' lives on ' + f.sub);
      });
    },
  },
  {
    name: 'N-584 AC10 adminOverviewFlags — schema diff red, warning threshold amber, hard limit red, failed slot red',
    fn: function () {
      const seed = d => d;
      let d = seed(_n584Clean());
      d.lists.schemaResults[0].missing = ['Stage'];
      _assertEqual(_n584Flags(d).map(f => [f.key, f.severity, f.count]), [['schemaDrift', 'red', 1]], 'schema');
      d = seed(_n584Clean()); d.lists.counts = [CONFIG.LIST_ROW_COUNT_WARNING_THRESHOLD, CONFIG.ADMIN_OS.OVERVIEW.LIST_HARD_LIMIT];
      _assertEqual(_n584Flags(d).map(f => [f.key, f.severity, f.detail]), [['listOverLimit', 'red', 'Placements'], ['listNearLimit', 'amber', 'Roles']], 'thresholds');
      d = seed(_n584Clean()); d.system = { ok: false };
      const f = _n584Flags(d);
      _assertEqual([f.length, f[0].key, f[0].severity, f[0].detail], [1, 'checkFailed', 'red', 'System health'], 'a check that did not run is red, never clean (N-138)');
      d = seed(_n584Clean()); delete d.retention; d.access = { ok: false };
      _assertEqual(_n584Flags(d)[0].detail, 'Access, Diagnostics retention', 'failed slots fold into one row');
    },
  },
  {
    name: 'N-584 AC10 adminOverviewFlags — red before amber before info; counts match the panels',
    fn: function () {
      const d = _n584Clean();
      d.retention.eligible = 40;
      d.quality.anomalies.partition.open = [{}, {}];
      d.quality.headcountIntegrity = { ok: true, checks: [{ key: 'x', label: 'X', count: 2 }, { key: 'y', label: 'Y', count: 3 }] };
      d.system.diagList = [{ lastSeen: '2026-12-02T10:00:00Z' }, { lastSeen: '2026-10-01T10:00:00Z' }];
      d.quality.nullProjectCount = 4;
      _assertEqual(_n584Flags(d).map(f => [f.key, f.count]), [['headcountIntegrity', 5], ['waIntegrity', 4], ['anomalies', 2], ['recentErrors', 1], ['diagPurge', 40]], 'order + counts');
    },
  },
  {
    name: 'N-584 AC10 adminOverviewKpis — active users exclude inactive; failed slot is null; quality chips',
    fn: function () {
      const d = _n584Clean();
      const k = adminOverviewKpis(d, _N584_NOW);
      _assertEqual([k.access.active, k.access.inactive, k.access.byRole.tp, k.access.leadership], [2, 1, 1, 1], 'access');
      _assertEqual([k.lists.top.map(t => t.list), k.lists.nearest], [['Placements', 'Roles'], null], 'lists');
      _assertEqual([k.quality.clean, k.quality.chips.length, k.quality.anomalies], [6, 6, 0], 'quality');
      d.access = { ok: false }; d.people = { ok: false };
      const k2 = adminOverviewKpis(d, _N584_NOW);
      _assertEqual([k2.access, k2.quality.chips.find(c => c.name === 'People identity').n], [null, null], 'failed slots');
    },
  },
  {
    name: 'N-584 AC1/AC3/AC6 shell + wiring — scripts after os-admin.js, Overview renders through renderOsAdminPage, flag sets the highlight',
    fn: function () {
      if (typeof ALL_HTML === 'undefined' || typeof ALL_SOURCES === 'undefined') _skip('Needs filesystem access.');
      const h = ALL_HTML['admin.html'];
      const at = f => h.indexOf('src="js/' + f + '"');
      _assertEqual(at('os-admin.js') < at('admin-overview-logic.js') && at('admin-overview-logic.js') < at('admin-overview.js') && at('admin-overview.js') < at('command-bar.js'), true, 'load order');
      const os = ALL_SOURCES['os-admin.js'], ov = ALL_SOURCES['admin-overview.js'];
      _assertEqual(/sub === 'overview'\)\s+content = await buildOverviewTab\(\)/.test(os) && /_adminApplyHighlight\(main\)/.test(os), true, 'render branch + highlight');
      _assertEqual(/_adminHighlightPanel = panel/.test(ov) && /switchTab\(sub\)/.test(ov), true, 'ovOpenFlag');
      const hr = ALL_SOURCES['health-reads.js'];   // N-608: _OV_READS and the slot rule moved out; the page keeps the parallel run and the paint
      _assertEqual(['_dhFetchLists(o)', '_dhFetchQuality()', '_dhFetchPeople()', '_dhFetchSystem()'].every(c => hr.indexOf(c) > -1) && /Promise\.all\(keys\.map\(k => healthReadSlot\(k\)/.test(ov) && ov.indexOf('_OV_READS = {') === -1, true, 'all four fetches, in parallel');
      _assertEqual([/#[0-9a-fA-F]{3,6}\b/.test(ov + ALL_SOURCES['admin-overview-logic.js']), /style=/.test(ov)], [false, false], 'no hex, no inline style');
    },
  }
);
