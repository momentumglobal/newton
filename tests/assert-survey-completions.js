// tests/assert-survey-completions.js — N-580 (R4-6c / S-1): the SurveyCompletions idempotency key. The pure
// parts: the key rules (survey-logic.js), CONFIG and the source guards. The writer and the _submit order need
// async and stubs: tests/survey-completions-check.js.
// Loads AFTER tests/assertions.js and pushes into ASSERTIONS.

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
      const allowed = ['survey-logic.js', 'api-engagement.js', 'config.js'];
      const stray = [];
      Object.keys(ALL_SOURCES).forEach(f => {
        if (allowed.indexOf(f) > -1) return;
        strip(ALL_SOURCES[f]).split('\n').forEach((line, i) => { if (line.indexOf('CompletionKey') > -1) stray.push(f + ':' + (i + 1)); });
      });
      _assertEqual(stray, [], 'CompletionKey outside its own files');
      const app = strip(ALL_SOURCES['survey-app.js']);
      _assertEqual(/(^|[^\w$.])(getItems|getItem|createItem|updateItem|deleteItem)\s*\(/.test(app), false, 'survey-app.js: no direct Graph CRUD (sessionStorage.getItem is a method call, not Graph)');
      _assertEqual(app.indexOf('createSurveyCompletion(') > -1 && app.indexOf('createSurveyCompletion(') < app.indexOf('createSurveyResponse('), true, 'completion is written before any answer');
    },
  }
);
