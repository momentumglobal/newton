// tests/assert-wa-keys.js — N-568 (R4-6 / S-1): the WeeklyActivity idempotency key. The pure parts:
// graphIsUniqueClash (graph-client.js), the key rules (weekly-activity-logic.js), the one-off audit
// rules (wa-key-audit.js), CONFIG and the write lints. The writers, the form / mobile refusals, the
// optimisticWrite change and the Data Health card need async and stubs: tests/wa-keys-check.js.
// Loads AFTER tests/assertions.js and pushes into ASSERTIONS.

function _n568Row(id, roleId, tp, day, extra) {
  return Object.assign({ id: String(id), RoleIDLookupId: roleId, TalentPartner: tp, WeekEndingDate: day ? day + 'T12:00:00Z' : null }, extra || {});
}

ASSERTIONS.push(
  {
    name: 'N-568 AC1 graphIsUniqueClash: 400 + invalidRequest + the unique-constraints message (spike, 1 Dec 2026); any one differing is not a clash',
    fn: function () {
      const msg = 'One or more fields with unique constraints already has the provided value.';
      const e = (status, code, message) => Object.assign(new Error(message), { status, graphCode: code });
      _assertEqual(graphIsUniqueClash(e(400, 'invalidRequest', msg)), true, 'the measured clash');
      _assertEqual(graphIsUniqueClash(e(400, 'invalidRequest', "Field 'ActivityKey' is not recognized")), false, 'generic 400 invalidRequest');
      _assertEqual(graphIsUniqueClash(e(409, 'invalidRequest', msg)), false, 'other status');
      _assertEqual(graphIsUniqueClash(e(400, 'nameAlreadyExists', msg)), false, 'other code');
      _assertEqual([graphIsUniqueClash(null), graphIsUniqueClash(undefined), graphIsUniqueClash(new Error(msg))], [false, false, false], 'no error / no status');
    },
  },
  {
    name: 'N-568 AC2 weeklyActivityKey / weeklyActivityKeyForRow: role|lower-case trimmed email|stored day; any blank part -> null',
    fn: function () {
      _assertEqual(weeklyActivityKey(45, ' A@B.co ', '2026-11-22'), '45|a@b.co|2026-11-22', 'the key');
      _assertEqual(weeklyActivityKey('45', 'a@b.co', '2026-11-22T12:00:00Z'), '45|a@b.co|2026-11-22', 'stored datetime -> its day');
      _assertEqual([weeklyActivityKey(0, 'a@b.co', '2026-11-22'), weeklyActivityKey(null, 'a@b.co', '2026-11-22'), weeklyActivityKey(45, '  ', '2026-11-22'),
        weeklyActivityKey(45, undefined, '2026-11-22'), weeklyActivityKey(45, 'a@b.co', null), weeklyActivityKey(45, 'a@b.co', 'not a date')],
        [null, null, null, null, null, null], 'blank parts');
      _assertEqual(weeklyActivityKeyForRow(_n568Row(1, 45, 'A@b.co', '2026-11-22')), '45|a@b.co|2026-11-22', 'a stored row');
      _assertEqual(weeklyActivityKeyForRow({ id: '1', RoleID: 45, TalentPartner: 'a@b.co', WeekEndingDate: '2026-11-22T12:00:00Z' }), '45|a@b.co|2026-11-22', 'RoleID fallback');
      _assertEqual(WEEKLY_KEY_SEP, '|', 'one separator constant');
    },
  },
  {
    name: 'N-568 AC3 weeklyFields carries ActivityKey (last, omitted when null); weeklyEditFields carries none; weeklyWithKey recomputes and never sends a blank',
    fn: function () {
      const f = weeklyFields({ projectId: '5', roleId: '7', tpEmail: 'A@b.co', weekEnding: '2026-11-22', counts: {}, now: 'T' });
      _assertEqual(f.ActivityKey, '7|a@b.co|2026-11-22', 'create body key');
      _assertEqual(Object.keys(f)[Object.keys(f).length - 1], 'ActivityKey', 'last key');
      _assertEqual('ActivityKey' in weeklyEditFields({ Outreach: 1 }, 'T'), false, 'edit body: none');
      _assertEqual(weeklyWithKey({ RoleIDLookupId: 7, TalentPartner: 'a@b.co', WeekEndingDate: '2026-11-22T12:00:00Z', ActivityKey: 'stale' }).ActivityKey, '7|a@b.co|2026-11-22', 'caller value replaced');
      _assertEqual('ActivityKey' in weeklyWithKey({ RoleIDLookupId: 7, ActivityKey: 'x' }), false, 'no key -> left out');
      const src = { RoleIDLookupId: 7, TalentPartner: 'a@b.co', WeekEndingDate: '2026-11-22' };
      weeklyWithKey(src);
      _assertEqual('ActivityKey' in src, false, 'input not mutated');
    },
  },
  {
    name: 'N-568 weeklyFindByKey / weeklyKeyFieldsIn / weeklyCountsOnly / weeklyDuplicateError',
    fn: function () {
      const rows = [_n568Row(1, 7, 'a@b.co', '2026-11-22'), _n568Row(2, 7, 'A@B.CO', '2026-11-22'), _n568Row(3, 8, 'a@b.co', '2026-11-22')];
      _assertEqual(weeklyFindByKey(rows, '7|a@b.co|2026-11-22').id, '1', 'first match');
      _assertEqual(weeklyFindByKey(rows, '7|a@b.co|2026-11-22', 1).id, '2', 'ignoreId skips the edited row; email case ignored');
      _assertEqual(weeklyFindByKey(rows, '7|a@b.co|2026-11-29'), null, 'no match');
      _assertEqual(weeklyFindByKey(rows, null), null, 'no key');
      _assertEqual([weeklyKeyFieldsIn({ Outreach: 1 }), weeklyKeyFieldsIn({ RoleIDLookupId: 1, TalentPartner: undefined, WeekEndingDate: 'x' }), weeklyKeyFieldsIn({ TalentPartner: 'a' }), weeklyKeyFieldsIn(null)],
        ['none', 'all', 'partial', 'none'], 'key field shapes');
      const body = weeklyFields({ projectId: 5, roleId: 7, tpEmail: 'a@b.co', weekEnding: '2026-11-22', counts: { Outreach: 3, Interview2Plus: 2 }, now: 'T' });
      body.Source = 'claude';
      _assertEqual(Object.keys(weeklyCountsOnly(body)).sort(), WEEKLY_COUNT_FIELDS.map(x => x.writeKey).concat(['Source', 'SubmittedAt']).sort(), 'counts + SubmittedAt + Source only');
      _assertEqual(weeklyCountsOnly(body).InterviewTwoPlus, 2, 'write names');
      const e = weeklyDuplicateError(12);
      _assertEqual([e.message, e.duplicate, e.noRetry, e.existingId], [WEEKLY_DUPLICATE_MESSAGE, true, true, 12], 'duplicate error');
      _assertEqual(weeklyDuplicateError().existingId, null, 'no id');
    },
  },
  {
    name: 'N-568 AC11 CONFIG: ActivityKey in MCP writeLists.WeeklyActivity.create (not update); WeeklyActivity / ActivityKey in INDEX_TARGETS; not in the default projection',
    fn: function () {
      const w = CONFIG.MCP.writeLists.WeeklyActivity;
      _assertEqual(w.create.indexOf('ActivityKey') !== -1, true, 'create ceiling');
      _assertEqual(w.update.indexOf('ActivityKey') === -1, true, 'Claude edits never move a row, so never write the key');
      _assertEqual(CONFIG.INDEX_TARGETS.some(t => t.list === 'WeeklyActivity' && t.column === 'ActivityKey'), true, 'index target');
      _assertEqual(CONFIG.LIST_FIELDS.WeeklyActivity.indexOf('ActivityKey'), -1, 'projection and delta baseline unchanged');
    },
  },
  {
    name: 'N-568 AC12 wakAudit: totals, keyed / missing / wrong / unkeyable, off-Sunday, groups by key (email case ignored), ids ascending, fixes',
    fn: function () {
      const rows = [
        _n568Row(10, 7, 'a@b.co', '2026-11-22', { ActivityKey: '7|a@b.co|2026-11-22' }),
        _n568Row(9, 7, 'A@B.co', '2026-11-22'),
        _n568Row(3, 8, 'a@b.co', '2026-11-22', { ActivityKey: 'old' }),
        _n568Row(4, 8, '', '2026-11-22'),
        _n568Row(5, 9, 'a@b.co', '2026-11-21'),
        null,
      ];
      const a = wakAudit(rows);
      _assertEqual([a.total, a.keyed, a.missing, a.wrong, a.unkeyable, a.offSunday], [5, 1, ['9', '5'], ['3'], ['4'], 1], 'counts');
      _assertEqual(a.groups.map(g => [g.key, g.ids]), [['7|a@b.co|2026-11-22', ['9', '10']]], 'one group, ids ascending numerically');
      _assertEqual(a.groupRows, 2, 'rows in groups');
      _assertEqual(a.fixes, [{ id: '9', key: '7|a@b.co|2026-11-22' }, { id: '3', key: '8|a@b.co|2026-11-22' }, { id: '5', key: '9|a@b.co|2026-11-21' }], 'fixes = missing + wrong with their keys');
      _assertEqual(wakAudit([]).total, 0, 'empty');
    },
  },
  {
    name: 'N-568 AC13 wakMergePlan: keep the lowest numeric id, sum all nine counts under write names (blank -> 0), latest SubmittedAt, project mismatch',
    fn: function () {
      const g = { key: 'k', rows: [
        _n568Row(10, 7, 'a@b.co', '2026-11-22', { ProjectIDLookupId: 5, Outreach: 3, Interview2Plus: 1, Hires: '', SubmittedAt: '2026-11-23T09:00:00Z' }),
        _n568Row(9, 7, 'a@b.co', '2026-11-22', { ProjectIDLookupId: 5, Outreach: 2, Interview2Plus: 2, Hires: 1, SubmittedAt: '2026-11-24T09:00:00Z' }),
        _n568Row(11, 7, 'a@b.co', '2026-11-22', { ProjectIDLookupId: 6, Outreach: 'x' }),
      ] };
      const p = wakMergePlan(g);
      _assertEqual([p.keepId, p.deleteIds], ['9', ['10', '11']], 'keep 9, not 10 (numeric order)');
      _assertEqual([p.sums.Outreach, p.sums.InterviewTwoPlus, p.sums.Hires, p.sums.Offers], [5, 3, 1, 0], 'sums by write name');
      _assertEqual(Object.keys(p.sums).sort(), WEEKLY_COUNT_FIELDS.map(f => f.writeKey).sort(), 'all nine');
      _assertEqual(p.submittedAt, '2026-11-24T09:00:00Z', 'latest SubmittedAt');
      _assertEqual(p.projectMismatch, true, 'project differs');
      _assertEqual(wakMergePlan({ key: 'k', rows: g.rows.slice(0, 2) }).projectMismatch, false, 'same project');
    },
  },
  {
    name: 'N-568 AC14 wakBackfillPlan: blocked while duplicate groups exist; otherwise exactly the fixes; unkeyable rows never included',
    fn: function () {
      const dup = wakAudit([_n568Row(1, 7, 'a@b.co', '2026-11-22'), _n568Row(2, 7, 'a@b.co', '2026-11-22')]);
      _assertEqual(wakBackfillPlan(dup), { blocked: true, items: [] }, 'blocked');
      const a = wakAudit([_n568Row(1, 7, 'a@b.co', '2026-11-22'), _n568Row(2, 8, '', '2026-11-22')]);
      _assertEqual(wakBackfillPlan(a), { blocked: false, items: [{ id: '1', key: '7|a@b.co|2026-11-22' }] }, 'the one keyable row');
      _assertEqual(wakBackfillPlan(null), { blocked: false, items: [] }, 'no audit yet');
    },
  },
  {
    name: 'N-568 AC17 lint-weeklyactivity-writes: raw WeeklyActivity updates only in api.js (1) and api-weekly.js (2); ActivityKey named only in its own files',
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js.');
      _assertEqual(lintWeeklyActivityUpdates(ALL_SOURCES).map(v => `${v.file}:${v.line}  ${v.text}`), [], 'raw WeeklyActivity updates (use updateWeeklyActivity)');
      _assertEqual(lintActivityKeyToken(ALL_SOURCES).map(v => `${v.file}:${v.line}  ${v.text}`), [], 'ActivityKey outside its own files');
      _assertEqual(lintWeeklyActivityCreates(ALL_SOURCES), [], 'creates still only in api.js');
      _assertEqual(countWeeklyActivityCreates(ALL_SOURCES['api.js']), 1, 'the one create');
    },
  },
  {
    name: 'N-568 lint controls: updates outside the allowed files are flagged per line; a wrong count in an allowed file is flagged; the token lint names file and line',
    fn: function () {
      const up = src => lintWeeklyActivityUpdates(src).map(v => `${v.file}:${v.line}`);
      _assertEqual(up({ 'pages.js': "x();\nupdateItem('WeeklyActivity', 1, f);\nupdateItem(\"WeeklyActivity\", 2, g);\nupdateItem('Roles', 1, f);\n" }), ['pages.js:2', 'pages.js:3'], 'raw updates flagged');
      _assertEqual(up({ 'api.js': "updateItem('WeeklyActivity', 1, f);\n", 'api-weekly.js': "updateItem(`WeeklyActivity`, 1, f);\nupdateItem('WeeklyActivity', 2, f);\n" }), [], 'allowed counts');
      _assertEqual(up({ 'api.js': "updateItem('WeeklyActivity', 1, f);\nupdateItem('WeeklyActivity', 2, f);\n", 'api-weekly.js': "updateItem('WeeklyActivity', 2, f);\nupdateItem('WeeklyActivity', 2, f);\n" }), ['api.js:0'], 'api.js has one too many');
      _assertEqual(up({ 'pages.js': 'updateWeeklyActivity(1, f);\n' }), [], 'the wrapper is fine');
      _assertEqual(lintActivityKeyToken({ 'pages.js': 'a\nf.ActivityKey = k;\n', 'api.js': 'ActivityKey' }).map(v => `${v.file}:${v.line}`), ['pages.js:2'], 'token lint');
    },
  },
  {
    name: 'N-568 source guards: the form and mobile check for an existing week before they write; the Claude commit refuses on a clash; the form edits through updateWeeklyActivity',
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js.');
      const body = (src, sig) => { const i = src.indexOf(sig); return i < 0 ? '' : src.slice(i, src.indexOf('\n}\n', i)); };
      const form = body(ALL_SOURCES['forms-weekly.js'], 'async function submitWeeklyForm(');
      _assertEqual(form.indexOf('_weeklyExistingFor(') > -1 && form.indexOf('_weeklyExistingFor(') < form.indexOf('updateWeeklyActivity(') && form.indexOf('_weeklyExistingFor(') < form.indexOf('optimisticWrite('), true, 'form: pre-check before both writes');
      _assertEqual(/updateItem\(/.test(form), false, 'form: no raw update');
      const mob = body(ALL_SOURCES['mobile-pages.js'], 'async function mobileSubmitActivity(');
      _assertEqual(mob.indexOf('mobileWeekAlreadyLogged(') > -1 && mob.indexOf('mobileWeekAlreadyLogged(') < mob.indexOf('optimisticWrite('), true, 'mobile: pre-check before optimisticWrite (whose apply closes the sheet)');
      const mcp = typeof MCP_SOURCES !== 'undefined' ? MCP_SOURCES['newton-write-tools.js'] : '';
      _assertEqual(/onClash: 'refuse'/.test(mcp) && /err2\.duplicate \? MCP_WEEKLY_CLASH/.test(mcp), true, 'Claude commit refuses a clash with its own reason');
      _assertEqual(ALL_SOURCES['bulk-activity.js'].includes('saveWeeklyRow({ existingId: row.existingId, fields })'), true, 'bulk grid keeps the default (update) on a clash');
    },
  }
);
