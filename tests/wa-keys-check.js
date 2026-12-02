// tests/wa-keys-check.js - N-568 (R4-6 / S-1): Node-side checks of the WeeklyActivity idempotency key:
// createWeeklyActivity / updateWeeklyActivity / saveWeeklyRow and their clash handling, the one-off merge
// and backfill writers, the Admin gate, optimisticWrite's noRetry, and the Data Health "WeeklyActivity
// keys" card. Run by tests/run.js after tests/list-growth-check.js, in the same totals and exit code. They
// need async and stubs, so the synchronous ASSERTIONS list cannot hold them; the pure parts are in
// tests/assert-wa-keys.js.
//
// Each check builds a fresh vm context holding the REAL js/config.js, js/utils.js, js/headcount.js,
// js/graph-client.js, js/api.js, js/weekly-activity-logic.js, js/api-weekly.js, js/diag-retention.js,
// js/wa-key-audit.js and js/api-admin.js, with the Graph CRUD calls replaced by an in-memory
// WeeklyActivity list. Nothing touches a network.
//
// run() resolves [{ name, ok, message }].
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const JS = path.join(__dirname, '..', 'js');
const CLASH_MSG = 'One or more fields with unique constraints already has the provided value.';

function ok(cond, msg) { if (!cond) throw new Error(msg); }
function eq(a, b, msg) {
  const ja = JSON.stringify(a), jb = JSON.stringify(b);
  if (ja !== jb) throw new Error(`${msg}: expected ${jb}, got ${ja}`);
}
function clash() { return Object.assign(new Error(CLASH_MSG), { status: 400, graphCode: 'invalidRequest' }); }
function status(s, m) { return Object.assign(new Error(m || ('HTTP ' + s)), { status: s }); }
function row(id, roleId, tp, day, extra) {
  return Object.assign({ id: String(id), RoleIDLookupId: roleId, ProjectIDLookupId: 5, TalentPartner: tp, WeekEndingDate: day + 'T12:00:00Z' }, extra || {});
}

// opts.rows: the stored WeeklyActivity rows; opts.unique (default true): SharePoint enforces ActivityKey;
// opts.createThrows / opts.updateThrows(id, f) / opts.deleteThrows(id): reject that call; opts.role.
function makeCtx(opts = {}) {
  const log = { created: [], updated: [], deleted: [], getItems: [], invalidated: [], toasts: [], confirms: [], renders: 0, diag: [] };
  const store = (opts.rows || []).map(r => Object.assign({}, r));
  const unique = opts.unique !== false;
  const taken = (key, exceptId) => unique && key && store.some(r => String(r.id) !== String(exceptId) && String(r.ActivityKey || '').toLowerCase() === String(key).toLowerCase());
  const sb = {
    console: { log() {}, warn() {}, error() {}, debug() {}, info() {} },
    navigator: { userAgent: 'test-agent' },
    event: { target: { id: 'btn' } },
    setTimeout, clearTimeout,
  };
  vm.createContext(sb);
  const load = f => vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), sb, { filename: f });
  ['config.js', 'utils.js', 'headcount.js', 'graph-client.js', 'api.js', 'weekly-activity-logic.js', 'api-weekly.js',
    'diag-retention.js', 'wa-key-audit.js', 'api-admin.js'].forEach(load);
  Object.assign(sb, {
    getCurrentUser: () => ({ email: 'Chris@Example.com' }),
    getEffectiveRole: async () => { if (opts.roleThrows) throw new Error('lookup down'); return opts.role || 'admin'; },
    hasFullConfigPanel: role => role === 'admin',
    _cacheInvalidate: l => log.invalidated.push(l),
    getItems: async (l, f, s) => { log.getItems.push([l, f, s]); return store.filter(r => !f || f.includes(String(r.WeekEndingDate))).map(r => Object.assign({}, r)); },
    getItem: async (l, id) => Object.assign({}, store.find(r => String(r.id) === String(id)) || {}),
    createItem: async (l, f) => {
      if (l === 'Diagnostics') { log.diag.push(f); return { id: 'd' }; }
      if (opts.createThrows) throw opts.createThrows;
      if (taken(f.ActivityKey)) throw clash();
      log.created.push([l, f]);
      const r = Object.assign({ id: String(100 + store.length) }, f);
      store.push(r);
      return { id: r.id, fields: Object.assign({}, f) };
    },
    updateItem: async (l, id, f) => {
      if (opts.updateThrows) { const e = opts.updateThrows(String(id), f); if (e) throw e; }
      if (taken(f.ActivityKey, id)) throw clash();
      log.updated.push([l, String(id), f]);
      Object.assign(store.find(r => String(r.id) === String(id)) || {}, f);
      return {};
    },
    deleteItem: async (l, id) => {
      if (opts.deleteThrows) { const e = opts.deleteThrows(String(id)); if (e) throw e; }
      log.deleted.push(String(id));
      const i = store.findIndex(r => String(r.id) === String(id));
      if (i >= 0) store.splice(i, 1);
      return null;
    },
    toast: (m, o) => log.toasts.push([m, o || {}]),
    confirmModal: async o => { log.confirms.push(o); return opts.confirm !== false; },
    setButtonLoading() {}, clearButtonLoading() {},
    act: (n, ...a) => ` data-act="${n}"${a.length ? ` data-args='${JSON.stringify(a)}'` : ''}`,
    registerActions: () => {}, escHtml: s => String(s), debounce: fn => fn,
    emptyStateRow: o => `<tr><td colspan="${o.colspan}">${o.message}</td></tr>`,
  });
  sb.__log = log;
  sb.__store = store;
  sb.__get = name => vm.runInContext(name, sb);   // top-level const bindings are not properties of the context
  sb.__loadOs = () => { load('os-admin.js'); sb.renderOsAdminPage = async () => { log.renders++; }; };
  return sb;
}

async function rejects(p) {
  try { await p; } catch (e) { return e; }
  throw new Error('expected a rejection');
}

async function run() {
  const results = [];
  async function check(name, fn) {
    try { await fn(); results.push({ name: 'N-568 ' + name, ok: true }); } catch (e) {
      results.push({ name: 'N-568 ' + name, ok: false, message: e && e.message ? e.message : String(e) });
    }
  }

  await check('AC4 createWeeklyActivity sends ActivityKey from the body (a caller value is replaced); a clash rejects as a duplicate with noRetry; other errors propagate unchanged', async () => {
    const sb = makeCtx();
    await sb.createWeeklyActivity({ ProjectIDLookupId: 5, RoleIDLookupId: 7, TalentPartner: 'A@b.co', WeekEndingDate: '2026-11-22T12:00:00Z', ActivityKey: 'stale', Outreach: 1 });
    eq(sb.__log.created[0][1].ActivityKey, '7|a@b.co|2026-11-22', 'key sent');
    const e = await rejects(sb.createWeeklyActivity({ ProjectIDLookupId: 5, RoleIDLookupId: 7, TalentPartner: 'a@b.co', WeekEndingDate: '2026-11-22T12:00:00Z' }));
    eq([e.duplicate, e.noRetry, e.message], [true, true, sb.__get('WEEKLY_DUPLICATE_MESSAGE')], 'duplicate error');
    eq(sb.__log.created.length, 1, 'nothing more written');
    const boom = status(500, 'boom');
    const sb2 = makeCtx({ createThrows: boom });
    const e2 = await rejects(sb2.createWeeklyActivity({ ProjectIDLookupId: 5, RoleIDLookupId: 7, TalentPartner: 'a@b.co', WeekEndingDate: '2026-11-22T12:00:00Z' }));
    ok(e2 === boom, 'the original error object');
    const sb3 = makeCtx();
    await sb3.createWeeklyActivity({ ProjectIDLookupId: 5, RoleIDLookupId: 7, WeekEndingDate: '2026-11-22T12:00:00Z' });
    eq('ActivityKey' in sb3.__log.created[0][1], false, 'no TP -> no key sent');
  });

  await check('AC5 updateWeeklyActivity: counts only -> no key; all three key fields -> recomputed key; null key -> cleared; partial -> throws before any request; clash -> duplicate', async () => {
    const sb = makeCtx({ rows: [row(1, 7, 'a@b.co', '2026-11-22', { ActivityKey: '7|a@b.co|2026-11-22' }), row(2, 8, 'a@b.co', '2026-11-22', { ActivityKey: '8|a@b.co|2026-11-22' })] });
    await sb.updateWeeklyActivity('1', { Outreach: 4, ActivityKey: 'sneaky' });
    eq(sb.__log.updated[0][2], { Outreach: 4 }, 'counts only, caller key dropped');
    await sb.updateWeeklyActivity('1', { RoleIDLookupId: 7, TalentPartner: 'a@b.co', WeekEndingDate: '2026-11-29T12:00:00Z' });
    eq(sb.__log.updated[1][2].ActivityKey, '7|a@b.co|2026-11-29', 'moved row re-keyed');
    await sb.updateWeeklyActivity('1', { RoleIDLookupId: 7, TalentPartner: undefined, WeekEndingDate: '2026-11-29T12:00:00Z' });
    eq(sb.__log.updated[2][2].ActivityKey, '', 'no key -> cleared');
    const before = sb.__log.updated.length;
    const p = await rejects(sb.updateWeeklyActivity('1', { TalentPartner: 'x@y.z' }));
    ok(/change together/.test(p.message) && sb.__log.updated.length === before, 'partial refused, nothing sent');
    const d = await rejects(sb.updateWeeklyActivity('1', { RoleIDLookupId: 8, TalentPartner: 'a@b.co', WeekEndingDate: '2026-11-22T12:00:00Z' }));
    eq([d.duplicate, d.noRetry], [true, true], 'moving onto a taken week');
  });

  await check('AC6 saveWeeklyRow: a create clash (default) re-reads the week and writes counts only onto the stored row; onClash refuse rethrows; no match rethrows', async () => {
    const stored = row(1, 7, 'a@b.co', '2026-11-22', { ActivityKey: '7|a@b.co|2026-11-22', Outreach: 1 });
    const sb = makeCtx({ rows: [stored] });
    const fields = sb.weeklyFields({ projectId: 5, roleId: 7, tpEmail: 'a@b.co', weekEnding: '2026-11-22', counts: { Outreach: 9 }, now: 'T' });
    const r = await sb.saveWeeklyRow({ existingId: null, fields });
    eq(r, { id: '1', created: false }, 'result');
    ok(sb.__log.invalidated.includes('WeeklyActivity'), 'cache dropped before the re-read');
    eq(Object.keys(sb.__log.updated[0][2]).sort(), sb.__get('WEEKLY_COUNT_FIELDS').map(f => f.writeKey).concat(['SubmittedAt']).sort(), 'counts + SubmittedAt only');
    eq([sb.__log.updated[0][1], sb.__log.updated[0][2].Outreach], ['1', 9], 'onto the stored row');
    const sb2 = makeCtx({ rows: [stored] });
    const e = await rejects(sb2.saveWeeklyRow({ existingId: null, fields, onClash: 'refuse' }));
    ok(e.duplicate && sb2.__log.updated.length === 0, 'refuse: rethrown, nothing updated');
    const sb3 = makeCtx({ rows: [Object.assign({}, stored, { WeekEndingDate: '2026-11-22T00:00:00Z' })] });
    const e3 = await rejects(sb3.saveWeeklyRow({ existingId: null, fields }));
    ok(e3.duplicate && sb3.__log.updated.length === 0, 'clash with no readable match: rethrown');
    const sb4 = makeCtx();
    eq(await sb4.saveWeeklyRow({ existingId: null, fields }), { id: '100', created: true }, 'a free week is created');
    await sb4.saveWeeklyRow({ existingId: '100', fields: sb4.weeklyEditFields({ Outreach: 2 }, 'T') });
    eq(sb4.__log.updated[0][2].ActivityKey, undefined, 'an edit through saveWeeklyRow writes no key');
  });

  await check('findWeeklyDuplicate: one exact-week read; the edited row is skipped; no key -> null without a read', async () => {
    const sb = makeCtx({ rows: [row(1, 7, 'a@b.co', '2026-11-22')] });
    const f = { RoleIDLookupId: 7, TalentPartner: 'a@b.co', WeekEndingDate: '2026-11-22T12:00:00Z' };
    eq((await sb.findWeeklyDuplicate(f)).id, '1', 'found');
    eq(await sb.findWeeklyDuplicate(f, 1), null, 'own row skipped');
    eq(sb.__log.getItems.length, 2, 'one read each');
    eq(await sb.findWeeklyDuplicate({ RoleIDLookupId: 7 }), null, 'no key');
    eq(sb.__log.getItems.length, 2, 'no read without a key');
  });

  await check('AC15 mergeWeeklyDuplicateGroup: keep PATCH first; a failed PATCH deletes nothing; a delete 404 counts as deleted; a failed delete is left over', async () => {
    const plan = { keepId: '1', deleteIds: ['2', '3', '4'], sums: { Outreach: 5 }, submittedAt: '2026-11-24T09:00:00Z' };
    const sb = makeCtx({ unique: false, rows: [row(1, 7, 'a', '2026-11-22'), row(2, 7, 'a', '2026-11-22'), row(3, 7, 'a', '2026-11-22'), row(4, 7, 'a', '2026-11-22')],
      deleteThrows: id => (id === '3' ? status(404) : id === '4' ? status(500, 'locked') : null) });
    const r = await sb.mergeWeeklyDuplicateGroup(plan);
    eq(sb.__log.updated[0], ['WeeklyActivity', '1', { Outreach: 5, SubmittedAt: '2026-11-24T09:00:00Z' }], 'summed counts onto the kept row');
    eq([r.keepFailed, r.deleted, r.failed, r.leftover, r.firstError], [false, 2, 1, ['4'], 'locked'], 'result');
    const sb2 = makeCtx({ unique: false, updateThrows: () => status(503, 'busy') });
    const r2 = await sb2.mergeWeeklyDuplicateGroup(plan);
    eq([r2.keepFailed, r2.deleted, sb2.__log.deleted.length, r2.firstError], [true, 0, 0, 'busy'], 'no delete after a failed PATCH');
    const sb3 = makeCtx({ unique: false, updateThrows: id => (id === '1' ? status(503, 'busy') : null) });
    const all = await sb3.mergeWeeklyDuplicateGroups([plan, { keepId: '7', deleteIds: ['8'], sums: { Outreach: 1 }, submittedAt: null }]);
    eq([all.groups, all.merged, all.keepFailed, all.deleted, all.firstError], [2, 1, 1, 1, 'busy'], 'two groups, one failed');
    eq(sb3.__log.updated[0][2], { Outreach: 1 }, 'no SubmittedAt when none is readable');
  });

  await check('writeWeeklyActivityKeys: ActivityKey only, chunks of purgeChunkSize, a fully failed chunk aborts', async () => {
    const items = Array.from({ length: 25 }, (_, i) => ({ id: String(i + 1), key: 'k' + (i + 1) }));
    const sb = makeCtx({ unique: false });
    const r = await sb.writeWeeklyActivityKeys(items);
    eq([r.written, r.failed, r.aborted], [25, 0, false], 'all written');
    eq(sb.__log.updated[0][2], { ActivityKey: 'k1' }, 'key only');
    const sb2 = makeCtx({ unique: false, updateThrows: id => (Number(id) > 10 ? status(403, 'denied') : null) });
    const r2 = await sb2.writeWeeklyActivityKeys(items);
    eq([r2.written, r2.failed, r2.aborted, r2.firstError], [10, 10, true, 'denied'], 'aborted after chunk 2');
  });

  await check('checkWeeklyKeyToolAllowed: Admin only, fresh; a failed lookup fails closed', async () => {
    eq((await makeCtx().checkWeeklyKeyToolAllowed()).ok, true, 'admin');
    eq((await makeCtx({ role: 'leadership' }).checkWeeklyKeyToolAllowed()).ok, false, 'leadership');
    eq((await makeCtx({ roleThrows: true }).checkWeeklyKeyToolAllowed()).ok, false, 'lookup failed');
  });

  await check('AC9 optimisticWrite: an error with noRetry toasts its own message with no action; any other error keeps the Retry toast', async () => {
    const sb = makeCtx();
    const toasts = [];
    let reverted = 0;
    const base = { apply() {}, revert: async () => { reverted++; }, errorMessage: 'generic', toastFn: (m, o) => toasts.push([m, o]) };
    await rejects(sb.optimisticWrite(Object.assign({}, base, { commit: async () => { throw sb.weeklyDuplicateError(); } })));
    eq([toasts[0][0], toasts[0][1].action, reverted], [sb.__get('WEEKLY_DUPLICATE_MESSAGE'), undefined, 1], 'no Retry');
    await rejects(sb.optimisticWrite(Object.assign({}, base, { commit: async () => { throw new Error('x'); } })));
    eq([toasts[1][0], toasts[1][1].action.label, reverted], ['generic', 'Retry', 2], 'unchanged path');
  });

  await check('AC16 Data Health card: nothing read before Check; Check audits and renders groups with Merge enabled and Write disabled', async () => {
    const sb = makeCtx({ unique: false, rows: [row(1, 7, 'a@b.co', '2026-11-22', { Outreach: 2 }), row(2, 7, 'a@b.co', '2026-11-22', { Outreach: 3 }), row(3, 8, 'a@b.co', '2026-11-22')] });
    sb.__loadOs();
    const html0 = sb._dhRenderWaKeysHtml();
    ok(html0.includes('dhWaKeysCheck') && !html0.includes('dhWaKeysMerge'), 'only the Check button');
    eq(sb.__log.getItems.length, 0, 'no read on render');
    await sb.dhWaKeysCheck();
    ok(sb.__log.getItems[0][2].includes('ActivityKey'), 'explicit select with ActivityKey');
    const html = sb._dhRenderWaKeysHtml();
    ok(html.includes('dhWaKeysMerge') && html.includes('Merge 1 duplicate group'), 'merge button');
    ok(!html.includes('dhWaKeysWrite') && html.includes('Merge the duplicates first'), 'write blocked');
    ok(html.includes('1 (kept)') && html.includes('7|a@b.co|2026-11-22'), 'group table');
  });

  await check('AC16 Data Health merge: Admin re-checked at click; confirm first; summed into the lowest id; one audit row; re-checked after', async () => {
    const rows = [row(1, 7, 'a@b.co', '2026-11-22', { Outreach: 2 }), row(2, 7, 'a@b.co', '2026-11-22', { Outreach: 3 })];
    const denied = makeCtx({ unique: false, role: 'leadership', rows });
    denied.__loadOs();
    await denied.dhWaKeysCheck();
    await denied.dhWaKeysMerge();
    eq([denied.__log.updated.length, denied.__log.deleted.length, denied.__log.confirms.length], [0, 0, 0], 'non-admin: nothing written, no confirm');
    ok(/Only an Admin/.test(denied.__log.toasts[0][0]), 'reason shown');
    const sb = makeCtx({ unique: false, rows });
    sb.__loadOs();
    await sb.dhWaKeysCheck();
    await sb.dhWaKeysMerge();
    eq(sb.__log.confirms.length, 1, 'confirmed');
    eq([sb.__log.updated[0][1], sb.__log.updated[0][2].Outreach, sb.__log.deleted], ['1', 5, ['2']], 'merged into 1');
    eq([sb.__log.diag.length, sb.__log.diag[0].ErrorType, sb.__log.diag[0].Status], [1, 'merge', 'audit'], 'audit row');
    eq(sb.__log.getItems.length, 2, 're-checked after');
    ok(sb._dhRenderWaKeysHtml().includes('No duplicates'), 'clean after');
    const no = makeCtx({ unique: false, rows, confirm: false });
    no.__loadOs();
    await no.dhWaKeysCheck();
    await no.dhWaKeysMerge();
    eq([no.__log.updated.length, no.__log.deleted.length], [0, 0], 'cancelled: nothing written');
  });

  await check('AC16 Data Health write keys: blocked while groups exist; otherwise writes the fixes, one audit row, re-checks; a failed read shows a Query error', async () => {
    const dup = makeCtx({ unique: false, rows: [row(1, 7, 'a@b.co', '2026-11-22'), row(2, 7, 'a@b.co', '2026-11-22')] });
    dup.__loadOs();
    await dup.dhWaKeysCheck();
    await dup.dhWaKeysWrite();
    eq(dup.__log.updated.length, 0, 'blocked');
    const sb = makeCtx({ rows: [row(1, 7, 'a@b.co', '2026-11-22'), row(2, 8, '', '2026-11-22')] });
    sb.__loadOs();
    await sb.dhWaKeysCheck();
    ok(sb._dhRenderWaKeysHtml().includes('dhWaKeysWrite'), 'write enabled');
    await sb.dhWaKeysWrite();
    eq(sb.__log.updated.map(u => [u[1], u[2]]), [['1', { ActivityKey: '7|a@b.co|2026-11-22' }]], 'one key written');
    eq(sb.__log.diag[0].ErrorType, 'backfill', 'audit row');
    ok(sb._dhRenderWaKeysHtml().includes('Every keyable row is keyed'), 'clean after');
    const bad = makeCtx();
    bad.getItems = async () => { throw new Error("Field 'ActivityKey' is not recognized"); };
    bad.__loadOs();
    await bad.dhWaKeysCheck();
    ok(bad._dhRenderWaKeysHtml().includes('Query error'), 'query error, never zero');
  });

  return results;
}

module.exports = { run };
