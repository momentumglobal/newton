// js/survey-key-audit.js — N-580 (R4-6c / S-1) ONE-OFF: the rules for the SurveyCompletions key audit, merge
// and backfill. Pure: no DOM, no Graph, no network. The reads and writes are in api-engagement.js;
// the Data Health card is in os-admin.js. Loads on admin.html only. RETIRE with its admin.html load line
// once the merge and backfill have run and Enforce unique values is on (backlog "[retire, from N-580]").
// Declarations only, so tests/run.js can load it after survey-logic.js.

// rows: SurveyCompletions rows as read (id, RunID, RespondentEmail, CompletionKey).
// -> { total, keyed, missing: [ids], wrong: [ids], unkeyable: [ids], fixes: [{ id, key }],
//      groups: [{ key, runId, ids (ascending numeric) }], groupRows }
//   missing   stored key blank, a key can be computed
//   wrong     stored key present but not the computed one (never set by the app; a hand edit)
//   unkeyable no run or no email, so no key can be computed
//   fixes     the missing + wrong rows with the key to write
//   groups    two or more rows with the same computed key (the key lower-cases the email)
function skAudit(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const out = { total: list.length, keyed: 0, missing: [], wrong: [], unkeyable: [], fixes: [], groups: [], groupRows: 0 };
  const byKey = new Map();
  list.forEach(r => {
    const key = surveyCompletionKeyForRow(r);
    const stored = String((r && r.CompletionKey) || '').trim();
    if (!key) { out.unkeyable.push(r.id); return; }
    if (!stored) { out.missing.push(r.id); out.fixes.push({ id: r.id, key }); }
    else if (stored !== key) { out.wrong.push(r.id); out.fixes.push({ id: r.id, key }); }
    else out.keyed++;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(r);
  });
  byKey.forEach((members, key) => {
    if (members.length < 2) return;
    const ids = members.map(m => m.id).sort((a, b) => Number(a) - Number(b));
    out.groups.push({ key, runId: String(members[0].RunID), ids });
    out.groupRows += members.length;
  });
  out.groups.sort((a, b) => Number(a.ids[0]) - Number(b.ids[0]));
  return out;
}

// One duplicate group -> keep the lowest numeric id and delete the rest. The rows hold nothing but run +
// email, so there is nothing to add together.
function skMergePlan(group) {
  const ids = (group && group.ids ? group.ids.slice() : []).sort((a, b) => Number(a) - Number(b));
  return { key: group ? group.key : '', keepId: ids[0], deleteIds: ids.slice(1) };
}

// The keys to write once there are no duplicates. blocked = duplicates still exist (SharePoint would
// refuse Enforce unique values, and a backfill write could clash). Unkeyable rows are never written.
function skBackfillPlan(audit) {
  const a = audit || { groups: [], fixes: [] };
  return { blocked: a.groups.length > 0, items: (a.fixes || []).map(f => ({ id: f.id, key: f.key })) };
}
