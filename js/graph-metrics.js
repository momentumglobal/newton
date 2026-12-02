// js/graph-metrics.js — Graph request metrics (N-563 / R4-1 / S-5).
// Owns: the per-page-load request counters graph-client.js feeds (requests, $batch
// envelopes, retries, 429s, timeouts, failures, latency samples per list), and every
// number derived from them — percentiles, the compact snapshot written as one sampled
// Diagnostics "metrics" row, the 1-in-N session sampler, and the aggregate Admin → Data
// Health → Graph health reads back. Pure: no DOM, no Graph, no network, no timers.
//
// LOAD ORDER: after config.js (reads CONFIG.DIAGNOSTICS.metrics at call time), straight
// before graph-client.js on every shell that loads graph-client.js. graph-client.js calls
// the gmNote* hooks through a typeof-guarded helper, so a context without this file (the
// Newton for Claude bundle, CONFIG.MCP.scripts) runs the transport unchanged.
// diagnostics.js builds and writes the row; os-admin.js renders the panel.
//
// Counters are PER PAGE LOAD (module state resets on navigation — Newton is multi-page).
// Sampling is PER SESSION (sessionStorage), so a sampled session writes one row per page
// it stays on for the flush delay; `sid` ties those rows together for the "% of sessions
// with a 429" figure (the S-10 circuit-breaker trigger).

const GM_SAMPLE_KEY = 'newton_gm_sample';
const GM_SID_KEY    = 'newton_gm_sid';

function _gmFresh() {
  return { req: 0, batches: 0, retries: 0, r429: 0, timeouts: 0, fail: 0, byList: {} };
}
let _gm = _gmFresh();

function _gmCfg() {
  return (typeof CONFIG !== 'undefined' && CONFIG.DIAGNOSTICS && CONFIG.DIAGNOSTICS.metrics) || {};
}
function _gmList(list) {
  if (!_gm.byList[list]) _gm.byList[list] = { n: 0, samples: [] };
  return _gm.byList[list];
}

// Tests only: a clean page load.
function gmReset() { _gm = _gmFresh(); }

// List a Graph path belongs to: the SharePoint list name, 'drive' for OneDrive / document
// libraries, '$batch' for the envelope itself, 'other' for anything else (/me, /users, …).
function gmListOfPath(path) {
  const p = String(path || '');
  const m = /\/lists\/([^/?]+)/.exec(p);
  if (m) return decodeURIComponent(m[1]);
  if (p.indexOf('/$batch') === 0) return '$batch';
  if (/^\/(me\/drive|drives\/|sites\/[^/]+\/drives)/.test(p)) return 'drive';
  return 'other';
}

// One network attempt: its latency (headers received, not body) and HTTP status. A retried
// call records one attempt per try; only a 429 counts toward r429 (a 503 shows in retries).
function gmNoteAttempt(path, ms, status) {
  const entry = _gmList(gmListOfPath(path));
  const cap = _gmCfg().maxSamplesPerList;
  entry.samples.push(Math.max(0, Number(ms) || 0));
  if (cap > 0 && entry.samples.length > cap) entry.samples.splice(0, entry.samples.length - cap);
  if (status === 429) _gm.r429++;
}
// One logical request, once, however many attempts it took. failed = final non-2xx or a
// thrown network error.
function gmNoteRequest(path, failed) {
  _gm.req++;
  _gmList(gmListOfPath(path)).n++;
  if (failed) _gm.fail++;
}
function gmNoteRetry() { _gm.retries++; }
function gmNoteBatch() { _gm.batches++; }
// One attempt abandoned because Graph did not answer within CONFIG.GRAPH_RETRY.timeoutMs (N-569 /
// R4-7), solo GET or $batch envelope. It adds no latency sample: the percentiles stay "responses received".
function gmNoteTimeout(path) {
  _gm.timeouts++;
  _gmList(gmListOfPath(path));
}

// Nearest-rank percentile of a numeric array (p in 0..100). [] → null.
function gmPercentile(samples, p) {
  if (!samples || !samples.length) return null;
  const sorted = samples.slice().sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[Math.min(sorted.length, rank) - 1];
}

// The compact summary written as the metrics row's Message (sid / build added by the writer).
function gmSnapshot(secs) {
  const lists = {};
  Object.keys(_gm.byList).forEach(l => {
    const e = _gm.byList[l];
    lists[l] = [e.n, Math.round(gmPercentile(e.samples, 50) || 0), Math.round(gmPercentile(e.samples, 95) || 0)];
  });
  return {
    v: 1, secs: secs || 0,
    req: _gm.req, batches: _gm.batches, retries: _gm.retries, r429: _gm.r429,
    timeouts: _gm.timeouts, fail: _gm.fail, lists,
  };
}

// JSON ≤ maxChars. Drops the lists with the fewest requests first (ties: name order) and
// records how many in `more`. Never cuts mid-JSON.
function gmFitMessage(summary, maxChars) {
  const s = Object.assign({}, summary, { lists: Object.assign({}, summary.lists) });
  let dropped = 0;
  const names = Object.keys(s.lists).sort((a, b) => (s.lists[a][0] - s.lists[b][0]) || (a < b ? 1 : -1));
  let text = JSON.stringify(s);
  while (text.length > maxChars && names.length) {
    delete s.lists[names.shift()];
    dropped++;
    s.more = dropped;
    text = JSON.stringify(s);
  }
  return text;
}

// 1-in-oneIn sessions are sampled. Decided once per session and stored; a sampled session
// also gets a random id. rand (0..1) and the session-store accessors read(key) / write(key, value)
// are injected, so this file stays free of browser globals and tests need no sessionStorage.
function gmSampleSession(oneIn, rand, read, write) {
  if (!(oneIn > 0) || typeof read !== 'function' || typeof write !== 'function') return false;
  try {
    const prior = read(GM_SAMPLE_KEY);
    if (prior === '1') return true;
    if (prior === '0') return false;
    const sampled = rand * oneIn < 1;
    write(GM_SAMPLE_KEY, sampled ? '1' : '0');
    if (sampled) write(GM_SID_KEY, Math.random().toString(36).slice(2, 12) + Date.now().toString(36));
    return sampled;
  } catch (e) {
    return false;
  }
}

function _gmMedian(values) {
  if (!values.length) return 0;
  const s = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return Math.round(s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2);
}

// Data Health aggregate over metrics rows ({ Message, OccurredAt }). A row whose Message is
// not v1 JSON, or whose OccurredAt is unreadable, is skipped and counted, never summed.
// Per list, p50 / p95 are the MEDIAN of the per-page-load values ("typical"); worstP95 is the
// highest page-load p95 in the window.
function gmAggregate(rows, nowMs, days, throttleWatchPct) {
  const out = {
    pageLoads: 0, sessions: 0, sessionsWith429: 0, pct429: 0, over: false,
    req: 0, retries: 0, retryPct: 0, timeouts: 0, fail: 0, skipped: 0, lists: [],
  };
  const since = nowMs - days * 86400000;
  const sessions = new Set();
  const with429 = new Set();
  const byList = {};
  (rows || []).forEach((r, idx) => {
    let m = null;
    try { m = JSON.parse(r.Message); } catch (e) { m = null; }
    const at = Date.parse(r.OccurredAt);
    if (!m || m.v !== 1 || !(at >= 0)) { out.skipped++; return; }
    if (at < since) return;
    out.pageLoads++;
    const sid = m.sid || ('row-' + idx);
    sessions.add(sid);
    if (m.r429 > 0) with429.add(sid);
    out.req += m.req || 0;
    out.retries += m.retries || 0;
    out.timeouts += m.timeouts || 0;
    out.fail += m.fail || 0;
    Object.keys(m.lists || {}).forEach(l => {
      const [n, p50, p95] = m.lists[l];
      if (!byList[l]) byList[l] = { req: 0, p50s: [], p95s: [] };
      byList[l].req += n || 0;
      if (n > 0) { byList[l].p50s.push(p50 || 0); byList[l].p95s.push(p95 || 0); }
    });
  });
  out.sessions = sessions.size;
  out.sessionsWith429 = with429.size;
  out.pct429 = out.sessions ? (100 * out.sessionsWith429) / out.sessions : 0;
  out.over = out.pct429 > throttleWatchPct;
  out.retryPct = out.req ? (100 * out.retries) / out.req : 0;
  // A list with no completed request (only a 429'd $batch envelope, or a timeout note) has no
  // latency to show; it still counts in the totals above.
  out.lists = Object.keys(byList).filter(l => byList[l].req > 0).map(l => ({
    list: l, req: byList[l].req,
    p50: _gmMedian(byList[l].p50s), p95: _gmMedian(byList[l].p95s),
    worstP95: byList[l].p95s.length ? Math.max.apply(null, byList[l].p95s) : 0,
  })).sort((a, b) => (b.req - a.req) || (a.list < b.list ? -1 : 1));
  return out;
}
