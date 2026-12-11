// tests/wa-keys-check.js - N-568 (R4-6 / S-1): Node-side checks of the WeeklyActivity idempotency key:
// createWeeklyActivity / updateWeeklyActivity / saveWeeklyRow and their clash handling, and
// optimisticWrite's noRetry. Run by tests/run.js after tests/list-growth-check.js, in the same totals and exit code. They
// need async and stubs, so the synchronous ASSERTIONS list cannot hold them; the pure parts are in
// tests/assert-wa-keys.js.
//
// Each check builds a fresh vm context holding the REAL js/config.js, js/utils.js, js/headcount.js,
// js/graph-client.js, js/api.js, js/weekly-activity-logic.js and js/api-weekly.js, with the Graph CRUD
// calls replaced by an in-memory WeeklyActivity list. Nothing touches a network.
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
// opts.createThrows / opts.updateThrows(id, f) / opts.deleteThrows(id): reject that call.
function makeCtx(opts = {}) {
  const log = { created: [], updated: [], deleted: [], getItems: [], invalidated: [] };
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
  ['config.js', 'utils.js', 'headcount.js', 'graph-client.js', 'api.js', 'weekly-activity-logic.js', 'api-weekly.js'].forEach(load);
  Object.assign(sb, {
    getCurrentUser: () => ({ email: 'Chris@Example.com' }),
    _cacheInvalidate: l => log.invalidated.push(l),
    // N-617: the week read is a Saturday-to-Monday day range; serve it the way SharePoint compares a stored datetime to a bare day.
    getItems: async (l, f, s) => {
      log.getItems.push([l, f, s]);
      const rg = /fields\/WeekEndingDate ge '([^']+)' and fields\/WeekEndingDate lt '([^']+)'/.exec(f || '');
      return store.filter(r => !rg || (String(r.WeekEndingDate) >= rg[1] + 'T00:00:00Z' && String(r.WeekEndingDate) < rg[2] + 'T00:00:00Z')).map(r => Object.assign({}, r));
    },
    getItem: async (l, id) => Object.assign({}, store.find(r => String(r.id) === String(id)) || {}),
    createItem: async (l, f) => {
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
  });
  sb.__log = log;
  sb.__store = store;
  sb.__get = name => vm.runInContext(name, sb);   // top-level const bindings are not properties of the context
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
    eq(r, { id: '1', created: false, eTag: null }, 'result (N-571: eTag of the update response; the stub returns none)');
    ok(sb.__log.invalidated.includes('WeeklyActivity'), 'cache dropped before the re-read');
    eq(Object.keys(sb.__log.updated[0][2]).sort(), sb.__get('WEEKLY_COUNT_FIELDS').map(f => f.writeKey).concat(['SubmittedAt']).sort(), 'counts + SubmittedAt only');
    eq([sb.__log.updated[0][1], sb.__log.updated[0][2].Outreach], ['1', 9], 'onto the stored row');
    const sb2 = makeCtx({ rows: [stored] });
    const e = await rejects(sb2.saveWeeklyRow({ existingId: null, fields, onClash: 'refuse' }));
    ok(e.duplicate && sb2.__log.updated.length === 0, 'refuse: rethrown, nothing updated');
    const sb3 = makeCtx({ rows: [Object.assign({}, stored, { WeekEndingDate: '2026-11-29T12:00:00Z' })] });   // N-617: the read now sees a T00:00:00Z row, so the unreadable case is another week
    const e3 = await rejects(sb3.saveWeeklyRow({ existingId: null, fields }));
    ok(e3.duplicate && sb3.__log.updated.length === 0, 'clash with no readable match: rethrown');
    const sb4 = makeCtx();
    eq(await sb4.saveWeeklyRow({ existingId: null, fields }), { id: '100', created: true, eTag: null }, 'a free week is created');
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

  return results;
}

module.exports = { run };
