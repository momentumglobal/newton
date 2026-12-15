// tests/digest-worker-check.js — N-600 (MOB-10, epic N-590 "Director Mobile"): Node-side checks of the morning digest producer
// (tools/digest-worker.js, tools/worker-core.js credentialEnv, js/api-digest.js writeDigestForDay, js/digest-logic.js and
// .github/workflows/morning-digest.yml).
//
// Run by tests/run.js after tests/reminder-worker-check.js. No network: the Microsoft token endpoint and Graph are fakes (the fixture
// Graph from tests/mcp-tools-check.js), Newton's scripts are read from this checkout. run() resolves [{ name, ok, message }]. "Now" is
// injected through the worker's `now`, so a check never depends on the real date or on TZ. The lists are fixed-date, built relative to
// Thu 10 Dec 2026 (baseline Wed 9 Dec).
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SECRET = 'fake-digest-secret-VALUE-5b2e';
const TOKEN = 'fake-digest-token-VALUE-91d4';
const CLIENT = 'fake-digest-client-id-0002';
const RCPT = 'chris@mg.test';
const GRAPH = 'https://graph.microsoft.com/v1.0';
const THU = Date.UTC(2026, 11, 10, 8, 7);       // Thu 10 Dec 2026 08:07 London (GMT)
const DAY = '2026-12-10';
const BASE = '2026-12-09';
const JOINER = 'Acme <script>alert(1)</script> & "Co"';   // markup, an ampersand and quotes on purpose

function ok(cond, msg) { if (!cond) throw new Error(msg); }
function eq(a, b, msg) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(`${msg}: expected ${y}, got ${x}`);
}

// One overdue goal action, one offer accepted yesterday and a joiner this week: three lines. The names are markup on purpose.
function scenarioLists() {
  return {
    Projects: [{ id: '1', Title: 'ZZQ-Acme Corp', CustomerName: 'ZZQ-Acme <b>Corp</b>', ProjectType: 'Standard', Status: 'Active' }],
    Roles: [{ id: '1', ProjectIDLookupId: '1', Title: 'ZZQ-Role', Stage: 'Sourcing', TalentPartner: 'tp@mg.test', OpenDate: '2026-11-01' }],
    Placements: [{ id: '1', Title: 'ZZQ-Placement', RoleIDLookupId: '1', OfferAcceptedDate: BASE }],
    People: [{ id: '1', Title: JOINER, EmployeeName: JOINER, Level: 'TP', StartDate: '2026-12-11', IsActive: true }],
    BusinessGoals: [{ id: '1', Title: 'ZZQ-Goal', GoalYear: 2026, GoalLevel: 'Company', Period: 'Annual', TargetDate: '2026-12-31', Status: 'Active' }],
    BusinessActions: [{ id: '1', Title: 'ZZQ-Action', GoalID: '1', DueDate: '2026-12-01', IsDone: false }],
    WeeklyActivity: [], RoleHeadcount: [], SLATargets: [], RoleHistory: [], RejectedOffers: [], DigestQueue: [],
    // The recipient is an active Admin: getUserProjectIds answers from this one row (null = every project) and reads no other list.
    UserAssignments: [{ id: '1', Title: RCPT, UserName: 'ZZQ-Chris', AssignedRole: 'admin', Active: true }],
    Notifications: [], PeoplePay: [{ id: '1', Title: 'ZZQ-secret-pay' }],
  };
}
function quietLists() {
  const l = scenarioLists();
  ['Projects', 'Roles', 'Placements', 'People', 'BusinessGoals', 'BusinessActions'].forEach(k => { l[k] = []; });
  return l;
}

async function run() {
  const results = [];
  async function check(name, fn) {
    const tag = / \(N-613\)/.test(name) ? 'N-613 ' : 'N-600 ';
    try { await fn(); results.push({ name: tag + name.replace(' (N-613)', ''), ok: true }); }
    catch (e) { results.push({ name: tag + name.replace(' (N-613)', ''), ok: false, message: e && e.message ? e.message : String(e) }); }
  }

  const worker = require(path.join(ROOT, 'tools', 'digest-worker.js'));
  const core = require(path.join(ROOT, 'tools', 'worker-core.js'));
  const { makeGraph } = require('./mcp-tools-check.js');

  function makeWorld(lists, gopts = {}, tokenStatus = 200, wrap) {
    const g = makeGraph(lists, gopts);
    const calls = [];
    const realFetch = async (url, o) => {
      const u = String(url);
      calls.push({ url: u, method: ((o && o.method) || 'GET').toUpperCase() });
      if (u.startsWith('https://login.microsoftonline.com/')) {
        const form = new URLSearchParams(o.body);
        if (form.get('client_secret') !== SECRET || form.get('client_id') !== CLIENT || form.get('grant_type') !== 'client_credentials' ||
            form.get('scope') !== 'https://graph.microsoft.com/.default') {
          return new Response(JSON.stringify({ error: 'invalid_client', error_codes: [7000215] }), { status: 401 });
        }
        if (tokenStatus !== 200) return new Response(JSON.stringify({ error: 'invalid_client', error_codes: [7000215] }), { status: tokenStatus });
        return new Response(JSON.stringify({ access_token: TOKEN, expires_in: 3600 }), { status: 200 });
      }
      if (wrap) { const r = wrap(u, o); if (r) return r; }
      return g.graphFetch(u, o);
    };
    return { realFetch, calls, writes: (gopts.writes = gopts.writes || []), lists };
  }
  const env = (extra = {}) => Object.assign({ NEWTON_DIGEST_CLIENT_ID: CLIENT, NEWTON_DIGEST_CLIENT_SECRET: SECRET, NEWTON_DIGEST_RECIPIENT: RCPT,
    GITHUB_EVENT_NAME: 'schedule' }, extra);
  async function runWorker(world, envExtra, now) {
    const logs = [];
    const code = await worker.run({ env: env(envExtra), jsDir: path.join(ROOT, 'js'), realFetch: world.realFetch,
      log: (...a) => logs.push(a.join(' ')), now: () => (now === undefined ? THU : now) });
    return { code, logs, text: logs.join('\n') };
  }
  const posts = w => w.writes.filter(x => x.method === 'POST');
  const graphCalls = w => w.calls.filter(c => c.url.startsWith(GRAPH));
  const itemWrites = w => w.calls.filter(c => c.method !== 'GET' && /\/lists\/[^/]+\/items(\/\d+)?$/.test(c.url));
  const utc = (y, m, d, h = 8, mi = 7) => Date.UTC(y, m - 1, d, h, mi);

  await check('AC1 row: one DigestQueue row for the day, every column as specified, the three lines in the email and the Teams text, no sign-offs line', async () => {
    const world = makeWorld(scenarioLists());
    const r = await runWorker(world);
    eq(r.code, 0, 'exit code (log: ' + r.text.slice(0, 300) + ')');
    ok(world.writes.every(w => w.list === 'DigestQueue' && w.method === 'POST'), 'every write is a POST to DigestQueue');
    eq(posts(world).length, 1, 'one row');
    const f = posts(world)[0].fields;
    eq(Object.keys(f).sort(), ['DigestDay', 'EmailHtml', 'RecipientEmail', 'RiskState', 'Status', 'TeamsText', 'Title', 'TriggerKey'], 'columns (N-613: RiskState)');
    eq([f.TriggerKey, f.Status, f.RecipientEmail, f.DigestDay], ['dg:' + DAY, 'queued', RCPT, DAY], 'fixed values');
    eq(f.Title, 'Newton · Morning briefing · Thu 10 Dec', 'subject');
    ok(f.EmailHtml.includes('1 overdue goal or action'), 'email carries the goals line: ' + f.EmailHtml.slice(0, 200));
    ok(f.EmailHtml.includes('Since Wed 9 Dec') && f.EmailHtml.includes('Open on desktop') && f.EmailHtml.includes('command-centre.html') && f.EmailHtml.includes('Open on phone') && f.EmailHtml.includes('mobile.html'), 'baseline caption and the two links');
    ok(f.TeamsText.includes('Newton morning briefing · Thu 10 Dec') && f.TeamsText.includes('1 overdue goal or action'), 'Teams text: ' + f.TeamsText);
    ok(!/sign-off/i.test(f.EmailHtml + f.TeamsText), 'no sign-offs line anywhere');
    ok(!/Data Health|System/i.test(f.TeamsText), 'no Data Health line');
    ok(/2026-12-10: digest \(needsYou \d+, risk \d+, movement \d+, unavailable 0, new 0, worse 0, cleared 0; 1 created, 0 skipped\)/.test(r.text), 'summary line: ' + r.text);
  });

  await check('AC2 escaping: markup in a customer or person name reaches the email as text, never as tags', async () => {
    const world = makeWorld(scenarioLists());
    await runWorker(world);
    const html = posts(world)[0].fields.EmailHtml;
    ok(!/<script|alert\(1\)<\/script>/i.test(html), 'no raw markup from data');
    ok(html.includes('Acme &lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;Co&quot;'), 'the name is there, escaped: ' + html.slice(html.indexOf('joiner') - 20, html.indexOf('joiner') + 120));
    ok(!/rgba\(|display:\s*flex|\sclass=/i.test(html), 'no rgba, no flex, no class attributes: the layout is tables and inline CSS');
    ok(/<img\b[^>]*\bwidth="\d+"[^>]*\bheight="\d+"|<img\b[^>]*\bheight="\d+"[^>]*\bwidth="\d+"/.test(html), 'the logo has both width and height');
    ok(posts(world)[0].fields.TeamsText.includes(JOINER), 'Teams text carries the name as plain text');
    ok(!/#[0-9a-fA-F]{6}/.test(fs.readFileSync(path.join(ROOT, 'js', 'digest-logic.js'), 'utf8').replace(/\/\/.*$/gm, '')), 'digest-logic.js holds no hex colour (the brand kit owns them)');
  });

  await check('AC4 idempotent: a second run writes nothing; any status counts as existing; a deliberate resend adds a HHMM key; a unique-key clash at create is a skip', async () => {
    const world = makeWorld(scenarioLists());
    await runWorker(world);
    eq(posts(world).length, 1, 'first run');
    world.writes.length = 0;
    let r = await runWorker(world);
    eq(posts(world).length, 0, 'no create on the second run');
    ok(/already queued/.test(r.text) && /0 created, 1 skipped/.test(r.text), 'summary: ' + r.text);
    world.lists.DigestQueue.forEach(x => { x.Status = 'sent'; });
    await runWorker(world);
    eq(posts(world).length, 0, 'a sent row still counts as existing');
    await runWorker(world, {}, utc(2026, 12, 11));
    eq(posts(world).map(w => w.fields.TriggerKey), ['dg:2026-12-11'], 'a different day writes a new row');
    world.writes.length = 0;
    r = await runWorker(world, { RESEND: 'true' }, utc(2026, 12, 10, 9, 41));
    eq(posts(world).map(w => w.fields.TriggerKey), ['dg:' + DAY + ':0941'], 'resend key carries the London HHMM');
    ok(/1 created/.test(r.text), 'resend created: ' + r.text);
    // The dedupe read finds nothing, then the create meets the unique column: SharePoint answers HTTP 400 invalidRequest.
    let first = true;
    const racy = makeWorld(scenarioLists(), {}, 200, (u, o) => {
      if (o && String(o.method).toUpperCase() === 'POST' && /\/lists\/DigestQueue\/items$/.test(u)) {
        return new Response(JSON.stringify({ error: { code: 'invalidRequest', message: 'One or more fields with unique constraints already has the provided value.' } }), { status: 400, headers: { 'content-type': 'application/json' } });
      }
      return null;
    });
    r = await runWorker(racy);
    eq(r.code, 0, 'a unique clash at create is not a failure (' + r.text + ')');
    ok(/0 created, 1 skipped/.test(r.text), 'counted as skipped: ' + r.text);
    void first;
  });

  await check('AC5 dry run: the same reads and counts, zero writes', async () => {
    const world = makeWorld(scenarioLists());
    const r = await runWorker(world, { DRY_RUN: 'true' });
    eq(r.code, 0, 'exit');
    eq(world.writes.length, 0, 'no writes at all');
    eq(itemWrites(world).length, 0, 'no create or update reached Graph');
    ok(/2026-12-10: digest \(dry run: needsYou \d+, risk \d+, movement \d+, unavailable 0, new 0, worse 0, cleared 0; nothing written\)/.test(r.text), 'log says dry run: ' + r.text);
    eq(world.lists.DigestQueue.length, 0, 'DigestQueue unchanged');
    const real = makeWorld(scenarioLists());
    await runWorker(real);
    eq(itemWrites(real).length, 1, 'control: a real run makes one create');
  });

  await check('AC6 all clear: a quiet morning still queues a short row, subject marked all clear; a half-failed morning is not all clear', async () => {
    const world = makeWorld(quietLists());
    const r = await runWorker(world);
    eq(r.code, 0, 'exit (' + r.text + ')');
    const f = posts(world)[0].fields;
    eq(f.Title, 'Newton · Morning briefing · Thu 10 Dec · all clear', 'subject');
    ok(f.EmailHtml.includes('Nothing needs you this morning.') && f.TeamsText.includes('Nothing needs you this morning.'), 'short body');
    ok(/all clear \(needsYou 0, risk 0, movement 0, unavailable 0/.test(r.text), 'log: ' + r.text);
    const half = makeWorld(quietLists(), { fail: ['BusinessGoals'] });
    const r2 = await runWorker(half);
    eq(r2.code, 0, 'one failed read still sends (' + r2.text + ')');
    const g = posts(half)[0].fields;
    ok(!/all clear/.test(g.Title) && /could not be read this morning/.test(g.EmailHtml), 'the failed slot says unavailable and the subject is not all clear: ' + g.Title);
    ok(/unavailable 1/.test(r2.text), 'unavailable counted: ' + r2.text);
  });

  await check('AC8 the recipient must be an active Admin: without that row the portfolio read fails loudly (the line says so), it is never quietly scoped', async () => {
    const lists = scenarioLists();
    lists.UserAssignments = [];
    const world = makeWorld(lists);
    const r = await runWorker(world);
    eq(r.code, 0, 'the other three slots still send (' + r.text + ')');
    ok(/unavailable [1-9]/.test(r.text), 'the failed slot is counted: ' + r.text);
    ok(/could not be read this morning/.test(posts(world)[0].fields.EmailHtml), 'and named in the email');
    ok(!/PeoplePay|Notifications/.test(world.calls.map(c => c.url).join(' ')), 'nothing outside the allowed lists was asked for');
  });

  await check('AC6b a 403 on RejectedOffers still queues the digest, the offers line says rejections unavailable', async () => {
    const lists = scenarioLists();
    const world = makeWorld(lists, { deny: ['RejectedOffers'] });
    const r = await runWorker(world);
    eq(r.code, 0, 'exit (' + r.text + ')');
    ok(posts(world).length === 1 && /rejections unavailable/.test(posts(world)[0].fields.EmailHtml), 'queued, and the line says so');
  });

  await check('AC7 all four reads failing writes nothing and exits 1', async () => {
    const world = makeWorld(scenarioLists(), { fail: ['Projects', 'People', 'BusinessGoals', 'BusinessActions'] });
    const r = await runWorker(world);
    eq(r.code, 1, 'exit 1');
    eq(itemWrites(world).length, 0, 'nothing written');
    ok(/digest reads all failed/.test(r.text), 'says why: ' + r.text);
  });

  await check('AC3 baseline: the previous send day, stepping over weekends and skipped days (pure rules)', async () => {
    const vm = require('vm');
    const ctx = vm.createContext({ console, Intl, Date });
    ['config.js', 'utils.js', 'digest-config.js', 'digest-logic.js'].forEach(f => vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', f), 'utf8'), ctx, { filename: f }));
    const x = e => vm.runInContext(e, ctx);
    eq([x("digestBaselineDay('2026-12-10')"), x("digestBaselineDay('2026-12-07')"), x("digestBaselineDay('2027-01-04')"), x("digestBaselineDay('2026-12-29')")],
      ['2026-12-09', '2026-12-04', '2026-12-24', '2026-12-24'], 'baselines');
    eq(['2026-12-25', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2026-12-24', '2027-01-04', '2026-12-26'].map(d => x(`digestSkipReason('${d}')`)),
      ['excluded', 'excluded', 'excluded', 'excluded', 'excluded', 'excluded', '', '', 'weekend'], 'skip reasons');
    eq([x('digestLondonDay(Date.UTC(2026,6,10,23,30))'), x('digestLondonHHMM(Date.UTC(2026,6,10,23,30))')], ['2026-07-11', '0030'], 'London day and HHMM through BST');
  });

  await check('AC11 skipped days: scheduled Sat, 25 Dec, 28-31 Dec and 1 Jan end green with no Graph call; Thu 24 Dec and Mon 4 Jan run; a manual 29 Dec runs and says so', async () => {
    for (const [label, ms, why] of [['Sat 12 Dec', utc(2026, 12, 12), 'weekend'], ['Fri 25 Dec', utc(2026, 12, 25), 'excluded day'], ['Mon 28 Dec', utc(2026, 12, 28), 'excluded day'],
      ['Tue 29 Dec', utc(2026, 12, 29), 'excluded day'], ['Wed 30 Dec', utc(2026, 12, 30), 'excluded day'], ['Thu 31 Dec', utc(2026, 12, 31), 'excluded day'], ['Fri 1 Jan', utc(2027, 1, 1), 'excluded day']]) {
      const world = makeWorld(scenarioLists());
      const r = await runWorker(world, {}, ms);
      eq(r.code, 0, label + ' exit 0');
      eq(world.calls.length, 0, label + ': no token request, no read, no write');
      ok(r.logs.length === 1 && r.text.includes(`skipped (${why}), nothing written`), label + ' one skipped line: ' + r.text);
    }
    for (const [label, ms, want] of [['Thu 24 Dec', utc(2026, 12, 24), '2026-12-24'], ['Mon 4 Jan', utc(2027, 1, 4), '2027-01-04']]) {
      const world = makeWorld(scenarioLists());
      const r = await runWorker(world, { DRY_RUN: 'true' }, ms);
      ok(r.text.includes(want + ': ') && graphCalls(world).length > 0 && !/skipped/.test(r.text), label + ' sends: ' + r.text);
    }
    const world = makeWorld(scenarioLists());
    const r = await runWorker(world, { GITHUB_EVENT_NAME: 'workflow_dispatch', DRY_RUN: 'true' }, utc(2026, 12, 29));
    eq(r.code, 0, 'manual exit');
    ok(/2026-12-29: .*dry run/.test(r.text) && /skipped day, run by choice/.test(r.text) && graphCalls(world).length > 0, 'a manual run on a skipped day runs and says so: ' + r.text);
  });

  await check('AC12 Graph shim: reads of the Today lists and DigestQueue pass; a DigestQueue POST of a queued dg: row for the recipient passes; every other write, list and shape is refused before any network call', async () => {
    const calls = [];
    const cfg = {
      SP_SITE_ID: 'site-1',
      DIGEST: { LIST: 'DigestQueue', KEY_PREFIX: 'dg', STATUS_QUEUED: 'queued' },
      LIST_FIELDS: { DigestQueue: ['Title', 'TriggerKey', 'RecipientEmail', 'DigestDay', 'Status', 'EmailHtml', 'TeamsText'] },
    };
    const f = core.createWorkerFetch({ getConfig: () => cfg, realFetch: async (u, o) => { calls.push(u); return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }); },
      log: () => {}, tag: 'digest-worker', readLists: worker.READ_LISTS, write: worker.makeWrite(RCPT) });
    const base = `${GRAPH}/sites/site-1/lists/`;
    const good = { Title: 't', TriggerKey: 'dg:' + DAY, RecipientEmail: RCPT, DigestDay: DAY, Status: 'queued', EmailHtml: '<p>x</p>', TeamsText: 'x' };
    const post = (list, fields, extra) => f(`${base}${list}/items`, { method: 'POST', body: JSON.stringify(Object.assign({ fields }, extra || {})) });
    for (const l of worker.READ_LISTS) await f(`${base}${l}/items?$top=5`, { method: 'GET' });
    await f(`${GRAPH}/$batch`, { method: 'POST', body: JSON.stringify({ requests: [{ id: '1', method: 'GET', url: '/sites/site-1/lists/Roles/items' }] }) });
    await post('DigestQueue', good);
    const allowed = calls.length;
    eq(allowed, worker.READ_LISTS.length + 2, 'allowed calls reached the network');
    const bad = [
      ['GET Notifications', () => f(`${base}Notifications/items`, { method: 'GET' })],
      ['GET PeoplePay', () => f(`${base}PeoplePay/items`, { method: 'GET' })],
      ['GET PDPMeetings', () => f(`${base}PDPMeetings/items`, { method: 'GET' })],
      ['GET Snapshots', () => f(`${base}Snapshots/items`, { method: 'GET' })],
      ['GET GPInvoices', () => f(`${base}GPInvoices/items`, { method: 'GET' })],
      ['GET SalesForecasts', () => f(`${base}SalesForecasts/items`, { method: 'GET' })],
      ['PATCH DigestQueue', () => f(`${base}DigestQueue/items/1`, { method: 'PATCH', body: JSON.stringify({ fields: { Status: 'sent' } }) })],
      ['PATCH DigestQueue with a full valid row (the verb alone must be refused)', () => f(`${base}DigestQueue/items/1`, { method: 'PATCH', body: JSON.stringify({ fields: good }) })],
      ['DELETE DigestQueue', () => f(`${base}DigestQueue/items/1`, { method: 'DELETE' })],
      ['POST Roles', () => post('Roles', { Title: 'x' })],
      ['POST Notifications', () => post('Notifications', { Title: 'x' })],
      ['POST Snapshots', () => post('Snapshots', { Title: 'x' })],
      ['POST Status sent', () => post('DigestQueue', Object.assign({}, good, { Status: 'sent' }))],
      ['POST foreign key', () => post('DigestQueue', Object.assign({}, good, { TriggerKey: 'ar:x' }))],
      ['POST other recipient', () => post('DigestQueue', Object.assign({}, good, { RecipientEmail: 'someone@else.test' }))],
      ['POST unknown field', () => post('DigestQueue', Object.assign({}, good, { Secret: 'x' }))],
      ['POST extra body key', () => post('DigestQueue', good, { extra: 1 })],
      ['POST with a query string', () => f(`${base}DigestQueue/items?x=1`, { method: 'POST', body: JSON.stringify({ fields: good }) })],
      ['POST foreign site', () => f(`${GRAPH}/sites/other/lists/DigestQueue/items`, { method: 'POST', body: JSON.stringify({ fields: good }) })],
      ['other host', () => f('https://example.com/x', { method: 'GET' })],
      ['/me', () => f(`${GRAPH}/me`, { method: 'GET' })],
      ['$batch with PeoplePay', () => f(`${GRAPH}/$batch`, { method: 'POST', body: JSON.stringify({ requests: [{ id: '1', method: 'GET', url: '/sites/site-1/lists/PeoplePay/items' }] }) })],
      ['$batch with a write', () => f(`${GRAPH}/$batch`, { method: 'POST', body: JSON.stringify({ requests: [{ id: '1', method: 'POST', url: '/sites/site-1/lists/DigestQueue/items' }] }) })],
    ];
    for (const [label, fn] of bad) {
      let threw = null;
      try { await fn(); } catch (e) { threw = e; }
      ok(threw && threw.status === 405, `${label} must be refused with 405`);
    }
    eq(calls.length, allowed, 'no refused call reached the network');
    const noRecipient = core.createWorkerFetch({ getConfig: () => cfg, realFetch: async () => new Response('{}', { status: 200 }), log: () => {}, tag: 't',
      readLists: worker.READ_LISTS, write: worker.makeWrite('') });
    let t = null;
    try { await noRecipient(`${base}DigestQueue/items`, { method: 'POST', body: JSON.stringify({ fields: good }) }); } catch (e) { t = e; }
    ok(t && t.status === 405, 'a write rule built with no recipient refuses every row');
  });

  await check('AC13 failure paths exit 1, name the NEWTON_DIGEST_* variable, and never print the secret, a token, an email, a name or row data; a part-way failure is finished by the next run', async () => {
    const cases = [];
    cases.push(['missing client id', await runWorker(makeWorld(scenarioLists()), { NEWTON_DIGEST_CLIENT_ID: '' })]);
    cases.push(['missing secret', await runWorker(makeWorld(scenarioLists()), { NEWTON_DIGEST_CLIENT_SECRET: '' })]);
    cases.push(['missing recipient', await runWorker(makeWorld(scenarioLists()), { NEWTON_DIGEST_RECIPIENT: '' })]);
    cases.push(['wrong secret (token endpoint 401)', await runWorker(makeWorld(scenarioLists()), { NEWTON_DIGEST_CLIENT_SECRET: 'not-the-secret' })]);
    cases.push(['Graph 403 on DigestQueue', await runWorker(makeWorld(scenarioLists(), { deny: ['DigestQueue'] }))]);
    cases.push(['Graph 500 on write', await runWorker(makeWorld(scenarioLists(), { failWrite: () => true }))]);
    for (const [label, r] of cases) {
      eq(r.code, 1, label + ' exits 1');
      ok(r.logs.length > 0, label + ' says why');
      [SECRET, TOKEN, RCPT, 'dg:', 'ZZQ-', 'Acme', 'Newton · Morning', 'overdue'].forEach(s => ok(!r.text.includes(s), label + ' must not log ' + s));
    }
    ok(/NEWTON_DIGEST_CLIENT_ID is not set/.test(cases[0][1].text), 'names the missing variable');
    ok(/NEWTON_DIGEST_CLIENT_SECRET is not set/.test(cases[1][1].text), 'names the missing variable');
    ok(/NEWTON_DIGEST_RECIPIENT is not set/.test(cases[2][1].text), 'names the missing variable');
    ok(/AADSTS7000215/.test(cases[3][1].text), 'token failure names the AADSTS code');
    const old = await runWorker(makeWorld(scenarioLists()), { NEWTON_DIGEST_CLIENT_ID: '', NEWTON_WORKER_CLIENT_ID: CLIENT, NEWTON_WORKER_CLIENT_SECRET: SECRET });
    eq(old.code, 1, 'the other workers\' credentials are not accepted');
    // A failed write leaves no row; the re-run writes it, and one row only.
    let n = 0;
    const world = makeWorld(scenarioLists(), { failWrite: () => ++n === 1 });
    eq((await runWorker(world)).code, 1, 'failed create exits 1');
    eq(world.lists.DigestQueue.length, 0, 'no row');
    world.writes.length = 0;
    eq((await runWorker(world)).code, 0, 're-run exits 0');
    eq(world.lists.DigestQueue.length, 1, 'one row in the end');
  });

  await check('AC14 log hygiene: a good run, a dry run, an all-clear run and a skipped run log the day, the kind and counts only; one token request per run that reached Graph', async () => {
    const logs = [];
    const world = makeWorld(scenarioLists());
    for (const [extra, now] of [[{}, THU], [{ DRY_RUN: 'true' }, THU], [{}, utc(2026, 12, 29)]]) logs.push((await runWorker(world, extra, now)).text);
    const quiet = makeWorld(quietLists());
    logs.push((await runWorker(quiet)).text);
    const text = logs.join('\n');
    [RCPT, 'dg:', 'ZZQ-', 'Corp', 'Acme', 'Co"', 'Newton · Morning', 'overdue', '<', 'Bearer', SECRET, TOKEN, CLIENT, 'mobile.html'].forEach(s => ok(!text.includes(s), 'logs must not contain ' + s));
    eq(world.calls.filter(c => c.url.startsWith('https://login.microsoftonline.com/')).length, 2, 'one token request for each run that reached Graph (the skipped run makes none)');
  });

  await check('AC15 reads are scoped: only the Today lists and DigestQueue are read, nothing from Notifications, PeoplePay or the PDP / onboarding lists', async () => {
    const world = makeWorld(scenarioLists());
    await runWorker(world);
    const listsRead = new Set();
    world.calls.forEach(c => { const m = /\/lists\/([^/]+)\/items/.exec(c.url); if (m) listsRead.add(decodeURIComponent(m[1])); });
    ok(listsRead.size > 0, 'something was read');
    [...listsRead].forEach(l => ok(worker.READ_LISTS.includes(l), 'read of ' + l + ' is in the allowed list'));
    ['Notifications', 'PeoplePay', 'PDPPlans', 'OnboardingPlans'].forEach(l => ok(!listsRead.has(l), 'must not read ' + l));
  });

  await check('AC16 workflow file: one timezone entry with five weekday slots, London-hour 08 guard before the run, dispatch inputs bypass it, least permissions, concurrency, TZ, pinned actions, no installs, its own credentials', async () => {
    const y = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'morning-digest.yml'), 'utf8');
    const code = y.split('\n').filter(l => !/^\s*#/.test(l)).join('\n');
    const crons = code.match(/^\s*- cron: .*$/gm) || [];
    eq(crons.length, 1, 'exactly one cron entry (N-614)');
    ok(code.includes("- cron: '7,17,27,37,47 8 * * 1-5'\n      timezone: 'Europe/London'\n"), 'the entry carries timezone Europe/London in the same item');
    const cf = /- cron: '([^']+)'/.exec(code)[1].split(' ');
    const mins = cf[0].split(',').map(Number);
    ok(mins.length === 5 && mins.every((m, i) => m > 0 && m < 60 && (i === 0 || m - mins[i - 1] >= 10)), 'five slots at least 10 minutes apart, none on the hour');
    ok(cf[1] === '8', 'every slot is in the gate hour (08 London)');
    ok(/workflow_dispatch:\s*\n\s*inputs:\s*\n\s*dry_run:/.test(code) && /resend:\s*\n(\s+.*\n)*?\s+type: boolean/.test(code) && /dry_run:\s*\n(\s+.*\n)*?\s+type: boolean/.test(code), 'dispatch inputs dry_run and resend (boolean)');
    ok(/permissions:\s*\n\s*contents: read\s*\n/.test(code) && !/(contents|pages|id-token|actions|issues|pull-requests): write/.test(code), 'permissions: contents read only');
    ok(/concurrency:\s*\n\s*group: morning-digest/.test(code), 'concurrency group');
    ok(/TZ: Europe\/London/.test(code), 'TZ set');
    const gate = code.indexOf('id: gate'), runAt = code.indexOf('node tools/digest-worker.js');
    ok(gate > 0 && runAt > gate, 'guard step precedes the run step');
    ok(/github\.event_name }}" = "schedule"/.test(code) && /github\.event_name }}" = "repository_dispatch"/.test(code) && /date \+%H\)" != "08"/.test(code), 'guard is for scheduled and dispatched runs (N-618) and tests London hour 08');
    ok(!/github\.event_name }}" = "workflow_dispatch"/.test(code), 'a manual run still bypasses the guard (N-618)');
    ok(/repository_dispatch:\s*\n\s*types: \[newton-digest]\s*\n/.test(code) && (code.match(/repository_dispatch:/g) || []).length === 1, 'one repository_dispatch trigger with the single type newton-digest (N-618)');
    ok(!/client_payload/.test(y), 'the dispatch payload is never read (N-618)');
    ok((code.match(/London time \$\(date \+%H:%M\)/g) || []).length === 2, 'the gate prints the London time on both branches (N-614)');
    ok((code.match(/steps\.gate\.outputs\.go == 'true'/g) || []).length === 3, 'checkout, setup and run are all gated');
    ok(/actions\/checkout@v\d+/.test(code) && /actions\/setup-node@v\d+/.test(code), 'actions pinned to a version');
    ok(!/\b(npm|npx|pip|yarn|pnpm)\b/.test(code), 'no package install step');
    ok(!/upload-artifact/.test(code), 'no artifacts');
    ok(/vars\.NEWTON_DIGEST_CLIENT_ID/.test(code) && /secrets\.NEWTON_DIGEST_CLIENT_SECRET/.test(code) && /vars\.NEWTON_DIGEST_RECIPIENT/.test(code), 'its own variable, secret and recipient');
    ok(!/NEWTON_WORKER_CLIENT/.test(code), 'not the other workers\' credentials');
    ok(/DRY_RUN: \$\{\{ github\.event\.inputs\.dry_run }}/.test(code) && /RESEND: \$\{\{ github\.event\.inputs\.resend }}/.test(code), 'inputs reach the worker');
    ok(!/client_secret|[A-Za-z0-9~_.-]{34,}/.test(code.replace(/NEWTON_DIGEST_CLIENT_SECRET/g, '')), 'no literal secret-shaped value');
  });

  await check('AC21 (N-614) five slots: the first queues the day; the other four end green with already queued and write nothing', async () => {
    const world = makeWorld(scenarioLists());
    const slots = [0, 1, 2, 3, 4].map(k => THU + k * 600000);   // 08:07, :17, :27, :37, :47
    const first = await runWorker(world, {}, slots[0]);
    eq(first.code, 0, 'first slot exit (log: ' + first.text.slice(0, 300) + ')');
    eq(posts(world).length, 1, 'the first slot queues the day');
    world.writes.length = 0;
    for (const at of slots.slice(1)) {
      const r = await runWorker(world, {}, at);
      eq(r.code, 0, 'repeat slot exit');
      ok(/already queued/.test(r.text) && /0 created, 1 skipped/.test(r.text), 'repeat slot summary: ' + r.text);
    }
    eq(world.writes.length, 0, 'no write of any kind after the first slot');
    eq(world.lists.DigestQueue.length, 1, 'one row for the day');
  });

  await check('AC22 (N-618) a repository_dispatch run is automatic: Sat 12 Dec, 25 Dec, 29 Dec and 1 Jan end green with no Graph call; a workflow_dispatch run on the same days still runs and says so', async () => {
    const dispatch = { GITHUB_EVENT_NAME: 'repository_dispatch' };
    for (const [label, ms, why] of [['Sat 12 Dec', utc(2026, 12, 12), 'weekend'], ['Fri 25 Dec', utc(2026, 12, 25), 'excluded day'], ['Tue 29 Dec', utc(2026, 12, 29), 'excluded day'], ['Fri 1 Jan', utc(2027, 1, 1), 'excluded day']]) {
      const skipped = makeWorld(scenarioLists());
      const r = await runWorker(skipped, dispatch, ms);
      eq(r.code, 0, label + ' dispatched exit 0');
      eq(skipped.calls.length, 0, label + ': dispatched, no token request, no read, no write');
      ok(r.logs.length === 1 && r.text.includes(`skipped (${why}), nothing written`), label + ' one skipped line: ' + r.text);
      const manual = makeWorld(scenarioLists());
      const m = await runWorker(manual, { GITHUB_EVENT_NAME: 'workflow_dispatch', DRY_RUN: 'true' }, ms);
      eq(m.code, 0, label + ' manual exit 0');
      ok(/dry run/.test(m.text) && /run by choice/.test(m.text) && graphCalls(manual).length > 0, label + ' a manual run still runs and says so: ' + m.text);
    }
  });

  await check('AC23 (N-618) a repository_dispatch run on a working day queues the day once; the second dispatch (the :37 slot) says already queued and writes nothing', async () => {
    const world = makeWorld(scenarioLists());
    const dispatch = { GITHUB_EVENT_NAME: 'repository_dispatch' };
    const first = await runWorker(world, dispatch, THU);
    eq(first.code, 0, 'first dispatch exit (log: ' + first.text.slice(0, 300) + ')');
    eq(posts(world).length, 1, 'the first dispatch queues the day');
    ok(/1 created, 0 skipped/.test(first.text) && !/run by choice/.test(first.text), 'first summary: ' + first.text);
    world.writes.length = 0;
    const second = await runWorker(world, dispatch, THU + 30 * 60000);   // 08:37
    eq(second.code, 0, 'second dispatch exit');
    ok(/already queued/.test(second.text) && /0 created, 1 skipped/.test(second.text), 'second summary: ' + second.text);
    eq(world.writes.length, 0, 'no write of any kind after the first dispatch');
    eq(world.lists.DigestQueue.length, 1, 'one row for the day');
  });

  // ── N-600.1: the failure line says why a Graph call failed ─────────────────────────────────────────────────────────────────────────────
  const RID = '3f2b1c9e-7a4d-4e1b-9c55-0d8a6e2f1a77';
  const graphErr = (status, code, message) => new Response(JSON.stringify({ error: { code, message, innerError: { 'request-id': RID } } }),
    { status, headers: { 'content-type': 'application/json' } });
  const onQueue = (method, make) => (u, o) => (String((o && o.method) || 'GET').toUpperCase() === method && /\/lists\/DigestQueue\/items(\?|$)/.test(u)) ? make() : null;
  const LEAKS = [SECRET, TOKEN, CLIENT, RCPT, 'dg:', 'sharepoint.com', 'talentpoint', 'ZZQ', '$filter', '$expand'];
  const noLeak = (text, label) => LEAKS.forEach(s => ok(!text.includes(s), label + ': the log must not contain ' + s + ' (' + text + ')'));

  await check('AC17 (N-600.1) a 500 on the dedupe read: the failure line carries status, Graph code, list and request id; exit 1; nothing written', async () => {
    const world = makeWorld(scenarioLists(), {}, 200, onQueue('GET', () => graphErr(500, 'generalException', 'General exception while processing')));
    const r = await runWorker(world);
    eq(r.code, 1, 'exit code');
    eq(r.logs.filter(l => /failed:/.test(l)), ['[digest-worker] failed: General exception while processing (HTTP 500; generalException; list DigestQueue; request-id ' + RID + ')'], 'the failure line');
    eq(world.writes.length, 0, 'nothing written');
    noLeak(r.text, 'a 500');
  });

  await check('AC18 (N-600.1) a 403 on the dedupe read and a 400 on the create each say their status, code and list', async () => {
    const denied = makeWorld(scenarioLists(), {}, 200, onQueue('GET', () => graphErr(403, 'accessDenied', 'Access denied')));
    let r = await runWorker(denied);
    eq(r.code, 1, 'exit code (403)');
    ok(r.text.includes('failed: Access denied (HTTP 403; accessDenied; list DigestQueue; request-id ' + RID + ')'), 'the 403 line: ' + r.text);
    noLeak(r.text, 'a 403');
    // Not the unique-column message, so it is not a clash and is rethrown.
    const bad = makeWorld(scenarioLists(), {}, 200, onQueue('POST', () => graphErr(400, 'invalidRequest', 'Field is not recognized')));
    r = await runWorker(bad);
    eq(r.code, 1, 'exit code (400)');
    ok(r.text.includes('failed: Field is not recognized (HTTP 400; invalidRequest; list DigestQueue; request-id ' + RID + ')'), 'the 400 line: ' + r.text);
    noLeak(r.text, 'a 400');
  });

  await check('AC19 (N-600.1) errorDetail: only the allow-listed list label, a GUID request id and a safe code are printed; anything else is dropped', async () => {
    const site = '/sites/talentpoint.sharepoint.com,330e562f-0ba1-4fd8-ae06-ffe3a9287271,b864c9c9-6fe0-4837-9713-5aaa4530de0d';
    const d = worker.errorDetail;
    eq(d({ status: 403, graphCode: 'accessDenied', graphPath: site + '/lists/Roles/items', graphRequestId: RID }), ' (HTTP 403; accessDenied; list Roles; request-id ' + RID + ')', 'a read list');
    eq(d({ status: 403, graphCode: 'accessDenied', graphPath: site + '/lists/PeoplePay/items' }), ' (HTTP 403; accessDenied; list other)', 'a list outside READ_LISTS');
    eq(d({ status: 404, graphPath: site + '/lists/0f9f5b52-1c34-4c3a-9a0c-6a1f3f0c2b11/items/12' }), ' (HTTP 404; list other)', 'a GUID link');
    eq(d({ status: 500, graphCode: 'generalException', graphPath: site + '/lists/DigestQueue/items' }), ' (HTTP 500; generalException; list DigestQueue)', 'tracing off: no request id, no throw');
    eq(d({ status: 500, graphCode: 'bad code <b>', graphRequestId: 'not-a-guid', graphPath: site }), ' (HTTP 500)', 'a code with markup, a request id that is not a GUID and a path with no list are dropped');
    ok(!d({ status: 500, graphPath: site + '/lists/DigestQueue/items?$filter=fields/TriggerKey eq \'dg:x\'' }).includes('dg:'), 'the query string never prints');
    ok(!/sharepoint|talentpoint|330e562f/.test(d({ status: 500, graphCode: 'generalException', graphPath: site + '/lists/Roles/items', graphRequestId: RID })), 'the site id never prints');
  });

  await check('AC20 (N-600.1) no HTTP status, no suffix: a token failure and a plain error keep their lines', async () => {
    const d = worker.errorDetail;
    eq([d(null), d(undefined), d(new Error('socket hang up')), d({ status: '500' }), d({ status: 99 }), d({ status: 600 }), d({ status: 500.5 })], ['', '', '', '', '', '', ''], 'not a status');
    const world = makeWorld(scenarioLists(), {}, 401);
    const r = await runWorker(world);
    eq(r.code, 1, 'exit code');
    ok(/failed: token request failed \(HTTP 401, AADSTS7000215\)$/m.test(r.text), 'the token line is as before: ' + r.text);
    noLeak(r.text, 'a token failure');
  });

  // ── N-613 (MOB-10c): the risk detail, the comparison with the last send, the two links, the previous-state lookup ───────────────────────
  // A project with one ongoing first-submission breach and flagged roles (stalled in Submitted: stage history in RoleHistory). Names are
  // markup on purpose. `lists` is the day's state; the runs below change it between mornings.
  const RK = 'ZZQ-Acme <b>&Co';
  const roleRow = (id, title, stage, extra) => Object.assign({ id: String(id), ProjectIDLookupId: '900', Title: title, RoleTitle: title, Stage: stage, TalentPartner: 'tp@mg.test', OpenDate: '2026-11-20' }, extra || {});
  const hist = (roleId, day, to) => ({ id: roleId + day, RoleIDLookupId: String(roleId), Field: 'Stage', OldValue: '', NewValue: to, ChangedAt: day + 'T12:00:00Z' });
  function riskScenario(o) {
    const l = quietLists();
    l.Projects = [{ id: '900', Title: RK, CustomerName: RK, ProjectType: 'Embedded', Status: 'Active' }];
    l.Roles = [roleRow(50, 'ZZQ-Dev <i>x</i>', 'Sourcing'), roleRow(60, 'ZZQ-Gone', 'Submitted')];
    l.RoleHistory = [hist(50, '2026-11-12', 'Sourcing'), hist(60, '2026-11-20', 'Submitted')];
    l.RoleHeadcount = [{ id: '500', RoleID: '50', ProjectID: '900', Sequence: 1, Title: 'Hire 1', OpenDate: '2026-11-20T12:00:00Z', Status: 'Open' }];
    l.SLATargets = [{ id: '1', Title: 'Default · Embedded', ProjectType: 'Embedded', FirstSubmissionDays: 7, SubmissionsPerWeek: 2, TimeToOfferDays: 30, TimeToHireDays: 45 }];
    return Object.assign(l, o || {});
  }
  const rowOf = w => posts(w)[w.writes.length ? posts(w).length - 1 : 0].fields;
  const FRI = utc(2026, 12, 11);
  const risky = f => { const t = f.EmailHtml + f.TeamsText; return t; };

  await check('AC10 (N-613) two mornings: the first has no earlier state; the second reads it back and says new, worse and cleared; RiskState holds no name; logs hold numbers only', async () => {
    const lists = riskScenario();
    const world = makeWorld(lists);
    const r1 = await runWorker(world);
    eq(r1.code, 0, 'day 1 exit (' + r1.text + ')');
    const f1 = posts(world)[0].fields;
    ok(f1.EmailHtml.includes('No earlier digest to compare with') && !/New · |Worse · |Cleared since/.test(f1.EmailHtml), 'day 1: the caption, no tags: ' + f1.EmailHtml.slice(0, 100));
    ok(f1.EmailHtml.includes('ZZQ-Acme &lt;b&gt;&amp;Co') && f1.EmailHtml.includes('ZZQ-Dev &lt;i&gt;x&lt;/i&gt;'), 'customer and role named, escaped');
    ok(/Time to first submission: \d+ days past target \(7 days\)/.test(f1.EmailHtml), 'the breach says how late: ' + f1.EmailHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 600));
    ok(/\d+ days in Sourcing \(budget 15\)/.test(f1.EmailHtml) && /\d+ days in Submitted \(budget 7\)/.test(f1.EmailHtml), 'the stalled roles say how long');
    const st1 = JSON.parse(f1.RiskState);
    eq([st1.v, Object.keys(st1.sla).length, Object.keys(st1.flag).sort()], [1, 1, ['50', '60']], 'day 1 state: one breach, two flagged roles');
    ok(!/ZZQ|Acme|Gone|Dev|Hire/.test(f1.RiskState), 'RiskState holds ids and numbers only: ' + f1.RiskState);
    // Friday: role 60 closes (cleared), role 61 is flagged for the first time (new), the days of 50 and the breach move up a whole week.
    lists.Roles = [roleRow(50, 'ZZQ-Dev <i>x</i>', 'Sourcing'), roleRow(60, 'ZZQ-Gone', 'Closed'), roleRow(61, 'ZZQ-Fresh', 'Submitted')];
    lists.RoleHistory = lists.RoleHistory.concat([hist(61, '2026-11-25', 'Submitted')]);
    const r2 = await runWorker(world, {}, FRI);
    eq(r2.code, 0, 'day 2 exit (' + r2.text + ')');
    eq(posts(world).length, 2, 'two rows');
    const f2 = posts(world)[1].fields;
    ok(f2.EmailHtml.includes('Change since Thu 10 Dec'), 'day 2 names the day it compares with: ' + f2.EmailHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 400));
    ok(f2.EmailHtml.includes('New · ZZQ-Fresh') && f2.EmailHtml.includes('ZZQ-Acme &lt;b&gt;&amp;Co ('), 'the new role is tagged New, under its customer line (N-613.1)');
    ok(f2.EmailHtml.includes('Cleared since Thu 10 Dec: ZZQ-Acme &lt;b&gt;&amp;Co · ZZQ-Gone'), 'the closed role is cleared, named from today\'s reads');
    ok(/Worse · ZZQ-Dev/.test(f2.EmailHtml), 'the role a week further on is Worse: ' + f2.EmailHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 900));
    ok(f2.TeamsText.includes('• New · ') && f2.TeamsText.includes('Cleared since Thu 10 Dec: ') && /Desktop: https:\/\/[^\s]+command-centre\.html\nPhone: https:\/\/[^\s]+mobile\.html$/.test(f2.TeamsText), 'Teams in step, ending with the two links');
    ok(/new [1-9]\d*, worse [1-9]\d*, cleared 1;/.test(r2.text), 'the log counts them: ' + r2.text);
    // the previous-state read selected the one column and asked for the baseline day's key
    const prevRead = world.calls.filter(c => c.method === 'GET' && /DigestQueue/.test(c.url) && /RiskState/.test(decodeURIComponent(c.url)) && /dg:2026-12-10/.test(decodeURIComponent(c.url)));
    ok(prevRead.length >= 1, 'a GET on DigestQueue for dg:2026-12-10 selecting RiskState');
    const text = [r1.text, r2.text].join('\n');
    ['ZZQ', 'Acme', RK, 'RiskState', '"v":1', 'Submitted', 'Gone', 'Fresh', 'dg:'].forEach(x => ok(!text.includes(x), 'logs must not contain ' + x));
  });

  await check('AC11 (N-613) previous-state lookup: a blank row is skipped, the nearest usable earlier send day wins, PREV_TRIES bounds it, the skipped-day gap is crossed', async () => {
    const EMPTY = JSON.stringify({ v: 1, sla: {}, flag: {} });
    const q = (day, state) => ({ id: day, Title: 't', TriggerKey: 'dg:' + day, DigestDay: day, Status: 'sent', RecipientEmail: RCPT, RiskState: state });
    const cap = f => f.EmailHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    // Wed 9 blank, Tue 8 usable: Thu 10 compares with Tue 8.
    let w = makeWorld(riskScenario({ DigestQueue: [q('2026-12-09', ''), q('2026-12-08', EMPTY)] }));
    ok((await runWorker(w)).code === 0, 'run');
    ok(cap(posts(w)[0].fields).includes('Change since Tue 8 Dec'), 'skips the blank row and uses Tue 8 Dec: ' + cap(posts(w)[0].fields).slice(0, 300));
    ok(/New · /.test(posts(w)[0].fields.EmailHtml), 'against an empty state everything at risk is new');
    // An unreadable state is also passed over.
    w = makeWorld(riskScenario({ DigestQueue: [q('2026-12-09', 'not json'), q('2026-12-07', EMPTY)] }));
    await runWorker(w);
    ok(cap(posts(w)[0].fields).includes('Change since Mon 7 Dec'), 'unreadable text is passed over');
    // Beyond PREV_TRIES (5 send days: 9, 8, 7, 4, 3) nothing is used.
    w = makeWorld(riskScenario({ DigestQueue: [q('2026-12-02', EMPTY)] }));
    await runWorker(w);
    ok(cap(posts(w)[0].fields).includes('No earlier digest to compare with'), 'the sixth send day back is not looked at');
    // The skipped-day gap: Mon 4 Jan 2027 reaches Thu 24 Dec 2026.
    w = makeWorld(riskScenario({ DigestQueue: [q('2026-12-24', EMPTY)] }));
    const r = await runWorker(w, {}, utc(2027, 1, 4));
    eq(r.code, 0, 'Mon 4 Jan runs (' + r.text + ')');
    ok(cap(posts(w)[0].fields).includes('Change since Thu 24 Dec'), 'crosses the skipped week to Thu 24 Dec: ' + cap(posts(w)[0].fields).slice(0, 300));
    ok(world_noOtherLists(w), 'only DigestQueue was added to what is read');
  });
  function world_noOtherLists(w) {
    const read = new Set();
    w.calls.forEach(c => { const m = /\/lists\/([^/]+)\/items/.exec(c.url); if (m) read.add(decodeURIComponent(m[1])); });
    return [...read].every(l => worker.READ_LISTS.includes(l));
  }

  await check('AC12 (N-613) risk reads failed: the digest still goes, with no risk rows and a blank RiskState; the next day compares with the last usable state', async () => {
    const lists = riskScenario();
    const bad = makeWorld(lists, { fail: ['Projects'] });
    const r = await runWorker(bad);
    eq(r.code, 0, 'exit (' + r.text + ')');
    const f = posts(bad)[0].fields;
    eq(f.RiskState, '', 'a blank RiskState');
    ok(!/Change since|No earlier digest|Cleared since|New · |Worse · /.test(f.EmailHtml), 'no risk detail');
    ok(/unavailable [1-9]/.test(r.text), 'the line says unavailable and is counted: ' + r.text);
    // a good Wednesday, then a Thursday whose Projects read fails, then a Friday: Friday compares with Wednesday, not with the gap.
    const w = makeWorld(riskScenario());
    await runWorker(w, {}, utc(2026, 12, 9));
    w.lists.Projects.length = 0; w.lists.Projects.push({ id: '900', Title: RK, CustomerName: RK, ProjectType: 'Embedded', Status: 'Active' });
    const fail = makeWorld(riskScenario({ DigestQueue: w.lists.DigestQueue.slice() }), { fail: ['Projects'] });
    await runWorker(fail, {}, THU);
    const thu = fail.lists.DigestQueue.find(x => x.TriggerKey === 'dg:2026-12-10');
    ok(thu && thu.RiskState === '', 'Thursday kept a blank state: ' + JSON.stringify(thu && thu.RiskState));
    const fri = makeWorld(riskScenario({ DigestQueue: fail.lists.DigestQueue.slice() }));
    await runWorker(fri, {}, FRI);
    const frow = fri.lists.DigestQueue.find(x => x.TriggerKey === 'dg:2026-12-11');
    ok(frow && frow.EmailHtml.includes('Change since Wed 9 Dec'), 'Friday compares with Wednesday: ' + (frow && frow.EmailHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 300)));
    void risky;
  });

  await check('AC13/AC14 (N-613) the shim still allows the one create (now with RiskState) and nothing else; the reads are the same lists', async () => {
    const world = makeWorld(riskScenario());
    await runWorker(world);
    ok(world_noOtherLists(world), 'every list read is in READ_LISTS');
    ok(world.writes.every(x => x.list === 'DigestQueue' && x.method === 'POST'), 'only POSTs to DigestQueue');
    const f = posts(world)[0].fields;
    eq(Object.keys(f).sort(), ['DigestDay', 'EmailHtml', 'RecipientEmail', 'RiskState', 'Status', 'TeamsText', 'Title', 'TriggerKey'], 'the columns, RiskState included');
    // The shim's own rules are unchanged: a sent row, another recipient or a foreign key still cannot be created.
    const w = worker.makeWrite(RCPT);
    const D = { DIGEST: { STATUS_QUEUED: 'queued', KEY_PREFIX: 'dg' } };
    ok(w.checkFields({ Status: 'queued', TriggerKey: 'dg:2026-12-10', RecipientEmail: RCPT, RiskState: '{}' }, D), 'queued row with RiskState passes');
    ok(!w.checkFields({ Status: 'sent', TriggerKey: 'dg:2026-12-10', RecipientEmail: RCPT, RiskState: '{}' }, D), 'Status sent refused');
    ok(!w.checkFields({ Status: 'queued', TriggerKey: 'x:2026-12-10', RecipientEmail: RCPT, RiskState: '{}' }, D), 'a foreign key refused');
    ok(!w.checkFields({ Status: 'queued', TriggerKey: 'dg:2026-12-10', RecipientEmail: 'other@mg.test', RiskState: '{}' }, D), 'another recipient refused');
  });

  await check('AC18 (N-613) risk scripts are loaded by the worker only from the checkout: SCRIPTS lists them after briefing-logic.js; no shell loads digest files', async () => {
    const i = worker.SCRIPTS.indexOf('briefing-logic.js');
    ok(worker.SCRIPTS.indexOf('risk-config.js') > i && worker.SCRIPTS.indexOf('risk-logic.js') > worker.SCRIPTS.indexOf('risk-config.js'), 'risk-config.js then risk-logic.js after briefing-logic.js');
    ok(worker.SCRIPTS.indexOf('digest-logic.js') > worker.SCRIPTS.indexOf('risk-logic.js'), 'and before the digest files');
  });

  return results;
}

module.exports = { run };
