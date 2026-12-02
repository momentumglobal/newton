// tests/assert-headcount-keys.js — N-579 (R4-6b / S-1): the RoleHeadcount idempotency key. The pure parts:
// the key rules and the clash error (headcount.js), the permanent integrity check, the one-off audit /
// renumber / backfill rules (headcount-key-audit.js), CONFIG and the source guards. The writers and the
// Data Health card need async and stubs: tests/headcount-keys-check.js.
// Loads AFTER tests/assertions.js and pushes into ASSERTIONS.

function _n579Row(id, roleId, seq, key) {
  return { id: String(id), RoleID: roleId, Sequence: seq, HeadcountKey: key || '' };
}

ASSERTIONS.push(
  {
    name: 'N-579 AC1 headcountKey / headcountKeyForRow: roleId|sequence as positive integers; anything else -> null',
    fn: function () {
      _assertEqual([headcountKey(12, 3), headcountKey('12', '3'), headcountKey(12, '3.0')], ['12|3', '12|3', '12|3'], 'the key');
      _assertEqual([headcountKey(12, 0), headcountKey(0, 3), headcountKey('', 3), headcountKey(12, null), headcountKey(12, 2.5),
        headcountKey(undefined, 1), headcountKey(-1, 1), headcountKey('abc', 1)], [null, null, null, null, null, null, null, null], 'invalid parts');
      _assertEqual(headcountKeyForRow({ RoleID: 12, Sequence: 3 }), '12|3', 'a stored row');
      _assertEqual([headcountKeyForRow({ RoleID: 12 }), headcountKeyForRow(null)], [null, null], 'incomplete / no row');
      _assertEqual(HEADCOUNT_KEY_SEP, '|', 'one separator constant');
    },
  },
  {
    name: 'N-579 AC2 headcountNumberClashError: the constant message, headcountNumberClash + noRetry',
    fn: function () {
      const e = headcountNumberClashError();
      _assertEqual([e instanceof Error, e.message, e.headcountNumberClash, e.noRetry], [true, HEADCOUNT_NUMBER_CLASH_MESSAGE, true, true], 'error');
    },
  },
  {
    name: 'N-579 AC8/AC9 CONFIG: RoleHeadcount is not a keyed-create retry list; HeadcountKey projected and an index target; keyClashAttempts 3',
    fn: function () {
      _assertEqual('RoleHeadcount' in CONFIG.GRAPH_RETRY.keyedCreates, false, 'no keyedCreates entry (Chris, 2 Dec 2026)');
      _assertEqual(CONFIG.LIST_FIELDS.RoleHeadcount.includes('HeadcountKey'), true, 'projection');
      _assertEqual(CONFIG.INDEX_TARGETS.some(t => t.list === 'RoleHeadcount' && t.column === 'HeadcountKey'), true, 'index target');
      _assertEqual(CONFIG.HEADCOUNT.keyClashAttempts, 3, 'attempts');
    },
  },
  {
    name: 'N-579 AC10 checkHeadcountIntegrity headcountSequenceClash: after headcountMultiplePlacements; one per clash; ascending ids; lone and unkeyable rows ignored',
    fn: function () {
      const keys = checkHeadcountIntegrity({}).map(c => c.key);
      _assertEqual(keys.indexOf('headcountSequenceClash'), keys.indexOf('headcountMultiplePlacements') + 1, 'position');
      const find = d => checkHeadcountIntegrity(d).find(c => c.key === 'headcountSequenceClash');
      const roles = [{ id: '1', RoleTitle: 'Dev', Location: 'Lisbon', Stage: 'Sourcing', ProjectIDLookupId: 5 }];
      const hc = [
        { id: '10', RoleID: 1, ProjectID: 5, Sequence: 2, Status: 'Open' },
        { id: '9', RoleID: '1', ProjectID: 5, Sequence: '2', Status: 'Open' },
        { id: '11', RoleID: 1, ProjectID: 5, Sequence: 3, Status: 'Open' },
        { id: '30', RoleID: 7, ProjectID: 5, Sequence: 1, Status: 'Open' },
        { id: '31', RoleID: 7, ProjectID: 5, Sequence: 1, Status: 'Cancelled' },
        { id: '40', RoleID: 1, ProjectID: 5, Sequence: '', Status: 'Open' },
        { id: '41', RoleID: 1, ProjectID: 5, Sequence: '', Status: 'Open' },
      ];
      const c = find({ roles, headcount: hc, placements: [] });
      _assertEqual(c.count, 2, 'two clashes (unkeyable blanks ignored)');
      _assertEqual(c.sample, ['Dev (Lisbon) · Headcount 2: ids 9, 10', 'Role 7 · Headcount 1: ids 30, 31'], 'labels, role order, ascending ids, gone role');
      _assertEqual(find({ roles, headcount: hc.slice(2, 4), placements: [] }).count, 0, 'no clash');
    },
  },
  {
    name: 'N-579 AC11 hkAudit: counts total / keyed / missing / wrong / unkeyable; groups by role + sequence; ids ascending numeric; a lone row is no group',
    fn: function () {
      const rows = [
        _n579Row(10, 7, 2, '7|2'),     // keyed, in a group with 9
        _n579Row(9, '7', '2', ''),     // missing; same key
        _n579Row(11, 7, 3, '7|3'),     // keyed, alone
        _n579Row(12, 8, 1, ''),        // missing, alone
        _n579Row(13, 8, 2, 'old'),     // wrong
        _n579Row(14, '', 1, ''),       // unkeyable: no role
        _n579Row(15, 8, null, ''),     // unkeyable: no sequence
        _n579Row(4, 3, 1, ''), _n579Row(5, 3, 1, ''),   // second group, lower role id
      ];
      const a = hkAudit(rows);
      _assertEqual([a.total, a.keyed, a.missing, a.wrong, a.unkeyable], [9, 2, ['9', '12', '4', '5'], ['13'], ['14', '15']], 'counts');
      _assertEqual(a.groups, [{ key: '3|1', roleId: 3, sequence: 1, ids: ['4', '5'] }, { key: '7|2', roleId: 7, sequence: 2, ids: ['9', '10'] }], 'groups by role then sequence');
      _assertEqual(a.groupRows, 4, 'rows in groups');
      _assertEqual(a.fixes.map(f => [f.id, f.key]), [['9', '7|2'], ['12', '8|1'], ['13', '8|2'], ['4', '3|1'], ['5', '3|1']], 'missing + wrong carry the computed key');
      _assertEqual([hkAudit([]).total, hkAudit(null).groups], [0, []], 'empty / defensive');
      _assertEqual(hkAudit([_n579Row(100, 1, 1), _n579Row(99, 1, 1)]).groups[0].ids, ['99', '100'], 'numeric sort, not text');
    },
  },
  {
    name: 'N-579 AC12 hkRenumberPlan: lowest id keeps; others get distinct numbers above the role max, ascending by id; two groups / 3-row group never collide',
    fn: function () {
      const rows = [
        _n579Row(1, 7, 1), _n579Row(2, 7, 1), _n579Row(3, 7, 1),   // 3-row group on seq 1
        _n579Row(4, 7, 2), _n579Row(6, 7, 2),                     // second group on the same role
        _n579Row(5, 7, 5),                                        // role max = 5
        _n579Row(20, 9, 1), _n579Row(21, 9, 2),                   // no clash on role 9
      ];
      const plan = hkRenumberPlan(rows);
      _assertEqual(plan, [
        { id: '2', roleId: 7, from: 1, to: 6, key: '7|6' },
        { id: '3', roleId: 7, from: 1, to: 7, key: '7|7' },
        { id: '6', roleId: 7, from: 2, to: 8, key: '7|8' },
      ], 'moves');
      _assertEqual(hkRenumberPlan(rows, hkAudit(rows)), plan, 'same with a given audit');
      _assertEqual(hkRenumberPlan([_n579Row(1, 7, 1), _n579Row(2, 7, 2)]), [], 'no clash -> no moves');
      _assertEqual(hkRenumberPlan(null), [], 'defensive');
    },
  },
  {
    name: 'N-579 AC13 hkBackfillPlan: blocked while a clash exists; otherwise the missing + wrong rows with their keys; unkeyable never written',
    fn: function () {
      _assertEqual(hkBackfillPlan(hkAudit([_n579Row(1, 7, 1), _n579Row(2, 7, 1)])).blocked, true, 'clashes block the backfill');
      const p = hkBackfillPlan(hkAudit([_n579Row(1, 7, 1), _n579Row(2, 7, 2, '7|2'), _n579Row(3, '', 1), _n579Row(4, 7, 3, 'bad')]));
      _assertEqual(p, { blocked: false, items: [{ id: '1', key: '7|1' }, { id: '4', key: '7|3' }] }, 'keys for missing + wrong only');
      _assertEqual(hkBackfillPlan(null), { blocked: false, items: [] }, 'defensive');
    },
  },
  {
    name: 'N-579 AC17 source guards: one RoleHeadcount create, only in api-headcount.js; HeadcountKey only in its own files',
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js.');
      const strip = t => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      const creates = [];
      Object.keys(ALL_SOURCES).forEach(f => {
        const n = (strip(ALL_SOURCES[f]).match(/createItem\(\s*['"`]RoleHeadcount['"`]/g) || []).length;
        if (n) creates.push(f + ':' + n);
      });
      _assertEqual(creates, ['api-headcount.js:1'], 'createItem(RoleHeadcount) only in api-headcount.js, exactly once');
      // api-admin.js: the token is inside the one-off audit writer's name (writeHeadcountKeyAudit, retired with it).
      const allowed = ['headcount.js', 'api-headcount.js', 'headcount-key-audit.js', 'os-admin.js', 'config.js', 'api-admin.js'];
      const stray = [];
      Object.keys(ALL_SOURCES).forEach(f => {
        if (allowed.indexOf(f) > -1) return;
        strip(ALL_SOURCES[f]).split('\n').forEach((line, i) => { if (line.indexOf('HeadcountKey') > -1) stray.push(f + ':' + (i + 1)); });
      });
      _assertEqual(stray, [], 'HeadcountKey outside its own files');
    },
  }
);
