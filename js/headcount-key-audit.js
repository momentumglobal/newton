// js/headcount-key-audit.js — N-579 (R4-6b / S-1) ONE-OFF: the rules for the RoleHeadcount key audit,
// renumber and backfill. Pure: no DOM, no Graph, no network. The reads and writes are in api-headcount.js;
// the Data Health card is in os-admin.js. Loads on admin.html only. RETIRE with its admin.html load line
// once the renumber and backfill have run and Enforce unique values is on (backlog "[retire, from N-579]").
// Declarations only; uses headcountKey / headcountKeyForRow / nextHeadcountSequence / positiveLookupId
// (headcount.js) at call time.

// rows: RoleHeadcount rows as read (id, RoleID, Sequence, HeadcountKey).
// -> { total, keyed, missing: [ids], wrong: [ids], unkeyable: [ids], fixes: [{ id, key }],
//      groups: [{ key, roleId, sequence, ids (ascending numeric) }], groupRows }
//   missing   stored key blank, a key can be computed
//   wrong     stored key present but not the computed one (never set by the app; a hand edit)
//   unkeyable no role or no sequence, so no key can be computed
//   fixes     the missing + wrong rows with the key to write
//   groups    two or more rows on one role with the same Sequence (sorted by role, then sequence)
function hkAudit(rows) {
  const list = (Array.isArray(rows) ? rows : []).filter(Boolean);
  const out = { total: list.length, keyed: 0, missing: [], wrong: [], unkeyable: [], fixes: [], groups: [], groupRows: 0 };
  const byKey = new Map();
  list.forEach(r => {
    const key = headcountKeyForRow(r);
    const stored = String((r && r.HeadcountKey) || '').trim();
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
    out.groups.push({ key, roleId: positiveLookupId(members[0].RoleID), sequence: positiveLookupId(members[0].Sequence), ids });
    out.groupRows += members.length;
  });
  out.groups.sort((a, b) => a.roleId - b.roleId || a.sequence - b.sequence);
  return out;
}

// The moves that clear every clash group. In each group the lowest numeric id keeps its number; every other
// id (ascending) gets the role's next free number, counting up from one past the role's highest Sequence and
// never handing out a number twice in one plan (two groups on one role, or a 3-row group, get distinct
// numbers). "Never reused" holds: every new number is above the role's current max.
// -> [{ id, roleId, from, to, key }]
function hkRenumberPlan(rows, audit) {
  const a = audit || hkAudit(rows);
  const byRole = new Map();
  (Array.isArray(rows) ? rows : []).forEach(r => {
    const rid = r ? positiveLookupId(r.RoleID) : null;
    if (!rid) return;
    if (!byRole.has(rid)) byRole.set(rid, []);
    byRole.get(rid).push(r);
  });
  const nextFree = new Map();
  const moves = [];
  a.groups.forEach(g => {
    if (!nextFree.has(g.roleId)) nextFree.set(g.roleId, nextHeadcountSequence(byRole.get(g.roleId) || []));
    g.ids.slice().sort((x, y) => Number(x) - Number(y)).slice(1).forEach(id => {
      const to = nextFree.get(g.roleId);
      nextFree.set(g.roleId, to + 1);
      moves.push({ id, roleId: g.roleId, from: g.sequence, to, key: headcountKey(g.roleId, to) });
    });
  });
  return moves;
}

// The keys to write once there are no clashes. blocked = clashes still exist (SharePoint would refuse
// Enforce unique values, and a backfill write could clash). Unkeyable rows are never written.
function hkBackfillPlan(audit) {
  const a = audit || { groups: [], fixes: [] };
  return { blocked: a.groups.length > 0, items: (a.fixes || []).map(f => ({ id: f.id, key: f.key })) };
}
