// tests/graph-trace-check.js - N-563 (R4-1 / S-5): Node-side checks of request tracing and the
// sampled Graph-metrics row. Run by tests/run.js after tests/mcp-plan-check.js, in the same totals
// and exit code. They need async + a stubbed fetch, which the synchronous ASSERTIONS list cannot do;
// the pure parts are in tests/assert-graph-metrics.js.
//
// Each check builds a fresh vm context holding the REAL js/config.js, js/graph-metrics.js,
// js/graph-client.js (and js/diagnostics.js where the check needs it) in front of a fake fetch,
// fake sessionStorage and stubbed identity. Nothing touches a network.
//
// run() resolves [{ name, ok, message }].
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const JS = path.join(__dirname, '..', 'js');
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function ok(cond, msg) { if (!cond) throw new Error(msg); }
function eq(a, b, msg) {
  const ja = JSON.stringify(a), jb = JSON.stringify(b);
  if (ja !== jb) throw new Error(`${msg}: expected ${jb}, got ${ja}`);
}

function fakeStorage() {
  const m = {};
  return {
    getItem: k => (Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    m,
  };
}

// handler(url, opts) -> { status, body, headers }
function makeCtx(handler, opts = {}) {
  const calls = [];
  const timers = [];
  const listeners = {};
  const created = [];
  const sb = {
    console: { log() {}, warn() {}, error() {}, debug() {} },
    performance: { now: () => Date.now() },
    // Short waits (retry back-off, the batch window) run for real; the 60 s metrics flush is recorded, not run.
    setTimeout: (fn, ms) => { if (ms > 100) { timers.push({ fn, ms }); return 0; } return setTimeout(fn, ms); },
    // N-569: a real timeout needs an AbortController and a clearTimeout (opts.abortController false = a context without one).
    clearTimeout: h => { if (h) clearTimeout(h); },
    AbortController: opts.abortController === false ? undefined : AbortController,
    getToken: async () => 'tok',
    fetch: async (url, o) => {
      calls.push({ url, opts: o, body: o && o.body ? JSON.parse(o.body) : null });
      const r = await handler(url, o, calls.length);
      return {
        ok: r.status >= 200 && r.status < 300, status: r.status,
        headers: { get: k => (r.headers && r.headers[k]) || null },
        json: async () => r.body,
      };
    },
    window: { addEventListener: (t, fn) => { listeners[t] = fn; } },
    location: { pathname: '/reporting.html', hash: '' },
    navigator: { userAgent: 'test-agent' },
    getGhostUser: () => (opts.ghost ? { email: 'g@x.com' } : null),
    isSignedIn: () => opts.signedIn !== false,
    getCurrentUser: () => ({ email: 'Chris@Example.com' }),
    createDiagnostic: opts.createDiagnostic || (async f => { created.push(f); return {}; }),
  };
  vm.createContext(sb);
  const load = f => vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), sb, { filename: f });
  load('config.js');
  vm.runInContext('CONFIG.GRAPH_RETRY.baseDelayMs = 1; CONFIG.SP_SITE_ID = "site";', sb);
  if (opts.metricsFile !== false) load('graph-metrics.js');
  load('graph-client.js');
  if (opts.diagnostics) {
    sb.sessionStorage = opts.storage || fakeStorage();
    load('diagnostics.js');
  }
  sb.__calls = calls; sb.__timers = timers; sb.__listeners = listeners; sb.__created = created;
  return sb;
}
const run_ = (sb, code) => vm.runInContext(code, sb);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function rejected(p) { try { await p; } catch (e) { return e; } throw new Error('it resolved'); }

async function run() {
  const results = [];
  async function check(name, fn) {
    try { await fn(); results.push({ name: 'N-563 ' + name, ok: true }); } catch (e) {
      results.push({ name: 'N-563 ' + name, ok: false, message: e && e.message ? e.message : String(e) });
    }
  }

  await check('AC1 a solo call sends a GUID client-request-id, reused across its 429 retry', async () => {
    const sb = makeCtx((u, o, n) => (n === 1 ? { status: 429, body: {} } : { status: 200, body: { id: '1' } }));
    await sb.graphRequest('POST', '/sites/site/lists/Roles/items', { fields: {} });
    const [a, b] = sb.__calls;
    ok(GUID.test(a.opts.headers['client-request-id']), 'GUID header: ' + a.opts.headers['client-request-id']);
    eq(a.opts.headers['client-request-id'], b.opts.headers['client-request-id'], 'same id on the retry');
    eq(sb.__calls.length, 2, 'one retry');
  });

  await check('AC2 a $batch envelope and each sub-request carry their own GUID (and keep Prefer)', async () => {
    const sb = makeCtx((u, o) => ({
      status: 200,
      body: { responses: JSON.parse(o.body).requests.map(r => ({ id: r.id, status: 200, body: { value: [] } })) },
    }));
    await Promise.all([sb.graphRequest('GET', '/sites/site/lists/Roles/items'), sb.graphRequest('GET', '/sites/site/lists/People/items'), sb.graphRequest('GET', '/sites/site/lists/Projects/items')]);
    eq(sb.__calls.length, 1, 'one envelope');
    const env = sb.__calls[0];
    ok(GUID.test(env.opts.headers['client-request-id']), 'envelope GUID');
    const ids = env.body.requests.map(r => r.headers['client-request-id']);
    ok(ids.every(i => GUID.test(i)), 'sub GUIDs');
    eq(new Set(ids.concat([env.opts.headers['client-request-id']])).size, 4, 'all four distinct');
    ok(env.body.requests.every(r => /HonorNonIndexed/.test(r.headers.Prefer)), 'Prefer kept');
  });

  await check('AC3 tracing off: no client-request-id anywhere, same behaviour otherwise', async () => {
    const sb = makeCtx((u, o) => (/batch/.test(u)
      ? { status: 200, body: { responses: JSON.parse(o.body).requests.map(r => ({ id: r.id, status: 200, body: { value: [] } })) } }
      : { status: 200, body: { id: '1' } }));
    run_(sb, 'CONFIG.DIAGNOSTICS.tracing = false');
    await sb.graphRequest('POST', '/sites/site/lists/Roles/items', { fields: {} });
    await Promise.all([sb.graphRequest('GET', '/a'), sb.graphRequest('GET', '/b')]);
    ok(sb.__calls.every(c => !('client-request-id' in c.opts.headers)), 'no envelope / solo header');
    ok(sb.__calls[1].body.requests.every(r => !('client-request-id' in r.headers)), 'no sub-request header');
  });

  await check('AC4 failed solo call: Error carries ids, status, scrubbed path; a network failure still carries id + path', async () => {
    const sb = makeCtx((u, o, n) => {
      if (n === 2) throw new TypeError('Failed to fetch');
      return { status: 404, body: { error: { code: 'itemNotFound', message: 'gone', innerError: { 'request-id': 'graph-req-1' } } } };
    });
    const e = await rejected(sb.graphRequest('PATCH', "/sites/site/lists/Roles/items/5?$filter=UserEmail eq 'a@b.com'", {}));
    eq([e.status, e.graphCode, e.graphRequestId, e.graphPath], [404, 'itemNotFound', 'graph-req-1', '/sites/site/lists/Roles/items/5'], 'error fields');
    ok(GUID.test(e.clientRequestId), 'client id');
    eq(sb.__calls[0].opts.headers['client-request-id'], e.clientRequestId, 'the id that was sent');
    const n = await rejected(sb.graphRequest('POST', '/sites/site/lists/Roles/items?x=1', {}));
    ok(GUID.test(n.clientRequestId) && n.graphPath === '/sites/site/lists/Roles/items', 'network failure carries id + path');
  });

  await check('AC4 failed $batch sub-request carries its own sub-request GUID and path; envelope failure carries the envelope GUID', async () => {
    const sb = makeCtx((u, o, n) => {
      if (n === 1) {
        return { status: 200, body: { responses: [
          { id: '0', status: 200, body: { value: [] } },
          { id: '1', status: 403, body: { error: { code: 'accessDenied', message: 'no', innerError: { 'request-id': 'sub-req-9' } } } },
        ] } };
      }
      return { status: 500, body: { error: { message: 'envelope down' } } };
    });
    const ok0 = sb.graphRequest('GET', '/sites/site/lists/Roles/items');
    const bad = rejected(sb.graphRequest('GET', "/sites/site/lists/People/items?$filter=Email eq 'a@b.com'"));
    await ok0;
    const e = await bad;
    eq(e.clientRequestId, sb.__calls[0].body.requests[1].headers['client-request-id'], 'sub-request id');
    eq([e.graphRequestId, e.graphPath, e.status], ['sub-req-9', '/sites/site/lists/People/items', 403], 'sub-request fields');
    const p1 = rejected(sb.graphRequest('GET', '/x1'));
    const p2 = rejected(sb.graphRequest('GET', '/x2'));
    const [e1] = await Promise.all([p1, p2]);
    eq(e1.clientRequestId, sb.__calls[1].opts.headers['client-request-id'], 'envelope id');
    eq(e1.graphPath, '/$batch', 'envelope path');
  });

  await check('AC8 live counters: 429 then success; a batch whose sub-request 429s counts it once, via the solo fallback', async () => {
    const sb = makeCtx((u, o, n) => {
      if (n === 1) return { status: 429, body: {} };
      if (n === 2) return { status: 200, body: { id: '1' } };
      if (/batch/.test(u)) {
        return { status: 200, body: { responses: [{ id: '0', status: 200, body: { value: [] } }, { id: '1', status: 429, body: {} }] } };
      }
      return { status: 200, body: { value: [] } };
    });
    await sb.graphRequest('POST', '/sites/site/lists/Roles/items', {});
    let s = run_(sb, 'gmSnapshot(60)');
    eq([s.req, s.retries, s.r429, s.fail], [1, 1, 1, 0], 'solo 429 then 200');
    await Promise.all([sb.graphRequest('GET', '/sites/site/lists/People/items'), sb.graphRequest('GET', '/sites/site/lists/Projects/items')]);
    s = run_(sb, 'gmSnapshot(60)');
    eq([s.req, s.batches, s.r429, s.fail], [3, 1, 2, 0], 'batch of 2 adds 2 requests (one via fallback), 1 envelope, 1 more 429');
  });

  await check('AC16 the transport runs with graph-metrics.js absent (the Newton for Claude bundle)', async () => {
    const sb = makeCtx(() => ({ status: 200, body: { id: '1' } }), { metricsFile: false });
    const r = await sb.graphRequest('POST', '/sites/site/lists/Roles/items', {});
    eq(r.id, '1', 'result');
    ok(GUID.test(sb.__calls[0].opts.headers['client-request-id']), 'header still sent');
    eq(typeof sb.gmNoteAttempt, 'undefined', 'no metrics file loaded');
  });

  await check('AC6 an error carrying trace fields writes the four Diagnostics fields; one without writes the old payload', async () => {
    const sb = makeCtx(() => ({ status: 200, body: {} }), { diagnostics: true });
    // Built inside the context: diagnostics.js tests `reason instanceof Error`, and an Error from this realm is not one there.
    const mkErr = (msg, extra) => run_(sb, '(function (m, x) { return Object.assign(new Error(m), x); })')(msg, extra);
    const traced = mkErr('Graph exploded', { status: 500, clientRequestId: 'c'.repeat(36), graphRequestId: 'g-1', graphPath: '/sites/x/lists/Roles/items' });
    sb.__listeners.unhandledrejection({ reason: traced });
    const plain = mkErr('Plain failure', {});
    sb.__listeners.unhandledrejection({ reason: plain });
    await sleep(5);
    const [a, b] = sb.__created;
    eq([a.ClientRequestId, a.GraphRequestId, a.HttpStatus, a.GraphPath], ['c'.repeat(36), 'g-1', 500, '/sites/x/lists/Roles/items'], 'trace fields');
    eq(Object.keys(b).sort(), ['ErrorType', 'Message', 'Module', 'OccurredAt', 'Page', 'Stack', 'Status', 'Title', 'UserAgent', 'UserEmail'], 'plain payload unchanged');
    eq([a.ErrorType, a.Status, a.Module], ['unhandledrejection', 'new', 'reporting'], 'row basics');
    eq(sb.sessionStorage.getItem('newton_diag_count'), '2', 'both spent an error slot');
  });

  // The flush: a sampled, signed-in, non-ghost session with traffic writes one row.
  async function flushCase(setup, expectRows, label) {
    const storage = fakeStorage();
    const sb = makeCtx(() => ({ status: 200, body: { id: '1' } }), Object.assign({ diagnostics: true, storage }, setup.ctx || {}));
    storage.setItem('newton_gm_sample', '1'); storage.setItem('newton_gm_sid', 'sid-abc');
    if (setup.pre) setup.pre(sb, storage);
    if (setup.traffic !== false) {
      await sb.graphRequest('POST', '/sites/site/lists/Roles/items', {});
      await sb.graphRequest('POST', '/sites/site/lists/Roles/items', {});
    }
    const errCountBefore = storage.getItem('newton_diag_count');
    sb.flushGraphMetrics();
    await sleep(5);
    eq(sb.__created.length, expectRows, label);
    eq(storage.getItem('newton_diag_count'), errCountBefore, label + ': never touches the error counter');
    return { sb, storage };
  }

  await check('AC12 a sampled, signed-in session with traffic writes exactly one metrics row (Status info, JSON message, own counter)', async () => {
    const { sb, storage } = await flushCase({}, 1, 'one row');
    const row = sb.__created[0];
    eq([row.ErrorType, row.Status, row.Title, row.Stack], ['metrics', 'info', 'graph-metrics', ''], 'row type');
    const m = JSON.parse(row.Message);
    eq([m.v, m.sid, m.req, m.lists.Roles[0]], [1, 'sid-abc', 2, 2], 'message');
    ok(row.Message.length <= 1000, 'within maxMessageChars');
    eq(storage.getItem('newton_diag_metrics_count'), '1', 'own counter spent');
  });

  await check('AC12 no row: not sampled / ghost / signed out / no traffic / disabled / over its own cap', async () => {
    await flushCase({ pre: (sb, st) => st.setItem('newton_gm_sample', '0') }, 0, 'not sampled');
    await flushCase({ ctx: { ghost: true } }, 0, 'ghost');
    await flushCase({ ctx: { signedIn: false } }, 0, 'signed out');
    await flushCase({ traffic: false }, 0, 'no traffic');
    await flushCase({ pre: sb => run_(sb, 'CONFIG.DIAGNOSTICS.metrics.enabled = false') }, 0, 'metrics disabled');
    await flushCase({ pre: sb => run_(sb, 'CONFIG.DIAGNOSTICS.enabled = false') }, 0, 'diagnostics disabled');
    await flushCase({ pre: (sb, st) => st.setItem('newton_diag_metrics_count', String(run_(sb, 'CONFIG.DIAGNOSTICS.metrics.maxPerSession'))) }, 0, 'cap reached');
    // The error cap does NOT stop a metrics row.
    await flushCase({ pre: (sb, st) => st.setItem('newton_diag_count', '20') }, 1, 'error cap spent');
  });

  await check('AC12 a rejecting write is swallowed (no unhandled rejection) and the flush is scheduled once at load', async () => {
    let unhandled = 0;
    const h = () => { unhandled++; };
    process.on('unhandledRejection', h);
    try {
      const storage = fakeStorage();
      const sb = makeCtx(() => ({ status: 200, body: { id: '1' } }), { diagnostics: true, storage, createDiagnostic: async () => { throw new Error('403'); } });
      storage.setItem('newton_gm_sample', '1');
      await sb.graphRequest('POST', '/sites/site/lists/Roles/items', {});
      sb.flushGraphMetrics();
      await sleep(20);
      eq(unhandled, 0, 'no unhandled rejection');
      eq(sb.__timers.filter(t => t.ms === 60000).length, 1, 'one 60 s flush timer registered at load');
    } finally { process.removeListener('unhandledRejection', h); }
  });

  return results;
}

module.exports = { run, makeCtx };
