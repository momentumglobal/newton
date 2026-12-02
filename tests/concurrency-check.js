// tests/concurrency-check.js - N-571 (R4-9 / S-2): Node-side checks of optimistic concurrency (eTag /
// If-Match) on Roles and WeeklyActivity. Run by tests/run.js after tests/placement-clash-check.js, in the
// same totals and exit code. They need async + stubs, which the synchronous ASSERTIONS list cannot do; the
// pure parts are in tests/assert-concurrency.js. The Newton for Claude commits are checked through the real
// loader in tests/mcp-weekly-check.js and tests/mcp-stage-check.js.
//
// Transport checks reuse makeCtx from tests/graph-trace-check.js: the REAL js/config.js,
// js/graph-metrics.js and js/graph-client.js (and js/diagnostics.js) in front of a fake fetch. Writer
// checks build their own context with the REAL config / utils / headcount / graph-client / api /
// weekly-activity-logic / api-weekly / api-headcount and the Graph CRUD calls replaced by stubs.
// Nothing touches a network. Spike results: newton-pipeline/specs/N-571-spike.md.
//
// run() resolves [{ name, ok, message }].
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { makeCtx } = require('./graph-trace-check.js');

const JS = path.join(__dirname, '..', 'js');
const ROLES = '/sites/site/lists/Roles/items';
const Q = '"64bf58ac-d287-418b-984d-aacc05017410,1"';
const Q2 = '"64bf58ac-d287-418b-984d-aacc05017410,2"';
const STALE = { status: 412, body: { error: { code: 'resourceModified', message: 'The resource has changed since the caller last read it; usually an eTag mismatch', innerError: { 'request-id': 'g-412' } } } };

function ok(cond, msg) { if (!cond) throw new Error(msg); }
function eq(a, b, msg) {
  const ja = JSON.stringify(a), jb = JSON.stringify(b);
  if (ja !== jb) throw new Error(`${msg}: expected ${jb}, got ${ja}`);
}
const run_ = (sb, code) => vm.runInContext(code, sb);
async function rejects(p) { try { await p; } catch (e) { return e; } throw new Error('it resolved'); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const headerOf = (sb, i) => (sb.__calls[i].opts.headers || {})['If-Match'];

// Writers: real files, stubbed CRUD. opts.update(list, id, fields, o) may return a response or throw.
function writerCtx(opts = {}) {
  const log = { updated: [], created: [], gets: [] };
  const sb = {
    console: { log() {}, warn() {}, error() {}, debug() {}, info() {} },
    navigator: { userAgent: 'test-agent' },
    setTimeout, clearTimeout,
  };
  vm.createContext(sb);
  const load = f => vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), sb, { filename: f });
  ['config.js', 'utils.js', 'headcount.js', 'graph-client.js', 'api.js', 'weekly-activity-logic.js', 'api-weekly.js', 'api-headcount.js'].forEach(load);
  Object.assign(sb, {
    getCurrentUser: () => ({ email: 'Chris@Example.com' }),
    _cacheInvalidate: () => {},
    getItem: async (l, id) => { log.gets.push([l, String(id)]); return Object.assign({ id: String(id) }, (opts.items || {})[l + ':' + id] || {}); },
    getItems: async () => (opts.rows || []).map(r => Object.assign({}, r)),
    createItem: async (l, f) => { log.created.push([l, f]); if (opts.create) return opts.create(l, f); return { id: '100', fields: Object.assign({}, f) }; },
    updateItem: async (l, id, f, o) => {
      log.updated.push([l, String(id), f, o || null]);
      if (opts.update) return opts.update(l, String(id), f, o || {});
      return { id: String(id), eTag: Q2, '@odata.etag': Q2 };
    },
  });
  sb.__log = log;
  sb.__get = name => vm.runInContext(name, sb);
  return sb;
}
const conflictIn = sb => run_(sb, '(function () { return Object.assign(new Error(CONFIG.CONCURRENCY.message), { status: 412, conflict: true, name: "ConflictError" }); })')();

async function run() {
  const results = [];
  async function check(name, fn) {
    try { await fn(); results.push({ name: 'N-571 ' + name, ok: true }); } catch (e) {
      results.push({ name: 'N-571 ' + name, ok: false, message: e && e.message ? e.message : String(e) });
    }
  }

  // ── Transport (graph-client.js) ────────────────────────────────────
  await check('AC2 updateItem sends If-Match (quoted) only with opts.ifMatch on an opt-in list with the switch on; otherwise the PATCH is as before', async () => {
    const sb = makeCtx(() => ({ status: 200, body: { id: '1', eTag: Q2 } }));
    await sb.updateItem('Roles', 1, { Stage: 'Offered' }, { ifMatch: Q });
    await sb.updateItem('WeeklyActivity', 2, { Outreach: 1 }, { ifMatch: '64bf58ac-d287-418b-984d-aacc05017410,1' });   // a delta row's unquoted eTag
    await sb.updateItem('Roles', 1, { Stage: 'Offered' });
    await sb.updateItem('Roles', 1, { Stage: 'Offered' }, { ifMatch: null });
    await sb.updateItem('Placements', 3, { Notes: 'x' }, { ifMatch: Q });
    eq([0, 1, 2, 3, 4].map(i => headerOf(sb, i)), [Q, Q, undefined, undefined, undefined], 'headers');
    eq(sb.__calls[0].body, { fields: { Stage: 'Offered' } }, 'body unchanged');
    run_(sb, 'CONFIG.CONCURRENCY.enabled = false;');
    await sb.updateItem('Roles', 1, { Stage: 'Offered' }, { ifMatch: Q });
    eq(headerOf(sb, 5), undefined, 'kill switch: blind (AC19c)');
    eq(run_(sb, 'rowETag')(await sb.updateItem('Roles', 1, { Stage: 'x' })), Q2, 'the response carries the new eTag');
  });

  await check('AC3 a 412 rethrows the same Error as a ConflictError: conflict, name, listName, itemId, CONFIG message, Graph text kept, trace fields intact; not retried; the list cache is dropped', async () => {
    const sb = makeCtx(() => STALE);
    run_(sb, "_cacheSet('Roles', '', '*', [{ id: '1' }]); _cacheSet('Placements', '', '*', [{ id: '2' }]);");
    const e = await rejects(sb.updateItem('Roles', 1, { Stage: 'Submitted' }, { ifMatch: Q }));
    eq([e.conflict, e.name, e.listName, e.itemId, e.status, e.graphCode], [true, 'ConflictError', 'Roles', 1, 412, 'resourceModified'], 'marks');
    eq([e.message, /eTag mismatch/.test(e.graphMessage)], [run_(sb, 'CONFIG.CONCURRENCY.message'), true], 'messages');
    ok(/^[0-9a-f-]{36}$/.test(e.clientRequestId) && e.graphRequestId === 'g-412' && e.graphPath === ROLES + '/1', 'trace fields: ' + [e.clientRequestId, e.graphRequestId, e.graphPath]);
    eq(sb.__calls.filter(c => c.opts.method === 'PATCH').length, 1, 'one attempt');
    eq([run_(sb, "_cacheGet('Roles', '', '*')"), !!run_(sb, "_cacheGet('Placements', '', '*')")], [null, true], 'Roles cache dropped, other lists kept');
    const blind = makeCtx(() => STALE);
    const b = await rejects(blind.updateItem('Roles', 1, { Stage: 'x' }));
    eq([b.status, b.conflict], [412, undefined], 'a 412 without our If-Match is not marked');
  });

  await check('AC4 a 429 then 200 on an If-Match PATCH resends the same If-Match', async () => {
    const sb = makeCtx((u, o, n) => (n === 1 ? { status: 429, body: {}, headers: { 'Retry-After': '0' } } : { status: 200, body: { id: '1', eTag: Q2 } }));
    await sb.updateItem('WeeklyActivity', 9, { Outreach: 2 }, { ifMatch: Q });
    eq([sb.__calls.length, headerOf(sb, 0), headerOf(sb, 1)], [2, Q, Q], 'both attempts');
  });

  await check('AC16 a ConflictError reaching window.onunhandledrejection / onerror writes no Diagnostics row; any other error still does', async () => {
    const sb = makeCtx(() => ({ status: 200, body: {} }), { diagnostics: true });
    const mk = run_(sb, '(function (x) { return Object.assign(new Error("m"), x); })');
    sb.__listeners.unhandledrejection({ reason: mk({ conflict: true, status: 412 }) });
    await sleep(5);
    eq(sb.__created.length, 0, 'conflict skipped');
    sb.__listeners.unhandledrejection({ reason: mk({ status: 500 }) });
    await sleep(5);
    eq(sb.__created.length, 1, 'a real error still reported (positive control)');
  });

  // ── Writers ─────────────────────────────────────────────────────────
  await check('AC6 / AC7 updateRoleWithHistory sends opts.ifMatch; a conflict writes no RoleHistory row (background and awaited)', async () => {
    const sb = writerCtx({ items: { 'Roles:5': { Stage: 'Sourcing', '@odata.etag': Q } } });
    await sb.updateRoleWithHistory(5, { Stage: 'Submitted' }, { ifMatch: Q });
    eq(sb.__log.updated[0][3], { ifMatch: Q }, 'passed through');
    await sb.updateRoleWithHistory(5, { Stage: 'Submitted' });
    eq(sb.__log.updated[1][3], { ifMatch: undefined }, 'none -> blind');
    await sleep(5);
    const created = sb.__log.created.length;
    ok(created > 0, 'history rows are written on success (positive control)');
    const c = writerCtx({ items: { 'Roles:5': { Stage: 'Sourcing' } }, update: () => { throw conflictIn(c); } });
    ok((await rejects(c.updateRoleWithHistory(5, { Stage: 'Submitted' }, { ifMatch: Q }))).conflict, 'thrown');
    ok((await rejects(c.updateRoleWithHistory(5, { Stage: 'Submitted' }, { ifMatch: Q, awaitHistory: true }))).conflict, 'thrown (awaited)');
    await sleep(5);
    eq(c.__log.created.length, 0, 'no RoleHistory row');
  });

  await check('AC6 applyRoleStageChange passes ifMatch and returns the new eTag (app and MCP shapes)', async () => {
    const sb = writerCtx({ items: { 'Roles:5': { Stage: 'Sourcing' } } });
    const a = await sb.applyRoleStageChange(5, 'Submitted', { preChecked: true, ifMatch: Q });
    eq([a.ok, a.eTag, sb.__log.updated[0][3].ifMatch], [true, Q2, Q], 'app path');
    const b = await sb.applyRoleStageChange(5, 'Submitted', { preChecked: true, ifMatch: Q, awaitHistory: true, source: 'claude' });
    eq([b.ok, b.eTag, b.historyOk], [true, Q2, true], 'awaited path');
  });

  await check('AC8 syncRoleOpenDate stays blind and records its own write; roleETagAfterSync then carries the held eTag across it', async () => {
    const sb = writerCtx({ items: { 'Roles:5': { Stage: 'Closed', OpenDate: '2026-11-02T12:00:00Z', '@odata.etag': Q } } });
    sb.getHeadcountForRole = async () => [{ id: '1', RoleID: 5, OpenDate: '2026-10-01T12:00:00Z', Status: 'Open' }];
    const r = await sb.syncRoleOpenDate(5);
    eq([r.changed, sb.__log.updated[0][3]], [true, { ifMatch: undefined }], 'written blind');
    eq([sb.roleETagAfterSync(5, Q), sb.roleETagAfterSync(5, '"other,1"')], [Q2, '"other,1"'], 'advanced only from the version it read');
  });

  await check('AC13 saveWeeklyRow: the update sends ifMatch and returns the new eTag; the clash-then-update path sends the found row\'s eTag', async () => {
    const sb = writerCtx();
    const r = await sb.saveWeeklyRow({ existingId: '7', fields: sb.weeklyEditFields({ Outreach: 2 }, 'T'), ifMatch: Q });
    eq([r, sb.__log.updated[0][3]], [{ id: '7', created: false, eTag: Q2 }, { ifMatch: Q }], 'update');
    const clash = Object.assign(new Error('One or more fields with unique constraints already has the provided value.'), { status: 400, graphCode: 'invalidRequest' });
    const found = { id: '1', RoleIDLookupId: 7, ProjectIDLookupId: 5, TalentPartner: 'a@b.co', WeekEndingDate: '2026-11-22T12:00:00Z', ActivityKey: '7|a@b.co|2026-11-22', '@odata.etag': '64bf58ac-d287-418b-984d-aacc05017410,1' };
    const c = writerCtx({ rows: [found], create: () => { throw clash; } });
    const fields = c.weeklyFields({ projectId: 5, roleId: 7, tpEmail: 'a@b.co', weekEnding: '2026-11-22', counts: { Outreach: 9 }, now: 'T' });
    const rc = await c.saveWeeklyRow({ existingId: null, fields });
    eq([rc.id, rc.eTag, c.__log.updated[0][3].ifMatch], ['1', Q2, Q], 'clash path: If-Match = the delta-shaped row\'s eTag, quoted');
    const k = writerCtx({ update: () => { throw conflictIn(k); } });
    ok((await rejects(k.saveWeeklyRow({ existingId: '7', fields: k.weeklyEditFields({ Outreach: 2 }, 'T'), ifMatch: Q }))).conflict, 'a ConflictError passes through untouched');
  });

  await check('AC13 createWeeklyActivity: after an N-315 heal PATCH the returned eTag is the heal\'s; without a heal it is the create\'s', async () => {
    const sent = { RoleIDLookupId: 7, ProjectIDLookupId: 5, TalentPartner: 'a@b.co', WeekEndingDate: '2026-11-22', Outreach: 1 };
    let healed = false;
    const sb = writerCtx({
      create: () => ({ id: '100', '@odata.etag': Q, eTag: Q, fields: { ProjectIDLookupId: null } }),
      update: () => { healed = true; return { id: '100', eTag: Q2, '@odata.etag': Q2 }; },
    });
    sb.getItem = async () => ({ id: '100', ProjectIDLookupId: healed ? 5 : null });
    const c = await sb.createWeeklyActivity(sent);
    eq([healed, run_(sb, 'rowETag')(c), sb.__log.updated[0][3]], [true, Q2, null], 'healed: the heal eTag; the heal PATCH is blind');
    const n = writerCtx({ create: () => ({ id: '100', '@odata.etag': Q, eTag: Q, fields: { ProjectIDLookupId: 5 } }) });
    eq(run_(n, 'rowETag')(await n.createWeeklyActivity(sent)), Q, 'no heal: the create eTag');
  });

  await check('AC6 optimisticWrite: a conflict reverts and calls conflictToast with onReload (no Retry); without conflictToast a plain toast; other errors unchanged', async () => {
    const sb = writerCtx();
    const shown = [];
    sb.conflictToast = (err, onReload, toastFn) => shown.push([err.conflict, typeof onReload, typeof toastFn]);
    const toasts = [];
    let reverted = 0;
    const reload = () => {};
    const base = { apply() {}, revert: async () => { reverted++; }, errorMessage: 'generic', toastFn: (m, o) => toasts.push([m, o]), onReload: reload };
    await rejects(sb.optimisticWrite(Object.assign({}, base, { commit: async () => { throw conflictIn(sb); } })));
    eq([shown, toasts.length, reverted], [[[true, 'function', 'function']], 0, 1], 'conflictToast, no Retry toast');
    delete sb.conflictToast;
    await rejects(sb.optimisticWrite(Object.assign({}, base, { commit: async () => { throw conflictIn(sb); } })));
    eq([toasts[0][0], toasts[0][1].action], [run_(sb, 'CONFIG.CONCURRENCY.message'), undefined], 'fallback: message, no action');
    await rejects(sb.optimisticWrite(Object.assign({}, base, { commit: async () => { throw new Error('x'); } })));
    eq(toasts[1][1].action.label, 'Retry', 'other errors keep Retry');
  });

  return results;
}

module.exports = { run };
