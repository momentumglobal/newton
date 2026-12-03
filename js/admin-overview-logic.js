// js/admin-overview-logic.js — Admin OS Overview: flags and KPIs (N-584 / ADM-2). Pure: no DOM, no Graph.
// Loads on admin.html only, after list-growth.js / diag-retention.js and before admin-overview.js.
// Input `d` holds one slot per read, each { ok: false } when that read failed, otherwise ok: true plus the
// result object the matching Data Health fetch already returns (os-admin.js _dhFetch*), so no check is redone here:
//   lists, quality, people, system   _dhFetchLists / Quality / People / System results
//   access     { assignments, leadership }    homepage { announcement, effect }
//   retention  drSelectPurgeable() result
// A slot that did not run is a red flag, never a clean result (N-138).

const OV_SLOT_LABELS = { lists: 'Lists & capacity', quality: 'Data quality', people: 'People & access data',
  system: 'System health', access: 'Access', homepage: 'Homepage', retention: 'Diagnostics retention' };

function _ovFlag(key, count, detail) {
  const f = CONFIG.ADMIN_OS.OVERVIEW.FLAGS[key];
  return { key, severity: f.severity, label: f.label, count, detail: detail || '', sub: f.sub, panel: f.panel };
}

// Sum of `count` over a checks array ([{ key, label, count }]); null when the check did not run.
function ovChecksCount(res) {
  if (!res || res.ok === false || !Array.isArray(res.checks)) return null;
  return res.checks.reduce((n, c) => n + (c.count || 0), 0);
}

// Per-list capacity rows: { list, count, denied, forecast } (forecast from lgForecast, null without history).
function ovListCapacity(lists) {
  if (!lists || lists.ok === false) return [];
  const cfg = CONFIG.LIST_GROWTH;
  const threshold = CONFIG.LIST_ROW_COUNT_WARNING_THRESHOLD;
  const parsed = ((lists.growth && lists.growth.rows) || []).map(lgParseRow)
    .filter(p => p.monthIdx !== null).sort((a, b) => a.monthIdx - b.monthIdx);
  return lists.lists.map((l, i) => {
    const count = typeof lists.counts[i] === 'number' ? lists.counts[i] : null;
    const series = lgSeries(parsed, l, 'rows');
    const forecast = series.length && count !== null ? lgForecast(series, count, threshold, cfg) : null;
    return { list: l, count, denied: !!(lists.deniedLists && lists.deniedLists[i]), forecast };
  });
}

function _ovListFlags(lists) {
  const O = CONFIG.ADMIN_OS.OVERVIEW;
  const warn = CONFIG.LIST_ROW_COUNT_WARNING_THRESHOLD;
  const cap = ovListCapacity(lists);
  const over = cap.filter(c => c.count !== null && c.count >= O.LIST_HARD_LIMIT);
  const near = cap.filter(c => c.count !== null && c.count >= warn && c.count < O.LIST_HARD_LIMIT);
  const soon = cap.filter(c => c.forecast && c.forecast.state === 'months' && c.forecast.months <= O.FORECAST_WARN_MONTHS);
  const denied = cap.filter(c => c.denied);
  const unindexed = CONFIG.INDEX_TARGETS.filter(t => {
    const s = ((lists.statusByList || {})[t.list] || []).find(x => x.name === t.column);
    return !(s && s.indexed);
  });
  const drift = (lists.schemaResults || []).filter(r => r.checked && (r.error || r.missing.length || r.unexpected.length));
  const names = a => a.map(c => c.list).join(', ');
  const out = [];
  if (over.length) out.push(_ovFlag('listOverLimit', over.length, names(over)));
  if (drift.length) out.push(_ovFlag('schemaDrift', drift.length, drift.map(r => r.list).join(', ')));
  if (near.length) out.push(_ovFlag('listNearLimit', near.length, names(near)));
  if (soon.length) out.push(_ovFlag('listForecast', soon.length, names(soon)));
  if (unindexed.length) out.push(_ovFlag('indexMissing', unindexed.length, unindexed.map(t => t.list + '.' + t.column).join(', ')));
  if (denied.length) out.push(_ovFlag('noAccess', denied.length, names(denied)));
  return out;
}

// Open anomaly count: open impossible funnels + quiet roles + spikes. null when the check did not run.
function ovAnomalyCount(quality) {
  const a = quality && quality.anomalies;
  if (!a || !a.ok) return null;
  const r = a.result || {};
  return ((a.partition && a.partition.open) || []).length + (r.noActivity || []).length + (r.spikes || []).length;
}

function _ovQualityFlags(q) {
  const out = [];
  const wa = (q.nullProjectOk ? q.nullProjectCount : 0) + (q.nullWeekEndingOk ? q.nullWeekEndingCount : 0);
  if (!q.nullProjectOk || !q.nullWeekEndingOk) out.push(_ovFlag('checkFailed', 1, 'Data integrity'));
  if (wa) out.push(_ovFlag('waIntegrity', wa));
  [['headcountIntegrity', 'headcountIntegrity', 'Headcount integrity'],
   ['projectTeamIntegrity', 'teamIntegrity', 'Project Team integrity'],
   ['onboardingPlans', 'onboardingPlans', 'Onboarding plans']].forEach(([slot, key, name]) => {
    const n = ovChecksCount(q[slot]);
    if (n === null) out.push(_ovFlag('checkFailed', 1, name));
    else if (n) out.push(_ovFlag(key, n));
  });
  const an = ovAnomalyCount(q);
  if (an === null) out.push(_ovFlag('checkFailed', 1, 'WeeklyActivity anomalies'));
  else if (an) out.push(_ovFlag('anomalies', an));
  const s = q.slaTargets;
  if (!s || !s.ok) out.push(_ovFlag('checkFailed', 1, 'SLA targets'));
  else {
    const missingTypes = s.missing.length ? 0 : new Set(slaSeedPlan(s.rows).map(r => r.ProjectType)).size;
    if (s.missing.length || missingTypes) out.push(_ovFlag('slaTargets', s.missing.length || missingTypes,
      s.missing.length ? 'Columns missing: ' + s.missing.join(', ') : 'Project types with no defaults'));
  }
  return out;
}

function _ovPeopleFlags(p) {
  const out = [];
  const n = ovChecksCount(p.pdpIdentity);
  if (n === null) out.push(_ovFlag('checkFailed', 1, 'People identity'));
  else if (n) out.push(_ovFlag('pdpIdentity', n));
  const cols = p.ptColumns || { ok: false, missing: [] };
  if (!cols.ok) out.push(_ovFlag('checkFailed', 1, 'Project Team columns'));
  else if (cols.missing.length) out.push(_ovFlag('teamColumns', cols.missing.length, cols.missing.join(', ')));
  return out;
}

// Error Telemetry groups last seen within ERROR_RECENT_DAYS of nowMs.
function ovRecentErrorGroups(system, nowMs) {
  const since = nowMs - CONFIG.ADMIN_OS.OVERVIEW.ERROR_RECENT_DAYS * 86400000;
  return ((system && system.diagList) || []).filter(g => Date.parse(g.lastSeen) >= since);
}

function _ovSystemFlags(sys, nowMs) {
  const out = [];
  const gm = sys.graphMetrics || { ok: false };
  if (!gm.ok) out.push(_ovFlag('checkFailed', 1, 'Graph health'));
  else if (gm.agg && (gm.agg.over || gm.agg.dupOver)) out.push(_ovFlag('graphThrottle', 1,
    gm.agg.over ? '429 in ' + gm.agg.pct429.toFixed(1) + '% of sessions' : 'Duplicate reads ' + gm.agg.dupPct.toFixed(1) + '%'));
  const recent = ovRecentErrorGroups(sys, nowMs);
  if (recent.length) out.push(_ovFlag('recentErrors', recent.length));
  return out;
}

// All flags, red → amber → info; within a severity, the larger count first.
function adminOverviewFlags(d, nowMs) {
  const O = CONFIG.ADMIN_OS.OVERVIEW;
  const out = [];
  Object.keys(OV_SLOT_LABELS).forEach(k => {
    if (!d[k] || d[k].ok === false) out.push(_ovFlag('checkFailed', 1, OV_SLOT_LABELS[k]));
  });
  if (d.lists && d.lists.ok !== false) out.push(..._ovListFlags(d.lists));
  if (d.quality && d.quality.ok !== false) out.push(..._ovQualityFlags(d.quality));
  if (d.people && d.people.ok !== false) out.push(..._ovPeopleFlags(d.people));
  if (d.system && d.system.ok !== false) out.push(..._ovSystemFlags(d.system, nowMs));
  if (d.retention && d.retention.ok !== false && d.retention.eligible) out.push(_ovFlag('diagPurge', d.retention.eligible));
  // Several failed checks fold into one row; its detail names each.
  const failed = out.filter(f => f.key === 'checkFailed');
  const rest = out.filter(f => f.key !== 'checkFailed');
  if (failed.length) rest.push(Object.assign(failed[0], { count: failed.length, detail: failed.map(f => f.detail).join(', ') }));
  const rank = s => O.SEVERITY_ORDER.indexOf(s);
  return rest.sort((a, b) => rank(a.severity) - rank(b.severity) || b.count - a.count);
}

// Headline numbers for the four blocks. A block whose slot failed is null.
function adminOverviewKpis(d, nowMs) {
  const O = CONFIG.ADMIN_OS.OVERVIEW;
  const ok = k => d[k] && d[k].ok !== false;
  const out = { access: null, lists: null, quality: null, system: null, homepage: null };
  if (ok('access')) {
    const active = d.access.assignments.filter(a => a.Active !== false);
    const byRole = {};
    active.forEach(a => { byRole[a.AssignedRole] = (byRole[a.AssignedRole] || 0) + 1; });
    out.access = { active: active.length, inactive: d.access.assignments.length - active.length,
      byRole, leadership: d.access.leadership.length };
  }
  if (ok('lists')) {
    const cap = ovListCapacity(d.lists);
    const top = cap.filter(c => c.count !== null).sort((a, b) => b.count - a.count).slice(0, O.LIST_TOP_N);
    const breaches = cap.filter(c => c.forecast && c.forecast.state === 'months').sort((a, b) => a.forecast.months - b.forecast.months);
    out.lists = { top, nearest: breaches[0] || null, watched: cap.length };
  }
  if (ok('quality') || ok('people') || ok('lists')) {
    const q = ok('quality') ? d.quality : {};
    const chips = [
      { name: 'Data integrity', n: ok('quality') && q.nullProjectOk && q.nullWeekEndingOk ? q.nullProjectCount + q.nullWeekEndingCount : null },
      { name: 'Headcount', n: ok('quality') ? ovChecksCount(q.headcountIntegrity) : null },
      { name: 'Project Team', n: ok('quality') ? ovChecksCount(q.projectTeamIntegrity) : null },
      { name: 'Onboarding plans', n: ok('quality') ? ovChecksCount(q.onboardingPlans) : null },
      { name: 'People identity', n: ok('people') ? ovChecksCount(d.people.pdpIdentity) : null },
      { name: 'Schema', n: ok('lists') ? (d.lists.schemaResults || []).filter(r => r.checked && (r.error || r.missing.length || r.unexpected.length)).length : null },
    ];
    out.quality = { chips, clean: chips.filter(c => c.n === 0).length, anomalies: ok('quality') ? ovAnomalyCount(q) : null };
  }
  if (ok('system')) {
    const gm = d.system.graphMetrics || {};
    out.system = { pct429: gm.ok && gm.agg ? gm.agg.pct429 : null, recentErrors: ovRecentErrorGroups(d.system, nowMs).length,
      diagRows: ok('retention') ? d.retention.total : null, purgeable: ok('retention') ? d.retention.eligible : null };
  }
  if (ok('homepage')) out.homepage = { announcement: d.homepage.announcement || '', effect: d.homepage.effect || 'none' };
  return out;
}
