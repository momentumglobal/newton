// js/api-risk.js — Director Mobile Risk screen: the reads (N-594 / MOB-4)
// Composition only: no rule lives here (rules: risk-logic.js). Each reader never rejects: a failure is `null` (the section says
// "unavailable"), never an empty list (N-138). Needs, at call time: api-sla.js (getSlaRollupInputs, getRejectionIntelInputs),
// permissions.js; getRiskRejection also needs the `rejection` bundle of CONFIG.RISK.BUNDLES (rejection-engine.js, api-lci.js).
// mobile.html is Admin-only (N-591), so both reads use the Admin role id: every project, and benchmark / offer figures allowed.

// The portfolio inputs Today also reads (getSlaRollupInputs); the 30 s read cache serves a Risk open straight after Today.
function getRiskCore(email) {
  return getSlaRollupInputs(email, { role: CONFIG.ROLE_IDS.ADMIN })
    .catch(e => { console.warn('Risk: portfolio read failed', e && e.message); return null; });
}

// The Rejection Intelligence summary, all time, as the Rejected Offers page builds it (getRejectionIntelInputs unchanged: it scopes and
// de-internalises its own rows). -> { summary, projects, benchmarkUnavailable, includeFigures } or null.
async function getRiskRejection(email) {
  try {
    const role = CONFIG.ROLE_IDS.ADMIN;
    const inputs = await getRejectionIntelInputs(email, { weeks: 0, role });
    const includeFigures = canViewRejectionIntelFigures(role);
    const summary = rejectionIntelSummary({ rejections: inputs.rejections, roles: inputs.roles, activity: inputs.activity,
      models: inputs.models, lciRows: inputs.lciRows, includeFigures });
    return { summary, projects: inputs.projects, benchmarkUnavailable: inputs.benchmarkUnavailable, includeFigures };
  } catch (e) {
    console.warn('Risk: rejection insight read failed', e && e.message);
    return null;
  }
}
