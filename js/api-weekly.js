// js/api-weekly.js — N-548 (AMCP-4): the one WeeklyActivity write sequence.
//
// create-or-update for a weekly row, shared by the bulk grid and the Newton for Claude
// log_weekly_activity commit. Declarations only — nothing runs at load. Loads after api.js and
// api-access.js in reporting.html and mobile.html, and in CONFIG.MCP.scripts.
// Runtime dependencies: createWeeklyActivity / getWeeklyActivityForWeek (api.js:
// createWeeklyActivity is still the ONLY raw create, tests/lint-weeklyactivity-writes.js),
// updateItem / graphIsUniqueClash / _cacheInvalidate (graph-client.js), the key
// rules in weekly-activity-logic.js.
// The single-role form keeps its own optimistic create path; it shares weekly-activity-logic.js,
// findWeeklyDuplicate and updateWeeklyActivity.
//
// N-568 (R4-6 / S-1): one row per role x Talent Partner x week, held by the ActivityKey column
// (Enforce unique values). updateWeeklyActivity is the only WeeklyActivity update apart from api.js's
// N-315 heal PATCH (lint-weeklyactivity-writes.js).

// Every WeeklyActivity update goes through here. A counts-only body is sent as it is. A body that moves
// the row (role, Talent Partner or week) must carry all three, and gets its ActivityKey recomputed, so
// the stored key never disagrees with the row; a move to a row with no key clears the key ('' — blank
// values never clash). A unique-key refusal -> weeklyDuplicateError().
// N-571 (R4-9 / S-2): opts.ifMatch (the row's eTag as the caller opened it) is sent as If-Match; a
// ConflictError (err.conflict, a 412) passes through untouched. Returns the PATCH response (rowETag(it) =
// the row's new eTag).
async function updateWeeklyActivity(id, fields, opts = {}) {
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
    return await updateItem('WeeklyActivity', id, body, { ifMatch: opts.ifMatch });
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
// row's id when one exists. -> { id, created, eTag } (N-571: eTag = the row's new eTag after this write;
// ifMatch = the stored row's eTag as the caller opened it, sent on an update).
// N-568: a create refused because the week is already logged -> onClash 'update' (default; the bulk
// grid, whose row is the whole week) re-reads that row and writes the counts onto it; 'refuse' (the
// Claude tool: it never writes over numbers the user did not see in the preview) rethrows.
async function saveWeeklyRow({ existingId, fields, onClash = 'update', ifMatch = null }) {
  if (existingId) {
    const updated = await updateWeeklyActivity(existingId, fields, { ifMatch });
    return { id: existingId, created: false, eTag: rowETag(updated) };
  }
  try {
    const created = await createWeeklyActivity(fields);
    return { id: created && created.id ? created.id : null, created: true, eTag: rowETag(created) };
  } catch (e) {
    if (!e || !e.duplicate || onClash !== 'update') throw e;
    _cacheInvalidate('WeeklyActivity');   // the clashing row may be newer than any cached read
    const found = await findWeeklyDuplicate(fields);
    if (!found) throw e;
    const updated = await updateWeeklyActivity(found.id, weeklyCountsOnly(fields), { ifMatch: rowETag(found) });   // N-571: the row just read
    return { id: found.id, created: false, eTag: rowETag(updated) };
  }
}
