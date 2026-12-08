// js/snapshots-logic.js — N-086.1: the pure rules for one weekly Snapshots row. No DOM, no Graph.
//
// These were inline in admin.js writeSnapshotsNow() (N-085 / N-111 / N-114 / N-309). They live here so
// the Admin "Write Snapshot Now" button and the weekly GitHub Actions worker (tools/snapshot-worker.js)
// run ONE implementation through writeSnapshotsForWeek() (js/api-snapshots.js). N-086 failed because
// the flow was a second implementation; there must never be another. The metric maths stays in
// analytics.js computeSnapshotMetrics(), which is called here, never copied.
//
// Declarations only. Calls utcDateOnly / spDateIn / spDateOut / isoDate (utils.js) and
// computeSnapshotMetrics (analytics.js) at run time. Loaded on reporting.html (straight before admin.js)
// and in the worker's own script list; not in CONFIG.MCP.scripts.

// 'YYYY-MM-DD' from a Date's UTC parts. A day string is built from UTC getters on purpose: no
// local getters, no day-truncating suffix (lint-dates, N-091).
function _snapDayString(d) {
  return d.getUTCFullYear() + '-' +
    String(d.getUTCMonth() + 1).padStart(2, '0') + '-' +
    String(d.getUTCDate()).padStart(2, '0');
}

// The most recent Sunday on or before the UTC date of nowMs: the week-ending the Monday worker writes.
// Monday 2026-12-14 -> '2026-12-13'; a Sunday -> that Sunday. NOT getWeekEnding(): that uses local
// getters and returns the NEXT Sunday.
function lastCompletedWeekEnding(nowMs) {
  const d = new Date(nowMs);
  return _snapDayString(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - d.getUTCDay())));
}

// True for a real calendar day string that falls on a Sunday (WeekEndingDate is always the Sunday).
function isValidWeekEnding(str) {
  if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const d = new Date(str + 'T00:00:00Z');
  return !isNaN(d.getTime()) && _snapDayString(d) === str && d.getUTCDay() === 0;
}

// { weekEnding, weekStart } as 'YYYY-MM-DD'. weekStart = weekEnding - 6 days.
function snapshotWeekWindow(weekEnding) {
  // Same-week 6-day offset, not a month-boundary crossing — safe local
  // Date arithmetic, same pattern getWeekEnding() itself already uses.
  // N-090: UTC throughout. weekEnding is a 'YYYY-MM-DD' day string, and
  // weekStart is compared as one against spDateIn(pl.OfferAcceptedDate)
  // — so derive it without ever touching a local getter.
  // spDateOut → spDateIn is a deliberate round-trip: Date → canonical
  // SharePoint string → safe day string. localDayISO() would be WRONG here:
  // ws is UTC-midnight, and local getters would shift it under BST.
  const weekStartDate = utcDateOnly(weekEnding);
  weekStartDate.setUTCDate(weekStartDate.getUTCDate() - 6);
  return { weekEnding, weekStart: spDateIn(spDateOut(weekStartDate)) };
}

// The existing Snapshots row for (project, week), or undefined. The upsert key.
function findSnapshotRow(existing, projectId, weekEnding) {
  return (existing || []).find(s =>
    String(s.ProjectIDLookupId) === String(projectId) &&
    s.WeekEndingDate && spDateIn(s.WeekEndingDate) === weekEnding);
}

// The exact `fields` object written for one project and week.
//   data = { allRoles, allActivity, allPlacements, allHeadcount, stageHistory, fillMap }
//          (the whole-company reads; this function filters them to the project)
//   nowIso = the CreatedAt instant
function snapshotRowForProject(p, weekEnding, weekStart, data, nowIso) {
  const roles   = data.allRoles.filter(r => String(r.ProjectIDLookupId) === String(p.id));
  const roleIds = new Set(roles.map(r => String(r.id)));

  const weekActivity = data.allActivity.filter(a =>
    String(a.ProjectIDLookupId) === String(p.id) &&
    a.WeekEndingDate && spDateIn(a.WeekEndingDate) === weekEnding);

  // Full history, not week-windowed — isRoleFlagged() needs a role's
  // entire activity to evaluate correctly (N-114; see computeSnapshotMetrics).
  const roleActivityForFlagging = data.allActivity.filter(a =>
    roleIds.has(String(a.RoleIDLookupId)));

  const weekPlacements = data.allPlacements.filter(pl => {
    const rid = String(pl.RoleIDLookupId || pl.RoleID || '');
    if (!roleIds.has(rid) || !pl.OfferAcceptedDate) return false;
    const d = spDateIn(pl.OfferAcceptedDate);
    return d >= weekStart && d <= weekEnding;
  });

  // By RoleID, not ProjectID — immune to headcount/project drift.
  const headcount = data.allHeadcount.filter(hc => roleIds.has(String(hc.RoleID)));
  const metrics = computeSnapshotMetrics(roles, weekActivity, weekPlacements, roleActivityForFlagging,
    data.stageHistory, { headcount, fillMap: data.fillMap });

  return {
    Title:              `${p.CustomerName || 'Project ' + p.id} — wk ending ${weekEnding}`,
    ProjectIDLookupId:  parseInt(p.id),
    WeekEndingDate:     isoDate(weekEnding),
    OpenRoles:          metrics.openRoles,
    RolesByStage:       JSON.stringify(metrics.rolesByStage),
    AvgDaysOpen:        metrics.avgDaysOpen,
    PlacementsInPeriod: metrics.placementsInPeriod,
    ActivityTotals:     JSON.stringify(metrics.activityTotals),
    FlaggedCount:       metrics.flaggedCount,
    Utilisation:        null,
    CreatedAt:          nowIso,
  };
}
