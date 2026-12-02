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
// run() resolves [{ name, ok, message }].
'use strict';

const vm = require('vm');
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
  async function check(name, fn) {
    // A regression that stops timing out would hang a check for good: fail it after 5 s instead.
    let guard;
    const stuck = new Promise((_, reject) => { guard = setTimeout(() => reject(new Error('check did not finish within 5 s (a hung request was never abandoned?)')), 5000); });
    try { await Promise.race([fn(), stuck]); results.push({ name: 'N-569 ' + name, ok: true }); } catch (e) {
      results.push({ name: 'N-569 ' + name, ok: false, message: e && e.message ? e.message : String(e) });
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

  return results;
}

module.exports = { run };
