// tests/assert-survey-completions.js — N-580 (R4-6c / S-1): the SurveyCompletions idempotency key. The pure
// parts: the key rules (survey-logic.js), the one-off audit / merge / backfill rules (survey-key-audit.js),
// CONFIG and the source guards. The writers, the _submit order and the Data Health card need async and
// stubs: tests/survey-completions-check.js.
// Loads AFTER tests/assertions.js and pushes into ASSERTIONS.

function _n580Row(id, runId, email, key) {
  return { id: String(id), RunID: runId == null ? '' : String(runId), RespondentEmail: email, CompletionKey: key || '' };
}

ASSERTIONS.push(
  {
    name: 'N-580 AC1 surveyCompletionKey / surveyCompletionKeyForRow: runId|lower-case trimmed email; any blank part -> null',
    fn: function () {
      _assertEqual(surveyCompletionKey(12, ' A@B.co '), '12|a@b.co', 'the key (number run id)');
      _assertEqual(surveyCompletionKey('12', 'a@b.co'), '12|a@b.co', 'the key (string run id)');
      _assertEqual([surveyCompletionKey('', 'a@b.co'), surveyCompletionKey(null, 'a@b.co'), surveyCompletionKey(undefined, 'a@b.co'),
        surveyCompletionKey(12, ''), surveyCompletionKey(12, '   '), surveyCompletionKey(12, null), surveyCompletionKey(12, undefined)],
        [null, null, null, null, null, null, null], 'blank parts');
      _assertEqual(surveyCompletionKeyForRow({ RunID: '12', RespondentEmail: 'A@B.co' }), '12|a@b.co', 'a stored row');
      _assertEqual([surveyCompletionKeyForRow({ RunID: '12' }), surveyCompletionKeyForRow(null)], [null, null], 'incomplete / no row');
      _assertEqual(SURVEY_KEY_SEP, '|', 'one separator constant');
    },
  },
  {
    name: 'N-580 AC2 surveyAlreadyCompletedError flags alreadyCompleted + noRetry; surveyPendingQuestions keeps order and skips saved ids',
    fn: function () {
      const e = surveyAlreadyCompletedError();
      _assertEqual([e instanceof Error, e.alreadyCompleted, e.noRetry, e.message], [true, true, true, SURVEY_ALREADY_DONE_MESSAGE], 'error');
      const qs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
      _assertEqual(surveyPendingQuestions(qs, new Set()).map(q => q.id), ['a', 'b', 'c'], 'nothing saved: all');
      _assertEqual(surveyPendingQuestions(qs, new Set(['b'])).map(q => q.id), ['a', 'c'], 'one saved');
      _assertEqual(surveyPendingQuestions(qs, new Set(['a', 'b', 'c'])), [], 'all saved: none');
      _assertEqual([surveyPendingQuestions(null, new Set()), surveyPendingQuestions(qs, null).length], [[], 3], 'defensive inputs');
    },
  },
  {
    name: 'N-580 AC9/AC10 CONFIG: SurveyCompletions is not a keyed-create retry list; INDEX_TARGETS lists SurveyCompletions / CompletionKey',
    fn: function () {
      _assertEqual('SurveyCompletions' in CONFIG.GRAPH_RETRY.keyedCreates, false, 'no keyedCreates entry (Chris, 2 Dec 2026)');
      _assertEqual(CONFIG.INDEX_TARGETS.some(t => t.list === 'SurveyCompletions' && t.column === 'CompletionKey'), true, 'index target');
    },
  },
  {
    name: 'N-580 AC11 skAudit: counts total / keyed / missing / wrong / unkeyable; groups by lower-cased key; ids ascending numeric; a lone row is no group',
    fn: function () {
      const rows = [
        _n580Row(10, 7, 'a@b.co', '7|a@b.co'),          // keyed, in a group with 9 and 11
        _n580Row(9, 7, ' A@B.CO ', ''),                  // missing; same key after lower-case + trim
        _n580Row(11, 7, 'a@b.co', '7|a@b.co'),           // keyed
        _n580Row(12, 7, 'c@d.co', '7|c@d.co'),           // keyed, alone
        _n580Row(13, 8, 'a@b.co', ''),                   // missing, alone
        _n580Row(14, 8, 'e@f.co', 'old|key'),            // wrong
        _n580Row(15, '', 'g@h.co', ''),                  // unkeyable: no run
        _n580Row(16, 8, '', ''),                         // unkeyable: no email
      ];
      const a = skAudit(rows);
      _assertEqual([a.total, a.keyed, a.missing, a.wrong, a.unkeyable], [8, 3, ['9', '13'], ['14'], ['15', '16']], 'counts');
      _assertEqual(a.groups, [{ key: '7|a@b.co', runId: '7', ids: ['9', '10', '11'] }], 'one group, ids 9 before 10 (numeric)');
      _assertEqual(a.groupRows, 3, 'rows in groups');
      _assertEqual(a.fixes, [{ id: '9', key: '7|a@b.co' }, { id: '13', key: '8|a@b.co' }, { id: '14', key: '8|e@f.co' }], 'missing + wrong carry the computed key');
      _assertEqual(skAudit([]).total, 0, 'empty');
      _assertEqual(skAudit(null).groups, [], 'defensive');
      _assertEqual(skAudit([_n580Row(100, 1, 'a@b.co'), _n580Row(99, 1, 'A@b.co')]).groups[0].ids, ['99', '100'], 'ids sorted numerically, not as text');
    },
  },
  {
    name: 'N-580 AC12 skMergePlan: keeps the lowest numeric id, deletes the rest, carries the key',
    fn: function () {
      _assertEqual(skMergePlan({ key: '7|a@b.co', runId: '7', ids: ['10', '9', '11'] }), { key: '7|a@b.co', keepId: '9', deleteIds: ['10', '11'] }, "'9' < '10'");
      _assertEqual(skMergePlan({ key: 'k', ids: ['3', '4'] }).deleteIds, ['4'], 'a pair');
    },
  },
  {
    name: 'N-580 AC13 skBackfillPlan: blocked while a group exists; otherwise the missing + wrong rows with their keys; unkeyable never written',
    fn: function () {
      const dup = skAudit([_n580Row(1, 7, 'a@b.co'), _n580Row(2, 7, 'a@b.co')]);
      _assertEqual(skBackfillPlan(dup).blocked, true, 'duplicates block the backfill');
      const clean = skAudit([_n580Row(1, 7, 'a@b.co'), _n580Row(2, 7, 'c@d.co', '7|c@d.co'), _n580Row(3, '', 'x@y.co'), _n580Row(4, 7, 'e@f.co', 'bad')]);
      const p = skBackfillPlan(clean);
      _assertEqual(p.blocked, false, 'not blocked');
      _assertEqual(p.items, [{ id: '1', key: '7|a@b.co' }, { id: '4', key: '7|e@f.co' }], 'keys for missing + wrong only');
      _assertEqual(skBackfillPlan(null), { blocked: false, items: [] }, 'defensive');
    },
  },
  {
    name: 'N-580 AC17 source guards: one SurveyCompletions create, only in api-engagement.js; CompletionKey only in its own files; survey-app.js has no direct Graph call',
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js.');
      const strip = t => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      const creates = [];
      Object.keys(ALL_SOURCES).forEach(f => {
        const n = (strip(ALL_SOURCES[f]).match(/createItem\(\s*['"`]SurveyCompletions['"`]/g) || []).length;
        if (n) creates.push(f + ':' + n);
      });
      _assertEqual(creates, ['api-engagement.js:1'], 'createItem(SurveyCompletions) only in api-engagement.js, exactly once');
      const allowed = ['survey-logic.js', 'api-engagement.js', 'survey-key-audit.js', 'os-admin.js', 'config.js'];
      const stray = [];
      Object.keys(ALL_SOURCES).forEach(f => {
        if (allowed.indexOf(f) > -1) return;
        strip(ALL_SOURCES[f]).split('\n').forEach((line, i) => { if (line.indexOf('CompletionKey') > -1) stray.push(f + ':' + (i + 1)); });
      });
      _assertEqual(stray, [], 'CompletionKey outside its own files');
      const app = strip(ALL_SOURCES['survey-app.js']);
      _assertEqual(/(^|[^\w$.])(getItems|getItem|createItem|updateItem|deleteItem)\s*\(/.test(app), false, 'survey-app.js: no direct Graph CRUD (sessionStorage.getItem is a method call, not Graph)');
      _assertEqual(app.indexOf('createSurveyCompletion(') > -1 && app.indexOf('createSurveyCompletion(') < app.indexOf('createSurveyResponse('), true, 'completion is written before any answer');
      const os = strip(ALL_SOURCES['os-admin.js']);
      const card = os.slice(os.indexOf('function _dhRenderSurveyKeysHtml'), os.indexOf('// N-302a / N-302e: delegated actions'));
      _assertEqual(/RespondentEmail|\.key\b|\.CompletionKey/.test(card), false, 'the Data Health card never shows an email or a key');
    },
  }
);
