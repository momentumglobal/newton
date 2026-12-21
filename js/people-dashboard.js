// js/people-dashboard.js — People Dashboard
// ── People Dashboard state ────────────────────────────────────
let _dashFilter = {
  year:    new Date().getFullYear(),
  month:   new Date().getMonth(),   // 0-based; null = no month filter
  quarter: null,                     // 1–4; null = no quarter filter
};

// ── People Dashboard calc/format helpers (moved from utils.js, N-237d) ─
// N-394: the period filter is peoplePeriodRange() (utils.js).
function _fmtGBP(n) {
  return '£' + (n || 0).toLocaleString('en-GB', {
    minimumFractionDigits: 0, maximumFractionDigits: 0 });
}

function _fmtPct(n) {
  return ((n || 0) * 100).toFixed(1) + '%';
}

// N-328: utilisation % comes from personUtilisation() (utils.js) — the only formula.
function _barChart(data, valueFormatter) {
  const max = Math.max(...data.map(d => d.value), 0.001);
  return `<div style='margin-top:12px'>
    ${data.map(d => {
      const val = valueFormatter ? valueFormatter(d.value) : d.value;
      return `
      <div class='nt-chart-bar-row' title='${d.label}: ${val}'>
        <div class='nt-chart-bar-label'>${d.label}</div>
        <div class='nt-chart-bar-wrap'>
          <div class='nt-chart-bar' style='width:${Math.round((d.value/max)*100)}%'></div>
        </div>
        <div class='nt-chart-bar-val'>${val}</div>
      </div>`;
    }).join('')}
  </div>`;
}

// ── Team Utilisation Line Graph ───────────────────
// N-257b: RAG bands replaced by neutral threshold lines (_chartThresholdSvg), reusing N-257a's helper.
function _renderUtilisationLineGraph(allRows, assignments, salesForecasts, headcountFor) {
  const now       = new Date();
  const thisYear  = now.getFullYear();
  const curMonth  = now.getMonth(); // 0-based

  const MONTH_LABELS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

  // N-394: both series come from utilisationYearSeries() (analytics.js), shared with the MCP tool.
  const series = utilisationYearSeries(allRows, assignments, salesForecasts, headcountFor, now);
  const points = series.points.map(p => ({ label: MONTH_LABELS[p.monthIdx], util: p.util, monthIdx: p.monthIdx }));

  const actualPoints   = points.filter(p => p.monthIdx <= curMonth);
  const forecastPoints = points.filter(p => p.monthIdx >= curMonth);

  const salesPoints = series.salesPoints.map(p => ({ label: MONTH_LABELS[p.monthIdx], util: p.util, monthIdx: p.monthIdx }));
  
  const W = 900, H = 200;
  // N-257b: right padding widened for the threshold-label gutter (Addendum A geometry, reused from Revenue).
  const PAD = { top: 10, right: 72, bottom: 32, left: 52 };
  const chartW = W - PAD.left - PAD.right;
  const chartH = H - PAD.top  - PAD.bottom;

  const xOf = (i) => PAD.left + (i / 11) * chartW;
  const yOf = (v) => PAD.top + chartH - (v * chartH);

  const gridLines = _chartGridSvg(PAD.left, W, PAD.right,
    [0, 0.25, 0.5, 0.75, 1.0].map(v => ({ y: yOf(v), label: `${(v * 100).toFixed(0)}%` })));

  const xLabels = MONTH_LABELS.map((lbl, i) =>
    `<text x='${xOf(i)}' y='${PAD.top + chartH + 18}' text-anchor='middle'
           class='nt-chart-tick'>${lbl}</text>`
  ).join('');

  const toPolyPoints = (pts) =>
    pts.filter(p => p.util !== null)
       .map(p => `${xOf(p.monthIdx).toFixed(1)},${yOf(p.util).toFixed(1)}`)
       .join(' ');

  const actualPts  = toPolyPoints(actualPoints);
  const actualLine = actualPts
    ? `<polyline points='${actualPts}' class='nt-chart-line' style='--nt-chart-color:var(--chart-1)'/>`
    : '';

  const forecastPts  = toPolyPoints(forecastPoints);
  const forecastLine = forecastPts && forecastPts.includes(' ')
    ? `<polyline points='${forecastPts}' class='nt-chart-line nt-chart-line--dashed'
                style='--nt-chart-color:var(--chart-1)' opacity='0.65'/>`
    : '';

  const salesForecastPts  = toPolyPoints(salesPoints);
  const salesForecastLine = salesForecastPts && salesForecastPts.includes(' ')
    ? `<polyline points='${salesForecastPts}' class='nt-chart-line nt-chart-line--dashed'
                style='--nt-chart-color:var(--chart-2)' opacity='0.85'/>`
    : '';
  
  const actualDots = actualPoints
    .filter(p => p.util !== null)
    .map(p => `
      <circle cx='${xOf(p.monthIdx).toFixed(1)}' cy='${yOf(p.util).toFixed(1)}'
              r='3.5' class='nt-chart-dot--ring' style='--nt-chart-color:var(--chart-1)'>
        <title>${p.label}: ${(p.util * 100).toFixed(1)}%</title>
      </circle>`).join('');

  const forecastDots = forecastPoints
    .filter(p => p.util !== null && p.monthIdx > curMonth)
    .map(p => `
      <circle cx='${xOf(p.monthIdx).toFixed(1)}' cy='${yOf(p.util).toFixed(1)}'
              r='3' class='nt-chart-dot--hollow' style='--nt-chart-color:var(--chart-1)' opacity='0.7'>
        <title>${p.label}: ${(p.util * 100).toFixed(1)}% (forecast)</title>
      </circle>`).join('');

  const salesForecastDots = salesPoints
    .filter(p => p.util !== null && p.monthIdx >= curMonth)
    .map(p => `
      <circle cx='${xOf(p.monthIdx).toFixed(1)}' cy='${yOf(p.util).toFixed(1)}'
              r='3' class='nt-chart-dot--hollow' style='--nt-chart-color:var(--chart-2)' opacity='0.85'>
        <title>${p.label}: ${(p.util * 100).toFixed(1)}% (sales forecast)</title>
      </circle>`).join('');

  // N-257b: neutral dashed threshold lines replace the RAG bands, matching Revenue (N-257a).
  const thresholds = _chartThresholdSvg(PAD.left, W, PAD.right, [
    { y: yOf(CONFIG.UTILISATION_THRESHOLDS.green), label: 'On track ≥', value: _fmtPct(CONFIG.UTILISATION_THRESHOLDS.green), place: 'above' },
    { y: yOf(CONFIG.UTILISATION_THRESHOLDS.amber), label: `${CONFIG.RAG_MARKERS.red.label} <`, value: _fmtPct(CONFIG.UTILISATION_THRESHOLDS.amber), place: 'below' },
  ]);

    return `
    <div class='print-avoid-break ppl-card ppl-card--chart'>
      <div class='ppl-card-title'>
        Team Utilisation ${thisYear}</div>
      <svg viewBox='0 0 ${W} ${H}' style='width:100%;height:auto;display:block'
           xmlns='http://www.w3.org/2000/svg'>
        ${thresholds}
        ${gridLines}
        ${xLabels}
        ${actualLine}
        ${forecastLine}
        ${actualDots}
        ${forecastDots}
        ${salesForecastLine}
        ${salesForecastDots}
      </svg>
      ${_chartLegendHtml([
        { color: 'var(--chart-1)', label: 'Actual' },
        { color: 'var(--chart-1)', dashed: true, label: 'Forecast' },
        { color: 'var(--chart-2)', dashed: true, label: 'Sales Forecast' },
        { color: 'var(--text-muted)', dashed: true, label: 'Thresholds' },
      ])}
    </div>`;
}

// ── People Dashboard KPI Strip ────────────────────
function _kpiCard(label, value, sub, tone) {
  return `<div class='ppl-kpi${tone ? ' ppl-kpi--' + tone : ''}'>
    <div class='ppl-stat-label ppl-stat-label--gap'>${label}</div>
    <div class='ppl-kpi-value'>${value}</div>
    ${sub ? `<div class='ppl-kpi-sub'>${sub}</div>` : ''}
  </div>`;
}
async function _renderKPIStrip(allRows, people, assignments, feeRows = []) {
  const now = new Date();
  const { year: thisY, revYTD, utilYTD, activeCustomers, prevQCustomers, billedHeadcount, prevQHeadcount } =
    peopleKpiFigures(allRows, assignments, now, feeRows);   // N-623: fees add to Revenue YTD only

  const _delta = (curr, prev) => {
    const d = curr - prev;
    if (d === 0) return `<span class='ppl-delta ppl-delta--flat'>—</span>`;
    // N-257b: improving is neutral, matching kpiDelta (dashboard-core.js).
    return `<span class='ppl-delta ppl-delta--${d > 0 ? 'ok' : 'worse'}'>${d > 0 ? '+' : ''}${d}</span>`;
  };
  
  // N-441: PDP completion (Admin / People Ops only; null = no card). Counts only, no names.
  let pdpCard = '';
  try {
    const c = await readPdpCompletion();
    if (c) pdpCard = _kpiCard('PDP completion ' + c.year, c.dueToDate ? `${c.held} of ${c.dueToDate}` : '—', `${c.overdue} overdue · ${escHtml(c.mode)} mode`, c.overdue ? 'warn' : undefined);
  } catch (e) { console.warn('PDP completion unavailable', e); }

  return `<div style='display:flex;gap:12px;flex-wrap:wrap;margin-bottom:24px'>
    ${_kpiCard('Estimated Revenue ' + thisY,   _fmtGBP(revYTD),   'Current year YTD')}
    ${_kpiCard('Utilisation ' + thisY,      _fmtPct(utilYTD),  'Current year YTD',
        // N-257b: green is neutral — no tone passed, `_kpiCard` renders the plain card.
        utilYTD >= CONFIG.UTILISATION_THRESHOLDS.green ? undefined : utilYTD >= CONFIG.UTILISATION_THRESHOLDS.amber ? 'warn' : 'danger')}
    ${_kpiCard('Active Customers',  activeCustomers  + _delta(activeCustomers, prevQCustomers),  'As of today · vs last quarter')}
    ${_kpiCard('Billed Headcount',  billedHeadcount  + _delta(billedHeadcount, prevQHeadcount),  'As of today · vs last quarter')}
    ${pdpCard}
  </div>`;
}

// Panel 1 - Team Utilisation
function _renderUtilisationPanel(rows, people) {
  // N-391: figures from utilisationBandRollup() / utilisationByMonth() (utils.js).
  const { bands: bandRows, total } = utilisationBandRollup(rows);
  const totalUtil     = total.u;
  const totalActive   = total.active;
  const totalUtilised = total.utilised;
  const bandTableRows = bandRows.map(b => `
    <tr>
      <td>${b.band}</td>
      <td>${_fmtPct(b.u)}</td>
      <td>${b.utilised} / ${b.total}</td>
    </tr>`).join('');

  // Monthly trend
  const chartData = utilisationByMonth(rows).map(m => ({ label: m.month, value: m.u }));

  return `
    <div class='page-header' style='margin-bottom:12px'>
      <h3 class='ppl-card-h3'>Team Utilisation</h3>
    </div>
    <div class="table-scroll">
    <table class='data-table' style='margin-bottom:16px'>
      <thead><tr><th>Role Band</th><th>Utilisation</th><th>Headcount</th></tr></thead>
      <tbody>
        ${bandTableRows}
        <tr class='ppl-total-row'>
          <td>Total</td>
          <td>${_fmtPct(totalUtil)}</td>
          <td>${totalUtilised} / ${totalActive}</td>
        </tr>
      </tbody>
    </table>
    </div>
    <div class='ppl-subhead'>
      Monthly Trend</div>
    ${_barChart(chartData, _fmtPct)}`;
}

// Panel 2 - Revenue
function _renderRevenuePanel(rows) {
  // Revenue by customer — exclude Unassigned/Internal
  const byCustomer = {};
  rows.filter(r => r.Customer && r.Customer !== 'Unassigned'
                && !isInternalProject(r))
    .forEach(r => {
      byCustomer[r.Customer] = (byCustomer[r.Customer] || 0) + r.BilledRevenue;
    });
  const customerRows = Object.entries(byCustomer)
    .sort((a,b) => b[1] - a[1])
    .map(([c,v]) => `<tr><td>${escHtml(c)}</td><td>${_fmtGBP(v)}</td></tr>`).join('');
  const customerTotal = Object.values(byCustomer).reduce((s,v)=>s+v,0);

  // Revenue by project type (N-116, N-521): derived from config, a type with no revenue in the
  // period is hidden, LCI and Transformation appear as their own rows (revenueByProjectType).
  const byType = revenueByProjectType(rows);
  const typeRows = byType.rows
    .map(x => `<tr><td>${escHtml(x.type)}</td><td>${_fmtGBP(x.revenue)}</td></tr>`).join('');
  const typeTotal = byType.total;

  return `
    <div style='display:grid;grid-template-columns:1fr 1fr;gap:24px'>
      <div>
        <div class='ppl-card-title'>
          By Customer</div>
        <div class="table-scroll">
        <table class='data-table dash-rev-table'>
          <thead><tr><th>Customer</th><th>Estimated Revenue</th></tr></thead>
          <tbody>
            ${customerRows}
            <tr class='ppl-total-row'>
              <td>Total</td><td>${_fmtGBP(customerTotal)}</td></tr>
          </tbody>
        </table>
        </div>
      </div>
      <div>
        <div class='ppl-card-title'>
          By Project Type</div>
        <div class="table-scroll">
        <table class='data-table dash-rev-table'>
          <thead><tr><th>Project Type</th><th>Estimated Revenue</th></tr></thead>
          <tbody>
            ${typeRows}
            <tr class='ppl-total-row'>
              <td>Total</td><td>${_fmtGBP(typeTotal)}</td></tr>
          </tbody>
        </table>
        </div>
      </div>
    </div>`;
}

//Panel 3 - Workforce Segmentation
function _renderSegmentationPanel(people) {
  // N-468: Location and Contract Type count deployable AND internal staff (% of seg.total);
  // Role Band is deployable only (% of seg.deployableTotal); the fourth table counts internal
  // staff by function (N-304). External partners (N-402) are not Momentum workforce and appear
  // in none. N-466: the counts come from workforceSegmentation() (utils.js), shared with the
  // Newton for Claude tool.
  const seg    = workforceSegmentation(people);
  const internalByFn = seg.internalByFunction;

  const tableHTML = (entries, denominator) => entries.map(([k,v]) => `
    <tr>
      <td>${escHtml(k)}</td>
      <td>${v}</td>
      <td>${denominator > 0 ? ((v/denominator)*100).toFixed(0) + '%' : '—'}</td>
    </tr>`).join('');

  const byLevel = seg.byLevel;

  return `
    <div class='dash-seg-grid${internalByFn.length ? ' dash-seg-grid--4' : ''}'>
      <div>
        <div class='dash-seg-title'>
          By Location</div>
        <div class="table-scroll">
        <table class='data-table dash-seg-table'>
          <thead><tr><th>Location</th><th>#</th><th>%</th></tr></thead>
          <tbody>${tableHTML(seg.byLocation, seg.total)}</tbody>
        </table>
        </div>
      </div>
      <div>
        <div class='dash-seg-title'>
          By Contract Type</div>
        <div class="table-scroll">
        <table class='data-table dash-seg-table'>
          <thead><tr><th>Contract</th><th>#</th><th>%</th></tr></thead>
          <tbody>${tableHTML(seg.byContractType, seg.total)}</tbody>
        </table>
        </div>
      </div>
      <div>
        <div class='dash-seg-title'>
          By Role Band (deployable)</div>
        <div class="table-scroll">
        <table class='data-table dash-seg-table'>
          <thead><tr><th>Level</th><th>#</th><th>%</th></tr></thead>
          <tbody>${tableHTML(byLevel, seg.deployableTotal)}</tbody>
        </table>
        </div>
      </div>
      ${internalByFn.length ? `
      <div>
        <div class='dash-seg-title'>
          Internal staff</div>
        <div class="table-scroll">
        <table class='data-table dash-seg-table'>
          <thead><tr><th>Function</th><th>#</th></tr></thead>
          <tbody>${internalByFn.map(([fn, n]) => `
            <tr><td>${escHtml(fn)}</td><td>${n}</td></tr>`).join('')}</tbody>
        </table>
        </div>
      </div>` : ''}
    </div>`;
}

// Panel 4 - Upcoming End Dates
function _renderEndDatesPanel(people) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const in60  = new Date(today); in60.setDate(today.getDate() + 60);
  const in30  = new Date(today); in30.setDate(today.getDate() + 30);

  const upcoming = people
    .filter(p => {
      if (!p.EndDate || p.IsActive === false) return false;
      const end = new Date(p.EndDate); end.setHours(0, 0, 0, 0);
      return end >= today && end <= in60;
    })
    .map(p => ({ ...p, _end: new Date(p.EndDate) }))
    .sort((a, b) => a._end - b._end);

    if (!upcoming.length) {
    return emptyStateBlock({ icon: 'calendar', message: 'No employee end dates in the next 60 days.', variant: 'compact' });
  }

  const rows = upcoming.map(p => {
    const end     = p._end; end.setHours(0, 0, 0, 0);
    const days    = Math.round((end - today) / 86400000);
    const dateStr = end.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    // N-257b: no whole-row tint — the Days Remaining cell carries the flag instead.
    return `<tr>
      <td>${escHtml(p.EmployeeName)}</td>
      <td>${escHtml(personRoleLabel(p) || '—')}</td>
      <td>${dateStr}</td>
      <td>${ragTextHTML(days <= 30 ? 'red' : 'amber', days + ' days')}</td>
    </tr>`;
  }).join('');

  return `
    <div class="table-scroll">
    <table class='data-table'>
      <thead><tr>
        <th>Employee</th><th>Level</th><th>End Date</th><th>Days Remaining</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>
    </div>`;
}

async function renderPeopleDashboard() {
  const main = document.getElementById('main-content');
  main.innerHTML = dashboardSkeleton(5);

  const [assignments, people, salesForecasts, feeEvents] = await Promise.all([
    getAssignments({}),
    getPeople(false),
    getSalesForecasts(),
    getHeadcountFeeEvents(),   // N-623: never throws; null = unavailable
  ]);

  // N-304 / N-424: the sales-forecast line divides by the people who will have started by each month's end.
  const headcountFor = i => activeDeployableCount(people, new Date(new Date().getFullYear(), i + 1, 0));

  const allRows = computeMonthlyRows(assignments);
  // N-623: Exec Search / MG AI fees as revenue-only rows. Revenue panel and Revenue YTD only:
  // utilisation (panel, line graph, KPI) keeps allRows alone.
  const feeRows = headcountFeeRevenueRows(feeEvents || []);

const { start, end } = peoplePeriodRange(_dashFilter);
  const periodRows = monthlyRowsInRange(allRows, start, end);
  const kpiStrip     = await _renderKPIStrip(allRows, people, assignments, feeRows);
  const utilLineGraph = _renderUtilisationLineGraph(allRows, assignments, salesForecasts, headcountFor);
  const utilisPanel  = _renderUtilisationPanel(periodRows, people);
  const revenuePanel = (feeEvents === null ? `<p class='form-hint'>${escHtml(HEADCOUNT_FEES_UNAVAILABLE_TEXT)}</p>` : '')
    + _renderRevenuePanel(periodRows.concat(monthlyRowsInRange(feeRows, start, end)));
  const segmentPanel = _renderSegmentationPanel(people);
  const endDatesPanel = _renderEndDatesPanel(people);
  const now      = new Date();
  const thisY    = now.getFullYear();
  const yearOpts = [thisY, thisY - 1].map(y =>
    `<option value='${y}' ${_dashFilter.year===y?'selected':''}>${y}</option>`).join('');
  const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const maxMonth = _dashFilter.year === thisY ? now.getMonth() : 11;
  const monthOpts = `<option value=''>All</option>` +
    monthNames.slice(0, maxMonth + 1).map((name, i) =>
      `<option value='${i}' ${_dashFilter.month===i?'selected':''}>${name}</option>`).join('');
  const quarterOpts = `<option value=''>All</option>` +
    [1,2,3,4].map(q =>
      `<option value='${q}' ${_dashFilter.quarter===q?'selected':''}>Q${q}</option>`).join('');
  const periodBtns = `
    <div style='display:flex;gap:16px;flex-wrap:wrap;align-items:flex-end'>
      <div class='form-group' style='min-width:100px'>
        <label>Year</label>
        <select${actOn('change', 'pdashYearChanged', ACT_VALUE)}>${yearOpts}</select>
      </div>
      <div class='form-group' style='min-width:100px'>
        <label>Month</label>
        <select${actOn('change', '_setDashMonth', ACT_VALUE)}>${monthOpts}</select>
      </div>
      <div class='form-group' style='min-width:100px'>
        <label>Quarter</label>
        <select${actOn('change', '_setDashQuarter', ACT_VALUE)}>${quarterOpts}</select>
      </div>
    </div>`;

  main.innerHTML = `
<div class='page-header'>
      <h2>People Dashboard</h2>
      <button class='print-btn'${act('printPage', 'People Dashboard', true, 'People')}>⎙ Export PDF</button>
    </div>

    ${kpiStrip}

    ${utilLineGraph}

 <div style='margin-bottom:24px'>${periodBtns}</div>

        <div style='display:grid;grid-template-columns:40fr 60fr;gap:24px;margin-bottom:32px'>
      <div class='print-avoid-break ppl-card'>
        ${utilisPanel}
      </div>
      <div class='print-avoid-break ppl-card'>
        <div class='page-header' style='margin-bottom:12px'>
          <h3 class='ppl-card-h3'>Estimated Revenue</h3>
        </div>
        ${revenuePanel}
      </div>
    </div>

      <div class='print-avoid-break ppl-card'>
      <div class='page-header' style='margin-bottom:12px'>
        <h3 class='ppl-card-h3'>Workforce Segmentation</h3>
      </div>
      ${segmentPanel}
    </div>
    <div class='print-avoid-break ppl-card ppl-card--mt'>
      <div class='page-header' style='margin-bottom:12px'>
        <h3 class='ppl-card-h3'>Upcoming Employee End Dates</h3>
      </div>
      ${endDatesPanel}
    </div>`;
  if (window.lucide) lucide.createIcons();   // N-417: empty-state icons
}

async function _setDashYear(year) {
  _dashFilter.year = year;
  // Clamp month if switching to current year and selected month is in the future
  const now = new Date();
  if (year === now.getFullYear() && _dashFilter.month !== null && _dashFilter.month > now.getMonth()) {
    _dashFilter.month = now.getMonth();
  }
  await renderPeopleDashboard();
}
async function _setDashMonth(value) {
  _dashFilter.month   = value !== '' ? +value : null;
  _dashFilter.quarter = null;  // clear quarter
  await renderPeopleDashboard();
}
async function _setDashQuarter(value) {
  _dashFilter.quarter = value !== '' ? +value : null;
  _dashFilter.month   = null;  // clear month
  await renderPeopleDashboard();
}

// N-302c: delegated actions for the period selectors (js/actions.js). The year
// select passed +this.value, so the wrapper keeps the numeric coercion.
registerActions({
  pdashYearChanged: (value) => _setDashYear(+value),
  _setDashMonth,
  _setDashQuarter,
});
