// tests/list-growth-check.js - N-565 (R4-3 / S-11): Node-side checks of list growth telemetry: the monthly
// record (create / baseline-added / exists), the delta-baseline read, the Admin gate, the Data Health
// recording step and the rendered panel. Run by tests/run.js after tests/diag-retention-check.js, in the same
// totals and exit code. They need async and stubs, so the synchronous ASSERTIONS list cannot hold them; the
// pure parts are in tests/assert-list-growth.js.
//
// Each check builds a fresh vm context holding the REAL js/config.js, js/list-growth.js, js/api-admin.js and
// js/os-admin.js behind stubbed Graph helpers and an in-memory ListGrowth list. Nothing touches a network.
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

const THIS_MONTH = (() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); })();

// opts.rows: initial ListGrowth rows; opts.role; opts.roleThrows; opts.session: { key: string };
// opts.getThrows / opts.createThrows: reject that call.
function makeCtx(opts = {}) {
  const log = { getItems: [], created: [], updated: [], invalidated: [] };
  const store = (opts.rows || []).map(r => Object.assign({}, r));
  const sb = {
    console: { log() {}, warn() {}, error() {}, debug() {} },
    getCurrentUser: () => ({ email: 'chris@example.com' }),
    getEffectiveRole: async () => { if (opts.roleThrows) throw new Error('lookup down'); return opts.role || 'admin'; },
    hasFullConfigPanel: role => role === 'admin',
    _cacheInvalidate: l => log.invalidated.push(l),
    _deltaKey: l => 'newton_delta_' + l,   // the real one is graph-client.js (not loaded here)
    sessionStorage: { getItem: k => (opts.session && k in opts.session ? opts.session[k] : null) },
    getItems: async (l, f, s) => { log.getItems.push([l, f, s]); if (opts.getThrows) throw new Error('404 list not found'); return store.map(r => Object.assign({}, r)); },
    createItem: async (l, f) => { if (opts.createThrows) throw new Error('403'); log.created.push([l, f]); store.push(Object.assign({ id: String(store.length + 1) }, f)); return {}; },
    updateItem: async (l, id, f) => { log.updated.push([l, id, f]); const r = store.find(x => x.id === id); Object.assign(r, f); return {}; },
    wasListDenied: () => false,
    toast: () => {}, confirmModal: async () => true, setButtonLoading() {}, clearButtonLoading() {},
    renderOsAdminPage: async () => {},
    act: n => ` data-act="${n}"`, registerActions: () => {}, escHtml: s => String(s), debounce: fn => fn,
    emptyStateRow: o => `<tr><td colspan="${o.colspan}">${o.message}</td></tr>`,
  };
  vm.createContext(sb);
  const load = f => vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), sb, { filename: f });
  load('config.js');
  load('admin-os-config.js');   // N-583: os-admin.js reads CONFIG.ADMIN_OS at load
  load('list-growth.js');
  load('diag-retention.js');
  load('api-admin.js');
  sb.__log = log;
  sb.__store = store;
  sb.__loadOs = () => { load('health-reads.js'); load('os-admin.js'); sb.renderOsAdminPage = async () => {}; };
  return sb;
}

const row = (month, counts, baselines, extra) => Object.assign({
  id: 'r-' + month, Title: month, RecordedAt: month + '-02T09:00:00.000Z',
  Counts: JSON.stringify(counts), BaselineBytes: JSON.stringify(baselines || {}),
}, extra || {});

async function run() {
  const results = [];
  async function check(name, fn) {
    try { await fn(); results.push({ name: 'N-565 ' + name, ok: true }); } catch (e) {
      results.push({ name: 'N-565 ' + name, ok: false, message: e && e.message ? e.message : String(e) });
    }
  }

  await check('AC7 readDeltaBaselineSizes: string lengths of the enrolled lists; {} when sessionStorage is absent; no Graph call', async () => {
    const sb = makeCtx({ session: { newton_delta_WeeklyActivity: 'x'.repeat(1234), newton_delta_Other: 'zz' } });
    eq(sb.readDeltaBaselineSizes(), { WeeklyActivity: 1234 }, 'only enrolled lists, no Placements entry');
    eq(sb.__log.getItems.length, 0, 'no read');
    const none = makeCtx();
    eq(none.readDeltaBaselineSizes(), {}, 'nothing stored');
    const gone = makeCtx(); delete gone.sessionStorage;
    eq(gone.readDeltaBaselineSizes(), {}, 'no sessionStorage (Node / private mode)');
  });

  await check('AC8 recordListGrowthSnapshot: no row this month -> one create with counts and baselines', async () => {
    const sb = makeCtx({ rows: [row('2020-01', { A: 1 })] });
    const r = await sb.recordListGrowthSnapshot({ A: 5, B: null, C: 7 }, { WeeklyActivity: 100 });
    eq(r, 'created', 'status');
    eq(sb.__log.created.length, 1, 'one create');
    const f = sb.__log.created[0][1];
    eq([sb.__log.created[0][0], f.Title, f.Counts, f.BaselineBytes], ['ListGrowth', THIS_MONTH, '{"A":5,"C":7}', '{"WeeklyActivity":100}'], 'fields');
    ok(sb.__log.invalidated.includes('ListGrowth'), 'cache cleared before the read');
  });

  await check('AC8 recordListGrowthSnapshot: row exists with baselines -> no write; empty BaselineBytes + live baseline -> only BaselineBytes updated', async () => {
    const has = makeCtx({ rows: [row(THIS_MONTH, { A: 1 }, { WeeklyActivity: 50 })] });
    eq(await has.recordListGrowthSnapshot({ A: 9 }, { WeeklyActivity: 999 }), 'exists', 'exists');
    eq([has.__log.created.length, has.__log.updated.length], [0, 0], 'no write');
    const empty = makeCtx({ rows: [row(THIS_MONTH, { A: 1 }, {})] });
    eq(await empty.recordListGrowthSnapshot({ A: 9 }, { WeeklyActivity: 999 }), 'baseline-added', 'baseline-added');
    eq(empty.__log.updated.length, 1, 'one update');
    eq(Object.keys(empty.__log.updated[0][2]), ['BaselineBytes'], 'only BaselineBytes is written');
    eq(empty.__log.updated[0][2].BaselineBytes, '{"WeeklyActivity":999}', 'live size');
    const noLive = makeCtx({ rows: [row(THIS_MONTH, { A: 1 }, {})] });
    eq(await noLive.recordListGrowthSnapshot({ A: 9 }, {}), 'exists', 'no live baseline -> exists');
    eq(noLive.__log.updated.length, 0, 'no write');
    eq(await makeCtx().recordListGrowthSnapshot({}, {}), 'skipped', 'nothing to record');
  });

  await check('AC13 recording twice in one month creates one row; Counts and RecordedAt are never rewritten', async () => {
    const sb = makeCtx();
    eq(await sb.recordListGrowthSnapshot({ A: 1 }, {}), 'created', 'first');
    eq(await sb.recordListGrowthSnapshot({ A: 99 }, {}), 'exists', 'second');
    eq(await sb.recordListGrowthSnapshot({ A: 99 }, { WeeklyActivity: 5 }), 'baseline-added', 'third adds only the baseline');
    eq(sb.__store.length, 1, 'one row');
    eq(JSON.parse(sb.__store[0].Counts), { A: 1 }, 'first counts kept');
    ok(sb.__log.updated.every(u => !('Counts' in u[2]) && !('RecordedAt' in u[2])), 'no update touches Counts / RecordedAt');
  });

  await check('AC9 checkListGrowthWriteAllowed: Admin passes; another role and a thrown lookup fail closed', async () => {
    eq((await makeCtx({ role: 'admin' }).checkListGrowthWriteAllowed()).ok, true, 'admin');
    eq((await makeCtx({ role: 'dm' }).checkListGrowthWriteAllowed()).ok, false, 'not admin');
    eq((await makeCtx({ roleThrows: true }).checkListGrowthWriteAllowed()).ok, false, 'thrown lookup');
  });

  const LISTS = ['Roles', 'Placements', 'WeeklyActivity', 'ListGrowth'];

  await check('AC10 _dhFetchListGrowth: records for an Admin; a null count on a readable list -> incomplete, no write; a denied list is omitted and does not block; non-admin -> read-only', async () => {
    const a = makeCtx(); a.__loadOs();
    const g = await a._dhFetchListGrowth(LISTS, [10, 20, 30, 0], [false, false, false, false]);
    eq(g.status, 'created', 'recorded');
    eq(JSON.parse(a.__log.created[0][1].Counts), { ListGrowth: 0, Placements: 20, Roles: 10, WeeklyActivity: 30 }, 'counts');
    eq(g.rows.length, 1, 'history read back');

    const inc = makeCtx(); inc.__loadOs();
    eq((await inc._dhFetchListGrowth(LISTS, [10, null, 30, 0], [false, false, false, false])).status, 'incomplete', 'failed count');
    eq(inc.__log.created.length, 0, 'nothing written');

    const den = makeCtx(); den.__loadOs();
    const gd = await den._dhFetchListGrowth(LISTS, [10, null, 30, 0], [false, true, false, false]);
    eq(gd.status, 'created', 'denied list does not block');
    eq(JSON.parse(den.__log.created[0][1].Counts), { ListGrowth: 0, Roles: 10, WeeklyActivity: 30 }, 'denied list absent, not zero');

    const ro = makeCtx({ role: 'dm' }); ro.__loadOs();
    eq((await ro._dhFetchListGrowth(LISTS, [1, 2, 3, 0], [false, false, false, false])).status, 'read-only', 'non-admin');
    eq(ro.__log.created.length, 0, 'no write');
  });

  await check('N-608 _dhFetchListGrowth / _dhFetchLists with record: false -> status skipped, no write, history still read; without opts it still records', async () => {
    const p = makeCtx({ rows: [row('2020-01', { A: 1 })] }); p.__loadOs();
    const g = await p._dhFetchListGrowth(LISTS, [10, 20, 30, 0], [false, false, false, false], { record: false });
    eq(g.status, 'skipped', 'phone: not recorded');
    eq(p.__log.created.length + p.__log.updated.length, 0, 'phone: no write');
    eq(g.rows.length, 1, 'phone: history still read back');
    const same = makeCtx(); same.__loadOs();
    eq((await same._dhFetchListGrowth(LISTS, [10, 20, 30, 0], [false, false, false, false], {})).status, 'created', 'an empty opts still records');
    const hr = fs.readFileSync(path.join(JS, 'health-reads.js'), 'utf8');
    ok(/_dhFetchListGrowth\(lists, counts, deniedLists, opts\)/.test(hr) && /async function _dhFetchLists\(opts\)/.test(hr), '_dhFetchLists passes opts to the growth step');
  });

  await check('AC12 _dhFetchListGrowth: a missing list or a throwing call never throws; status failed, rows []', async () => {
    const miss = makeCtx({ getThrows: true }); miss.__loadOs();
    const g = await miss._dhFetchListGrowth(LISTS, [1, 2, 3, null], [false, false, false, false]);
    eq([g.status, g.rows], ['failed', []], 'missing ListGrowth list (its own null count does not make it "incomplete")');
    const cr = makeCtx({ createThrows: true }); cr.__loadOs();
    eq((await cr._dhFetchListGrowth(LISTS, [1, 2, 3, 0], [false, false, false, false])).status, 'failed', 'create rejected');
    const html = cr._dhRenderListGrowthHtml({ lists: LISTS, counts: [1, 2, 3, 0], growth: { rows: [], status: 'failed', month: '2026-12', liveBaselines: {} } });
    ok(/Could not record 2026-12/.test(html) && /No history recorded yet/.test(html), 'panel degrades to the status and an empty state');
  });

  await check('AC11 _dhRenderListGrowthHtml: forecast from history, Amber at/over, not-enough-history, triggers, baselines block only when known', async () => {
    const sb = makeCtx(); sb.__loadOs();
    const rows = [
      row('2026-10', { Roles: 3700, Placements: 100, WeeklyActivity: 1400, Flat: 50 }),
      row('2026-11', { Roles: 3800, Placements: 100, WeeklyActivity: 1450, Flat: 50 }),
      row('2026-12', { Roles: 3900, Placements: 100, WeeklyActivity: 1500, Flat: 50, Solo: 1 }, { WeeklyActivity: 1100000 }),
    ];
    const lists = ['Flat', 'Placements', 'Roles', 'Solo', 'WeeklyActivity'];
    const html = sb._dhRenderListGrowthHtml({ lists, counts: [50, 100, 3900, 1, 1500], growth: { rows, status: 'exists', month: '2026-12', liveBaselines: {} } });
    ok(/Already recorded for 2026-12/.test(html), 'status line');
    ok(/<td>Roles<\/td>\s*<td>3,900<\/td>\s*<td>\+100<\/td>\s*<td>~1 month<\/td>/.test(html), 'Roles: +100 per month, ~1 month to 4,000');
    ok(/<td>Flat<\/td>\s*<td>50<\/td>\s*<td>0<\/td>\s*<td><span class="dh-muted">Not growing<\/span>/.test(html), 'flat list');
    ok(/<td>Solo<\/td>[\s\S]*?Not enough history/.test(html), 'one snapshot -> not enough history');
    ok(/WeeklyActivity rows<\/td>\s*<td>1,500<\/td>\s*<td>1,500<\/td>\s*<td>N-140 \/ N-158<\/td>\s*<td><span class="dh-badge dh-badge-warn">Reached/.test(html), 'WeeklyActivity trigger reached at 1,500');
    ok(/Placements rows<\/td>\s*<td>100<\/td>\s*<td>4,000<\/td>[\s\S]*?Not reached/.test(html), 'Placements not reached, threshold from config');
    ok(/<h4>Delta baselines<\/h4>/.test(html) && /1,074 KB/.test(html) && /1,024 KB/.test(html), 'baselines block: size and the 1 MB threshold');
    ok(/Placements delta baseline<\/td>\s*<td><span class="dh-muted">Not measured/.test(html), 'a list with no baseline is "Not measured", not 0');
    const over = sb._dhRenderListGrowthHtml({ lists: ['Roles'], counts: [4100], growth: { rows, status: 'exists', month: '2026-12', liveBaselines: {} } });
    ok(/At or over 4,000/.test(over) && !/~\d+ months?/.test(over), 'at/over the threshold: Amber badge, no month count');
    const noBase = sb._dhRenderListGrowthHtml({ lists: ['Roles'], counts: [3900], growth: { rows: [row('2026-12', { Roles: 3900 })], status: 'created', month: '2026-12', liveBaselines: {} } });
    ok(!/<h4>Delta baselines<\/h4>/.test(noBase), 'no baselines block when none is known');
    const live = sb._dhRenderListGrowthHtml({ lists: ['Roles'], counts: [3900], growth: { rows: [row('2026-12', { Roles: 3900 })], status: 'created', month: '2026-12', liveBaselines: { Placements: 2048 } } });
    ok(/<h4>Delta baselines<\/h4>/.test(live) && /2 KB/.test(live), 'a live tab baseline is shown and wins over the snapshot');
  });

  return results;
}

module.exports = { run };
