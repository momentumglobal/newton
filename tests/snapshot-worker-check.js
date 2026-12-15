// tests/snapshot-worker-check.js — N-086.1: Node-side checks of the weekly Snapshots worker
// (tools/snapshot-worker.js, .github/workflows/snapshots-weekly.yml).
//
// Run by tests/run.js after the vm assertions, like mcp-bootstrap-check.js. No network: the Microsoft token
// endpoint and Graph are fakes (the fixture Graph from tests/mcp-tools-check.js), Newton's scripts are read from
// this checkout. run() resolves [{ name, ok, message }].
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const SECRET = 'fake-secret-VALUE-9f3a';
const TOKEN = 'fake-access-token-VALUE-77c1';
const CLIENT = 'fake-client-id-0001';
const GRAPH = 'https://graph.microsoft.com/v1.0';

function ok(cond, msg) { if (!cond) throw new Error(msg); }
function eq(a, b, msg) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(`${msg}: expected ${y}, got ${x}`);
}

function sundayOnOrBefore(d) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - d.getUTCDay()));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
}

async function run() {
  const results = [];
  async function check(name, fn) {
    try { await fn(); results.push({ name: 'N-086.1 ' + name, ok: true }); }
    catch (e) { results.push({ name: 'N-086.1 ' + name, ok: false, message: e && e.message ? e.message : String(e) }); }
  }

  const worker = require(path.join(ROOT, 'tools', 'snapshot-worker.js'));
  const { createStorage } = require(path.join(ROOT, 'mcp', 'bootstrap', 'loader.js'));
  const { makeGraph, loadFixtures, materialise } = require('./mcp-tools-check.js');
  const FIX = loadFixtures();
  const freshLists = () => JSON.parse(JSON.stringify(materialise(FIX.lists).lists));
  const customerNames = freshLists().Projects.map(p => p.Title);

  // A realFetch for the worker: the token endpoint, else the fixture Graph. Records every call.
  function makeWorld(lists, gopts = {}, tokenStatus = 200) {
    const g = makeGraph(lists, gopts);
    const calls = [];
    const realFetch = async (url, o) => {
      const u = String(url);
      calls.push({ url: u, method: ((o && o.method) || 'GET').toUpperCase() });
      if (u.startsWith('https://login.microsoftonline.com/')) {
        const form = new URLSearchParams(o.body);
        if (form.get('client_secret') !== SECRET || form.get('grant_type') !== 'client_credentials' ||
            form.get('scope') !== 'https://graph.microsoft.com/.default') {
          return new Response(JSON.stringify({ error: 'invalid_client', error_codes: [7000215] }), { status: 401 });
        }
        if (tokenStatus !== 200) return new Response(JSON.stringify({ error: 'invalid_client', error_codes: [7000215] }), { status: tokenStatus });
        return new Response(JSON.stringify({ access_token: TOKEN, expires_in: 3600 }), { status: 200 });
      }
      return g.graphFetch(u, o);
    };
    return { realFetch, calls, writes: (gopts.writes = gopts.writes || []), lists };
  }
  const env = (extra = {}) => Object.assign({ NEWTON_WORKER_CLIENT_ID: CLIENT, NEWTON_WORKER_CLIENT_SECRET: SECRET }, extra);
  async function runWorker(world, envExtra, now) {
    const logs = [];
    const code = await worker.run({ env: env(envExtra), jsDir: path.join(ROOT, 'js'), realFetch: world.realFetch,
      log: (...a) => logs.push(a.join(' ')), now: now || Date.now });
    return { code, logs, text: logs.join('\n') };
  }

  // The expected project set, from the real rule, not from a copy of it.
  const excl = (() => {
    const ctx = vm.createContext({ console });
    ['config.js', 'utils.js', 'project-types.js'].forEach(f => { try { vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', f), 'utf8'), ctx, { filename: f }); } catch (e) { /* utils may need more; project-types only needs CONFIG */ } });
    return p => vm.runInContext('isKpiExcludedProject', ctx)(p);
  })();
  const expectedIds = freshLists().Projects.filter(p => p.Status === 'Active' && !excl(p)).map(p => String(p.id)).sort();
  const lastSunday = sundayOnOrBefore(new Date());

  await check('AC4/AC5 end to end: one create per active, non-excluded project; the 11 Snapshots columns; Utilisation null; week = the Sunday just gone', async () => {
    const world = makeWorld(freshLists());
    const r = await runWorker(world);
    eq(r.code, 0, 'exit code (log: ' + r.text.slice(0, 400) + ')');
    const posts = world.writes.filter(w => w.method === 'POST');
    ok(world.writes.every(w => w.list === 'Snapshots'), 'every write is to Snapshots');
    ok(expectedIds.length >= 2, 'fixture sanity: at least two projects expected');
    eq(posts.map(w => String(w.fields.ProjectIDLookupId)).sort(), expectedIds, 'projects written (Internal / no-dashboard / closed excluded)');
    posts.forEach(w => {
      eq(Object.keys(w.fields).sort(), ['ActivityTotals', 'AvgDaysOpen', 'CreatedAt', 'FlaggedCount', 'OpenRoles', 'PlacementsInPeriod',
        'ProjectIDLookupId', 'RolesByStage', 'Title', 'Utilisation', 'WeekEndingDate'].sort(), 'columns');
      eq(w.fields.Utilisation, null, 'Utilisation stays null');
      ok(w.fields.Title.endsWith('wk ending ' + lastSunday), 'Title names the week ' + lastSunday + ': ' + w.fields.Title);
      ok(String(w.fields.WeekEndingDate).startsWith(lastSunday), 'WeekEndingDate is ' + lastSunday + ': ' + w.fields.WeekEndingDate);
      ok(typeof w.fields.FlaggedCount === 'number', 'FlaggedCount populated');
      eq(Object.keys(JSON.parse(w.fields.RolesByStage)).includes('Closed') || Object.keys(JSON.parse(w.fields.RolesByStage)).includes('Cancelled'), false, 'RolesByStage excludes the terminal stages (N-111)');
    });
  });

  await check('AC6 re-run: rows are updated, none created; row count unchanged', async () => {
    const world = makeWorld(freshLists());
    await runWorker(world);
    const before = world.lists.Snapshots.length;
    world.writes.length = 0;
    const r = await runWorker(world);
    eq(r.code, 0, 'second run exit');
    eq(world.writes.filter(w => w.method === 'POST').length, 0, 'no creates on the second run');
    eq(world.writes.filter(w => w.method === 'PATCH').length, expectedIds.length, 'one update per project');
    eq(world.lists.Snapshots.length, before, 'row count unchanged');
  });

  await check('AC11 (N-614) scheduled slots: the first creates every row; the next four write nothing and say N skipped; a manual run still updates every row', async () => {
    const world = makeWorld(freshLists());
    const sched = { GITHUB_EVENT_NAME: 'schedule' };
    const n = expectedIds.length;
    const first = await runWorker(world, sched);
    eq(first.code, 0, 'first slot exit (log: ' + first.text.slice(0, 300) + ')');
    eq(world.writes.filter(w => w.method === 'POST').length, n, 'the first slot creates one row per project');
    ok(new RegExp(n + ' projects \\(' + n + ' created, 0 updated, 0 skipped\\)').test(first.text), 'first summary: ' + first.text);
    const rows = world.lists.Snapshots.length;
    world.writes.length = 0;
    for (let i = 0; i < 4; i++) {
      const r = await runWorker(world, sched);
      eq(r.code, 0, 'repeat slot exit');
      ok(new RegExp('\\(0 created, 0 updated, ' + n + ' skipped\\)').test(r.text), 'repeat summary: ' + r.text);
      expectedIds.forEach(id => ok(r.text.includes(id), 'project ids are still logged'));
    }
    eq(world.writes.length, 0, 'no write of any kind after the first slot');
    eq(world.lists.Snapshots.length, rows, 'row count unchanged');
    const m = await runWorker(world, { GITHUB_EVENT_NAME: 'workflow_dispatch' });
    eq(world.writes.filter(w => w.method === 'PATCH').length, n, 'a manual run updates every row');
    eq(world.writes.filter(w => w.method === 'POST').length, 0, 'and creates none');
    ok(new RegExp(n + ' projects \\(0 created, ' + n + ' updated, 0 skipped\\)').test(m.text), 'manual summary (written = projects, skipped 0): ' + m.text);
  });

  await check('AC12 (N-614) a scheduled slot after a part-written week creates only the missing row and patches nothing', async () => {
    const world = makeWorld(freshLists());
    const sched = { GITHUB_EVENT_NAME: 'schedule' };
    await runWorker(world, sched);
    const n = expectedIds.length;
    ok(n >= 2, 'fixture sanity');
    world.lists.Snapshots.pop();
    world.writes.length = 0;
    const r = await runWorker(world, sched);
    eq(r.code, 0, 'exit');
    eq(world.writes.filter(w => w.method === 'POST').length, 1, 'one row created');
    eq(world.writes.filter(w => w.method === 'PATCH').length, 0, 'no existing row patched');
    ok(new RegExp('\\(1 created, 0 updated, ' + (n - 1) + ' skipped\\)').test(r.text), 'summary: ' + r.text);
    eq(world.lists.Snapshots.length, n, 'the week is whole again');
  });

  await check('AC13 (N-618) a repository_dispatch run behaves like a scheduled one: the first creates every row, the second writes nothing and says N skipped; a manual run still updates every row', async () => {
    const world = makeWorld(freshLists());
    const dispatch = { GITHUB_EVENT_NAME: 'repository_dispatch' };
    const n = expectedIds.length;
    const first = await runWorker(world, dispatch);
    eq(first.code, 0, 'first dispatch exit (log: ' + first.text.slice(0, 300) + ')');
    eq(world.writes.filter(w => w.method === 'POST').length, n, 'the first dispatch creates one row per project');
    ok(new RegExp(n + ' projects \\(' + n + ' created, 0 updated, 0 skipped\\)').test(first.text), 'first summary: ' + first.text);
    const rows = world.lists.Snapshots.length;
    world.writes.length = 0;
    const again = await runWorker(world, dispatch);
    eq(again.code, 0, 'second dispatch exit');
    ok(new RegExp('\\(0 created, 0 updated, ' + n + ' skipped\\)').test(again.text), 'second summary: ' + again.text);
    eq(world.writes.length, 0, 'no write of any kind on the second dispatch');
    eq(world.lists.Snapshots.length, rows, 'row count unchanged');
    await runWorker(world, { GITHUB_EVENT_NAME: 'workflow_dispatch' });
    eq(world.writes.filter(w => w.method === 'PATCH').length, n, 'a manual run updates every row');
    eq(world.writes.filter(w => w.method === 'POST').length, 0, 'and creates none');
  });

  await check('AC4 parity: the worker (shimmed) writes the same fields as writeSnapshotsForWeek in a plain context', async () => {
    const wWorld = makeWorld(freshLists());
    await runWorker(wWorld);
    // Plain context: the same scripts, the fixture Graph straight in (no shim), same instant for CreatedAt.
    const lists = freshLists();
    const g = makeGraph(lists, {});
    const sb = { console: { log() {}, info() {}, warn() {}, error() {}, debug() {}, trace() {} }, setTimeout, clearTimeout, URL, URLSearchParams,
      TextEncoder, TextDecoder, structuredClone, AbortController, sessionStorage: createStorage(), localStorage: createStorage(),
      getToken: async () => 'x', getCurrentUser: () => ({ email: '' }), isSignedIn: () => true, authReady: Promise.resolve(), fetch: g.graphFetch };
    const ctx = vm.createContext(sb);
    worker.SCRIPTS.forEach(f => vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', f), 'utf8'), ctx, { filename: f }));
    ctx.__we = lastSunday;
    await vm.runInContext('writeSnapshotsForWeek(__we)', ctx);
    const strip = rows => rows.filter(w => w.method === 'POST').map(w => { const f = Object.assign({}, w.fields); delete f.CreatedAt; return f; })
      .sort((a, b) => a.ProjectIDLookupId - b.ProjectIDLookupId);
    // g's writes were recorded on the options object makeGraph was given: re-read them from the list instead.
    const plain = lists.Snapshots.map(r => { const f = Object.assign({}, r); delete f.id; delete f.CreatedAt; return f; })
      .sort((a, b) => a.ProjectIDLookupId - b.ProjectIDLookupId);
    eq(strip(wWorld.writes), plain, 'worker rows equal the plain-context rows');
  });

  await check('AC7 Graph shim: reads of the seven lists pass; People, other-list writes, bad fields, PUT / DELETE, other hosts, $batch with a blocked GET all throw before any network call', async () => {
    const calls = [];
    const cfg = { SP_SITE_ID: 'site-1', LIST_FIELDS: { Snapshots: ['Title', 'OpenRoles'] } };
    const f = worker.createWorkerFetch({ getConfig: () => cfg, realFetch: async (u, o) => { calls.push(u); return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }); }, log: () => {} });
    const base = `${GRAPH}/sites/site-1/lists/`;
    for (const l of ['Projects', 'Roles', 'RoleHeadcount', 'RoleHistory', 'WeeklyActivity', 'Placements', 'Snapshots']) {
      await f(`${base}${l}/items?$top=5`, { method: 'GET' });
    }
    await f(`${base}Roles/items/delta`, { method: 'GET' });
    await f(`${base}Snapshots/items`, { method: 'POST', body: JSON.stringify({ fields: { Title: 'x' } }) });
    await f(`${base}Snapshots/items/12`, { method: 'PATCH', body: JSON.stringify({ fields: { OpenRoles: 1 } }) });
    await f(`${GRAPH}/$batch`, { method: 'POST', body: JSON.stringify({ requests: [{ id: '1', method: 'GET', url: '/sites/site-1/lists/Roles/items' }] }) });
    const allowed = calls.length;
    eq(allowed, 11, 'allowed calls reached the network');
    const bad = [
      ['GET People', () => f(`${base}People/items`, { method: 'GET' })],
      ['POST Roles', () => f(`${base}Roles/items`, { method: 'POST', body: JSON.stringify({ fields: { Title: 'x' } }) })],
      ['PATCH Roles', () => f(`${base}Roles/items/1`, { method: 'PATCH', body: JSON.stringify({ fields: { Stage: 'x' } }) })],
      ['PATCH Snapshots unlisted field', () => f(`${base}Snapshots/items/1`, { method: 'PATCH', body: JSON.stringify({ fields: { Notes: 'x' } }) })],
      ['POST Snapshots extra body key', () => f(`${base}Snapshots/items`, { method: 'POST', body: JSON.stringify({ fields: { Title: 'x' }, extra: 1 }) })],
      ['PUT Snapshots', () => f(`${base}Snapshots/items/1`, { method: 'PUT', body: '{}' })],
      ['DELETE Snapshots', () => f(`${base}Snapshots/items/1`, { method: 'DELETE' })],
      ['other host', () => f('https://example.com/x', { method: 'GET' })],
      ['other site', () => f(`${GRAPH}/sites/other/lists/Roles/items`, { method: 'GET' })],
      ['$batch with People', () => f(`${GRAPH}/$batch`, { method: 'POST', body: JSON.stringify({ requests: [{ id: '1', method: 'GET', url: '/sites/site-1/lists/People/items' }] }) })],
      ['$batch with a write', () => f(`${GRAPH}/$batch`, { method: 'POST', body: JSON.stringify({ requests: [{ id: '1', method: 'PATCH', url: '/sites/site-1/lists/Snapshots/items/1' }] }) })],
      ['/me', () => f(`${GRAPH}/me`, { method: 'GET' })],
    ];
    for (const [label, fn] of bad) {
      let threw = null;
      try { await fn(); } catch (e) { threw = e; }
      ok(threw && threw.status === 405, `${label} must be refused with 405`);
    }
    eq(calls.length, allowed, 'no refused call reached the network');
  });

  await check('AC8 failure paths exit 1 and never print the secret, a token, a customer name or row data', async () => {
    const cases = [];
    cases.push(['missing client id', await runWorker(makeWorld(freshLists()), { NEWTON_WORKER_CLIENT_ID: '' })]);
    cases.push(['missing secret', await runWorker(makeWorld(freshLists()), { NEWTON_WORKER_CLIENT_SECRET: '' })]);
    cases.push(['wrong secret (token endpoint 401)', await runWorker(makeWorld(freshLists()), { NEWTON_WORKER_CLIENT_SECRET: 'not-the-secret' })]);
    cases.push(['Graph 500 mid-run', await runWorker(makeWorld(freshLists(), { fail: ['Roles'] }))]);
    cases.push(['Graph 500 on write', await runWorker(makeWorld(freshLists(), { failWrite: () => true }))]);
    for (const [label, r] of cases) {
      eq(r.code, 1, label + ' exits 1');
      ok(r.logs.length > 0, label + ' says why');
      ok(!r.text.includes(SECRET) && !r.text.includes(TOKEN), label + ' leaks no credential');
    }
    ok(/CLIENT_ID is not set/.test(cases[0][1].text), 'names the missing variable');
    ok(/CLIENT_SECRET is not set/.test(cases[1][1].text), 'names the missing variable');
    ok(/AADSTS7000215/.test(cases[2][1].text), 'token failure names the AADSTS code');
  });

  await check('AC9 WEEK_ENDING: a non-Sunday or malformed value exits 1; a valid Sunday is the week written', async () => {
    for (const bad of ['2026-12-14', '2026-13-01', 'last week', '2026-12-13T00:00:00Z']) {
      const r = await runWorker(makeWorld(freshLists()), { WEEK_ENDING: bad });
      eq(r.code, 1, `WEEK_ENDING ${bad} exits 1`);
      ok(/must be a Sunday/.test(r.text), 'clear message');
    }
    const world = makeWorld(freshLists());
    const r = await runWorker(world, { WEEK_ENDING: '2026-12-06' });
    eq(r.code, 0, 'a Sunday is accepted');
    ok(world.writes.length > 0 && world.writes.every(w => w.fields.Title.endsWith('wk ending 2026-12-06')), 'the override week is written');
    // Default week: Monday 14 Dec 2026 08:00 UTC -> Sunday 13 Dec.
    const w2 = makeWorld(freshLists());
    const r2 = await runWorker(w2, {}, () => Date.UTC(2026, 11, 14, 8, 0, 0));
    eq(r2.code, 0, 'default week run');
    ok(w2.writes.every(w => w.fields.Title.endsWith('wk ending 2026-12-13')), 'Monday 14 Dec writes week ending 13 Dec');
  });

  await check('AC8 log hygiene: a good run logs the week, counts and project ids only — no customer name, note, candidate, secret or token', async () => {
    const world = makeWorld(freshLists());
    const r = await runWorker(world);
    eq(r.code, 0, 'exit');
    ok(/week ending \d{4}-\d{2}-\d{2}: \d+ projects/.test(r.text), 'the summary line is there');
    ok(expectedIds.every(id => r.text.includes(id)), 'project ids are logged');
    customerNames.concat(['ZZQ-', SECRET, TOKEN, CLIENT, 'Bearer']).forEach(s => ok(!r.text.includes(s), 'log must not contain ' + s));
    ok(world.calls.filter(c => c.url.startsWith('https://login.microsoftonline.com/')).length === 1, 'one token request for the whole run');
  });

  await check('AC10 workflow file: one timezone entry with five Monday slots, London-hour guard before the run, dispatch input bypasses it, least permissions, concurrency, TZ, pinned actions, no installs, no literal secret', async () => {
    const y = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'snapshots-weekly.yml'), 'utf8');
    const code = y.split('\n').filter(l => !/^\s*#/.test(l)).join('\n');
    const crons = code.match(/^\s*- cron: .*$/gm) || [];
    eq(crons.length, 1, 'exactly one cron entry (N-614)');
    ok(code.includes("- cron: '7,17,27,37,47 9 * * 1'\n      timezone: 'Europe/London'\n"), 'the entry carries timezone Europe/London in the same item');
    const cf = /- cron: '([^']+)'/.exec(code)[1].split(' ');
    const mins = cf[0].split(',').map(Number);
    ok(mins.length === 5 && mins.every((m, i) => m > 0 && m < 60 && (i === 0 || m - mins[i - 1] >= 10)), 'five slots at least 10 minutes apart, none on the hour');
    ok(cf[1] === '9', 'every slot is in the gate hour (09 London)');
    ok(/workflow_dispatch:\s*\n\s*inputs:\s*\n\s*week_ending:/.test(code), 'dispatch input week_ending');
    ok(/permissions:\s*\n\s*contents: read\s*\n/.test(code) && !/(contents|pages|id-token|actions|issues|pull-requests): write/.test(code), 'permissions: contents read only');
    ok(/concurrency:\s*\n\s*group: snapshots-weekly/.test(code), 'concurrency group');
    ok(/TZ: Europe\/London/.test(code), 'TZ set');
    const gate = code.indexOf('id: gate'), runAt = code.indexOf('node tools/snapshot-worker.js');
    ok(gate > 0 && runAt > gate, 'guard step precedes the run step');
    ok(/github\.event_name }}" = "schedule"/.test(code) && /github\.event_name }}" = "repository_dispatch"/.test(code) && /date \+%H\)" != "09"/.test(code), 'guard is for scheduled and dispatched runs (N-618) and tests London hour 09');
    ok(!/github\.event_name }}" = "workflow_dispatch"/.test(code), 'a manual run still bypasses the guard (N-618)');
    ok(/repository_dispatch:\s*\n\s*types: \[newton-snapshots]\s*\n/.test(code) && (code.match(/repository_dispatch:/g) || []).length === 1, 'one repository_dispatch trigger with the single type newton-snapshots (N-618)');
    ok(!/client_payload/.test(y), 'the dispatch payload is never read (N-618)');
    ok((code.match(/London time \$\(date \+%H:%M\)/g) || []).length === 2, 'the gate prints the London time on both branches (N-614)');
    ok((code.match(/steps\.gate\.outputs\.go == 'true'/g) || []).length === 3, 'checkout, setup and run are all gated');
    ok(/actions\/checkout@v\d+/.test(code) && /actions\/setup-node@v\d+/.test(code), 'actions pinned to a version');
    ok(!/\b(npm|npx|pip|yarn|pnpm)\b/.test(code), 'no package install step');
    ok(!/upload-artifact/.test(code), 'no artifacts');
    ok(/vars\.NEWTON_WORKER_CLIENT_ID/.test(code) && /secrets\.NEWTON_WORKER_CLIENT_SECRET/.test(code), 'credentials come from the repo variable and secret');
    ok(!/client_secret|[A-Za-z0-9~_.-]{34,}/.test(code.replace(/NEWTON_WORKER_CLIENT_SECRET/g, '')), 'no literal secret-shaped value');
  });

  return results;
}

module.exports = { run };
