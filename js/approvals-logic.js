// js/approvals-logic.js — Director Mobile Approvals inbox: rules (N-597 / MOB-7)
// Pure and DOM-free: no Graph, no storage, declarations only. The reads are api-approvals.js, the screen mobile-actions.js, the copy and
// caps CONFIG.APPROVALS. Nothing is calculated twice: who may sign a PDP meeting is pdpTeamAccess (pdp-team.js); which onboarding
// sign-offs are open to the viewer is onbTeamActions / onbSignoffRights (onboarding-team.js); the PDP meeting label is pdpMeetingLabel
// (pdp-cycle.js); scored meetings are pdpHasScoringBlock (pdp-assess.js). This file only selects, orders and shapes. The inbox lists what
// the viewer can sign NOW (Chris, 9 Dec 2026): a meeting someone else must sign is not listed, and neither is a sign-off whose rights are
// off. Needs, at call time: the `signoffs` bundle of CONFIG.BRIEFING.BUNDLES (mobile-actions.js loads it before any call).

function _apprText(v) {
  return String(v == null ? '' : v).trim();
}

// Whole days from fromISO to toISO ('YYYY-MM-DD' both); null when either is not a day string. Date.UTC only, so no DST or UTC shift.
function _apprDaysBetween(fromISO, toISO) {
  const p = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(_apprText(s)); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null; };
  const a = p(fromISO), b = p(toISO);
  return a == null || b == null ? null : Math.round((b - a) / 86400000);
}

// One item per Held meeting the viewer may sign as manager and has not signed. rows = loadTeamDevelopment().rows (each with `meetings`),
// viewer = { email, role } (loadTeamDevelopment().viewer). Oldest held first (no held date last), then name.
function approvalsPdpItems({ rows, viewer, today } = {}) {
  if (!Array.isArray(rows) || !viewer) return [];
  const t = _apprText(today) || localDayISO();
  const items = [];
  rows.forEach(r => (r.meetings || []).forEach(m => {
    if (!m || m.Status !== 'Held' || _apprText(m.ManagerSignedAt)) return;
    if (!pdpTeamAccess(viewer.role, viewer.email, m).run) return;
    const heldISO = spDateIn(m.MeetingDate) || '';
    items.push({
      id: 'p' + m.id, kind: 'pdp', meetingId: m.id, personId: String(r.personId), personName: r.name || '—', level: r.level || '',
      lmName: r.lmName || '', label: pdpMeetingLabel(m), heldISO, waitingDays: heldISO ? _apprDaysBetween(heldISO, t) : null,
      employeeSigned: !!_apprText(m.EmployeeSignedAt),
    });
  }));
  const wd = i => (i.waitingDays == null ? -Infinity : i.waitingDays);
  return items.sort((a, b) => (wd(b) - wd(a)) || String(a.personName).localeCompare(String(b.personName)) || String(a.id).localeCompare(String(b.id)));
}

// One item per Active plan with a sign-off the viewer can give now, in the desktop row order. rows = getOnboardingTeamView().rows.
// A plan with two open sign-offs is one item with two `signoffs` (the N-593 rule: a plan counts once).
function approvalsOnboardingItems({ rows } = {}) {
  if (!Array.isArray(rows)) return [];
  const byPlan = new Map(rows.map(r => [String(r.planId), r]));
  return onbTeamActions(rows).filter(a => a.signoffs.length).map(a => {
    const r = byPlan.get(String(a.planId)) || {};
    return {
      id: 'o' + a.planId, kind: 'onboarding', planId: a.planId, personId: String(r.personId == null ? '' : r.personId), personName: a.name || '—',
      dayNumber: r.dayNumber == null ? null : r.dayNumber, track: r.track || '',
      signoffs: a.signoffs.map(s => ({ kind: s.kind, label: s.label })),   // kind: 'roleplay' | 'day30' | 'countersign'
    };
  });
}

// The group for one slot. undefined = not read yet, null = the read failed (never an empty list: N-138), { state:'none' } = the half is off
// for the viewer, readOnly = preview or Ghost Mode (nothing can be signed), otherwise the items.
function _apprGroup(def, slot, build) {
  const base = { key: def.key, label: def.label, items: [] };
  if (slot === undefined) return Object.assign(base, { state: 'pending' });
  if (slot === null) return Object.assign(base, { state: 'unavailable' });
  if (slot.state === 'none') return Object.assign(base, { state: 'off' });
  if (slot.readOnly) return Object.assign(base, { state: 'readonly' });
  return Object.assign(base, { state: 'ok', items: build(slot) });
}

// -> { state: 'ok' | 'unavailable', asOf, total, groups: [{ key, label, state, items }] }. 'unavailable' = both reads failed.
function approvalsModel({ pdp, onboarding, today } = {}) {
  const t = _apprText(today) || localDayISO();
  const [gp, go] = CONFIG.APPROVALS.GROUPS;
  const groups = [
    _apprGroup(gp, pdp, s => approvalsPdpItems({ rows: s.rows, viewer: s.viewer, today: t })),
    _apprGroup(go, onboarding, s => approvalsOnboardingItems({ rows: s.rows })),
  ];
  return {
    state: pdp === null && onboarding === null ? 'unavailable' : 'ok',
    asOf: t,
    total: groups.reduce((n, g) => n + (g.state === 'ok' ? g.items.length : 0), 0),
    groups,
  };
}

// The Today sign-off line's feed, the shape briefingSignoffs takes: each half [{ id, personName }], or null when that half's read failed or
// has not settled. A half that is off for the viewer (gate off, preview) contributes nothing, as before.
function approvalsBriefingRows(model) {
  const half = key => {
    const g = model && (model.groups || []).find(x => x.key === key);
    if (!g || g.state === 'pending' || g.state === 'unavailable') return null;
    return g.items.map(i => ({ id: i.id, personName: i.personName }));
  };
  return { pdp: half('pdp'), onboarding: half('onboarding') };
}

function _apprCapped(rows, cap, map) {
  const list = Array.isArray(rows) ? rows : [];
  return { items: list.slice(0, cap).map(map), more: Math.max(0, list.length - cap) };
}

// The PDP detail from a loadTeamMeeting() result plus the list item (it carries the line manager's name). `reason` says why there is no
// Sign off button, so the screen never shows a dead one.
function approvalsPdpDetail({ view, item } = {}) {
  if (!view || !view.meeting) return null;
  const m = view.meeting, C = CONFIG.APPROVALS.CAPS;
  const managerSigned = !!_apprText(m.ManagerSignedAt);
  const canSign = !!view.canSign;
  return {
    title: (item && item.personName) || (view.person && view.person.EmployeeName) || '',
    personName: (item && item.personName) || (view.person && view.person.EmployeeName) || '—',
    level: (view.person && view.person.Level) || (item && item.level) || '',
    label: pdpMeetingLabel(m),
    heldISO: spDateIn(m.MeetingDate) || '',
    lineManagerName: (item && item.lmName) || '',
    employeeSigned: !!_apprText(m.EmployeeSignedAt),
    managerSigned,
    goals: _apprCapped(view.goals, C.DRILL_GOALS, g => ({ title: _apprText(g.Title) || '—' })),
    actions: _apprCapped(view.actions, C.DRILL_ACTIONS, a => ({ title: _apprText(a.Title) || '—', dueISO: spDateIn(a.DueDate) || '' })),
    scored: !!(view.def && pdpHasScoringBlock(view.def)),
    canSign,
    reason: canSign ? '' : (managerSigned ? 'signed' : (view.readOnly ? 'readOnly' : 'notYours')),
  };
}

// The onboarding detail from the onbTeamModel row already in the screen state (no extra read). One entry per sign-off the track shows,
// each with its own state; `kind` is the signApproval argument.
function approvalsOnboardingDetail(row) {
  if (!row) return null;
  const show = row.show || {};
  const parts = [
    { key: 'roleplay', kind: 'roleplay',    on: show.roleplay !== false },
    { key: 'day30lm',  kind: 'day30',       on: true },
    { key: 'csd',      kind: 'countersign', on: show.countersign !== false },
  ];
  return {
    personName: row.name || '—', track: row.track || '', startDate: row.startDate || '', dayNumber: row.dayNumber == null ? null : row.dayNumber,
    done: row.done, total: row.total, pct: row.pct, overdue: row.overdue || 0, lineManagerName: row.lineManagerName || '',
    signoffs: parts.filter(p => p.on && row.signoff && row.signoff[p.key]).map(p => {
      const s = row.signoff[p.key];
      return { kind: p.kind, label: s.label, canSign: !!s.canSign, signed: !!s.signed, byName: s.byName || '' };
    }),
  };
}
