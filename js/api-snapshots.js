// js/api-snapshots.js — N-086.1: the ONE Snapshots write path. Graph reads + upsert; the rules are in
// snapshots-logic.js and the metric maths in analytics.js.
//
// Called by admin.js writeSnapshotsNow() (the Admin button, current week) and by tools/snapshot-worker.js
// (Monday 09:00 UK, the week just ended). Declarations only; Graph calls run only when called.
// Loaded on reporting.html (before admin.js) and in the worker's own script list.

// Writes one Snapshots row per active, non-excluded project for `weekEnding` ('YYYY-MM-DD', a Sunday).
// Create-or-update on (project, week): running it again the same week updates the rows.
//   opts.onProgress({ phase: 'load' | 'write', index, total })   optional UI hook
//   opts.nowIso()                                                  optional CreatedAt source (tests)
// Resolves { weekEnding, written, created, updated, projectIds }. Throws on any failure — never swallowed.
async function writeSnapshotsForWeek(weekEnding, opts = {}) {
  const onProgress = opts.onProgress || (() => {});
  const nowIso     = opts.nowIso || (() => new Date().toISOString());
  const { weekStart } = snapshotWeekWindow(weekEnding);

  onProgress({ phase: 'load' });
  const [activeProjects, allRoles, allActivity, allPlacements, existing, stageRows, allHeadcount] = await Promise.all([
    getProjects(true), getAllRoles(), getWeeklyActivity(null, null), getPlacements(null), getItems('Snapshots'),
    getRoleStageHistory(), getAllHeadcount(),
  ]);
  // N-333: no row for the internal project — computeHealthTrend (cc-pages.js)
  // sums every stored row, so skipping at write time keeps the trend client-only.
  // N-362: likewise for no-dashboard projects (isKpiExcludedProject).
  const projects = activeProjects.filter(p => !isKpiExcludedProject(p));
  // N-274: the flag's stuck rule needs each role's Stage history.
  const stageHistory = groupStageHistoryByRole(stageRows);
  // N-309 (S-8): AvgDaysOpen is measured on open headcount. Filled is
  // derived from ALL placements, never the snapshot week. No .catch on the
  // headcount read: a stored metric must not silently fall back.
  const fillMap = headcountFillMap(allPlacements);
  const data = { allRoles, allActivity, allPlacements, allHeadcount, stageHistory, fillMap };

  let created = 0, updated = 0;
  for (let i = 0; i < projects.length; i++) {
    const p = projects[i];
    onProgress({ phase: 'write', index: i + 1, total: projects.length });
    const fields = snapshotRowForProject(p, weekEnding, weekStart, data, nowIso());
    const match  = findSnapshotRow(existing, p.id, weekEnding);
    if (match) { await updateItem('Snapshots', match.id, fields); updated++; }
    else       { await createItem('Snapshots', fields);           created++; }
  }
  return { weekEnding, written: projects.length, created, updated, projectIds: projects.map(p => String(p.id)) };
}
