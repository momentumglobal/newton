// js/health-reads.js — the Data Health reads (N-608 / MOB-3b; moved from os-admin.js and admin-overview.js, bodies verbatim)
// DOM-free: the fetch layer behind the Admin Overview (admin-overview.js) and the Today Data Health row on the phone
// (api-today.js getTodayHealth). Declarations only; every read runs at call time. Loads on admin.html straight before os-admin.js,
// and in the mobile `health` bundle (CONFIG.BRIEFING.BUNDLES). _dhAnomalyState is read by the Acknowledge / Restore handlers in os-admin.js.
// The one change from the moved text: _dhFetchLists(opts) with opts.record === false never records the List Growth snapshot (the phone is read-only).

// Diagnostics ErrorTypes Error Telemetry never shows. 'scope-shadow' = the retired
// N-367 access-shadow rows: not errors (N-472 moved the value here from CONFIG.ACCESS_SCOPE).
// N-564: they are purged by age like every other row (Diagnostics retention).
const DH_RETIRED_ERROR_TYPES = ['scope-shadow'];

// ── Data Health Tab — data fetch (no DOM) ────────────────────────────
// N-583 (ADM-D4): the old single fetch, split by Data Health sub-tab. Bodies unchanged, grouped as ADM-D2.
// Lists & capacity. Also records the month's List Growth snapshot (first open of the month, Admin only).
async function _dhFetchLists(opts) {
  // N-154 (F-10b): every registered list, not just the ones with a
  // LIST_FIELDS projection entry. See getMonitoredLists().
  const lists = getMonitoredLists();
  const counts = await Promise.all(lists.map(l => getListItemCount(l).catch(e => {
    console.warn('Data Health: row count failed for list "' + l + '"', e);
    return null;  // one broken list must not take out the whole tab
  })));
  // N-285: getListItemCount() returns null for a list this account cannot
  // read. Capture which, now — the denial memo has a short window and the
  // rest of this function takes a while.
  const deniedLists = lists.map(l => wasListDenied(l));
  const excludedLists = CONFIG.DATA_HEALTH_EXCLUDED_LISTS || [];

  // N-565 (R4-3 / S-11): record this month's counts (first open of the month only), then read the history.
  // Reuses the counts above (no extra list reads). Never throws.
  const growth = await _dhFetchListGrowth(lists, counts, deniedLists, opts);


  const targetLists = [...new Set(CONFIG.INDEX_TARGETS.map(t => t.list))];
  const statusByList = {};
  await Promise.all(targetLists.map(async l => {
    const names = CONFIG.INDEX_TARGETS.filter(t => t.list === l).map(t => t.column);
    statusByList[l] = await getColumnIndexStatus(l, names).catch(() => []);
  }));

  // N-174 (F-11a): schema contract check. One row per list registered in
  // FIELD_ALIASES; getSchemaDiffs() already tolerates a single list's
  // failure, so no extra .catch() batching is needed here.
  const schemaResults = await getSchemaDiffs();

  return { lists, counts, deniedLists, excludedLists, growth, statusByList, schemaResults };
}

// Data quality.
async function _dhFetchQuality() {
  const { ok: nullProjectOk, count: nullProjectCount } = await getWeeklyActivityNullProjectCount();
  const { ok: nullWeekEndingOk, count: nullWeekEndingCount } = await getWeeklyActivityNullWeekEndingCount();


  // N-271: WeeklyActivity anomaly flags. Never throws — a failure is
  // { ok: false } and renders as a Query error, not as zeros.
  const anomalies = await _dhFetchAnomalies();

  // N-306: headcount integrity. Pure check (checkHeadcountIntegrity, headcount.js);
  // a failed read is { ok: false } and renders as Query error, never zeros.
  let headcountIntegrity;
  try {
    const [hRoles, hRows, hPlacements] = await Promise.all([getAllRoles(), getAllHeadcount(), getPlacements()]);
    headcountIntegrity = { ok: true, checks: checkHeadcountIntegrity({ roles: hRoles, headcount: hRows, placements: hPlacements }) };
  } catch (e) {
    console.warn('Data Health: headcount integrity read failed', e);
    headcountIntegrity = { ok: false, checks: [] };
  }

  // N-381: SLA targets - column preflight, then the rows. Never throws.
  const slaTargets = await _dhFetchSlaTargets();
  // N-373: Project Team integrity. Pure check (ptCheckTeamIntegrity, project-team.js); a failed
  // read is { ok: false } and renders as Query error, never zeros.
  let projectTeamIntegrity;
  try {
    projectTeamIntegrity = { ok: true, checks: ptCheckTeamIntegrity({ ...(await getTeamIntegrityInputs()), todayISO: localDayISO() }) };
  } catch (e) {
    console.warn('Data Health: Project Team integrity read failed', e);
    projectTeamIntegrity = { ok: false, checks: [] };
  }

  // N-497: onboarding plan integrity. Pure check (onbCheckPlans, onboarding-logic.js); a failed read (including a
  // missing OnboardingPlans list) is { ok: false } and renders as Query error, never zeros.
  let onboardingPlans;
  try {
    onboardingPlans = { ok: true, checks: onbCheckPlans(await getOnboardingPlanInputs()) };
  } catch (e) {
    console.warn('Data Health: onboarding plans read failed', e);
    onboardingPlans = { ok: false, checks: [] };
  }

  return { nullProjectOk, nullProjectCount, nullWeekEndingOk, nullWeekEndingCount, anomalies, headcountIntegrity, slaTargets, projectTeamIntegrity, onboardingPlans };
}

// People & access data.
async function _dhFetchPeople() {
  // N-361: cheap column preflight only. The full Assignments / Projects / UserAssignments
  // reads happen when Run reconciliation report is clicked, not on tab load.
  const ptColumns = await getAssignmentTeamColumnStatus();
  // N-433: PDP identity integrity. Pure check (pdpCheckIdentity, pdp-identity.js); a failed read
  // (including a missing People.WorkEmail column) is { ok: false } and renders as Query error.
  let pdpIdentity;
  try {
    pdpIdentity = { ok: true, checks: pdpCheckIdentity(await getPdpIdentityInputs()) };
  } catch (e) {
    console.warn('Data Health: PDP identity read failed', e);
    pdpIdentity = { ok: false, checks: [] };
  }

  return { ptColumns, pdpIdentity };
}

// System health.
async function _dhFetchSystem() {
  // N-173: client-side read + group. Graph has no GROUP BY; this mirrors
  // the dedupe key diagnostics.js:reportError() uses (errorType|message|
  // first real stack line) via the SAME diagStackHead() helper — reused,
  // not duplicated, since diagnostics.js loads before this file in every
  // shell that has this tab.
  const diagRows = await getDiagnostics().catch(e => {
    console.warn('Data Health: diagnostics fetch failed', e);
    return [];
  });
  const diagGroups = {};
  diagRows.forEach(r => {
    // N-367 / N-368: historic access-shadow rows are not errors (DH_RETIRED_ERROR_TYPES).
    if (DH_RETIRED_ERROR_TYPES.includes(r.ErrorType)) return;
    const key = r.ErrorType + '|' + r.Message + '|' + diagStackHead(r.Stack);
    if (!diagGroups[key]) {
      diagGroups[key] = { message: r.Message, module: r.Module, users: new Set(), ids: [], lastSeen: r.OccurredAt, count: 0 };
    }
    const g = diagGroups[key];
    g.count++;
    g.ids.push(r.id);
    if (r.UserEmail) g.users.add(r.UserEmail);
    if (r.OccurredAt > g.lastSeen) { g.lastSeen = r.OccurredAt; g.module = r.Module; }
  });
  const diagList = Object.values(diagGroups).sort((a, b) => b.lastSeen.localeCompare(a.lastSeen));


  // N-563 (R4-1 / S-5): sampled Graph metrics rows. Never throws: a failed read is
  // { ok: false } and renders as Query error, never zeros; a 403 (Tier 2 lock) is { denied }.
  let graphMetrics;
  try {
    const gmRows = await getGraphMetricRows();
    const gmCfg = CONFIG.DIAGNOSTICS.metrics;
    graphMetrics = wasListDenied('Diagnostics')
      ? { ok: true, denied: true, agg: null }
      : { ok: true, denied: false, agg: gmAggregate(gmRows, Date.now(), gmCfg.panelDays, gmCfg.throttleWatchPct, gmCfg.dupWatchPct) };
  } catch (e) {
    console.warn('Data Health: Graph metrics read failed', e);
    graphMetrics = { ok: false, denied: false, agg: null };
  }

  return { diagList, graphMetrics };
}

// ── Data Health Tab — data fetch: WeeklyActivity anomalies (N-271) ────
// No DOM. The detection is pure (detectWeeklyActivityAnomalies, analytics.js);
// this only fetches. A rejected query is { ok: false }, never zeros — a check
// that did not run must not read as a clean bill of health (N-138).
// N-273: what the Acknowledge / Restore handlers act on. Set by
// _dhFetchAnomalies from the FETCHED flags — the handlers never read a role's
// breach or an ack id back out of the DOM.
//   flags  — roleId → funnel flag (open or acknowledged)
//   ackIds — roleId → ids of the active ack rows matching that role's flag
let _dhAnomalyState = { flags: new Map(), ackIds: new Map() };

async function _dhFetchAnomalies() {
  _dhAnomalyState = { flags: new Map(), ackIds: new Map() };
  try {
    const [roles, activity, nameMap, acksRes] = await Promise.all([
      getAllRoles(),
      getWeeklyActivity(null, null),
      getTalentPartnerDisplayMap().catch(() => ({})),
      // N-273: an unreadable AnomalyAcks list must never hide a flag or fail the
      // check — every flag is simply shown, with a note.
      getAnomalyAcks().then(rows => ({ ok: true, rows }), e => {
        console.warn('Data Health: could not read AnomalyAcks', e);
        return { ok: false, rows: [] };
      }),
    ]);
    // A projected fetch (rows with no role key — e.g. an id-only delta baseline)
    // would come out as "no anomalies". Fail loudly instead.
    if (!weeklyActivityRowsUsable(activity)) {
      console.error('Data Health: WeeklyActivity rows carry no role key — the fetch was projected, not full');
      return { ok: false };
    }
    const result = detectWeeklyActivityAnomalies(roles, activity);
    const partition = partitionAcknowledgedFunnels(result.impossibleFunnels, acksRes.rows);
    _dhAnomalyState = {
      flags: new Map(result.impossibleFunnels.map(f => [String(f.roleId), f])),
      ackIds: new Map(partition.acknowledged.map(e => [String(e.flag.roleId), e.acks.map(a => a.id)])),
    };
    return { ok: true, result, nameMap, acksOk: acksRes.ok, partition };
  } catch (e) {
    console.error('Data Health: WeeklyActivity anomaly check failed', e);
    return { ok: false };
  }
}


// ── Data Health Tab — data fetch: list growth (N-565, R4-3 / S-11) ──────
// Records the month's counts once (an Admin only), then reads the ListGrowth history. A count that failed
// on a readable list means the month is NOT recorded (a partial snapshot must never be locked in); a
// restricted list this account cannot read is simply absent. ListGrowth itself is ignored in that check so
// a missing list reports 'failed' (the real cause) and not 'incomplete'. Never throws: telemetry must not
// take Data Health down.
async function _dhFetchListGrowth(lists, counts, deniedLists, opts) {
  const month = lgMonthKey(new Date());
  const countMap = {};
  let incomplete = false;
  lists.forEach((l, i) => {
    if (typeof counts[i] === 'number') countMap[l] = counts[i];
    else if (!(deniedLists && deniedLists[i]) && l !== 'ListGrowth') incomplete = true;
  });
  let status;
  try {
    if (opts && opts.record === false) status = 'skipped';   // N-608: the phone check reads only; it never records the snapshot
    else if (incomplete) status = 'incomplete';
    else if (!(await checkListGrowthWriteAllowed()).ok) status = 'read-only';
    else status = await recordListGrowthSnapshot(countMap, readDeltaBaselineSizes());
  } catch (e) {
    console.warn('Data Health: list growth recording failed', e);
    status = 'failed';
  }
  let rows = [];
  try {
    rows = await getListGrowthRows();
  } catch (e) {
    console.warn('Data Health: list growth read failed', e);
  }
  return { rows, status, month, liveBaselines: readDeltaBaselineSizes() };
}

async function _dhFetchSlaTargets() {
  const columns = await getSLATargetsColumnStatus();
  if (!columns.ok) return { ok: false, missing: [], rows: [] };
  // Missing columns: the projected row read would 400, so do not attempt it.
  if (columns.missing.length) return { ok: true, missing: columns.missing, rows: [] };
  let rows;
  try {
    rows = await getSLATargets();
  } catch (e) {
    console.warn('Data Health: SLATargets read failed', e);
    return { ok: false, missing: [], rows: [] };
  }
  // N-389: the two integrity checks need every project (any status). A failed Projects read
  // is { ok: false } and renders as Query error, never zeros (N-138); the section still shows.
  let integrity;
  try {
    integrity = Object.assign({ ok: true }, checkSlaIntegrity({ projects: await getProjects(false), rows }));
  } catch (e) {
    console.warn('Data Health: SLA checks could not read Projects', e);
    integrity = { ok: false };
  }
  return { ok: true, missing: [], rows, integrity };
}

// ── The seven Overview slots (moved from admin-overview.js) ──────────────
const _OV_READS = {
  lists:     o => _dhFetchLists(o),
  quality:   () => _dhFetchQuality(),
  people:    () => _dhFetchPeople(),
  system:    () => _dhFetchSystem(),
  access:    async () => { const [assignments, leadership] = await Promise.all([getUserAssignments(), getLeadershipAccess()]); return { assignments, leadership }; },
  homepage:  async () => { const [announcement, effect] = await Promise.all([getAnnouncementMessage(), getSeasonalEffect()]); return { announcement, effect }; },
  retention: async () => drSelectPurgeable(await getDiagnosticsRetentionRows(), Date.now(), CONFIG.DIAGNOSTICS.retentionDays),
};

// One slot: { ...result, ok: true }, or { ok: false } when that read threw (N-138: a check that did not run is never a clean result).
// The body of the Overview's old per-slot .then/.catch; `opts` reaches only the slots that take it (lists).
async function healthReadSlot(key, opts) {
  try {
    const r = await _OV_READS[key](opts);
    return Object.assign({}, r, { ok: true });
  } catch (e) {
    console.warn('Overview: ' + key + ' read failed', e);
    return { ok: false };
  }
}

// Every slot, in parallel; never rejects. -> { lists, quality, people, system, access, homepage, retention }
async function healthReadAll(opts) {
  const data = {};
  const keys = Object.keys(_OV_READS);
  await Promise.all(keys.map(async k => { data[k] = await healthReadSlot(k, opts); }));
  return data;
}
