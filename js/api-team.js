// js/api-team.js — Director Mobile Team screen: the reads (N-595 / MOB-5)
// Composition only: no rule lives here (rules: team-logic.js). Each reader never rejects: a failure is `null` (the chip or section says
// "unavailable"), never an empty list (N-138). Needs, at call time: api-people.js (getPeople, getAssignments), analytics.js
// (loadScorecardData and the readers it composes); getTeamPdp / getTeamOnboarding also need the `signoffs` bundle of
// CONFIG.BRIEFING.BUNDLES (api-pdp.js, api-onboarding-team.js and what they use), the one Today already loads.

function _teamSlot(promise, what) {
  return promise.catch(e => { console.warn('Team: ' + what + ' read failed', e && e.message); return null; });
}

// The three reads behind the rows, each its own slot. `data` has the shape the Team Scorecards page hands buildScorecardCards.
// Never null itself: the caller checks `people`.
async function getTeamCore() {
  const [people, data, assignments] = await Promise.all([
    _teamSlot(getPeople(false), 'people'),
    _teamSlot(loadScorecardData().then(d => ({ activity: d.activityAll, placements: d.historical, allRoles: d.allRoles, allProjects: d.allProjects,
      stageHistory: d.stageHistory, openSince: d.openSince })), 'scorecard'),
    _teamSlot(getAssignments(), 'assignments'),
  ]);
  return { people, data, assignments };
}

// Every person's PDP row for the current cycle: Admin sees the 'all' view. -> loadTeamDevelopment() result (`none` / `noScope` when the
// gate is off or there is no scope), with `today` added for the meeting states; null on failure.
async function getTeamPdp() {
  try {
    const r = await loadTeamDevelopment(undefined, 'all');
    return Object.assign({}, r, { today: localDayISO() });
  } catch (e) {
    console.warn('Team: PDP read failed', e && e.message);
    return null;
  }
}

// The onboarding plans in scope for the viewer (Admin: all): getOnboardingTeamView() result, `{ none: true }` when there are none; null on failure.
function getTeamOnboarding() {
  return getOnboardingTeamView().catch(e => { console.warn('Team: onboarding read failed', e && e.message); return null; });
}
