// tests/reminder-worker-check.js — N-605 (AR-2, epic N-603 "Activity Reminder"): Node-side checks of the Friday reminder worker
// (tools/reminder-worker.js, tools/worker-core.js, js/api-activity-reminder.js writeActivityRemindersForWeek, and
// .github/workflows/activity-reminder-weekly.yml).
//
// Run by tests/run.js after tests/snapshot-worker-check.js. No network: the Microsoft token endpoint and Graph are fakes (the
// fixture Graph from tests/mcp-tools-check.js), Newton's scripts are read from this checkout. run() resolves
// [{ name, ok, message }]. "Today" is injected through the worker's `now`, so a check never depends on the real date or on TZ.
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SECRET = 'fake-secret-VALUE-9f3a';
const TOKEN = 'fake-access-token-VALUE-77c1';
const CLIENT = 'fake-client-id-0001';
const GRAPH = 'https://graph.microsoft.com/v1.0';
const FRI = Date.UTC(2026, 11, 11, 12, 7);      // Fri 11 Dec 2026 12:07 London (GMT): the first real Friday
const WEEK = '2026-12-13';                       // its week ending
const A = 'ann@mg.test', B = 'ben@mg.test', C = 'cat@mg.test', D = 'dan@mg.test', E = 'eve@mg.test', F = 'fay@mg.test';
const TITLES = ['ZZQ-Acme Corp', 'ZZQ-Beta Ltd'];

function ok(cond, msg) { if (!cond) throw new Error(msg); }
function eq(a, b, msg) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(`${msg}: expected ${y}, got ${x}`);
}

// Roles and WeeklyActivity for the scenario. Expected: A (3 band roles, 2 logged) -> 1 missing; B (1 band role, none logged)
// -> 1 missing; C all logged; D has only a Backlog role; the unowned role is skipped; the E+F co-owned role has F's row.
function scenarioLists() {
  const role = (id, stage, tp, title) => ({ id: String(id), Title: title || TITLES[id % 2], Stage: stage, TalentPartner: tp });
  // N-617: stored the way isoDate() writes them (T12:00:00Z), so the fixture Graph answers as SharePoint does.
  const act = (roleId, tp) => ({ id: 'wa' + roleId, RoleIDLookupId: String(roleId), TalentPartner: tp, WeekEndingDate: WEEK + 'T12:00:00Z' });
  // One row on the unowned role 7 for each other week a check below runs (no TP's count changes), so those weeks are not
  // "no rows at all", which the writer refuses (N-617).
  const other = ['2026-07-12', '2026-07-19', '2026-12-20', '2026-12-27', '2027-01-03', '2027-01-10']
    .map(w => ({ id: 'wo' + w, RoleIDLookupId: '7', TalentPartner: '', WeekEndingDate: w + 'T12:00:00Z' }));
  return {
    Roles: [
      role(1, 'Sourcing', A), role(2, 'Interview 1', A), role(3, 'Final Interview', A),
      role(4, 'Submitted', B), role(5, 'Sourcing', C), role(6, 'Backlog', D), role(7, 'Sourcing', ''),
      role(8, 'Interview 2+', E + ';' + F),
    ],
    WeeklyActivity: [act(1, A), act(2, A), act(5, C), act(8, F), { id: 'wa-old', RoleIDLookupId: '3', TalentPartner: A, WeekEndingDate: '2026-12-06T12:00:00Z' }].concat(other),
    Notifications: [],
    Projects: [], People: [{ id: '1', Title: 'ZZQ-Person' }],
  };
}

async function run() {
  const results = [];
  async function check(name, fn) {
    try { await fn(); results.push({ name: 'N-605 ' + name, ok: true }); }
    catch (e) { results.push({ name: 'N-605 ' + name, ok: false, message: e && e.message ? e.message : String(e) }); }
  }

  const worker = require(path.join(ROOT, 'tools', 'reminder-worker.js'));
  const core = require(path.join(ROOT, 'tools', 'worker-core.js'));
  const { makeGraph } = require('./mcp-tools-check.js');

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
      log: (...a) => logs.push(a.join(' ')), now: () => (now === undefined ? FRI : now) });
    return { code, logs, text: logs.join('\n') };
  }
  const posts = w => w.writes.filter(x => x.method === 'POST');
  const graphCalls = w => w.calls.filter(c => c.url.startsWith(GRAPH));

  await check('AC3 rows: one per TP missing roles (A 1, B 1); none for C, D, the unowned role or the co-owned role with a row; every column as specified', async () => {
    const world = makeWorld(scenarioLists());
    const r = await runWorker(world);
    eq(r.code, 0, 'exit code (log: ' + r.text.slice(0, 300) + ')');
    ok(world.writes.every(w => w.list === 'Notifications' && w.method === 'POST'), 'every write is a POST to Notifications');
    const rows = posts(world).map(w => w.fields);
    eq(rows.map(f => f.RecipientEmail), [A, B], 'one row each for ann and ben, in email order');
    const body = 'You have 1 role with no activity logged for week 50 (w/e 13 Dec).';
    rows.forEach(f => {
      eq(Object.keys(f).sort(), ['Body', 'CreatedAt', 'DeepLink', 'IsRead', 'RecipientEmail', 'Status', 'Title', 'Tone', 'TriggerKey', 'TriggerType'], 'columns');
      eq([f.TriggerType, f.Status, f.IsRead, f.Tone, f.DeepLink], ['activityReminder', 'active', false, 'attention', 'reporting.html#activity'], 'fixed values');
      eq([f.Title, f.Body], [body, body], 'Title and Body are the N-604 text with the week');
      ok(f.Title.length <= 80, 'Title stays under the 80 characters fireNotification cuts at');
      eq(f.TriggerKey, 'ar:activityReminder:' + f.RecipientEmail + ':' + WEEK, 'key');
      ok(/^\d{4}-\d{2}-\d{2}T/.test(f.CreatedAt) && f.CreatedAt === new Date(FRI).toISOString(), 'CreatedAt is the run instant');
    });
    ok(/week ending 2026-12-13: 2 TPs \(2 created, 0 skipped\)/.test(r.text), 'summary line: ' + r.text);
  });

  await check('AC4 idempotent: a second run writes nothing; a cleared or read row counts as existing; a new week and a new TP are still written', async () => {
    const world = makeWorld(scenarioLists());
    await runWorker(world);
    eq(posts(world).length, 2, 'first run');
    world.writes.length = 0;
    let r = await runWorker(world);
    eq(posts(world).length, 0, 'no creates on the second run');
    ok(/2 TPs \(0 created, 2 skipped\)/.test(r.text), 'summary: ' + r.text);
    // The TP's page load cleared ann's reminder and ben read his: a Friday re-run must not bring either back.
    world.lists.Notifications.forEach(n => { if (n.RecipientEmail === A) n.Status = 'cleared'; else n.IsRead = true; });
    await runWorker(world);
    eq(posts(world).length, 0, 'cleared and read rows still count as existing');
    // A new TP missing roles the same week is written; a new week writes new rows.
    world.lists.Roles.push({ id: '9', Title: TITLES[0], Stage: 'Sourcing', TalentPartner: D });
    await runWorker(world);
    eq(posts(world).map(w => w.fields.RecipientEmail), [D], 'a TP who now has a missing role is written once');
    world.writes.length = 0;
    const nextFri = Date.UTC(2026, 11, 18, 12, 7);
    await runWorker(world, {}, nextFri);
    // Nobody has logged anything for the week ending 20 Dec yet, so every owner of a band role is reminded for it.
    eq(posts(world).map(w => w.fields.TriggerKey).sort(), [A, B, C, D, E, F].map(e => 'ar:activityReminder:' + e + ':2026-12-20'), 'a new week writes its own rows');
  });

  await check('AC5 dry run: the same reads and counts, zero writes', async () => {
    const world = makeWorld(scenarioLists());
    const r = await runWorker(world, { DRY_RUN: 'true' });
    eq(r.code, 0, 'exit');
    eq(world.writes.length, 0, 'no writes at all');
    eq(world.calls.filter(c => c.method === 'POST' && /\/lists\/[^/]+\/items(\/\d+)?$/.test(c.url)).length, 0, 'no create or update reached Graph');
    ok(/2 TPs \(dry run: 2 would be created, 0 skipped, nothing written\)/.test(r.text), 'log says dry run: ' + r.text);
    eq(world.lists.Notifications.length, 0, 'Notifications unchanged');
    // Positive control: the same filter does see the creates of a real run, so the zero above means something.
    const real = makeWorld(scenarioLists());
    await runWorker(real);
    eq(real.calls.filter(c => c.method === 'POST' && /\/lists\/[^/]+\/items(\/\d+)?$/.test(c.url)).length, 2, 'control: a real run makes two creates');
  });

  await check('AC6 week: the default is this week\'s Sunday for the London date (GMT and BST); a named Sunday this week or last week is accepted; anything else exits 1 with no Graph call', async () => {
    const dry = { DRY_RUN: 'true' };
    let w = makeWorld(scenarioLists());
    ok(/week ending 2026-12-13:/.test((await runWorker(w, dry, FRI)).text), 'Fri 11 Dec 12:07 GMT -> 13 Dec');
    w = makeWorld(scenarioLists());
    ok(/week ending 2026-07-12:/.test((await runWorker(w, dry, Date.UTC(2026, 6, 10, 11, 7))).text), 'Fri 10 Jul 11:07 UTC (12:07 BST) -> 12 Jul');
    w = makeWorld(scenarioLists());
    ok(/week ending 2026-07-12:/.test((await runWorker(w, dry, Date.UTC(2026, 6, 10, 23, 30))).text), 'Fri 10 Jul 23:30 UTC (00:30 Sat 11 Jul BST) -> still 12 Jul (Saturday belongs to the same week)');
    w = makeWorld(scenarioLists());
    ok(/week ending 2026-07-19:/.test((await runWorker(w, dry, Date.UTC(2026, 6, 12, 23, 30))).text), 'Sun 12 Jul 23:30 UTC is Mon 13 Jul 00:30 BST -> the NEXT week, 19 Jul (London date, not UTC)');
    for (const good of ['2026-12-13', '2026-12-06']) {
      const world = makeWorld(scenarioLists());
      const r = await runWorker(world, Object.assign({ WEEK_ENDING: good }, dry));
      eq(r.code, 0, good + ' accepted');
      ok(r.text.includes('week ending ' + good), 'the named week is the one used');
    }
    for (const bad of ['2026-12-14', '2026-13-01', 'last week', '2026-12-13T00:00:00Z', '2026-12-20', '2026-11-29', '']) {
      if (bad === '') continue;
      const world = makeWorld(scenarioLists());
      const r = await runWorker(world, { WEEK_ENDING: bad });
      eq(r.code, 1, `WEEK_ENDING ${bad} exits 1`);
      ok(/must be a Sunday/.test(r.text) && r.logs.length === 1, 'one clear line');
      eq(world.calls.length, 0, `WEEK_ENDING ${bad} makes no network call at all`);
    }
  });

  await check('AC13/AC14/AC15 skipped week (AR-D12): Fri 1 Jan 2027 ends green with no Graph call; 25 Dec and 8 Jan write; a named 3 Jan runs and says so', async () => {
    let world = makeWorld(scenarioLists());
    let r = await runWorker(world, {}, Date.UTC(2027, 0, 1, 12, 7));
    eq(r.code, 0, 'exit 0');
    eq(world.calls.length, 0, 'no token request, no read, no write');
    ok(/week ending 2027-01-03: skipped \(excluded week\), nothing written/.test(r.text) && r.logs.length === 1, 'one skipped line: ' + r.text);
    world = makeWorld(scenarioLists());
    r = await runWorker(world, { DRY_RUN: 'true' }, Date.UTC(2026, 11, 25, 12, 7));
    ok(/week ending 2026-12-27: \d+ TPs/.test(r.text) && graphCalls(world).length > 0, 'Fri 25 Dec still sends: ' + r.text);
    world = makeWorld(scenarioLists());
    r = await runWorker(world, { DRY_RUN: 'true' }, Date.UTC(2027, 0, 8, 12, 7));
    ok(/week ending 2027-01-10: \d+ TPs/.test(r.text), 'Fri 8 Jan sends the week ending 10 Jan: ' + r.text);
    world = makeWorld(scenarioLists());
    r = await runWorker(world, { WEEK_ENDING: '2027-01-03', DRY_RUN: 'true' }, Date.UTC(2027, 0, 1, 12, 7));
    eq(r.code, 0, 'a named skipped week runs');
    ok(/week ending 2027-01-03: \d+ TPs/.test(r.text) && /listed as skipped, run by choice/.test(r.text), 'and says it is run by choice: ' + r.text);
  });

  await check('AC1/AC2 Graph shim: reads of Roles, WeeklyActivity, Notifications pass; a Notifications POST of an activityReminder row passes; every other write, list and shape is refused before any network call', async () => {
    const calls = [];
    const cfg = {
      SP_SITE_ID: 'site-1',
      ACTIVITY_REMINDER: { TYPE: 'activityReminder', KEY_PREFIX: 'ar' },
      LIST_FIELDS: { Notifications: ['Title', 'RecipientEmail', 'TriggerType', 'TriggerKey', 'Status', 'IsRead', 'Tone', 'DeepLink', 'Body', 'CreatedAt'] },
    };
    const f = core.createWorkerFetch({ getConfig: () => cfg, realFetch: async (u, o) => { calls.push(u); return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }); },
      log: () => {}, tag: 'reminder-worker', readLists: worker.READ_LISTS, write: worker.WRITE });
    const base = `${GRAPH}/sites/site-1/lists/`;
    const good = { Title: 't', RecipientEmail: A, TriggerType: 'activityReminder', TriggerKey: 'ar:activityReminder:' + A + ':' + WEEK, Status: 'active', IsRead: false };
    const post = (list, fields, extra) => f(`${base}${list}/items`, { method: 'POST', body: JSON.stringify(Object.assign({ fields }, extra || {})) });
    for (const l of worker.READ_LISTS) await f(`${base}${l}/items?$top=5&$filter=fields/TriggerType eq 'activityReminder'`, { method: 'GET' });
    await f(`${GRAPH}/$batch`, { method: 'POST', body: JSON.stringify({ requests: [{ id: '1', method: 'GET', url: '/sites/site-1/lists/Roles/items' }] }) });
    await post('Notifications', good);
    const allowed = calls.length;
    eq(allowed, 5, 'allowed calls reached the network');
    const bad = [
      ['GET People', () => f(`${base}People/items`, { method: 'GET' })],
      ['GET Snapshots', () => f(`${base}Snapshots/items`, { method: 'GET' })],
      ['PATCH Notifications', () => f(`${base}Notifications/items/1`, { method: 'PATCH', body: JSON.stringify({ fields: { Status: 'cleared' } }) })],
      ['PATCH Notifications with a full valid reminder row (the verb alone must be refused)', () => f(`${base}Notifications/items/1`, { method: 'PATCH', body: JSON.stringify({ fields: good }) })],
      ['PUT Notifications', () => f(`${base}Notifications/items/1`, { method: 'PUT', body: '{}' })],
      ['DELETE Notifications', () => f(`${base}Notifications/items/1`, { method: 'DELETE' })],
      ['POST Roles', () => post('Roles', { Title: 'x' })],
      ['POST WeeklyActivity', () => post('WeeklyActivity', { Title: 'x' })],
      ['POST Snapshots', () => post('Snapshots', { Title: 'x' })],
      ['POST other TriggerType', () => post('Notifications', Object.assign({}, good, { TriggerType: 'hirePrompt' }))],
      ['POST Status cleared', () => post('Notifications', Object.assign({}, good, { Status: 'cleared' }))],
      ['POST IsRead true', () => post('Notifications', Object.assign({}, good, { IsRead: true }))],
      ['POST foreign TriggerKey', () => post('Notifications', Object.assign({}, good, { TriggerKey: 'pdp:x' }))],
      ['POST unknown field', () => post('Notifications', Object.assign({}, good, { Secret: 'x' }))],
      ['POST extra body key', () => post('Notifications', good, { extra: 1 })],
      ['POST with a query string', () => f(`${base}Notifications/items?x=1`, { method: 'POST', body: JSON.stringify({ fields: good }) })],
      ['POST to an item id', () => f(`${base}Notifications/items/5`, { method: 'POST', body: JSON.stringify({ fields: good }) })],
      ['POST foreign site', () => f(`${GRAPH}/sites/other/lists/Notifications/items`, { method: 'POST', body: JSON.stringify({ fields: good }) })],
      ['other host', () => f('https://example.com/x', { method: 'GET' })],
      ['/me', () => f(`${GRAPH}/me`, { method: 'GET' })],
      ['$batch with People', () => f(`${GRAPH}/$batch`, { method: 'POST', body: JSON.stringify({ requests: [{ id: '1', method: 'GET', url: '/sites/site-1/lists/People/items' }] }) })],
      ['$batch with a write', () => f(`${GRAPH}/$batch`, { method: 'POST', body: JSON.stringify({ requests: [{ id: '1', method: 'POST', url: '/sites/site-1/lists/Notifications/items' }] }) })],
    ];
    for (const [label, fn] of bad) {
      let threw = null;
      try { await fn(); } catch (e) { threw = e; }
      ok(threw && threw.status === 405, `${label} must be refused with 405`);
    }
    eq(calls.length, allowed, 'no refused call reached the network');
    let t = null;
    try { core.createWorkerFetch({ getConfig: () => cfg, realFetch: async () => null }); } catch (e) { t = e; }
    ok(t, 'a shim with no lists or write rule cannot be built');
  });

  await check('AC7 failure paths exit 1 and never print the secret, a token, an email, a customer name or row data; a part-way failure is finished by the next run', async () => {
    const cases = [];
    cases.push(['missing client id', await runWorker(makeWorld(scenarioLists()), { NEWTON_WORKER_CLIENT_ID: '' })]);
    cases.push(['missing secret', await runWorker(makeWorld(scenarioLists()), { NEWTON_WORKER_CLIENT_SECRET: '' })]);
    cases.push(['wrong secret (token endpoint 401)', await runWorker(makeWorld(scenarioLists()), { NEWTON_WORKER_CLIENT_SECRET: 'not-the-secret' })]);
    cases.push(['Graph 500 on Roles', await runWorker(makeWorld(scenarioLists(), { fail: ['Roles'] }))]);
    cases.push(['Graph 403 on Notifications', await runWorker(makeWorld(scenarioLists(), { deny: ['Notifications'] }))]);
    cases.push(['Graph 500 on write', await runWorker(makeWorld(scenarioLists(), { failWrite: () => true }))]);
    for (const [label, r] of cases) {
      eq(r.code, 1, label + ' exits 1');
      ok(r.logs.length > 0, label + ' says why');
      [SECRET, TOKEN, A, B, 'ar:activityReminder', 'ZZQ-', 'You have'].forEach(s => ok(!r.text.includes(s), label + ' must not log ' + s));
    }
    ok(/CLIENT_ID is not set/.test(cases[0][1].text), 'names the missing variable');
    ok(/CLIENT_SECRET is not set/.test(cases[1][1].text), 'names the missing variable');
    ok(/AADSTS7000215/.test(cases[2][1].text), 'token failure names the AADSTS code');
    // The second create fails: ann's row is written, ben's is not; the re-run writes only ben's.
    let n = 0;
    const world = makeWorld(scenarioLists(), { failWrite: () => ++n === 2 });
    const r1 = await runWorker(world);
    eq(r1.code, 1, 'part-way failure exits 1');
    eq(world.lists.Notifications.map(x => x.RecipientEmail), [A], 'ann\'s row stayed');
    world.writes.length = 0;
    const r2 = await runWorker(world);
    eq(r2.code, 0, 're-run exits 0');
    eq(posts(world).map(w => w.fields.RecipientEmail), [B], 'only ben\'s row is created');
    eq(world.lists.Notifications.length, 2, 'two rows in the end, no duplicate');
  });

  await check('AC8 log hygiene: a good run, a dry run and a skipped run log the week and counts only; one token request per run', async () => {
    const world = makeWorld(scenarioLists());
    const logs = [];
    for (const [extra, now] of [[{}, FRI], [{ DRY_RUN: 'true' }, FRI], [{}, Date.UTC(2027, 0, 1, 12, 7)]]) {
      logs.push((await runWorker(world, extra, now)).text);
    }
    const text = logs.join('\n');
    [A, B, C, D, E, F, 'ar:activityReminder', 'ZZQ-', 'You have', 'Bearer', SECRET, TOKEN, CLIENT, 'wa', 'reporting.html'].forEach(s => ok(!text.includes(s), 'logs must not contain ' + s));
    eq(world.calls.filter(c => c.url.startsWith('https://login.microsoftonline.com/')).length, 2, 'one token request for each run that reached Graph (the skipped run makes none)');
  });

  await check('AC11 workflow file: one timezone entry with five Friday slots, London-hour 12 guard before the run, dispatch inputs bypass it, least permissions, concurrency, TZ, pinned actions, no installs, no literal secret, shared credentials', async () => {
    const y = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'activity-reminder-weekly.yml'), 'utf8');
    const code = y.split('\n').filter(l => !/^\s*#/.test(l)).join('\n');
    const crons = code.match(/^\s*- cron: .*$/gm) || [];
    eq(crons.length, 1, 'exactly one cron entry (N-614)');
    ok(code.includes("- cron: '7,17,27,37,47 12 * * 5'\n      timezone: 'Europe/London'\n"), 'the entry carries timezone Europe/London in the same item');
    const cf = /- cron: '([^']+)'/.exec(code)[1].split(' ');
    const mins = cf[0].split(',').map(Number);
    ok(mins.length === 5 && mins.every((m, i) => m > 0 && m < 60 && (i === 0 || m - mins[i - 1] >= 10)), 'five slots at least 10 minutes apart, none on the hour');
    ok(cf[1] === '12', 'every slot is in the gate hour (12 London)');
    ok(/workflow_dispatch:\s*\n\s*inputs:\s*\n\s*week_ending:/.test(code) && /dry_run:\s*\n(\s+.*\n)*?\s+type: boolean/.test(code), 'dispatch inputs week_ending and dry_run (boolean)');
    ok(/permissions:\s*\n\s*contents: read\s*\n/.test(code) && !/(contents|pages|id-token|actions|issues|pull-requests): write/.test(code), 'permissions: contents read only');
    ok(/concurrency:\s*\n\s*group: activity-reminder-weekly/.test(code), 'concurrency group');
    ok(/TZ: Europe\/London/.test(code), 'TZ set');
    const gate = code.indexOf('id: gate'), runAt = code.indexOf('node tools/reminder-worker.js');
    ok(gate > 0 && runAt > gate, 'guard step precedes the run step');
    ok(/github\.event_name }}" = "schedule"/.test(code) && /github\.event_name }}" = "repository_dispatch"/.test(code) && /date \+%H\)" != "12"/.test(code), 'guard is for scheduled and dispatched runs (N-618) and tests London hour 12');
    ok(!/github\.event_name }}" = "workflow_dispatch"/.test(code), 'a manual run still bypasses the guard (N-618)');
    ok(/repository_dispatch:\s*\n\s*types: \[newton-reminder]\s*\n/.test(code) && (code.match(/repository_dispatch:/g) || []).length === 1, 'one repository_dispatch trigger with the single type newton-reminder (N-618)');
    ok(!/client_payload/.test(y), 'the dispatch payload is never read (N-618)');
    ok((code.match(/London time \$\(date \+%H:%M\)/g) || []).length === 2, 'the gate prints the London time on both branches (N-614)');
    ok((code.match(/steps\.gate\.outputs\.go == 'true'/g) || []).length === 3, 'checkout, setup and run are all gated');
    ok(/actions\/checkout@v\d+/.test(code) && /actions\/setup-node@v\d+/.test(code), 'actions pinned to a version');
    ok(!/\b(npm|npx|pip|yarn|pnpm)\b/.test(code), 'no package install step');
    ok(!/upload-artifact/.test(code), 'no artifacts');
    ok(/vars\.NEWTON_WORKER_CLIENT_ID/.test(code) && /secrets\.NEWTON_WORKER_CLIENT_SECRET/.test(code), 'the existing repo variable and secret');
    ok(/WEEK_ENDING: \$\{\{ github\.event\.inputs\.week_ending }}/.test(code) && /DRY_RUN: \$\{\{ github\.event\.inputs\.dry_run }}/.test(code), 'inputs reach the worker');
    ok(!/client_secret|[A-Za-z0-9~_.-]{34,}/.test(code.replace(/NEWTON_WORKER_CLIENT_SECRET/g, '')), 'no literal secret-shaped value');
  });

  await check('AC16 (N-614) five slots: the first writes the week\'s rows; the other four end green with every row skipped and write nothing', async () => {
    const world = makeWorld(scenarioLists());
    const slots = [0, 1, 2, 3, 4].map(k => FRI + k * 600000);   // 12:07, :17, :27, :37, :47
    const first = await runWorker(world, {}, slots[0]);
    eq(first.code, 0, 'first slot exit (log: ' + first.text.slice(0, 300) + ')');
    eq(posts(world).length, 2, 'the first slot writes a row per TP');
    world.writes.length = 0;
    for (const at of slots.slice(1)) {
      const r = await runWorker(world, {}, at);
      eq(r.code, 0, 'repeat slot exit');
      ok(/2 TPs \(0 created, 2 skipped\)/.test(r.text), 'repeat slot summary: ' + r.text);
    }
    eq(world.writes.length, 0, 'no write of any kind after the first slot');
  });

  await check('AC18 (N-618) a repository_dispatch run (no WEEK_ENDING, no DRY_RUN) writes what a scheduled run writes; the :37 dispatch writes nothing; the skipped week is still skipped', async () => {
    const dispatch = { GITHUB_EVENT_NAME: 'repository_dispatch' };
    const viaSchedule = makeWorld(scenarioLists());
    const s = await runWorker(viaSchedule, { GITHUB_EVENT_NAME: 'schedule' });
    const world = makeWorld(scenarioLists());
    const first = await runWorker(world, dispatch);
    eq(first.code, 0, 'first dispatch exit (log: ' + first.text.slice(0, 300) + ')');
    eq(posts(world).map(w => w.fields), posts(viaSchedule).map(w => w.fields), 'the same rows as a scheduled run');
    eq(first.text, s.text, 'the same log line as a scheduled run');
    eq(posts(world).length, 2, 'a row per TP');
    world.writes.length = 0;
    const second = await runWorker(world, dispatch, FRI + 30 * 60000);   // 12:37
    eq(second.code, 0, 'second dispatch exit');
    ok(/2 TPs \(0 created, 2 skipped\)/.test(second.text), 'second summary: ' + second.text);
    eq(world.writes.length, 0, 'no write of any kind after the first dispatch');
    const skip = makeWorld(scenarioLists());
    const k = await runWorker(skip, dispatch, Date.UTC(2027, 0, 1, 12, 7));
    eq(k.code, 0, 'skipped week exit 0');
    eq(skip.calls.length, 0, 'the skipped week makes no token request, no read, no write');
  });

  await check('AC8 (N-617) a TP whose every in-band role has a T12:00:00Z row for the week gets no reminder; the others are still chased (the 11 Dec 2026 Declan / Alex case)', async () => {
    const lists = scenarioLists();
    lists.Roles.push({ id: '21', Title: TITLES[1], Stage: 'Sourcing', TalentPartner: D }, { id: '22', Title: TITLES[0], Stage: 'Interview 1', TalentPartner: D });
    ['21', '22'].forEach(id => lists.WeeklyActivity.push({ id: 'wa' + id, RoleIDLookupId: id, TalentPartner: D, WeekEndingDate: WEEK + 'T12:00:00Z' }));
    const world = makeWorld(lists);
    const r = await runWorker(world);
    eq(r.code, 0, 'exit code (log: ' + r.text.slice(0, 300) + ')');
    eq(posts(world).map(w => w.fields.RecipientEmail), [A, B], 'dan logged both his roles, so only ann and ben are chased');
  });

  await check('AC9 (N-617) no weekly activity rows for the week: exit 1 before any create, live and dry run; the log names the week and no one', async () => {
    const empty = () => { const l = scenarioLists(); l.WeeklyActivity = []; return l; };
    const otherWeeksOnly = () => { const l = scenarioLists(); l.WeeklyActivity = l.WeeklyActivity.filter(x => !String(x.WeekEndingDate).startsWith(WEEK)); return l; };
    for (const make of [empty, otherWeeksOnly]) {
      for (const extra of [{}, { DRY_RUN: 'true' }]) {
        const world = makeWorld(make());
        const r = await runWorker(world, extra);
        eq(r.code, 1, 'exit 1 (log: ' + r.text.slice(0, 200) + ')');
        eq(world.writes.length, 0, 'nothing written');
        ok(/week ending 2026-12-13/.test(r.text) && /no weekly activity rows/.test(r.text), 'the message names the week: ' + r.text);
        ok(![A, B, C, D, E, F].some(e => r.text.includes(e)), 'no email in the log');
      }
    }
  });

  return results;
}

module.exports = { run };
