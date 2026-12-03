// tests/assert-headcount-keys.js — N-579 (R4-6b / S-1): the RoleHeadcount idempotency key. The pure parts:
// the key rules and the clash error (headcount.js), the permanent integrity check, CONFIG and the source
// guards. The create / clash writers need async and stubs: tests/headcount-keys-check.js.
// Loads AFTER tests/assertions.js and pushes into ASSERTIONS.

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
      const allowed = ['headcount.js', 'api-headcount.js', 'config.js'];
      const stray = [];
      Object.keys(ALL_SOURCES).forEach(f => {
        if (allowed.indexOf(f) > -1) return;
        strip(ALL_SOURCES[f]).split('\n').forEach((line, i) => { if (line.indexOf('HeadcountKey') > -1) stray.push(f + ':' + (i + 1)); });
      });
      _assertEqual(stray, [], 'HeadcountKey outside its own files');
    },
  }
);
