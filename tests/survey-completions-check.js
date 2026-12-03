// tests/survey-completions-check.js - N-580 (R4-6c / S-1): Node-side checks of the SurveyCompletions
// idempotency key: createSurveyCompletion and its clash mapping, the _submit order and retry in
// survey-app.js. Run by tests/run.js after
// tests/wa-keys-check.js, in the same totals and exit code. They need async and stubs, so the synchronous
// ASSERTIONS list cannot hold them; the pure parts are in tests/assert-survey-completions.js.
//
// Each check builds a fresh vm context holding the REAL js files behind stubbed Graph helpers. Nothing
// touches a network.
//
// run() resolves [{ name, ok, message }].
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const JS = path.join(ROOT, 'js');
const CLASH_MSG = 'One or more fields with unique constraints already has the provided value.';

function ok(cond, msg) { if (!cond) throw new Error(msg); }
function eq(a, b, msg) {
  const ja = JSON.stringify(a), jb = JSON.stringify(b);
  if (ja !== jb) throw new Error(`${msg}: expected ${jb}, got ${ja}`);
}
function clash() { return Object.assign(new Error(CLASH_MSG), { status: 400, graphCode: 'invalidRequest' }); }
function status(s, m) { return Object.assign(new Error(m || ('HTTP ' + s)), { status: s }); }
const tick = () => new Promise(r => setImmediate(r));

// opts: createThrows(f) -> Error|undefined for a SurveyCompletions create; deleteItem(id); updateItem(id, f);
// role; roleThrows; confirm; denied; rows; auditThrows.
function makeCtx(opts = {}) {
  const log = { created: [], updated: [], deleted: [], getItems: [], invalidated: [], diag: [], toasts: [], confirms: [], renders: [], loading: 0 };
  const sb = {
    console: { log() {}, warn() {}, error() {}, debug() {}, info() {} },
    navigator: { userAgent: 'test-agent' },
    event: { target: { id: 'btn' } },
    setTimeout, clearTimeout,
    getCurrentUser: () => ({ email: 'Chris@Example.com' }),
    getEffectiveRole: async () => { if (opts.roleThrows) throw new Error('lookup down'); return opts.role || 'admin'; },
    hasFullConfigPanel: role => role === 'admin',
    wasListDenied: () => !!opts.denied,
    toast: (m, o) => log.toasts.push({ m, type: o && o.type }),
    confirmModal: async o => { log.confirms.push(o); return opts.confirm !== false; },
    setButtonLoading: () => { log.loading++; },
    clearButtonLoading: () => {},
    renderOsAdminPage: async p => { log.renders.push(p); },
    act: n => ` data-act="${n}"`,
    registerActions: () => {},
    escHtml: s => String(s),
    debounce: fn => fn,
    emptyStateRow: () => '',
  };
  vm.createContext(sb);
  const load = f => vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), sb, { filename: f });
  ['config.js', 'graph-client.js', 'survey-logic.js', 'api-engagement.js'].forEach(load);
  Object.assign(sb, {
    wasListDenied: () => !!opts.denied,   // graph-client.js declares the real one: put the stub back
    _cacheInvalidate: l => log.invalidated.push(l),
    getItems: async (l, f, s) => { log.getItems.push([l, f, s]); return (opts.rows || []).map(r => Object.assign({}, r)); },
    createItem: async (l, f) => {
      const e = opts.createThrows && opts.createThrows(f, l);
      if (e) throw e;
      log.created.push([l, f]);
      return { id: String(100 + log.created.length), fields: Object.assign({}, f) };
    },
    updateItem: async (l, id, f) => {
      const e = opts.updateItem && opts.updateItem(String(id), f);
      if (e) throw e;
      log.updated.push([l, String(id), f]);
      return {};
    },
    deleteItem: async (l, id) => {
      const e = opts.deleteItem && opts.deleteItem(String(id));
      if (e) throw e;
      log.deleted.push([l, String(id)]);
      return null;
    },
    createDiagnostic: async f => { if (opts.auditThrows) throw new Error('403'); log.diag.push(f); return {}; },
  });
  sb.__log = log;
  return sb;
}

// survey-app.js behind a stub DOM. Two FreeText questions (ids q1, q2). Drives the real SurveyApp through
// the DOMContentLoaded handler, then answers and presses Submit.
// opts: createCompletion(f) -> Error|undefined; createResponse(f) -> Error|undefined.
function makeApp(opts = {}) {
  const log = { completions: [], responses: [], order: [], errors: [], listeners: {}, clearedDraft: 0 };
  const els = {};
  const el = id => (els[id] = els[id] || {
    id, style: {}, innerHTML: '', textContent: '', disabled: false,
    insertAdjacentHTML(pos, html) { log.errors.push(html); },
    querySelectorAll() { return []; },
  });
  const store = {};
  const sb = {
    console: { log() {}, warn() {}, error() {}, debug() {}, info() {} },
    document: { getElementById: el, querySelectorAll: () => [] },
    sessionStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; if (k.startsWith('newton_survey_draft')) log.clearedDraft++; } },
    window: { addEventListener: (ev, fn) => { log.listeners[ev] = fn; }, location: { href: '' } },
    crypto: { randomUUID: () => 'uuid-1' },
    lucide: { createIcons() {} },
    authReady: () => Promise.resolve(),
    isSignedIn: () => true,
    getCurrentUser: () => ({ email: 'Chris@Example.com' }),
    getEffectiveRole: async () => 'talent_partner',
    surveyCanAccess: () => true,
    getActiveSurveyRun: async () => ({ id: 12, Title: 'Run', TemplateID: 't1' }),
    hasCompletedSurvey: async () => false,
    getSurveyQuestions: async () => [{ id: 'q1', QuestionType: 'FreeText', QuestionText: 'One', IsRequired: false }, { id: 'q2', QuestionType: 'FreeText', QuestionText: 'Two', IsRequired: false }],
    createSurveyCompletion: async (runId, email) => {
      const e = opts.createCompletion && opts.createCompletion({ runId, email });
      log.order.push('c');
      log.completions.push({ runId, email, threw: !!e });
      if (e) throw e;
      return {};
    },
    createSurveyResponse: async f => {
      const e = opts.createResponse && opts.createResponse(f);
      log.order.push('r');
      log.responses.push({ q: f.QuestionID, uuid: f.RespondentUUID, threw: !!e });
      if (e) throw e;
      return {};
    },
    act: () => '', actOn: () => '', ACT_EL: 'el', ACT_VALUE: 'value',
    escHtml: s => String(s),
    registerActions: () => {},
  };
  vm.createContext(sb);
  const load = f => vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), sb, { filename: f });
  load('config.js');
  load('survey-logic.js');
  load('survey-app.js');
  sb.__log = log;
  sb.__els = els;
  sb.__app = vm.runInContext('SurveyApp', sb);
  return sb;
}

async function openAndFill(sb) {
  sb.__log.listeners.DOMContentLoaded();
  for (let i = 0; i < 6; i++) await tick();
  sb.__app.onFreeText('q1', 'a1');
  await sb.__app.next();
  sb.__app.onFreeText('q2', 'a2');
}
const submit = async sb => { await sb.__app.next(); for (let i = 0; i < 4; i++) await tick(); };
const thanks = sb => (sb.__els['survey-container'] || {}).innerHTML.includes('Thank you!');

async function run() {
  const results = [];
  async function check(name, fn) {
    try { await fn(); results.push({ name: 'N-580 ' + name, ok: true }); } catch (e) {
      results.push({ name: 'N-580 ' + name, ok: false, message: e && e.message ? e.message : String(e) });
    }
  }
  async function rejects(p) {
    try { await p; } catch (e) { return e; }
    throw new Error('expected a rejection');
  }

  // ── createSurveyCompletion ──────────────────────────────────────────
  await check('AC3 createSurveyCompletion sends RunID (string), lower-cased trimmed email and CompletionKey', async () => {
    const sb = makeCtx();
    await sb.createSurveyCompletion(12, ' Chris@Example.com ');
    eq(sb.__log.created, [['SurveyCompletions', { RunID: '12', RespondentEmail: 'chris@example.com', CompletionKey: '12|chris@example.com' }]], 'one create with the key');
  });

  await check('AC3 createSurveyCompletion: a blank run or email throws without a request', async () => {
    const sb = makeCtx();
    const e1 = await rejects(sb.createSurveyCompletion('', 'a@b.co'));
    const e2 = await rejects(sb.createSurveyCompletion(12, '  '));
    const e3 = await rejects(sb.createSurveyCompletion(12, undefined));
    ok(/required/.test(e1.message) && /required/.test(e2.message) && /required/.test(e3.message), 'the refusal message');
    eq(sb.__log.created.length, 0, 'no create');
  });

  await check('AC4 createSurveyCompletion: a unique clash drops the cache and rejects as alreadyCompleted (noRetry)', async () => {
    const sb = makeCtx({ createThrows: () => clash() });
    const e = await rejects(sb.createSurveyCompletion(12, 'a@b.co'));
    eq([e.alreadyCompleted, e.noRetry], [true, true], 'flags');
    eq(sb.__log.invalidated, ['SurveyCompletions'], 'cache dropped');
  });

  await check('AC4 createSurveyCompletion: any other error propagates unchanged (same object); a generic 400 is not a clash', async () => {
    const boom = status(500, 'boom');
    const sb = makeCtx({ createThrows: () => boom });
    eq((await rejects(sb.createSurveyCompletion(12, 'a@b.co'))) === boom, true, 'same object');
    eq(sb.__log.invalidated.length, 0, 'no cache drop on another error');
    const generic = Object.assign(new Error("Field 'X' is not recognized"), { status: 400, graphCode: 'invalidRequest' });
    const sb2 = makeCtx({ createThrows: () => generic });
    const e = await rejects(sb2.createSurveyCompletion(12, 'a@b.co'));
    eq([e === generic, !!e.alreadyCompleted], [true, false], 'generic 400 stays an error');
  });

  await check('AC9 a SurveyCompletions create is not retried by the transport (no keyedCreates entry)', async () => {
    const sb = makeCtx();
    eq(Object.keys(vm.runInContext('CONFIG.GRAPH_RETRY.keyedCreates', sb)), ['WeeklyActivity'], 'keyedCreates unchanged');
  });

  // ── _submit ─────────────────────────────────────────────────────────
  await check('AC5 _submit: the completion is created before any answer; both answers saved; draft cleared; confirmation shown', async () => {
    const sb = makeApp();
    await openAndFill(sb);
    await submit(sb);
    eq(sb.__log.completions, [{ runId: 12, email: 'Chris@Example.com', threw: false }], 'one completion');
    eq(sb.__log.responses.map(r => r.q).sort(), ['q1', 'q2'], 'both answers');
    eq(sb.__log.order, ['c', 'r', 'r'], 'completion first, then the answers');
    eq(thanks(sb), true, 'confirmation');
    eq(sb.__log.errors.length, 0, 'no error line');
    ok(sb.__log.clearedDraft > 0, 'draft cleared');
  });

  await check('AC6 _submit: already completed -> no answer written, draft cleared, confirmation shown, no error line', async () => {
    const sb = makeApp({ createCompletion: () => Object.assign(new Error('x'), { alreadyCompleted: true, noRetry: true }) });
    await openAndFill(sb);
    await submit(sb);
    eq(sb.__log.responses.length, 0, 'no createSurveyResponse');
    eq(thanks(sb), true, 'confirmation');
    eq(sb.__log.errors.length, 0, 'no error line');
    ok(sb.__log.clearedDraft > 0, 'draft cleared');
  });

  await check('AC7 _submit: a completion failure other than a clash writes no answers; error line; button re-enabled', async () => {
    const sb = makeApp({ createCompletion: () => status(500, 'boom') });
    await openAndFill(sb);
    await submit(sb);
    eq(sb.__log.responses.length, 0, 'no answers');
    eq(thanks(sb), false, 'no confirmation');
    eq(sb.__log.errors.length, 1, 'one error line');
    ok(/boom/.test(sb.__log.errors[0]), 'error text');
    eq([sb.__els['btn-next'].disabled, sb.__els['btn-next'].textContent], [false, 'Submit'], 'button back');
  });

  await check('AC8 _submit: partial failure -> retry creates no second completion and writes only the missing answer', async () => {
    let q2Fails = true;
    const sb = makeApp({ createResponse: f => (f.QuestionID === 'q2' && q2Fails ? status(503, 'busy') : undefined) });
    await openAndFill(sb);
    await submit(sb);
    eq(sb.__log.completions.length, 1, 'completion once');
    eq(sb.__log.responses.map(r => r.q + (r.threw ? '!' : '')).sort(), ['q1', 'q2!'], 'q1 saved, q2 failed');
    eq(thanks(sb), false, 'no confirmation yet');
    eq(sb.__log.errors.length, 1, 'error line shown');
    q2Fails = false;
    await submit(sb);
    eq(sb.__log.completions.length, 1, 'no second completion on retry');
    eq(sb.__log.responses.filter(r => r.q === 'q1').length, 1, 'q1 never rewritten');
    eq(sb.__log.responses.filter(r => r.q === 'q2' && !r.threw).length, 1, 'q2 written once, on the retry');
    eq(thanks(sb), true, 'confirmation after the retry');
  });

  await check('AC8 _submit: the same respondent UUID is used on the retry', async () => {
    let fail = true;
    const sb = makeApp({ createResponse: f => (f.QuestionID === 'q1' && fail ? status(503) : undefined) });
    await openAndFill(sb);
    await submit(sb);
    fail = false;
    await submit(sb);
    eq([...new Set(sb.__log.responses.map(r => r.uuid))], ['uuid-1'], 'one uuid');
    eq(thanks(sb), true, 'confirmation');
  });

  // ── Load order ──────────────────────────────────────────────────────
  await check('AC19 shells: survey-logic.js loads before api-engagement.js on survey.html; no other shell loads survey-logic or a key audit (N-580-retire: admin.html loads neither survey-logic nor api-engagement)', async () => {
    const src = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
    const idx = (html, name) => html.indexOf('src="js/' + name + '"');
    const survey = src('survey.html');
    ok(idx(survey, 'survey-logic.js') > -1 && idx(survey, 'survey-logic.js') < idx(survey, 'api-engagement.js'), 'survey.html order');
    ok(idx(survey, 'api-engagement.js') < idx(survey, 'survey-app.js'), 'survey.html: api before app');
    const others = fs.readdirSync(ROOT).filter(f => f.endsWith('.html') && f !== 'survey.html');
    eq(others.filter(f => /src="js\/(survey-key-audit|survey-logic)\.js"/.test(src(f))), [], 'no other shell loads them');
    ok(!/src="js\/api-engagement\.js"/.test(src('admin.html')), 'admin.html no longer loads api-engagement.js');
    const cfg = fs.readFileSync(path.join(JS, 'config.js'), 'utf8').replace(/\/\/.*$/gm, '');
    ok(!/survey-key-audit|survey-logic/.test(cfg), 'not in CONFIG.MCP.scripts');
  });

  return results;
}

module.exports = { run };
