// js/risk-logic.js — Director Mobile Risk screen: the rules (N-594 / MOB-4)
// Pure: no DOM, no Graph, no storage, declarations only. Nothing in this file is a metric, filter or row rule of its own: each section
// calls the function that already owns it (sla-engine.js slaProjectResults / slaPortfolioModel / slaPanelModel, analytics.js
// roleFlagReasons / projectHealthCounts / flaggedShareRAG, rejection-engine.js rejectionIntelPageModel / rejectionIntelProjectStrip)
// and only selects, groups, sorts and words the result. Copy, caps and orders are CONFIG.RISK (risk-config.js).
// Needs, at call time: config.js, risk-config.js, utils.js, headcount.js, analytics.js, sla-targets.js, sla-engine.js,
// briefing-logic.js (briefingDateOf). The two rejection functions need the lazy `rejection` bundle (rejection-engine.js).
//
// Slots (riskModel). undefined = not loaded yet (state 'pending'), null = the read failed (state 'unavailable'): a failed read is
// never drawn as zero (N-138).
//   core    { projects, roles, activity, placements, headcount, slaRows, stageRows, rejectedOffers } (getSlaRollupInputs)
//   today   'YYYY-MM-DD' (passed in; the engines get briefingDateOf(today))

function _riskFill(tpl, vars) {
  return String(tpl == null ? '' : tpl).replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] != null ? String(vars[k]) : ''));
}

function _riskNum(v) {
  return Number(v).toLocaleString('en-GB', { maximumFractionDigits: 2 });
}

// 'GBP 64,750' (or just the number when there is no currency). The same text the desktop strip prints; that helper sits in
// rejection-intel.js (a *-ui.js file that never loads on a phone).
function riskMoneyText(ccy, n) {
  return (ccy ? ccy + ' ' : '') + Number(n).toLocaleString('en-GB');
}

// The status sentence of one SLA breach row (slaPanelModel breachRows). Wording mirrors sla-panel.js _slaStatusText, minus the dates.
function riskBreachText(row) {
  const T = CONFIG.RISK.TEXT;
  const weekly = row.metric === SLA_WEEKLY_METRIC_KEY;
  const target = slaFormatTarget(row.target, { unit: weekly ? 'per week' : 'days' });
  if (weekly) {
    const worst = row.worstAvg === null ? '' : _riskFill(T.slaWorst, { avg: _riskNum(row.worstAvg) });
    return _riskFill(row.ongoing ? T.slaOngoingWeekly : T.slaEnded, { worst, target });
  }
  const has = row.value !== null && row.value !== undefined;
  const days = has ? _riskNum(row.value) : '';
  return row.ongoing
    ? _riskFill(T.slaOngoing, { days: has ? _riskFill(T.slaOngoingDays, { days }) : '', target })
    : _riskFill(T.slaLate, { days: has ? _riskFill(T.slaLateDays, { days }) : '', target });
}

// "3 of 4 hires on target · 2 running" for one slaPanelModel metric (mirrors sla-panel.js _slaCountsText).
function riskCountsText(m) {
  const T = CONFIG.RISK.TEXT;
  const evaluated = m.met + m.breached;
  const running = m.pending ? _riskFill(T.slaRunning, { n: m.pending }) : '';
  if (!evaluated) return _riskFill(T.slaCountsNone, { noun: m.noun, running });
  return _riskFill(T.slaCounts, { met: m.met, evaluated, noun: m.noun, running });
}

function _riskSection(key, state) {
  return { key, state, count: 0, rows: [] };
}

const _RISK_RAG_RANK = { red: 0, amber: 1, green: 2, grey: 3 };

function _riskProjectName(p) {
  return (p && (p.CustomerName || p.Title)) || (p ? 'Project ' + p.id : '');
}

// One row per ongoing SLA breach, in portfolio order (worst project first), each project's breaches ongoing-first (the panel model's order).
function _riskSlaRows(core, projects, results, portfolio, date) {
  const rows = [];
  portfolio.rows.forEach(prow => {
    if (!prow.ongoingBreaches) return;
    const panel = slaPanelModel({ result: results[prow.projectId], roles: core.roles, headcount: core.headcount,
      periodKey: CONFIG.SLA.ROLLUP_PERIOD, today: date });
    (panel ? panel.breachRows : []).filter(r => r.ongoing).forEach(r => rows.push({
      key: prow.projectId + ':' + r.key, projectId: prow.projectId, project: prow.name,
      title: r.roleLabel + (r.hireLabel ? ' · ' + r.hireLabel : ''), metricLabel: r.metricLabel, status: riskBreachText(r),
      // N-613: the numbers behind the sentence, for the digest's day counts and its comparison with the last send.
      // N-613.1: the role and the hire apart (title joins them), so the digest can drop the hire label when a role has one hire.
      roleLabel: r.roleLabel, hireLabel: r.hireLabel || '',
      roleId: r.roleId, metric: r.metric, weekly: r.metric === SLA_WEEKLY_METRIC_KEY, value: r.value, target: r.target,
      worstAvg: r.worstAvg, breachDay: r.breachDay,
    }));
  });
  return rows;
}

// Open roles that are flagged now, selected exactly as briefingFlags does (isOpenPipelineStage, openSince), each through roleFlagReasons.
// Behind pace is information only (N-274) and is not a flag. Stalled first (most days over budget first), then conversion only (role label).
function _riskFlaggedRows(core, projectById, date) {
  const T = CONFIG.RISK.TEXT;
  const open = (core.roles || []).filter(r => isOpenPipelineStage(r.Stage));
  const openSince = oldestOpenHeadcountIndex(core.headcount || [], core.placements || []);
  const hist = groupStageHistoryByRole(core.stageRows || []);
  const rows = [];
  open.forEach(role => {
    const acts = (core.activity || []).filter(a => String(a.RoleIDLookupId) === String(role.id));
    const r = roleFlagReasons(role, acts, hist, date, { openSince });
    if (!r.flagged) return;
    const pid = projectIdForRole(role);
    const proj = pid === null ? null : projectById.get(String(pid));
    const reasons = [];
    if (r.stuck) reasons.push(_riskFill(T.flagStalled, { days: r.daysInStage, stage: role.Stage, budget: r.stageBudget }));
    if (r.conversion) reasons.push(T.flagConversion);
    rows.push({
      roleId: String(role.id), title: headcountRoleLabel(role), projectId: proj ? String(proj.id) : null,
      project: proj ? _riskProjectName(proj) : T.otherProject, reasons,
      stalled: !!r.stuck, overBudget: r.stuck ? r.daysInStage - r.stageBudget : 0,
      // N-613: the numbers behind the reasons, for the digest's comparison with the last send.
      stage: role.Stage, daysInStage: r.daysInStage, stageBudget: r.stageBudget, stuck: !!r.stuck, conversion: !!r.conversion,
    });
  });
  rows.sort((a, b) => (b.stalled - a.stalled) || (b.overBudget - a.overBudget) || a.title.localeCompare(b.title));
  return rows;
}

// One card per project the SLA roll-up lists, worst first (presentation order only).
function _riskProjectCards(core, projects, portfolio, date) {
  const T = CONFIG.RISK.TEXT;
  const openSince = oldestOpenHeadcountIndex(core.headcount || [], core.placements || []);
  const hist = groupStageHistoryByRole(core.stageRows || []);
  const slaById = new Map(portfolio.rows.map(r => [r.projectId, r]));
  const cards = projects.map(p => {
    const id = String(p.id);
    const roles = (core.roles || []).filter(r => String(projectIdForRole(r)) === id);
    const t = projectHealthCounts(roles, core.activity || [], hist, openSince, date);
    const sla = slaById.get(id) || null;
    const slaRag = sla ? sla.rag : 'grey';
    return {
      projectId: id, name: _riskProjectName(p), open: t.open, flagged: t.flagged, behind: t.behind,
      healthRag: flaggedShareRAG(t.flagged, t.open), slaRag, ongoingBreaches: sla ? sla.ongoingBreaches : 0,
      slaSummary: sla ? sla.summary : T.notRated, quiet: t.open === 0 && slaRag === 'grey',
    };
  });
  cards.sort((a, b) =>
    (Math.min(_RISK_RAG_RANK[a.healthRag], _RISK_RAG_RANK[a.slaRag]) - Math.min(_RISK_RAG_RANK[b.healthRag], _RISK_RAG_RANK[b.slaRag])) ||
    (b.ongoingBreaches - a.ongoingBreaches) || (b.flagged - a.flagged) || a.name.localeCompare(b.name));
  return cards;
}

// The three list sections from the portfolio inputs. -> { asOf, sla, flagged, projects }, each { key, state, count, rows }.
function riskModel({ core, today } = {}) {
  const day = today || localDayISO();
  const keys = ['sla', 'flagged', 'projects'];
  if (core === undefined || core === null) {
    const out = { asOf: day };
    keys.forEach(k => { out[k] = _riskSection(k, core === null ? 'unavailable' : 'pending'); });
    return out;
  }
  const date = briefingDateOf(day);
  const projects = core.projects || [];
  const results = slaProjectResults({ projects, slaRows: core.slaRows, roles: core.roles, headcount: core.headcount,
    placements: core.placements, stageRows: core.stageRows, activity: core.activity, rejectedOffers: core.rejectedOffers, today: date });
  const portfolio = slaPortfolioModel({ projects, results, periodKey: CONFIG.SLA.ROLLUP_PERIOD, today: date });
  const projectById = new Map(projects.map(p => [String(p.id), p]));
  const sla = _riskSection('sla', 'ok');
  sla.rows = _riskSlaRows(core, projects, results, portfolio, date);
  const flagged = _riskSection('flagged', 'ok');
  flagged.rows = _riskFlaggedRows(core, projectById, date);
  const cards = _riskSection('projects', 'ok');
  cards.rows = _riskProjectCards(core, projects, portfolio, date);
  [sla, flagged, cards].forEach(s => { s.count = s.rows.length; });
  return { asOf: day, sla, flagged, projects: cards };
}

// One project's detail, or null when the id is not on the list. SLA metrics and breach rows come from slaPanelModel (null result =
// a project type with no SLA: hasTargets false).
function riskProjectDetail(model, core, projectId, today) {
  if (!model || !core) return null;
  const id = String(projectId);
  const card = model.projects.rows.find(c => c.projectId === id);
  if (!card) return null;
  const p = (core.projects || []).find(x => String(x.id) === id);
  const date = briefingDateOf(today || model.asOf || localDayISO());
  const results = slaProjectResults({ projects: [p], slaRows: core.slaRows, roles: core.roles, headcount: core.headcount,
    placements: core.placements, stageRows: core.stageRows, activity: core.activity, rejectedOffers: core.rejectedOffers, today: date });
  const panel = results[id] ? slaPanelModel({ result: results[id], roles: core.roles, headcount: core.headcount,
    periodKey: CONFIG.SLA.ROLLUP_PERIOD, today: date }) : null;
  const metrics = panel ? panel.metrics.map(m => ({
    key: m.key, label: m.label, target: slaFormatTarget(m.target, m), rated: m.pct !== null, pct: m.pct, rag: m.rag,
    counts: m.target === null ? '' : riskCountsText(m), ongoing: m.ongoing, hasTarget: m.target !== null,
  })) : [];
  const breachRows = panel ? panel.breachRows.map(r => ({
    key: r.key, ongoing: r.ongoing, title: r.roleLabel + (r.hireLabel ? ' · ' + r.hireLabel : ''),
    metricLabel: r.metricLabel, status: riskBreachText(r),
  })) : [];
  return {
    projectId: id, name: card.name, card, hasTargets: !!(panel && panel.hasTargets), slaRag: panel ? panel.rag : 'grey',
    metrics, breachRows, gapNotes: panel ? panel.gapNotes : [],
    flaggedRows: model.flagged.rows.filter(r => r.projectId === id),
  };
}

// The gap sentence of a rejection cluster / strip, with a direction glyph ("▼ 12% below benchmark").
function _riskGapText(gap) {
  const T = CONFIG.RISK.TEXT;
  if (!gap) return null;
  return (gap.direction === 'below' ? T.stripGapBelow : gap.direction === 'above' ? T.stripGapAbove : '') + gap.text;
}

function _riskFiguresText(f) {
  return f ? riskMoneyText(f.ccy, f.offerMedian) + ' vs ' + Number(f.benchMedian).toLocaleString('en-GB') : null;
}

// The portfolio rejection strip, composed from rejectionIntelPageModel (dim project). empty = no rejections at all; claim false = under
// minRejections (no conclusions drawn). A caller that did not pass includeFigures gets a model with no amount in it.
function riskRejectionStrip({ summary, projects, includeFigures, benchmarkUnavailable } = {}) {
  const T = CONFIG.RISK.TEXT;
  const m = rejectionIntelPageModel({ summary, projects, dim: 'project', includeFigures, benchmarkUnavailable, weeks: 0 });
  const n = m.totals.n;
  const min = CONFIG.REJECTION_INTEL.minRejections;
  const base = { n, claim: n >= min, minRejections: min, benchmarkUnavailable: m.benchmarkUnavailable, empty: n === 0,
    headline: n === 1 ? T.stripCountOne : _riskFill(T.stripCount, { n }), topReason: null, topProjects: [] };
  if (n === 0) return base;
  if (!base.claim) return Object.assign(base, { notEnough: _riskFill(T.stripNotEnough, { min }) });
  let top = null;
  m.reasons.forEach(r => { if (r.n > 0 && r.sharePct !== null && (top === null || r.n > top.n)) top = r; });
  base.topReason = top ? _riskFill(T.stripTopReason, { reason: top.reason, pct: top.sharePct, n }) : null;
  base.topProjects = m.clusters.slice(0, CONFIG.RISK.CAPS.TOP_PROJECTS).map(c => ({
    projectId: c.key === '' || c.key === null || c.key === undefined ? null : String(c.key), label: c.label, n: c.n,
    reason: c.claim ? c.topReason : null, gap: _riskGapText(c.gap), figures: _riskFiguresText(c.figures),
  }));
  return base;
}

// One project's rejection strip: rejectionIntelProjectStrip unchanged, worded for the phone. -> { empty, notEnough, lines: [text] }.
function riskProjectStrip({ summary, projectId, includeFigures, benchmarkUnavailable } = {}) {
  const T = CONFIG.RISK.TEXT;
  const s = rejectionIntelProjectStrip({ summary, projectId, includeFigures, benchmarkUnavailable });
  if (s.empty) return { empty: true, notEnough: null, lines: [] };
  const lines = [];
  if (s.claim && s.topReason) lines.push(_riskFill(T.stripTopReason, { reason: s.topReason, pct: s.topSharePct, n: s.n }));
  if (s.gap) {
    const gap = _riskGapText(s.gap);
    lines.push(s.figures
      ? _riskFill(T.stripOffersFig, { gap, offer: riskMoneyText(s.figures.ccy, s.figures.offerMedian), bench: Number(s.figures.benchMedian).toLocaleString('en-GB') })
      : _riskFill(T.stripOffers, { gap }));
  } else if (s.benchmarkUnavailable) lines.push(T.stripNoBenchmark);
  if (s.worstStep) lines.push(_riskFill(T.stripWeakest, { from: s.worstStep.from, to: s.worstStep.to, pct: s.worstStep.ratePct, prior: s.worstStep.priorPct }));
  return { empty: false, notEnough: lines.length ? null : _riskFill(T.stripNotEnough, { min: s.minRejections }), lines };
}
