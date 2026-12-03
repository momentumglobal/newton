// tests/diag-retention-check.js - N-564 (R4-2 / S-6): Node-side checks of the Diagnostics purge:
// the unfiltered read, the chunked delete (404, failure, abort), the audit row, the Admin gate and the
// Data Health click flow. Run by tests/run.js after tests/graph-trace-check.js, in the same totals and exit
// code. They need async and stubs, so the synchronous ASSERTIONS list cannot hold them; the pure parts are
// in tests/assert-diag-retention.js.
//
// Each check builds a fresh vm context holding the REAL js/config.js, js/diag-retention.js,
// js/api-admin.js and js/os-admin.js behind stubbed Graph helpers. Nothing touches a network.
//
// run() resolves [{ name, ok, message }].
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const JS = path.join(__dirname, '..', 'js');

function ok(cond, msg) { if (!cond) throw new Error(msg); }
function eq(a, b, msg) {
  const ja = JSON.stringify(a), jb = JSON.stringify(b);
  if (ja !== jb) throw new Error(`${msg}: expected ${jb}, got ${ja}`);
}

const NOW = Date.now();
const ago = d => new Date(NOW - d * 86400000).toISOString();

// opts.deleteItem(id) -> promise; opts.rows; opts.role; opts.confirm; opts.denied
function makeCtx(opts = {}) {
  const log = { deletes: [], getItems: [], created: [], toasts: [], confirms: [], renders: [], invalidated: [], loading: 0, cleared: 0 };
  const sb = {
    console: { log() {}, warn() {}, error() {}, debug() {} },
    navigator: { userAgent: 'test-agent' },
    event: { target: { id: 'btn' } },
    getCurrentUser: () => ({ email: 'Chris@Example.com' }),
    getEffectiveRole: async () => { if (opts.roleThrows) throw new Error('lookup down'); return opts.role || 'admin'; },
    hasFullConfigPanel: role => role === 'admin',
    _cacheInvalidate: l => log.invalidated.push(l),
    getItems: async (l, f, s) => { log.getItems.push([l, f, s]); return opts.rows || []; },
    deleteItem: async (l, id) => { log.deletes.push(String(id)); return opts.deleteItem ? opts.deleteItem(String(id)) : {}; },
    createDiagnostic: async f => { if (opts.auditThrows) throw new Error('403'); log.created.push(f); return {}; },
    wasListDenied: () => !!opts.denied,
    toast: (m, o) => log.toasts.push({ m, type: o && o.type }),
    confirmModal: async o => { log.confirms.push(o); return opts.confirm !== false; },
    setButtonLoading: () => { log.loading++; },
    clearButtonLoading: () => { log.cleared++; },
    renderOsAdminPage: async p => { log.renders.push(p); },
    act: (n, ...a) => ` data-act="${n}"`,
    registerActions: () => {},
    escHtml: s => String(s),
    debounce: fn => fn,
    emptyStateRow: () => '',
  };
  vm.createContext(sb);
  const load = f => vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), sb, { filename: f });
  load('config.js');
  load('admin-os-config.js');   // N-583: os-admin.js reads CONFIG.ADMIN_OS at load
  load('diag-retention.js');
  load('api-admin.js');
  sb.__log = log;
  return sb;
}

const status = (s, msg) => { const e = new Error(msg || 'x'); e.status = s; return e; };
const ids = n => Array.from({ length: n }, (_, i) => i + 1);

async function run() {
  const results = [];
  async function check(name, fn) {
    try { await fn(); results.push({ name: 'N-564 ' + name, ok: true }); } catch (e) {
      results.push({ name: 'N-564 ' + name, ok: false, message: e && e.message ? e.message : String(e) });
    }
  }

  await check('AC7 purgeDiagnosticsRows: all succeed; progress fires per chunk', async () => {
    const sb = makeCtx();
    const prog = [];
    const r = await sb.purgeDiagnosticsRows(ids(25), (d, t) => prog.push([d, t]));
    eq([r.deleted, r.failed, r.aborted, r.firstError], [25, 0, false, ''], 'result');
    eq(sb.__log.deletes.length, 25, 'one delete per id');
    eq(prog, [[10, 25], [20, 25], [25, 25]], 'progress per chunk of 10');
  });

  await check('AC7 purgeDiagnosticsRows: a 404 counts as deleted; a 500 counts as failed with firstError', async () => {
    const sb = makeCtx({ deleteItem: async id => { if (id === '2') throw status(404); if (id === '3') throw status(500, 'boom'); if (id === '4') throw status(500, 'second'); return {}; } });
    const r = await sb.purgeDiagnosticsRows(ids(10));
    eq([r.deleted, r.failed, r.aborted, r.firstError], [9, 1 + 1, false, 'boom'].map((v, i) => (i === 0 ? 8 : v)), 'result');
  });

  await check('AC7 purgeDiagnosticsRows: a chunk where every delete fails aborts the run; no later chunk is tried', async () => {
    const sb = makeCtx({ deleteItem: async id => { if (Number(id) > 10) throw status(403, 'Access denied'); return {}; } });
    const r = await sb.purgeDiagnosticsRows(ids(35));
    eq([r.deleted, r.failed, r.aborted, r.firstError], [10, 10, true, 'Access denied'], 'result');
    eq(sb.__log.deletes.length, 20, 'chunk 3 and 4 never attempted');
  });

  await check('AC7 purgeDiagnosticsRows: never throws, even when every call rejects', async () => {
    const sb = makeCtx({ deleteItem: async () => { throw new Error('down'); } });
    const r = await sb.purgeDiagnosticsRows(ids(3));
    eq([r.deleted, r.failed, r.aborted], [0, 3, true], 'result');
  });

  await check('AC8 getDiagnosticsRetentionRows: no $filter, only Id,OccurredAt, cache cleared first', async () => {
    const sb = makeCtx({ rows: [{ id: '1', OccurredAt: ago(1) }] });
    const rows = await sb.getDiagnosticsRetentionRows();
    eq(sb.__log.getItems, [['Diagnostics', '', 'Id,OccurredAt']], 'one unfiltered projected read');
    eq(sb.__log.invalidated, ['Diagnostics'], 'cache cleared');
    eq(rows.length, 1, 'rows returned');
  });

  await check('AC9 writeDiagnosticsPurgeAudit: ErrorType purge, Status audit, OccurredAt now; a rejection only warns', async () => {
    const sb = makeCtx();
    await sb.writeDiagnosticsPurgeAudit({ days: 90, cutoffIso: ago(90), deleted: 5, failed: 0, remaining: 2 });
    const f = sb.__log.created[0];
    eq([f.Title, f.ErrorType, f.Status, f.UserEmail, f.Stack], ['diagnostics-purge', 'purge', 'audit', 'chris@example.com', ''], 'row');
    ok(Math.abs(Date.parse(f.OccurredAt) - NOW) < 60000, 'OccurredAt is now');
    eq(JSON.parse(f.Message).deleted, 5, 'message');
    const bad = makeCtx({ auditThrows: true });
    await bad.writeDiagnosticsPurgeAudit({ days: 90, cutoffIso: ago(90), deleted: 1, failed: 0, remaining: 0 });
  });

  await check('AC10 checkDiagnosticsPurgeAllowed: Admin passes; another role and a thrown lookup fail closed', async () => {
    eq((await makeCtx({ role: 'admin' }).checkDiagnosticsPurgeAllowed()).ok, true, 'admin');
    eq((await makeCtx({ role: 'dm' }).checkDiagnosticsPurgeAllowed()).ok, false, 'not admin');
    const t = await makeCtx({ roleThrows: true }).checkDiagnosticsPurgeAllowed();
    eq(t.ok, false, 'thrown lookup');
    ok(t.reason.length > 0, 'a reason');
  });

  const old = n => Array.from({ length: n }, (_, i) => ({ id: String(i + 1), OccurredAt: ago(100 + i) }));
  async function loadOs(sb) {
    vm.runInContext(fs.readFileSync(path.join(JS, 'os-admin.js'), 'utf8'), sb, { filename: 'os-admin.js' });
    // os-admin.js declares the real renderOsAdminPage (it needs a DOM): put the recording stub back.
    sb.renderOsAdminPage = async p => { sb.__log.renders.push(p); };
  }

  await check('AC11 click: not allowed -> error toast, no read, no delete', async () => {
    const sb = makeCtx({ role: 'dm', rows: old(5) });
    await loadOs(sb);
    await sb.dhPurgeDiagnostics();
    eq([sb.__log.getItems.length, sb.__log.deletes.length, sb.__log.confirms.length], [0, 0, 0], 'nothing happened');
    eq(sb.__log.toasts[0].type, 'error', 'error toast');
  });

  await check('AC11 click: nothing older -> toast, no confirm, no delete', async () => {
    const sb = makeCtx({ rows: [{ id: '1', OccurredAt: ago(5) }, { id: '2', OccurredAt: '' }] });
    await loadOs(sb);
    await sb.dhPurgeDiagnostics();
    eq([sb.__log.confirms.length, sb.__log.deletes.length], [0, 0], 'no confirm, no delete');
    ok(/Nothing older than 90 days/.test(sb.__log.toasts[0].m) && /1 rows have no readable date/.test(sb.__log.toasts[0].m), sb.__log.toasts[0].m);
  });

  await check('AC11 click: cancel in the confirm -> nothing deleted, no audit row', async () => {
    const sb = makeCtx({ rows: old(5), confirm: false });
    await loadOs(sb);
    await sb.dhPurgeDiagnostics();
    eq([sb.__log.deletes.length, sb.__log.created.length, sb.__log.renders.length], [0, 0, 0], 'nothing');
  });

  await check('AC11/AC12 click: confirm -> oldest rows deleted, capped; audit row; toast; re-render; message shows count, cutoff, per-run and remaining', async () => {
    const sb = makeCtx({ rows: old(25) });
    vm.runInContext('CONFIG.DIAGNOSTICS.purgeMaxPerRun = 20', sb);
    await loadOs(sb);
    await sb.dhPurgeDiagnostics();
    eq(sb.__log.deletes.length, 20, 'capped at 20');
    eq(sb.__log.deletes[0], '25', 'oldest first (id 25 is the oldest)');
    const msg = sb.__log.confirms[0].message;
    ok(/25 rows are older than/.test(msg) && /Delete the oldest 20 now/.test(msg) && /5 more would remain/.test(msg), msg);
    ok(/\d{2} \w+ \d{4}/.test(msg), 'cutoff date in the message: ' + msg);
    eq(JSON.parse(sb.__log.created[0].Message).remaining, 5, 'audit remaining');
    ok(/Deleted 20 old rows/.test(sb.__log.toasts[0].m) && /5 older rows remain: run again/.test(sb.__log.toasts[0].m), sb.__log.toasts[0].m);
    eq([sb.__log.toasts[0].type, sb.__log.renders, sb.__log.loading, sb.__log.cleared], ['success', ['datahealth'], 1, 1], 'success, re-render, button state');
  });

  await check('AC12 click: no "remaining" line when everything fits in one run', async () => {
    const sb = makeCtx({ rows: old(4) });
    await loadOs(sb);
    await sb.dhPurgeDiagnostics();
    ok(!/would remain/.test(sb.__log.confirms[0].message), sb.__log.confirms[0].message);
    ok(!/remain: run again/.test(sb.__log.toasts[0].m), sb.__log.toasts[0].m);
  });

  await check('AC11 click: a refused delete (403) is reported as an error, never as success', async () => {
    const sb = makeCtx({ rows: old(12), deleteItem: async () => { throw status(403, 'Access denied'); } });
    await loadOs(sb);
    await sb.dhPurgeDiagnostics();
    eq(sb.__log.toasts[0].type, 'error', 'error toast');
    ok(/Deleted 0 old rows/.test(sb.__log.toasts[0].m) && /Stopped: Access denied/.test(sb.__log.toasts[0].m), sb.__log.toasts[0].m);
    eq(sb.__log.deletes.length, 10, 'aborted after the first chunk');
  });

  await check('AC11 click: restricted-list denial and a read error delete nothing', async () => {
    const d = makeCtx({ rows: [], denied: true });
    await loadOs(d);
    await d.dhPurgeDiagnostics();
    ok(/No access/.test(d.__log.toasts[0].m) && d.__log.deletes.length === 0, 'denied');
    const r = makeCtx({});
    r.getItems = async () => { throw new Error('graph down'); };
    await loadOs(r);
    await r.dhPurgeDiagnostics();
    ok(/Nothing was deleted/.test(r.__log.toasts[0].m) && r.__log.deletes.length === 0, 'read error');
  });

  await check('AC13 the retention panel and the Error Telemetry sentence read the window from CONFIG', async () => {
    const sb = makeCtx();
    await loadOs(sb);
    const panel = vm.runInContext('_dhRenderDiagRetentionHtml()', sb);
    ok(/Diagnostics retention/.test(panel) && /older than 90 days/.test(panel) && /1,000 rows/.test(panel) && /dhPurgeDiagnostics/.test(panel), panel);
    ok(!/style=/.test(panel), 'no inline styles');
    const tel = vm.runInContext('_dhRenderErrorTelemetryHtml({ diagList: [] })', sb);
    ok(/older than\s+90 days can be purged/.test(tel) && !/never deleted/.test(tel), tel);
  });

  return results;
}

module.exports = { run };
