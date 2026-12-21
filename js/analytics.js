// js/analytics.js — pure analytics functions, no network I/O
// Loaded after api.js, before module app scripts.

// ── Phase A — Time-to-Fill Prediction (N-269: survival-based) ────────
// Kaplan–Meier estimate of time from OpenDate to hire. N-309: the unit is the
// HEADCOUNT, not the role — filled headcount are events (getHistoricalPlacements
// rows); open headcount on pipelines in TTF_CENSORED_STAGES are right-censored
// at their current age; headcount on On-hold/Cancelled pipelines
// (CONFIG.TTF_SURVIVAL.closedStages) and cancelled headcount are right-censored
// where they stopped (ttfClosedCensorTimes). ttfHeadcountInputs builds both
// censored inputs; callers never assemble them by hand.
// Averaging completed hires alone ignores the slow roles that
// haven't filled yet and so under-states time to fill (survivorship bias) —
// counting open roles as "at least this long so far" removes that.
// Pool ladder: the filters as given (function × location), then — only when
// a country was given and it has < CONFIG.TTF_SURVIVAL.minEvents hires —
// the same function across all locations. Falsy functionArea/country means
// "no filter on that dimension" (Placement Analytics' "All" options).

// Stages whose roles are still open and so count as censored observations.
// Derived, not a second list. Backlog/Planning never started the clock;
// On-hold/Cancelled are censored too, but at the day they stopped being
// worked, not their current age — CONFIG.TTF_SURVIVAL.closedStages and
// ttfClosedCensorTimes (N-276, from N-272 D2); Closed (pre-N-306: Hired)
// roles are events (via `historical`), not censored.
// NOT ACTIVE_STAGES (which lists the closed/dormant stages). STAGE_ORDER, the
// old 4-stage subset isRoleFlagged used, was retired by N-274.
const TTF_CENSORED_STAGES = CONFIG.ROLE_STAGES.filter(s =>
  !CONFIG.ROLE_STAGES_ACTIVITY_EXCLUDED.includes(s) && s !== 'Planning'
);

// observations: [{ t: <int days >= 0>, event: <bool> }]
// → one step per distinct EVENT time, ascending: [{ t, atRisk, events, survival }].
// At-risk uses >=, so a censored observation sharing a time with an event is
// still at risk for that event (standard convention).
function kaplanMeier(observations) {
  const obs = (observations || []).filter(o => o && Number.isFinite(o.t) && o.t >= 0);
  const eventTimes = [...new Set(obs.filter(o => o.event).map(o => o.t))].sort((a, b) => a - b);
  let survival = 1;
  return eventTimes.map(t => {
    const atRisk = obs.filter(o => o.t >= t).length;
    const events = obs.filter(o => o.event && o.t === t).length;
    survival *= (1 - events / atRisk);
    return { t, atRisk, events, survival };
  });
}

// Smallest step t where survival <= 1 − p; null if the curve never gets there.
function kmQuantile(curve, p) {
  const step = (curve || []).find(s => s.survival <= 1 - p + 1e-12);
  return step ? step.t : null;
}

// N-276 (N-272 D2), re-based on headcount by N-309 (S-4). The day a pipeline
// left active work is the start of the TRAILING run of closed-stage rows in its
// Stage history, so On-hold → Cancelled stops the clock at the On-hold date.
// A pipeline is skipped — left out, exactly as under N-269 — when: it has no
// Stage rows; its latest row disagrees with role.Stage; the run began from a
// stage that never started the clock (creation row, Backlog, Planning); or the
// close day is older than closedLookbackDays. → 'YYYY-MM-DD' or null.
function _ttfPipelineCloseDay(role, rows, cutoffDay) {
  const closed = CONFIG.TTF_SURVIVAL.closedStages;
  const sorted = (rows || []).slice().sort((a, b) => new Date(a.ChangedAt) - new Date(b.ChangedAt));
  if (!sorted.length || sorted[sorted.length - 1].NewValue !== normaliseRoleStage(role.Stage)) return null;
  let start = sorted.length - 1;
  while (start > 0 && closed.includes(sorted[start - 1].NewValue)) start--;
  const first = sorted[start];
  // Falsy check, never === '' — a creation row's OldValue reads back null (N-100).
  if (!first.OldValue || !TTF_CENSORED_STAGES.includes(first.OldValue)) return null;
  // ChangedAt is an instant, OpenDate a day marker: take the local day
  // first, never raw milliseconds (N-100 diff-4).
  const closeDay = localDayISO(new Date(first.ChangedAt));
  if (!closeDay || closeDay < cutoffDay) return null;
  return closeDay;
}

// Censored observations for headcount that stopped without a fill (N-309 S-4).
// Filled headcount are never here (they are events, or outside the window).
//   A — pipeline On-hold/Cancelled with a known close day: each open OR
//       cancelled headcount with an OpenDate, censored at the close day — or
//       at its CancelledDate when that is earlier (the D-1 cascade stamps the
//       later cancel day; the clock stopped at the On-hold date). A skipped
//       pipeline skips all its headcount.
//   B — any other pipeline stage: each cancelled headcount with OpenDate +
//       CancelledDate, censored at CancelledDate.
// Open headcount on TTF_CENSORED_STAGES pipelines are NOT here — they are
// censored at their current age through computeTTFPrediction's 4th argument.
// End day older than closedLookbackDays, or t < 0 → left out.
// stageRows: RoleHistory Stage rows (getRoleStageHistory). fillMap:
// headcountFillMap(ALL placements). Build once per page load
// (ttfHeadcountInputs).
// → [{ roleId, headcountId, Department, Location, Stage, t }]
function ttfClosedCensorTimes(roles, stageRows, headcount, fillMap, today = new Date()) {
  const cfg    = CONFIG.TTF_SURVIVAL;
  const closed = cfg.closedStages;
  const cutoff = new Date(today.getTime());
  cutoff.setDate(cutoff.getDate() - cfg.closedLookbackDays);
  const cutoffDay = localDayISO(cutoff);
  const byRole = {};
  (stageRows || []).forEach(h => {
    if (h.Field && h.Field !== 'Stage') return;
    const k = String(h.RoleIDLookupId);
    (byRole[k] = byRole[k] || []).push(h);
  });
  const hcByRole = groupHeadcountByRole(headcount);
  const out = [];
  (roles || []).forEach(role => {
    if (!role) return;
    const rows = hcByRole.get(String(role.id));
    if (!rows || !rows.length) return;
    const stage    = normaliseRoleStage(role.Stage);
    const isClosed = closed.includes(stage);
    const closeDay = isClosed ? _ttfPipelineCloseDay(role, byRole[String(role.id)], cutoffDay) : null;
    if (isClosed && !closeDay) return;
    rows.forEach(hc => {
      const kind = classifyHeadcount(hc, fillMap);
      if (kind === 'filled' || !hc.OpenDate) return;
      const cancelledDay = kind === 'cancelled' && hc.CancelledDate ? spDateIn(hc.CancelledDate) : null;
      let endDay;
      if (isClosed) {
        endDay = cancelledDay && cancelledDay < closeDay ? cancelledDay : closeDay;
      } else {
        if (!cancelledDay) return;
        endDay = cancelledDay;
      }
      if (!endDay || endDay < cutoffDay) return;
      const t = daysOpen(hc.OpenDate, endDay);
      if (t === null || t < 0) return;
      out.push({ roleId: String(role.id), headcountId: String(hc.id), Department: role.Department, Location: role.Location, Stage: stage, t });
    });
  });
  return out;
}

// N-309 (S-3): both censored inputs for computeTTFPrediction, from one place.
//   openHeadcount  — every OPEN headcount whose role is in `roles`, role-shaped
//                    for computeTTFPrediction's 4th argument: Stage = the
//                    pipeline's stage, OpenDate = the headcount's. That
//                    function keeps only TTF_CENSORED_STAGES and drops undated
//                    rows (clock never started).
//   closedCensored — ttfClosedCensorTimes(), its 5th argument.
// `placements` = ALL placements (getPlacements(null) or
// getPlacementHeadcountIds()), never the 12-month window — a headcount filled
// 13 months ago must not read as open.
function ttfHeadcountInputs({ roles, headcount, placements, stageRows, today = new Date() } = {}) {
  const fill     = headcountFillMap(placements);
  const roleById = new Map((roles || []).filter(Boolean).map(r => [String(r.id), r]));
  const openHeadcount = [];
  (headcount || []).forEach(hc => {
    if (!hc || classifyHeadcount(hc, fill) !== 'open') return;
    const role = roleById.get(String(hc.RoleID));
    if (!role) return;
    openHeadcount.push({
      id: hc.id, roleId: role.id, Stage: normaliseRoleStage(role.Stage),
      Department: role.Department, Location: role.Location, OpenDate: hc.OpenDate || null,
    });
  });
  return { openHeadcount, closedCensored: ttfClosedCensorTimes(roles, stageRows, headcount, fill, today) };
}

// openRoles: open HEADCOUNT rows, role-shaped (ttfHeadcountInputs().openHeadcount,
// N-309). closedCensored: ttfHeadcountInputs().closedCensored.
function computeTTFPrediction(functionArea, country, historical, openRoles = [], closedCensored = []) {
  const cfg = CONFIG.TTF_SURVIVAL;

  const poolFor = (fn, loc) => {
    const events = (historical || [])
      .filter(r => (!fn || r.functionArea === fn) && (!loc || r.country === loc))
      .map(r => daysOpen(r.openDate, r.placementDate))
      .filter(t => t !== null && t >= 0)
      .map(t => ({ t, event: true }));
    const censored = (openRoles || [])
      .filter(r => TTF_CENSORED_STAGES.includes(r.Stage))
      .filter(r => (!fn || r.Department === fn) && (!loc || r.Location === loc))
      .map(r => daysOpen(r.OpenDate))
      .filter(t => t !== null && t >= 0)
      .map(t => ({ t, event: false }));
    // N-276: On-hold/Cancelled, censored at the day they left active work.
    const closed = (closedCensored || [])
      .filter(r => (!fn || r.Department === fn) && (!loc || r.Location === loc))
      .filter(r => Number.isFinite(r.t) && r.t >= 0)
      .map(r => ({ t: r.t, event: false }));
    const basis = fn && loc ? 'function+location' : fn ? 'function' : loc ? 'location' : 'all';
    return {
      obs: events.concat(censored, closed), events: events.length,
      censored: censored.length + closed.length, closed: closed.length, basis,
    };
  };

  const level1 = poolFor(functionArea, country);
  let pool = null, pooled = false;
  if (level1.events >= cfg.minEvents) {
    pool = level1;
  } else if (country) {
    const level2 = poolFor(functionArea, null);
    if (level2.events >= cfg.minEvents) { pool = level2; pooled = true; }
  }

  if (!pool) {
    return {
      label: 'Insufficient data', weeks: null, stdDevWeeks: null, sampleSize: level1.events,
      medianDays: null, bandDays: null, events: level1.events, censored: level1.censored,
      closed: level1.closed, basis: null, pooled: false, medianReached: false, maxObservedDays: null,
    };
  }

  const curve           = kaplanMeier(pool.obs);
  const medianDays      = kmQuantile(curve, 0.5);
  const maxObservedDays = Math.max(...pool.obs.map(o => o.t));
  const base = {
    sampleSize: pool.events, events: pool.events, censored: pool.censored,
    closed: pool.closed, basis: pool.basis, pooled, maxObservedDays,
  };

  if (medianDays === null) {
    // Fewer than half the pool has filled so far — a real result, not an error.
    return {
      label: `>${Math.round(maxObservedDays / 7)}w`, weeks: null, stdDevWeeks: null,
      medianDays: null, bandDays: null, medianReached: false, ...base,
    };
  }

  const q25 = kmQuantile(curve, 0.25);
  const q75 = kmQuantile(curve, 0.75);
  const bandDays = Math.max(
    q75 !== null ? (q75 - q25) / 2 : (medianDays - q25),
    cfg.minBandDays
  );
  const weeks       = Math.round(medianDays / 7);
  // Key name kept for return-shape compatibility — now a half-IQR band, not an SD.
  const stdDevWeeks = Math.round(bandDays / 7);

  return {
    label: `~${weeks}w ±${stdDevWeeks}w`, weeks, stdDevWeeks,
    medianDays, bandDays, medianReached: true, ...base,
  };
}

// ── Phase B — Funnel Drop-off Analysis ───────────────────────────────

function computeRoleFunnel(totals, benchmarks) {
  const pct = (n, d) => d > 0 ? Math.round((n / d) * 100) : null;
  const rag = (actual, bench) => {
    if (actual === null) return 'grey';
    if (actual >= bench * 100)                             return 'green';
    if (actual >= bench * 100 * benchmarks.flagThreshold)  return 'amber';
    return 'red';
  };
  return [
    { stage: 'Response',     conv: pct(totals.Responses, totals.Outreach),  benchmarked: true, rag: rag(pct(totals.Responses, totals.Outreach),  benchmarks.outreachConversion) },
    { stage: 'IV1 Conv.',    conv: pct(totals.Interview1, totals.Submitted), benchmarked: true, rag: rag(pct(totals.Interview1, totals.Submitted), benchmarks.submissionConversion) },
    { stage: 'IV→Offer',     conv: pct(totals.Offers, totals.Interview1),   benchmarked: true, rag: rag(pct(totals.Offers, totals.Interview1),   benchmarks.interviewToOffer) },
    { stage: 'Offer Success',conv: pct(totals.Hires, totals.Offers),        benchmarked: true, rag: rag(pct(totals.Hires, totals.Offers),        benchmarks.offerSuccess) },
  ];
}

// ── Phase C — People Scorecards ───────────────────────────────────────

// N-309 (S-6): mean time to hire in days over getHistoricalPlacements() rows —
// daysOpen(openDate, placementDate), the same day count TTF uses (BST-safe,
// no raw ms). Rows missing either date (a not-opened headcount) are skipped;
// negative values dropped, as TTF does. Unrounded; null when nothing counts.
// The one copy — Scorecards, Placement Analytics (summary + breakdown) and
// mobile analytics all call it.
function avgTimeToHireDays(rows) {
  const vals = (rows || [])
    .filter(r => r && r.openDate && r.placementDate)
    .map(r => daysOpen(r.openDate, r.placementDate))
    .filter(t => t !== null && t >= 0);
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}

// ── Dashboard hire KPIs (N-310 / HC-4b) ──────────────────────────────
// Rows are hireRowsWithTargets() (headcount.js): one per placement, i.e. per
// filled headcount. All maths on local days (spDateIn), never ms.

// S-3: % of hires whose Offer Accepted day is on or before their headcount
// TargetHireDate. Hires with no target are excluded; null when none count.
function hiredOnTimePct(rows) {
  const dated = (rows || []).filter(r => r && r.targetDate && r.placementDate &&
    spDateIn(r.targetDate) && spDateIn(r.placementDate));
  if (!dated.length) return null;
  const onTime = dated.filter(r => spDateIn(r.placementDate) <= spDateIn(r.targetDate)).length;
  return Math.round(onTime / dated.length * 100);
}

// S-4 / S-5: hire KPIs for the hires whose Offer Accepted day falls in
// [fromDay, toDay] ('YYYY-MM-DD', inclusive). count includes not-opened
// headcount (a hire is a hire); avgDays excludes them (D-5).
function hireKpis(rows, fromDay, toDay) {
  const inRange = (rows || []).filter(r => {
    const d = r && r.placementDate ? spDateIn(r.placementDate) : null;
    return !!d && d >= fromDay && d <= toDay;
  });
  const avg = avgTimeToHireDays(inRange);
  return {
    count:     inRange.length,
    avgDays:   avg === null ? null : Math.round(avg),
    onTimePct: hiredOnTimePct(inRange),
  };
}

// S-6 / N-309 S-8: mean days open over OPEN, dated headcount on the given
// (already open) pipelines — the one rule for the Project KPI "Avg Days Open"
// and Snapshots AvgDaysOpen. headcount null → legacy mean over Roles.OpenDate.
function avgOpenHeadcountDays(openRoles, headcount, fillMap) {
  let openDates;
  if (headcount) {
        openDates = openDatedHeadcount(openRoles, headcount, fillMap).map(hc => hc.OpenDate);
  } else {
    openDates = (openRoles || []).filter(r => r.OpenDate).map(r => r.OpenDate);
  }
  return openDates.length
    ? Math.round(openDates.reduce((s, d) => s + daysOpen(d), 0) / openDates.length)
    : null;
}

// N-311 (S-2): the open, DATED headcount rows on the given (already open)
// pipelines — unfilled, not cancelled, with an Open Date. A headcount with no
// Open Date is planned, not active. The one row set behind both the Avg Days
// Open tile (avgOpenHeadcountDays) and the Open Headcount tile
// (openHeadcountCount), so the two cannot drift. Not the "x" of x/y (D-5),
// which counts undated headcount as open.
function openDatedHeadcount(openRoles, headcount, fillMap) {
  const openIds = new Set((openRoles || []).map(r => String(r.id)));
  return (headcount || []).filter(hc => hc && hc.OpenDate && openIds.has(String(hc.RoleID)) &&
    classifyHeadcount(hc, fillMap) === 'open');
}

// N-311 (S-2): "Open Headcount" KPI. null (headcount read failed) → the tile
// shows "—"; [] → 0.
function openHeadcountCount(openRoles, headcount, fillMap) {
  if (headcount === null || headcount === undefined) return null;
  return openDatedHeadcount(openRoles, headcount, fillMap).length;
}

// S-8: Actual Spend vs Budget, paired per placement. Each placement whose
// role has Budget > 0 AND whose SalaryAgreed > 0 adds the per-head budget
// (D-4) and its salary, in the role's currency; anything else is left out of
// BOTH sides and counted in `excluded`. rows in first-appearance order.
function budgetVsSpendByCurrency(roles, placements) {
  const roleById = new Map((roles || []).filter(Boolean).map(r => [String(r.id), r]));
  const byCcy = new Map();
  let excluded = 0;
  (placements || []).forEach(p => {
    if (!p) return;
    const rid    = (p.RoleIDLookupId === null || p.RoleIDLookupId === undefined || p.RoleIDLookupId === '') ? p.RoleID : p.RoleIDLookupId;
    const role   = roleById.get(String(rid));
    const budget = role ? parseFloat(role.Budget) || 0 : 0;
    const salary = parseFloat(p.SalaryAgreed) || 0;
    if (!(budget > 0) || !(salary > 0)) { excluded++; return; }
    const ccy = CONFIG.COUNTRY_CURRENCY[role.Location] || 'GBP';
    if (!byCcy.has(ccy)) byCcy.set(ccy, { ccy, budget: 0, spend: 0, hires: 0 });
    const row = byCcy.get(ccy);
    row.budget += budget; row.spend += salary; row.hires++;
  });
  return { rows: Array.from(byCcy.values()), excluded };
}

function computeVelocityScore(tpEmail, activity, placements, benchmarks) {
  return {
    tpEmail,
    window: '13 weeks',
    metrics: computeFunnelScorecard(activity, placements, benchmarks),
  };
}

// N-336: the scorecard metric rows for any owner — a TP (computeVelocityScore,
// People Scorecards) or a project (buildProjectScorecards, Command Centre).
// `activity` = WeeklyActivity rows already cut to the window; `placements` =
// getHistoricalPlacements() rows already cut to the window.
function computeFunnelScorecard(activity, placements, benchmarks) {
  const pct = (n, d) => d > 0 ? Math.round((n / d) * 100) : null;
  const rag = (actual, bench, invert = false) => {
    if (actual === null) return 'grey';
    if (!invert) {
      if (actual >= bench * 100)                              return 'green';
      if (actual >= bench * 100 * benchmarks.flagThreshold)  return 'amber';
      return 'red';
    } else {
      if (actual <= bench)                                    return 'green';
      if (actual <= bench / benchmarks.flagThreshold)        return 'amber';
      return 'red';
    }
  };

  const out  = sumField(activity, 'Outreach');
  const resp = sumField(activity, 'Responses');
  const sub  = sumField(activity, 'Submitted');
  const iv1  = sumField(activity, 'Interview1');
  const off  = sumField(activity, 'Offers');
  // N-342: `hir` (Weekly Activity, self-reported) feeds Offer success ONLY —
  // the same rule as the dashboards since N-310. The Hires row below counts
  // placements, so it agrees with the Placements table.
  const hir  = sumField(activity, 'Hires');

  // N-309: one row per filled headcount — a TP's own fills (D-7), or (N-336)
  // the fills on a project's pipelines. N-342: the Hires row is that row count.
  const hires   = (placements || []).length;
  const avgDays = avgTimeToHireDays(placements);
  const avgTTF  = avgDays === null ? null : Math.round(avgDays);

  return [
      { label: 'Outreach conversion',   value: pct(resp, out), unit: '%',     rag: rag(pct(resp, out),  benchmarks.outreachConversion) },
      { label: 'Submission conversion', value: pct(iv1, sub),  unit: '%',     rag: rag(pct(iv1, sub),   benchmarks.submissionConversion) },
      { label: 'Interview-to-offer',    value: iv1 > 0 && off > 0 ? +(iv1 / off).toFixed(1) : null, unit: ':1', rag: iv1 > 0 && off > 0 ? (iv1 / off <= 7 ? 'green' : iv1 / off <= 10 ? 'amber' : 'red') : 'grey' },
      { label: 'Offer success',         value: pct(hir, off),  unit: '%',     rag: rag(pct(hir, off),   benchmarks.offerSuccess) },
      { label: 'Hires',                 value: hires,          unit: 'hires', rag: 'grey', informational: true },
      { label: 'Avg time to hire',      value: avgTTF,         unit: 'days',  rag: rag(avgTTF,          benchmarks.timeToHireDays, true) },
  ];
}

// ── Phase D — Learned funnel benchmarks (N-270) ───────────────────────
// Beta-binomial conversion rates learned from WeeklyActivity. Each level's
// rate is shrunk toward its parent's with
// CONFIG.LEARNED_BENCHMARKS.priorStrength pseudo-trials:
//   company → function → function × location (or location alone)
// and the company level shrinks toward CONFIG.ANALYTICS_BENCHMARKS (the
// prior). The result never drops below target × floorFraction, so a market
// that is weak everywhere still reads red. `opts.exclude` removes whatever
// is being judged from EVERY level (leave-self-out) — a role group is never
// benchmarked against itself. Returns an ANALYTICS_BENCHMARKS-shaped object
// plus `meta`, so it drops into computeRoleFunnel / computeVelocityScore
// unchanged. Weekly counts are not cohorts, so each observation's numerator
// is clamped to its denominator (N-271 flags those rows; here they're only
// kept from pushing a rate past 1).

// ORDER MUST MATCH computeRoleFunnel's stages — it keeps its own inline
// mapping (its tests deep-equal the full return). Asserted in tests.
const LEARNED_RATES = [
  { key: 'outreachConversion',   num: 'Responses',  den: 'Outreach'   },
  { key: 'submissionConversion', num: 'Interview1', den: 'Submitted'  },
  { key: 'interviewToOffer',     num: 'Offers',     den: 'Interview1' },
  { key: 'offerSuccess',         num: 'Hires',      den: 'Offers'     },
];
// Scorecard metric label → benchmark key. Only the rows computeVelocityScore
// judges against a benchmark; Interview-to-offer uses its own fixed ratio.
const SCORECARD_BENCHMARK_KEYS = {
  'Outreach conversion':   'outreachConversion',
  'Submission conversion': 'submissionConversion',
  'Offer success':         'offerSuccess',
};
const _FUNNEL_COUNT_FIELDS = ['Outreach', 'Responses', 'Submitted', 'Interview1', 'Offers', 'Hires'];

// Map String(id) → { fn, loc }. Adapts the two role shapes:
// getAllRoles() ('Department', 'Location') and getHistoricalPlacements()
// ('functionArea', 'country' — one row per fill, keyed by PIPELINE id, so a
// pipeline with several fills is one entry; N-309). The roles passed ARE the
// learning population.
function funnelRoleIndex(roles, fnKey, locKey) {
  const index = new Map();
  (roles || []).forEach(r => {
    if (r && r.id != null) index.set(String(r.id), { fn: r[fnKey] || '', loc: r[locKey] || '' });
  });
  return index;
}

// N-277 (N-272 D4): learning population for Placement Analytics =
// `historical` (getHistoricalPlacements(), shape functionArea/country) plus
// every role in CONFIG.FUNNEL_LEARNING_EXTRA_STAGES (Cancelled) from
// `allRoles` (shape Department/Location). N-309 (D-8): `historical` is now
// every pipeline with ≥1 fill in the window, still-open ones included — so a
// partly-filled pipeline's activity is learning too. A cancelled role's
// completed stage progress is valid learning — cancellation is the client's
// decision. Pipelines with no fill that are open/Backlog/On-hold are NOT
// added (unfinished funnels would bias benchmarks green). The roles being
// JUDGED on the page are the `historical` ones; only this index widens. A
// historical entry wins on a duplicate id.
function funnelLearningIndex(historical, allRoles) {
  const index = funnelRoleIndex(historical, 'functionArea', 'country');
  (allRoles || []).forEach(r => {
    if (!r || r.id == null) return;
    if (!CONFIG.FUNNEL_LEARNING_EXTRA_STAGES.includes(r.Stage)) return;
    const id = String(r.id);
    if (!index.has(id)) index.set(id, { fn: r.Department || '', loc: r.Location || '' });
  });
  return index;
}

// WeeklyActivity rows → one observation per (role, TP), counts summed.
// Rows whose role isn't in roleIndex are dropped.
function buildFunnelObservations(activity, roleIndex) {
  const byKey = new Map();
  (activity || []).forEach(a => {
    const roleId = String(a.RoleIDLookupId || a.RoleID || '');
    const role   = roleIndex.get(roleId);
    if (!role) return;
    const tp  = a.TalentPartner || '';
    const key = roleId + '|' + tp;
    let o = byKey.get(key);
    if (!o) {
      o = { roleId, tp, fn: role.fn, loc: role.loc, c: {} };
      _FUNNEL_COUNT_FIELDS.forEach(f => { o.c[f] = 0; });
      byKey.set(key, o);
    }
    _FUNNEL_COUNT_FIELDS.forEach(f => { o.c[f] += Math.max(Number(a[f]) || 0, 0); });
  });
  return [...byKey.values()];
}

// Falsy fn / loc = no filter on that dimension (as computeTTFPrediction).
function learnFunnelBenchmarks(obs, fn, loc, opts = {}) {
  const prior   = opts.prior   || CONFIG.ANALYTICS_BENCHMARKS;
  const cfg     = opts.cfg     || CONFIG.LEARNED_BENCHMARKS;
  const exclude = opts.exclude || (() => false);
  const pool    = (obs || []).filter(o => !exclude(o));

  const levels = [{ basis: 'all', match: () => true }];
  if (fn)  levels.push({ basis: 'function', match: o => o.fn === fn });
  if (loc) levels.push(fn
    ? { basis: 'function+location', match: o => o.fn === fn && o.loc === loc }
    : { basis: 'location',          match: o => o.loc === loc });

  const out = { ...prior, meta: {} };
  LEARNED_RATES.forEach(({ key, num, den }) => {
    const mu0   = prior[key];
    const kappa = cfg.priorStrength[key];
    let mu = mu0, n = 0;
    levels.forEach(level => {
      let k = 0;
      n = 0;
      pool.forEach(o => {
        if (!level.match(o)) return;
        k += Math.min(o.c[num], o.c[den]);
        n += o.c[den];
      });
      mu = (k + kappa * mu) / (n + kappa);  // empty level → parent's rate
    });
    const floor   = mu0 * cfg.floorFraction;
    const floored = mu < floor;
    const value   = floored ? floor : mu;
    out[key] = value;
    out.meta[key] = {
      value, prior: mu0, n, basis: levels[levels.length - 1].basis,
      floored, fn: fn || null, loc: loc || null,
    };
  });
  return out;
}

// Scorecards: a TP works across several function × location cells. Each
// rate's benchmark is the average of the cells' learned rates, weighted by
// the TP's own denominator for that rate in each cell (weightObs = the TP's
// observations). No volume on a rate → the company-level learned rate.
function learnFunnelBenchmarksMix(obs, weightObs, opts = {}) {
  const prior = opts.prior || CONFIG.ANALYTICS_BENCHMARKS;
  const cells = new Map();
  (weightObs || []).forEach(w => {
    const key = w.fn + '|' + w.loc;
    let cell = cells.get(key);
    if (!cell) {
      cell = { fn: w.fn, loc: w.loc, w: {} };
      LEARNED_RATES.forEach(r => { cell.w[r.key] = 0; });
      cells.set(key, cell);
    }
    LEARNED_RATES.forEach(r => { cell.w[r.key] += w.c[r.den]; });
  });
  const learned = [...cells.values()].map(cell => ({
    ...cell, b: learnFunnelBenchmarks(obs, cell.fn || null, cell.loc || null, opts),
  }));

  let company = null;
  const out = { ...prior, meta: {} };
  LEARNED_RATES.forEach(({ key }) => {
    const used   = learned.filter(c => c.w[key] > 0);
    const totalW = used.reduce((s, c) => s + c.w[key], 0);
    if (!totalW) {
      company = company || learnFunnelBenchmarks(obs, null, null, opts);
      out[key] = company[key];
      out.meta[key] = { ...company.meta[key] };
      return;
    }
    const value = used.reduce((s, c) => s + c.w[key] * c.b[key], 0) / totalW;
    out[key] = value;
    out.meta[key] = {
      value, prior: prior[key], n: used.reduce((s, c) => s + c.b.meta[key].n, 0),
      basis: 'mix', cells: used.length, floored: used.every(c => c.b.meta[key].floored),
      fn: null, loc: null,
    };
  });
  return out;
}

// Plain-text tooltip — callers escape it for title="". A benchmarks object
// without `meta` (plain CONFIG) reads as the company target. `mixOwner`
// (N-336) names whose mix a 'mix' benchmark is weighted by.
function learnedBenchmarkTip(benchmarks, key, mixOwner = 'this TP works in') {
  const pctText = x => `${Math.round(x * 100)}%`;
  const b = benchmarks || {};
  const m = b.meta && b.meta[key];
  if (!m) return `Benchmark ${pctText(b[key])} · company target`;
  const nText  = Number(m.n).toLocaleString('en-GB');
  const target = `${pctText(m.prior)} target`;
  let tip;
  if (m.basis === 'mix') {
    tip = `Benchmark ${pctText(m.value)} · weighted across ${m.cells} function × location mix${m.cells !== 1 ? 'es' : ''} ${mixOwner} (${m.n > 0 ? `n=${nText}` : 'no direct peers yet'})`;
  } else {
    const where = m.basis === 'function+location' ? `${m.fn} × ${m.loc}`
      : m.basis === 'function' ? m.fn
      : m.basis === 'location' ? m.loc
      : 'company-wide';
    tip = m.n > 0
      ? `Benchmark ${pctText(m.value)} · learned from ${where} peers (n=${nText}), shrunk toward ${target}`
      : `Benchmark ${pctText(m.value)} · no ${where} peers yet, so taken from the wider pool, shrunk toward ${target}`;
  }
  if (m.floored) tip += ` · floored at ${pctText(m.value)} (${pctText(m.value / m.prior)} of ${target})`;
  return tip;
}

// N-336: scorecard metric rows + `tip` (learned-benchmark tooltip, plain text)
// on the rows judged against a learned benchmark. New objects; inputs never
// mutated. No `bench` → rows copied without tips.
// N-453: `basisNote` (optional) is appended to each tip as ' · <note>' — My Momentum passes '52-week norm' because
// its benchmark is the same 52-week pool for every period. Command Centre / mobile pass nothing, so their tips are unchanged.
function scorecardMetricTips(metrics, bench, mixOwner, basisNote) {
  return (metrics || []).map(m => {
    const key = bench && SCORECARD_BENCHMARK_KEYS[m.label];
    if (!key) return { ...m };
    const tip = learnedBenchmarkTip(bench, key, mixOwner);
    return { ...m, tip: basisNote ? tip + ' · ' + basisNote : tip };
  });
}

// ── WeeklyActivity anomalies (N-271 / DS-3) ──────────────────────────
// Pure detection for Admin > Data Health. Three checks over WeeklyActivity —
// impossible funnels, open roles with no recent activity, and spikes against a
// TP's own median. Read-only: nothing here writes or corrects a row. Thresholds
// are all CONFIG.WEEKLY_ANOMALIES, injectable as the trailing `cfg` for tests.

// WeekEndingDate → { week, offSunday }. `week` is the Sunday on/after the
// stored day (a non-Sunday row is bucketed forward, as getWeekEnding() does);
// null when the row has no usable date. spDateIn, never a Date (F-12).
function _anomalyWeekKey(a) {
  const day = a && a.WeekEndingDate ? spDateIn(a.WeekEndingDate) : null;
  const week = day ? sundayOnOrAfterISO(day) : null;
  return week ? { week, offSunday: week !== day } : null;
}

// Same role-key resolution as buildFunnelObservations.
function _anomalyRoleKey(a) {
  return String((a && (a.RoleIDLookupId || a.RoleID)) || '');
}

// The most recent week-ending Sunday that is fully in the past. The current
// week is never judged: Wed 30 Sep 2026 → 27 Sep; Sun 4 Oct 2026 → 27 Sep.
function _anomalyLastComplete(today) {
  return addDaysISO(getWeekEnding(today), -7);
}

// Cumulative per role, any stage: later total > earlier total (strict) for a
// configured pair. → [{ roleId, roleTitle, stage, tp, breaches:
// [{ later, earlier, laterTotal, earlierTotal }] }], biggest excess first.
function findImpossibleFunnels(roles, activity, cfg = CONFIG.WEEKLY_ANOMALIES) {
  const byRole = new Map((roles || []).map(r => [String(r.id), r]));
  const fields = [...new Set(cfg.funnelPairs.flatMap(p => [p.later, p.earlier]))];
  const totals = {};
  (activity || []).forEach(a => {
    const k = _anomalyRoleKey(a);
    if (!byRole.has(k)) return;
    const t = totals[k] || (totals[k] = {});
    fields.forEach(f => { t[f] = (t[f] || 0) + (Number(a[f]) || 0); });
  });
  const out = [];
  Object.keys(totals).forEach(k => {
    const t = totals[k];
    const breaches = cfg.funnelPairs
      .filter(p => t[p.later] > t[p.earlier])
      .map(p => ({ later: p.later, earlier: p.earlier, laterTotal: t[p.later], earlierTotal: t[p.earlier] }));
    if (!breaches.length) return;
    const r = byRole.get(k);
    out.push({ roleId: k, roleTitle: r.RoleTitle || '', stage: r.Stage || '', tp: r.TalentPartner || '', breaches });
  });
  const excess = e => Math.max(...e.breaches.map(b => b.laterTotal - b.earlierTotal));
  return out.sort((a, b) => excess(b) - excess(a) || a.roleTitle.localeCompare(b.roleTitle));
}

// Open roles (TTF_CENSORED_STAGES — open and expected to log activity) with no
// dated WeeklyActivity row in the current (in-progress) week or the previous
// cfg.noActivity.recentWeeks - 1 weeks: 2 = this week + last week. A role is
// judged only once it has been open for the whole window (firstFull <=
// recentFrom; with 2 weeks that is one full week after it opened). Any row is
// an entry — TP, stage and values are irrelevant, an all-zero row counts — but
// an undated row cannot be placed in a week, so it does not.
// → [{ roleId, roleTitle, stage, tp, lastEntryWeek }] (null = no dated row at
// all), oldest last entry first, null first.
function findRolesWithNoActivity(roles, activity, today = new Date(), cfg = CONFIG.WEEKLY_ANOMALIES) {
  const currentWeek = addDaysISO(_anomalyLastComplete(today), 7);
  const recentFrom = addDaysISO(currentWeek, -7 * (cfg.noActivity.recentWeeks - 1));
  const lastEntry = {};
  (activity || []).forEach(a => {
    const w = _anomalyWeekKey(a);
    if (!w) return;
    const k = _anomalyRoleKey(a);
    if (!lastEntry[k] || w.week > lastEntry[k]) lastEntry[k] = w.week;
  });
  const out = [];
  (roles || []).forEach(r => {
    if (!TTF_CENSORED_STAGES.includes(r.Stage)) return;
    const openSunday = r.OpenDate ? sundayOnOrAfterISO(spDateIn(r.OpenDate) || '') : null;
    if (!openSunday || addDaysISO(openSunday, 7) > recentFrom) return;
    const last = lastEntry[String(r.id)] || null;
    if (last && last >= recentFrom) return;
    out.push({ roleId: String(r.id), roleTitle: r.RoleTitle || '', stage: r.Stage || '', tp: r.TalentPartner || '', lastEntryWeek: last });
  });
  return out.sort((a, b) =>
    String(a.lastEntryWeek || '').localeCompare(String(b.lastEntryWeek || ''))
    || a.roleTitle.localeCompare(b.roleTitle));
}

// False when there are rows but none carries a role key — the signature of a
// projected (e.g. id-only) fetch. Such a result must fail the check loudly and
// not be read as "no anomalies" (N-271: the delta store once handed back
// id-only rows and every table came out empty).
function weeklyActivityRowsUsable(activity) {
  const rows = activity || [];
  return !rows.length || rows.some(a => _anomalyRoleKey(a) !== '');
}

// Per TP per week, summed across all their roles: a field whose value is
// > multiplier x the median of the TP's previous baselineWeeks calendar weeks
// that have rows (at least minBaselineWeeks of them) and >= minValue. Only the
// last reportWeeks completed weeks are reported. → [{ tp, weekEnding, field,
// value, median, baselineWeeks }], newest week first.
function findActivitySpikes(activity, today = new Date(), cfg = CONFIG.WEEKLY_ANOMALIES) {
  const S = cfg.spikes;
  const lastComplete = _anomalyLastComplete(today);
  const reportFrom = addDaysISO(lastComplete, -7 * (S.reportWeeks - 1));
  const tpWeek = {};
  (activity || []).forEach(a => {
    const w = _anomalyWeekKey(a);
    const tp = tpList(a && a.TalentPartner).join(';');
    if (!w || !tp) return;
    const wk = (tpWeek[tp] || (tpWeek[tp] = {}))[w.week] || (tpWeek[tp][w.week] = {});
    S.fields.forEach(f => { wk[f] = (wk[f] || 0) + (Number(a[f]) || 0); });
  });
  const out = [];
  Object.keys(tpWeek).forEach(tp => {
    const weeks = tpWeek[tp];
    Object.keys(weeks).forEach(w => {
      if (w < reportFrom || w > lastComplete) return;
      S.fields.forEach(f => {
        const base = [];
        for (let i = 1; i <= S.baselineWeeks; i++) {
          const bw = weeks[addDaysISO(w, -7 * i)];
          if (bw) base.push(bw[f] || 0);
        }
        if (base.length < S.minBaselineWeeks) return;
        const median = medianOf(base);
        const value = weeks[w][f] || 0;
        if (value > S.multiplier * median && value >= S.minValue) {
          out.push({ tp, weekEnding: w, field: f, value, median, baselineWeeks: base.length });
        }
      });
    });
  });
  const ratio = e => (e.median > 0 ? e.value / e.median : Infinity);
  return out.sort((a, b) =>
    b.weekEnding.localeCompare(a.weekEnding)
    || (ratio(b) === ratio(a) ? 0 : ratio(b) > ratio(a) ? 1 : -1)
    || a.tp.localeCompare(b.tp) || a.field.localeCompare(b.field));
}

// The one entry point os-admin.js calls. `meta` counts what the checks had to
// set aside: orphanRows (role no longer in `roles` — skipped everywhere);
// then, for rows with a known role: offSundayRows (bucketed to the next
// Sunday), undatedRows (in funnel totals, out of the week checks), noTpRows
// (out of spikes).
function detectWeeklyActivityAnomalies(roles, activity, today = new Date(), cfg = CONFIG.WEEKLY_ANOMALIES) {
  const known = new Set((roles || []).map(r => String(r.id)));
  const meta = { lastComplete: _anomalyLastComplete(today), rowsScanned: (activity || []).length,
    orphanRows: 0, offSundayRows: 0, undatedRows: 0, noTpRows: 0 };
  (activity || []).forEach(a => {
    if (!known.has(_anomalyRoleKey(a))) { meta.orphanRows++; return; }
    const w = _anomalyWeekKey(a);
    if (!w) meta.undatedRows++;
    else if (w.offSunday) meta.offSundayRows++;
    if (!tpList(a && a.TalentPartner).length) meta.noTpRows++;
  });
  return {
    impossibleFunnels: findImpossibleFunnels(roles, activity, cfg),
    noActivity:        findRolesWithNoActivity(roles, activity, today, cfg),
    spikes:            findActivitySpikes(activity, today, cfg),
    meta,
  };
}

// ── Impossible-funnel acknowledgements (N-273) ───────────────────────
// PURE. A stable text signature of a flag's breaches, in the order
// findImpossibleFunnels emits them (CONFIG.WEEKLY_ANOMALIES.funnelPairs
// order): 'Responses:12>Outreach:10;Offers:3>Interview1:2'. An acknowledgement
// matches a flag only when the role AND this signature both match, so any
// change in the totals — or in which pairs are breached — brings the flag back.
function anomalyFunnelSignature(flag) {
  return ((flag && flag.breaches) || [])
    .map(b => `${b.later}:${b.laterTotal}>${b.earlier}:${b.earlierTotal}`)
    .join(';');
}

// PURE. Split funnel flags by the active acknowledgements read from AnomalyAcks.
//   open         — flags with no matching acknowledgement (input order kept)
//   acknowledged — [{ flag, signature, acks: [row…] }] — role + signature match
//   reappeared   — roleIds of OPEN flags whose role has an active ack at a
//                  different signature (acknowledged earlier, totals changed)
// Rows that are not active, not CheckType 'funnel', or belong to a role with no
// current flag are ignored. Two active rows for the same role + signature (a
// double-click, two admins) are one acknowledgement holding both rows.
function partitionAcknowledgedFunnels(flags, acks) {
  const active = (acks || []).filter(a => a && a.CheckType === 'funnel' && a.Status === 'active');
  const open = [], acknowledged = [], reappeared = [];
  (flags || []).forEach(f => {
    const mine = active.filter(a => String(a.SubjectKey) === String(f.roleId));
    const signature = anomalyFunnelSignature(f);
    const matching = mine.filter(a => a.Signature === signature);
    if (matching.length) {
      acknowledged.push({ flag: f, signature, acks: matching });
    } else {
      open.push(f);
      if (mine.length) reappeared.push(String(f.roleId));
    }
  });
  return { open, acknowledged, reappeared };
}

// PURE. The eight AnomalyAcks columns for one acknowledgement. The note is
// trimmed and capped at cfg.acknowledge.noteMaxChars; the email is lower-cased;
// nowIso is an instant (ISO 8601 text — the column is text, not a Date).
function buildAnomalyAckFields({ checkType, subjectKey, signature, note }, email, nowIso, cfg = CONFIG.WEEKLY_ANOMALIES) {
  return {
    Title:          `${checkType} · ${subjectKey}`,
    CheckType:      checkType,
    SubjectKey:     String(subjectKey),
    Signature:      signature,
    Note:           String(note || '').trim().slice(0, cfg.acknowledge.noteMaxChars),
    AcknowledgedBy: String(email || '').toLowerCase(),
    AcknowledgedAt: nowIso,
    Status:         'active',
  };
}


// ── Role flag helpers (shared by cc-pages.js, buildScorecardCards,
//    the mobile Team screen (team-logic.js), index.html and computeSnapshotMetrics) ──
// Snapshots contract list (read by computeSnapshotMetrics; no flow mirrors it any more, N-086.1) — values deliberately
// left as-is (N-305): 'Placed' is legacy/dead; 'Closed' is live since N-306
// and 'Hired' is kept as its pre-migration value — harmless, because the
// pinned assertion intersects with ROLE_STAGES. Over real stage values
// (CONFIG.ROLE_STAGES) it equals the
// complement of utils.js:isOpenPipelineStage() — pinned by assertion — so
// dashboards and Snapshots agree on "open". The one documented exception in
// tests/lint-stage-arrays.js (STAGE_ARRAY_ALLOW).
const ACTIVE_STAGES = ['Placed', 'Closed', 'Hired', 'Backlog', 'Cancelled', 'On-hold'];
// Stages that block linking a live role to a Hiring Plan row. Narrower than
// ACTIVE_STAGES: a Backlog role is dormant for velocity metrics but is exactly
// what a plan row tracks, so it stays linkable. Derived — not a second list.
const PLAN_LINKABLE_EXCLUDED_STAGES = ACTIVE_STAGES.filter(s => s !== 'Backlog');

// N-274 (N-272 D1): the at-risk flag measures time in the CURRENT stage, not
// role age. Per-stage budgets (days) = CONFIG.ROLE_FLAG.stageWeights scaled to
// ANALYTICS_BENCHMARKS.timeToHireDays, ordered by CONFIG.ROLE_STAGES (the old
// 4-stage STAGE_ORDER subset is gone). cumulative[S] = the days open by which
// a role on pace has left stage S. weight × target ÷ total keeps whole-number
// budgets exact (no float drift at the > comparison).
function roleStageBudgets(cfg = CONFIG.ROLE_FLAG, target = CONFIG.ANALYTICS_BENCHMARKS.timeToHireDays) {
  const weights = cfg.stageWeights;
  Object.keys(weights).forEach(s => {
    if (!CONFIG.ROLE_STAGES.includes(s)) throw new Error(`ROLE_FLAG.stageWeights: unknown stage "${s}"`);
  });
  const stages = CONFIG.ROLE_STAGES.filter(s => s in weights);
  const total  = stages.reduce((n, s) => n + weights[s], 0);
  const budget = {}, cumulative = {};
  let run = 0;
  stages.forEach(s => {
    budget[s] = weights[s] * target / total;
    run += budget[s];
    cumulative[s] = run;
  });
  return { budget, cumulative };
}
const ROLE_STAGE_BUDGETS = roleStageBudgets();

// RoleHistory Stage rows → { [roleId]: rows, oldest first }. Build once per
// page load from getRoleStageHistory() and pass it to isRoleFlagged /
// roleFlagReasons / tallyRoleFlags.
function groupStageHistoryByRole(rows) {
  const byRole = {};
  (rows || []).forEach(h => {
    if (!h || (h.Field && h.Field !== 'Stage')) return;
    const k = String(h.RoleIDLookupId);
    (byRole[k] = byRole[k] || []).push(h);
  });
  Object.values(byRole).forEach(a => a.sort((x, y) => new Date(x.ChangedAt) - new Date(y.ChangedAt)));
  return byRole;
}

// ── Scorecard periods (N-453 / MM-3) ──────────────────────────────────
// The period toggle on My Scorecard / Team Scorecards: rolling quarter, calendar year to date, all time. The list
// lives in CONFIG.MY_MOMENTUM.SCORECARD.PERIODS. Pure.
//   scorecardPeriod(key, today) → { key, label, windowLabel, fromDay }
//     quarter → weeksAgoDay(13) (what People Scorecards always cut at)
//     ytd     → 1 January of the local year, built from local getters (never toISOString)
//     all     → fromDay null: no window
//   An unknown or missing key falls back to DEFAULT_PERIOD.
function scorecardPeriod(key, today = new Date()) {
  const cfg = CONFIG.MY_MOMENTUM.SCORECARD;
  const p = cfg.PERIODS.find(x => x.key === key) || cfg.PERIODS.find(x => x.key === cfg.DEFAULT_PERIOD);
  let fromDay = null;
  if (p.key === 'ytd') fromDay = String(today.getFullYear()).padStart(4, '0') + '-01-01';
  else if (p.weeks) fromDay = weeksAgoDay(p.weeks, today);
  return { key: p.key, label: p.label, windowLabel: p.windowLabel, fromDay };
}

// How many weeks the default (not all-time) scorecard read must reach back: the 52-week benchmark pool AND 1 January
// (on 31 December of a leap year that is 365 days back, one day beyond a plain 52 weeks). The page and
// resolveScorecardNav() (api.js) both call this, so they ask for the same rows and the second is a cache hit.
function scorecardFetchWeeks(today = new Date()) {
  const y = today.getFullYear();
  const sinceJan1 = Math.round((Date.UTC(y, today.getMonth(), today.getDate()) - Date.UTC(y, 0, 1)) / 86400000);
  return Math.max(CONFIG.MY_MOMENTUM.SCORECARD.BENCHMARK_WEEKS, Math.ceil(sinceJan1 / 7) + 1);
}

// One card per person who has activity in the period — the card-building core People Scorecards ran, lifted here
// so My Scorecard and Team Scorecards share it (N-453). Pure.
//   people  [{ email, name }]
//   data    { activity, placements, allRoles, allProjects, stageHistory, openSince }
//           activity = every WeeklyActivity row loaded; placements = every getHistoricalPlacements() row loaded
//   period  scorecardPeriod() result
// Steps, in the order the old page ran them:
//   1 learning pool = the last BENCHMARK_WEEKS of activity, client projects only (N-333) — the SAME pool for every
//     period, so a RAG colour means the same thing in the quarter, year-to-date and all-time views
//   2 per person: their rows in the period (TalentPartner trimmed + case-insensitive); none → no card, counted in
//     `omitted` (Readme N-342 note); leave-self-out mix benchmark; velocity score on their period placements
//   3 role health is TODAY's: their open roles against the last 13 weeks, whatever the period
// Returns { cards: [{ email, name, scorecard, roleHealth, bench }], omitted } in the order of `people`.
function buildScorecardCards({ people, data, period, today = new Date() } = {}) {
  const d = data || {};
  const per = period || scorecardPeriod(undefined, today);
  const activity = d.activity || [];
  const allRoles = d.allRoles || [];
  const roleIndex = funnelRoleIndex(allRoles, 'Department', 'Location');
  const { activity: clientPool } = excludeInternalProjectData(
    { activity: activitySinceWeeks(activity, CONFIG.MY_MOMENTUM.SCORECARD.BENCHMARK_WEEKS, today) },
    { projects: d.allProjects, roles: allRoles });
  const benchObs         = buildFunnelObservations(clientPool, roleIndex);
  const periodRows       = activitySinceDay(activity, per.fromDay);
  const periodPlacements = placementsSinceDay(d.placements, per.fromDay);
  const healthRows       = activitySinceWeeks(activity, 13, today);
  const cards = [];
  let omitted = 0;
  (people || []).forEach(p => {
    const key = scorecardEmailKey(p && p.email);
    const own = key ? periodRows.filter(a => scorecardEmailKey(a.TalentPartner) === key) : [];
    if (!own.length) { omitted++; return; }
    const placements = periodPlacements.filter(r => tpMatches(r.tpEmail, key));
    const bench      = learnFunnelBenchmarksMix(benchObs, buildFunnelObservations(own, roleIndex), { exclude: o => scorecardEmailKey(o.tp) === key });
    const scorecard  = computeVelocityScore(key, own, placements, bench);
    const openRoles  = scorecardOpenRoles(allRoles, key);
    // N-274: { total, flagged, stuck, conversion, behind } — counts only, no RAG for a quarter of time-in-stage data.
    const roleHealth = tallyRoleFlags(openRoles, healthRows, d.stageHistory, today, { openSince: d.openSince });
    cards.push({ email: key, name: (p && p.name) || key, scorecard, roleHealth, bench });
  });
  return { cards, omitted };
}

// N-454: the open roles a scorecard's role-health rows count — the person's pipelines that are not in a closed stage.
// One copy, shared by the card (buildScorecardCards) and the drill-down (listScorecardRoles), so the two always agree.
function scorecardOpenRoles(allRoles, key) {
  return (allRoles || []).filter(r => r && !ACTIVE_STAGES.includes(r.Stage) && tpMatches(r.TalentPartner, key));
}

// N-454: String(project id) -> customer name, for the drill-down and hires tables. A role names its project in
// ProjectIDLookupId (or ProjectID); '' when it cannot be resolved.
function scorecardProjectNameOf(role, allProjects) {
  const byId = new Map((allProjects || []).filter(Boolean).map(p => [String(p.id), p.CustomerName || '']));
  return byId.get(String(role && (role.ProjectIDLookupId || role.ProjectID))) || '';
}

// N-454: the weekly series behind My Scorecard's trend charts. Pure.
//   activity   every WeeklyActivity row loaded;  placements   getHistoricalPlacements() rows;  key   the person's email
//   period     scorecardPeriod() result;         bench        the person's learned benchmarks (the card's `bench`)
// One point per week-ending Sunday, continuous from the person's first week in the period to their last, so a quiet
// week is a visible gap. A week's value is the SAME computeFunnelScorecard row the card shows, run over that week's
// rows and placements; a rate with nothing under it is null (a gap), Hires is a count so a quiet week is 0. A
// placement counts in the week-ending Sunday on or after its Offer Accepted day (WeekEndingDate is the Sunday).
// Returns { weeks: ['YYYY-MM-DD'…],
//           series: [{ label, unit, lower, values, bench }]   // CONFIG.MY_MOMENTUM.SCORECARD.TREND order; bench in the row's unit or null
//           weekly: [{ week, Outreach, Responses, Submitted, Interview1, Offers, Hires, Placements }] }  // the counts underneath
function buildScorecardTrend({ activity, placements, period, bench, key, today = new Date() } = {}) {
  const per   = period || scorecardPeriod(undefined, today);
  const email = scorecardEmailKey(key);
  const empty = { weeks: [], series: [], weekly: [] };
  if (!email) return empty;
  const rows  = activitySinceDay(activity, per.fromDay).filter(a => scorecardEmailKey(a && a.TalentPartner) === email);
  const hires = placementsSinceDay(placements, per.fromDay).filter(p => tpMatches(p.tpEmail, email));
  const actByWeek = new Map(), plByWeek = new Map();
  const add = (map, week, row) => { if (!week) return; if (!map.has(week)) map.set(week, []); map.get(week).push(row); };
  rows.forEach(a => add(actByWeek, spDateIn(a.WeekEndingDate), a));
  hires.forEach(p => add(plByWeek, sundayOnOrAfterISO(spDateIn(p.placementDate)), p));
  const seen = [...actByWeek.keys(), ...plByWeek.keys()].sort();
  if (!seen.length) return empty;
  const weeks = [];
  for (let w = seen[0]; w && w <= seen[seen.length - 1]; w = addDaysISO(w, 7)) weeks.push(w);
  const byWeek = weeks.map(w => computeFunnelScorecard(actByWeek.get(w) || [], plByWeek.get(w) || [], bench));
  const series = CONFIG.MY_MOMENTUM.SCORECARD.TREND.map(m => {
    const values = byWeek.map(metrics => { const r = metrics.find(x => x.label === m.label); return r ? r.value : null; });
    let ref = null;
    if (m.fixed != null) ref = m.fixed;
    else if (m.benchKey && bench && Number.isFinite(bench[m.benchKey])) ref = Math.round(bench[m.benchKey] * (m.scale || 1) * 10) / 10;
    return { label: m.label, unit: m.unit, lower: !!m.lower, values, bench: ref };
  });
  const weekly = weeks.map(w => {
    const a = actByWeek.get(w) || [];
    return { week: w, Outreach: sumField(a, 'Outreach'), Responses: sumField(a, 'Responses'), Submitted: sumField(a, 'Submitted'),
      Interview1: sumField(a, 'Interview1'), Offers: sumField(a, 'Offers'), Hires: sumField(a, 'Hires'),
      Placements: (plByWeek.get(w) || []).length };
  });
  return { weeks, series, weekly };
}

// N-454: the roles behind the card's two pipeline-health rows. Pure. The population and the maths are the card's:
// the person's open roles (scorecardOpenRoles), their last 13 weeks of activity, roleFlagReasons, today's state in every
// period. So flagged.length equals the card's "Flagged roles" numerator and behind.length its "Behind pace" numerator.
//   flagged  [{ id, title, project, stage, reason: 'stuck' | 'conversion' | 'both', daysInStage, stageBudget }], worst first
//   behind   [{ id, title, project, stage, daysOpen, paceBudget }], longest open first (information only, never a flag)
function listScorecardRoles({ allRoles, allProjects, activity, stageHistory, openSince, key, today = new Date() } = {}) {
  const healthRows = activitySinceWeeks(activity || [], 13, today);
  const flagged = [], behind = [];
  scorecardOpenRoles(allRoles, key).forEach(role => {
    const acts = healthRows.filter(a => String(a.RoleIDLookupId) === String(role.id));
    const r = roleFlagReasons(role, acts, stageHistory, today, { openSince });
    const base = { id: role.id, title: role.RoleTitle || '', project: scorecardProjectNameOf(role, allProjects), stage: role.Stage || '' };
    if (r.flagged) {
      flagged.push(Object.assign(base, { reason: r.stuck && r.conversion ? 'both' : (r.stuck ? 'stuck' : 'conversion'),
        daysInStage: r.daysInStage, stageBudget: r.stageBudget }));
    }
    if (r.behindPace) behind.push({ id: role.id, title: base.title, project: base.project, stage: base.stage, daysOpen: r.daysOpen, paceBudget: r.paceBudget });
  });
  const over = x => (x.daysInStage !== null && x.stageBudget !== null) ? x.daysInStage - x.stageBudget : -Infinity;
  flagged.sort((a, b) => (over(b) - over(a)) || a.title.localeCompare(b.title));
  behind.sort((a, b) => ((b.daysOpen || 0) - (a.daysOpen || 0)) || a.title.localeCompare(b.title));
  return { flagged, behind };
}

// N-454: the placements behind the card's Hires number. Pure. Same period cut and the same placer rule as the card
// (placementsSinceDay + tpMatches), so rows.length equals the Hires metric. `placementsRaw` = the raw Placements rows,
// joined by placementId for the candidate name (the historical rows carry none); a missing row leaves it ''.
// Rows { id, title, project, candidate, date: 'YYYY-MM-DD' }, newest first.
function listScorecardHires({ placements, placementsRaw, allRoles, allProjects, period, key, today = new Date() } = {}) {
  const per  = period || scorecardPeriod(undefined, today);
  const raw  = new Map((placementsRaw || []).filter(Boolean).map(p => [String(p.id), p]));
  const role = new Map((allRoles || []).filter(Boolean).map(r => [String(r.id), r]));
  return placementsSinceDay(placements, per.fromDay)
    .filter(p => tpMatches(p.tpEmail, key))
    .map(p => ({
      id: p.id, title: p.title || '',
      project: scorecardProjectNameOf(role.get(String(p.id)), allProjects),
      candidate: ((raw.get(String(p.placementId)) || {}).CandidateName || '').trim(),
      date: spDateIn(p.placementDate) || '',
    }))
    .sort((a, b) => b.date.localeCompare(a.date) || a.candidate.localeCompare(b.candidate));
}

// Scorecards data load — shared by My Momentum (my-momentum-scorecard.js) and
// the mobile Team screen (team-logic.js) so the two can't drift (N-351).
// N-270: the benchmark pool window fetched once — it feeds the learned
// benchmarks; everything on the cards stays on its own period slice.
// N-453: no argument = the default read (scorecardFetchWeeks() weeks: the 52-week pool plus 1 January), unchanged
// for mobile, whose `activity52` is still exactly the last 52 weeks. `{ allTime: true }` = every WeeklyActivity row
// and every placement (getActivityAll, getHistoricalPlacements({ allTime })), loaded only when All time is picked.
// Returns `activityAll` (the rows actually loaded) beside `activity52`. N-454: `placementsRaw` = the raw Placements rows
// behind `historical` (same window; a cache hit), for the hires list's candidate name.
async function loadScorecardData(opts = {}) {
  const allTime = !!(opts && opts.allTime);
  const [activityAll, historical, placementsRaw, tpMap, allRoles, stageRows, headcount, placementIds, allProjects] = await Promise.all([
    allTime ? getActivityAll() : getActivityForAnalytics(scorecardFetchWeeks()),
    getHistoricalPlacements(allTime ? { allTime: true } : {}),
    getHistoricalPlacementRows(allTime ? { allTime: true } : {}),   // N-454: the same read, for the candidate name
    getTalentPartnerDisplayMap(),
    getAllRoles(),
    getRoleStageHistory().catch(e => { console.warn('N-274: stage history read failed', e); return []; }),
    getAllHeadcount().catch(e => { console.warn('N-309: headcount read failed', e); return []; }),
    getPlacementHeadcountIds().catch(e => { console.warn('N-309: placement headcount read failed', e); return []; }),
    getProjects(false),
  ]);
  const activity52 = activitySinceWeeks(activityAll, CONFIG.MY_MOMENTUM.SCORECARD.BENCHMARK_WEEKS);
  return {
    activity52, activityAll, historical, placementsRaw, tpMap, allRoles, allProjects,
    activityRaw:  activitySinceWeeks(activityAll, 13),
    stageHistory: groupStageHistoryByRole(stageRows),                    // N-274
    // N-309: behind-pace measured from each pipeline's oldest open headcount.
    openSince:    oldestOpenHeadcountIndex(headcount, placementIds),
  };
}

// Returns a Set of lowercased TP emails assigned to the given user's projects.
// Used to scope a Delivery Manager to the scorecards of TPs on their projects
// (desktop and mobile Scorecards).
async function getScopedTpEmails(userEmail) {
  const projectIds = await getUserProjectIds(userEmail);
  // Admins resolve to null (all projects) — treat as unrestricted.
  if (projectIds === null) return null;
  const allowed = new Set();
  for (const pid of projectIds) {
    const assignments = await getTalentPartnersForProject(pid);
    assignments.forEach(a => {
      const email = (a.UserEmail || a.Title || '').toLowerCase();
      if (email) allowed.add(email);
    });
  }
  return allowed;
}

// Market Report metrics block (N-351): the interactive canvas, the live
// preview and the print canvas all call this. Pipeline key order is the
// printed column order.
function marketReportMetrics(activity, tam) {
  return {
    pctContacted: Math.round((sumField(activity, "Outreach")  / tam) * 100),
    pctResponded: Math.round((sumField(activity, "Responses") / tam) * 100),
    pipeline: {
      Screened:   sumField(activity, "Screened"),
      Submitted:  sumField(activity, "Submitted"),
      "IV1":      sumField(activity, "Interview1"),
      "IV2+":     sumField(activity, "Interview2Plus"),
      "Final IV": sumField(activity, "FinalInterview"),
      Offers:     sumField(activity, "Offers"),
      Hires:      sumField(activity, "Hires"),
    },
  };
}

// The day ('YYYY-MM-DD') the role entered its CURRENT stage, or null when the
// history can't say (no rows, or the latest row disagrees with role.Stage).
// ChangedAt is an instant → local day; OpenDate is a day marker → spDateIn.
// Never diff the two in raw ms (N-100 diff-4). Back-dated to OpenDate when
// that is earlier AND the row is the role's creation row (it sat in this stage
// before Newton logged it) or its first move into Sourcing (OpenDate is the
// true go-live) — the same two cases roleTimelineModel (pages-model.js) back-dates.
// Known overlap with that render code; the timeline is deliberately untouched.
function roleStageEntryDay(role, roleRows) {
  const rows = roleRows || [];
  const last = rows[rows.length - 1];
  if (!last || !role || last.NewValue !== role.Stage) return null;
  let entry = localDayISO(new Date(last.ChangedAt));
  if (!entry) return null;
  const openDay = role.OpenDate ? spDateIn(role.OpenDate) : null;
  // Falsy, never === '' — a creation row's OldValue reads back null (N-100).
  const isCreation = !last.OldValue;
  const firstSourcing = role.Stage === 'Sourcing' &&
    rows.findIndex(h => h.NewValue === 'Sourcing') === rows.length - 1;
  if (openDay && openDay < entry && (isCreation || firstSourcing)) entry = openDay;
  return entry;
}

// Why a role is (or isn't) flagged. flagged = stuck || conversion.
//   stuck      — in a budgeted stage (not ROLE_FLAG.noStuckStages) for longer
//                than its budget. Unknown stage entry → false: never falls
//                back to OpenDate, which is the age rule N-272 retired.
//   conversion — the last conversion.windowWeeks of activity hold
//                >= minSubmitted Submitted and Interview1 ÷ Submitted < minRate.
//                Windowed here, so every caller agrees whatever it fetched
//                (callers must pass at least windowWeeks of activity).
//   behindPace — days open > the cumulative budget through the current stage.
//                Information only (Chris, 2 Oct 2026): N-272 found a 130-day
//                median open → hire, so this is never counted as flagged,
//                never in a RAG, never notified.
//                N-309: "days open" = since the pipeline's OLDEST OPEN
//                HEADCOUNT opened, when opts.openSince is given
//                (oldestOpenHeadcountIndex(), headcount.js) — no open dated
//                headcount → null / false. Omitted → legacy role.OpenDate.
//                Every caller that SHOWS behind-pace passes it; `flagged`
//                never depends on it.
// stageHistory: groupStageHistoryByRole() output. `today` is injectable for
// tests. Stages with no budget (Planning, Backlog, …) are never age-evaluated.
function roleFlagReasons(role, activity, stageHistory = {}, today = new Date(), opts = {}) {
  const cfg        = CONFIG.ROLE_FLAG;
  const todayDay   = localDayISO(today);
  const stage      = role && role.Stage;
  const budget     = ROLE_STAGE_BUDGETS.budget[stage];
  const paceBudget = ROLE_STAGE_BUDGETS.cumulative[stage];
  const budgeted   = budget !== undefined;

  const entry       = budgeted ? roleStageEntryDay(role, (stageHistory || {})[String(role.id)]) : null;
  const daysInStage = entry ? Math.max(0, daysOpen(entry, todayDay)) : null;
  const stuck       = daysInStage !== null && !cfg.noStuckStages.includes(stage) && daysInStage > budget;

  const openSince  = opts && opts.openSince instanceof Map
    ? (opts.openSince.get(String(role.id)) || null)
    : role.OpenDate;
  const opened     = budgeted && openSince ? daysOpen(openSince, todayDay) : null;
  const behindPace = opened !== null && opened > paceBudget;

  const c          = cfg.conversion;
  const recent     = activitySinceWeeks(activity || [], c.windowWeeks, today);
  const submitted  = sumField(recent, 'Submitted');
  const iv1        = sumField(recent, 'Interview1');
  const conversion = submitted >= c.minSubmitted && (iv1 / submitted) < c.minRate;

  return {
    flagged: stuck || conversion,
    stuck, conversion, behindPace,
    daysInStage,
    stageBudget: budgeted ? budget : null,
    daysOpen:    opened,
    paceBudget:  budgeted ? paceBudget : null,
    entryKnown:  entry !== null,
  };
}

// Flagged = stuck in stage OR low recent conversion (N-274). The first two
// parameters are unchanged; a 2-argument call has no stage history, so only
// the conversion rule can fire.
function isRoleFlagged(role, activity, stageHistory = {}, today = new Date(), opts = {}) {
  return roleFlagReasons(role, activity, stageHistory, today, opts).flagged;
}

// Counts over a set of roles (callers pass open roles): total, flagged, and
// each reason. `activity` = every row the caller has, filtered per role by
// RoleIDLookupId here. One roleFlagReasons call per role. `opts` is passed
// through — callers that show `behind` pass { openSince } (N-309).
function tallyRoleFlags(roles, activity, stageHistory = {}, today = new Date(), opts = {}) {
  const t = { total: 0, flagged: 0, stuck: 0, conversion: 0, behind: 0 };
  (roles || []).forEach(role => {
    const acts = (activity || []).filter(a => String(a.RoleIDLookupId) === String(role.id));
    const r = roleFlagReasons(role, acts, stageHistory, today, opts);
    t.total++;
    if (r.flagged)    t.flagged++;
    if (r.stuck)      t.stuck++;
    if (r.conversion) t.conversion++;
    if (r.behindPace) t.behind++;
  });
  return t;
}

// Health RAG on flagged ÷ open roles — CC Health tile and homepage Health pill
// (one copy; index.html used to carry its own). No open roles → green, as both
// callers behaved before N-274. Thresholds: CONFIG.ROLE_FLAG.healthRag.
function flaggedShareRAG(flagged, open, cfg = CONFIG.ROLE_FLAG.healthRag) {
  if (!open) return 'green';
  const pct = flagged / open;
  if (pct < cfg.green)  return 'green';
  if (pct <= cfg.amber) return 'amber';
  return 'red';
}

// ── Project scorecards (N-336) ─────────────────────────────────────────
// Command Centre > Project Health detail: one People-Scorecard-style card per
// customer, from the same functions (computeFunnelScorecard, tallyRoleFlags,
// learnFunnelBenchmarksMix) — no maths of its own.
//   - A pipeline belongs to the customer its Project resolves to (projectMap,
//     as the old detail table). ALL of a project's pipelines feed its funnel
//     rows, closed ones included; only open ones count towards the x/y rows.
//   - Funnel rows use the `weeks` window; flagged / behind-pace are the
//     pipelines' current state and don't move with it.
//   - Benchmarks: weighted by the project's own function × location mix,
//     learned from every OTHER project's activity (leave-project-out).
// Sorted worst-first: flagged, then behind pace, then customer A→Z.
const PROJECT_SCORECARD_OMIT = ['Outreach conversion'];

function buildProjectScorecards({ customers, roles, projectMap, activity52, placements,
                                  stageHistory = {}, openSince, weeks, today = new Date() }) {
  const allRoles   = (roles || []).filter(Boolean);
  const map        = projectMap || {};
  const customerOf = r => map[String(r.ProjectIDLookupId)] || map[String(r.ProjectID)] || '';
  const roleIndex  = funnelRoleIndex(allRoles, 'Department', 'Location');
  const obs        = buildFunnelObservations(activity52, roleIndex);
  const windowActs = activitySinceWeeks(activity52, weeks, today);

  const cards = (customers || []).map(customer => {
    const projRoles = allRoles.filter(r => customerOf(r) === customer);
    const ids       = new Set(projRoles.map(r => String(r.id)));
    const open      = projRoles.filter(r => !ACTIVE_STAGES.includes(r.Stage));
    const acts      = windowActs.filter(a => ids.has(String(a.RoleIDLookupId || a.RoleID || '')));
    const hires     = placementsSinceWeeks(placements, weeks, today)
      .filter(p => p && p.placementDate && ids.has(String(p.id)));
    const bench     = learnFunnelBenchmarksMix(obs, buildFunnelObservations(acts, roleIndex),
      { exclude: o => ids.has(o.roleId) });
    const metrics   = scorecardMetricTips(computeFunnelScorecard(acts, hires, bench), bench, 'this project hires in')
      .filter(m => !PROJECT_SCORECARD_OMIT.includes(m.label));
    // isRoleFlagged windows its own conversion rule — pass the full 52 weeks.
    const roleHealth = tallyRoleFlags(open, activity52, stageHistory, today, { openSince });
    return { customer, roleHealth, metrics, bench };
  });
  return cards.sort((a, b) =>
    b.roleHealth.flagged - a.roleHealth.flagged ||
    b.roleHealth.behind  - a.roleHealth.behind  ||
    a.customer.localeCompare(b.customer));
}

// ── Time-series snapshots (N-085 / L-1a) ───────────────────────────────
// Pure aggregation for one project's weekly Snapshots row.
// `roles` = that project's full role set (any stage).
// `weekActivity` / `weekPlacements` = already filtered by the caller to
// the snapshot's week window (WeeklyActivity by WeekEndingDate equality,
// Placements by OfferAcceptedDate range).
//
// CONTRACT: openRoles / avgDaysOpen MUST derive from ACTIVE_STAGES, not
// any other "active stage" list in the codebase (dashboards use
// utils.js:isOpenPipelineStage(), which is pinned set-equal to this list
// over CONFIG.ROLE_STAGES (N-305) — do not swap it in here). N-086.1: the
// Admin "Write Snapshot Now" button and the weekly GitHub Actions worker
// both reach this function through writeSnapshotsForWeek() (api-snapshots.js
// -> snapshotRowForProject(), snapshots-logic.js). No other implementation of
// this definition may exist (N-086's Power Automate flow was one, and was
// dropped for it) — keep it that way.
//
// RolesByStage deliberately excludes 'Closed' (pre-N-306: 'Hired') and
// 'Cancelled' (N-111) —
// CONFIG.ROLE_STAGE_TERMINAL (N-305).
// Both are terminal — a role never leaves them once it lands there — so
// their counts only ever grow, unlike every other stage here, which
// reflects roles genuinely still in flight and can rise or fall week to
// week. Left in, they'd eventually swamp the stages this field exists to
// show. Cumulative hires-to-date isn't tracked here either — sum
// PlacementsInPeriod across a project's Snapshots rows for that instead.
//
// `allActivityForRoles` (N-114) is the project's FULL-HISTORY WeeklyActivity
// rows for its roles — NOT `weekActivity`, which is already windowed to the
// snapshot's single week. isRoleFlagged() needs a role's entire activity
// history to evaluate correctly (same pattern as cc-pages.js:ccHealthStats()),
// so flaggedCount would be silently wrong if passed the windowed set instead.
// `stageHistory` (N-274) = groupStageHistoryByRole(getRoleStageHistory()); the
// flag's stuck rule needs it. Omitted → conversion-only flags.
// `headcountState` (N-309 S-8) = { headcount: the project's RoleHeadcount
// rows, fillMap: headcountFillMap(ALL placements) }. Given → avgDaysOpen is
// the mean days open of OPEN, DATED headcount on the open pipelines in
// openRoleSet (filled, cancelled and undated excluded; per headcount, not per
// pipeline — migrated 1:1 data gives the same number). Omitted → the legacy
// role.OpenDate average.
function computeSnapshotMetrics(roles, weekActivity, weekPlacements, allActivityForRoles = [], stageHistory = {}, headcountState = null) {
  const openRoleSet = roles.filter(r => !ACTIVE_STAGES.includes(r.Stage));

  const rolesByStage = roles.reduce((acc, r) => {
    if (CONFIG.ROLE_STAGE_TERMINAL.includes(r.Stage)) return acc;
    acc[r.Stage] = (acc[r.Stage] || 0) + 1;
    return acc;
  }, {});

  // N-310: one rule with the Project KPI tile (avgOpenHeadcountDays).
  const avgDaysOpen = headcountState
    ? avgOpenHeadcountDays(openRoleSet, headcountState.headcount || [], headcountState.fillMap)
    : avgOpenHeadcountDays(openRoleSet, null, null);

  const flaggedCount = openRoleSet.filter(r => {
    const acts = allActivityForRoles.filter(a => String(a.RoleIDLookupId) === String(r.id));
    return isRoleFlagged(r, acts, stageHistory);
  }).length;

  const activityTotals = {
    Outreach:       sumField(weekActivity, 'Outreach'),
    Responses:      sumField(weekActivity, 'Responses'),
    Screened:       sumField(weekActivity, 'Screened'),
    Submitted:      sumField(weekActivity, 'Submitted'),
    Interview1:     sumField(weekActivity, 'Interview1'),
    Interview2Plus: sumField(weekActivity, 'Interview2Plus'),
    FinalInterview: sumField(weekActivity, 'FinalInterview'),
    Offers:         sumField(weekActivity, 'Offers'),
    Hires:          sumField(weekActivity, 'Hires'),
  };

  return {
    openRoles:          openRoleSet.length,
    rolesByStage,
    avgDaysOpen,
    flaggedCount,
    placementsInPeriod: weekPlacements.length,
    activityTotals,
  };
}

// ── Revenue RAG (N-323) ────────────────────────────────────────────────
// Moved from cc-pages.js (_ccRevenueCalc -> revenueForecastCalc) so the home
// Command Centre banner and the CC Revenue tile share one calculation.
// Current month = estimated only; forecast = avg of estimated + forecast over
// the current month + next 2 (clamped to December). Pure: uses the Revenue
// Tracking helpers in utils.js and CONFIG.REVENUE_THRESHOLDS.
// N-623: feeEvents (headcountFeeEvents) add the Exec Search / MG AI fees; omitted = none.
function revenueForecastCalc(forecasts, assigns, feeEvents = []) {
  const now   = new Date();
  const year  = now.getFullYear();
  const estByMonth      = computeMonthlyRevenueForYear(assigns, year, feeEvents);   // array[12]
  const forecastByMonth = computeMonthlyForecastRevenueForYear(forecasts, year); // array[12]

  const m = now.getMonth();
  const thisMonth = estByMonth[m];

  // Average combined (est + forecast) across current month + next 2 (clamp to Dec)
  const idxs = [m, m + 1, m + 2].filter(i => i <= 11);
  const combinedAvg = idxs.reduce((s, i) => s + estByMonth[i] + forecastByMonth[i], 0) / idxs.length;

  return { thisMonth, forecast: combinedAvg };
}

function computeRevenueRAG(forecasts, assigns, feeEvents = []) {
  const t = CONFIG.REVENUE_THRESHOLDS;
  const { forecast } = revenueForecastCalc(forecasts, assigns, feeEvents);
  if (forecast >= t.green) return 'green';
  if (forecast >= t.amber) return 'amber';
  return 'red';
}

// ── Utilisation RAG (N-325, N-328) ─────────────────────────────────────
// Moved from cc-pages.js (_ccUtilCalc -> utilisationForecastCalc) by N-325, so
// the home Command Centre banner and the CC Utilisation tile share one
// calculation. N-328 made both figures person-based through
// personUtilisation() (utils.js): each person counts once per day, and the
// 13-week base is day-weighted over [today, horizon] instead of counting
// overlapping assignments. Headcount = deployable billable people
// (isDeployablePerson — N-304 excludes internal staff); forecast (bench-bar)
// assignments are skipped (computeMonthlyRows); thresholds in
// CONFIG.UTILISATION_THRESHOLDS. Pure.
function utilisationForecastCalc(forecasts, assigns, people) {
  const now     = new Date();
  const horizon = new Date(now.getTime() + 91 * 86400000); // 13 weeks

  // Active headcount (deployable billable people only — consistent with People Dashboard)
  const totalActiveHeadcount = activeDeployableCount(people);

  // Current: use computeMonthlyRows for current month — consistent with People Dashboard
  const allRows     = computeMonthlyRows(assigns);
  const curMonth    = now.getMonth() + 1;
  const curYear     = now.getFullYear();
  const currentRows = allRows.filter(r => r.Year === curYear && r.Month === curMonth);
  const known       = personUtilisation(currentRows).ratio;   // N-328 (CSD excluded inside)

  // Known 13 weeks (forecast base): person-days from today to the horizon, N-328
  const fwdRows           = computeMonthlyRows(assigns, { through: horizon });
  const knownForecastBase = personUtilisation(fwdRows, { from: now, to: horizon }).ratio;

  // Forecast: known + sales forecasts overlapping next 13 weeks
  const forecastedHeadcount = forecasts.reduce((sum, f) => {
    const s = new Date(f.ForecastStartDate);
    const e = new Date(f.ForecastEndDate);
    return (s <= horizon && e >= now) ? sum + (f.ForecastedHeadcount || 0) : sum;
  }, 0);
  const added    = totalActiveHeadcount > 0 ? forecastedHeadcount / totalActiveHeadcount : 0;
  const forecast = Math.min(knownForecastBase + added, 1.0);

  return { known, forecast };
}

function computeUtilisationRAG(forecasts, assigns, people) {
  const t = CONFIG.UTILISATION_THRESHOLDS;
  const { forecast } = utilisationForecastCalc(forecasts, assigns, people);
  if (forecast >= t.green) return 'green';
  if (forecast >= t.amber) return 'amber';
  return 'red';
}

// ── Command Centre roll-ups (N-391) ───────────────────────────────────
// Lifted verbatim from cc-pages.js so the CC tiles and the MCP tools share one
// calculation. Pure: the renderers keep markup, labels and formatting.

// Project Health tile RAG — moved from cc-pages.js. Thresholds in CONFIG.ROLE_FLAG.healthRag.
function computeProjectHealthRAG(roles, activity, stageHistory) {
  const open = roles.filter(r => !ACTIVE_STAGES.includes(r.Stage));
  // N-274: thresholds in CONFIG.ROLE_FLAG.healthRag, shared with index.html.
  return flaggedShareRAG(tallyRoleFlags(open, activity, stageHistory).flagged, open.length);
}

// Project Health tile counts: open roles (not in ACTIVE_STAGES), flagged, behind pace.
// N-274: behind-pace is information only — never part of "flagged". N-309: behind is
// measured from each pipeline's oldest open headcount (openSince). `today` is optional (N-594: the Risk screen and its tests
// inject it; omitted = now, as before).
function projectHealthCounts(roles, activity, stageHistory, openSince, today) {
  const open = roles.filter(r => !ACTIVE_STAGES.includes(r.Stage));
  const t = tallyRoleFlags(open, activity, stageHistory, today, { openSince });
  return { open: open.length, flagged: t.flagged, behind: t.behind };
}

// The customers that get a CC Project Health scorecard: distinct Customer of the
// assignments live on `today`, sorted. N-333: never the internal project; N-362: nor a
// no-dashboard project (both via isKpiExcludedProject, matched by CustomerName).
function scorecardCustomers(assigns, allProjects, today) {
  const todayISO = localDayISO(today);   // N-525: calendar-day compare, a row starting today is live
  const liveAssigns = (assigns || []).filter(a => a.StartDate && a.EndDate && assignmentSpansDay(a, todayISO));
  const internalNames = new Set((allProjects || []).filter(p => isKpiExcludedProject(p)).map(p => p.CustomerName));
  return [...new Set(liveAssigns.map(a => a.Customer).filter(c => c && !internalNames.has(c)))].sort();
}

// CC Utilisation detail: planned and forecast utilisation for each of the next `months`
// calendar months (offset 1..months). planned = person-day utilisation (N-328) on rows
// extended to the last month shown; forecast = planned + overlapping SalesForecasts
// headcount / deployable active headcount (N-304), capped at 100%.
// Returns [{ year, month (1-12), planned, forecast }].
function utilisationOutlook(forecasts, assigns, people, today, months = 3) {
  const now = today;
  const fwdRows = computeMonthlyRows(assigns, { through: new Date(now.getFullYear(), now.getMonth() + months, 1) });
  return Array.from({ length: months }, (_, i) => i + 1).map(offset => {
    const d      = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const mStart = d;
    const mEnd   = new Date(d.getFullYear(), d.getMonth() + 1, 0);
    const totalActiveHeadcount = activeDeployableCount(people, mEnd);   // N-304; N-424: people started by this month's end
    const planned = personUtilisation(fwdRows.filter(r =>
      r.Year === d.getFullYear() && r.Month === d.getMonth() + 1)).ratio;
    const forecastedHC = forecasts.reduce((sum, f) => {
      const s = new Date(f.ForecastStartDate);
      const e = new Date(f.ForecastEndDate);
      return (s <= mEnd && e >= mStart) ? sum + (f.ForecastedHeadcount || 0) : sum;
    }, 0);
    const forecast = Math.min(planned + (totalActiveHeadcount > 0 ? forecastedHC / totalActiveHeadcount : 0), 1.0);
    return { year: d.getFullYear(), month: d.getMonth() + 1, planned, forecast };
  });
}

// ── People Dashboard Team Utilisation series (N-394) ───────────────────
// Lifted verbatim from people-dashboard.js (_salesForecastUtil + the points / salesPoints
// construction in _renderUtilisationLineGraph) so the MCP utilisation tool and the graph share
// one calculation. Pure: `now` is a parameter so tests are deterministic.

// Sales-forecast utilisation for month index monthIdx (0-11) of now's year: the assignment
// forecast (0-1 ratio) plus overlapping SalesForecasts headcount / deployable headcount, capped
// at 100%. null when the result is 0.
function salesForecastUtil(monthIdx, salesForecasts, totalActiveHeadcount, assignmentForecastUtil, now) {
  const thisYear = now.getFullYear();
  const mStart   = new Date(thisYear, monthIdx, 1);
  const mEnd     = new Date(thisYear, monthIdx + 1, 0);

  // Additional headcount from sales forecasts overlapping this month
  const forecastedBilled = salesForecasts.reduce((sum, f) => {
    const s = new Date(f.ForecastStartDate);
    const e = new Date(f.ForecastEndDate);
    return (s <= mEnd && e >= mStart) ? sum + (f.ForecastedHeadcount || 0) : sum;
  }, 0);

  // Base is the existing assignment forecast util (already a 0-1 ratio)
  // Add sales headcount on top, expressed as a fraction of total headcount
  const base = assignmentForecastUtil || 0;
  const added = totalActiveHeadcount > 0 ? forecastedBilled / totalActiveHeadcount : 0;
  const combined = Math.min(base + added, 1.0);
  return combined > 0 ? combined : null;
}

// The two 12-month series behind the People Dashboard "Team Utilisation {year}" graph:
//   points      [{ monthIdx, util }] - actual (computeMonthlyRows) up to and including the
//               current month, scheduled-assignment forecast after it; util null = no data.
//   salesPoints [{ monthIdx, util }] - from the current month on: points' value (the current
//               month anchors to actual) plus SalesForecasts; null before the current month.
// allRows = computeMonthlyRows(assignments); salesForecasts [] when unreadable.
// totalActiveHeadcount: a number, or (N-424) a function monthIdx (0-11) -> count, so each month's
// denominator can count the people who will have started by that month's end.
function utilisationYearSeries(allRows, assignments, salesForecasts, totalActiveHeadcount, now) {
  const thisYear = now.getFullYear();
  const curMonth = now.getMonth(); // 0-based

  // N-328: forecast months use the same person-day calculation as actual
  // months, on rows extended to December (scheduled assignments, no today cap).
  const fwdRows = computeMonthlyRows(assignments, { through: new Date(thisYear, 11, 31) });
  function _forecastUtil(monthIdx) {
    const u = personUtilisation(fwdRows.filter(r => r.Year === thisYear && r.Month === monthIdx + 1));
    return u.total > 0 ? u.ratio : null;
  }

  const points = Array.from({ length: 12 }, (_, i) => {
    const monthRows = allRows.filter(r => r.Year === thisYear && r.Month === i + 1);
    let util;
    if (i <= curMonth) {
      // Actual: use computed monthly rows
      util = monthRows.length ? personUtilisation(monthRows).ratio : null;
    } else {
      // Forecast: derive from assignment overlap
      util = _forecastUtil(i);
    }
    return { monthIdx: i, util };
  });

  const salesPoints = Array.from({ length: 12 }, (_, i) => {
    if (i < curMonth) return { monthIdx: i, util: null };
    // For current month, anchor to actual utilisation so lines share the same start point
    const baseUtil = i === curMonth
      ? (points.find(p => p.monthIdx === curMonth)?.util ?? _forecastUtil(i))
      : _forecastUtil(i);
    const hc = typeof totalActiveHeadcount === 'function' ? totalActiveHeadcount(i) : totalActiveHeadcount;
    return { monthIdx: i, util: salesForecastUtil(i, salesForecasts, hc, baseUtil, now) };
  });

  return { points, salesPoints };
}
