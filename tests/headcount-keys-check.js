// tests/headcount-keys-check.js - N-579 (R4-6b / S-1): Node-side checks of the RoleHeadcount idempotency key:
// HeadcountKey on every create, the clash -> fresh re-read -> renumber -> retry loop in
// _createKeyedHeadcountRow (createHeadcount, createHeadcountRows). Run by tests/run.js after
// tests/survey-completions-check.js, in the same totals and exit code. They need async and stubs, so the
// synchronous ASSERTIONS list cannot hold them; the pure parts are in tests/assert-headcount-keys.js.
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
async function rejects(p) {
  try { await p; } catch (e) { return e; }
  throw new Error('expected a rejection');
}

// opts:
//   rows          RoleHeadcount rows the reads return (mutable; a successful create is appended)
//   rival(f)      called on each create before it lands; return a row to simulate another writer that
//                 took this number first: the row joins `rows` and the create is refused with a clash
//   createThrows(f) -> Error|undefined (a non-clash failure); updateItem(id, f) -> Error|undefined
//   role; roleThrows; confirm; denied; auditThrows
function makeCtx(opts = {}) {
  const rows = (opts.rows || []).map(r => Object.assign({}, r));
  const log = { created: [], attempts: [], updated: [], getItems: [], invalidated: [], diag: [], toasts: [], confirms: [], renders: [], syncs: [], order: [] };
  const sb = {
    console: { log() {}, warn() {}, error() {}, debug() {}, info() {} },
    navigator: { userAgent: 'test-agent' },
    event: { target: { id: 'btn' } },
    setTimeout, clearTimeout,
    registerActions: () => {},
    debounce: fn => fn,
    emptyStateRow: () => '',
  };
  vm.createContext(sb);
  const load = f => vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), sb, { filename: f });
  ['config.js', 'utils.js', 'headcount.js', 'graph-client.js', 'api-headcount.js'].forEach(load);
  Object.assign(sb, {
    getCurrentUser: () => ({ email: 'Chris@Example.com' }),
    getEffectiveRole: async () => { if (opts.roleThrows) throw new Error('lookup down'); return opts.role || 'admin'; },
    hasFullConfigPanel: role => role === 'admin',
    wasListDenied: () => !!opts.denied,
    toast: (m, o) => log.toasts.push({ m, type: o && o.type }),
    confirmModal: async o => { log.confirms.push(o); return opts.confirm !== false; },
    setButtonLoading: () => {},
    clearButtonLoading: () => {},
    renderOsAdminPage: async p => { log.renders.push(p); },
    act: n => ` data-act="${n}"`,
    _cacheInvalidate: l => { log.invalidated.push(l); log.order.push('inv:' + l); },
    getItems: async (l, f, s) => {
      log.getItems.push([l, f, s]);
      log.order.push('read:' + l);
      const m = /fields\/RoleID eq (\d+)/.exec(f || '');
      return rows.filter(r => !m || String(r.RoleID) === m[1]).map(r => Object.assign({}, r));
    },
    createItem: async (l, f) => {
      log.attempts.push([l, Object.assign({}, f)]);
      log.order.push('create:' + f.Sequence);
      const e = opts.createThrows && opts.createThrows(f);
      if (e) throw e;
      const taken = opts.rival && opts.rival(f);
      if (taken) { rows.push(taken); throw clash(); }
      const row = Object.assign({ id: String(500 + log.created.length) }, f);
      rows.push(row);
      log.created.push([l, f]);
      return { id: row.id, fields: Object.assign({}, f) };
    },
    updateItem: async (l, id, f) => {
      log.order.push('update:' + l);
      const e = opts.updateItem && opts.updateItem(String(id), f);
      if (e) throw e;
      log.updated.push([l, String(id), f]);
      return {};
    },
    syncRoleOpenDate: async roleId => { log.syncs.push(roleId); return { changed: false }; },
    createDiagnostic: async f => { if (opts.auditThrows) throw new Error('403'); log.diag.push(f); return {}; },
  });
  sb.__log = log;
  sb.__rows = rows;
  return sb;
}

async function run() {
  const results = [];
  async function check(name, fn) {
    try { await fn(); results.push({ name: 'N-579 ' + name, ok: true }); } catch (e) {
      results.push({ name: 'N-579 ' + name, ok: false, message: e && e.message ? e.message : String(e) });
    }
  }
  const role7 = [{ id: '1', RoleID: 7, ProjectID: 5, Sequence: 1 }, { id: '2', RoleID: 7, ProjectID: 5, Sequence: 2 }];

  // ── creates ─────────────────────────────────────────────────────────
  await check('AC3 createHeadcount: fresh read, then one create carrying HeadcountKey = RoleID|Sequence; Status and fields kept; one sync', async () => {
    const sb = makeCtx({ rows: role7 });
    await sb.createHeadcount({ RoleID: '7', ProjectID: 5, Backfill: true, OpenDate: '2026-12-01T12:00:00Z' });
    eq(sb.__log.order.slice(0, 3), ['inv:RoleHeadcount', 'read:RoleHeadcount', 'create:3'], 'cache cleared before the numbering read');
    eq(sb.__log.created, [['RoleHeadcount', { Status: 'Open', RoleID: 7, ProjectID: 5, Backfill: true, OpenDate: '2026-12-01T12:00:00Z',
      Title: 'Headcount 3', Sequence: 3, HeadcountKey: '7|3' }]], 'body');
    eq(sb.__log.syncs, [7], 'one sync');
  });

  await check('AC3 createHeadcountRows: fresh read; every row carries its own key; ProjectID parsed; Status Open', async () => {
    const sb = makeCtx({ rows: role7 });
    const out = await sb.createHeadcountRows('7', '5', 2, { Notes: 'n', Backfill: undefined });
    eq(sb.__log.order.slice(0, 2), ['inv:RoleHeadcount', 'read:RoleHeadcount'], 'fresh read first');
    eq(sb.__log.created.map(c => [c[1].Sequence, c[1].Title, c[1].HeadcountKey, c[1].ProjectID, c[1].Status, c[1].Notes, 'Backfill' in c[1]]),
      [[3, 'Headcount 3', '7|3', 5, 'Open', 'n', false], [4, 'Headcount 4', '7|4', 5, 'Open', 'n', false]], 'rows');
    eq([out.length, sb.__log.syncs], [2, [7]], 'returned rows, one sync');
  });

  await check('AC4 clash on the first create: cache cleared, role re-read, retried with the next free number, new Title and key; never an update', async () => {
    let first = true;
    const sb = makeCtx({ rows: role7, rival: f => (first ? (first = false, { id: '99', RoleID: 7, Sequence: f.Sequence }) : null) });
    const created = await sb.createHeadcount({ RoleID: 7, ProjectID: 5 });
    eq(sb.__log.attempts.map(a => [a[1].Sequence, a[1].Title, a[1].HeadcountKey]), [[3, 'Headcount 3', '7|3'], [4, 'Headcount 4', '7|4']], 'attempts');
    eq(sb.__log.order.slice(2, 5), ['create:3', 'inv:RoleHeadcount', 'read:RoleHeadcount'], 'invalidate then re-read after the clash');
    eq(sb.__log.updated.length, 0, 'no update');
    eq([created.fields.Sequence, sb.__log.syncs], [4, [7]], 'the created row, one sync');
  });

  await check('AC4 a re-read that does not yet show the rival row still moves at least one number up', async () => {
    let n = 0;
    const sb = makeCtx({ rows: role7, rival: f => (n++ === 0 ? { id: '99', RoleID: 8, Sequence: 1 } : null) });   // rival row not on this role's read
    await sb.createHeadcount({ RoleID: 7, ProjectID: 5 });
    eq(sb.__log.attempts.map(a => a[1].Sequence), [3, 4], 'never re-sends the refused number');
  });

  await check('AC5 clash on every attempt: rejects with headcountNumberClash after keyClashAttempts creates; no sync, no update', async () => {
    const sb = makeCtx({ rows: role7, rival: f => ({ id: 'r' + f.Sequence, RoleID: 7, Sequence: f.Sequence }) });
    const e = await rejects(sb.createHeadcount({ RoleID: 7, ProjectID: 5 }));
    eq([e.headcountNumberClash, e.noRetry], [true, true], 'error flags');
    eq(sb.__log.attempts.length, vm.runInContext('CONFIG.HEADCOUNT.keyClashAttempts', sb), 'attempts');
    eq([sb.__log.syncs.length, sb.__log.updated.length], [0, 0], 'nothing else written');
  });

  await check('AC5 a non-clash error propagates as the same object, with no retry', async () => {
    const boom = status(400, 'Field HeadcountKey does not exist');
    boom.graphCode = 'invalidRequest';
    const sb = makeCtx({ rows: role7, createThrows: () => boom });
    const e = await rejects(sb.createHeadcount({ RoleID: 7, ProjectID: 5 }));
    eq([e === boom, sb.__log.attempts.length], [true, 1], 'same error, one attempt');
  });

  await check('AC6 createHeadcountRows(3) where the 2nd create clashes once: 3 rows, the 3rd one above the 2nd final number, one sync', async () => {
    let fired = false;
    const sb = makeCtx({ rows: role7, rival: f => (f.Sequence === 4 && !fired ? (fired = true, { id: '99', RoleID: 7, Sequence: 4 }) : null) });
    const out = await sb.createHeadcountRows(7, 5, 3, {});
    eq(sb.__log.created.map(c => c[1].Sequence), [3, 5, 6], 'numbers');
    eq(sb.__log.created.map(c => c[1].HeadcountKey), ['7|3', '7|5', '7|6'], 'keys follow');
    eq([out.length, sb.__log.syncs], [3, [7]], 'three rows returned, one sync');
  });

  await check('AC7 createHeadcountRows: a non-clash failure after one row landed syncs, sets err.created = 1, rethrows; an exhausted clash counts landed rows only', async () => {
    const sb = makeCtx({ rows: role7, createThrows: f => (f.Sequence === 4 ? status(503) : undefined) });
    const e = await rejects(sb.createHeadcountRows(7, 5, 3, {}));
    eq([e.status, e.created, sb.__log.syncs], [503, 1, [7]], 'non-clash');
    const sb2 = makeCtx({ rows: role7, rival: f => (f.Sequence >= 4 ? { id: 'r' + f.Sequence, RoleID: 7, Sequence: f.Sequence } : null) });
    const e2 = await rejects(sb2.createHeadcountRows(7, 5, 3, {}));
    eq([e2.headcountNumberClash, e2.created, sb2.__log.syncs], [true, 1, [7]], 'exhausted clash');
  });

  // ── Load order ──────────────────────────────────────────────────────
  await check('AC19 shells (N-579-retire): no shell loads a headcount key audit; not in CONFIG.MCP.scripts', async () => {
    const src = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
    const shells = fs.readdirSync(ROOT).filter(f => f.endsWith('.html'));
    eq(shells.filter(f => /src="js\/(headcount|survey)-key-audit\.js"/.test(src(f))), [], 'no shell loads a key audit');
    const cfg = fs.readFileSync(path.join(JS, 'config.js'), 'utf8').replace(/\/\/.*$/gm, '');
    ok(!/headcount-key-audit/.test(cfg), 'not in CONFIG.MCP.scripts');
  });

  return results;
}

module.exports = { run };
