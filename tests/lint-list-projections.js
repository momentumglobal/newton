// tests/lint-list-projections.js - N-566 (R4-4 / S-13) projection guard.
//
// A list with no CONFIG.LIST_FIELDS entry is read with fields($select=*), which pulls every SharePoint
// system column (ChecklistTemplates: 158 KB in tier 2 against ~12 KB id-only, measured 1 Dec 2026).
// This lint makes "still on *" a decision written down here, not an accident:
//
//   lintListProjections(registered, listFields, allowed)   returns problem strings; [] = clean.
//     1  a registered list with no non-empty projection and no allowlist entry        (new list: choose)
//     2  an allowlist entry for a list that now has a projection                       (stale: delete it)
//     3  an allowlist entry for a list that is not registered in FIELD_ALIASES         (stale: delete it)
//     4  an allowlist entry with a blank reason                                        (say why)
//
// STAR_READ_ALLOWED lives HERE, not in CONFIG: it is lint-only, ships to nobody, and a CONFIG key would
// raise CONFIG_KEY_BASELINE. Revisit trigger for every entry: its tier-2 entry above 50 KB in
// Admin > Data Health (Session storage), or a new hot-path caller.
//
// Pure function over its arguments. tests/assert-list-projections.js feeds it Object.keys(FIELD_ALIASES)
// and CONFIG.LIST_FIELDS under node (FIELD_ALIASES is not visible in the browser harness).

var STAR_READ_ALLOWED = {
  LeadershipAccess:          'a handful of rows; the code also reads ReportsTo, PhotoUrl and JobTitle, which the Readme does not list, so the live column set is unverified (N-566 Gate A)',
  SavedReports:              'cold path (Report Builder open); small',
  MarketReports:             'cold path (Market Reporting); small',
  GPInvoices:                'cold path (invoice view); not measured',
  CCStatus:                  'four rows (one per Command Centre tile)',
  SurveyTemplates:           'cold path (engagement surveys); small',
  SurveyQuestions:           'cold path (engagement surveys); read filtered by template',
  SurveyRuns:                'cold path (engagement surveys); small',
  SurveyResponses:           'cold path (engagement surveys); read filtered by run',
  SurveyCompletions:         'cold path (engagement surveys); read filtered by run',
  BriefingPacks:             'cold path (Briefing Pack page); small',
  ClientLogos:               'cold path; one filtered row per read',
  StarterFolders:            'cold path (Starter Folders); filtered by record',
  OnboardingPlans:           'never tier-2 cached; one row per joiner; columns not audited',
  OnboardingSignoffs:        'never tier-2 cached; append-only, small; columns not audited',
  OnboardingStepAssignments: 'never tier-2 cached; append-only, small; columns not audited',
};

function lintListProjections(registered, listFields, allowed) {
  const problems = [];
  const reg = new Set(registered || []);
  const fields = listFields || {};
  const allow = allowed || {};
  const projected = l => Array.isArray(fields[l]) && fields[l].length > 0;
  Array.from(reg).sort().forEach(l => {
    if (!projected(l) && !Object.prototype.hasOwnProperty.call(allow, l)) {
      problems.push(l + ': read with $select=* - add a CONFIG.LIST_FIELDS projection, or an entry in STAR_READ_ALLOWED (tests/lint-list-projections.js) with a reason.');
    }
  });
  Object.keys(allow).sort().forEach(l => {
    if (!reg.has(l)) problems.push(l + ': in STAR_READ_ALLOWED but not registered in FIELD_ALIASES - delete the entry.');
    else if (projected(l)) problems.push(l + ': in STAR_READ_ALLOWED but now has a LIST_FIELDS projection - delete the entry.');
    if (!String(allow[l] == null ? '' : allow[l]).trim()) problems.push(l + ': STAR_READ_ALLOWED entry has no reason.');
  });
  return problems;
}
