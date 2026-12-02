// tests/survey-completions-check.js - N-580 (R4-6c / S-1): Node-side checks of the SurveyCompletions
// idempotency key: createSurveyCompletion and its clash mapping, the _submit order and retry in
// survey-app.js, the one-off merge / backfill writers, and the Data Health card. Run by tests/run.js after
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
  ['config.js', 'graph-client.js', 'diag-retention.js', 'survey-logic.js', 'survey-key-audit.js', 'api-admin.js', 'api-engagement.js'].forEach(load);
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

  // ── one-off writers ─────────────────────────────────────────────────
  await check('getSurveyCompletionAuditRows: cache cleared first, then one plain read of SurveyCompletions', async () => {
    const sb = makeCtx({ rows: [{ id: '1', RunID: '12', RespondentEmail: 'a@b.co' }] });
    const rows = await sb.getSurveyCompletionAuditRows();
    eq(sb.__log.invalidated, ['SurveyCompletions'], 'cache cleared');
    eq(sb.__log.getItems.map(g => g[0]), ['SurveyCompletions'], 'one read');
    eq(rows.length, 1, 'rows returned');
  });

  await check('AC14 mergeSurveyDuplicateGroups: deletes only the non-keep ids; a 404 counts as deleted; a failure does not stop the other groups', async () => {
    const sb = makeCtx({ deleteItem: id => (id === '11' ? status(404) : id === '21' ? status(500, 'boom') : undefined) });
    const r = await sb.mergeSurveyDuplicateGroups([{ keepId: '9', deleteIds: ['10', '11'] }, { keepId: '20', deleteIds: ['21', '22'] }]);
    eq(sb.__log.deleted.map(d => d[1]).sort(), ['10', '22'], 'successful deletes logged; 11 was a 404; 21 failed');
    eq(sb.__log.deleted.some(d => d[1] === '9' || d[1] === '20'), false, 'a kept row is never deleted');
    eq([r.groups, r.deleted, r.failed, r.leftover, r.firstError], [2, 3, 1, ['21'], 'boom'], 'result');
    eq(sb.__log.updated.length, 0, 'the kept rows are not edited');
  });

  await check('AC15 writeSurveyCompletionKeys: PATCH CompletionKey only, in chunks; a clash counts as failed and is not retried', async () => {
    const items = Array.from({ length: 25 }, (_, i) => ({ id: String(i + 1), key: '12|u' + (i + 1) + '@b.co' }));
    const sb = makeCtx({ updateItem: id => (id === '5' ? clash() : undefined) });
    const r = await sb.writeSurveyCompletionKeys(items);
    eq([r.written, r.failed, r.aborted], [24, 1, false], 'result');
    eq(sb.__log.updated.length, 24, 'no retry of the clash');
    ok(sb.__log.updated.every(u => u[0] === 'SurveyCompletions' && Object.keys(u[2]).join() === 'CompletionKey'), 'body is CompletionKey only');
    ok(/unique constraints/.test(r.firstError), 'first error kept');
  });

  await check('AC15 writeSurveyCompletionKeys: a chunk where every write fails aborts the run', async () => {
    const items = Array.from({ length: 35 }, (_, i) => ({ id: String(i + 1), key: 'k' + i }));
    const sb = makeCtx({ updateItem: id => (Number(id) > 10 ? status(403, 'Access denied') : undefined) });
    const r = await sb.writeSurveyCompletionKeys(items);
    eq([r.written, r.failed, r.aborted, r.firstError], [10, 10, true, 'Access denied'], 'result');
    eq(sb.__log.updated.length, 10, 'no later chunk tried');
  });

  await check('checkSurveyKeyToolAllowed: Admin passes; another role and a thrown lookup fail closed', async () => {
    eq((await makeCtx({ role: 'admin' }).checkSurveyKeyToolAllowed()).ok, true, 'admin');
    eq((await makeCtx({ role: 'dm' }).checkSurveyKeyToolAllowed()).ok, false, 'not admin');
    const t = await makeCtx({ roleThrows: true }).checkSurveyKeyToolAllowed();
    eq(t.ok, false, 'thrown lookup');
    ok(t.reason.length > 0, 'a reason');
  });

  await check('writeSurveyKeyAudit: ErrorType merge/backfill, Status audit, counts only (no email, no key); a rejection only warns', async () => {
    const sb = makeCtx();
    await sb.writeSurveyKeyAudit('merge', { groups: 2, deleted: 3, failed: 0, leftover: [], keptIds: ['9', '20'] });
    const f = sb.__log.diag[0];
    eq([f.Title, f.ErrorType, f.Status, f.Module, f.Page, f.Stack], ['survey-key-merge', 'merge', 'audit', 'admin', 'datahealth', ''], 'row');
    eq(JSON.parse(f.Message).task, 'N-580', 'task in message');
    ok(!/@|\|/.test(f.Message), 'no email or key in the message');
    await makeCtx({ auditThrows: true }).writeSurveyKeyAudit('backfill', { planned: 1, written: 1, failed: 0, aborted: false });
  });

  // ── Data Health card ────────────────────────────────────────────────
  async function loadOs(sb) {
    vm.runInContext(fs.readFileSync(path.join(JS, 'os-admin.js'), 'utf8'), sb, { filename: 'os-admin.js' });
    // os-admin.js declares the real renderOsAdminPage (it needs a DOM): put the recording stub back.
    sb.renderOsAdminPage = async p => { sb.__log.renders.push(p); };
  }
  const rowsDup = [
    { id: '9', RunID: '7', RespondentEmail: 'a@b.co', CompletionKey: '' },
    { id: '10', RunID: '7', RespondentEmail: 'a@b.co', CompletionKey: '' },
    { id: '11', RunID: '7', RespondentEmail: 'c@d.co', CompletionKey: '' },
  ];
  const reads = sb => sb.__log.getItems.filter(g => g[0] === 'SurveyCompletions').length;

  await check('AC16 card: rendering reads nothing; Check reads once, shows counts and groups with no email and no key', async () => {
    const sb = makeCtx({ rows: rowsDup });
    await loadOs(sb);
    const html0 = sb._dhRenderSurveyKeysHtml();
    eq(reads(sb), 0, 'no read on render');
    ok(/Check keys and duplicates/.test(html0), 'check button');
    await sb.dhSurveyKeysCheck();
    eq(reads(sb), 1, 'one read on Check');
    const html = sb._dhRenderSurveyKeysHtml();
    ok(/3 rows/.test(html) && /1 duplicate group/.test(html) && /9, 10/.test(html), 'counts and group');
    ok(!/a@b\.co|c@d\.co|7\|/.test(html), 'no email or key on the card');
    ok(/disabled/.test(html) && /Merge the duplicates first/.test(html), 'Write keys disabled while a group exists');
    eq(sb.__log.renders.length, 1, 'page re-rendered');
  });

  await check('AC16 card: a denied or failed read is a Query error, never zero duplicates', async () => {
    const sb = makeCtx({ rows: [], denied: true });
    await loadOs(sb);
    await sb.dhSurveyKeysCheck();
    ok(/Query error/.test(sb._dhRenderSurveyKeysHtml()), 'denied -> error');
    const sb2 = makeCtx();
    await loadOs(sb2);
    sb2.getItems = async () => { throw new Error('column does not exist'); };
    await sb2.dhSurveyKeysCheck();
    ok(/Query error/.test(sb2._dhRenderSurveyKeysHtml()) && /column does not exist/.test(sb2._dhRenderSurveyKeysHtml()), 'failed read -> error');
  });

  await check('AC16 card: Merge re-checks Admin, confirms, deletes the extras, writes one audit row, toasts and re-runs the check', async () => {
    const sb = makeCtx({ rows: rowsDup });
    await loadOs(sb);
    await sb.dhSurveyKeysCheck();
    await sb.dhSurveyKeysMerge();
    eq(sb.__log.confirms.length, 1, 'confirm first');
    ok(sb.__log.confirms[0].danger === true, 'danger confirm');
    eq(sb.__log.deleted, [['SurveyCompletions', '10']], 'only the non-keep row deleted');
    eq(sb.__log.diag.length, 1, 'one audit row');
    eq(sb.__log.diag[0].ErrorType, 'merge', 'audit kind');
    ok(sb.__log.toasts.some(t => /Merged 1 groups, deleted 1 rows/.test(t.m) && t.type === 'success'), 'toast');
    eq(reads(sb), 2, 'check re-run after the merge');
  });

  await check('AC16 card: Merge declined at the confirm deletes nothing and writes no audit row', async () => {
    const sb = makeCtx({ rows: rowsDup, confirm: false });
    await loadOs(sb);
    await sb.dhSurveyKeysCheck();
    await sb.dhSurveyKeysMerge();
    eq([sb.__log.deleted.length, sb.__log.diag.length], [0, 0], 'nothing happened');
  });

  await check('AC16 card: a non-admin (and a failed role lookup) is refused at click: no confirm, no write, reason toasted', async () => {
    for (const o of [{ role: 'dm' }, { roleThrows: true }]) {
      const sb = makeCtx(Object.assign({ rows: rowsDup }, o));
      await loadOs(sb);
      await sb.dhSurveyKeysCheck();
      await sb.dhSurveyKeysMerge();
      eq([sb.__log.confirms.length, sb.__log.deleted.length, sb.__log.diag.length], [0, 0, 0], 'refused: ' + JSON.stringify(o));
      ok(sb.__log.toasts.some(t => t.type === 'error' && t.m.length > 0), 'reason toasted');
    }
  });

  await check('AC16 card: Write keys is refused while duplicates exist; after a clean audit it writes the keys, one audit row, then re-checks', async () => {
    const dup = makeCtx({ rows: rowsDup });
    await loadOs(dup);
    await dup.dhSurveyKeysCheck();
    await dup.dhSurveyKeysWrite();
    eq([dup.__log.updated.length, dup.__log.confirms.length], [0, 0], 'blocked while a group exists');
    const clean = makeCtx({ rows: [rowsDup[0], rowsDup[2]] });
    await loadOs(clean);
    await clean.dhSurveyKeysCheck();
    await clean.dhSurveyKeysWrite();
    eq(clean.__log.updated.map(u => [u[1], u[2]]), [['9', { CompletionKey: '7|a@b.co' }], ['11', { CompletionKey: '7|c@d.co' }]], 'keys written');
    eq(clean.__log.diag.map(d => d.ErrorType), ['backfill'], 'one audit row');
    ok(clean.__log.toasts.some(t => /Wrote 2 keys/.test(t.m) && t.type === 'success'), 'toast');
    eq(reads(clean), 2, 'check re-run after the write');
  });

  // ── Load order ──────────────────────────────────────────────────────
  await check('AC19 shells: survey-logic.js loads before api-engagement.js on survey.html and admin.html; admin.html order; no other shell loads the audit or survey-logic', async () => {
    const src = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
    const idx = (html, name) => html.indexOf('src="js/' + name + '"');
    const survey = src('survey.html'), admin = src('admin.html');
    ok(idx(survey, 'survey-logic.js') > -1 && idx(survey, 'survey-logic.js') < idx(survey, 'api-engagement.js'), 'survey.html order');
    ok(idx(survey, 'api-engagement.js') < idx(survey, 'survey-app.js'), 'survey.html: api before app');
    ok(idx(admin, 'survey-logic.js') > -1 && idx(admin, 'survey-logic.js') < idx(admin, 'api-engagement.js'), 'admin.html: logic before api');
    ok(idx(admin, 'api-admin.js') < idx(admin, 'api-engagement.js'), 'admin.html: api-engagement after api-admin');
    ok(idx(admin, 'list-growth.js') < idx(admin, 'survey-key-audit.js') && idx(admin, 'survey-key-audit.js') < idx(admin, 'os-admin.js'), 'admin.html: audit after list-growth, before os-admin');
    ok(idx(survey, 'survey-key-audit.js') === -1, 'survey.html does not load the audit');
    const others = fs.readdirSync(ROOT).filter(f => f.endsWith('.html') && !['survey.html', 'admin.html'].includes(f));
    eq(others.filter(f => /src="js\/(survey-key-audit|survey-logic)\.js"/.test(src(f))), [], 'no other shell loads them');
    const cfg = fs.readFileSync(path.join(JS, 'config.js'), 'utf8').replace(/\/\/.*$/gm, '');
    ok(!/survey-key-audit|survey-logic/.test(cfg), 'not in CONFIG.MCP.scripts');
  });

  return results;
}

module.exports = { run };
