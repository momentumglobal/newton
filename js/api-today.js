// js/api-today.js — Director Mobile Today briefing: the reads (N-593 / MOB-3)
// Composition only: every slot is an existing reader, and no rule lives here (rules: briefing-logic.js). Each slot settles on its
// own, so one failed read never blanks the others: a failure is `null` (the line says "unavailable"), never an empty list (N-138).
// Not api-briefing.js, which is the candidate briefing-pack API. Needs, at call time: api-sla.js, api-people.js, api-bizgoals.js;
// getTodaySignoffs also needs api-approvals.js / approvals-logic.js (N-597) and the `signoffs` bundle of CONFIG.BRIEFING.BUNDLES (api-pdp.js,
// api-onboarding-team.js and what they use). getTodayHealth needs the `health` bundle (N-608).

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

// The sign-off line's rows (N-597): exactly the items the Actions tab lists, i.e. the sign-offs the viewer can give now (PDP meetings where
// pdpTeamAccess says they may sign, onboarding sign-offs onbTeamActions says are open to them), from approvalsModel. A plan counts once.
// -> { pdp, onboarding }, each [{ id, personName }] or null when that half's read failed. A half that is off (gate none, preview) is [].
async function getTodaySignoffs() {
  const inputs = await getApprovalsInputs();
  return approvalsBriefingRows(approvalsModel({ pdp: inputs.pdp, onboarding: inputs.onboarding, today: localDayISO() }));
}

// The Data Health row (N-608): the Admin Overview's seven reads and its flag rule, read-only (no List Growth snapshot is recorded).
// Tap-to-run only; assumes the `health` bundle is loaded. -> { flags } (adminOverviewFlags: red, amber, info)
async function getTodayHealth() {
  const data = await healthReadAll({ record: false });
  return { flags: adminOverviewFlags(data, Date.now()) };
}
