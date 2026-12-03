// tests/graph-retry-check.js - N-569 (R4-7 / S-3): Node-side checks of the Graph request timeout and the
// transient retry for reads. Run by tests/run.js straight after tests/graph-trace-check.js, in the same
// totals and exit code. They need async + a stubbed fetch that honours an AbortSignal, which the
// synchronous ASSERTIONS list cannot do.
//
// Reuses makeCtx from tests/graph-trace-check.js: a fresh vm context holding the REAL js/config.js,
// js/graph-metrics.js and js/graph-client.js in front of a fake fetch. Nothing touches a network.
// Back-off waits are 1 ms (makeCtx). A short timeout (TIMEOUT_MS) really fires; the default 30 s one is
// recorded by the fake setTimeout and never runs.
//
// N-570 (R4-8 / S-3) adds checks for keyed creates (CONFIG.GRAPH_RETRY.keyedCreates) and for
// createWeeklyActivity resolving a unique-key refusal that follows an ambiguous retry.
//
// N-572 (R4-10 / S-4) adds checks for the duplicate-read counter in _getItemsRaw (gmNoteRead): concurrent
// identical reads, distinct keys, cache hits, failures / timeouts / 403s leaving nothing in flight, and an
// unchanged request log with and without js/graph-metrics.js.
//
// run() resolves [{ name, ok, message }].
'use strict';

const vm = require('vm');
const fs = require('fs');
const path = require('path');
const { makeCtx } = require('./graph-trace-check.js');

const TIMEOUT_MS = 23;   // short enough to fire for real; distinct so timer-hygiene can pick its timers out
const LIST = '/sites/site/lists/Roles/items';

function ok(cond, msg) { if (!cond) throw new Error(msg); }
function eq(a, b, msg) {
  const ja = JSON.stringify(a), jb = JSON.stringify(b);
  if (ja !== jb) throw new Error(`${msg}: expected ${jb}, got ${ja}`);
}
const run_ = (sb, code) => vm.runInContext(code, sb);
async function rejected(p) { try { await p; } catch (e) { return e; } throw new Error('it resolved'); }
const sleep = ms => new Promise(r => setTimeout(r, ms));

// A response that never comes until the request is aborted, then rejects like fetch does.
function hang(o) {
  return new Promise((_, reject) => {
    if (!o || !o.signal) return;   // no signal: it hangs for good (the test must not await it)
    o.signal.addEventListener('abort', () => reject(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' })));
  });
}
const OK = body => ({ status: 200, body: body || { value: [] } });

// handler script: one entry per fetch call, in order; the last entry repeats.
function script(entries) {
  return (url, o, n) => {
    const e = entries[Math.min(n, entries.length) - 1];
    if (e === 'hang') return hang(o);
    if (e === 'net') throw new TypeError('Failed to fetch');
    return e;
  };
}
function ctx(entries, opts, timeoutMs) {
  const sb = makeCtx(script(entries), opts || {});
  run_(sb, `CONFIG.GRAPH_RETRY.timeoutMs = ${timeoutMs === undefined ? TIMEOUT_MS : timeoutMs};`);
  return sb;
}
const snap = sb => run_(sb, 'gmSnapshot()');
const urls = sb => sb.__calls.map(c => c.url.replace(/^.*\/v1\.0/, ''));

async function run() {
  const results = [];
  let tag = 'N-569';
  async function check(name, fn) {
    // A regression that stops timing out would hang a check for good: fail it after 5 s instead.
    let guard;
    const stuck = new Promise((_, reject) => { guard = setTimeout(() => reject(new Error('check did not finish within 5 s (a hung request was never abandoned?)')), 5000); });
    try { await Promise.race([fn(), stuck]); results.push({ name: tag + ' ' + name, ok: true }); } catch (e) {
      results.push({ name: tag + ' ' + name, ok: false, message: e && e.message ? e.message : String(e) });
    } finally { clearTimeout(guard); }
  }

  await check('AC1 a solo GET passes an AbortSignal; POST, PATCH and DELETE pass none', async () => {
    const sb = ctx([OK()]);
    await sb.graphRequest('GET', LIST);
    ok(sb.__calls[0].opts.signal && typeof sb.__calls[0].opts.signal.aborted === 'boolean', 'GET carries a signal');
    for (const m of ['POST', 'PATCH', 'DELETE']) {
      await sb.graphRequest(m, LIST + '/1', m === 'DELETE' ? null : { fields: {} });
    }
    eq(sb.__calls.slice(1).map(c => !!c.opts.signal), [false, false, false], 'no signal on writes');
  });

  await check('AC2 a GET that times out once is retried and resolves; timeouts 1, retries 1, no latency sample for the timeout', async () => {
    const sb = ctx(['hang', OK({ id: 'ok' })]);
    const body = await sb.graphRequest('GET', LIST);
    eq(body, { id: 'ok' }, 'body');
    eq(sb.__calls.length, 2, 'two fetch calls');
    const s = snap(sb);
    eq([s.timeouts, s.retries, s.req, s.fail], [1, 1, 1, 0], 'timeouts / retries / req / fail');
  });

  await check('AC3 a GET that times out twice rejects after exactly 2 attempts with a friendly timeout error', async () => {
    const sb = ctx(['hang'], {});
    const e = await rejected(sb.graphRequest('GET', LIST));
    eq(sb.__calls.length, 2, 'timeoutMaxAttempts');
    eq(e.graphTimeout, true, 'graphTimeout');
    ok(/^SharePoint did not respond within \d+s$/.test(e.message), 'message: ' + e.message);
    ok(e.name !== 'AbortError', 'a raw AbortError must not leak');
    ok(e.status === undefined, 'a timeout has no HTTP status');
    ok(/^[0-9a-f-]{36}$/.test(e.clientRequestId) && e.graphPath === LIST, 'trace fields: ' + e.clientRequestId + ' ' + e.graphPath);
    const s = snap(sb);
    eq([s.timeouts, s.fail, s.req], [2, 1, 1], 'timeouts 2, one failed request');
  });

  await check('AC4 a GET retries a network error; four in a row reject with the TypeError', async () => {
    const sb = ctx(['net', OK({ id: 'ok' })]);
    eq(await sb.graphRequest('GET', LIST), { id: 'ok' }, 'resolves');
    eq(sb.__calls.length, 2, 'two calls');
    const sb2 = ctx(['net']);
    const e = await rejected(sb2.graphRequest('GET', LIST));
    eq(sb2.__calls.length, 4, 'maxAttempts');
    eq(e.name, 'TypeError', 'the original error');
    ok(/^[0-9a-f-]{36}$/.test(e.clientRequestId) && e.graphPath === LIST, 'trace fields attached');
  });

  await check('AC5 a GET retries 502 and 504; five 502s reject with status 502 after 4 calls', async () => {
    for (const st of [502, 504]) {
      const sb = ctx([{ status: st, body: {} }, OK({ id: 'ok' })]);
      eq(await sb.graphRequest('GET', LIST), { id: 'ok' }, st + ' then 200');
      eq(sb.__calls.length, 2, st + ' calls');
    }
    const sb = ctx([{ status: 502, body: { error: { message: 'Bad gateway' } } }]);
    const e = await rejected(sb.graphRequest('GET', LIST));
    eq([e.status, sb.__calls.length], [502, 4], 'status and call count');
    const sb2 = ctx([{ status: 504, headers: { 'Retry-After': '0' }, body: {} }, OK()]);
    await sb2.graphRequest('GET', LIST);
    eq(sb2.__calls.length, 2, 'a zero Retry-After falls back to the base back-off');
  });

  await check('AC6 other statuses are not retried on a GET', async () => {
    for (const st of [400, 401, 403, 404, 500]) {
      const sb = ctx([{ status: st, body: { error: { code: 'x', message: 'm' } } }]);
      const e = await rejected(sb.graphRequest('GET', LIST));
      eq([e.status, sb.__calls.length], [st, 1], 'status ' + st);
    }
  });

  await check('AC7 writes are unchanged: no timeout, no retry on a network error or 502, 429 still retries', async () => {
    for (const m of ['POST', 'PATCH', 'DELETE']) {
      const sbN = ctx(['net']);
      const e = await rejected(sbN.graphRequest(m, LIST, m === 'DELETE' ? null : { fields: {} }));
      eq([e.name, sbN.__calls.length], ['TypeError', 1], m + ' network error');
      const sb5 = ctx([{ status: 502, body: {} }]);
      const e5 = await rejected(sb5.graphRequest(m, LIST, m === 'DELETE' ? null : { fields: {} }));
      eq([e5.status, sb5.__calls.length], [502, 1], m + ' 502');
    }
    const sb = ctx([{ status: 429, body: {} }, OK({ id: '1' })]);
    await sb.graphRequest('POST', LIST, { fields: {} });
    eq(sb.__calls.length, 2, 'POST 429 then 200');
    // A POST that would hang is never aborted: it has no signal, so wait a little past the timeout and see it still pending.
    const sbH = ctx(['hang']);
    let settled = false;
    sbH.graphRequest('POST', LIST, { fields: {} }).then(() => { settled = true; }, () => { settled = true; });
    await sleep(TIMEOUT_MS * 3);
    eq([settled, sbH.__calls.length, !!sbH.__calls[0].opts.signal], [false, 1, false], 'a hanging POST stays pending, unaborted');
  });

  await check('AC8 kill switch and no-AbortController context: no signal, 502/504/network retry still works', async () => {
    const off = ctx(['hang'], {}, 0);
    off.graphRequest('GET', LIST).catch(() => {});
    await sleep(TIMEOUT_MS * 3);
    eq(!!off.__calls[0].opts.signal, false, 'timeoutMs 0: no signal');
    const sb = ctx([{ status: 502, body: {} }, 'net', OK({ id: 'ok' })], {}, 0);
    eq(await sb.graphRequest('GET', LIST), { id: 'ok' }, 'retries with timeoutMs 0');
    eq(sb.__calls.map(c => !!c.opts.signal), [false, false, false], 'no signals');
    const bare = ctx([{ status: 504, body: {} }, OK({ id: 'ok' })], { abortController: false });
    eq(await bare.graphRequest('GET', LIST), { id: 'ok' }, 'no AbortController: still retries');
    eq(bare.__calls.map(c => !!c.opts.signal), [false, false], 'and sends no signal');
  });

  await check('AC9 no abort timer is left pending after a success or a timeout', async () => {
    for (const [entries, timeoutMs] of [[[OK()], 30000], [['hang'], TIMEOUT_MS]]) {
      const sb = ctx(entries, {}, timeoutMs);
      const made = [];
      const cleared = new Set();
      const inner = sb.setTimeout;
      sb.setTimeout = (fn, ms) => { const tok = { ms, h: inner(fn, ms) }; made.push(tok); return tok; };
      sb.clearTimeout = tok => { cleared.add(tok); if (tok && tok.h) clearTimeout(tok.h); };
      await sb.graphRequest('GET', LIST).catch(() => {});
      const abortTimers = made.filter(t => t.ms === timeoutMs);
      ok(abortTimers.length >= 1, 'an abort timer was created');
      ok(abortTimers.every(t => cleared.has(t)), 'every abort timer was cleared (timeoutMs ' + timeoutMs + ')');
    }
  });

  // $batch: two concurrent GETs land in one envelope (the batch window is a macrotask).
  const two = sb => Promise.all([sb.graphRequest('GET', LIST + '?a=1'), sb.graphRequest('GET', LIST + '?b=2')]);
  const envelopeOk = (a, b) => ({ status: 200, body: { responses: [{ id: '0', status: a, body: a === 200 ? { id: 'A' } : {} }, { id: '1', status: b, body: b === 200 ? { id: 'B' } : {} }] } });
  const isBatch = (sb, i) => /\/\$batch$/.test(sb.__calls[i].url);

  await check('AC10 an envelope that times out falls back to one solo GET per item', async () => {
    const sb = ctx(['hang', OK({ id: 'A' }), OK({ id: 'B' })]);
    const [a, b] = await two(sb);
    eq([a, b], [{ id: 'A' }, { id: 'B' }], 'both resolve');
    eq(sb.__calls.length, 3, 'envelope + two solo GETs');
    ok(isBatch(sb, 0) && !isBatch(sb, 1) && !isBatch(sb, 2), 'first call is the envelope, the rest are plain GETs');
    eq(urls(sb).slice(1).sort(), [LIST + '?a=1', LIST + '?b=2'], 'item paths re-sent');
    eq(snap(sb).timeouts, 1, 'one timeout, for the envelope');
  });

  await check('AC11 an envelope that fails 502 / 504 / network error falls back to solo GETs; 400 rejects both with no solo calls', async () => {
    for (const first of [{ status: 502, body: {} }, { status: 504, body: {} }, 'net']) {
      const sb = ctx([first, OK({ id: 'A' }), OK({ id: 'B' })]);
      const [a, b] = await two(sb);
      eq([a, b], [{ id: 'A' }, { id: 'B' }], 'fallback for ' + (first.status || first));
      ok(isBatch(sb, 0) && !isBatch(sb, 1) && !isBatch(sb, 2), 'only the first call is the envelope');
    }
    const sb = ctx([{ status: 400, body: { error: { code: 'invalidRequest', message: 'bad' } } }]);
    const rs = await Promise.allSettled([sb.graphRequest('GET', LIST + '?a=1'), sb.graphRequest('GET', LIST + '?b=2')]);
    eq(rs.map(r => r.status), ['rejected', 'rejected'], 'both reject');
    eq(rs.map(r => r.reason.status), [400, 400], 'with the envelope status');
    eq(sb.__calls.length, 1, 'no solo calls');
  });

  await check('AC12 a 502 / 504 sub-request inside a good envelope is re-sent solo; the envelope is not re-sent', async () => {
    for (const st of [502, 504]) {
      const sb = ctx([envelopeOk(200, st), OK({ id: 'B2' })]);
      const [a, b] = await two(sb);
      eq([a, b], [{ id: 'A' }, { id: 'B2' }], 'sub-request ' + st);
      eq(sb.__calls.length, 2, 'one envelope + one solo GET');
      ok(isBatch(sb, 0) && !isBatch(sb, 1), 'second call is a plain GET');
      eq(urls(sb)[1], LIST + '?b=2', 'the failed item only');
    }
  });

  await check('AC13 metrics: a retried success is one request, a final failure one failed request, a timeout is no latency sample', async () => {
    const sb = ctx([{ status: 502, body: {} }, OK()]);
    await sb.graphRequest('GET', LIST);
    let s = snap(sb);
    eq([s.req, s.retries, s.fail], [1, 1, 0], 'retried success');
    const sf = ctx([{ status: 502, body: {} }]);
    await rejected(sf.graphRequest('GET', LIST));
    s = snap(sf);
    eq([s.req, s.fail, s.retries], [1, 1, 3], 'final failure after 3 retries');
    const st = ctx(['hang', OK()]);
    await st.graphRequest('GET', LIST);
    const roles = snap(st).lists.Roles;   // [n, p50, p95]: n counts logical requests; one latency sample (the 200)
    eq(roles[0], 1, 'one logical request on Roles');
    eq(run_(st, "_gm.byList.Roles.samples.length"), 1, 'only the answered attempt left a latency sample');
  });

  // ── N-570: keyed creates ────────────────────────────────────────────────
  tag = 'N-570';
  const WA = '/sites/site/lists/WeeklyActivity/items';
  const KEYED = { Outreach: 3, Hires: 1, ActivityKey: '7|a@b.co|2026-11-22' };
  const CLASH = { status: 400, body: { error: { code: 'invalidRequest', message: 'One or more fields with unique constraints already has the provided value.' } } };
  const create = (sb, fields) => sb.createItem('WeeklyActivity', fields || KEYED);

  await check('AC1 a keyed create passes a signal; unkeyed creates, other lists, PATCH and DELETE pass none', async () => {
    const sb = ctx([OK({ id: '1' })]);
    await create(sb);
    ok(sb.__calls[0].opts.signal && typeof sb.__calls[0].opts.signal.aborted === 'boolean', 'keyed create has a signal');
    for (const f of [{ Outreach: 1 }, { Outreach: 1, ActivityKey: '' }, { Outreach: 1, ActivityKey: '  ' }, { Outreach: 1, ActivityKey: null }]) await create(sb, f);
    await sb.createItem('Roles', { Title: 'x', ActivityKey: 'k' });
    await sb.updateItem('WeeklyActivity', 5, { ActivityKey: 'k' });
    await sb.deleteItem('WeeklyActivity', 5);
    eq(sb.__calls.slice(1).map(c => !!c.opts.signal), [false, false, false, false, false, false, false], 'no signal on anything else');
  });

  await check('AC2 a keyed create that times out once is retried and resolves; timeouts 1, retries 1', async () => {
    const sb = ctx(['hang', OK({ id: '9' })]);
    eq(await create(sb), { id: '9' }, 'body');
    eq(sb.__calls.length, 2, 'two POSTs');
    eq(sb.__calls.map(c => c.opts.method), ['POST', 'POST'], 'both POST');
    const s = snap(sb);
    eq([s.timeouts, s.retries], [1, 1], 'timeouts / retries');
  });

  await check('AC3 a keyed create that times out twice rejects after exactly 2 attempts with the friendly error', async () => {
    const sb = ctx(['hang']);
    const e = await rejected(create(sb));
    eq(sb.__calls.length, 2, 'timeoutMaxAttempts');
    ok(e.graphTimeout === true && e.name !== 'AbortError', 'friendly timeout error');
  });

  await check('AC4 a keyed create retries a network error, 502 and 504; four TypeErrors / five 502s reject', async () => {
    for (const first of ['net', { status: 502, body: {} }, { status: 504, body: {} }]) {
      const sb = ctx([first, OK({ id: '2' })]);
      eq(await create(sb), { id: '2' }, 'resolves after ' + (first.status || first));
      eq(sb.__calls.length, 2, 'two calls');
    }
    const sbN = ctx(['net']);
    eq((await rejected(create(sbN))).name, 'TypeError', 'the TypeError');
    eq(sbN.__calls.length, 4, 'maxAttempts');
    const sb5 = ctx([{ status: 502, body: {} }]);
    const e = await rejected(create(sb5));
    eq([e.status, sb5.__calls.length], [502, 4], '502 x4');
  });

  await check('AC5 a keyed create is not retried on 400, 401, 403, 404 or 500', async () => {
    for (const st of [400, 401, 403, 404, 500]) {
      const sb = ctx([{ status: st, body: { error: { code: 'x', message: 'm' } } }]);
      const e = await rejected(create(sb));
      eq([e.status, sb.__calls.length], [st, 1], 'status ' + st);
    }
  });

  await check('AC6 unkeyed creates, other lists, PATCH and DELETE keep the write rules: no retry on network / 502, 429 still retries', async () => {
    const calls = [
      sb => sb.createItem('WeeklyActivity', { Outreach: 1 }),
      sb => sb.createItem('Roles', { Title: 'x', ActivityKey: 'k' }),
      sb => sb.updateItem('WeeklyActivity', 5, { ActivityKey: 'k' }),
      sb => sb.deleteItem('WeeklyActivity', 5),
    ];
    for (const call of calls) {
      const sbN = ctx(['net']);
      eq([(await rejected(call(sbN))).name, sbN.__calls.length], ['TypeError', 1], 'network error');
      const sb5 = ctx([{ status: 502, body: {} }]);
      eq([(await rejected(call(sb5))).status, sb5.__calls.length], [502, 1], '502');
      const sb4 = ctx([{ status: 429, body: {} }, OK({ id: '1' })]);
      await call(sb4);
      eq(sb4.__calls.length, 2, '429 then 200');
    }
    const sbH = ctx(['hang']);
    let settled = false;
    sbH.createItem('WeeklyActivity', { Outreach: 1 }).then(() => { settled = true; }, () => { settled = true; });
    await sleep(TIMEOUT_MS * 3);
    eq([settled, sbH.__calls.length], [false, 1], 'an unkeyed create is never timed out');
  });

  await check('AC7 a unique clash after an ambiguous attempt (timeout / network / 502 / 504) is tagged graphAfterRetry', async () => {
    for (const first of ['hang', 'net', { status: 502, body: {} }, { status: 504, body: {} }]) {
      const sb = ctx([first, CLASH]);
      const e = await rejected(create(sb));
      eq([sb.__calls.length, e.graphAfterRetry, run_(sb, 'graphIsUniqueClash').call(null, e)], [2, true, true], 'after ' + (first.status || first));
    }
  });

  await check('AC8 a clash on the first attempt is not tagged', async () => {
    const sb = ctx([CLASH]);
    const e = await rejected(create(sb));
    eq([sb.__calls.length, e.graphAfterRetry], [1, undefined], 'one call, no tag');
  });

  await check('AC9 a clash after only 429 / 503 retries is not tagged', async () => {
    for (const st of [429, 503]) {
      const sb = ctx([{ status: st, body: {} }, CLASH]);
      const e = await rejected(create(sb));
      eq([sb.__calls.length, e.graphAfterRetry], [2, undefined], 'after ' + st);
    }
  });

  await check('AC10 kill switches: timeoutMs 0 sends no signal but still retries; removing the keyedCreates entry restores write rules', async () => {
    const sb = ctx([{ status: 502, body: {} }, OK({ id: '3' })], {}, 0);
    eq(await create(sb), { id: '3' }, 'retries with timeoutMs 0');
    eq(sb.__calls.map(c => !!c.opts.signal), [false, false], 'no signals');
    const off = ctx(['net']);
    run_(off, "delete CONFIG.GRAPH_RETRY.keyedCreates.WeeklyActivity;");
    const e = await rejected(create(off));
    eq([e.name, off.__calls.length, !!off.__calls[0].opts.signal], ['TypeError', 1, false], 'entry removed: plain write');
  });

  // ── N-570: createWeeklyActivity resolves a post-retry clash ─────────────
  function apiCtx(entries) {
    const sb = ctx(entries);
    const JS = path.join(__dirname, '..', 'js');
    sb.isRestrictedList = () => false;   // permissions.js is not loaded here: WeeklyActivity is not a restricted list
    for (const f of ['utils.js', 'headcount.js', 'weekly-activity-logic.js', 'api.js']) vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), sb, { filename: f });
    return sb;
  }
  const BODY = { ProjectIDLookupId: 4, RoleIDLookupId: 7, TalentPartner: 'a@b.co', WeekEndingDate: '2026-11-22', Outreach: 3, Hires: 1, InterviewTwoPlus: 2 };
  const stored = over => ({ id: '55', fields: Object.assign({ RoleIDLookupId: '7', TalentPartner: 'a@b.co', WeekEndingDate: '2026-11-22T12:00:00Z', ProjectIDLookupId: '4', Outreach: '3', Hires: '1', InterviewTwoPlus: '2' }, over || {}) });   // raw Graph name; normaliseFields reads it as Interview2Plus
  const WEEK_READ = rows => ({ status: 200, body: { value: rows } });
  // Calls after the create: the week read, then the N-315 project check re-read.
  const isWeekRead = c => c.opts.method === 'GET' && /WeeklyActivity\/items/.test(c.url) && /WeekEndingDate/.test(decodeURIComponent(c.url));

  await check('AC13 createWeeklyActivity: a clash after a retry whose stored row holds the same counts resolves with that row; the cache is cleared first', async () => {
    const sb = apiCtx(['hang', CLASH, WEEK_READ([stored()]), { status: 200, body: { id: '55', fields: { ProjectIDLookupId: '4' } } }]);
    const r = await sb.createWeeklyActivity(Object.assign({}, BODY));
    eq(r.id, '55', 'the stored row');
    const methods = sb.__calls.map(c => c.opts.method);
    eq(methods.slice(0, 2), ['POST', 'POST'], 'two create attempts');
    ok(isWeekRead(sb.__calls[2]), 'week read after the clash: ' + sb.__calls[2].url);
    ok(sb.__calls.length >= 4 && sb.__calls[3].opts.method === 'GET', 'the N-315 project check still runs');
  });

  await check('AC14 createWeeklyActivity: same counts mismatch (any one count) is a genuine duplicate', async () => {
    for (const over of [{ Outreach: '4' }, { Hires: '0' }, { InterviewTwoPlus: '1' }]) {
      const sb = apiCtx(['net', CLASH, WEEK_READ([stored(over)])]);
      const e = await rejected(sb.createWeeklyActivity(Object.assign({}, BODY)));
      eq([e.duplicate, e.noRetry], [true, true], 'duplicate for ' + JSON.stringify(over));
    }
  });

  await check('AC15 createWeeklyActivity: no stored row, or a failing re-read, is a duplicate, never success', async () => {
    const none = apiCtx(['net', CLASH, WEEK_READ([])]);
    eq((await rejected(none.createWeeklyActivity(Object.assign({}, BODY)))).duplicate, true, 'no row');
    const bad = apiCtx(['net', CLASH, { status: 500, body: { error: { code: 'x', message: 'boom' } } }]);
    eq((await rejected(bad.createWeeklyActivity(Object.assign({}, BODY)))).duplicate, true, 're-read fails');
  });

  await check('AC16 createWeeklyActivity: an untagged clash is a duplicate with no extra read; a tagged non-clash error propagates', async () => {
    const sb = apiCtx([CLASH]);
    const e = await rejected(sb.createWeeklyActivity(Object.assign({}, BODY)));
    eq([e.duplicate, sb.__calls.length], [true, 1], 'one POST, no read');
    const sb2 = apiCtx([{ status: 403, body: { error: { code: 'accessDenied', message: 'no' } } }]);
    const e2 = await rejected(sb2.createWeeklyActivity(Object.assign({}, BODY)));
    eq([e2.status, e2.duplicate], [403, undefined], 'other errors unchanged');
  });

  // ── N-572 (R4-10 / S-4): duplicate-read counter ─────────────────────────────────────────────
  tag = 'N-572';
  const ROWS = [{ id: '1', fields: { Title: 'x' } }];
  // Answers solo GETs and $batch envelopes alike. fail(url) -> a status to return for that list read instead.
  // A read whose $filter holds 'paged' gets a nextLink on its first page.
  function readHandler(fail) {
    const answer = u => {
      const st = fail && fail(u);
      if (st) return { status: st, body: { error: { code: st === 403 ? 'accessDenied' : 'x', message: 'no' } } };
      if (/\/delta/.test(u)) return { status: 200, body: { value: ROWS, '@odata.deltaLink': 'https://graph.microsoft.com/v1.0/delta-next' } };
      if (/paged/.test(decodeURIComponent(u)) && !/skiptoken/.test(u)) return { status: 200, body: { value: ROWS, '@odata.nextLink': 'https://graph.microsoft.com/v1.0' + u.replace(/^.*\/v1\.0/, '') + '&skiptoken=2' } };
      return OK({ value: ROWS });
    };
    return (url, o) => {
      if (/\/\$batch$/.test(url)) {
        const reqs = JSON.parse(o.body).requests;
        return { status: 200, body: { responses: reqs.map(r => Object.assign({ id: r.id }, answer(r.url))) } };
      }
      if (fail === 'hang') return hang(o);
      return answer(url);
    };
  }
  function readCtx(fail, opts) {
    const sb = makeCtx(readHandler(fail), opts || {});
    run_(sb, `CONFIG.GRAPH_RETRY.timeoutMs = ${TIMEOUT_MS};`);
    sb.isRestrictedList = l => l === 'Secret';
    sb.isListAccessDenied = (l, e) => !!e && e.status === 403;
    sb.isDenialFresh = (ts, now, ttl) => now - ts < ttl;
    return sb;
  }
  const F = "fields/ProjectID eq 4";
  const inflight = sb => run_(sb, '_readsInflight.size');

  await check('AC2/AC8 concurrent identical reads: 2 -> reads 2, dup 1; 3 -> reads 3, dup 2, on the list', async () => {
    const sb = readCtx();
    await Promise.all([sb.getItems('Roles', F), sb.getItems('Roles', F)]);
    let s = snap(sb);
    eq([s.reads, s.dup, s.lists.Roles[3]], [2, 1, 1], 'two');
    const sb3 = readCtx();
    await Promise.all([sb3.getItems('Roles', F), sb3.getItems('Roles', F), sb3.getItems('Roles', F)]);
    s = snap(sb3);
    eq([s.reads, s.dup, s.lists.Roles[3]], [3, 2, 2], 'three');
    eq(inflight(sb3), 0, 'nothing left in flight');
  });

  await check('AC3 same list, different filter or select, concurrently: dup 0', async () => {
    const sb = readCtx();
    await Promise.all([sb.getItems('Roles', F), sb.getItems('Roles', "fields/ProjectID eq 5"), sb.getItems('Roles', F, 'Id,Title')]);
    const s = snap(sb);
    eq([s.reads, s.dup], [3, 0], 'distinct keys');
  });

  await check('AC4/AC5 a read after the first finished is not a duplicate; a cache hit is not a read', async () => {
    const sb = readCtx();
    await sb.getItems('Roles', F);
    await sb.getItems('Roles', F);                 // tier-1 hit
    eq([snap(sb).reads, snap(sb).dup], [1, 0], 'cache hit adds no read');
    sb._cacheInvalidate('Roles');
    await sb.getItems('Roles', F);
    eq([snap(sb).reads, snap(sb).dup], [2, 0], 're-read after invalidation');
  });

  await check('AC6 a failed read and a timed-out read leave nothing in flight; the next read is not a duplicate', async () => {
    let failing = true;
    const sb = readCtx(() => (failing ? 500 : 0));
    await rejected(sb.getItems('Roles', F));
    eq(inflight(sb), 0, 'cleared after 500');
    failing = false;
    await sb.getItems('Roles', F);
    eq([snap(sb).reads, snap(sb).dup], [2, 0], 'not a duplicate after a failure');
    const t = readCtx('hang');
    run_(t, 'CONFIG.BATCH.enabled = false;');
    const e = await rejected(t.getItems('Roles', F));
    eq([e.graphTimeout, inflight(t)], [true, 0], 'cleared after a timeout');
  });

  await check('AC7 a restricted-list 403 leaves nothing in flight; the memo short-circuit after it is not a read', async () => {
    const sb = readCtx(u => (/lists\/Secret\//.test(u) ? 403 : 0));
    eq(await sb.getItems('Secret', F), [], 'denied = []');
    eq(inflight(sb), 0, 'cleared after the 403');
    eq(await sb.getItems('Secret', F), [], 'memo');
    eq(snap(sb).reads, 1, 'one read only');
  });

  await check('AC9 without graph-metrics.js, concurrent identical reads still resolve and nothing throws', async () => {
    const sb = readCtx(null, { metricsFile: false });
    const [a, b] = await Promise.all([sb.getItems('Roles', F), sb.getItems('Roles', F)]);
    eq([a.length, b.length, inflight(sb)], [1, 1, 0], 'both resolved');
  });

  await check('AC1 the request log is identical with and without graph-metrics.js (dupes, filtered, paged, select, delta, failure, 403)', async () => {
    async function scenario(metricsFile) {
      const sb = readCtx(u => (/lists\/Secret\//.test(u) ? 403 : (/lists\/Broken\//.test(u) ? 500 : 0)), { metricsFile });
      const st = {}; sb.sessionStorage = { getItem: k => (k in st ? st[k] : null), setItem: (k, v) => { st[k] = String(v); }, removeItem: k => { delete st[k]; } };
      await Promise.all([sb.getItems('Roles', F), sb.getItems('Roles', F), sb.getItems('Roles', "fields/Stage eq 'paged'"), sb.getItems('Roles', '', 'Id,Title')]);
      await sb.getItems('WeeklyActivity');                       // delta-enrolled, unfiltered
      await rejected(sb.getItems('Broken', F));
      await sb.getItems('Secret', F);
      await sb.getItems('Roles', F);                             // tier-1 hit
      const log = sb.__calls.map(c => c.opts.method + ' ' + c.url.replace(/^.*\/v1\.0/, '')
        + (c.body && c.body.requests ? ' [' + c.body.requests.map(r => r.method + ' ' + r.url).join(' | ') + ']' : ''));
      return { log, inflight: inflight(sb) };
    }
    const without = await scenario(false), withM = await scenario(true);
    ok(without.log.length >= 4, 'scenario made requests: ' + without.log.length);
    ok(without.log.some(l => /\/delta/.test(l)) && without.log.some(l => /skiptoken/.test(l)), 'delta and paged reads exercised');
    eq(withM.log, without.log, 'same requests');
    eq([withM.inflight, without.inflight], [0, 0], 'nothing left in flight');
  });

  return results;
}

module.exports = { run };
