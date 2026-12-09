// js/team-logic.js — Director Mobile Team screen rules (N-595 / MOB-5)
// Pure and DOM-free, declarations only; no Graph. Selection, grouping, sorting and one-line formatting are the only logic owned here:
// every figure comes from the function that already owns it (buildScorecardCards / computeFunnelScorecard, tallyRoleFlags /
// roleFlagReasons, the pdpTeamRows and onbTeamRow models the My Team pages use, scorecardPeriod, isDeployablePerson).
// Needs, at call time: analytics.js, headcount.js, permissions.js, people-logic.js, utils.js, briefing-logic.js (briefingDateOf), team-config.js.
// The PDP / onboarding helpers (pdpMeetingLabel, pdpMeetingState, onbRowAwaitsSignoff) are only called once those slots are loaded.
//
// Slot states, as the Risk screen (N-138): `undefined` = still loading ({ state: 'pending' }), `null` = the read failed ({ state:
// 'unavailable' }), never a zero. 'none' = nothing to show for this person (no plan, no PDP meetings, PDP gate off), drawn quiet.

function _teamActive(p) {
  const v = p ? p.IsActive : undefined;
  return v === undefined || v === null || v === true || v === 1 || v === 'Yes' || v === '1' || v === 'true';
}

function _teamDate(today) {
  if (today instanceof Date) return today;
  return (typeof today === 'string' && briefingDateOf(today)) || new Date();
}

function _teamDay(today) {
  return typeof today === 'string' ? today : localDayISO(_teamDate(today));
}

// The people on the Team screen: active, not a placeholder, deployable (not internal, external or CSD), with a WorkEmail, in a group's
// Level list. One row per person, group order then A to Z. -> [{ group, personId, email, name, level, person }]
function teamMembers(people, groups) {
  const gs = groups || CONFIG.TEAM.GROUPS;
  const seen = new Set();
  const rows = [];
  (people || []).forEach(p => {
    if (!p || p.IsPlaceholder || !_teamActive(p) || !isDeployablePerson(p)) return;
    const email = scorecardEmailKey(p.WorkEmail);
    if (!email || seen.has(String(p.id))) return;
    const g = gs.find(x => x.levels.indexOf(p.Level) !== -1);
    if (!g) return;
    seen.add(String(p.id));
    rows.push({ group: g.key, personId: String(p.id), email, name: String(p.EmployeeName || '').trim() || email, level: p.Level || '', person: p });
  });
  const rank = k => gs.findIndex(g => g.key === k);
  return rows.sort((a, b) => (rank(a.group) - rank(b.group)) || a.name.localeCompare(b.name));
}

// A person's open roles and the flag counts of them. TP: roles where they are the TalentPartner (scorecardOpenRoles, the scorecard card's
// own selection). DM: open roles on the projects of their Assignments rows (forecast rows excluded by projectIdsFromAssignments). The counts
// are tallyRoleFlags over the last 13 weeks of activity, the call buildScorecardCards makes. Behind-pace is a count only (N-274).
// -> { openRoles, health: { total, flagged, stuck, conversion, behind } }
function teamRoleHealth({ member, data, assignments, today } = {}) {
  const d = data || {};
  const all = d.allRoles || [];
  let openRoles;
  if (member.group === 'dm') {
    const mine = (assignments || []).filter(a => scorecardEmailKey(a && a.UserEmail) === member.email);
    const ids = projectIdsFromAssignments(mine);
    openRoles = all.filter(r => r && !ACTIVE_STAGES.includes(r.Stage) && ids.includes(String(projectIdForRole(r))));
  } else {
    openRoles = scorecardOpenRoles(all, member.email);
  }
  const t = _teamDate(today);
  const health = tallyRoleFlags(openRoles, activitySinceWeeks(d.activity || [], 13, t), d.stageHistory, t, { openSince: d.openSince });
  return { openRoles, health };
}

// 'value + unit' text of one computeFunnelScorecard row; a null value is a dash.
function teamMetricText(m) {
  if (!m || m.value === null || m.value === undefined) return '—';
  const unit = m.unit === '%' ? '%' : (m.unit === ':1' ? ':1' : (m.unit === 'days' ? ' days' : ''));
  return String(m.value) + unit;
}

// The ROW_METRICS rows as short strings ('Hires 3'), in config order; a label the card does not carry is skipped.
function teamScorecardHeadline(metrics, labels) {
  const want = labels || CONFIG.TEAM.ROW_METRICS;
  return want.map(l => (metrics || []).find(m => m.label === l)).filter(Boolean).map(m => m.label + ' ' + teamMetricText(m));
}

function _teamPdpSlot(pdp, personId) {
  if (pdp === undefined) return { state: 'pending' };
  if (pdp === null) return { state: 'unavailable' };
  if (pdp.none || pdp.noScope || !Array.isArray(pdp.rows)) return { state: 'none', off: true };
  const r = pdp.rows.find(x => String(x.personId) === String(personId));
  if (!r) return { state: 'none' };
  const day = _teamDay(pdp.today);
  const s = r.summary || {};
  return {
    state: 'ok',
    attention: r.attention,
    toSign: !!r.toSign,
    prepReady: !!r.prepReady,
    noMeetings: !!r.noMeetings,
    lmName: r.lmName || '',
    summary: { total: s.total || 0, done: s.done || 0, skipped: s.skipped || 0, overdue: s.overdue || 0, due: s.due || 0, upcoming: s.upcoming || 0 },
    next: r.next ? { label: r.next.label, due: r.next.due, state: r.next.state } : null,
    meetings: (r.meetings || []).map(m => ({ label: pdpMeetingLabel(m), status: m.Status, state: pdpMeetingState(m, day), due: spDateIn(m.DueDate) })),
  };
}

function _teamOnbSlot(onb, personId) {
  if (onb === undefined) return { state: 'pending' };
  if (onb === null) return { state: 'unavailable' };
  if (onb.none || !Array.isArray(onb.rows)) return { state: 'none' };
  const r = onb.rows.find(x => String(x.personId) === String(personId));
  if (!r) return { state: 'none' };
  return {
    state: 'ok',
    planId: r.planId,
    status: r.status,
    dayNumber: r.dayNumber,
    pct: r.pct,
    done: r.done,
    total: r.total,
    overdue: r.overdue,
    next: r.next ? { label: r.next.label, due: r.next.dueISO } : null,
    awaitsSignoff: onbRowAwaitsSignoff(r),
    show: r.show,
    signoff: ['roleplay', 'day30lm', 'csd'].map(k => ({ key: k, label: r.signoff[k].label, signed: !!r.signoff[k].signed })),
    lineManagerName: r.lineManagerName || '',
  };
}

// The first ATTENTION_ORDER key that holds for the row ('none' when nothing does).
function teamAttention(row) {
  const p = row.pdp, o = row.onboarding, r = row.roles;
  if (p.state === 'ok' && p.attention === 'overdue') return 'overdue';
  if ((p.state === 'ok' && p.toSign) || (o.state === 'ok' && o.awaitsSignoff)) return 'sign';
  if (r.state === 'ok' && r.health.flagged > 0) return 'flagged';
  if (p.state === 'ok' && p.prepReady) return 'prep';
  if (p.state === 'ok' && p.attention === 'due') return 'due';
  if (o.state === 'ok' && o.overdue > 0) return 'onboardingOverdue';
  return 'none';
}

// The screen model. core = { people, data, assignments } (api-team.js getTeamCore; a slot is null when its read failed; `undefined` for
// the whole core = not loaded). data = { activity, placements, allRoles, allProjects, stageHistory, openSince } as the Team Scorecards
// page hands buildScorecardCards. pdp = getTeamPdp() result, onboarding = getTeamOnboarding() result, each undefined / null / model.
// -> { state: 'pending'|'unavailable'|'ok', asOf, periodLabel, groups: [{ key, label, empty, rows }] }; a row is
//    { personId, name, email, level, group, scorecard, roles, pdp, onboarding, attention }.
function teamModel({ core, pdp, onboarding, today } = {}) {
  const asOf = _teamDay(today);
  const groups = CONFIG.TEAM.GROUPS.map(g => ({ key: g.key, label: g.label, empty: g.empty, rows: [] }));
  const out = { state: 'ok', asOf, periodLabel: '', groups };
  if (core === undefined) { out.state = 'pending'; return out; }
  if (core === null || core.people === null || core.people === undefined) { out.state = 'unavailable'; return out; }
  const t = _teamDate(today);
  const period = scorecardPeriod(CONFIG.TEAM.PERIOD, t);
  out.periodLabel = period.label;
  const members = teamMembers(core.people);
  const data = core.data || null;
  let cards = null;
  if (data) {
    const tps = members.filter(m => m.group === 'tp').map(m => ({ email: m.email, name: m.name }));
    cards = new Map(buildScorecardCards({ people: tps, data, period, today: t }).cards.map(c => [c.email, c]));
  }
  members.forEach(m => {
    let scorecard;
    if (m.group === 'dm') scorecard = { state: 'na' };
    else if (!cards) scorecard = { state: 'unavailable' };
    else {
      const c = cards.get(m.email);
      scorecard = c ? { state: 'ok', periodLabel: period.label, metrics: c.scorecard.metrics, headline: teamScorecardHeadline(c.scorecard.metrics) } : { state: 'none' };
    }
    let roles;
    if (!data || (m.group === 'dm' && !core.assignments)) roles = { state: 'unavailable' };
    else roles = Object.assign({ state: 'ok' }, teamRoleHealth({ member: m, data, assignments: core.assignments, today: t }));
    const row = {
      personId: m.personId, name: m.name, email: m.email, level: m.level, group: m.group,
      scorecard, roles, pdp: _teamPdpSlot(pdp, m.personId), onboarding: _teamOnbSlot(onboarding, m.personId),
    };
    row.attention = teamAttention(row);
    groups.find(g => g.key === m.group).rows.push(row);
  });
  const rank = r => { const k = CONFIG.TEAM.ATTENTION_ORDER.indexOf(r.attention); return k < 0 ? CONFIG.TEAM.ATTENTION_ORDER.length : k; };
  groups.forEach(g => g.rows.sort((a, b) => (rank(a) - rank(b)) || a.name.localeCompare(b.name)));
  return out;
}

function _teamNameByEmail(people, email) {
  const k = scorecardEmailKey(email);
  if (!k) return '';
  const hit = (people || []).filter(p => p && scorecardEmailKey(p.WorkEmail) === k);
  return hit.length === 1 ? String(hit[0].EmployeeName || '') : '';
}

// One person's detail: the row plus the six scorecard rows, the roles with their flag reasons (flagged first, stalled by days over budget
// desc, then label) and the capped PDP meetings are left to the screen (it applies CAPS). `null` when the id is unknown.
function teamPersonDetail(model, core, personId, today) {
  let row = null;
  ((model && model.groups) || []).forEach(g => g.rows.forEach(r => { if (r.personId === String(personId)) row = r; }));
  if (!row) return null;
  const t = _teamDate(today || (model && model.asOf));
  const d = (core && core.data) || {};
  const people = (core && core.people) || [];
  const person = people.find(p => p && String(p.id) === row.personId) || {};
  const T = CONFIG.TEAM.TEXT;
  let roles = [];
  if (row.roles.state === 'ok') {
    const acts = activitySinceWeeks(d.activity || [], 13, t);
    roles = row.roles.openRoles.map(role => {
      const mine = acts.filter(a => String(a.RoleIDLookupId) === String(role.id));
      const f = roleFlagReasons(role, mine, d.stageHistory, t, { openSince: d.openSince });
      const reasons = [];
      if (f.stuck) reasons.push(T.stalled.replace('{days}', f.daysInStage).replace('{stage}', role.Stage).replace('{budget}', f.stageBudget));
      if (f.conversion) reasons.push(T.lowConversion);
      return { label: headcountRoleLabel(role), project: scorecardProjectNameOf(role, d.allProjects), flagged: !!f.flagged, reasons,
        over: f.stuck ? f.daysInStage - f.stageBudget : -1 };
    }).sort((a, b) => (b.flagged - a.flagged) || (b.over - a.over) || a.label.localeCompare(b.label));
  }
  return {
    personId: row.personId, name: row.name, level: row.level, group: row.group,
    lmName: (row.pdp.state === 'ok' && row.pdp.lmName) || _teamNameByEmail(people, person.ReportsTo) || (row.onboarding.state === 'ok' ? row.onboarding.lineManagerName : ''),
    startDate: spDateIn(person.StartDate) || '',
    row, scorecard: row.scorecard, pdp: row.pdp, onboarding: row.onboarding, rolesHealth: row.roles.state === 'ok' ? row.roles.health : null, roles,
  };
}
