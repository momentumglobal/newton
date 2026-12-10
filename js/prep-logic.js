// js/prep-logic.js — Director Mobile Prep tab rules (N-596 / MOB-6)
// Pure and DOM-free, declarations only; no Graph. Selection, ordering, windows and one-line text are the only logic owned here: the
// scorecard, onboarding and open-role blocks are the Team person detail (teamPersonDetail, N-595) unchanged; weekly sums use
// WEEKLY_COUNT_FIELDS, the email match tpMatches, the window addDaysISO / sundayOnOrAfterISO / weeksAgoDay.
// Needs, at call time: team-logic.js (teamPersonDetail and its _teamDate / _teamDay), weekly-activity-logic.js, headcount.js
// (headcountRoleLabel), api.js (tpMatches), utils.js, prep-config.js. The Project one-pager (N-609) also needs risk-logic.js
// (riskProjectDetail) and project-team.js (ptSortTeam, ptMemberStatus, isLeadDmAssignment).
//
// Slot states, as Team (N-138): `undefined` = still loading ('pending'), `null` = the read failed ('unavailable'), never a zero.
// 'hidden' = the block is off for this person (PDP gate off); 'na' = the block does not apply (a DM has no weekly activity).

// The Prep list: one entry per CONFIG.PREP.SECTIONS row. `rows` is filled for the 1:1 section only: the Team rows in Team order (group,
// then attention), each carrying its group label.
function prepSections(model) {
  const sections = CONFIG.PREP.SECTIONS.map(s => ({ key: s.key, label: s.label, task: s.task, ready: !!s.ready, rows: [] }));
  const one = sections.find(s => s.key === 'oneToOne');
  ((model && model.groups) || []).forEach(g => g.rows.forEach(r => one.rows.push(Object.assign({ groupKey: g.key, groupLabel: g.label }, r))));
  return sections;
}

// One row per week-ending Sunday, newest first, `weeks` of them, the week in progress first. A week with no WeeklyActivity row is
// { logged: false } (a gap is a fact, not a zero); a week with rows carries the non-zero funnel counts summed over the person's rows.
// -> { state: 'na' } (DM) | { state: 'unavailable' } | { state: 'ok', weeks: [{ weekEnding, current, logged, counts: [{ label, value }] }] }
function prepRecentActivity({ activity, personEmail, group, today, weeks } = {}) {
  if (group === 'dm') return { state: 'na' };
  if (!Array.isArray(activity)) return { state: 'unavailable' };
  const n = Number(weeks) || CONFIG.PREP.ACTIVITY_WEEKS;
  const first = sundayOnOrAfterISO(_teamDay(today));
  const mine = activity.filter(a => a && tpMatches(a.TalentPartner, personEmail));
  const out = [];
  for (let i = 0; i < n; i++) {
    const day = addDaysISO(first, -7 * i);
    const rows = mine.filter(a => a.WeekEndingDate && spDateIn(a.WeekEndingDate) === day);
    const counts = [];
    if (rows.length) {
      WEEKLY_COUNT_FIELDS.forEach(f => {
        const v = rows.reduce((sum, a) => sum + (Number(a[f.key]) || 0), 0);
        if (v > 0) counts.push({ label: f.label, value: v });
      });
    }
    out.push({ weekEnding: day, current: i === 0, logged: rows.length > 0, counts });
  }
  return { state: 'ok', weeks: out };
}

// The stage changes on the given open roles inside the window, newest first. `roles` = raw role rows (a person's open roles, so history
// of roles they do not hold never shows); stageHistory = groupStageHistoryByRole() output. The day is the local day of ChangedAt (UTC
// in SharePoint), as roleStageEntryDay does. A creation row (no OldValue) has `from: ''`.
// -> { state: 'unavailable' } | { state: 'ok', moves: [{ day, at, roleLabel, from, to }] }
function prepStageMoves({ stageHistory, roles, today, weeks } = {}) {
  if (!stageHistory || typeof stageHistory !== 'object' || !Array.isArray(roles)) return { state: 'unavailable' };
  const from = weeksAgoDay(Number(weeks) || CONFIG.PREP.ACTIVITY_WEEKS, _teamDate(today));
  const moves = [];
  roles.forEach(role => {
    (stageHistory[String(role.id)] || []).forEach(h => {
      const day = h && h.ChangedAt ? localDayISO(new Date(h.ChangedAt)) : null;
      if (day && day >= from) moves.push({ day, at: h.ChangedAt, roleLabel: headcountRoleLabel(role), from: h.OldValue || '', to: h.NewValue || '' });
    });
  });
  moves.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return { state: 'ok', moves };
}

// The open goals as display rows, soonest target first (no target last, then A to Z).
function prepGoalRows(goals) {
  return (goals || []).filter(g => g && (g.Status || 'Open') === 'Open').map(g => ({
    title: String(g.Title || '').trim(), category: String(g.Category || '').trim(), target: g.TargetDate ? spDateIn(g.TargetDate) || '' : '',
  })).sort((a, b) => (a.target ? 0 : 1) - (b.target ? 0 : 1) || a.target.localeCompare(b.target) || a.title.localeCompare(b.title));
}

// The PDP goals block. pdp = the Team detail's PDP slot, goals = getPrepGoals() result (undefined / null / rows).
function prepGoalsBlock(pdp, goals) {
  if (!pdp || pdp.state === 'pending') return { state: 'pending' };
  if (pdp.state === 'unavailable') return { state: 'unavailable' };
  if (pdp.state === 'none') return pdp.off ? { state: 'hidden' } : { state: 'ok', rows: [], next: null };
  const next = pdp.next ? { label: pdp.next.label, due: pdp.next.due || '' } : null;
  if (goals === undefined) return { state: 'pending' };
  if (goals === null) return { state: 'unavailable' };
  return { state: 'ok', rows: prepGoalRows(goals), next };
}

// The 1:1 one-pager. detail = teamPersonDetail(...) (null when the person is unknown). -> null | { header, blocks } where blocks =
// { scorecard, goals, onboarding, roles, recent } and `scorecard`, `onboarding` are the detail's slots unchanged.
function prepOneToOne({ detail, goals, activity, stageHistory, today } = {}) {
  if (!detail) return null;
  const roleRows = detail.row && detail.row.roles && detail.row.roles.state === 'ok' ? detail.row.roles.openRoles : null;
  return {
    header: { name: detail.name, level: detail.level, group: detail.group, lmName: detail.lmName || '', startDate: detail.startDate || '' },
    blocks: {
      scorecard: detail.scorecard,
      goals: prepGoalsBlock(detail.pdp, goals),
      onboarding: detail.onboarding,
      roles: { health: detail.rolesHealth, rows: detail.roles },
      recent: {
        weeks: prepRecentActivity({ activity, personEmail: detail.row.email, group: detail.group, today }),
        moves: prepStageMoves({ stageHistory, roles: roleRows, today }),
      },
    },
  };
}

// === Project one-pager (N-609 / MOB-6b) ===
// Counts, RAG, SLA metrics, breach and flagged rows are riskProjectDetail (N-594) unchanged; the team rows are the Project Team rules in
// project-team.js. Owned here: selection, ordering and one-line shape. `riskModel` = riskModel() result (null = the read failed, undefined
// = still loading).

// The Prep > Project list: the Risk project cards, worst first (Risk's own order), quiet ones (no open roles and SLA not rated) left out.
// -> { state: 'pending' | 'unavailable' } | { state: 'ok', rows: [{ projectId, name, healthRag, slaRag, open, flagged, ongoingBreaches }] }
function prepProjectRows(riskModel) {
  if (riskModel === undefined) return { state: 'pending' };
  if (!riskModel || !riskModel.projects || riskModel.projects.state !== 'ok') return { state: 'unavailable' };
  return { state: 'ok', rows: riskModel.projects.rows.filter(c => !c.quiet).map(c => ({
    projectId: c.projectId, name: c.name, healthRag: c.healthRag, slaRag: c.slaRag, open: c.open, flagged: c.flagged, ongoingBreaches: c.ongoingBreaches,
  })) };
}

// The project's current and upcoming team, Lead DM first, then ptSortTeam order (bench rows are dropped by ptSortTeam; forecast and ended
// are dropped here). A row with no usable ProjectID never matches. -> { state: 'unavailable' } | { state: 'ok', rows: [{ name, level, leadDm, status, startsOn }] }
function prepProjectTeam({ assignments, projectId, today } = {}) {
  if (!Array.isArray(assignments)) return { state: 'unavailable' };
  const day = today || localDayISO();
  const id = String(projectId);
  const mine = assignments.filter(a => a && a.ProjectID !== null && a.ProjectID !== undefined && String(a.ProjectID) === id);
  const rows = ptSortTeam(mine, day).filter(a => { const st = ptMemberStatus(a, day); return st === 'current' || st === 'upcoming'; })
    .map(a => ({ name: String(a.EmployeeName || '').trim(), level: String(a.Level || '').trim(), leadDm: isLeadDmAssignment(a),
      status: ptMemberStatus(a, day), startsOn: ptMemberStatus(a, day) === 'upcoming' ? spDateIn(a.StartDate) || '' : '' }));
  return { state: 'ok', rows: rows.filter(r => r.leadDm).concat(rows.filter(r => !r.leadDm)) };
}

// The Pipeline block: the Risk card's open / flagged / behind (not recomputed) and the open roles counted per stage in CONFIG.ROLE_STAGES order.
function prepProjectPipeline(core, card) {
  const id = String(card.projectId);
  const counts = new Map();
  ((core && core.roles) || []).forEach(r => {
    if (String(projectIdForRole(r)) === id && isOpenPipelineStage(r.Stage)) counts.set(r.Stage, (counts.get(r.Stage) || 0) + 1);
  });
  return { open: card.open, flagged: card.flagged, behind: card.behind,
    stages: CONFIG.ROLE_STAGES.filter(s => counts.has(s)).map(s => ({ stage: s, n: counts.get(s) })) };
}

// The Project one-pager. null when the project is not on the Risk list. blocks = { pipeline, sla, risks, team }; `team` is pending while
// `assignments` is undefined. -> null | { header: { name, healthRag, slaRag }, blocks }
function prepProject({ model, core, projectId, assignments, today } = {}) {
  const d = riskProjectDetail(model, core, projectId, today);
  if (!d) return null;
  return {
    header: { name: d.name, healthRag: d.card.healthRag, slaRag: d.slaRag },
    blocks: {
      pipeline: prepProjectPipeline(core, d.card),
      sla: { hasTargets: d.hasTargets, metrics: d.metrics, gapNotes: d.gapNotes },
      risks: { breaches: d.breachRows.filter(r => r.ongoing), flagged: d.flaggedRows },
      team: assignments === undefined ? { state: 'pending' } : prepProjectTeam({ assignments, projectId, today: (model && model.asOf) || today }),
    },
  };
}
