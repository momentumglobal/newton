// js/bulk-activity.js — N-147 (T-2a) Bulk weekly activity entry
//
// One grid row per role the signed-in user can see, one save. Sub-view of the
// Weekly Activity page: no `PAGES` entry and no sidebar item, reached only by
// the "Bulk log week" button in that page's header. Same shape as
// showAddActivityForm(), which also renders straight into #main-content;
// "Back to Weekly Activity" returns via navigateTo('activity') so
// nav.js's `currentPage` never goes stale.
//
// Rules this file follows — read before editing:
//  * No graphRequest here. Reads go through getWeeklyActivityForWeek(),
//    getScopedRolesVisibleTo() and getProjects(); writes through
//    createItem()/updateItem() (api.js / graph-client.js).
//  * WeeklyActivity field names are ASYMMETRIC. Write `Yeare` and
//    `InterviewTwoPlus`; the same values read back as `Year` and
//    `Interview2Plus` (FIELD_ALIASES.WeeklyActivity, graph-client.js). That is why
//    BULK_COUNT_FIELDS carries readKey and writeKey separately — do not
//    "tidy" them into one. N-548: the nine fields, the row key, the field build and the
//    Talent Partner pick now live in weekly-activity-logic.js, shared with the form,
//    mobile quick-log and Newton for Claude; this file only renders and tracks dirt.
//  * WeekEndingDate buckets on the SUNDAY, never the Friday. getWeekEnding()
//    is the only way this file produces one.
//  * Untouched rows are never written. Dirty tracking is the whole point of
//    the feature (it is why N-148's carry-forward was dropped).

// Nine counts, in the same order as the single-role form in forms-weekly.js (N-548: derived from
// WEEKLY_COUNT_FIELDS in weekly-activity-logic.js, the one list).
const BULK_COUNT_FIELDS = WEEKLY_COUNT_FIELDS.map(f => ({ readKey: f.key, writeKey: f.writeKey, label: f.label }));

// Role stages that never appear in an activity picker. Sourced from
// CONFIG.ROLE_STAGES_ACTIVITY_EXCLUDED (N-164) so the bulk grid and the
// single form in forms-weekly.js agree on which roles exist.
// NOT analytics.js's ACTIVE_STAGES: config.js carries an explicit warning that
// it references two stage values ('Placed', 'Closed') absent from this build.
const BULK_EXCLUDED_STAGES = CONFIG.ROLE_STAGES_ACTIVITY_EXCLUDED;

let _bulkWeekEnding = null;  // 'YYYY-MM-DD', always a Sunday
let _bulkRows       = [];
let _bulkSaving     = false; // N-006 in-flight guard

// N-147 diff-2 — the bulk grid is desktop-only: twelve columns and a 900px
// minimum table width, which is not a phone layout under any amount of
// squeezing. mobile.html never loads this file and app.js already redirects
// sub-768px viewports away from reporting.html, so the app itself was never
// exposed. What this guards is "Switch to desktop view"
// (sessionStorage newton_force_desktop), which suppresses that redirect and
// leaves a phone on the desktop page. Deliberately the SAME two signals
// app.js redirects on, so the two can never disagree about what "mobile"
// means. Evaluated per render, not cached — a resize between renders is
// picked up on the next navigation.
function bulkEntryAvailable() {
  let isApp = false;
  try { isApp = localStorage.getItem('newton_mobile') === '1'; } catch (e) {}
  return !isApp && window.innerWidth >= 768;
}

// N-548: resolveRowTalentPartner (which Talent Partner a grid row is written against) moved to
// weekly-activity-logic.js, unchanged, so the Claude tool picks the same person.

async function renderBulkActivityPage(weekEnding = null) {
  // Belt and braces. pages.js hides the entry button when this is false, but
  // a deep link, a bookmark or a console call still lands here directly.
  if (!bulkEntryAvailable()) {
    toast('Bulk log week is desktop only — use Log Activity to record a single role.',
      { type: 'info', duration: 6000 });
    navigateTo('activity');
    return;
  }
  const main = document.getElementById('main-content');
  main.innerHTML = skeletonTable(6, 6);
  _bulkWeekEnding = getWeekEnding(weekEnding || localDayISO());
  _bulkRows = [];

  const user = getCurrentUser();
  let roles, weekRows, projects, writableIds;
  try {
    [roles, weekRows, projects, writableIds] = await Promise.all([
      // Generic role-visibility resolver: admin -> all roles, DM -> roles on
      // their projects, TP -> roles whose TalentPartner column matches them.
      getScopedRolesVisibleTo(user.email, _resolvedRole),
      getWeeklyActivityForWeek(_bulkWeekEnding),
      getProjects(false),
      getUserWritableProjectIds(user.email),   // N-369
    ]);
  } catch (e) {
    main.innerHTML = `<div class="page-header"><h2>Bulk log week</h2>
      <div class="page-header-actions">
        <button type="button" class="btn-secondary"${act('navigateTo', 'activity')}>Back to Weekly Activity</button>
      </div></div>`;
    toast(`Could not load the bulk grid: ${e.message}`, { type: 'error', duration: 0 });
    return;
  }

  const projectNames = Object.fromEntries(
    projects.map(p => [String(p.id), p.CustomerName || '—'])
  );

  // Existing rows for this week, keyed role + owner. The owner is part of the
  // key because two TPs may each log their own activity against one shared
  // role; matching on role alone would make one overwrite the other.
  const existingByKey = {};
  weekRows.forEach(r => {
    const rid = String(r.RoleIDLookupId || r.RoleID || '');
    const tp  = String(r.TalentPartner || '').toLowerCase();
    existingByKey[weeklyRowKey(rid, tp)] = r;
  });

  // N-165: getScopedRolesVisibleTo's per-project arrays can no longer contain
  // duplicate roles — getUserProjectIds de-dupes project IDs at source — so
  // no local Map de-dupe is needed here any more.
  _bulkRows = roles
    .filter(r => !BULK_EXCLUDED_STAGES.includes(r.Stage))
    .filter(r => canWriteProject(_resolvedRole, r.ProjectIDLookupId || r.ProjectID, writableIds))   // N-369
    .map(r => {
      const roleId    = String(r.id);
      const projectId = String(r.ProjectIDLookupId || r.ProjectID || '');
      const tpEmail   = resolveRowTalentPartner(r.TalentPartner, user.email);
      const existing  = tpEmail ? existingByKey[weeklyRowKey(roleId, tpEmail)] : null;
      const counts    = {};
      BULK_COUNT_FIELDS.forEach(f => {
        counts[f.readKey] = Number(existing && existing[f.readKey]) || 0;
      });
      return {
        roleId,
        projectId,
        roleLabel:   r.Location ? `${r.RoleTitle} (${r.Location})` : r.RoleTitle,
        projectName: projectNames[projectId] || '—',
        tpEmail,
        existingId:  existing ? existing.id : null,
        etag:        existing ? rowETag(existing) : null,   // N-571: If-Match for this row's update
        counts,
        dirty:  false,
        status: 'idle',
        error:  null,
      };
    })
    .sort((a, b) =>
      (a.projectName || '').localeCompare(b.projectName || '') ||
      (a.roleLabel   || '').localeCompare(b.roleLabel   || '')
    );

  const n = _bulkRows.length;
  main.innerHTML = `
    <div class="page-header">
      <h2>Bulk log week</h2>
      <div class="page-header-actions">
        <button type="button" class="btn-secondary" id="bulk-cancel"
          ${act('navigateTo', 'activity').trim()}>Back to Weekly Activity</button>
        <button type="button" class="btn-primary" id="bulk-save"
          ${act('saveBulkActivity').trim()}>Save all</button>
      </div>
    </div>
    <div class="table-toolbar">
      <div class="form-group project-filter-select">
        <label>Week Ending Date</label>
        <input type="date" id="bulk-week-ending" value="${escAttr(_bulkWeekEnding)}"
          ${actOn('change', 'onBulkWeekChange', ACT_VALUE).trim()}>
      </div>
      <div class="bulk-grid-hint">Week ${getISOWeek(_bulkWeekEnding)} · ${n} role${n === 1 ? '' : 's'} · only edited rows are saved</div>
    </div>
    <div class="bulk-grid-scroll table-scroll">${_bulkGridHtml()}</div>
  `;
  lucide.createIcons();
}

function _bulkGridHtml() {
  const colspan = 2 + BULK_COUNT_FIELDS.length;
  if (!_bulkRows.length) {
    return `<table class="data-table bulk-grid"><tbody>${emptyStateRow({
      colspan,
      icon: 'activity',
      message: 'No active roles to log activity against.',
    })}</tbody></table>`;
  }
  let lastProject = null;
  const body = _bulkRows.map((row, i) => {
    let head = '';
    if (row.projectName !== lastProject) {
      lastProject = row.projectName;
      head = `<tr class="bulk-grid-group-head"><td colspan="${colspan}">${escHtml(row.projectName)}</td></tr>`;
    }
    return head + _bulkRowHtml(row, i);
  }).join('');
  return `<table class="data-table bulk-grid">
    <thead><tr>
      <th>Role</th>
      ${BULK_COUNT_FIELDS.map(f => `<th class="bulk-grid-num">${escHtml(f.label)}</th>`).join('')}
      <th>Status</th>
    </tr></thead>
    <tbody>${body}</tbody>
  </table>`;
}

function _bulkRowClass(row) {
  return [
    'bulk-row',
    row.tpEmail ? '' : 'bulk-row--unassigned',
    row.dirty ? 'bulk-row--dirty' : '',
    row.status === 'saved'  ? 'bulk-row--saved'  : '',
    row.status === 'failed' ? 'bulk-row--failed' : '',
  ].filter(Boolean).join(' ');
}

function _bulkRowHtml(row, i) {
  const disabled = row.tpEmail ? '' : 'disabled';
  const inputs = BULK_COUNT_FIELDS.map(f => `
    <td class="bulk-grid-num"><input type="number" min="0" class="bulk-grid-input"
      value="${Number(row.counts[f.readKey]) || 0}"
      ${actOn('input', 'onBulkInput', i, f.readKey, ACT_VALUE).trim()} ${disabled}></td>`
  ).join('');
  return `<tr id="bulk-row-${i}" class="${_bulkRowClass(row)}">
    <td>${escHtml(row.roleLabel)}</td>
    ${inputs}
    <td class="bulk-grid-row-status" id="bulk-status-${i}">${_bulkStatusHtml(row)}</td>
  </tr>`;
}

function _bulkStatusHtml(row) {
  if (!row.tpEmail)            return '<span class="bulk-status-note">No assigned Talent Partner</span>';
  if (row.status === 'saving') return '<span class="bulk-status-note">Saving…</span>';
  if (row.status === 'saved')  return '<span class="bulk-status-ok">Saved</span>';
  if (row.status === 'failed') return `<span class="bulk-status-fail">${escHtml(row.error || 'Failed')}</span>`;
  if (row.dirty)               return '<span class="bulk-status-note">Unsaved</span>';
  if (row.existingId)          return '<span class="bulk-status-note">Logged</span>';
  return '';
}

// Repaints ONLY the row's class and its status cell. Never re-renders the
// number inputs — doing so mid-typing would destroy focus and caret position.
function _repaintBulkRow(i) {
  const row = _bulkRows[i];
  if (!row) return;
  const tr = document.getElementById(`bulk-row-${i}`);
  const st = document.getElementById(`bulk-status-${i}`);
  if (tr) tr.className = _bulkRowClass(row);
  if (st) st.innerHTML = _bulkStatusHtml(row);
}

function onBulkInput(i, field, value) {
  const row = _bulkRows[i];
  if (!row || !row.tpEmail || _bulkSaving) return;
  row.counts[field] = Math.max(0, parseInt(value, 10) || 0);
  row.dirty = true;
  if (row.status === 'saved' || row.status === 'failed') {
    row.status = 'idle';
    row.error  = null;
  }
  _repaintBulkRow(i);
}

async function onBulkWeekChange(value) {
  if (_bulkSaving || !value) return;
  const sunday = getWeekEnding(value);
  const input  = document.getElementById('bulk-week-ending');
  if (_bulkRows.some(r => r.dirty)) {
    const go = await confirmModal({
      title:        'Discard unsaved changes?',
      message:      'This grid has activity you have not saved yet. Loading another week will discard it.',
      confirmLabel: 'Discard and load',
      cancelLabel:  'Stay here',
      danger:       true,
    });
    if (!go) {
      if (input) input.value = _bulkWeekEnding;  // put the control back
      return;
    }
  }
  await renderBulkActivityPage(sunday);
}

// N-006 precedent: concurrent saves duplicated rows there, and the same
// failure mode is available here once per role. Every control that can start
// or alter a save is disabled for the duration, and re-enabled in a finally.
function _setBulkControlsDisabled(disabled) {
  document.querySelectorAll('#main-content .bulk-grid-input').forEach(el => {
    const tr = el.closest('tr');
    // An unassigned row's inputs are permanently disabled — never re-enable them.
    if (!disabled && tr && tr.classList.contains('bulk-row--unassigned')) return;
    el.disabled = disabled;
  });
  const wk = document.getElementById('bulk-week-ending');
  if (wk) wk.disabled = disabled;
  const cancel = document.getElementById('bulk-cancel');
  if (cancel) cancel.disabled = disabled;
}

function _bulkFieldsFor(row) {
  // N-548: the build is weeklyFields() (weekly-activity-logic.js). The year is read off the day
  // string itself there, never via new Date() — that shifts a boundary date by a day under BST.
  return weeklyFields({
    projectId:  row.projectId,
    roleId:     row.roleId,
    tpEmail:    row.tpEmail,
    weekEnding: _bulkWeekEnding,
    counts:     row.counts,
    now:        new Date().toISOString(),
  });
}

async function saveBulkActivity() {
  if (_bulkSaving) return;
  const toSave = _bulkRows.filter(r => r.dirty && r.tpEmail);
  if (!toSave.length) {
    toast('No changes to save.', { type: 'info' });
    return;
  }

  _bulkSaving = true;
  const btn = document.getElementById('bulk-save');
  setButtonLoading(btn);
  _setBulkControlsDisabled(true);

  let ok = 0, failed = 0, conflicts = 0, withHires = 0;
  try {
    // N-369: one write-gate read for the batch. Fails closed — nothing saved.
    let writableIds;
    try {
      writableIds = await getUserWritableProjectIds(getCurrentUser().email);
    } catch (e) {
      console.warn('N-369: bulk write check failed', e);
      toast(PROJECT_WRITE_CHECK_FAILED, { type: 'error', duration: 0 });
      return;
    }
    // Sequential, not Promise.all: SharePoint throttles concurrent writes, and
    // a partial failure is only comprehensible if the rows went in order.
    for (const row of toSave) {
      const i = _bulkRows.indexOf(row);
      row.status = 'saving';
      row.error  = null;
      _repaintBulkRow(i);
      try {
        if (!canWriteProject(_resolvedRole, row.projectId, writableIds)) throw new Error(projectReadOnlyMessage());   // N-369
        const fields = _bulkFieldsFor(row);
        const saved = await saveWeeklyRow({ existingId: row.existingId, fields, ifMatch: row.etag });   // N-548 (api-weekly.js); N-571 If-Match
        // Keep the new id so an immediate re-save updates this row rather
        // than creating a second record for the same role and week.
        if (saved.id) row.existingId = saved.id;
        row.etag     = saved.eTag || null;   // N-571: even a same-value save bumps the version
        row.conflict = false;
        row.status = 'saved';
        row.dirty  = false;
        ok++;
        if (Number(row.counts.Hires) > 0) withHires++;
      } catch (e) {
        // Stays dirty on purpose: the row keeps what was typed and can be
        // re-saved without touching the rows that already succeeded.
        row.status = 'failed';
        row.error  = e.message;
        // N-571: changed by someone else since the grid loaded. Marked like a failed row (message from
        // CONFIG.CONCURRENCY); one conflict toast after the run offers Reload for these rows only.
        row.conflict = !!(e && e.conflict);
        if (row.conflict) conflicts++; else failed++;
      }
      _repaintBulkRow(i);
    }
  } finally {
    _bulkSaving = false;
    clearButtonLoading(btn);
    _setBulkControlsDisabled(false);
  }

  // Persistent (duration 0) on any failure — a partial save must not scroll
  // past before it is read. Stay on the grid either way, so failed rows
  // remain visible and re-savable.
  if (failed && ok) {
    toast(`${ok} saved, ${failed} failed — see the rows marked in red.`, { type: 'error', duration: 0 });
  } else if (failed) {
    toast(failed === 1 ? 'Not saved — the row failed.' : 'Nothing saved — all rows failed.', { type: 'error', duration: 0 });
  } else if (ok) {   // N-571: a run of only conflicts has nothing to report as logged
    toast(`Logged activity for ${ok} role${ok === 1 ? '' : 's'}.`, { type: 'success' });
  }
  // The single-role form offers to record a placement when Hires > 0. One
  // modal per hiring row would be unusable in a batch, so the bulk grid
  // reminds once instead. Deliberate divergence, not a regression.
  if (ok && withHires) {
    toast('One or more hires logged — remember to record the placements.', { type: 'info', duration: 8000 });
  }
  if (conflicts) conflictToast({ conflict: true }, _bulkReloadConflicts);   // N-571
}

// N-571: Reload for the rows refused as changed by someone else — re-reads only those rows (fresh
// counts and eTag, typed values dropped); every other row, saved or still dirty, is left as it is.
// One read of the week: updateItem dropped the stale WeeklyActivity cache on the conflict.
async function _bulkReloadConflicts() {
  const rows = _bulkRows.filter(r => r.conflict && r.existingId);
  let week;
  try {
    week = await getWeeklyActivityForWeek(_bulkWeekEnding);
  } catch (e) {
    toast(`Could not reload: ${e.message}`, { type: 'error' });
    return;
  }
  rows.forEach(row => {
    const i = _bulkRows.indexOf(row);
    const fresh = week.find(w => String(w.id) === String(row.existingId));
    if (fresh) {
      BULK_COUNT_FIELDS.forEach(f => { row.counts[f.readKey] = Number(fresh[f.readKey]) || 0; });
      row.etag = rowETag(fresh);
      Object.assign(row, { conflict: false, dirty: false, status: 'idle', error: null });
    }
    const tr = document.getElementById(`bulk-row-${i}`);
    if (tr) tr.outerHTML = _bulkRowHtml(row, i);   // the inputs must show the reloaded counts
  });
}

// N-302b: delegated actions for the bulk activity grid (js/actions.js).
registerActions({
  saveBulkActivity,
  onBulkWeekChange,
  onBulkInput,
});
