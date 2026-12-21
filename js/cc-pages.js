// js/cc-pages.js

// ── Main renderer ──────────────────────────────────────────────────
async function renderCCOverview(container) {
  container.innerHTML = dashboardSkeleton(4);
  const [allRoles, allActs13, forecasts, assigns, people, allProjects, snapshots, allStageRows, allHeadcount, placementIds, bizGoals, bizActions, feeEvents] = await Promise.all([
    getAllRoles(),
    getActivityForAnalytics(13),
    getItems('SalesForecasts'),
    getItems('Assignments'),
    getPeople(false),
    getItems('Projects'),
    getItems('Snapshots'),
    getRoleStageHistory().catch(e => { console.warn('N-274: stage history read failed', e); return []; }),
    getAllHeadcount().catch(e => { console.warn('N-309: headcount read failed', e); return []; }),
    getPlacementHeadcountIds().catch(e => { console.warn('N-309: placement headcount read failed', e); return []; }),
    // N-534: null = the read failed (the tile says so); a denied list reads as [] and wasListDenied() tells them apart.
    getBusinessGoals().catch(e => { console.warn('N-534: goals read failed', e); return null; }),
    getBusinessActions().catch(e => { console.warn('N-534: actions read failed', e); return null; }),
    getHeadcountFeeEvents(),   // N-623: Exec Search / MG AI fees per headcount; never throws, null = unavailable
  ]);
  // N-274: time-in-stage flag. Health reads 13 weeks of activity —
  // isRoleFlagged windows its conversion rule to ROLE_FLAG.conversion itself.
  // N-285: read straight after the Promise.all — see wasListDenied().
  const forecastsDenied = wasListDenied('SalesForecasts');
  const goalsTile = ccGoalsTileHTML(bizGoals, bizActions);   // N-534: reads wasListDenied() here too
  // N-333: every tile and the Project Health detail are client-only — the
  // internal project is filtered out once, here. Revenue / Utilisation read
  // forecasts + assignments + people, which are untouched.
  const { roles, activity: acts13, projects, stageRows, headcount } = excludeInternalProjectData(
    { roles: allRoles, activity: allActs13, projects: allProjects, stageRows: allStageRows, headcount: allHeadcount },
    { projects: allProjects });
  const stageHistory = groupStageHistoryByRole(stageRows);
  // N-309: behind-pace measured from each pipeline's oldest open headcount.
  // (The unused historical-placements read that stood here was removed — S-7.)
  const openSince = oldestOpenHeadcountIndex(headcount, placementIds);
  const ragHealth = computeProjectHealthRAG(roles, acts13, stageHistory);
  // N-274 decision (2 Oct 2026): the People tile stays unrated (grey) for a
  // quarter of time-in-stage data; thresholds are then set on observed rates.
  const ragPeople = 'grey';
  // N-285: no forecast access = no data, not a red result.
  const ragUtil    = forecastsDenied ? 'grey' : computeUtilisationRAG(forecasts, assigns, people);
  const ragRevenue = forecastsDenied ? 'grey' : computeRevenueRAG(forecasts, assigns, feeEvents || []);
  // N-108: company-wide flagged-role trend, Health tile only — see the
  // Scope note in specs/N-108.md for why Revenue/People/Utilisation don't
  // get one.
  const healthTrendHTML = _ccTrendArrowHTML(computeHealthTrend(snapshots)) + _ccHealthTrendTooltipHTML();

  container.innerHTML = `
    <div class="page-header">
      <h2>MG Command Centre</h2>
    </div>
    <div class="cc-grid" id="cc-grid">
      ${ccTileHTML('revenue', 'Revenue', ragRevenue, forecastsDenied ? CONFIG.CC_FORECAST_DENIED_TEXT : ccRevenueStats(forecasts, assigns, feeEvents || []))}
      ${ccTileHTML('health', 'Project Health', ragHealth, ccHealthStats(roles, acts13, stageHistory, openSince), healthTrendHTML)}
      ${ccTileHTML('people', 'People', ragPeople, ccPeopleStats(roles, acts13, stageHistory))}
      ${ccTileHTML('util',   'Utilisation',    ragUtil,   forecastsDenied ? CONFIG.CC_FORECAST_DENIED_TEXT : ccUtilStats(forecasts, assigns, people))}
      ${goalsTile}
    </div>`;

  const grid = document.getElementById('cc-grid');
  // allRoles / allProjects (unfiltered) map the detail's later reads (N-333).
  grid._data = { roles, acts13, stageHistory, openSince, forecasts, assigns, people, projects, allRoles, allProjects, feeEvents };
  attachTileExpand(grid);
}

// ── Tile HTML ──────────────────────────────────────────────────────
function ccTileHTML(id, title, rag, statsHTML, trendHTML = '') {
  // N-254: red/amber tiles get a glyph + label chip (non-colour cue).
  const marker = ragMarkerHTML(rag, { label: true });
  const statusHTML = marker ? `<div class="cc-tile__status">${marker}</div>` : '';
  return `
    <div class="cc-tile cc-tile--${rag}" data-tile="${id}">
      <button class="cc-close"${act('ccCollapseTile.stop', ACT_EL)}>✕</button>
      ${statusHTML}
      <div class="cc-tile__title">${title}${trendHTML}</div>
      <div class="cc-tile__stats">${statsHTML}</div>
      <div class="cc-tile__detail" style="display:none"></div>
    </div>`;
}

// ── Expand / collapse ──────────────────────────────────────────────
function attachTileExpand(grid) {
  grid.querySelectorAll('.cc-tile:not(.cc-tile--link)').forEach(tile => {   // N-534: the Goals tile is a link, it never expands
    tile.addEventListener('click', e => {
      if (e.target.classList.contains('cc-close')) return;
      if (grid.classList.contains('cc-grid--expanded')) return;
      grid.classList.add('cc-grid--expanded');
      tile.classList.add('cc-tile--active');
      loadTileDetail(tile, grid._data);
    });
  });
}

function collapseTile(grid) {
  grid.classList.remove('cc-grid--expanded');
  grid.querySelectorAll('.cc-tile').forEach(t => {
    t.classList.remove('cc-tile--active');
    t.querySelector('.cc-tile__detail').style.display = 'none';
  });
}

// N-302e: the tile's close button (js/actions.js). Registered with .stop in the markup.
function ccCollapseTile(el) {
  collapseTile(el.closest('.cc-grid'));
}

registerActions({
  ccCollapseTile,
});

function loadTileDetail(tile, data) {
  const id = tile.dataset.tile;
  const el = tile.querySelector('.cc-tile__detail');
  el.style.display = 'block';
  if (id === 'health') renderHealthDetail(el, data);   // N-336: async, renders into el
  if (id === 'people') el.innerHTML = renderPeopleDetail(data);
  if (id === 'util')    el.innerHTML = renderUtilDetail(data);
  if (id === 'revenue') el.innerHTML = renderRevenueDetail(data);
  if (window.lucide) lucide.createIcons();   // N-417: the empty-state icons
}

// ── Goals & Actions tile (N-534) ───────────────────────────────────
// A link to the Goals & Actions page (#goals is routed by handleCCDeepLink), not an expandable tile: no close button, and
// the empty detail div (hidden by CSS) only keeps collapseTile() safe. goals / actions = rows, or null when the read failed.
function ccGoalsTileHTML(goals, actions) {
  const L = CONFIG.BIZGOALS.LISTS;
  const denied = wasListDenied(L.GOALS) || wasListDenied(L.ACTIONS);
  const t = goals && actions && !denied ? bizgoalsOverviewTile({ goals, actions, today: new Date() }) : null;
  const rag = t ? t.rag : 'grey';
  const marker = ragMarkerHTML(rag, { label: true });   // N-254: red / amber get the glyph + label
  const statusHTML = marker ? `<div class="cc-tile__status">${marker}</div>` : '';
  return `
    <a class="cc-tile cc-tile--${rag} cc-tile--link" data-tile="goals" href="#goals">
      ${statusHTML}
      <div class="cc-tile__title">Goals &amp; Actions</div>
      <div class="cc-tile__stats">${ccGoalsTileText(t, denied)}</div>
      <div class="cc-tile__detail"></div>
    </a>`;
}

function ccGoalsTileText(t, denied) {
  if (denied) return 'No access to Goals &amp; Actions data';
  if (!t) return 'Goals &amp; Actions unavailable';
  const goalsLine = t.open
    ? `${t.red} Red · ${t.amber} Amber · ${t.green} Green${t.unrated ? ` · ${t.unrated} unrated` : ''}`
    : `No open goals for ${t.year}`;
  const n = t.actionsOverdue;
  return `${goalsLine}<br>${n ? `${n} overdue action${n === 1 ? '' : 's'}` : 'No overdue actions'}`;
}

// ── Headline stats (at-a-glance tile summary) ──────────────────────
function ccHealthStats(roles, activity, stageHistory, openSince) {
  // N-391: counts from projectHealthCounts() (analytics.js).
  const t = projectHealthCounts(roles, activity, stageHistory, openSince);
  return `${t.open} open roles · ${t.flagged} flagged · ${t.behind} behind ${CONFIG.ANALYTICS_BENCHMARKS.timeToHireDays}-day pace`;
}

function ccPeopleStats(roles, activity, stageHistory) {
  const open = roles.filter(r => !ACTIVE_STAGES.includes(r.Stage));
  const tps = [...new Set(open.flatMap(r => tpList(r.TalentPartner)))];
  const flagged = tallyRoleFlags(open, activity, stageHistory).flagged;
  return `${tps.length} Talent Partners · ${flagged} flagged roles`;
}

function ccUtilStats(forecasts, assigns, people) {
  const { known, forecast } = utilisationForecastCalc(forecasts, assigns, people);
  return `${(known * 100).toFixed(0)}% now · ${(forecast * 100).toFixed(0)}% forecast (next 3 months)`;
}

// ── Revenue tile ────────────────────────────────────────────────────
// Reuses the Revenue Tracking helpers (utils.js) and chart (revenue-chart.js).
// Current month = estimated only; 3-month forecast = avg of est. + forecast
// over the current month + next 2.
function ccRevenueStats(forecasts, assigns, feeEvents = []) {
  const { thisMonth, forecast } = revenueForecastCalc(forecasts, assigns, feeEvents);
  return `${_fmtGBPk(thisMonth)} this month · ${_fmtGBPk(forecast)} avg forecast (next 3 months)`;
}
// N-323: revenueForecastCalc() and computeRevenueRAG() moved to analytics.js
// (shared with the home Command Centre banner).

function renderRevenueDetail(data) {
  const { assigns, forecasts, feeEvents } = data;
  const year = new Date().getFullYear();
  return _renderRevenueLineGraph(assigns, year, forecasts, feeEvents);   // N-623: null shows the "fees unavailable" note
}

// ── RAG logic ──────────────────────────────────────────────────────
// N-391: computeProjectHealthRAG() moved to analytics.js.

// ── Health tile trend (N-108) ─────────────────────────────────────
// Company-wide flagged-role rate, week over week, from Snapshots.
// NOTE: Snapshots only ever contains active-project rows (N-085's writer
// calls getProjects(true)), while the live tile above reads getAllRoles()
// -- every role, including archived-project ones. The trend is therefore
// scoped slightly narrower than "now". Pre-existing gap, not introduced here.
function computeHealthTrend(snapshots) {
  const byWeek = {};
  snapshots.forEach(s => {
    if (!s.WeekEndingDate || s.OpenRoles == null || s.FlaggedCount == null) return;
    const wk = spDateIn(s.WeekEndingDate);
    if (!byWeek[wk]) byWeek[wk] = { openRoles: 0, flagged: 0 };
    byWeek[wk].openRoles += s.OpenRoles;
    byWeek[wk].flagged   += s.FlaggedCount;
  });
  const weeks = Object.keys(byWeek)
    .sort()
    .map(wk => ({ week: wk, pct: byWeek[wk].openRoles > 0 ? byWeek[wk].flagged / byWeek[wk].openRoles : null }))
    .filter(w => w.pct !== null);

  if (weeks.length < 3) return null; // not enough history -- degrade gracefully

  const latest   = weeks[weeks.length - 1].pct;
  const previous = weeks[weeks.length - 2].pct;
  if (latest === previous) return { direction: 'flat' };
  return latest < previous
    ? { direction: 'down', improving: true }   // fewer flagged this week -- good
    : { direction: 'up',   improving: false }; // more flagged this week -- bad
}

// Arrow/dash glyph next to the Health tile title. `trend` is
// computeHealthTrend()'s return value -- null means "no arrow" (insufficient
// history), never rendered as if it were a zero-change "flat" result.
function _ccTrendArrowHTML(trend) {
  if (!trend) return '';
  if (trend.direction === 'flat') {
    return ` <span class="cc-trend-arrow cc-trend-arrow--flat" title="Unchanged vs last week">▬</span>`;
  }
  return trend.improving
    ? ` <span class="cc-trend-arrow cc-trend-arrow--down" title="Improving vs last week">▼</span>`
    : ` <span class="cc-trend-arrow cc-trend-arrow--up" title="Worsening vs last week">▲</span>`;
}

// Explainer tooltip for the Health tile trend, shown whether or not an arrow
// is currently rendered -- a TP looking at a tile with no arrow still needs
// to know the feature exists and why it isn't showing yet. Reuses the
// existing .help-tip/.help-tip-text pattern (admin.js/os-admin.js tab
// tooltips) rather than inventing a new tooltip mechanism.
function _ccHealthTrendTooltipHTML() {
  return ` <span class="help-tip">?<span class="help-tip-text">Compares this week's flagged-role rate (across all active projects) to last week's, from the Snapshots list. Needs 3+ weeks of history -- someone must run Admin > Snapshots > Write Snapshot Now weekly for it to build up.</span></span>`;
}

// N-325: utilisationForecastCalc() and computeUtilisationRAG() moved to analytics.js
// (shared with the home Command Centre banner).

// ── Expanded detail renderers ─
// N-336: one scorecard card per customer with a live Assignment, built by
// buildProjectScorecards() (analytics.js). The 52 weeks of activity (learned
// benchmarks) and placements (time to hire) aren't needed by the tiles, so
// they load on first expand and are cached on grid._data.healthExtra — a
// second expand or a window switch makes no further Graph calls.
// N-385: the detail is two independent parts - the scorecards (#cc-health-cards-wrap, which
// the window toggle re-renders) and the SLA roll-up (#cc-sla-slot, which it never touches).
function renderHealthDetail(el, data) {
  el.innerHTML = `<div id="cc-health-cards-wrap">${data.healthExtra ? _ccHealthCardsHTML(data) : skeletonList(3)}</div>
    <div class="dash-panel cc-sla" id="cc-sla-slot"></div>`;
  ccMountSlaRollup(data);
  if (data.healthExtra) return;
  const wrap = el.querySelector('#cc-health-cards-wrap');
  Promise.all([getActivityForAnalytics(52), getHistoricalPlacements()])
    .then(([rawActivity52, rawPlacements]) => {
      // N-333: client-only, mapped through the FULL role list (data.roles is
      // already filtered, so it can't identify internal rows).
      const { activity: activity52, historical: placements } = excludeInternalProjectData(
        { activity: rawActivity52, historical: rawPlacements },
        { projects: data.allProjects, roles: data.allRoles });
      data.healthExtra = { activity52, placements };
      wrap.innerHTML = _ccHealthCardsHTML(data);
      if (window.lucide) lucide.createIcons();
    })
    .catch(e => {
      console.warn('N-336: project scorecard read failed', e);
      wrap.innerHTML = `<p class="no-data">Couldn't load project scorecards: ${escHtml(e && e.message ? e.message : String(e))}</p>`;
    });
}

// N-385 (DA-5): the SLA roll-up under the scorecards. Admin / Leadership only (canViewSlaPortfolio).
// Loads its own un-windowed inputs (getSlaRollupInputs) when the detail opens, after the scorecard
// markup is in the page, and caches the model on grid._data.slaRollup so a re-expand makes no read.
// A failure shows one line in the slot; the scorecards are not affected. A result that arrives
// after the slot has been replaced is dropped.
let _ccSlaSeq = 0;
async function ccMountSlaRollup(data) {
  const slot = document.getElementById('cc-sla-slot');
  if (!slot) return;
  if (data.slaRollup) { slot.innerHTML = slaRollupHtml(data.slaRollup); return; }
  const token = String(++_ccSlaSeq);
  slot.dataset.slaToken = token;
  const live = () => { const s = document.getElementById('cc-sla-slot'); return !!s && s.dataset.slaToken === token; };
  try {
    const user = getCurrentUser();
    const role = await getEffectiveRole(user.email);
    if (!canViewSlaPortfolio(role)) { if (live()) slot.remove(); return; }
    slot.innerHTML = skeletonPanel(4);
    const inputs = await getSlaRollupInputs(user.email, { role });
    await new Promise(resolve => setTimeout(resolve, 0));   // let the scorecards paint first
    const today = new Date();
    const results = slaProjectResults(Object.assign({}, inputs, { today }));
    data.slaRollup = slaRollupModel({ projects: inputs.projects, results, today });
    if (live()) slot.innerHTML = slaRollupHtml(data.slaRollup);
  } catch (e) {
    console.warn('N-385: SLA roll-up load failed', e);
    if (live()) slot.innerHTML = slaRollupUnavailableHtml('SLA roll-up');
  }
}

function _ccHealthCardsHTML(data) {
  const { roles, stageHistory, openSince, assigns, projects, healthExtra } = data;
  const windows = CONFIG.CC_HEALTH_WINDOWS;
  const wi  = windows[data.healthWindow] ? data.healthWindow : 0;
  const now = new Date();
  const projectMap = Object.fromEntries((projects || []).map(p => [String(p.id), p.CustomerName]));

  // N-391: live, client-only customers from scorecardCustomers() (analytics.js) —
  // no internal (N-333) or no-dashboard (N-362) project.
  const customers = scorecardCustomers(assigns, data.allProjects, now);

  if (!customers.length) return emptyStateBlock({ icon: 'briefcase', message: 'No live projects found.' });

  const cards = buildProjectScorecards({
    customers, roles, projectMap, stageHistory, openSince,
    activity52: healthExtra.activity52,
    placements: healthExtra.placements,
    weeks:      windows[wi].weeks,
    today:      now,
  }).map(c => scorecardCardHTML({
    title:       c.customer,
    windowLabel: `${windows[wi].label} View`,
    healthRows:  scorecardHealthRows(c.roleHealth, 'Flagged pipelines'),
    metrics:     c.metrics,
  })).join('');

  const buttons = windows.map((w, i) => `<button type="button" class="cc-window-toggle__btn${i === wi ? ' cc-window-toggle__btn--active' : ''}" aria-pressed="${i === wi}"${act('ccHealthWindow.stop', ACT_EL, i)}>${escHtml(w.label)}</button>`).join('');
  const tip = `<span class="help-tip">?<span class="help-tip-text">Conversion, hires and time to hire cover the selected window, benchmarked against the same functions and locations on other projects. Flagged and behind-pace are each pipeline's current state, so they don't change with the window.</span></span>`;

  return `<div class="cc-health-cards">
    <div class="cc-window-toggle" role="group" aria-label="Scorecard window">${buttons}${tip}</div>
    <div class="scorecard-grid">${cards}</div>
  </div>`;
}

// N-336: window toggle (js/actions.js). Registered with .stop in the markup.
function ccHealthWindow(el, i) {
  const grid = el.closest('.cc-grid');
  grid._data.healthWindow = i;
  // N-385: only the scorecards re-render; the SLA roll-up beside them is fixed to its own period.
  document.getElementById('cc-health-cards-wrap').innerHTML = _ccHealthCardsHTML(grid._data);
  if (window.lucide) lucide.createIcons();
}

registerActions({
  ccHealthWindow,
});

function renderPeopleDetail(data) {
  const { roles, acts13, stageHistory, openSince } = data;
  const tps = [...new Set(
    roles.filter(r => !ACTIVE_STAGES.includes(r.Stage))
         .flatMap(r => tpList(r.TalentPartner))
  )];
    if (!tps.length) return emptyStateBlock({ icon: 'users', message: 'No active Talent Partners found.', variant: 'compact' });
  const rows = tps.map(tp => {
    const tpRoles = roles.filter(r => !ACTIVE_STAGES.includes(r.Stage) && tpMatches(r.TalentPartner, tp));
    const { flagged, behind } = tallyRoleFlags(tpRoles, acts13, stageHistory, undefined, { openSince });
    const name = tp.split('@')[0].replace('.', ' ').replace(/\b\w/g, c => c.toUpperCase());
    // N-274 decision (2 Oct 2026): no RAG for a quarter of data. Order by
    // flagged count, then name.
    return { flagged, name, html: `<tr>
      <td>${name}</td>
      <td class="cell-center">${flagged}/${tpRoles.length}</td>
      <td class="cell-center">${behind}</td>
      <td class="cell-center">${ragTextHTML('grey', '—')}</td>
    </tr>` };
  }).sort((a, b) => b.flagged - a.flagged || a.name.localeCompare(b.name)).map(r => r.html).join('');

  return `<table class="cc-detail-table">
    <thead><tr>
      <th>Talent Partner</th><th>Flagged / Open</th><th>Behind pace</th><th>RAG</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

function renderUtilDetail(data) {
  const { forecasts, assigns, people } = data;
  const now = new Date();
  // N-391: planned / forecast per month from utilisationOutlook() (analytics.js);
  // the label stays here.
  const months = utilisationOutlook(forecasts, assigns, people, now, 3).map(m => ({
    label:    new Date(m.year, m.month - 1, 1).toLocaleString('default', { month: 'short', year: '2-digit' }),
    planned:  m.planned,
    forecast: m.forecast,
  }));

  const t = CONFIG.UTILISATION_THRESHOLDS;
  // N-257: neutral by default — only amber/red cells carry status styling.
  const ragOf  = v => v >= t.green ? 'green' : v >= t.amber ? 'amber' : 'red';
  const fmtPct = v => `${(v * 100).toFixed(0)}%`;

  const headers      = months.map(m => `<th class="cell-center">${m.label}</th>`).join('');
  const plannedCells = months.map(m => `<td class="cell-center">${ragTextHTML(ragOf(m.planned), fmtPct(m.planned))}</td>`).join('');
  const forecastCells = months.map(m => `<td class="cell-center">${ragTextHTML(ragOf(m.forecast), fmtPct(m.forecast))}</td>`).join('');

    return `
    <table class="cc-detail-table" style="margin-top:0">
      <thead><tr><th></th>${headers}</tr></thead>
      <tbody>
        <tr><td>Planned</td>${plannedCells}</tr>
        <tr><td>Forecast</td>${forecastCells}</tr>
      </tbody>
    </table>`;
}
