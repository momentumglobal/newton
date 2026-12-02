// tests/assert-concurrency.js — N-571 (R4-9 / S-2): optimistic concurrency (eTag / If-Match) on Roles and
// WeeklyActivity. The pure parts: CONFIG.CONCURRENCY, rowETag / graphIsConflict (graph-client.js),
// roleETagAfterSync (api-headcount.js), the lint (tests/lint-etag-writes.js) and source guards on the call
// sites. The transport, optimisticWrite, the writers and the MCP commit need async + stubs:
// tests/concurrency-check.js. Spike results: newton-pipeline/specs/N-571-spike.md.
// Loads AFTER tests/assertions.js and pushes into ASSERTIONS.

ASSERTIONS.push(
  {
    name: 'N-571 AC1 CONFIG.CONCURRENCY: on, Roles + WeeklyActivity only, one message and Reload label',
    fn: function () {
      _assertEqual(CONFIG.CONCURRENCY.enabled, true, 'enabled');
      _assertEqual(CONFIG.CONCURRENCY.lists, ['Roles', 'WeeklyActivity'], 'opt-in lists (R4-D2)');
      _assertEqual(typeof CONFIG.CONCURRENCY.message === 'string' && /someone else/i.test(CONFIG.CONCURRENCY.message), true, 'message');
      _assertEqual(CONFIG.CONCURRENCY.reloadLabel, 'Reload', 'Reload label');
    },
  },
  {
    name: 'N-571 AC5 rowETag: @odata.etag (quoted or delta-unquoted), eTag, fields @odata.etag -> the quoted form; nothing -> null',
    fn: function () {
      const q = '"64bf58ac-d287-418b-984d-aacc05017410,2"';
      _assertEqual(rowETag({ '@odata.etag': q }), q, 'a projected / getItem row');
      _assertEqual(rowETag({ '@odata.etag': '64bf58ac-d287-418b-984d-aacc05017410,2' }), q, 'a delta row (spike R2/R3: no quotes)');
      _assertEqual(rowETag({ eTag: q }), q, 'a write response');
      _assertEqual(rowETag({ fields: { '@odata.etag': q } }), q, 'fields only');
      _assertEqual(rowETag({ '@odata.etag': q, eTag: '"other,9"' }), q, '@odata.etag wins');
      _assertEqual([rowETag(null), rowETag(undefined), rowETag({}), rowETag({ eTag: '  ' }), rowETag('x')], [null, null, null, null, null], 'none');
    },
  },
  {
    name: 'N-571 AC3 graphIsConflict: status 412 only (spike: resourceModified, both eTag forms, /fields too)',
    fn: function () {
      const e = (status, code) => Object.assign(new Error('x'), { status, graphCode: code });
      _assertEqual(graphIsConflict(e(412, 'resourceModified')), true, '412');
      _assertEqual(graphIsConflict(e(412, '')), true, '412 without a code');
      _assertEqual([graphIsConflict(e(400, 'invalidRequest')), graphIsConflict(e(409, 'resourceModified')), graphIsConflict(null), graphIsConflict(new Error('x'))], [false, false, false, false], 'anything else');
    },
  },
  {
    name: 'N-571 AC8 roleETagAfterSync: advances across Newton\'s own OpenDate sync only when the sync read the eTag the user holds',
    fn: function () {
      _roleSyncETags.clear();
      _assertEqual(roleETagAfterSync(5, '"a,3"'), '"a,3"', 'no sync: unchanged');
      _roleSyncETags.set('5', { from: '"a,3"', to: '"a,4"' });
      _assertEqual(roleETagAfterSync(5, '"a,3"'), '"a,4"', 'own sync on top of the held version: advanced');
      _assertEqual(roleETagAfterSync('5', 'a,3'), '"a,4"', 'held eTag unquoted: still matched');
      _assertEqual(roleETagAfterSync(5, '"a,2"'), '"a,2"', 'someone changed it before the sync: not advanced (conflicts)');
      _assertEqual(roleETagAfterSync(6, '"a,3"'), '"a,3"', 'another role');
      _assertEqual(roleETagAfterSync(5, null), null, 'nothing held');
      _roleSyncETags.clear();
    },
  },
  {
    name: 'N-571 AC17 lint-etag-writes: every Roles / WeeklyActivity update call site sends ifMatch, except the two system writes',
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined') _skip('ALL_SOURCES not available (browser harness)');
      const src = Object.assign({}, ALL_SOURCES, typeof MCP_SOURCES !== 'undefined' ? MCP_SOURCES : {});
      _assertEqual(lintETagWrites(src).map(v => `${v.file}:${v.line}  ${v.text}`), [], 'blind Roles / WeeklyActivity update');
    },
  },
  {
    name: 'N-571 AC17 lint-etag-writes control: flags a call without ifMatch; ignores definitions and comments; allowlist counts are exact',
    fn: function () {
      const lint = (s, allow) => lintETagWrites(s, allow || {}).map(v => `${v.file}:${v.line}`);
      _assertEqual(lint({ 'a.js': "await updateRoleWithHistory(id, { Stage: s });\n" }), ['a.js:1'], 'blind call flagged');
      _assertEqual(lint({ 'a.js': "await updateRoleWithHistory(id, { Stage: s }, { ifMatch: e });\n" }), [], 'ifMatch passes');
      _assertEqual(lint({ 'a.js': "await saveWeeklyRow({\n  existingId: x,\n  fields,\n  ifMatch: row.etag,\n});\n" }), [], 'multi-line call with ifMatch');
      _assertEqual(lint({ 'a.js': "x;\nawait updateItem('Roles', id, f);\n" }), ['a.js:2'], 'raw Roles update flagged');
      _assertEqual(lint({ 'a.js': "await updateItem('Placements', id, f);\n" }), [], 'other lists ignored');
      _assertEqual(lint({ 'a.js': "async function updateWeeklyActivity(id, fields, opts = {}) {}\n// updateWeeklyActivity(id, f)\n" }), [], 'definition and comment ignored');
      const allow = { 'a.js': { updateRoleWithHistory: { count: 1, reason: 'r' } } };
      _assertEqual(lint({ 'a.js': "updateRoleWithHistory(1, f);\n" }, allow), [], 'allowed blind call');
      _assertEqual(lint({ 'a.js': "updateRoleWithHistory(1, f);\nupdateRoleWithHistory(2, f);\n" }, allow), ['a.js:0'], 'a second blind call breaks the count');
      _assertEqual(lint({ 'a.js': "updateRoleWithHistory(1, f, { ifMatch: e });\n" }, allow), ['a.js:0'], 'an allowed blind call that went away must be removed from the allowlist');
    },
  },
  {
    name: 'N-571 source guards: diagnostics skips conflicts; optimisticWrite has a conflict branch before noRetry; every UI conflict path offers Reload',
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined') _skip('ALL_SOURCES not available (browser harness)');
      const d = ALL_SOURCES['diagnostics.js'];
      _assertEqual(/reason && reason\.conflict === true\) return;/.test(d) && /e\.error && e\.error\.conflict === true\) return;/.test(d), true, 'both window handlers skip a ConflictError (AC16)');
      const u = ALL_SOURCES['utils.js'];
      const ow = u.slice(u.indexOf('async function optimisticWrite('), u.indexOf('function safeFilename('));
      _assertEqual(ow.indexOf('err.conflict') > -1 && ow.indexOf('err.conflict') < ow.indexOf('err.noRetry'), true, 'conflict checked first');
      _assertEqual(/conflictToast\(err, onReload, toastFn\)/.test(ow), true, 'conflictToast with onReload');
      [['forms-role.js', 'showEditRoleForm(editId)'], ['forms-weekly.js', 'showEditActivityForm(editId)'], ['role-page.js', 'openRolePage(v.roleId)'],
       ['forms-placement.js', '_placementFollowUp(roleId, { closeOnly })'], ['bulk-activity.js', '_bulkReloadConflicts']].forEach(([f, reload]) =>
        _assertEqual(ALL_SOURCES[f].includes('conflictToast(') && ALL_SOURCES[f].includes(reload), true, f + ' conflict -> conflictToast with Reload = ' + reload));
      _assertEqual(/onReload: \(\) => renderRolesPage\(_rolesFilter\)/.test(ALL_SOURCES['pages.js']), true, 'Roles page Reload');
      _assertEqual(/CONFIG\.CONCURRENCY\.reloadLabel, onClick: \(\) => mobileNav\('stage-update', false\)/.test(ALL_SOURCES['mobile-pages.js']), true, 'mobile Reload re-renders the stage screen');
    },
  },
  {
    name: 'N-571 AC14 Newton for Claude: plans carry the previewed eTag; preflight refuses a moved eTag as stale; commit sends it and reports a 412 as changed',
    fn: function () {
      const mcp = typeof MCP_SOURCES !== 'undefined' ? MCP_SOURCES['newton-write-tools.js'] : '';
      if (!mcp) _skip('MCP_SOURCES not available (browser harness)');
      _assertEqual(/etag: existing\.row \? rowETag\(existing\.row\) : null/.test(mcp) && /etag: rowETag\(role\) \}/.test(mcp), true, 'both plans carry etag');
      _assertEqual((mcp.match(/if \(rowETag\((now\.row|role)\) !== (e|m)\.etag\) throw mcpWeeklyStale\(\);/g) || []).length, 2, 'both preflights compare it');
      _assertEqual((mcp.match(/\? MCP_CHANGED :/g) || []).length, 2, 'both commits report a ConflictError as changed since the preview');
    },
  }
);
