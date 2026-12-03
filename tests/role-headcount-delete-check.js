// tests/role-headcount-delete-check.js - N-586 (ADM-4): Node-side checks of deleteRoleHeadcount
// (api-headcount.js), the headcount half of Config Panel > Delete Records > Roles. Run by tests/run.js after
// tests/placement-clash-check.js, in the same totals and exit code. They need async and stubs, so the
// synchronous ASSERTIONS list cannot hold them; the admin.js ordering guards are in tests/assert-config-panel.js.
//
// Each check builds a fresh vm context holding the REAL js files behind stubbed Graph helpers. Nothing
// touches a network.
//
// run() resolves [{ name, ok, message }].
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const JS = path.join(__dirname, '..', 'js');

function eq(a, b, msg) {
  const ja = JSON.stringify(a), jb = JSON.stringify(b);
  if (ja !== jb) throw new Error(`${msg}: expected ${jb}, got ${ja}`);
}
async function rejects(p) {
  try { await p; } catch (e) { return e; }
  throw new Error('expected a rejection');
}

// opts: rows (RoleHeadcount rows, all roles), placements (Placements rows), failOn (headcount id whose DELETE fails)
function makeCtx(opts = {}) {
  const rows = (opts.rows || []).map(r => Object.assign({}, r));
  const log = { deleted: [], order: [], invalidated: [], getItems: [] };
  const sb = { console: { log() {}, warn() {}, error() {}, debug() {}, info() {} }, setTimeout, clearTimeout };
  vm.createContext(sb);
  const load = f => vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), sb, { filename: f });
  ['config.js', 'utils.js', 'headcount.js', 'api-headcount.js'].forEach(load);
  Object.assign(sb, {
    _cacheInvalidate: l => { log.invalidated.push(l); log.order.push('inv:' + l); },
    getItems: async (l, f) => {
      log.getItems.push([l, f || '']);
      log.order.push('read:' + l);
      const m = /fields\/RoleID eq (\d+)/.exec(f || '');
      return rows.filter(r => !m || String(r.RoleID) === m[1]).map(r => Object.assign({}, r));
    },
    getPlacements: async roleId => {
      log.order.push('read:Placements');
      return (opts.placements || []).filter(p => !roleId || String(p.RoleIDLookupId) === String(roleId));
    },
    deleteItem: async (l, id) => {
      log.order.push('delete:' + l + ':' + id);
      if (opts.failOn !== undefined && String(opts.failOn) === String(id) && !opts.failed) {
        opts.failed = true;
        throw new Error('HTTP 500');
      }
      log.deleted.push([l, String(id)]);
      const i = rows.findIndex(r => String(r.id) === String(id));
      if (i >= 0) rows.splice(i, 1);
    },
    updateItem: async () => { throw new Error('updateItem must not be called'); },
    createItem: async () => { throw new Error('createItem must not be called'); },
  });
  sb.__log = log;
  return sb;
}

async function run() {
  const results = [];
  async function check(name, fn) {
    try { await fn(); results.push({ name: 'N-586 ' + name, ok: true }); } catch (e) {
      results.push({ name: 'N-586 ' + name, ok: false, message: e && e.message ? e.message : String(e) });
    }
  }
  const hc = (id, role, seq, extra) => Object.assign({ id: String(id), RoleID: role, ProjectID: 5, Sequence: seq, Status: 'Open' }, extra || {});
  const rows = [hc(1, 7, 1), hc(2, 7, 2), hc(3, 7, 3), hc(4, 8, 1)];

  await check('AC2 a role with 3 unfilled headcount: 3 DELETEs on RoleHeadcount only, other roles untouched, no sync write', async () => {
    const sb = makeCtx({ rows });
    const out = await sb.deleteRoleHeadcount('7');
    eq(out, { ok: true, deleted: 3 }, 'result');
    eq(sb.__log.deleted, [['RoleHeadcount', '1'], ['RoleHeadcount', '2'], ['RoleHeadcount', '3']], 'rows deleted');
  });

  await check('AC3 a role with no headcount: nothing deleted, ok', async () => {
    const sb = makeCtx({ rows });
    eq(await sb.deleteRoleHeadcount(99), { ok: true, deleted: 0 }, 'result');
    eq(sb.__log.deleted, [], 'no DELETE');
  });

  await check('AC4 one filled headcount (a placement carries its HeadcountID): refused, reason names placements, zero DELETEs', async () => {
    const sb = makeCtx({ rows, placements: [{ id: '9', RoleIDLookupId: 7, HeadcountID: 2 }] });
    const out = await sb.deleteRoleHeadcount(7);
    eq(out.ok, false, 'refused');
    eq(/placement/i.test(out.reason) && /nothing deleted/.test(out.reason), true, 'reason');
    eq(sb.__log.deleted, [], 'the unfilled siblings stay too');
  });

  await check('AC4 a cancelled headcount that holds a placement still refuses (filled wins over cancelled)', async () => {
    const sb = makeCtx({ rows: [hc(1, 7, 1, { Status: 'Cancelled', CancelledDate: '2026-11-01T12:00:00Z' })], placements: [{ id: '9', RoleIDLookupId: 7, HeadcountID: 1 }] });
    eq((await sb.deleteRoleHeadcount(7)).ok, false, 'refused');
  });

  await check('AC4 a placement on another role or with a blank HeadcountID does not block', async () => {
    const sb = makeCtx({ rows, placements: [{ id: '9', RoleIDLookupId: 8, HeadcountID: 4 }, { id: '10', RoleIDLookupId: 7, HeadcountID: null }] });
    eq(await sb.deleteRoleHeadcount(7), { ok: true, deleted: 3 }, 'role 7 deleted');
  });

  await check('AC5 a DELETE failing on row 2 of 3 throws with err.deleted = 1; a second call deletes the rest', async () => {
    const opts = { rows, failOn: 2 };
    const sb = makeCtx(opts);
    const e = await rejects(sb.deleteRoleHeadcount(7));
    eq([e.message, e.deleted], ['HTTP 500', 1], 'error and count');
    eq(sb.__log.deleted, [['RoleHeadcount', '1']], 'only row 1 gone');
    eq(await sb.deleteRoleHeadcount(7), { ok: true, deleted: 2 }, 'retry finishes the job');
    eq(sb.__log.deleted.map(d => d[1]), ['1', '2', '3'], 'all three gone');
  });

  await check('AC6 Open and Cancelled headcount are deleted alike; both lists are invalidated before the reads', async () => {
    const sb = makeCtx({ rows: [hc(1, 7, 1), hc(2, 7, 2, { Status: 'Cancelled' })] });
    eq((await sb.deleteRoleHeadcount('7')).deleted, 2, 'both');
    eq(sb.__log.order.slice(0, 2), ['inv:RoleHeadcount', 'inv:Placements'], 'caches cleared first');
    eq(sb.__log.order.indexOf('read:RoleHeadcount') > 1 && sb.__log.order.indexOf('read:Placements') > 1, true, 'reads after the invalidations');
  });

  await check('AC6 a failed read propagates and deletes nothing', async () => {
    const sb = makeCtx({ rows });
    sb.getItems = async () => { throw new Error('read down'); };
    const e = await rejects(sb.deleteRoleHeadcount(7));
    eq(e.message, 'read down', 'rethrown');
    eq(sb.__log.deleted, [], 'no DELETE');
  });

  return results;
}

module.exports = { run };
