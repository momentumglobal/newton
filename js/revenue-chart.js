// js/revenue-chart.js — shared Revenue Tracking chart renderer.
// Pure presentation: no network I/O, no DOM access. Depends only on
// CONFIG.REVENUE_THRESHOLDS, computeMonthlyRevenueForYear() and
// computeMonthlyForecastRevenueForYear() (both in utils.js).
// Loaded by sales.html (Revenue Tracking page) and command-centre.html
// (Revenue tile expanded detail).
// N-257: thresholds are neutral dashed lines (_chartThresholdSvg), not RAG
// bands; only booked months to date below amber are drawn in the danger colour.
// N-623: feeEvents (getHeadcountFeeEvents) add the Exec Search / MG AI fees per
// headcount; null = the fee read failed, so the chart says the fees are missing.

function _fmtGBPk(v) {
  return '£' + Math.round(v).toLocaleString('en-GB');
}

// ── Revenue Line Graph (mirrors People > Team Utilisation) ────────
function _renderRevenueLineGraph(assignments, year, salesForecasts, feeEvents = []) {
  const MONTH_LABELS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const revenue = computeMonthlyRevenueForYear(assignments, year, feeEvents || []); // array[12]
  const forecastRev = computeMonthlyForecastRevenueForYear(salesForecasts || [], year);

  // Combined (estimated + forecast) series, used from the fork month onward
  const combined = revenue.map((v, i) => v + forecastRev[i]);

  // Fork at the current calendar month (same index rule for all years)
  const forkIdx = new Date().getMonth();

  const green = CONFIG.REVENUE_THRESHOLDS.green;
  const amber = CONFIG.REVENUE_THRESHOLDS.amber;

  // Dynamic y-axis: top is 10% above the higher of (max month, combined, green band)
  const dataMax = Math.max(...revenue, ...combined, green);
  const yMax    = Math.ceil((dataMax * 1.1) / 25000) * 25000; // round to £25k

  const W = 900, H = 240;
  const PAD = { top: 10, right: 72, bottom: 32, left: 64 }; // right: threshold-label gutter (N-257a)
  const chartW = W - PAD.left - PAD.right;
  const chartH = H - PAD.top  - PAD.bottom;

  const xOf = (i) => PAD.left + (i / 11) * chartW;
  const yOf = (v) => PAD.top + chartH - (Math.min(v, yMax) / yMax) * chartH;

  // Gridlines every £50k
  const gridVals = [];
  for (let v = 0; v <= yMax; v += 50000) gridVals.push(v);
  const gridLines = _chartGridSvg(PAD.left, W, PAD.right,
    gridVals.map(v => ({ y: yOf(v), label: `£${(v / 1000).toFixed(0)}k` })));

  const xLabels = MONTH_LABELS.map((lbl, i) =>
    `<text x='${xOf(i)}' y='${PAD.top + chartH + 18}' text-anchor='middle'
           class='nt-chart-tick'>${lbl}</text>`
  ).join('');

  // N-257: neutral threshold lines replace the green/amber/red bands.
  const thresholds = _chartThresholdSvg(PAD.left, W, PAD.right, [
    { y: yOf(green), label: 'On track ≥', value: _fmtGBPk(green), place: 'above' },
    { y: yOf(amber), label: `${CONFIG.RAG_MARKERS.red.label} <`, value: _fmtGBPk(amber), place: 'below' },
  ]);

  const linePts = revenue
    .map((v, i) => `${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`)
    .join(' ');
  const line = `<polyline points='${linePts}' class='nt-chart-line'
                  style='--nt-chart-color:var(--chart-1)'/>`;

  // Dashed forecast line: forks at forkIdx (shares that point with the solid
  // line), runs to Dec. Only drawn if any forecast revenue exists from the
  // fork month onward.
  const hasForecast = forecastRev.slice(forkIdx).some(v => v > 0);
  const forecastPts = combined
    .map((v, i) => ({ v, i }))
    .filter(p => p.i >= forkIdx)
    .map(p => `${xOf(p.i).toFixed(1)},${yOf(p.v).toFixed(1)}`)
    .join(' ');
  const forecastLine = hasForecast && forecastPts.includes(' ')
    ? `<polyline points='${forecastPts}' class='nt-chart-line nt-chart-line--dashed'
                style='--nt-chart-color:var(--chart-2)'/>`
    : '';

  // N-257: a booked month to date below amber is the exception worth flagging
  // — larger dot (size is the non-colour cue) in the danger colour. Future
  // months are expected to be under-booked; the forecast line covers them.
  const dots = revenue.map((v, i) => {
    const below = i <= forkIdx && v < amber;
    return `
    <circle cx='${xOf(i).toFixed(1)}' cy='${yOf(v).toFixed(1)}'
            r='${below ? 4.5 : 3.5}' class='nt-chart-dot--ring' style='--nt-chart-color:${below ? 'var(--status-danger)' : 'var(--chart-1)'}'>
      <title>${MONTH_LABELS[i]} ${year}: ${_fmtGBPk(v)}${below ? ` · below ${_fmtGBPk(amber)}` : ''}</title>
    </circle>`;
  }).join('');

  const forecastDots = hasForecast
    ? combined.map((v, i) => ({ v, i }))
        .filter(p => p.i > forkIdx && forecastRev[p.i] > 0)
        .map(p => `
          <circle cx='${xOf(p.i).toFixed(1)}' cy='${yOf(p.v).toFixed(1)}'
                  r='3' class='nt-chart-dot--hollow' style='--nt-chart-color:var(--chart-2)' opacity='0.85'>
            <title>${MONTH_LABELS[p.i]} ${year}: ${_fmtGBPk(p.v)} (est. + forecast)</title>
          </circle>`).join('')
    : '';

  return `
      <div class='print-avoid-break' style='background:var(--surface);border:1px solid var(--border);border-radius:6px;
                padding:20px 20px 12px;margin-bottom:24px'>
      <div style='font-size:13px;font-weight:700;color:var(--brand-tertiary);margin-bottom:8px'>
        Estimated Monthly Revenue ${year}</div>
      ${feeEvents === null ? `<p class='form-hint'>${escHtml(HEADCOUNT_FEES_UNAVAILABLE_TEXT)}</p>` : ''}
      <svg viewBox='0 0 ${W} ${H}' class='chart-in' style='width:100%;height:auto;display:block'
           xmlns='http://www.w3.org/2000/svg'>
        ${gridLines}
        ${thresholds}
        ${xLabels}
        ${line}
        ${forecastLine}
        ${dots}
        ${forecastDots}
      </svg>
      ${_chartLegendHtml([
        { color: 'var(--chart-1)', label: 'Estimated (booked)' },
        { color: 'var(--chart-2)', dashed: true, label: 'Estimated + Forecast' },
        { color: 'var(--text-muted)', dashed: true, label: 'Thresholds' },
        { color: 'var(--status-danger)', dot: true, label: `Booked month below ${_fmtGBPk(amber)}` },
      ])}
    </div>`;
}
