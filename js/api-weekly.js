// js/api-weekly.js — N-548 (AMCP-4): the one WeeklyActivity write sequence.
//
// create-or-update for a weekly row, shared by the bulk grid and the Newton for Claude
// log_weekly_activity commit. Declarations only — nothing runs at load. Loads after api.js and
// api-access.js in reporting.html, mobile.html and (N-568) admin.html, and in CONFIG.MCP.scripts.
// Runtime dependencies: createWeeklyActivity / getWeeklyActivityForWeek (api.js:
// createWeeklyActivity is still the ONLY raw create, tests/lint-weeklyactivity-writes.js),
// updateItem / deleteItem / getItems / graphIsUniqueClash / _cacheInvalidate (graph-client.js), the key
// rules in weekly-activity-logic.js; the one-off key tool also drChunk (diag-retention.js) and
// getEffectiveRole / hasFullConfigPanel. Its audit row is written by writeWeeklyKeyAudit (api-admin.js).
// The single-role form keeps its own optimistic create path; it shares weekly-activity-logic.js,
// findWeeklyDuplicate and updateWeeklyActivity.
//
// N-568 (R4-6 / S-1): one row per role x Talent Partner x week, held by the ActivityKey column
// (Enforce unique values). updateWeeklyActivity is the only WeeklyActivity update apart from api.js's
// N-315 heal PATCH and the one-off setWeeklyActivityKey below (lint-weeklyactivity-writes.js).

// Every WeeklyActivity update goes through here. A counts-only body is sent as it is. A body that moves
// the row (role, Talent Partner or week) must carry all three, and gets its ActivityKey recomputed, so
// the stored key never disagrees with the row; a move to a row with no key clears the key ('' — blank
// values never clash). A unique-key refusal -> weeklyDuplicateError().
async function updateWeeklyActivity(id, fields) {
  const shape = weeklyKeyFieldsIn(fields);
  if (shape === 'partial') throw new Error('WeeklyActivity: role, Talent Partner and week change together');
  let body;
  if (shape === 'all') {
    body = weeklyWithKey(fields);
    if (!body.ActivityKey) body.ActivityKey = '';
  } else {
    body = { ...fields };
    delete body.ActivityKey;
  }
  try {
    return await updateItem('WeeklyActivity', id, body);
  } catch (e) {
    if (graphIsUniqueClash(e)) throw weeklyDuplicateError();
    throw e;
  }
}

// The stored row that already holds this body's role / Talent Partner / week, other than `ignoreId`
// (an edit's own row); null when there is none or the body has no key. One exact-week read.
async function findWeeklyDuplicate(fields, ignoreId) {
  const key = weeklyActivityKey(fields && fields.RoleIDLookupId, fields && fields.TalentPartner, fields && fields.WeekEndingDate);
  if (!key) return null;
  return weeklyFindByKey(await getWeeklyActivityForWeek(fields.WeekEndingDate), key, ignoreId);
}

// `fields` is the body from weeklyFields (create) or weeklyEditFields (edit); `existingId` the stored
// row's id when one exists. -> { id, created }.
// N-568: a create refused because the week is already logged -> onClash 'update' (default; the bulk
// grid, whose row is the whole week) re-reads that row and writes the counts onto it; 'refuse' (the
// Claude tool: it never writes over numbers the user did not see in the preview) rethrows.
async function saveWeeklyRow({ existingId, fields, onClash = 'update' }) {
  if (existingId) {
    await updateWeeklyActivity(existingId, fields);
    return { id: existingId, created: false };
  }
  try {
    const created = await createWeeklyActivity(fields);
    return { id: created && created.id ? created.id : null, created: true };
  } catch (e) {
    if (!e || !e.duplicate || onClash !== 'update') throw e;
    _cacheInvalidate('WeeklyActivity');   // the clashing row may be newer than any cached read
    const found = await findWeeklyDuplicate(fields);
    if (!found) throw e;
    await updateWeeklyActivity(found.id, weeklyCountsOnly(fields));
    return { id: found.id, created: false };
  }
}

// ── N-568 ONE-OFF: WeeklyActivity key audit / merge / backfill (Admin > Data Health) ──────────────
// RETIRE with js/wa-key-audit.js once the merge and backfill have run and Enforce unique values is on
// (backlog "[retire, from N-568]").

// Every row with what the audit needs. An explicit $select keeps this read off delta (N-271) and off
// the default projection, which does not carry ActivityKey. Fails if the column does not exist yet.
async function getWeeklyActivityKeyAuditRows() {
  const select = ['Id', 'RoleIDLookupId', 'ProjectIDLookupId', 'TalentPartner', 'WeekEndingDate', 'ActivityKey', 'SubmittedAt']
    .concat(WEEKLY_COUNT_FIELDS.map(f => f.writeKey)).join(',');
  return getItems('WeeklyActivity', '', select);
}

// Fresh, fail-closed: only a full Config Panel role (Admin) may merge or key rows (same shape as
// checkDiagnosticsPurgeAllowed). Ghost Mode resolves to the ghosted role.
async function checkWeeklyKeyToolAllowed() {
  try {
    const role = await getEffectiveRole(getCurrentUser().email);
    return hasFullConfigPanel(role)
      ? { ok: true, reason: '' }
      : { ok: false, reason: 'Only an Admin can merge or key WeeklyActivity rows.' };
  } catch (e) {
    console.warn('N-568: WeeklyActivity key tool permission check failed', e);
    return { ok: false, reason: 'Could not confirm your permissions. Nothing was changed.' };
  }
}

// One duplicate group (wakMergePlan): the summed counts go onto the kept row FIRST; the other rows are
// deleted only after that succeeds, so a failure never loses counts. A delete 404 = already gone.
// -> { keptId, keepFailed, deleted, failed, leftover: [ids not deleted], firstError }
async function mergeWeeklyDuplicateGroup(plan) {
  const out = { keptId: plan.keepId, keepFailed: false, deleted: 0, failed: 0, leftover: [], firstError: '' };
  const body = { ...plan.sums };
  if (plan.submittedAt) body.SubmittedAt = plan.submittedAt;
  try {
    await updateWeeklyActivity(plan.keepId, body);
  } catch (e) {
    out.keepFailed = true;
    out.firstError = (e && e.message) || String(e);
    return out;
  }
  const res = await Promise.allSettled(plan.deleteIds.map(id => deleteItem('WeeklyActivity', id)));
  res.forEach((r, i) => {
    if (r.status === 'fulfilled' || (r.reason && r.reason.status === 404)) { out.deleted++; return; }
    out.failed++;
    out.leftover.push(plan.deleteIds[i]);
    if (!out.firstError) out.firstError = (r.reason && r.reason.message) || String(r.reason);
  });
  return out;
}

// Every group, one after another. -> { groups, merged, keepFailed, deleted, failed, leftover, firstError }
async function mergeWeeklyDuplicateGroups(plans) {
  const out = { groups: plans.length, merged: 0, keepFailed: 0, deleted: 0, failed: 0, leftover: [], firstError: '' };
  for (const plan of plans) {
    const r = await mergeWeeklyDuplicateGroup(plan);
    if (r.keepFailed) out.keepFailed++; else out.merged++;
    out.deleted += r.deleted;
    out.failed += r.failed;
    out.leftover = out.leftover.concat(r.leftover);
    if (!out.firstError) out.firstError = r.firstError;
  }
  return out;
}

// The backfill's one write: ActivityKey only, nothing else on the row changes.
async function setWeeklyActivityKey(id, key) {
  return updateItem('WeeklyActivity', id, { ActivityKey: key });
}

// items: [{ id, key }] (wakBackfillPlan), CONFIG.DIAGNOSTICS.purgeChunkSize at a time; a chunk that
// fails entirely stops the run. -> { written, failed, firstError, aborted }
async function writeWeeklyActivityKeys(items) {
  const out = { written: 0, failed: 0, firstError: '', aborted: false };
  for (const chunk of drChunk(items, CONFIG.DIAGNOSTICS.purgeChunkSize)) {
    const res = await Promise.allSettled(chunk.map(it => setWeeklyActivityKey(it.id, it.key)));
    let bad = 0;
    res.forEach(r => {
      if (r.status === 'fulfilled') { out.written++; return; }
      bad++;
      if (!out.firstError) out.firstError = (r.reason && r.reason.message) || String(r.reason);
    });
    out.failed += bad;
    if (bad === chunk.length) { out.aborted = true; break; }
  }
  return out;
}
