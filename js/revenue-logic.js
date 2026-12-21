// js/revenue-logic.js — assignment revenue maths: split-fee recognition (N-116, N-623), monthly rows (N-120, N-328),
// revenue and forecast revenue per year, and the Rate label.
// Pure: no Graph, no DOM. Split out of utils.js (N-474). Uses monthKeyFromISO() / addMonthsToKey() from
// utils.js (the BST string-slice rule lives there). Loads straight after people-logic.js on every shell and
// is listed in CONFIG.MCP.scripts. Nothing here runs at load. N-623: headcountFeeEvents() also calls
// headcountFillMap / classifyHeadcount (headcount.js) and isKpiExcludedProject (project-types.js) at run time.

// ── Split-fee revenue (N-116, N-623) ──────────────────────────────────
// Exec Search and MG AI bill as a retainer up front plus a placement fee, not a
// monthly rate. Each fee is one lump sum in one month, never pro-rated.
// N-623 (REV-1): the fees live on each RoleHeadcount row (RetainerFee /
// PlacementFee), not on the Project Team (Assignments) row:
//   retainer  → the month of the headcount's OpenDate (any status: a cancelled
//               headcount keeps its retainer)
//   placement → the month of the filling Placement's ProvisionalStartDate, or
//               its OfferAcceptedDate while no start date is entered
// Fee revenue belongs to the project (project, type, customer, company totals),
// never to a person. A split-fee assignment now carries capacity only: Project
// Team dates measure utilisation. Months are read with monthKeyFromISO() (string
// slice, BST-safe) only. Sales Forecast lines keep their own rule below.

function isSplitFeeAssignment(a) {
  return CONFIG.SPLIT_FEE_PROJECT_TYPES.includes(a?.ProjectType);
}

// A positive fee as a number; blank, zero, negative or unreadable -> 0 (no event).
function _hcFeeAmount(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// N-623: fee revenue events for every split-fee headcount. projects = Projects rows
// (getProjects(false)); a headcount whose project is missing, not split-fee or KPI-excluded
// gives nothing. A headcount with several placements uses the one with the earliest
// OfferAcceptedDate (Placements.HeadcountID is unique since N-582, so this is a fallback).
// Event: { monthKey, amount, kind: 'retainer' | 'placement', headcountId, roleId, projectId,
// customer, projectType }. In memory only — never written anywhere.
function headcountFeeEvents(headcount, placements, projects) {
  const byId = new Map((projects || []).filter(Boolean).map(p => [String(p.id), p]));
  const fillMap = headcountFillMap(placements);
  const events = [];
  (headcount || []).forEach(hc => {
    if (!hc) return;
    const project = byId.get(String(hc.ProjectID));
    if (!project || !CONFIG.SPLIT_FEE_PROJECT_TYPES.includes(project.ProjectType) || isKpiExcludedProject(project)) return;
    const base = {
      headcountId: String(hc.id),
      roleId:      Number(hc.RoleID),
      projectId:   String(project.id),
      customer:    project.CustomerName || '',
      projectType: project.ProjectType,
    };
    const retainer = _hcFeeAmount(hc.RetainerFee);
    const openKey  = monthKeyFromISO(hc.OpenDate);
    if (retainer && openKey) events.push({ monthKey: openKey, amount: retainer, kind: 'retainer', ...base });
    const placement = _hcFeeAmount(hc.PlacementFee);
    if (!placement || classifyHeadcount(hc, fillMap) !== 'filled') return;
    const fill = fillMap.get(String(hc.id)).slice().sort((a, b) =>
      String(spDateIn(a.OfferAcceptedDate) || '9999').localeCompare(String(spDateIn(b.OfferAcceptedDate) || '9999')))[0];
    const placeKey = monthKeyFromISO(fill.ProvisionalStartDate || fill.OfferAcceptedDate);
    if (placeKey) events.push({ monthKey: placeKey, amount: placement, kind: 'placement', ...base });
  });
  return events;
}

// N-623: shown on a revenue chart / panel when getHeadcountFeeEvents() resolved null.
const HEADCOUNT_FEES_UNAVAILABLE_TEXT = 'Exec Search / MG AI fees unavailable — figures exclude them.';

// N-623: the events as revenue-only rows in the computeMonthlyRows shape, for the revenue
// consumers that sum rows (People Dashboard). No person, no capacity: these rows must NEVER
// reach personUtilisation() or any headcount / utilisation path. Same "not in the future" cap
// as computeMonthlyRows (opts.now, a Date, pins "today" for tests).
function headcountFeeRevenueRows(events, opts = {}) {
  const now = opts.now || new Date();
  const curKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return (events || []).filter(ev => ev && ev.monthKey && ev.monthKey <= curKey).map(ev => {
    const amount = Math.round(ev.amount * 100) / 100;
    return {
      AssignmentID:    null,
      HeadcountID:     ev.headcountId,
      EmployeeName:    '',
      Customer:        ev.customer,
      ProjectType:     ev.projectType,
      Billed:          'Yes',
      Year:            monthKeyYear(ev.monthKey),
      Month:           monthKeyMonth(ev.monthKey),
      MonthStart:      `${ev.monthKey}-01`,
      MonthFraction:   0,
      ProratedRevenue: amount,
      BilledRevenue:   amount,
      Capacity:        0,
      BilledCapacity:  0,
    };
  });
}

// SalesForecasts split-fee lines (unchanged by N-623). The fees are FLAT for the whole line —
// deliberately NOT multiplied by ForecastedHeadcount. One TP can run several
// concurrent Exec Search / MG AI engagements, so headcount is not an engagement
// count; it drives utilisation only and never touches revenue. A headcount of 0
// is legal and means a double-up on an already-deployed employee: no incremental
// capacity, but the fees are still recognised — hence no `if (!hc) return []`.
function splitFeeForecastEvents(f) {
  if (!CONFIG.SPLIT_FEE_PROJECT_TYPES.includes(f?.ProjectType)) return [];
  const events    = [];
  const retainer  = parseFloat(f.RetainerFee)  || 0;
  const placement = parseFloat(f.PlacementFee) || 0;
  const startKey  = monthKeyFromISO(f.ForecastStartDate);
  const endKey    = monthKeyFromISO(f.ForecastEndDate);
  if (retainer && startKey) {
    events.push({ monthKey: startKey, amount: retainer, kind: 'retainer' });
  }
  if (placement && endKey) {
    events.push({ monthKey: addMonthsToKey(endKey, 1), amount: placement, kind: 'placement' });
  }
  return events;
}

// N-116: one label for both the tracker Rate column and the Gantt tooltip.
// N-623: split-fee fees live on the headcount, so a split-fee row shows where they are.
function assignmentRateLabel(a) {
  const gbp = (v) => '£' + Number(v).toLocaleString('en-GB');
  if (isSplitFeeAssignment(a)) return a.Billed === 'No' ? 'Unbilled' : 'Fees on headcount';   // N-327
  return a.MonthlyBillRate ? gbp(a.MonthlyBillRate) : '—';
}

// N-328: opts.through (a Date, optional) moves the cap to the end of the month
// containing it. Only the forward-looking utilisation paths pass it. With no
// opts the cap is the end of the current month, exactly as before. Months
// after the current one carry ZERO revenue, so `through` rows can never put
// future revenue anywhere. DayFrom / DayTo (UTC day-of-month, inclusive) feed
// personUtilisation()'s per-person day union.
function computeMonthlyRows(assignments, opts = {}) {
  // N-120: anchor "today" to a UTC-midnight instant for the same calendar
  // day, so it composes safely with the UTC day-overlap arithmetic below —
  // mixing a local-midnight cap with UTC month boundaries could shift the
  // current-month cap by up to an hour across a BST/GMT transition.
  const todayLocal = new Date();
  const today = new Date(Date.UTC(todayLocal.getFullYear(), todayLocal.getMonth(), todayLocal.getDate()));
  // N-328: `through` is normalised the same way as `today` (its local calendar
  // day as a UTC midnight) before its month end is taken.
  const capRef = opts.through
    ? new Date(Date.UTC(opts.through.getFullYear(), opts.through.getMonth(), opts.through.getDate()))
    : today;
  const capEnd = new Date(Date.UTC(capRef.getUTCFullYear(), capRef.getUTCMonth() + 1, 0));
  const curKey = `${today.getUTCFullYear()}-${String(today.getUTCMonth() + 1).padStart(2, '0')}`;
  const rows = [];
  for (const a of assignments) {
    if (!a.StartDate || !a.EndDate) continue;
    if (isForecastAssignment(a)) continue; // forecasts never feed utilisation/revenue
    const aStart = utcDateOnly(a.StartDate);
    const aEnd   = utcDateOnly(a.EndDate);
    const effectiveEnd = aEnd < capEnd ? aEnd : capEnd;
    // N-623: a split-fee assignment carries capacity only — its fees are recognised
    // per headcount (headcountFeeEvents), never on the Project Team row.
    const splitFee = isSplitFeeAssignment(a);
    const cur = new Date(Date.UTC(aStart.getUTCFullYear(), aStart.getUTCMonth(), 1));
    const endMonth = new Date(Date.UTC(effectiveEnd.getUTCFullYear(), effectiveEnd.getUTCMonth(), 1));
    while (cur <= endMonth) {
      const year  = cur.getUTCFullYear();
      const month = cur.getUTCMonth();
      const monthStart = new Date(Date.UTC(year, month, 1));
      const monthEnd   = new Date(Date.UTC(year, month + 1, 0));
      const overlapStart = aStart > monthStart ? aStart : monthStart;
      const overlapEnd   = effectiveEnd < monthEnd ? effectiveEnd : monthEnd;
      const daysOverlap = (overlapEnd - overlapStart) / 86400000 + 1;
      const daysInMonth = monthEnd.getUTCDate();
      const fraction    = daysInMonth > 0 ? daysOverlap / daysInMonth : 0;
      const rate    = parseFloat(a.MonthlyBillRate) || 0;
      const billed  = a.Billed === 'Yes';
      const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`;
      // N-328: a month after the current one only exists for a `through`
      // caller (utilisation) — never recognise revenue in it.
      const prorated = monthKey > curKey || splitFee ? 0 : rate * fraction;
      rows.push({
        AssignmentID:     a.AssignmentID,
        EmployeeName:     a.EmployeeName,
        Level:            a.Level,
        StaffType:        a.StaffType,   // N-402: External rows skip utilisation
        Customer:         a.Customer,
        ProjectType:      a.ProjectType,
        Country:          a.Country,
        Billed:           a.Billed,
        Year:             year,
        Month:            month + 1,
        MonthStart:       `${monthKey}-01`,
        MonthFraction:    Math.round(fraction * 10000) / 10000,
        ProratedRevenue:  Math.round(prorated * 100) / 100,
        BilledRevenue:    billed ? Math.round(prorated * 100) / 100 : 0,
        Capacity:         Math.round(fraction * 10000) / 10000,
        BilledCapacity:   billed ? Math.round(fraction * 10000) / 10000 : 0,
        DayFrom:          overlapStart.getUTCDate(),   // N-328: day span within
        DayTo:            overlapEnd.getUTCDate(),     // the month, inclusive
      });
      cur.setUTCMonth(cur.getUTCMonth() + 1);
    }
  }
  return rows;
}

// ── Revenue per month for a given year (no today cap) ─────────────────
// Pro-rates each assignment's MonthlyBillRate by day-overlap across all 12
// months of `year`. Includes former, current AND planned assignments
// (ignores the Billed flag — this is estimated revenue, not billed).
// N-623: split-fee assignments add nothing; feeEvents (headcountFeeEvents) add
// each fee in its month, future months included. Omitted / null = no fees.
// Returns an array of 12 numbers, index 0 = Jan.
function computeMonthlyRevenueForYear(assignments, year, feeEvents = []) {
  const months = new Array(12).fill(0);
  for (const ev of (feeEvents || [])) {
    if (!ev || !ev.monthKey || monthKeyYear(ev.monthKey) !== year) continue;
    months[monthKeyMonth(ev.monthKey) - 1] += ev.amount;
  }
  for (const a of assignments) {
    if (isSplitFeeAssignment(a)) continue;   // N-623: fees are on the headcount
    if (!a.StartDate || !a.EndDate) continue;
    const aStart = utcDateOnly(a.StartDate);
    const aEnd   = utcDateOnly(a.EndDate);
    const rate   = parseFloat(a.MonthlyBillRate) || 0;
    if (!rate) continue;
    for (let m = 0; m < 12; m++) {
      const monthStart = new Date(Date.UTC(year, m, 1));
      const monthEnd   = new Date(Date.UTC(year, m + 1, 0));
      if (aStart > monthEnd || aEnd < monthStart) continue; // no overlap
      const overlapStart = aStart > monthStart ? aStart : monthStart;
      const overlapEnd   = aEnd   < monthEnd   ? aEnd   : monthEnd;
      const daysOverlap  = (overlapEnd - overlapStart) / 86400000 + 1;
      const daysInMonth  = monthEnd.getUTCDate();
      const fraction     = daysInMonth > 0 ? daysOverlap / daysInMonth : 0;
      months[m] += rate * fraction;
    }
  }
  return months.map(v => Math.round(v));
}

// ── Forecast revenue per month for a given year ───────────────────────
// From the SalesForecasts list. Monthly £ = ForecastedHeadcount ×
// ForecastMonthlyRevenuePerHead, pro-rated by day-overlap per month.
// Rows overlapping a month are summed. Returns array[12], index 0 = Jan.
function computeMonthlyForecastRevenueForYear(salesForecasts, year) {
  const months = new Array(12).fill(0);
  for (const f of salesForecasts) {
    // N-116: split-fee forecast lines recognise two FLAT lump sums — see
    // splitFeeForecastEvents() for why ForecastedHeadcount is deliberately not a
    // multiplier. Checked before the date guards because the placement month
    // sits outside the window and may belong to another year.
    if (CONFIG.SPLIT_FEE_PROJECT_TYPES.includes(f.ProjectType)) {
      for (const ev of splitFeeForecastEvents(f)) {
        if (monthKeyYear(ev.monthKey) !== year) continue;
        months[monthKeyMonth(ev.monthKey) - 1] += ev.amount;
      }
      continue;
    }
    if (!f.ForecastStartDate || !f.ForecastEndDate) continue;
    const fStart = utcDateOnly(f.ForecastStartDate);
    const fEnd   = utcDateOnly(f.ForecastEndDate);
    const hc     = parseFloat(f.ForecastedHeadcount) || 0;
    const rate   = parseFloat(f.ForecastMonthlyRevenuePerHead) || 0;
    const monthly = hc * rate;
    if (!monthly) continue;
    for (let m = 0; m < 12; m++) {
      const monthStart = new Date(Date.UTC(year, m, 1));
      const monthEnd   = new Date(Date.UTC(year, m + 1, 0));
      if (fStart > monthEnd || fEnd < monthStart) continue; // no overlap
      const overlapStart = fStart > monthStart ? fStart : monthStart;
      const overlapEnd   = fEnd   < monthEnd   ? fEnd   : monthEnd;
      const daysOverlap  = (overlapEnd - overlapStart) / 86400000 + 1;
      const daysInMonth  = monthEnd.getUTCDate();
      const fraction     = daysInMonth > 0 ? daysOverlap / daysInMonth : 0;
      months[m] += monthly * fraction;
    }
  }
  return months.map(v => Math.round(v));
}

// ── Distinct years spanned by assignment data (ascending) ─────────────
// N-623: plus every year a headcount fee event falls in — a placement fee can land
// in a year no assignment touches, and that year must be selectable.
function getAssignmentDataYears(assignments, feeEvents = []) {
  const years = new Set();
  for (const a of assignments) {
    if (!a.StartDate || !a.EndDate) continue;
    const s = new Date(a.StartDate).getFullYear();
    const e = new Date(a.EndDate).getFullYear();
    for (let y = s; y <= e; y++) years.add(y);
  }
  for (const ev of (feeEvents || [])) {
    const y = ev && ev.monthKey ? monthKeyYear(ev.monthKey) : null;
    if (y) years.add(y);
  }
  if (!years.size) years.add(new Date().getFullYear());
  return [...years].sort((x, y) => x - y);
}
