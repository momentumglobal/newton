// Schema/admin-console SharePoint API calls.
// Extracted from api.js by N-237b — single-consumer functions used only by
// os-admin.js (admin.html). Depends on getListColumns (api.js) and getItems
// (graph-client.js), both loading first (see script order).
// AppSettings (announcement/seasonal-effect) read+write moved out to
// js/api-home.js by N-238b — index.html calls the getters directly (home
// banner + seasonal-effect autoload) and does not need this file's other
// three, admin-only functions. os-admin.js still needs both files.

// { name, id, indexed }[] for just the requested internal column names.
async function getColumnIndexStatus(listName, columnNames) {
  const columns = await getListColumns(listName);
  return columns
    .filter(c => columnNames.includes(c.name))
    .map(c => ({ name: c.name, id: c.id, indexed: !!c.indexed }));
}

// N-174 (F-11a): per-list schema diff for the Data Health "Schema Check"
// panel. Iterates Object.keys(FIELD_ALIASES) DIRECTLY — not
// getMonitoredLists() — because DATA_HEALTH_EXCLUDED_LISTS is scoped to the
// row-count guard; a list opted out of row-count watching is not a reason
// to skip its schema check. FIELD_ALIASES stays un-exported (same reason as
// getMonitoredLists()); this is the one function besides that one allowed
// to read it directly.
//
// Expected set: CONFIG.LIST_FIELDS[list] where a projection entry exists
// ("projected"; 40 of 56 lists after N-566); otherwise Object.keys(FIELD_ALIASES[list])
// (the rest, 16 lists on the STAR_READ_ALLOWED list). When that array is empty (lists registered as {} with no
// projection), no Graph call is made at all — nothing to check.
//
// "Unexpected" is only computed for projected lists: the non-projected
// lists are read with fields($select=*), so there is no closed expected set
// to diff an extra column against.
//
// Failures are per-list and non-fatal — one broken list returns
// { list, error: true } and must not take out the panel, same discipline
// as getListItemCount()'s callers.
async function getSchemaDiffs() {
  const lists = Object.keys(FIELD_ALIASES).sort();
  return Promise.all(lists.map(async (list) => {
    const projected = Object.prototype.hasOwnProperty.call(CONFIG.LIST_FIELDS, list);
    const expectedRaw = projected ? CONFIG.LIST_FIELDS[list] : Object.keys(FIELD_ALIASES[list]);

    if (expectedRaw.length === 0) {
      return { list, projected, checked: false, expectedCount: 0, missing: [], unexpected: [] };
    }

    const expected = expectedRaw.map(schemaBaseColumnName);
    const ignore = CONFIG.SCHEMA_CHECK_IGNORE_COLUMNS || [];

    try {
      const columns = await getListColumns(list);
      const actual = columns.filter(c => !c.hidden).map(c => c.name);

      const missing = expected.filter(n => !actual.includes(n));
      const unexpected = projected
        ? actual.filter(n => !expected.includes(n) && !ignore.includes(n))
        : [];

      return { list, projected, checked: true, expectedCount: expected.length, missing, unexpected };
    } catch (e) {
      console.warn('Schema Check: column read failed for list "' + list + '"', e);
      return { list, projected, checked: true, error: true, expectedCount: expected.length, missing: [], unexpected: [] };
    }
  }));
}

// ── Admin list helpers ───────────────────────────────────────────────
async function getUserAssignments(projectId) {
  return getItems("UserAssignments",
    projectId ? `fields/ProjectID eq ${projectId}` : "");
}

// ── Project Team report (N-361 / PT-1) ───────────────────────────────
// Assignments is projected (N-566) with the columns the app writes, so a new column must be added to
// CONFIG.LIST_FIELDS.Assignments before anything can read it. This preflight is what the Data Health
// section trusts for the Project Team columns, whichever way Schema Check is configured. A failed read
// is { ok: false }, never "missing".
async function getAssignmentTeamColumnStatus() {
  try {
    const columns = await getListColumns('Assignments');
    const names = columns.filter(c => !c.hidden).map(c => c.name);
    return { ok: true, missing: PT_ASSIGNMENT_COLUMNS.filter(n => !names.includes(n)) };
  } catch (e) {
    console.warn('Project Team report: Assignments column read failed', e);
    return { ok: false, missing: [] };
  }
}

// Everything the reconciliation report needs. Projects includes Completed
// ones (getProjects(false)) — historical assignments still point at them.
async function getBackfillInputs() {
  const [assignments, projects, userAssignments] = await Promise.all([
    getItems('Assignments'), getProjects(false), getUserAssignments(),
  ]);
  return { assignments, projects, userAssignments };
}

// N-433 (PDP-1): everything the Identity (PDP) section needs — the WorkEmail backfill, the line
// manager suggestions and the integrity checks. People includes inactive rows (getPeople(false));
// Projects includes Completed ones. All cached reads.
async function getPdpIdentityInputs() {
  const [people, userAssignments, leadership, assignments, projects] = await Promise.all([
    getPeople(false), getUserAssignments(), getLeadershipAccess(), getItems('Assignments'), getProjects(false),
  ]);
  return { people, userAssignments, leadership, assignments, projects };
}

// The only writer of People.WorkEmail / People.ReportsTo from N-433. One PATCH per row, one at a
// time (updateItem invalidates the list cache); every patch is validated first by
// pdpPlanWrites -> pdpAssertIdentityPatch, and a failed row is recorded while the rest carry on.
async function writePdpIdentityPatches(planRows) {
  const { writes, refused } = pdpPlanWrites(planRows);
  const out = { written: 0, failed: refused.slice() };
  for (const w of writes) {
    try {
      await updateItem('People', w.id, w.patch);
      out.written++;
    } catch (e) {
      out.failed.push({ employee: w.employee, message: e && e.message ? e.message : String(e) });
    }
  }
  return out;
}

// N-373: the inputs for the Data Health Project Team integrity checks (ptCheckTeamIntegrity).
// Projects includes Completed ones; the check itself filters to active projects. Cached reads,
// all three lists are already read by neighbouring Data Health sections.
async function getTeamIntegrityInputs() {
  const [assignments, projects, roles] = await Promise.all([
    getItems('Assignments'), getProjects(false), getAllRoles(),
  ]);
  return { assignments, projects, roles };
}

// ── SLA targets (N-381 / DA-1) ────────────────────────────────────────
// Column preflight for the Data Health SLA targets section. SLATargets is read with a
// LIST_FIELDS projection, so an unknown or missing column makes the row read fail with a 400 -
// check the columns first. A list that cannot be read at all, or a failed read, is
// { ok: false } (shown as Query error), never "missing".
async function getSLATargetsColumnStatus() {
  try {
    const columns = await getListColumns(CONFIG.SLA.LIST);
    const names = columns.filter(c => !c.hidden).map(c => c.name);
    return { ok: true, missing: CONFIG.LIST_FIELDS.SLATargets.filter(n => n !== 'Title' && !names.includes(n)) };
  } catch (e) {
    console.warn('SLA targets: column read failed', e);
    return { ok: false, missing: [] };
  }
}

// The only writer of SLATargets in N-381. Create-only: slaSeedPlan() returns a row only for a
// project type that has no default row yet, so an existing (possibly edited) row is never
// touched and a second run creates nothing. `rows` = the caller's fresh getSLATargets() read.
// One POST at a time (createItem invalidates the list cache); a failed row is recorded and
// the rest carry on.
async function createSlaDefaultRows(rows) {
  const plan = slaSeedPlan(rows);
  const out = { created: 0, skipped: slaProjectTypes().length - plan.length, failed: [] };
  for (const fields of plan) {
    try {
      await createItem(CONFIG.SLA.LIST, fields);
      out.created++;
    } catch (e) {
      out.failed.push({ type: fields.ProjectType, message: e && e.message ? e.message : String(e) });
    }
  }
  return out;
}

// N-563 (R4-1 / S-5): the sampled Graph-metrics rows behind Data Health → Graph health. They are
// Diagnostics rows with Status 'info' (diagnostics.js:flushGraphMetrics), so getDiagnostics()
// (Status 'new') never returns them. The time window is applied by gmAggregate (OccurredAt is text).
async function getGraphMetricRows() {
  return getItems('Diagnostics', "fields/Status eq 'info'");
}

// N-564 (R4-2 / S-6): Diagnostics retention. Rows for the purge preview: id + OccurredAt only, read
// UNFILTERED (a $filter on the unindexed OccurredAt text column is exposed to the list-view threshold;
// the date test is done in JS by drSelectPurgeable). The cache is cleared first so a purge never
// plans from a stale read. A restricted-list denial returns [] (caller asks wasListDenied).
async function getDiagnosticsRetentionRows() {
  _cacheInvalidate('Diagnostics');
  return getItems('Diagnostics', '', 'Id,OccurredAt');
}

// Delete `ids` in chunks of CONFIG.DIAGNOSTICS.purgeChunkSize (concurrent inside a chunk, chunks one
// after another). 404 = already gone = deleted. A chunk where EVERY delete failed (permission,
// throttling) aborts the run, so a refused purge never reports success. Never throws.
async function purgeDiagnosticsRows(ids, onProgress) {
  const out = { deleted: 0, failed: 0, firstError: '', aborted: false };
  const chunks = drChunk(ids, CONFIG.DIAGNOSTICS.purgeChunkSize);
  for (const chunk of chunks) {
    const res = await Promise.allSettled(chunk.map(id => deleteItem('Diagnostics', id)));
    let bad = 0;
    res.forEach(r => {
      if (r.status === 'fulfilled' || (r.reason && r.reason.status === 404)) { out.deleted++; return; }
      bad++;
      if (!out.firstError) out.firstError = (r.reason && r.reason.message) || String(r.reason);
    });
    out.failed += bad;
    if (typeof onProgress === 'function') onProgress(out.deleted + out.failed, ids.length);
    if (bad === chunk.length) { out.aborted = true; break; }
  }
  return out;
}

// One audit row per purge. OccurredAt is now, so it outlives its own purge. Status 'audit' keeps it out
// of Error Telemetry ('new') and out of Graph health ('info'). Best effort: a failed write only warns.
async function writeDiagnosticsPurgeAudit(result) {
  try {
    await createDiagnostic({
      Title:      'diagnostics-purge',
      UserEmail:  (getCurrentUser().email || '').toLowerCase(),
      Module:     'admin',
      Page:       'datahealth',
      Message:    drAuditMessage(result),
      Stack:      '',
      UserAgent:  String(navigator.userAgent || '').slice(0, 255),
      OccurredAt: new Date().toISOString(),
      ErrorType:  'purge',
      Status:     'audit',
    });
  } catch (e) {
    console.warn('Diagnostics purge: audit row failed -', e && e.message);
  }
}

// N-580 ONE-OFF (retire with js/survey-key-audit.js): one Diagnostics audit row per SurveyCompletions key
// merge / backfill run (kind 'merge' | 'backfill'), from the Data Health card (os-admin.js). Counts and
// ids only: never an email or a key (survey confidentiality model). Status 'audit' keeps it out of Error
// Telemetry and Graph health; best effort: a failed write only warns.
async function writeSurveyKeyAudit(kind, summary) {
  try {
    await createDiagnostic({
      Title:      'survey-key-' + kind,
      UserEmail:  (getCurrentUser().email || '').toLowerCase(),
      Module:     'admin',
      Page:       'datahealth',
      Message:    JSON.stringify({ v: 1, task: 'N-580', ...summary }).slice(0, CONFIG.DIAGNOSTICS.maxMessageChars),
      Stack:      '',
      UserAgent:  String(navigator.userAgent || '').slice(0, 255),
      OccurredAt: new Date().toISOString(),
      ErrorType:  kind,
      Status:     'audit',
    });
  } catch (e) {
    console.warn('N-580: SurveyCompletions key audit row failed -', e && e.message);
  }
}

// N-579 ONE-OFF (retire with js/headcount-key-audit.js): one Diagnostics row per RoleHeadcount renumber /
// backfill run (kind 'renumber' | 'backfill'), from the Data Health card (os-admin.js). Counts and ids only.
// Status 'audit' keeps it out of Error Telemetry and Graph health; best effort: a failed write only warns.
async function writeHeadcountKeyAudit(kind, summary) {
  try {
    await createDiagnostic({
      Title:      'headcount-key-' + kind,
      UserEmail:  (getCurrentUser().email || '').toLowerCase(),
      Module:     'admin',
      Page:       'datahealth',
      Message:    JSON.stringify({ v: 1, task: 'N-579', ...summary }).slice(0, CONFIG.DIAGNOSTICS.maxMessageChars),
      Stack:      '',
      UserAgent:  String(navigator.userAgent || '').slice(0, 255),
      OccurredAt: new Date().toISOString(),
      ErrorType:  kind,
      Status:     'audit',
    });
  } catch (e) {
    console.warn('N-579: RoleHeadcount key audit row failed -', e && e.message);
  }
}

// Fresh, fail-closed: only a full Config Panel role (Admin) may purge. Same shape as checkAdminDelete.
async function checkDiagnosticsPurgeAllowed() {
  try {
    const role = await getEffectiveRole(getCurrentUser().email);
    return hasFullConfigPanel(role)
      ? { ok: true, reason: '' }
      : { ok: false, reason: 'Only an Admin can purge Diagnostics rows.' };
  } catch (e) {
    console.warn('N-564: Diagnostics purge permission check failed', e);
     return { ok: false, reason: 'Could not confirm your permissions. Nothing was deleted.' };
  }
}

// N-565 (R4-3 / S-11): list growth telemetry. All reads/writes of the ListGrowth list live here.
// The whole (tiny, one row a month) list; the default projection comes from CONFIG.LIST_FIELDS.ListGrowth.
async function getListGrowthRows() {
  return getItems('ListGrowth', '');
}

// Serialized size of each delta baseline THIS TAB holds. sessionStorage is per tab, so the admin tab may hold
// none: an absent entry is simply not reported (never 0). No Graph call, and it never bootstraps a baseline.
function readDeltaBaselineSizes() {
  const raw = {};
  try {
    if (typeof sessionStorage === 'undefined') return {};
    ((CONFIG.DELTA && CONFIG.DELTA.enrolledLists) || []).forEach(name => {
      const v = sessionStorage.getItem(_deltaKey(name));
      if (typeof v === 'string' && v) raw[name] = v;
    });
  } catch (e) {
    return {};
  }
  return lgBaselineSizes(raw);
}

// First write per month only. No row for this month -> create it (counts + baselines). A row exists -> Counts
// and RecordedAt are NEVER touched; the one later write is adding BaselineBytes when the stored column is
// empty and this tab now holds a baseline. Returns 'created' | 'baseline-added' | 'exists' | 'skipped'.
// Throws on a Graph failure (the caller turns it into a status; it must never break Data Health).
async function recordListGrowthSnapshot(counts, baselineBytes) {
  if (!counts || !Object.keys(counts).some(k => typeof counts[k] === 'number')) return 'skipped';
  const now = new Date();
  const month = lgMonthKey(now);
  _cacheInvalidate('ListGrowth');
  const rows = (await getItems('ListGrowth', '')).map(lgParseRow).filter(p => p.month === month);
  if (!rows.length) {
    await createItem('ListGrowth', lgBuildSnapshot(counts, baselineBytes, now));
    return 'created';
  }
  rows.sort((a, b) => (a.recordedAt < b.recordedAt ? -1 : a.recordedAt > b.recordedAt ? 1 : 0));
  const first = rows[0];
  const live = lgBuildSnapshot({}, baselineBytes, now).BaselineBytes;
  if (!Object.keys(first.baselineBytes).length && live !== '{}') {
    await updateItem('ListGrowth', first.id, { BaselineBytes: live });
    return 'baseline-added';
  }
  return 'exists';
}

// Fresh, fail-closed: only a full Config Panel role (Admin) records. Same shape as checkDiagnosticsPurgeAllowed.
async function checkListGrowthWriteAllowed() {
  try {
    const role = await getEffectiveRole(getCurrentUser().email);
    return hasFullConfigPanel(role)
      ? { ok: true, reason: '' }
      : { ok: false, reason: 'Only an Admin records list growth.' };
  } catch (e) {
    console.warn('N-565: list growth permission check failed', e);
    return { ok: false, reason: 'Could not confirm your permissions.' };
  }
}
