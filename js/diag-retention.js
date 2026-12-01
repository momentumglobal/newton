// js/diag-retention.js — N-564 (R4-2 / S-6): Diagnostics retention. Pure: no DOM, no Graph, no network.
// Decides which Diagnostics rows are old enough to purge and how a purge run is cut up. The reads and
// deletes are in api-admin.js; the button and confirm are in os-admin.js (Data Health). Loads on
// admin.html only. Declarations only, so tests/run.js can load it ahead of api-admin.js.

const DR_DAY_MS = 86400000;   // a calendar-day length, not a business threshold

// Instant (ms) before which a row is past the window.
function drCutoffMs(nowMs, days) {
  return nowMs - days * DR_DAY_MS;
}

// rows: [{ id, OccurredAt }] (OccurredAt is ISO text). A row is eligible when OccurredAt parses and is
// strictly older than the cutoff; Status and ErrorType never matter. A row with no readable date is kept
// and counted in `unreadable`. `ids` come back oldest first (ties by numeric id).
function drSelectPurgeable(rows, nowMs, days) {
  const cutoff = drCutoffMs(nowMs, days);
  const hits = [];
  let unreadable = 0;
  (Array.isArray(rows) ? rows : []).forEach(r => {
    const at = Date.parse(r && r.OccurredAt);
    if (!Number.isFinite(at)) { unreadable++; return; }
    if (at < cutoff) hits.push({ id: r.id, at, iso: r.OccurredAt });
  });
  hits.sort((a, b) => a.at - b.at || Number(a.id) - Number(b.id));
  return {
    ids: hits.map(h => h.id),
    total: Array.isArray(rows) ? rows.length : 0,
    eligible: hits.length,
    unreadable,
    oldestIso: hits.length ? hits[0].iso : '',
    cutoffIso: new Date(cutoff).toISOString(),
  };
}

// One run deletes at most `cap` rows. A missing / non-positive / non-numeric cap means "all".
function drPlanRun(ids, cap) {
  const all = Array.isArray(ids) ? ids : [];
  const n = Number(cap);
  const run = (Number.isFinite(n) && n > 0) ? all.slice(0, n) : all.slice();
  return { run, remaining: all.length - run.length };
}

// Consecutive slices of `size` (size below 1 → 1).
function drChunk(ids, size) {
  const n = Math.max(1, Math.floor(Number(size)) || 1);
  const out = [];
  for (let i = 0; i < ids.length; i += n) out.push(ids.slice(i, i + n));
  return out;
}

// Message of the audit row (compact JSON, v:1).
function drAuditMessage(r) {
  return JSON.stringify({
    v: 1, days: r.days, cutoff: r.cutoffIso,
    deleted: r.deleted, failed: r.failed, remaining: r.remaining,
  });
}
