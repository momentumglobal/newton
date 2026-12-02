// js/wa-key-audit.js — N-568 (R4-6 / S-1): ONE-OFF WeeklyActivity key audit rules.
//
// Pure: no DOM, no Graph, no storage. Admin > Data Health "WeeklyActivity keys" card (os-admin.js) runs
// them over getWeeklyActivityKeyAuditRows() (api-weekly.js) to find duplicate weeks, plan their merge
// and plan the ActivityKey backfill, before Enforce unique values is switched on for ActivityKey.
// Loaded on admin.html only, straight after list-growth.js; not in CONFIG.MCP.scripts.
// Runtime dependencies: weeklyActivityKeyForRow / WEEKLY_COUNT_FIELDS (weekly-activity-logic.js),
// spDateIn / sundayOnOrAfterISO (utils.js).
// RETIRE (backlog "[retire, from N-568]") once the merge and backfill have run and uniqueness is on.

// Numeric id order ('9' before '10'); an unreadable id sorts last.
function _wakIdNum(id) {
  const n = Number(id);
  return Number.isFinite(n) ? n : Infinity;
}

// A row's count for one WEEKLY_COUNT_FIELDS entry: the read name (Interview2Plus), else the write name.
function wakCount(row, f) {
  const v = row && row[f.key] !== undefined ? row[f.key] : (row ? row[f.writeKey] : undefined);
  return Number(v) || 0;
}

// rows: getWeeklyActivityKeyAuditRows(). ->
//   { total, keyed, missing: [ids], wrong: [ids], unkeyable: [ids], offSunday,
//     fixes: [{ id, key }] (missing + wrong, with the key each should carry),
//     groups: [{ key, ids, rows }] (2+ rows on one key; ids ascending), groupRows }
// keyed = stored key equals the computed one. unkeyable = no role, Talent Partner or week (stays blank).
// offSunday = rows whose stored day is not a Sunday (their key uses that day; nothing re-dates them).
function wakAudit(rows) {
  const out = { total: 0, keyed: 0, missing: [], wrong: [], unkeyable: [], offSunday: 0, fixes: [], groups: [], groupRows: 0 };
  const byKey = new Map();
  (rows || []).forEach(r => {
    if (!r) return;
    out.total++;
    const day = r.WeekEndingDate ? spDateIn(r.WeekEndingDate) : null;
    if (day && sundayOnOrAfterISO(day) !== day) out.offSunday++;
    const key = weeklyActivityKeyForRow(r);
    if (!key) { out.unkeyable.push(r.id); return; }
    const stored = String(r.ActivityKey === undefined || r.ActivityKey === null ? '' : r.ActivityKey).trim();
    if (!stored) { out.missing.push(r.id); out.fixes.push({ id: r.id, key }); }
    else if (stored !== key) { out.wrong.push(r.id); out.fixes.push({ id: r.id, key }); }
    else out.keyed++;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(r);
  });
  [...byKey.keys()].sort().forEach(key => {
    const list = byKey.get(key);
    if (list.length < 2) return;
    const sorted = list.slice().sort((a, b) => _wakIdNum(a.id) - _wakIdNum(b.id));
    out.groups.push({ key, ids: sorted.map(r => r.id), rows: sorted });
    out.groupRows += sorted.length;
  });
  return out;
}

// One group -> { key, keepId (lowest id), deleteIds, sums (the nine counts by WRITE name, added up),
//                submittedAt (latest readable SubmittedAt, else the kept row's), projectMismatch }
// Every group is summed, identical ones included (Chris, 1 Dec 2026): report totals stay as they were.
function wakMergePlan(group) {
  const rows = group.rows.slice().sort((a, b) => _wakIdNum(a.id) - _wakIdNum(b.id));
  const keep = rows[0];
  const sums = {};
  WEEKLY_COUNT_FIELDS.forEach(f => { sums[f.writeKey] = rows.reduce((t, r) => t + wakCount(r, f), 0); });
  const stamps = rows.map(r => String(r.SubmittedAt || '')).filter(s => /^\d{4}-\d{2}-\d{2}T/.test(s)).sort();
  const projects = new Set(rows.map(r => String(r.ProjectIDLookupId === undefined || r.ProjectIDLookupId === null ? '' : r.ProjectIDLookupId)));
  return {
    key: group.key,
    keepId: keep.id,
    deleteIds: rows.slice(1).map(r => r.id),
    sums,
    submittedAt: stamps.length ? stamps[stamps.length - 1] : (keep.SubmittedAt || null),
    projectMismatch: projects.size > 1,
  };
}

// -> { blocked, items: [{ id, key }] }. Blocked while duplicate groups exist: keys written onto both
// rows of a group would stop SharePoint switching uniqueness on, so the merge comes first.
function wakBackfillPlan(audit) {
  const blocked = !!audit && audit.groups.length > 0;
  return { blocked, items: blocked || !audit ? [] : audit.fixes.slice() };
}
