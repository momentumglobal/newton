// tools/worker-core.js — N-605: the Graph shim, the app-only token and the vm session shared by the two GitHub Actions workers
// (tools/snapshot-worker.js, N-086.1, and tools/reminder-worker.js, N-605). Moved out of snapshot-worker.js; no behaviour change
// for the Snapshots worker. Node built-ins only: no npm install.
//
// NO SECOND IMPLEMENTATION. This file holds no Newton row, metric or reminder logic. It loads Newton's own scripts from the
// checkout into a vm context (the same approach as mcp/bootstrap/loader.js) and gives a worker the means to call them.
//
// Auth: an Entra app registration of its own, client credentials, access token in memory only. The credential is NEVER written
// anywhere. Env: NEWTON_WORKER_CLIENT_ID (a GitHub repository variable), NEWTON_WORKER_CLIENT_SECRET (a repository secret).
//
// Public repo = public Actions logs. A worker logs the week and counts only: never a name, an email, a row value, a token or the
// secret. Every refusal label below names a list or a rule, never a value.
//
// The Graph shim is defence in depth on top of the Entra grant: GET / $batch of GETs for the read lists, POST (and PATCH where the
// worker is given it) to ONE list only, nothing else, all refused BEFORE any network call.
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
// /sites/<site>/lists/<list>/items, then optionally /delta or /<item id>.
const LIST_ITEMS_RE = /^(\/sites\/[^/]+\/lists\/[^/]+\/items)(\/delta|\/[^/]+)?$/;
const WRITE_ITEMS_RE = /^\/sites\/([^/]+)\/lists\/([^/]+)\/items(?:\/(\d+))?$/;

function stderrLine(...args) { process.stderr.write(util.format(...args) + '\n'); }

// ── Graph fetch shim ────────────────────────────────────────────────
// { getConfig, realFetch, log, tag, readLists, write }
//   tag        log prefix, e.g. 'snapshot-worker'
//   readLists  the lists a worker may read
//   write      { list, methods, checkFields } — the ONE writable list, the verbs allowed on it ('POST' creates, 'PATCH'
//              updates) and an optional checkFields(fields, config) -> boolean; false refuses the write.
function createWorkerFetch({ getConfig, realFetch, log = stderrLine, tag, readLists, write }) {
  if (!tag || !Array.isArray(readLists) || !write || !write.list || !Array.isArray(write.methods)) {
    throw new Error('createWorkerFetch needs tag, readLists and write { list, methods }');
  }
  const learned = new Map();   // decoded '/sites/../lists/../items' prefix -> list name (GUID links Graph returns)

  const decode = p => { try { return decodeURIComponent(p); } catch (e) { return p; } };
  function block(method, label) {
    log(`[${tag}] blocked ${method} (${label})`);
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
    readLists.forEach(name => map.set(decode(`/sites/${cfg.SP_SITE_ID}/lists/${name}/items`), name));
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
  // One list, the allowed verbs only; body exactly { fields } with that list's columns only. Labels never carry values.
  function checkWrite(method, rel, opts) {
    if (!write.methods.includes(method)) block(method, 'write method');
    if (rel.includes('?')) block(method, 'write path');
    const m = WRITE_ITEMS_RE.exec(decode(rel));
    const cfg = getConfig();
    if (!m || m[1] !== String(cfg.SP_SITE_ID)) block(method, 'write path');
    if ((method === 'POST') !== (m[3] === undefined)) block(method, 'write path');
    if (m[2] !== write.list) block(method, 'write list ' + m[2]);
    let body = null;
    try { body = JSON.parse(opts.body); } catch (e) { block(method, 'write body'); }
    const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
    if (!isObj(body) || Object.keys(body).length !== 1 || !isObj(body.fields)) block(method, 'write body');
    const allowed = (cfg.LIST_FIELDS && cfg.LIST_FIELDS[write.list]) || [];
    Object.keys(body.fields).forEach(f => {
      if (!allowed.includes(f)) block(method, `write field ${f} on ${write.list}`);
    });
    if (typeof write.checkFields === 'function' && !write.checkFields(body.fields, cfg)) block(method, `write values on ${write.list}`);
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

// openSession({ env, jsDir, realFetch, log, now, tag, scripts, readLists, write, credentialEnv })
//   credentialEnv  optional { id, secret }: the names of the env variables holding the client id and secret (N-600: the digest worker
//                  has an Entra app of its own). Default: NEWTON_WORKER_CLIENT_ID / NEWTON_WORKER_CLIENT_SECRET, as before.
//   -> { ok: false, message }                 a missing credential (the caller logs the message and exits 1)
//   -> { ok: true, ctx, call(expr) }          Newton's scripts are loaded into ctx; call(expr) evaluates in it
// Throws on a script that will not load; the caller's catch logs a capped message.
function openSession({ env, jsDir, realFetch, log, now, tag, scripts, readLists, write, credentialEnv }) {
  const idVar = (credentialEnv && credentialEnv.id) || 'NEWTON_WORKER_CLIENT_ID';
  const secretVar = (credentialEnv && credentialEnv.secret) || 'NEWTON_WORKER_CLIENT_SECRET';
  const clientId = env[idVar];
  const clientSecret = env[secretVar];
  if (!clientId) return { ok: false, message: `[${tag}] ${idVar} is not set` };
  if (!clientSecret) return { ok: false, message: `[${tag}] ${secretVar} is not set` };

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

  ctx = buildContext({ getToken, graphFetch: createWorkerFetch({ getConfig, realFetch, log, tag, readLists, write }), log });
  for (const rel of scripts) {
    vm.runInContext(fs.readFileSync(path.join(jsDir, rel), 'utf8'), ctx, { filename: 'js/' + rel });
  }
  return { ok: true, ctx, call: expr => vm.runInContext(expr, ctx) };
}

module.exports = { createWorkerFetch, createTokenSource, buildContext, openSession, stderrLine, GRAPH_BASE, LOGIN_BASE, GUID_RE };
