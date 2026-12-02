// js/api-headcount.js — RoleHeadcount reads/writes and the role-stage /
// placement-target checks (N-306/N-307/N-308; split out of api.js in N-347).
// Declarations only — nothing runs at load. Loads straight after
// diagnostics.js in every shell (diagnostics.js must stay directly after
// api.js). Runtime dependencies: getItems / getItem / createItem / updateItem /
// _cacheInvalidate / graphIsUniqueClash (graph-client.js), updateRoleWithHistory / getPlacements /
// getRolesForProject (api.js), checkRoleWrite (api-access.js, N-549: called at run
// time only), the pure headcount rules (headcount.js) and
// isoDate / spDateIn / runWithConcurrency (utils.js).

// ── Role headcount (N-306 / HC-1) ────────────────────────────────────
// A Role is the pipeline; each RoleHeadcount row is one hire slot. EVERY
// headcount write goes through createHeadcount / updateHeadcount /
// cancelHeadcount (N-307: + createHeadcountRows / cancelOpenHeadcount /
// restoreHeadcount), and each of them ends in syncRoleOpenDate() — the one
// place Roles.OpenDate is maintained (model rule 3: earliest headcount
// OpenDate). Nothing outside this file may createItem/updateItem/deleteItem
// 'RoleHeadcount' — tests/lint-headcount-writes.js fails the build.
// RoleID / ProjectID are plain Number columns: filter as fields/RoleID.
async function getHeadcountForRole(roleId) {
  return getItems('RoleHeadcount', `fields/RoleID eq ${parseInt(roleId)}`);
}
async function getHeadcountForProject(projectId) {
  return getItems('RoleHeadcount', `fields/ProjectID eq ${parseInt(projectId)}`);
}
async function getAllHeadcount() {
  return getItems('RoleHeadcount');
}

// N-579: a role's headcount read fresh. Numbering from a 30s-old cached read is how one tab could pick a
// number another writer had already taken.
async function _freshHeadcountForRole(roleId) {
  _cacheInvalidate('RoleHeadcount');
  return getHeadcountForRole(roleId);
}

// N-579 (R4-6b / S-1): the ONE RoleHeadcount create. HeadcountKey (roleId|sequence) is unique in SharePoint,
// so when another writer took this number first the create is refused (HTTP 400 invalidRequest,
// "...unique constraints...": graphIsUniqueClash). Then: re-read fresh, take the next free number (at least
// one above the refused one) and create again - never an update, the other row is someone else's hire slot.
// Title and the key follow the number on every attempt. After CONFIG.HEADCOUNT.keyClashAttempts creates
// -> headcountNumberClashError. Any other error propagates unchanged. Not retried by the transport (no
// CONFIG.GRAPH_RETRY.keyedCreates entry, Chris 2 Dec 2026). Resolves { created, sequence }.
async function _createKeyedHeadcountRow(roleId, sequence, fields) {
  let seq = sequence;
  for (let attempt = 1; ; attempt++) {
    try {
      const created = await createItem('RoleHeadcount', {
        Status:       CONFIG.HEADCOUNT.STATUS_OPEN,
        ...fields,
        Title:        headcountLabel(seq),
        RoleID:       roleId,
        Sequence:     seq,
        HeadcountKey: headcountKey(roleId, seq),
      });
      return { created, sequence: seq };
    } catch (e) {
      if (!graphIsUniqueClash(e)) throw e;
      if (attempt >= CONFIG.HEADCOUNT.keyClashAttempts) throw headcountNumberClashError();
      seq = Math.max(nextHeadcountSequence(await _freshHeadcountForRole(roleId)), Number(seq) + 1);
    }
  }
}

// fields must carry RoleID and ProjectID. Sequence (and the Title label
// derived from it) is assigned when absent - from a fresh read, N-579; a
// given Sequence is only the first attempt. Status defaults to Open.
async function createHeadcount(fields) {
  const roleId = parseInt(fields.RoleID);
  let sequence = fields.Sequence;
  if (sequence === undefined || sequence === null) {
    sequence = nextHeadcountSequence(await _freshHeadcountForRole(roleId));
  }
  const { created } = await _createKeyedHeadcountRow(roleId, sequence, fields);
  await syncRoleOpenDate(roleId);
  return created;
}

async function updateHeadcount(id, roleId, fields) {
  const result = await updateItem('RoleHeadcount', id, fields);
  await syncRoleOpenDate(roleId);
  return result;
}

// D-1: a single headcount can be cancelled. dayISO is 'YYYY-MM-DD'.
// Used from N-307; shipped with the rest of the CRUD set.
async function cancelHeadcount(id, roleId, dayISO) {
  return updateHeadcount(id, roleId, {
    Status:        CONFIG.HEADCOUNT.STATUS_CANCELLED,
    CancelledDate: isoDate(dayISO),
  });
}

// Model rule 3. Roles.OpenDate = earliest headcount OpenDate (cancelled
// included), as a day. Written only when it differs, through
// updateRoleWithHistory so a real change is audited. null clears the date.
// Never throws: the headcount write it follows has already succeeded, and
// any drift shows on Admin > Data Health (openDateDrift).
// N-571: a system write, so it stays blind (no If-Match, D2). When it writes, it records the role's
// eTag before (as it read it) and after, so roleETagAfterSync can carry a user's baseline across it.
const _roleSyncETags = new Map();
async function syncRoleOpenDate(roleId) {
  try {
    const [role, rows] = await Promise.all([getItem('Roles', roleId), getHeadcountForRole(roleId)]);
    const want = earliestHeadcountOpenDate(rows);
    const have = role.OpenDate ? spDateIn(role.OpenDate) : null;
    if (want === have) return { changed: false, openDate: want };
    const written = await updateRoleWithHistory(roleId, { OpenDate: want ? isoDate(want) : null });
    _roleSyncETags.set(String(roleId), { from: rowETag(role), to: rowETag(written) });
    return { changed: true, openDate: want };
  } catch (e) {
    console.warn('syncRoleOpenDate failed for role ' + roleId, e);
    return { changed: false, error: e };
  }
}

// Keeps every headcount's ProjectID on its role's project (rule 2) — the
// role form can move a role between projects. No OpenDate effect, so no
// sync call.
async function syncHeadcountProject(roleId, projectId) {
  const pid = parseInt(projectId);
  if (!Number.isInteger(pid)) return;
  const rows = await getHeadcountForRole(roleId);
  await Promise.all(rows
    .filter(hc => String(hc.ProjectID) !== String(pid))
    .map(hc => updateItem('RoleHeadcount', hc.id, { ProjectID: pid })));
}

// N-307: a role's headcount, the placements on it, and the D-5 counts.
async function getRoleHeadcountState(roleId) {
  const id = parseInt(roleId);
  const [rows, placements] = await Promise.all([getHeadcountForRole(id), getPlacements(id)]);
  const fillMap = headcountFillMap(placements);
  return { rows, placements, fillMap, counts: headcountCounts(rows, fillMap) };
}

// N-307: every placement's HeadcountID, $select-limited (same pattern as
// getRoleHistoryRoleIds) — the Roles page only needs which headcount are
// filled, never the placement detail.
async function getPlacementHeadcountIds() {
  return getItems('Placements', '', 'HeadcountID');
}

// N-307: `count` new headcount on one role (Add Role, + Add headcount).
// Sequential, numbered from nextHeadcountSequence() read once (fresh, N-579),
// then ONE syncRoleOpenDate(). `values` = { OpenDate, TargetHireDate, Backfill,
// Notes }; undefined keys are not written. N-579: a row whose number was taken
// is renumbered by _createKeyedHeadcountRow, and the rows after it continue
// one above the number it actually got. A failure part-way still syncs, then
// rethrows with err.created = how many rows landed.
async function createHeadcountRows(roleId, projectId, count, values = {}) {
  const id  = parseInt(roleId);
  const pid = parseInt(projectId);
  const fields = {};
  Object.keys(values || {}).forEach(k => { if (values[k] !== undefined) fields[k] = values[k]; });
  const n = clampHeadcountCount(count);
  let next = nextHeadcountSequence(await _freshHeadcountForRole(id));
  const created = [];
  try {
    for (let i = 0; i < n; i++) {
      const row = await _createKeyedHeadcountRow(id, next, {
        ...fields,
        Status:    CONFIG.HEADCOUNT.STATUS_OPEN,
        ProjectID: pid,
      });
      created.push(row.created);
      next = row.sequence + 1;
    }
  } catch (e) {
    await syncRoleOpenDate(id);
    e.created = created.length;
    throw e;
  }
  await syncRoleOpenDate(id);
  return created;
}

// D-1 cascade: cancelling a pipeline cancels every OPEN headcount on it
// (filled ones are untouched). dayISO is 'YYYY-MM-DD'. One sync at the end,
// also when a write failed (the error is then rethrown).
async function cancelOpenHeadcount(roleId, dayISO) {
  const id = parseInt(roleId);
  const { rows, fillMap } = await getRoleHeadcountState(id);
  const open = rows.filter(hc => classifyHeadcount(hc, fillMap) === 'open');
  let failure = null;
  await runWithConcurrency(open, 4, async hc => {
    try {
      await updateItem('RoleHeadcount', hc.id, {
        Status:        CONFIG.HEADCOUNT.STATUS_CANCELLED,
        CancelledDate: isoDate(dayISO),
      });
    } catch (e) {
      failure = failure || e;
    }
  });
  await syncRoleOpenDate(id);
  if (failure) throw failure;
  return { cancelled: open.length };
}

// N-307 S-4: undo a cancel. Only offered for an unfilled headcount on a
// non-terminal pipeline (role-page.js).
async function restoreHeadcount(id, roleId) {
  return updateHeadcount(id, roleId, {
    Status:        CONFIG.HEADCOUNT.STATUS_OPEN,
    CancelledDate: null,
  });
}

// N-307: run before EVERY Roles.Stage write (inline dropdown, Command Bar,
// role form, mobile stage update). Reads the role and its headcount and
// applies roleStageChangeRule() (headcount.js). Read errors propagate — callers
// fail closed and write nothing.
// N-571: a user's baseline eTag for a role, carried across Newton's own OpenDate write in the same
// action. Advances only when the sync read exactly the eTag the user holds (nothing else changed the row
// before it), so a real outside change still conflicts. Otherwise returns heldETag unchanged.
function roleETagAfterSync(roleId, heldETag) {
  const entry = _roleSyncETags.get(String(roleId));
  const held = rowETag({ eTag: heldETag });
  if (entry && held && entry.from === held && entry.to) return entry.to;
  return heldETag;
}

async function checkRoleStageChange(roleId, toStage) {
  const [role, state] = await Promise.all([getItem('Roles', roleId), getRoleHeadcountState(roleId)]);
  return {
    ...roleStageChangeRule({ fromStage: role.Stage, toStage, counts: state.counts }),
    counts:    state.counts,
    fromStage: role.Stage,
  };
}

// N-549 (AMCP-C4): the gate -> stage rule sequence the Roles page ran inline, DOM-free so the page
// and update_role_stage (Newton for Claude) share it. The project write gate first (N-369), then
// checkRoleStageChange (N-307). Fails closed: a refusal or a failed headcount read returns
// { ok: false, reason } and writes nothing. A gate / read error from checkRoleWrite propagates, as it
// did on the page.
async function checkRoleStageMove(roleId, toStage) {
  const gate = await checkRoleWrite(roleId);
  if (!gate.ok) return { ok: false, reason: gate.reason, cascadeCancel: false };
  try {
    return await checkRoleStageChange(roleId, toStage);
  } catch (e) {
    console.warn('N-307: stage check failed for role ' + roleId, e);
    return { ok: false, reason: "Couldn't check this role's headcount — stage not changed.", cascadeCancel: false };
  }
}

// N-549 (AMCP-C4 / C5): move one role to a stage. Runs checkRoleStageMove unless the caller already
// did (opts.preChecked, the Roles page, which checks before its optimistic update), then the one
// Stage write through updateRoleWithHistory. opts.source tags the RoleHistory row; opts.awaitHistory
// awaits it (the MCP path) and reports historyOk. Returns { ok: false, reason } on a refusal, else
// { ok: true, fromStage, toStage, historyOk, eTag } (historyOk is null when the history write is not awaited).
// N-571: opts.ifMatch is the role's eTag as the caller opened it (a ConflictError throws); eTag is the
// role's new eTag, for a caller that may move the same row again without re-reading it.
async function applyRoleStageChange(roleId, toStage, opts = {}) {
  let fromStage;
  if (!opts.preChecked) {
    const check = await checkRoleStageMove(roleId, toStage);
    if (!check.ok) return { ok: false, reason: check.reason };
    fromStage = check.fromStage;
  }
  const res = await updateRoleWithHistory(roleId, { Stage: toStage }, { source: opts.source, awaitHistory: opts.awaitHistory, ifMatch: opts.ifMatch });
  return { ok: true, fromStage, toStage, historyOk: opts.awaitHistory ? res.historyOk : null, eTag: rowETag(opts.awaitHistory ? res.result : res) };
}

// N-308: everything the Headcount picker needs for one project — the
// project's roles (Talent Partner-scoped when tpEmail is given), its headcount
// (indexed ProjectID, rule 2) and every placement's HeadcountID ($select-
// limited, as on the Roles page). Grouped by placementHeadcountGroups().
async function getPlacementPickerData(projectId, tpEmail = null) {
  const pid = parseInt(projectId);
  const [roles, headcount, placements] = await Promise.all([
    getRolesForProject(pid, tpEmail),
    getHeadcountForProject(pid),
    getPlacementHeadcountIds(),
  ]);
  return { roles, headcount, placements };
}

// N-308 S-3: the authoritative read before a placement is saved. The role is
// taken from the headcount row, never from the form. Both lists are
// invalidated first: this check exists to catch a fill or cancel made since
// the form opened, so a cached read would defeat it (the write that follows
// invalidates them anyway). A missing headcount resolves { headcount: null };
// other errors propagate — callers fail closed and write nothing.
async function getPlacementTarget(headcountId) {
  _cacheInvalidate('RoleHeadcount');
  _cacheInvalidate('Placements');
  let headcount;
  try {
    headcount = await getItem('RoleHeadcount', parseInt(headcountId));
  } catch (e) {
    if (/not ?found|404/i.test(String(e && e.message))) return { headcount: null };
    throw e;
  }
  const roleId = Number(headcount.RoleID);
  const [role, state] = await Promise.all([getItem('Roles', roleId), getRoleHeadcountState(roleId)]);
  return { headcount, roleId, role, state };
}

// N-582: Placements.HeadcountID is unique (Enforce unique values), so a second placement on one headcount is
// refused by SharePoint (HTTP 400 invalidRequest, "...unique constraints...": graphIsUniqueClash). Every placement
// create / update goes through these two. The pre-check (getPlacementTarget + validatePlacementHeadcount) stays the
// friendly path; this catches the race. A failed create does not invalidate the cache, so drop Placements here, or
// the revert re-render and the next picker read still show the headcount open. Other errors propagate unchanged.
async function createPlacement(fields) {
  try {
    return await createItem('Placements', fields);
  } catch (e) {
    if (!graphIsUniqueClash(e)) throw e;
    _cacheInvalidate('Placements');
    throw placementClashError();
  }
}
async function updatePlacement(id, fields) {
  try {
    return await updateItem('Placements', id, fields);
  } catch (e) {
    if (!graphIsUniqueClash(e)) throw e;
    _cacheInvalidate('Placements');
    throw placementClashError();
  }
}

// ── N-579 ONE-OFF: RoleHeadcount key audit / renumber / backfill (Admin > Data Health) ──────────
// RETIRE with js/headcount-key-audit.js once the renumber and backfill have run and Enforce unique values
// is on (backlog "[retire, from N-579]"). The rules are in headcount-key-audit.js; the card is in
// os-admin.js. drChunk (diag-retention.js), getEffectiveRole / hasFullConfigPanel are admin.html globals,
// used at call time only. None of these touch OpenDate, so none of them syncs Roles.OpenDate.

// Every row, fresh (a renumber or backfill must never plan from a 30s-old read). LIST_FIELDS.RoleHeadcount
// projects HeadcountKey.
async function getHeadcountKeyAuditRows() {
  _cacheInvalidate('RoleHeadcount');
  return getAllHeadcount();
}

// Fresh, fail-closed: only a full Config Panel role (Admin) may renumber or key rows (same shape as
// checkSurveyKeyToolAllowed). Ghost Mode resolves to the ghosted role.
async function checkHeadcountKeyToolAllowed() {
  try {
    const role = await getEffectiveRole(getCurrentUser().email);
    return hasFullConfigPanel(role)
      ? { ok: true, reason: '' }
      : { ok: false, reason: 'Only an Admin can renumber or key RoleHeadcount rows.' };
  } catch (e) {
    console.warn('N-579: RoleHeadcount key tool permission check failed', e);
    return { ok: false, reason: 'Could not confirm your permissions. Nothing was changed.' };
  }
}

// plan: [{ id, to, key }] (hkRenumberPlan), CONFIG.DIAGNOSTICS.purgeChunkSize at a time. Sequence, Title
// and HeadcountKey move together, so a renumbered row is keyed at once. Never deletes; one failure does
// not stop the rest. -> { planned, moved, failed, leftover: [ids not moved], firstError }
async function renumberHeadcountRows(plan) {
  const list = plan || [];
  const out = { planned: list.length, moved: 0, failed: 0, leftover: [], firstError: '' };
  for (const chunk of drChunk(list, CONFIG.DIAGNOSTICS.purgeChunkSize)) {
    const res = await Promise.allSettled(chunk.map(m => updateItem('RoleHeadcount', m.id,
      { Sequence: m.to, Title: headcountLabel(m.to), HeadcountKey: m.key })));
    res.forEach((r, i) => {
      if (r.status === 'fulfilled') { out.moved++; return; }
      out.failed++;
      out.leftover.push(chunk[i].id);
      if (!out.firstError) out.firstError = (r.reason && r.reason.message) || String(r.reason);
    });
  }
  return out;
}

// items: [{ id, key }] (hkBackfillPlan), CONFIG.DIAGNOSTICS.purgeChunkSize at a time; a chunk that fails
// entirely stops the run. The write is HeadcountKey only; a clash counts as failed and is never retried.
// -> { written, failed, firstError, aborted }
async function writeHeadcountKeys(items) {
  const out = { written: 0, failed: 0, firstError: '', aborted: false };
  for (const chunk of drChunk(items || [], CONFIG.DIAGNOSTICS.purgeChunkSize)) {
    const res = await Promise.allSettled(chunk.map(it => updateItem('RoleHeadcount', it.id, { HeadcountKey: it.key })));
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
