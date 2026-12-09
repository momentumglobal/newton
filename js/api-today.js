// js/api-today.js — Director Mobile Today briefing: the reads (N-593 / MOB-3)
// Composition only: every slot is an existing reader, and no rule lives here (rules: briefing-logic.js). Each slot settles on its
// own, so one failed read never blanks the others: a failure is `null` (the line says "unavailable"), never an empty list (N-138).
// Not api-briefing.js, which is the candidate briefing-pack API. Needs, at call time: api-sla.js, api-people.js, api-bizgoals.js;
// getTodaySignoffs also needs the `signoffs` bundle of CONFIG.BRIEFING.BUNDLES (api-pdp.js, api-onboarding-team.js and what they use).

function _todaySlot(promise, what) {
  return promise.catch(e => { console.warn('Today: ' + what + ' read failed', e && e.message); return null; });
}

// The four slots that load with the screen, as promises that never reject.
// core = getSlaRollupInputs (projects, roles, activity, placements, headcount, slaRows, stageRows, rejectedOffers), Admin scope:
// mobile.html is Admin-only (N-591), so the viewer sees every project.
function getTodayReads(email) {
  return {
    core:    _todaySlot(getSlaRollupInputs(email, { role: 'Admin' }), 'portfolio'),
    people:  _todaySlot(getPeople(false), 'people'),
    goals:   _todaySlot(getBusinessGoals(), 'goals'),
    actions: _todaySlot(getBusinessActions(), 'actions'),
  };
}

// Pull-to-refresh: the next read of any list goes back to SharePoint (the 30 s cache and the delta baselines are dropped).
function dropTodayCaches() {
  const lists = new Set();
  _apiCache.forEach((v, key) => lists.add(String(key).split('|')[0]));
  lists.forEach(_cacheInvalidate);
}

// The sign-off line's rows: people the viewer must sign for, from the two models the My Team pages use (pdpTeamRows toSign,
// onbRowAwaitsSignoff). Gate `none` / `noScope` = that half has nothing for this viewer. -> { pdp, onboarding }, each [{ id, personName }]
// or null when that half's read failed.
async function getTodaySignoffs() {
  const half = async fn => {
    try { return await fn(); } catch (e) { console.warn('Today: sign-offs read failed', e && e.message); return null; }
  };
  const [pdp, onboarding] = await Promise.all([
    half(async () => {
      const r = await loadTeamDevelopment();
      return (r.rows || []).filter(x => x.toSign).map(x => ({ id: 'p' + x.personId, personName: x.name }));
    }),
    half(async () => {
      const r = await getOnboardingTeamView();
      return (r.rows || []).filter(onbRowAwaitsSignoff).map(x => ({ id: 'o' + x.planId, personName: x.name }));
    }),
  ]);
  return { pdp, onboarding };
}
