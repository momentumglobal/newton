// tests/headcount-keys-check.js - N-579 (R4-6b / S-1): Node-side checks of the RoleHeadcount idempotency key:
// HeadcountKey on every create, the clash -> fresh re-read -> renumber -> retry loop in
// _createKeyedHeadcountRow (createHeadcount, createHeadcountRows), the one-off renumber / backfill writers,
// the audit row, the Admin gate and the Data Health card. Run by tests/run.js after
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
  ['config.js', 'utils.js', 'headcount.js', 'graph-client.js', 'diag-retention.js', 'api-admin.js', 'api-headcount.js', 'headcount-key-audit.js'].forEach(load);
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

  // ── one-off writers ─────────────────────────────────────────────────
  await check('getHeadcountKeyAuditRows: cache cleared first, then one read of every RoleHeadcount row', async () => {
    const sb = makeCtx({ rows: role7 });
    const rows = await sb.getHeadcountKeyAuditRows();
    eq(sb.__log.order, ['inv:RoleHeadcount', 'read:RoleHeadcount'], 'fresh full read');
    eq([rows.length, sb.__log.getItems[0][1] || ''], [2, ''], 'no filter');
  });

  await check('AC14 renumberHeadcountRows: PATCH { Sequence, Title, HeadcountKey } only, in chunks; one failure does not stop the rest; never deletes', async () => {
    const plan = Array.from({ length: 25 }, (_, i) => ({ id: String(i + 1), roleId: 7, from: 1, to: 10 + i, key: '7|' + (10 + i) }));
    const sb = makeCtx({ updateItem: id => (id === '5' ? status(500, 'boom') : undefined) });
    sb.deleteItem = async () => { throw new Error('must not delete'); };
    const r = await sb.renumberHeadcountRows(plan);
    eq([r.planned, r.moved, r.failed, r.leftover, r.firstError], [25, 24, 1, ['5'], 'boom'], 'result');
    eq(sb.__log.updated[0], ['RoleHeadcount', '1', { Sequence: 10, Title: 'Headcount 10', HeadcountKey: '7|10' }], 'body');
    ok(sb.__log.updated.every(u => Object.keys(u[2]).join() === 'Sequence,Title,HeadcountKey'), 'three fields only');
    eq(sb.__log.syncs.length, 0, 'no OpenDate sync');
  });

  await check('AC15 writeHeadcountKeys: PATCH HeadcountKey only, in chunks; a clash counts as failed and is not retried; an all-failed chunk aborts', async () => {
    const items = Array.from({ length: 25 }, (_, i) => ({ id: String(i + 1), key: '7|' + (i + 1) }));
    const sb = makeCtx({ updateItem: id => (id === '5' ? clash() : undefined) });
    const r = await sb.writeHeadcountKeys(items);
    eq([r.written, r.failed, r.aborted], [24, 1, false], 'result');
    ok(sb.__log.updated.every(u => u[0] === 'RoleHeadcount' && Object.keys(u[2]).join() === 'HeadcountKey'), 'body is HeadcountKey only');
    const sb2 = makeCtx({ updateItem: id => (Number(id) > 10 ? status(403, 'Access denied') : undefined) });
    const r2 = await sb2.writeHeadcountKeys(Array.from({ length: 35 }, (_, i) => ({ id: String(i + 1), key: 'k' })));
    eq([r2.written, r2.failed, r2.aborted, sb2.__log.updated.length], [10, 10, true, 10], 'abort');
  });

  await check('checkHeadcountKeyToolAllowed: Admin passes; another role and a thrown lookup fail closed', async () => {
    eq((await makeCtx({ role: 'admin' }).checkHeadcountKeyToolAllowed()).ok, true, 'admin');
    eq((await makeCtx({ role: 'dm' }).checkHeadcountKeyToolAllowed()).ok, false, 'not admin');
    const t = await makeCtx({ roleThrows: true }).checkHeadcountKeyToolAllowed();
    ok(t.ok === false && t.reason.length > 0, 'thrown lookup');
  });

  await check('writeHeadcountKeyAudit: ErrorType renumber/backfill, Status audit, task N-579; a rejection only warns', async () => {
    const sb = makeCtx();
    await sb.writeHeadcountKeyAudit('renumber', { planned: 1, moved: 1, failed: 0, leftover: [], moves: [['2', 1, 6]] });
    const f = sb.__log.diag[0];
    eq([f.Title, f.ErrorType, f.Status, f.Module, f.Page, f.Stack], ['headcount-key-renumber', 'renumber', 'audit', 'admin', 'datahealth', ''], 'row');
    eq(JSON.parse(f.Message).task, 'N-579', 'task in message');
    await makeCtx({ auditThrows: true }).writeHeadcountKeyAudit('backfill', { planned: 1 });
  });

  // ── Data Health card ────────────────────────────────────────────────
  async function loadOs(sb) {
    vm.runInContext(fs.readFileSync(path.join(JS, 'os-admin.js'), 'utf8'), sb, { filename: 'os-admin.js' });
    sb.renderOsAdminPage = async p => { sb.__log.renders.push(p); };   // os-admin.js declares the real one
  }
  const rowsClash = [
    { id: '9', RoleID: 7, Sequence: 2, HeadcountKey: '' },
    { id: '10', RoleID: 7, Sequence: 2, HeadcountKey: '' },
    { id: '11', RoleID: 7, Sequence: 3, HeadcountKey: '' },
  ];
  const reads = sb => sb.__log.getItems.filter(g => g[0] === 'RoleHeadcount').length;

  await check('AC16 card: rendering reads nothing; Check reads once and shows counts, the clash and the planned move', async () => {
    const sb = makeCtx({ rows: rowsClash });
    await loadOs(sb);
    const html0 = sb._dhRenderHeadcountKeysHtml();
    ok(/Check keys and clashes/.test(html0) && reads(sb) === 0, 'no read on render');
    await sb.dhHkCheck();
    eq(reads(sb), 1, 'one read on Check');
    const html = sb._dhRenderHeadcountKeysHtml();
    ok(/3 rows/.test(html) && /1 clash\./.test(html) && /9, 10/.test(html) && /10 → 4/.test(html), 'counts, clash, move');
    ok(/Renumber 1 headcount/.test(html), 'renumber button');
    ok(/disabled/.test(html) && /Renumber clashes first/.test(html), 'Write keys disabled while a clash exists');
    eq(sb.__log.renders, ['datahealth'], 'page re-rendered');
  });

  await check('AC16 card: a denied or failed read is a Query error, never zero clashes', async () => {
    const sb = makeCtx({ rows: [], denied: true });
    await loadOs(sb);
    await sb.dhHkCheck();
    ok(/Query error/.test(sb._dhRenderHeadcountKeysHtml()), 'denied');
    const sb2 = makeCtx();
    await loadOs(sb2);
    sb2.getItems = async () => { throw new Error('column does not exist'); };
    await sb2.dhHkCheck();
    ok(/Query error/.test(sb2._dhRenderHeadcountKeysHtml()) && /HeadcountKey column/.test(sb2._dhRenderHeadcountKeysHtml()), 'failed read');
  });

  await check('AC16 card: Renumber re-checks Admin, confirms (listing the moves), PATCHes the move, writes one audit row, toasts and re-runs the check', async () => {
    const sb = makeCtx({ rows: rowsClash });
    await loadOs(sb);
    await sb.dhHkCheck();
    await sb.dhHkRenumber();
    eq(sb.__log.confirms.length, 1, 'confirm first');
    ok(/Headcount id 10 on role 7: 2 → 4/.test(sb.__log.confirms[0].message), 'confirm lists the move');
    eq(sb.__log.updated, [['RoleHeadcount', '10', { Sequence: 4, Title: 'Headcount 4', HeadcountKey: '7|4' }]], 'only the non-keep row moved');
    eq(sb.__log.diag.map(d => d.ErrorType), ['renumber'], 'one audit row');
    ok(sb.__log.toasts.some(t => /Renumbered 1 headcount/.test(t.m) && t.type === 'success'), 'toast');
    eq(reads(sb), 2, 'check re-run');
  });

  await check('AC16 card: Renumber declined at the confirm writes nothing', async () => {
    const sb = makeCtx({ rows: rowsClash, confirm: false });
    await loadOs(sb);
    await sb.dhHkCheck();
    await sb.dhHkRenumber();
    eq([sb.__log.updated.length, sb.__log.diag.length], [0, 0], 'nothing happened');
  });

  await check('AC16 card: a non-admin (and a failed role lookup) is refused at click: no confirm, no write, reason toasted', async () => {
    for (const o of [{ role: 'dm' }, { roleThrows: true }]) {
      const sb = makeCtx(Object.assign({ rows: rowsClash }, o));
      await loadOs(sb);
      await sb.dhHkCheck();
      await sb.dhHkRenumber();
      eq([sb.__log.confirms.length, sb.__log.updated.length, sb.__log.diag.length], [0, 0, 0], 'refused: ' + JSON.stringify(o));
      ok(sb.__log.toasts.some(t => t.type === 'error' && t.m.length > 0), 'reason toasted');
    }
  });

  await check('AC16 card: Write keys is refused while a clash exists; after a clean audit it writes the keys, one audit row, then re-checks', async () => {
    const dup = makeCtx({ rows: rowsClash });
    await loadOs(dup);
    await dup.dhHkCheck();
    await dup.dhHkWrite();
    eq([dup.__log.updated.length, dup.__log.confirms.length], [0, 0], 'blocked');
    const clean = makeCtx({ rows: [rowsClash[0], rowsClash[2]] });
    await loadOs(clean);
    await clean.dhHkCheck();
    await clean.dhHkWrite();
    eq(clean.__log.updated.map(u => [u[1], u[2]]), [['9', { HeadcountKey: '7|2' }], ['11', { HeadcountKey: '7|3' }]], 'keys written');
    eq(clean.__log.diag.map(d => d.ErrorType), ['backfill'], 'one audit row');
    ok(clean.__log.toasts.some(t => /Wrote 2 keys/.test(t.m) && t.type === 'success'), 'toast');
    eq(reads(clean), 2, 'check re-run');
  });

  // ── Load order ──────────────────────────────────────────────────────
  await check('AC19 shells: admin.html loads headcount-key-audit.js after survey-key-audit.js and before os-admin.js; no other shell; not in CONFIG.MCP.scripts', async () => {
    const src = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
    const idx = (html, name) => html.indexOf('src="js/' + name + '"');
    const admin = src('admin.html');
    ok(idx(admin, 'survey-key-audit.js') > -1 && idx(admin, 'survey-key-audit.js') < idx(admin, 'headcount-key-audit.js'), 'after survey-key-audit.js');
    ok(idx(admin, 'headcount-key-audit.js') < idx(admin, 'os-admin.js'), 'before os-admin.js');
    ok(idx(admin, 'headcount.js') < idx(admin, 'headcount-key-audit.js') && idx(admin, 'api-headcount.js') < idx(admin, 'os-admin.js'), 'its helpers load first');
    const others = fs.readdirSync(ROOT).filter(f => f.endsWith('.html') && f !== 'admin.html');
    eq(others.filter(f => /src="js\/headcount-key-audit\.js"/.test(src(f))), [], 'no other shell loads it');
    const cfg = fs.readFileSync(path.join(JS, 'config.js'), 'utf8').replace(/\/\/.*$/gm, '');
    ok(!/headcount-key-audit/.test(cfg), 'not in CONFIG.MCP.scripts');
  });

  return results;
}

module.exports = { run };
