// tests/health-reads-check.js - N-608 (MOB-3b): Node-side checks of the Data Health reads that moved out of os-admin.js into
// js/health-reads.js and of the Today Data Health row (js/api-today.js getTodayHealth, js/mobile-today.js mobileTodayHealth).
// Each check builds a vm context holding the REAL files behind stubbed reads; nothing touches a network. The record: false
// opt-out of _dhFetchListGrowth is checked in tests/list-growth-check.js. Run by tests/run.js after it, in the same totals.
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
const tick = () => new Promise(r => setImmediate(r));

// One context: the real files, no DOM. `calls` records what the stubs saw.
function makeCtx() {
  const calls = { warn: [], bundles: [], readAll: [], slots: [] };
  const sb = {
    console: { log() {}, error() {}, warn: (...a) => calls.warn.push(a.map(String).join(' ')) },
    Date, Math, JSON, Promise, Object, Array, Set, Map, String, Number, Error, Intl, RegExp, parseInt, parseFloat, isNaN,
    setTimeout, clearTimeout,
    escHtml: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'),
    act: (n, ...a) => ` data-act="${n}"${a.length ? ' data-args="' + a.join(',') + '"' : ''}`,
    registerActions: o => { sb.__actions = Object.keys(o); },
    getCurrentUser: () => ({ email: 'chris@example.com' }),
    mobileSkeletonBlock: () => '<div class="skeleton"></div>',
    mobilePageError: m => '<div class="err">' + m + '</div>',
    mobileNav: k => { sb.__nav.push(k); },
    __nav: [],
    __calls: calls,
  };
  vm.createContext(sb);
  const load = f => vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), sb, { filename: f });
  // the health bundle's own files in bundle order (each must load with nothing but config, utils and the briefing rules before it)
  ['config.js', 'utils.js', 'briefing-config.js', 'briefing-logic.js', 'admin-os-config.js', 'list-growth.js', 'diag-retention.js', 'api-admin.js',
    'api-home.js', 'admin-overview-logic.js', 'health-reads.js', 'api-today.js', 'mobile-today.js'].forEach(load);
  return sb;
}

// Stubs for every read the seven slots make, so healthReadAll runs end to end without a network.
function stubReads(sb, o) {
  o = o || {};
  const f = (name, val) => { sb[name] = async (...a) => { sb.__calls.slots.push([name, a[0]]); if (o.throws === name) throw new Error(name + ' failed'); return val; }; };
  f('_dhFetchLists', { lists: [], counts: [], deniedLists: [], excludedLists: [], growth: { rows: [], status: 'skipped', month: '2026-12', liveBaselines: {} }, statusByList: {}, schemaResults: [] });
  f('_dhFetchQuality', { nullProjectOk: true, nullProjectCount: 0, nullWeekEndingOk: true, nullWeekEndingCount: 0, anomalies: { ok: false }, headcountIntegrity: { ok: true, checks: [] }, slaTargets: { ok: false }, projectTeamIntegrity: { ok: true, checks: [] }, onboardingPlans: { ok: true, checks: [] } });
  f('_dhFetchPeople', { ptColumns: { ok: true, missing: [] }, pdpIdentity: { ok: true, checks: [] } });
  f('_dhFetchSystem', { diagList: [], graphMetrics: { ok: true, denied: false, agg: null } });
  f('getUserAssignments', []); f('getLeadershipAccess', []); f('getAnnouncementMessage', ''); f('getSeasonalEffect', ''); f('getDiagnosticsRetentionRows', []);
  sb.drSelectPurgeable = () => ({ eligible: 0 });
}

async function run() {
  const results = [];
  async function check(name, fn) {
    try { await fn(); results.push({ name: 'N-608 ' + name, ok: true }); } catch (e) {
      results.push({ name: 'N-608 ' + name, ok: false, message: e && e.message ? e.message : String(e) });
    }
  }

  await check('health-reads.js is declarations-only and loads with no DOM; the moved names are defined once, here', async () => {
    const src = fs.readFileSync(path.join(JS, 'health-reads.js'), 'utf8');
    const code = src.replace(/\/\/.*$/gm, '');
    ok(!/\b(document|window|localStorage|registerActions)\b/.test(code), 'no DOM / storage / registration');
    const top = (code.match(/^(?:const|let|var) [^\n]+/gm) || []).map(l => l.split(/[ =]/)[1]);
    eq(top.sort(), ['DH_RETIRED_ERROR_TYPES', '_OV_READS', '_dhAnomalyState'].sort(), 'its only top-level state');
    const os = fs.readFileSync(path.join(JS, 'os-admin.js'), 'utf8') + fs.readFileSync(path.join(JS, 'admin-overview.js'), 'utf8');
    ['_dhFetchLists', '_dhFetchQuality', '_dhFetchPeople', '_dhFetchSystem', '_dhFetchAnomalies', '_dhFetchListGrowth', '_dhFetchSlaTargets'].forEach(n => {
      ok(new RegExp('async function ' + n + '\\(').test(src), n + ' is in health-reads.js');
      ok(!new RegExp('function ' + n + '\\(').test(os), n + ' is gone from os-admin.js');
    });
    ok(!/const DH_RETIRED_ERROR_TYPES|let _dhAnomalyState|const _OV_READS/.test(os), 'no second declaration of the moved state');
    ok(/_dhAnomalyState\.flags\.get\(/.test(os), 'the Acknowledge / Restore handlers still read _dhAnomalyState');
    makeCtx();
  });

  await check('healthReadSlot / healthReadAll: every slot present, { ok: true, ...result } or { ok: false }; never rejects; opts reaches lists only', async () => {
    const sb = makeCtx(); stubReads(sb);
    const all = await sb.healthReadAll({ record: false });
    eq(Object.keys(all), ['lists', 'quality', 'people', 'system', 'access', 'homepage', 'retention'], 'seven slots');
    ok(Object.keys(all).every(k => all[k].ok === true), 'all ok');
    eq(sb.__calls.slots.filter(c => c[0] === '_dhFetchLists').map(c => c[1]), [{ record: false }], 'lists got the opts');
    eq(sb.__calls.slots.filter(c => c[0] === '_dhFetchQuality').map(c => c[1]), [undefined], 'the other slots take none');

    const bad = makeCtx(); stubReads(bad, { throws: '_dhFetchPeople' });
    const d = await bad.healthReadAll();
    eq([d.people, d.lists.ok, d.system.ok], [{ ok: false }, true, true], 'one failed read is one failed slot');
    ok(bad.__calls.warn.some(w => /Overview: people read failed/.test(w)), 'the Overview warn text is unchanged');

    const sync = makeCtx(); stubReads(sync);
    vm.runInContext('_OV_READS.system = () => { throw new Error("sync"); }', sync);
    eq((await sync.healthReadAll()).system, { ok: false }, 'a synchronous throw is a failed slot, not a rejection');
    eq(Object.keys(await sync.healthReadAll()).length, 7, 'still seven slots');
  });

  await check('getTodayHealth: { flags } = adminOverviewFlags over the seven slots, run read-only (record: false)', async () => {
    const sb = makeCtx(); stubReads(sb);
    const seen = [];
    const real = sb.healthReadAll;
    sb.healthReadAll = async o => { seen.push(o); return real(o); };
    const r = await sb.getTodayHealth();
    eq(seen, [{ record: false }], 'read-only');
    const data = await real({ record: false });
    eq(r.flags.map(f => [f.key, f.severity, f.count]), sb.adminOverviewFlags(data, Date.now()).map(f => [f.key, f.severity, f.count]), 'the Overview rule, not a second one');
    // a slot that did not run is a red flag, never clean (N-138)
    const f2 = makeCtx(); stubReads(f2, { throws: '_dhFetchSystem' });
    const r2 = await f2.getTodayHealth();
    ok(r2.flags.some(f => f.key === 'checkFailed' && f.severity === 'red'), 'a failed slot shows as a red check-failed flag');
  });

  await check('briefingHealth: a caption passes through; idle / running / failed / clear / flagged and health:false are as before', async () => {
    const sb = makeCtx();
    const h = x => sb.briefingHealth({ health: x });
    eq(h(false), null, 'false leaves the row out');
    eq([h(undefined).state, h({ state: 'running' }).state, h({ state: 'failed' }).state], ['idle', 'running', 'failed'], 'states');
    const clear = h({ state: 'done', flags: [], caption: 'Checked at 14:32' });
    eq([clear.state, clear.caption], ['done', 'Checked at 14:32'], 'clear + caption');
    const red = h({ state: 'done', flags: [{ severity: 'red' }, { severity: 'amber' }], caption: 'Checked at 09:05' });
    eq([red.text, red.severity, red.caption], ['Data Health: 1 red, 1 amber, 0 info', 'danger', 'Checked at 09:05'], 'flagged + caption');
    eq(h({ state: 'done', flags: [] }).caption, '', 'no caption when none is passed');
  });

  await check('Today row: idle with no bundle or read before a tap; a tap runs once, shows counts + time; failed retries; refresh keeps the result and never re-runs it; a slow run never paints over another tab', async () => {
    const sb = makeCtx(); stubReads(sb);
    ok(sb.__actions.join() === 'mobileTodayOpen,mobileTodayRetry,mobileTodayHealth', 'registered actions: ' + sb.__actions);
    let health = { count: 0, release: null, fail: false };
    sb.mobileLoadBundle = async files => { sb.__calls.bundles.push(files); };   // resolves at once: the sign-off load has settled
    sb.getTodayReads = () => ({ core: Promise.resolve(undefined), people: Promise.resolve(undefined), goals: Promise.resolve(undefined), actions: Promise.resolve(undefined) });
    sb.getTodaySignoffs = async () => null;
    sb.dropTodayCaches = () => {};
    sb.getTodayHealth = () => new Promise((res, rej) => { health.count++; health.release = () => health.fail ? rej(new Error('boom')) : res({ flags: [{ severity: 'red' }, { severity: 'info' }, { severity: 'info' }] }); });
    const c = { innerHTML: '', isConnected: true };
    await sb.mobileRenderToday(c); await tick();
    ok(/Data Health: tap to check/.test(c.innerHTML) && /data-act="mobileTodayHealth"/.test(c.innerHTML), 'idle row, wired to mobileTodayHealth');
    eq([sb.__calls.bundles.filter(b => b.some(f => /health-reads/.test(f))).length, health.count], [0, 0], 'no health bundle, no read before the tap');

    const run1 = sb.mobileTodayHealth(); await tick();
    ok(/Data Health: checking/.test(c.innerHTML) && /disabled/.test(c.innerHTML.slice(c.innerHTML.indexOf('mobileTodayHealth') - 40)), 'running: row says checking and is disabled');
    await sb.mobileTodayHealth();
    eq(health.count, 1, 'a second tap while running is ignored');
    health.release(); await run1;
    ok(/Data Health: 1 red, 0 amber, 2 info/.test(c.innerHTML) && /Checked at \d\d:\d\d/.test(c.innerHTML), 'done: counts and the time');
    eq(sb.__calls.bundles.filter(b => b.some(f => /health-reads/.test(f))).length, 1, 'the health bundle was asked for once');

    await sb.mobileRefreshToday(c); await tick();
    ok(/Data Health: 1 red/.test(c.innerHTML) && /Checked at/.test(c.innerHTML) && health.count === 1, 'a pull-to-refresh keeps the last result and does not re-run it');

    health.fail = true;
    const run2 = sb.mobileTodayHealth(); await tick(); health.release(); await run2;
    ok(/could not run\. Tap to retry/.test(c.innerHTML), 'a throw is the failed row');
    health.fail = false;
    const run3 = sb.mobileTodayHealth(); await tick(); health.release(); await run3;
    eq(health.count, 3, 'a re-tap runs it again');
    ok(/Data Health: 1 red/.test(c.innerHTML), 'and shows the new result');

    // a slow run that ends after the viewer left Today does not repaint the shared container
    vm.runInContext("_mobileTab = 'risk'", sb);
    const before = c.innerHTML = '<b>risk</b>';
    const run4 = sb.mobileTodayHealth(); await tick(); health.release(); await run4;
    eq(c.innerHTML, before, 'the Risk tab is left alone');
  });

  await check('Today row waits for the sign-off bundle before loading its own (shared files are inserted once)', async () => {
    const sb = makeCtx(); stubReads(sb);
    let release; const gate = new Promise(r => { release = r; });
    sb.mobileLoadBundle = files => { sb.__calls.bundles.push(files); return /project-team/.test(files.join()) ? gate : Promise.resolve(); };
    sb.getTodayReads = () => ({ core: Promise.resolve(undefined), people: Promise.resolve(undefined), goals: Promise.resolve(undefined), actions: Promise.resolve(undefined) });
    sb.getTodaySignoffs = async () => null; sb.dropTodayCaches = () => {};
    sb.getTodayHealth = async () => ({ flags: [] });
    const c = { innerHTML: '', isConnected: true };
    await sb.mobileRenderToday(c); await tick();
    const run = sb.mobileTodayHealth(); await tick();
    eq(sb.__calls.bundles.filter(b => /health-reads/.test(b.join())).length, 0, 'the health bundle is not asked for while the sign-off load is in flight');
    release(); await run;
    eq(sb.__calls.bundles.filter(b => /health-reads/.test(b.join())).length, 1, 'then it is');
    ok(/Data Health: no flags/.test(c.innerHTML), 'and the row shows the result');
  });

  await check('BUNDLES.health: every first-party name health-reads.js, getTodayHealth and the bundle files use is on mobile.html or in the signoffs / health bundles; paths exist; none is a static tag', async () => {
    const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
    const files = fs.readdirSync(JS).filter(f => f.endsWith('.js'));
    const src = {}; files.forEach(f => { src[f] = strip(fs.readFileSync(path.join(JS, f), 'utf8')); });
    const decl = Object.create(null);
    files.forEach(f => src[f].replace(/^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)|^(?:const|let|var)\s+([A-Za-z_$][\w$]*)/gm, (m, a, b) => { (decl[a || b] = decl[a || b] || new Set()).add(f); return m; }));
    const html = fs.readFileSync(path.join(JS, '..', 'mobile.html'), 'utf8');
    const statics = new Set((html.match(/src="js\/([^"]+\.js)"/g) || []).map(s => s.slice(8, -1)));
    const B = JSON.parse(JSON.stringify(vm.runInContext('CONFIG.BRIEFING.BUNDLES', makeCtx())));
    const sign = new Set(B.signoffs.map(f => f.slice(3))), health = B.health.map(f => f.slice(3));
    health.forEach(f => { ok(files.includes(f), f + ' exists'); ok(!statics.has(f), f + ' is not also a static tag'); });
    ok(/^js\/[a-z0-9-]+\.js$/.test(B.health.join('\n').split('\n')[0]) && B.health.every(f => /^js\/[a-z0-9-]+\.js$/.test(f)), 'same-origin fixed paths');
    const have = new Set([...statics, ...sign, ...health]);
    const missing = [];
    const bare = c => c.replace(/^\s*[A-Za-z_$][\w$]*\s*:/gm, '').replace(/\.[A-Za-z_$][\w$]*/g, '');   // object keys and property names are not globals
    const check = (label, code, own) => new Set(bare(code).match(/\b[A-Za-z_$][\w$]*\b/g)).forEach(id => {
      if (own.has(id) || !decl[id] || [...decl[id]].some(x => have.has(x))) return;
      missing.push(label + ': ' + id + ' (declared in ' + [...decl[id]].join(', ') + ')');
    });
    const ownOf = f => new Set(Object.keys(decl).filter(n => decl[n].has(f)));
    health.forEach(f => check(f, src[f], ownOf(f)));
    const at = src['api-today.js'].indexOf('async function getTodayHealth');
    check('getTodayHealth', src['api-today.js'].slice(at), new Set());
    eq(missing, [], 'no name resolves to a file that is not loaded');
    // the order inside the bundle: config, then the rules and reads that read it, health-reads.js last
    eq([health[0], health[health.length - 1]], ['admin-os-config.js', 'health-reads.js'], 'config first, the reads last');
  });

  return results;
}

module.exports = { run };
