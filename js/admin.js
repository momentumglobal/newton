// js/admin.js — Reporting Config Panel (Functional Areas + Delete Records)
// N-530: Delivery Managers see three tabs only (Functional Areas, Delete Records, Checklists) — configPanelTabs() (permissions.js).
let _adminTab = 'departments';
const ADMIN_PANEL_TABS = ['departments', 'delete', 'snapshots', 'checklists', 'slaTargets', 'pdp', 'onboarding'];

async function renderAdminPage() {
  const main = document.getElementById('main-content');
  const role = _resolvedRole; // N-281: resolved by app.js before any page renders; null = denied
  if (!canUseConfigPanel(role)) {
    main.innerHTML = '<p>Access denied.</p>';
    return;
  }
  main.innerHTML = skeletonPanel(6);
  await renderAdminTab(_adminTab);
}

async function renderAdminTab(tab) {
  const main = document.getElementById('main-content');
  const tabs = configPanelTabs(_resolvedRole, ADMIN_PANEL_TABS);
  if (!tabs.length) { main.innerHTML = '<p>Access denied.</p>'; return; }
  if (!tabs.includes(tab)) tab = tabs[0];   // N-530: a tab this role can't see falls back to its first
  _adminTab = tab;
  const labels = { departments: 'Functional Areas', delete: 'Delete Records', snapshots: 'Snapshots', checklists: 'Checklists', slaTargets: 'SLA targets', pdp: 'PDP', onboarding: 'Onboarding' };
  const tooltips = {
    departments: 'Manage the list of functional areas used when categorising roles across the system.',
    delete:      'Permanently delete records from the system. Use with caution — this action cannot be undone.',
    snapshots:   'Write a weekly time-series snapshot (active pipelines, pipelines by stage, avg days open, placements, activity totals) for every active project.',
    checklists:  'Build the Project and Role workflow checklists and switch them on.',
    slaTargets:  'Company default SLA targets by project type. Per-project overrides are edited on the Project page.',
    pdp:         'Switch Development & Performance (PDP) Off, Pilot or On, and choose the pilot people.',
    onboarding:  'Switch My Onboarding Off, Pilot or On, and choose the pilot joiners.',
  };
  const tabBar = tabs.map(t =>
    `<button class="btn-filter${_adminTab === t ? ' active' : ''}"${act('renderAdminTab', t)}>${labels[t]}<span class="help-tip">?<span class="help-tip-text">${tooltips[t]}</span></span></button>`
  ).join('');

  let content = '';
  if (tab === 'departments') content = await buildDepartmentsTab();
  if (tab === 'delete')      content = await buildDeleteTab();
  if (tab === 'snapshots')   content = await buildSnapshotsTab();
  if (tab === 'checklists')  content = await buildChecklistsTab();   // checklist-admin.js (N-266b)
  if (tab === 'slaTargets')  content = await buildSlaTargetsTab();   // sla-admin.js (N-382)
  if (tab === 'pdp')         content = await buildPdpTab();           // pdp-admin.js (N-445)
  if (tab === 'onboarding')  content = await buildOnboardingTab();    // onboarding-admin.js (N-496)

  main.innerHTML = `
    <div class="page-header">
      <h2>Config Panel</h2>
      <div class="filter-group">${tabBar}</div>
    </div>
    <div style="padding:24px">${content}</div>
  `;
  lucide.createIcons();
}

// ── Functional Areas Tab ───────────────────────────────────────────────
async function buildDepartmentsTab() {
  const depts = (await getDepartments()).sort((a, b) => a.DepartmentName.localeCompare(b.DepartmentName));
  const rows = depts.map(d => `
    <tr>
      <td>${escHtml(d.DepartmentName)}</td>
      <td><div class="row-actions"><button class="btn-danger"${act('deleteAdminRecord', 'Departments', Number(d.id))}>Remove</button></div></td>
    </tr>`).join('');
  const sharedNote = hasFullConfigPanel(_resolvedRole) ? ''
    : '<p class="admin-tab-intro">Functional areas are shared by every project, so adding or removing one applies to everyone.</p>';
  return `
    ${sharedNote}
    <table class="data-table" style="margin:0 0 24px">
      <thead><tr><th>Functional Area</th><th></th></tr></thead>
      <tbody>${rows || emptyStateRow({ colspan: 2, icon: 'layers', message: 'No functional areas defined yet.' })}</tbody>
    </table>
    <h3>Add Functional Area</h3>
    <div class="form-container" style="padding:0;max-width:500px">
      <div class="form-group">
        <label>Functional Area Name *</label>
        <input type="text" id="dept-name" placeholder="e.g. Software Engineering">
      </div>
      <div id="dept-error" class="form-error"></div>
      <button class="btn-primary" id="admin-submit-department"${act('submitDepartment')}>Add Functional Area</button>
    </div>
  `;
}

async function submitDepartment() {
  const name  = document.getElementById('dept-name').value.trim();
  const errEl = document.getElementById('dept-error');
  errEl.style.display = 'none';
  if (!name) {
    errEl.textContent = 'Functional area name is required.';
    errEl.style.display = 'block'; return;
  }
  const btn = document.getElementById('admin-submit-department');
  setButtonLoading(btn);
  try {
    const gate = await checkConfigPanelCapability('configFunctionalAreas');   // N-530: fresh, fail-closed
    if (!gate.ok) throw new Error(gate.reason);
    await createItem('Departments', { Title: name });
    await renderAdminTab('departments');
  } catch(e) {
    clearButtonLoading(btn);
    errEl.textContent = `Error: ${e.message}`; errEl.style.display = 'block';
  }
}

// ── Delete Tab ───────────────────────────────────────────────────────
const DELETE_LIST_CONFIG = {
  Projects:       { label: 'Projects' },
  Roles:          { label: 'Roles' },
  WeeklyActivity: { label: 'Weekly Activity' },
  Placements:     { label: 'Placements' },
  RejectedOffers: { label: 'Rejected Offers' },
};

async function buildDeleteTab() {
  // N-530: Admin gets every list; a Delivery Manager gets Roles, Weekly Activity, Placements and Rejected Offers.
  const allowed = adminDeleteLists(_resolvedRole, Object.keys(DELETE_LIST_CONFIG));
  const listOptions = allowed.map(key =>
    `<option value="${key}">${DELETE_LIST_CONFIG[key].label}</option>`
  ).join('');
  const dmNote = hasFullConfigPanel(_resolvedRole) ? ''
    : `<p class="admin-tab-intro">
      You can delete records on projects you can currently edit. Deleting a role also deletes its headcount, but
      not its weekly activity, placements or rejected offers, so delete those first if they should go too. A role
      whose headcount has a placement can't be deleted until the placement is.
    </p>`;
 
  return `
    <h3>Delete Records</h3>
    <p class="admin-tab-intro">
      Select a list, then choose the record to delete. This cannot be undone from the app —
      use SharePoint's recycle bin to recover deleted items.
    </p>
    ${dmNote}
    <div class="form-container" style="padding:0;max-width:500px">
      <div class="form-group">
        <label>List *</label>
        <select id="del-list"${actOn('change', 'loadDeleteItems', ACT_VALUE)}>
          <option value="">-- Select list --</option>
          ${listOptions}
        </select>
      </div>
      <div class="form-group">
        <label>Record *</label>
        <select id="del-item" disabled>
          <option value="">-- Select list first --</option>
        </select>
      </div>
      <div id="del-error" class="form-error"></div>
      <div id="del-confirm" class="form-danger-box">
        <span id="del-confirm-msg">Are you sure? This record will be permanently deleted.</span>
        <div style="margin-top:10px;display:flex;gap:8px">
          <button class="btn-primary btn-danger-confirm"${act('confirmDelete')}>Yes, Delete</button>
          <button class="btn-secondary"${act('cancelDelete')}>Cancel</button>
        </div>
      </div>
      <button class="btn-primary" id="del-btn"${act('initiateDelete')}>Delete Record</button>
    </div>
  `;
}

async function loadDeleteItems(listName) {
  const select = document.getElementById('del-item');
  if (!listName) { select.innerHTML = '<option value="">-- Select list first --</option>'; select.disabled = true; return; }
  select.innerHTML = '<option value="">Loading...</option>'; select.disabled = true;
  try {
    let options = [];
    // N-530: a Delivery Manager is offered only records on projects they can write; Admin sees all.
    // A record whose project cannot be resolved is not offered. A list outside the role's lists is refused.
    if (!adminDeleteLists(_resolvedRole, [listName]).length) {
      select.innerHTML = '<option value="">-- Not available --</option>';
      return;
    }
    const full = hasFullConfigPanel(_resolvedRole);
    const scopeIds = full ? null : await getUserWritableProjectIds(getCurrentUser().email);
    const inScope = (rec, rolesById) => full ||
      canDeleteAdminRecord(_resolvedRole, listName, adminDeleteRecordProjectId(listName, rec, rolesById), scopeIds);
    const rolesByIdOf = rows => Object.fromEntries(rows.map(r => [String(r.id), r]));

    if (listName === 'Projects') {
      const items = await getItems('Projects');
      options = items
        .sort((a, b) => (a.CustomerName || '').localeCompare(b.CustomerName || ''))
        .map(i => ({ id: i.id, label: i.CustomerName || `ID ${i.id}` }));

    } else if (listName === 'Roles') {
      const [items, projects] = await Promise.all([getItems('Roles'), getItems('Projects')]);
      const projMap = Object.fromEntries(projects.map(p => [String(p.id), p.CustomerName]));
      options = items
        .filter(i => inScope(i))
        .sort((a, b) => {
          const pa = projMap[String(a.ProjectIDLookupId)] || '';
          const pb = projMap[String(b.ProjectIDLookupId)] || '';
          const pc = pa.localeCompare(pb);
          if (pc !== 0) return pc;
          const ra = a.Location ? `${a.RoleTitle} (${a.Location})` : (a.RoleTitle || '');
          const rb = b.Location ? `${b.RoleTitle} (${b.Location})` : (b.RoleTitle || '');
          return ra.localeCompare(rb);
        })
        .map(i => {
          const proj = projMap[String(i.ProjectIDLookupId)] || '—';
          const role = i.Location ? `${i.RoleTitle} (${i.Location})` : (i.RoleTitle || `ID ${i.id}`);
          return { id: i.id, label: `${proj} — ${role}` };
        });

    } else if (listName === 'WeeklyActivity') {
      const [items, roles, projects] = await Promise.all([getItems('WeeklyActivity'), getItems('Roles'), getItems('Projects')]);
      const projMap = Object.fromEntries(projects.map(p => [String(p.id), p.CustomerName]));
      const roleMap = Object.fromEntries(roles.map(r => [String(r.id), { title: r.RoleTitle, location: r.Location, projectId: String(r.ProjectIDLookupId) }]));
      const rolesById = rolesByIdOf(roles);
      options = items
        .filter(i => inScope(i, rolesById))
        .sort((a, b) => {
          const rid_a = String(a.RoleIDLookupId || a.RoleID || '');
          const rid_b = String(b.RoleIDLookupId || b.RoleID || '');
          const pa = projMap[roleMap[rid_a]?.projectId] || '';
          const pb = projMap[roleMap[rid_b]?.projectId] || '';
          const pc = pa.localeCompare(pb);
          if (pc !== 0) return pc;
          const wc = Number(b.WeekNumber) - Number(a.WeekNumber);
          if (wc !== 0) return wc;
          const ra = roleMap[rid_a] ? (roleMap[rid_a].location ? `${roleMap[rid_a].title} (${roleMap[rid_a].location})` : roleMap[rid_a].title) : '';
          const rb = roleMap[rid_b] ? (roleMap[rid_b].location ? `${roleMap[rid_b].title} (${roleMap[rid_b].location})` : roleMap[rid_b].title) : '';
          return ra.localeCompare(rb);
        })
        .map(i => {
          const rid = String(i.RoleIDLookupId || i.RoleID || '');
          const r = roleMap[rid];
          const proj = r ? (projMap[r.projectId] || '—') : '—';
          const role = r ? (r.location ? `${r.title} (${r.location})` : r.title) : '—';
          return { id: i.id, label: `${proj} — ${role} — Wk ${i.WeekNumber}` };
        });

    } else if (listName === 'Placements') {
      const [items, roles, projects] = await Promise.all([getItems('Placements'), getItems('Roles'), getItems('Projects')]);
      const projMap = Object.fromEntries(projects.map(p => [String(p.id), p.CustomerName]));
      const roleMap = Object.fromEntries(roles.map(r => [String(r.id), { title: r.RoleTitle, projectId: String(r.ProjectIDLookupId) }]));
      const rolesById = rolesByIdOf(roles);
      options = items
        .filter(i => inScope(i, rolesById))
        .sort((a, b) => new Date(b.OfferAcceptedDate || 0) - new Date(a.OfferAcceptedDate || 0))
        .map(i => {
          const rid = String(i.RoleIDLookupId || i.RoleID || '');
          const r = roleMap[rid];
          const proj = r ? (projMap[r.projectId] || '—') : '—';
          const role = r ? r.title : '—';
          return { id: i.id, label: `${proj} — ${role} — ${i.CandidateName || `ID ${i.id}`}` };
        });

    } else if (listName === 'RejectedOffers') {
      const [items, roles, projects] = await Promise.all([getItems('RejectedOffers'), getItems('Roles'), getItems('Projects')]);
      const projMap = Object.fromEntries(projects.map(p => [String(p.id), p.CustomerName]));
      const roleMap = Object.fromEntries(roles.map(r => [String(r.id), { title: r.RoleTitle, projectId: String(r.ProjectIDLookupId) }]));
      const rolesById = rolesByIdOf(roles);
      options = items
        .filter(i => inScope(i, rolesById))
        .sort((a, b) => new Date(b.RejectionDate || 0) - new Date(a.RejectionDate || 0))
        .map(i => {
          const rid = String(i.RoleIDLookupId || i.RoleID || '');
          const r = roleMap[rid];
          const proj = r ? (projMap[r.projectId] || '—') : '—';
          const role = r ? r.title : '—';
          return { id: i.id, label: `${proj} — ${role} — ${i.CandidateName || `ID ${i.id}`}` };
        });
    }

    select.innerHTML = '<option value="">-- Select record --</option>' +
      options.map(o => `<option value="${o.id}">${escHtml(o.label)}</option>`).join('');
    select.disabled = false;
  } catch(e) { select.innerHTML = '<option value="">-- Error loading records --</option>'; }
}

async function initiateDelete() {
  const list  = document.getElementById('del-list').value;
  const id    = document.getElementById('del-item').value;
  const errEl = document.getElementById('del-error');
  errEl.style.display = 'none';
  if (!list || !id) { errEl.textContent = 'Please select a list and a record.'; errEl.style.display = 'block'; return; }
  // N-586: a role goes with its headcount rows; say how many. A failed read keeps the plain wording.
  const msgEl = document.getElementById('del-confirm-msg');
  let note = '';
  if (list === 'Roles') {
    try {
      const n = (await getHeadcountForRole(id)).length;
      if (n) note = ` This role and its ${n} headcount ${n === 1 ? 'row' : 'rows'} will be permanently deleted.`;
    } catch (e) {
      console.warn('N-586: headcount count for the delete confirmation failed', e);
    }
  }
  msgEl.textContent = note ? 'Are you sure?' + note : 'Are you sure? This record will be permanently deleted.';
  document.getElementById('del-confirm').style.display = 'block';
  document.getElementById('del-btn').style.display = 'none';
}

async function confirmDelete() {
  const list   = document.getElementById('del-list').value;
  const id     = document.getElementById('del-item').value;
  const yesBtn = document.querySelector('#del-confirm .btn-primary');
  setButtonLoading(yesBtn, 'Deleting…');
  try {
    // N-530: fresh, fail-closed check (Admin passes; a Delivery Manager needs the record's project to be one
    // they can write). Nothing is deleted on a refusal.
    const gate = await checkAdminDelete(list, id);
    if (!gate.ok) throw new Error(gate.reason);
    // N-586: a role's headcount goes first (refused when one holds a placement), so a failure between the two
    // deletes leaves a role with no headcount, never an orphaned headcount; a second click finishes it.
    if (list === 'Roles') {
      const hc = await deleteRoleHeadcount(id);
      if (!hc.ok) throw new Error(hc.reason);
    }
    // N-176: was a raw graphRequest('DELETE', ...), which bypassed
    // _cacheInvalidate() entirely and left the deleted row in the read
    // cache. deleteItem() is the identical DELETE plus invalidation.
    await deleteItem(list, id);
    await renderAdminTab('delete');
  } catch(e) {
    clearButtonLoading(yesBtn);
    document.getElementById('del-error').textContent = `Error: ${e.message}`;
    document.getElementById('del-error').style.display = 'block';
    document.getElementById('del-confirm').style.display = 'none';
    document.getElementById('del-btn').style.display = 'block';
  }
}

function cancelDelete() {
  document.getElementById('del-confirm').style.display = 'none';
  document.getElementById('del-btn').style.display = 'block';
}

async function deleteAdminRecord(listName, id) {
  // N-530: this only ever removes a Functional Area. Fresh, fail-closed capability check first.
  if (listName !== 'Departments') return;
  if (!(await confirmModal({ message: 'Remove this record?', confirmLabel: 'Remove', danger: true }))) return;
  const gate = await checkConfigPanelCapability('configFunctionalAreas');
  if (!gate.ok) { toast(gate.reason, { type: 'error' }); return; }
  // N-176: see confirmDelete() above — raw DELETE skipped cache invalidation.
  await deleteItem(listName, id);
  await renderAdminTab(_adminTab);
}

// ── Snapshots Tab (N-085 / L-1a) ─────────────────────────────────────
async function buildSnapshotsTab() {
  const [snapshots, projects] = await Promise.all([getItems('Snapshots'), getProjects(false)]);
  const projMap = Object.fromEntries(projects.map(p => [String(p.id), p.CustomerName]));
  const rows = snapshots
    .slice()
    .sort((a, b) => new Date(b.WeekEndingDate || 0) - new Date(a.WeekEndingDate || 0))
    .slice(0, 30)
    .map(s => `
    <tr>
      <td>${escHtml(projMap[String(s.ProjectIDLookupId)] || '—')}</td>
      <td>${s.WeekEndingDate ? new Date(s.WeekEndingDate).toLocaleDateString('en-GB', {day:'2-digit',month:'short',year:'numeric'}) : '—'}</td>
      <td>${s.OpenRoles ?? '—'}</td>
      <td>${s.AvgDaysOpen ?? '—'}</td>
      <td>${s.PlacementsInPeriod ?? '—'}</td>
      <td>${s.FlaggedCount ?? '—'}</td>
    </tr>`).join('');
  return `
    <h3>Time-Series Snapshots</h3>
    <p class="admin-tab-intro">
      Writes one row per active project into the <code>Snapshots</code> list for the current week —
      active pipelines, pipelines by stage, avg days open, placements, activity totals and flagged count.
      Running it again in the same week updates the existing rows rather than duplicating them.
      Utilisation is not tracked per project — see N-115.
    </p>
    <button class="btn-primary" id="snapshot-btn"${act('writeSnapshotsNow')}>Write Snapshot Now</button>
    <div id="snapshot-status" style="display:none;font-size:13px;margin:12px 0"></div>
    <table class="data-table" style="margin-top:20px">
      <thead><tr><th>Project</th><th>Week Ending</th><th>Active Pipelines</th><th>Avg Days Open</th><th>Placements</th><th>Flagged</th></tr></thead>
      <tbody>${rows || emptyStateRow({ colspan: 6, icon: 'camera', message: 'No snapshots written yet.' })}</tbody>
    </table>
  `;
}
async function writeSnapshotsNow() {
  const btn    = document.getElementById('snapshot-btn');
  const status = document.getElementById('snapshot-status');
  status.style.display = 'none';
  setButtonLoading(btn, 'Loading data…');
  try {
    
    // Same-week 6-day offset, not a month-boundary crossing — safe local
    // Date arithmetic, same pattern getWeekEnding() itself already uses.
    const weekEnding    = getWeekEnding();
    // N-090: UTC throughout. weekEnding is a 'YYYY-MM-DD' day string, and
    // weekStart is compared as one against spDateIn(pl.OfferAcceptedDate)
    // below — so derive it without ever touching a local getter.
    // spDateOut → spDateIn is a deliberate round-trip: Date → canonical
    // SharePoint string → safe day string. localDayISO() would be WRONG here:
    // ws is UTC-midnight, and local getters would shift it under BST.
    const weekStartDate = utcDateOnly(weekEnding);
    weekStartDate.setUTCDate(weekStartDate.getUTCDate() - 6);
    const weekStart = spDateIn(spDateOut(weekStartDate));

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

    for (let i = 0; i < projects.length; i++) {
      const p = projects[i];
      setButtonLoading(btn, `Writing ${i + 1} of ${projects.length}…`);

      const roles   = allRoles.filter(r => String(r.ProjectIDLookupId) === String(p.id));
      const roleIds = new Set(roles.map(r => String(r.id)));

      const weekActivity = allActivity.filter(a =>
        String(a.ProjectIDLookupId) === String(p.id) &&
        a.WeekEndingDate && spDateIn(a.WeekEndingDate) === weekEnding);

      // Full history, not week-windowed — isRoleFlagged() needs a role's
      // entire activity to evaluate correctly (N-114; see computeSnapshotMetrics).
      const roleActivityForFlagging = allActivity.filter(a =>
        roleIds.has(String(a.RoleIDLookupId)));

      const weekPlacements = allPlacements.filter(pl => {
        const rid = String(pl.RoleIDLookupId || pl.RoleID || '');
        if (!roleIds.has(rid) || !pl.OfferAcceptedDate) return false;
        const d = spDateIn(pl.OfferAcceptedDate);
        return d >= weekStart && d <= weekEnding;
      });

      // By RoleID, not ProjectID — immune to headcount/project drift.
      const headcount = allHeadcount.filter(hc => roleIds.has(String(hc.RoleID)));
      const metrics = computeSnapshotMetrics(roles, weekActivity, weekPlacements, roleActivityForFlagging, stageHistory, { headcount, fillMap });

      const fields = {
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
        CreatedAt:          new Date().toISOString(),
      };

      const match = existing.find(s =>
        String(s.ProjectIDLookupId) === String(p.id) &&
        s.WeekEndingDate && spDateIn(s.WeekEndingDate) === weekEnding);

      if (match) await updateItem('Snapshots', match.id, fields);
      else       await createItem('Snapshots', fields);
    }

    clearButtonLoading(btn);
    status.classList.add('form-status--ok');
    status.classList.remove('form-status--error');
    status.textContent   = `Wrote snapshots for ${projects.length} project${projects.length === 1 ? '' : 's'} (week ending ${weekEnding}).`;
    status.style.display = 'block';
    await renderAdminTab('snapshots');
  } catch (e) {
    clearButtonLoading(btn);
    status.classList.add('form-status--error');
    status.classList.remove('form-status--ok');
    status.textContent   = `Error: ${e.message}`;
    status.style.display = 'block';
  }
}

// N-302e: delegated actions this file owns (js/actions.js). Never register a name twice.
registerActions({
  renderAdminTab,
  deleteAdminRecord,
  submitDepartment,
  loadDeleteItems,
  confirmDelete,
  cancelDelete,
  initiateDelete,
  writeSnapshotsNow,
});
