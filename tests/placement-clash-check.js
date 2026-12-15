// tests/placement-clash-check.js - N-582 (R4-6e / S-1): Node-side checks of the Placements unique HeadcountID:
// createPlacement / updatePlacement clash mapping, optimisticWrite's noRetry for the clash, and the three
// writer call sites (forms-placement.js create + edit). Run by tests/run.js after
// tests/wa-keys-check.js, in the same totals and exit code. They need async and stubs, so the synchronous
// ASSERTIONS list cannot hold them; the pure parts (placementClashError, the integrity check) are in
// tests/assert-headcount.js.
//
// Each check builds a fresh vm context holding the REAL js/config.js, js/utils.js, js/headcount.js,
// js/graph-client.js, js/api-headcount.js (and js/forms-placement.js for the writers), with the Graph CRUD
// calls replaced by stubs. Nothing touches a network.
//
// run() resolves [{ name, ok, message }].
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const JS = path.join(__dirname, '..', 'js');
const CLASH_MSG = 'One or more fields with unique constraints already has the provided value.';
const PLACEMENT_MSG = 'This headcount already has a placement';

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

// opts.createThrows / opts.updateThrows: reject that Graph call with this error.
function makeCtx(opts = {}) {
  const log = { created: [], updated: [], invalidated: [], calls: [] };
  const sb = {
    console: { log() {}, warn() {}, error() {}, debug() {}, info() {} },
    navigator: { userAgent: 'test-agent' },
    event: { target: { id: 'btn' } },
    setTimeout, clearTimeout,
    registerActions() {},
  };
  vm.createContext(sb);
  const load = f => vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), sb, { filename: f });
  (opts.files || ['config.js', 'utils.js', 'headcount.js', 'graph-client.js', 'api-headcount.js']).forEach(load);
  Object.assign(sb, {
    _cacheInvalidate: l => log.invalidated.push(l),
    createItem: async (l, f) => {
      log.calls.push('createItem');
      if (opts.createThrows) throw opts.createThrows;
      log.created.push([l, f]);
      return { id: '501', fields: Object.assign({}, f) };
    },
    updateItem: async (l, id, f) => {
      log.calls.push('updateItem');
      if (opts.updateThrows) throw opts.updateThrows;
      log.updated.push([l, String(id), f]);
      return {};
    },
  });
  sb.__log = log;
  sb.__get = name => vm.runInContext(name, sb);
  return sb;
}

// Source with // line comments and /* */ blocks removed (enough for a call-site grep).
function strip(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n');
}

async function run() {
  const results = [];
  async function check(name, fn) {
    try { await fn(); results.push({ name: 'N-582 ' + name, ok: true }); } catch (e) {
      results.push({ name: 'N-582 ' + name, ok: false, message: e && e.message ? e.message : String(e) });
    }
  }

  await check('AC1 placementClashError: the clash message, duplicate and noRetry set', async () => {
    const sb = makeCtx();
    const e = sb.placementClashError();
    ok(e.name === 'Error' && typeof e.stack === 'string', 'an Error');
    eq([e.message, e.duplicate, e.noRetry], [PLACEMENT_MSG, true, true], 'shape');
    eq(sb.__get('PLACEMENT_CLASH_MESSAGE'), PLACEMENT_MSG, 'the one message const');
  });

  await check('AC4 createPlacement: one create, the result returned, no cache invalidation', async () => {
    const sb = makeCtx();
    const fields = { RoleIDLookupId: 7, Title: 'A', HeadcountID: 20 };
    const r = await sb.createPlacement(fields);
    eq(r.id, '501', 'result');
    eq(sb.__log.created, [['Placements', fields]], 'one create');
    eq(sb.__log.invalidated, [], 'nothing invalidated on success');
  });

  await check('AC5 createPlacement clash: Placements cache dropped, rejects as a duplicate with noRetry, exactly one create call', async () => {
    const sb = makeCtx({ createThrows: clash() });
    const e = await rejects(sb.createPlacement({ HeadcountID: 20 }));
    eq([e.message, e.duplicate, e.noRetry], [PLACEMENT_MSG, true, true], 'clash error');
    eq(sb.__log.invalidated, ['Placements'], 'cache dropped');
    eq(sb.__log.calls, ['createItem'], 'one call, no retry, no re-read');
  });

  await check('AC6 createPlacement: any other error propagates unchanged (same object), no invalidation', async () => {
    const other = [status(403, 'Forbidden'), Object.assign(new Error('Something else'), { status: 400, graphCode: 'invalidRequest' }), new Error('plain')];
    for (const err of other) {
      const sb = makeCtx({ createThrows: err });
      const e = await rejects(sb.createPlacement({ HeadcountID: 20 }));
      ok(e === err, 'the original error object: ' + err.message);
      eq(sb.__log.invalidated, [], 'no invalidation: ' + err.message);
    }
  });

  await check('AC7 updatePlacement: one update on success; a clash maps like create; other errors propagate', async () => {
    const sb = makeCtx();
    await sb.updatePlacement('9', { HeadcountID: 21 });
    eq(sb.__log.updated, [['Placements', '9', { HeadcountID: 21 }]], 'one update');
    eq(sb.__log.invalidated, [], 'no invalidation on success');
    const sb2 = makeCtx({ updateThrows: clash() });
    const e = await rejects(sb2.updatePlacement('9', { HeadcountID: 21 }));
    eq([e.message, e.duplicate, e.noRetry, sb2.__log.invalidated, sb2.__log.calls], [PLACEMENT_MSG, true, true, ['Placements'], ['updateItem']], 'clash');
    const boom = status(500, 'boom');
    const sb3 = makeCtx({ updateThrows: boom });
    ok((await rejects(sb3.updatePlacement('9', {}))) === boom, 'other error unchanged');
    eq(sb3.__log.invalidated, [], 'no invalidation');
  });

  await check('AC8 optimisticWrite + createPlacement: a clash reverts and toasts the message with no Retry; any other error keeps the Retry toast', async () => {
    const toasts = [];
    let reverted = 0;
    const base = () => ({ apply() {}, revert: async () => { reverted++; }, errorMessage: 'generic', toastFn: (m, o) => toasts.push([m, o]) });
    const sb = makeCtx({ createThrows: clash() });
    await rejects(sb.optimisticWrite(Object.assign(base(), { commit: () => sb.createPlacement({ HeadcountID: 20 }) })));
    eq([toasts[0][0], toasts[0][1].action, reverted], [PLACEMENT_MSG, undefined, 1], 'clash: message, no Retry, reverted once');
    const sb2 = makeCtx({ createThrows: status(500, 'boom') });
    await rejects(sb2.optimisticWrite(Object.assign(base(), { commit: () => sb2.createPlacement({ HeadcountID: 20 }) })));
    eq([toasts[1][0], toasts[1][1].action.label, reverted], ['generic', 'Retry', 2], 'other error: Retry kept');
  });

  await check('AC9 forms-placement.js: create commits through createPlacement and notifies only after it resolves; a clash notifies nothing', async () => {
    const order = [];
    const sb = makeCtx({ files: ['config.js', 'utils.js', 'headcount.js', 'graph-client.js', 'api-headcount.js', 'forms-placement.js'] });
    sb._placementNotify = async () => { order.push('notify'); };
    sb.createPlacement = async () => { order.push('create'); return { id: '77' }; };
    const created = await sb._placementCommitNew({ HeadcountID: 20 }, { CandidateName: 'x' }, 7);
    eq([created.id, order], ['77', ['create', 'notify']], 'create then notify');
    const sb2 = makeCtx({ files: ['config.js', 'utils.js', 'headcount.js', 'graph-client.js', 'api-headcount.js', 'forms-placement.js'], createThrows: clash() });
    let notified = 0;
    sb2._placementNotify = async () => { notified++; };
    const e = await rejects(sb2._placementCommitNew({ HeadcountID: 20 }, { CandidateName: 'x' }, 7));
    eq([e.message, e.noRetry, notified], [PLACEMENT_MSG, true, 0], 'refused, no notification');
  });

  await check('AC9 forms-placement.js: an edit clash shows the clash message through fail() and neither navigates nor runs the moved-headcount follow-ups; another error keeps its prefix', async () => {
    const files = ['config.js', 'utils.js', 'headcount.js', 'graph-client.js', 'api-headcount.js', 'forms-placement.js'];
    const run1 = async (updateThrows) => {
      const sb = makeCtx({ files, updateThrows });
      const seen = { fail: [], nav: 0, freed: 0, follow: 0 };
      sb.navigateTo = () => { seen.nav++; };
      sb._placementFreedHeadcount = async () => { seen.freed++; };
      sb._placementFollowUp = async () => { seen.follow++; };
      await sb._placementWriteEdit('9', { HeadcountID: 21 }, { RoleIDLookupId: 7 }, 20, 7, m => seen.fail.push(m));
      return seen;
    };
    eq(await run1(clash()), { fail: [PLACEMENT_MSG], nav: 0, freed: 0, follow: 0 }, 'clash');
    eq(await run1(status(500, 'boom')), { fail: ['Error saving placement: boom'], nav: 0, freed: 0, follow: 0 }, 'other error');
    const okRun = await run1(null);
    eq([okRun.fail, okRun.nav, okRun.freed, okRun.follow], [[], 1, 1, 1], 'success still navigates and frees the old headcount');
  });

  await check('N-620 createPlacement / updatePlacement: a bad-argument 400 becomes placementRejectedError (noRetry, trace kept); clash and other errors unchanged', async () => {
    const BAD = 'One of the provided arguments is not acceptable.';
    const mk = () => Object.assign(new Error(BAD), { status: 400, graphCode: 'invalidRequest', graphPath: '/lists/Placements/items', graphRequestId: 'r1', clientRequestId: 'c1' });
    const REJECTED = 'SharePoint rejected a value on this placement. Check Salary Agreed, the dates and Time to hire, then save again.';
    for (const mode of ['create', 'update']) {
      const err = mk();
      const sb = makeCtx(mode === 'create' ? { createThrows: err } : { updateThrows: err });
      const e = await rejects(mode === 'create' ? sb.createPlacement({ HeadcountID: 20 }) : sb.updatePlacement('9', { HeadcountID: 20 }));
      eq([e.message, e.noRetry, e.cause === err, e.graphPath, e.graphRequestId, e.clientRequestId, e.status], [REJECTED, true, true, '/lists/Placements/items', 'r1', 'c1', 400], mode + ': translated, trace kept');
      eq(sb.__log.invalidated, [], mode + ': cache untouched');
      const sbc = makeCtx(mode === 'create' ? { createThrows: clash() } : { updateThrows: clash() });
      const ec = await rejects(mode === 'create' ? sbc.createPlacement({}) : sbc.updatePlacement('9', {}));
      eq([ec.message, ec.duplicate], [PLACEMENT_MSG, true], mode + ': a clash still maps to the clash error');
    }
  });

  await check('N-620 forms-placement.js: _placementBuildFields writes SalaryAgreed as a number, omitted when blank', async () => {
    const sb = makeCtx({ files: ['config.js', 'utils.js', 'headcount.js', 'graph-client.js', 'api-headcount.js', 'forms-placement.js'] });
    const target = { roleId: 7, headcount: { id: 3, OpenDate: '2026-10-01T12:00:00Z' } };
    const base = { CandidateName: 'Ann', OfferAcceptedDate: '2026-11-02' };
    eq(sb._placementBuildFields(Object.assign({}, base, { SalaryAgreed: '£55k' }), target, null).SalaryAgreed, 55000, 'k and symbol cleaned');
    eq(sb._placementBuildFields(Object.assign({}, base, { SalaryAgreed: '' }), target, null).SalaryAgreed, undefined, 'blank omitted');
  });

  await check('AC9/10 call sites: no raw Placements create/update outside api-headcount.js', async () => {
    const bad = [];
    fs.readdirSync(JS).filter(f => f.endsWith('.js') && f !== 'api-headcount.js').forEach(f => {
      const src = strip(fs.readFileSync(path.join(JS, f), 'utf8'));
      if (/(createItem|updateItem)\(\s*['"]Placements['"]/.test(src)) bad.push(f);
    });
    eq(bad, [], 'raw Placements writes outside api-headcount.js');
  });

  return results;
}

module.exports = { run };
