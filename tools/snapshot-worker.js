// tools/snapshot-worker.js — N-086.1: the weekly Snapshots writer. Run by .github/workflows/snapshots-weekly.yml
// on Mondays at 09:00 UK time; writes the week that has just ended. Node built-ins only: no npm install.
//
// NO SECOND IMPLEMENTATION. This file contains no metric, filter or row logic. It loads Newton's own scripts
// from this checkout into a vm context (the same approach as mcp/bootstrap/loader.js) and calls
// writeSnapshotsForWeek() (js/api-snapshots.js) — the function the Admin "Write Snapshot Now" button calls.
//
// Auth: an Entra app registration of its own, client credentials, access token in memory only. The
// credential is NEVER written anywhere. Env:
//   NEWTON_WORKER_CLIENT_ID      the app (client) id (a GitHub repository variable)
//   NEWTON_WORKER_CLIENT_SECRET  its client secret (a GitHub repository secret)
//   WEEK_ENDING                  optional 'YYYY-MM-DD' Sunday; default = the Sunday just gone
//
// Public repo = public Actions logs. This file logs the week, counts and project ids ONLY: never a customer
// name (project titles are customer names), a row value, a token or the secret.
//
// The Graph shim below is defence in depth on top of the Entra grant: GET / $batch of GETs for the read lists,
// POST / PATCH to Snapshots only, nothing else, all refused BEFORE any network call.
'use strict';

const fs = require('fs');
const path = require('path');
const util = require('util');
const vm = require('vm');
const nodeCrypto = require('crypto');
const { createStorage } = require('../mcp/bootstrap/loader.js');

const GRAPH_BASE = 'https://graph.microsoft.com/v1.0';
const LOGIN_BASE = 'https://login.microsoftonline.com/';
const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REFRESH_MARGIN_MS = 5 * 60 * 1000;
const WRITE_LIST = 'Snapshots';
// The lists the worker may read: exactly what writeSnapshotsForWeek() reads.
const READ_LISTS = ['Projects', 'Roles', 'RoleHeadcount', 'RoleHistory', 'WeeklyActivity', 'Placements', 'Snapshots'];
// Newton's scripts, in production order, from js/. config.js first. Declarations only; no DOM.
const SCRIPTS = [
  'config.js', 'actions.js', 'utils.js', 'project-types.js', 'headcount.js', 'permissions.js',
  'graph-client.js', 'api.js', 'api-headcount.js', 'analytics.js',
  'snapshots-logic.js', 'api-snapshots.js',
];
// /sites/<site>/lists/<list>/items, then optionally /delta or /<item id>.
const LIST_ITEMS_RE = /^(\/sites\/[^/]+\/lists\/[^/]+\/items)(\/delta|\/[^/]+)?$/;
const WRITE_ITEMS_RE = /^\/sites\/([^/]+)\/lists\/([^/]+)\/items(?:\/(\d+))?$/;

function stderrLine(...args) { process.stderr.write(util.format(...args) + '\n'); }

// ── Graph fetch shim ────────────────────────────────────────────────
function createWorkerFetch({ getConfig, realFetch, log = stderrLine }) {
  const learned = new Map();   // decoded '/sites/../lists/../items' prefix -> list name (GUID links Graph returns)

  const decode = p => { try { return decodeURIComponent(p); } catch (e) { return p; } };
  function block(method, label) {
    log(`[snapshot-worker] blocked ${method} (${label})`);
    const err = new Error(`blocked ${method} ${label}`);
    err.status = 405;
    throw err;
  }
  function relativePath(url) {
    const u = String(url || '');
    if (u.startsWith(GRAPH_BASE + '/')) return u.slice(GRAPH_BASE.length);
    if (/^[a-z]+:/i.test(u)) return null;
    return u.startsWith('/') ? u : '/' + u;   // $batch sub-request urls are relative
  }
  function namedPrefixes() {
    const cfg = getConfig();
    const map = new Map();
    READ_LISTS.forEach(name => map.set(decode(`/sites/${cfg.SP_SITE_ID}/lists/${name}/items`), name));
    return map;
  }
  function classify(rel) {
    if (rel === null) return { ok: false, label: 'non-Graph address' };
    const m = LIST_ITEMS_RE.exec(decode(rel.split('?')[0]));
    if (!m) return { ok: false, label: 'non-list path' };
    const list = namedPrefixes().get(m[1]) || learned.get(m[1]);
    if (!list) return { ok: false, label: 'list ' + m[1].split('/')[4] };
    return { ok: true, list };
  }
  function learn(body, list) {
    if (!body || !list) return;
    ['@odata.nextLink', '@odata.deltaLink'].forEach(k => {
      if (typeof body[k] !== 'string') return;
      const rel = relativePath(body[k]);
      if (rel === null) return;
      const m = LIST_ITEMS_RE.exec(decode(rel.split('?')[0]));
      if (m) learned.set(m[1], list);
    });
  }
  async function learnFrom(res, fn) {
    try {
      if (!res || !res.ok) return;
      const type = (res.headers && res.headers.get && res.headers.get('content-type')) || '';
      if (!/json/i.test(type)) return;
      fn(await res.clone().json());
    } catch (e) { /* best-effort: an unlearned link is simply refused later */ }
  }
  // POST / PATCH to Snapshots only; body exactly { fields } with Snapshots columns only. Labels never carry values.
  function checkWrite(method, rel, opts) {
    if (method !== 'POST' && method !== 'PATCH') block(method, 'write method');
    if (rel.includes('?')) block(method, 'write path');
    const m = WRITE_ITEMS_RE.exec(decode(rel));
    const cfg = getConfig();
    if (!m || m[1] !== String(cfg.SP_SITE_ID)) block(method, 'write path');
    if ((method === 'POST') !== (m[3] === undefined)) block(method, 'write path');
    if (m[2] !== WRITE_LIST) block(method, 'write list ' + m[2]);
    let body = null;
    try { body = JSON.parse(opts.body); } catch (e) { block(method, 'write body'); }
    const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
    if (!isObj(body) || Object.keys(body).length !== 1 || !isObj(body.fields)) block(method, 'write body');
    const allowed = (cfg.LIST_FIELDS && cfg.LIST_FIELDS[WRITE_LIST]) || [];
    Object.keys(body.fields).forEach(f => {
      if (!allowed.includes(f)) block(method, `write field ${f} on ${WRITE_LIST}`);
    });
  }

  return async function workerFetch(input, init) {
    const opts = init || {};
    const url = String(input && typeof input === 'object' && input.url ? input.url : input);
    const method = String(opts.method || 'GET').toUpperCase();
    if (!url.startsWith(GRAPH_BASE + '/')) block(method, 'non-Graph address');
    const rel = url.slice(GRAPH_BASE.length);

    if (method === 'GET') {
      const c = classify(rel);
      if (!c.ok) block(method, c.label);
      const res = await realFetch(url, opts);
      await learnFrom(res, body => learn(body, c.list));
      return res;
    }
    if (method === 'POST' && rel.split('?')[0] === '/$batch') {
      let body = null;
      try { body = JSON.parse(opts.body); } catch (e) { block(method, '$batch with an unreadable body'); }
      const reqs = body && body.requests;
      if (!Array.isArray(reqs) || reqs.length === 0) block(method, '$batch with no requests');
      const listById = new Map();
      reqs.forEach(r => {
        const m = String((r && r.method) || '').toUpperCase();
        if (m !== 'GET') block(m || '?', 'inside $batch');
        const c = classify(relativePath(r.url));
        if (!c.ok) block('GET', c.label + ' inside $batch');
        listById.set(String(r.id), c.list);
      });
      const res = await realFetch(url, opts);
      await learnFrom(res, data => {
        (data.responses || []).forEach(r => learn(r && r.body, listById.get(String(r && r.id))));
      });
      return res;
    }
    if (rel.split('?')[0] === '/$batch') block(method, '$batch');
    checkWrite(method, rel, opts);
    return realFetch(url, opts);
  };
}

// ── App-only token (client credentials) ─────────────────────────────
// Memory only. Errors name the AADSTS code, never a response body, the secret or a token.
function createTokenSource({ tenant, clientId, clientSecret, realFetch, now = Date.now }) {
  let token = null, expiresAt = 0;
  return async function getToken() {
    if (token && now() < expiresAt - REFRESH_MARGIN_MS) return token;
    const body = new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret,
      scope: 'https://graph.microsoft.com/.default',
    });
    const res = await realFetch(`${LOGIN_BASE}${tenant}/oauth2/v2.0/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    let data = null;
    try { data = await res.json(); } catch (e) { /* handled below */ }
    if (!res.ok || !data || typeof data.access_token !== 'string') {
      const codes = data && Array.isArray(data.error_codes) ? data.error_codes.join(',') : '';
      throw new Error(`token request failed (HTTP ${res.status}${codes ? ', AADSTS' + codes : ''})`);
    }
    token = data.access_token;
    expiresAt = now() + (Number(data.expires_in) || 3600) * 1000;
    return token;
  };
}

// ── vm context ──────────────────────────────────────────────────────
function buildContext({ getToken, graphFetch, log }) {
  const out = (...a) => log(...a);
  const sandbox = {
    console: { log: out, info: out, warn: out, error: out, debug: out, trace: out },
    setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask,
    URL, URLSearchParams, TextEncoder, TextDecoder, structuredClone, AbortController,
    crypto: nodeCrypto.webcrypto,
    sessionStorage: createStorage(),
    localStorage: createStorage(),
    getToken,
    getCurrentUser: () => ({ email: '' }),
    isSignedIn: () => true,
    authReady: Promise.resolve(),
  };
  sandbox.fetch = graphFetch;
  return vm.createContext(sandbox);
}

// run({ env, jsDir, realFetch, log, now }) -> exit code (0 ok, 1 failure). Never throws.
async function run({ env = process.env, jsDir = path.join(__dirname, '..', 'js'), realFetch = (u, o) => fetch(u, o),
                     log = stderrLine, now = Date.now } = {}) {
  try {
    const clientId = env.NEWTON_WORKER_CLIENT_ID;
    const clientSecret = env.NEWTON_WORKER_CLIENT_SECRET;
    if (!clientId) { log('[snapshot-worker] NEWTON_WORKER_CLIENT_ID is not set'); return 1; }
    if (!clientSecret) { log('[snapshot-worker] NEWTON_WORKER_CLIENT_SECRET is not set'); return 1; }

    let ctx = null;
    const getConfig = () => { try { return vm.runInContext('CONFIG', ctx); } catch (e) { return null; } };
    // One token source for the whole run, built on first use (CONFIG, which carries the tenant, loads first).
    let source = null;
    const getToken = async () => {
      if (!source) {
        const cfg = getConfig();
        if (!cfg || !GUID_RE.test(String(cfg.TENANT_ID || ''))) throw new Error('CONFIG.TENANT_ID is not a tenant id');
        source = createTokenSource({ tenant: cfg.TENANT_ID, clientId, clientSecret, realFetch, now });
      }
      return source();
    };

    ctx = buildContext({ getToken, graphFetch: createWorkerFetch({ getConfig, realFetch, log }), log });
    for (const rel of SCRIPTS) {
      vm.runInContext(fs.readFileSync(path.join(jsDir, rel), 'utf8'), ctx, { filename: 'js/' + rel });
    }

    const call = expr => vm.runInContext(expr, ctx);
    let weekEnding = env.WEEK_ENDING ? String(env.WEEK_ENDING).trim() : '';
    if (weekEnding) {
      ctx.__we = weekEnding;
      if (!call('isValidWeekEnding(__we)')) { log('[snapshot-worker] WEEK_ENDING must be a Sunday, YYYY-MM-DD'); return 1; }
    } else {
      ctx.__now = now();
      weekEnding = call('lastCompletedWeekEnding(__now)');
    }

    ctx.__we = weekEnding;
    const res = await call('writeSnapshotsForWeek(__we)');
    log(`[snapshot-worker] week ending ${res.weekEnding}: ${res.written} projects (${res.created} created, ${res.updated} updated); project ids ${res.projectIds.join(',') || 'none'}`);
    return 0;
  } catch (e) {
    // Message only, capped: no stack. Graph error text can carry list names and ids, never row values.
    log(`[snapshot-worker] failed: ${String(e && e.message ? e.message : e).slice(0, 200)}`);
    return 1;
  }
}

if (require.main === module) {
  run().then(code => { process.exitCode = code; });
}

module.exports = { run, createWorkerFetch, createTokenSource, SCRIPTS, READ_LISTS };
