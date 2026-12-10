// js/api-prep.js — Director Mobile Prep tab reads (N-596 / MOB-6)
// Composition only, the api-team.js pattern: declarations only; the Graph call runs when the function is called. The weekly activity and
// stage history the 1:1 page shows are already in getTeamCore().data (api-team.js), so this file adds one read: a person's PDP goals.
// It goes through loadTeamPerson (api-pdp.js, the My Team > Development tracker's own reader): same gate, same pdpVisibleItems access
// filter, goals already limited to the cycle year. No PDP list or raw-list reader is named here, so the PDP-D12 allowlist is unchanged.
// Needs api-pdp.js (the signoffs bundle mobile-team.js already loads before it asks for goals).

// A person's open-cycle PDP goal rows (year = the year of the Team PDP read; undefined = the person's latest cycle). null when the read
// fails or the records are not available to the viewer, never [].
async function getPrepGoals(personId, year) {
  try {
    const r = await loadTeamPerson(personId, year);
    return r && Array.isArray(r.goals) ? r.goals : null;
  } catch (e) {
    console.warn('Prep: goals read failed', e && e.message);
    return null;
  }
}

// N-609: one project's Assignments rows (ProjectID is indexed, N-361); the Project one-pager's team block. null when the read fails, never [].
// The message carries no names.
async function getPrepAssignments(projectId) {
  try {
    return await getAssignments({ projectId });
  } catch (e) {
    console.warn('Prep: project team read failed', e && e.message);
    return null;
  }
}

// N-610: the Board one-pager's Goals & Actions reads. Each list settles on its own (null = that read failed, never []); `denied` = a list
// answered 403 (Admin + Leadership only in SharePoint). Not getBusinessGoalsData: that adds the owner-candidates read the Board does not use.
// The messages carry no row values.
async function getPrepBoard() {
  const L = CONFIG.BIZGOALS.LISTS;
  const slot = (p, what) => p.catch(e => { console.warn('Prep: board ' + what + ' read failed', e && e.message); return null; });
  const [goals, actions, updates] = await Promise.all([slot(getBusinessGoals(), 'goals'), slot(getBusinessActions(), 'actions'), slot(getBusinessGoalUpdates(), 'updates')]);
  return { goals, actions, updates, denied: [L.GOALS, L.ACTIONS, L.UPDATES].some(wasListDenied) };
}
