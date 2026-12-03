// js/os-admin.js — Newton OS Admin (User Assignments + Leadership Access)
// N-246 — hoisted out of renderOsAdminPage() to module scope so admin.html's
// deep-link handler can validate a hash against the same list instead of
// keeping a second copy (single source of truth).
const ADMIN_TABS = ['assignments', 'leadership', 'homepage', 'ghost', 'datahealth'];
let _osAdminTab = 'assignments';
let _showInactiveAssignments = false;
let _osaSort   = null; // N-247c: { key, dir } — User Assignments table
let _osaSearch = '';   // N-247c: shared list search box (list-controls.js)
async function renderOsAdminPage(tab = 'assignments') {
  _osAdminTab = tab;
  const main = document.getElementById('main-content');
const tabs = ADMIN_TABS;
const labels = { assignments: 'User Assignments', leadership: 'Leadership Access', homepage: 'Homepage', ghost: 'Ghost Mode', datahealth: 'Data Health' };
const tooltips = {
  assignments: 'Manage user roles: one row per user. A user\'s projects come from the Project Team on each Project page. New users have no access until you add them here.',
  leadership:  'Grant Leadership-level access to users who should see the Company Dashboard without full system access.',
  homepage:    'Manage homepage appearance and seasonal effects.',
  ghost:       'Temporarily view Newton as a specific real user for testing or investigating a bug. Only visible to admins.',
  datahealth:  'Row counts per list and index status on the columns N-093 is about to filter server-side.',
};
  const tabBar = tabs.map(t =>
    `<button class="btn-filter${_osAdminTab === t ? ' active' : ''}"${act('renderOsAdminPage', t)}>${labels[t]}<span class="help-tip">?<span class="help-tip-text">${tooltips[t]}</span></span></button>`
  ).join('');
  let content = '';
  if (tab === 'assignments') content = await buildAssignmentsTab();
  if (tab === 'leadership')  content = await buildLeadershipTab();
  if (tab === 'homepage')    content = await buildHomepageTab();
  if (tab === 'ghost') content = await buildGhostTab();
  if (tab === 'datahealth') content = await buildDataHealthTab();
  main.innerHTML = `
    <div class="page-header">
      <h2>${labels[tab]}</h2>
      <div class="filter-group">${tabBar}</div>
    </div>
    <div style="padding:24px">${content}</div>
  `;
  if (tab === 'leadership') hydratePhotoImgs(main, getPhotoUrlMap);   // N-337
  lucide.createIcons();
}
// N-331: role <option>s from CONFIG.ASSIGNABLE_ROLES (order) and
// CONFIG.ROLE_LABELS (text) — no role list in this file. With no `selected`
// the browser shows the first entry (the Add form default).
function _osaRoleOptions(selected) {
  return CONFIG.ASSIGNABLE_ROLES.map(r =>
    `<option value="${escAttr(r)}"${r === selected ? ' selected' : ''}>${escHtml(CONFIG.ROLE_LABELS[r] || r)}</option>`
  ).join('');
}

// ── Assignments Tab ──────────────────────────────────────────────────
async function buildAssignmentsTab(editId = null) {
  // N-371 (PT-11): functional role only — one row per user, no Customer. A user's projects
  // come from the Project Team on each Project page (N-365).
  const assignments = await getUserAssignments();
  const visibleAssignments = _showInactiveAssignments
    ? assignments
    : assignments.filter(a => a.Active !== false);
  let editRecord = null;
  if (editId) editRecord = assignments.find(a => String(a.id) === String(editId));
  // N-247c: search after the existing show-inactive filter, before the
  // pre-existing default order (kept as-is below); sortRows layers on top.
  const roleLabel = a => CONFIG.ROLE_LABELS[a.AssignedRole] || a.AssignedRole || ''; // N-281
  const searched = filterRowsByText(visibleAssignments, _osaSearch, a => [a.UserName, a.UserEmail, roleLabel(a)]);
  const OSA_SORT_COLUMNS = {
    name:     { type: 'text', get: a => a.UserName },
    email:    { type: 'text', get: a => a.UserEmail },
    role:     { type: 'text', get: roleLabel },
  };
  const rows = sortRows([...searched].sort((a, b) => (a.UserName || '').localeCompare(b.UserName || '')), _osaSort, OSA_SORT_COLUMNS).map(a => {
    const isActive = a.Active !== false;
    return `
    <tr id="assign-row-${a.id}" style="${isActive ? '' : 'opacity:0.55'}">
      <td>${escHtml(a.UserName || '—')}${isActive ? '' : ' <span class="admin-pill-inactive">Inactive</span>'}</td>
      <td>${escHtml(a.UserEmail)}</td>
      <td>${escHtml(roleLabel(a) || '—')}</td>
      <td>
        <div class="row-actions" style="gap:12px;align-items:center">
          <a href="#"${act('showEditAssignment', Number(a.id))}>Edit</a>
          <button class="btn-secondary"${act('toggleAssignmentActive', Number(a.id), !isActive)}>${isActive ? 'Deactivate' : 'Reactivate'}</button>
          <button class="btn-danger"${act('deleteOsAdminRecord', 'UserAssignments', Number(a.id))}>Remove</button>
        </div>
      </td>
    </tr>`;
  }).join('');
  
  const editForm = editRecord ? `
    <h3>Edit Assignment</h3>
    <div class="form-container" style="padding:0;max-width:600px">
      <div class="form-row">
        <div class="form-group">
          <label>User Display Name</label>
          <input type="text" id="assign-name" value="${escAttr(editRecord.UserName || '')}">
        </div>
        <div class="form-group">
          <label>User Email *</label>
          <input type="email" id="assign-email" value="${escAttr(editRecord.UserEmail || '')}">
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>Role *</label>
          <select id="assign-role">
            ${_osaRoleOptions(editRecord.AssignedRole)}
          </select>
        </div>
      </div>
      <div id="assign-error" class="form-error"></div>
      <div style="display:flex;gap:8px">
        <button class="btn-primary" id="osa-submit-assignment"${act('submitAssignment', Number(editRecord.id))}>Save Changes</button>
        <button class="btn-secondary"${act('renderOsAdminPage', 'assignments')}>Cancel</button>
      </div>
    </div>
  ` : `
    <h3>Add Assignment</h3>
    <div class="form-container" style="padding:0;max-width:600px">
      <div class="form-row">
        <div class="form-group">
          <label>User Display Name</label>
          <input type="text" id="assign-name" placeholder="e.g. Jane Smith">
        </div>
        <div class="form-group">
          <label>User Email *</label>
          <input type="email" id="assign-email" placeholder="jane@company.com">
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>Role *</label>
          <select id="assign-role">
            ${_osaRoleOptions()}
          </select>
        </div>
      </div>
      <div id="assign-error" class="form-error"></div>
      <button class="btn-primary" id="osa-submit-assignment"${act('submitAssignment')}>Add Assignment</button>
    </div>
  `;
  return `
    <div style="margin-bottom:12px;display:flex;align-items:center;gap:16px">
      <label style="font-size:13px;cursor:pointer">
        <input type="checkbox" ${_showInactiveAssignments ? 'checked' : ''}${actOn('change', '_toggleShowInactiveAssignments', ACT_CHECKED)}
          style="margin-right:6px">
        Show inactive assignments
      </label>
      ${listSearchBox(_osaSearch, 'setOsaSearch')}
    </div>
    ${listResultCount(searched.length, searched.length, assignments.length, null, 'assignment')}
    <table class="data-table" style="margin:0 0 24px">
      <thead><tr>
        ${sortableHeader('Name', 'name', _osaSort, 'setOsaSort')}
        ${sortableHeader('Email', 'email', _osaSort, 'setOsaSort')}
        ${sortableHeader('Role', 'role', _osaSort, 'setOsaSort')}
        <th></th>
      </tr></thead>
      <tbody>${rows || emptyStateRow({ colspan: 4, icon: 'users', message: 'No assignments yet.' })}</tbody>
    </table>
    ${editForm}
  `;
}
async function showEditAssignment(id) {
  const content = await buildAssignmentsTab(id);
  document.querySelector('#main-content > div[style]').innerHTML = content;
}
// N-281: self-guard. An admin can never demote, deactivate, re-point or
// remove their OWN active admin row from here — that is the one edit that
// can lock the last admin out. Compares against the signed-in account.
const _OSA_SELF_GUARD_MSG = "You can't remove your own admin access. Ask another admin.";
async function _osaOwnAdminRow(id) {
  const me = (getCurrentUser()?.email || '').toLowerCase();
  const row = (await getUserAssignments()).find(a => String(a.id) === String(id));
  return row && isAdminAssignment(row) && (row.UserEmail || '').toLowerCase() === me ? row : null;
}
// N-371: every row is functional-role only — no project, no customer. The two SharePoint columns
// stay on the list and are written 0 / '' so an old reader never sees a stale project.
const _OSA_NO_PROJECT = { ProjectID: 0, CustomerName: '' };
async function submitAssignment(editId = null) {
  const name    = document.getElementById('assign-name').value.trim();
  const email   = document.getElementById('assign-email').value.trim();
  const role    = document.getElementById('assign-role').value;
  const errEl   = document.getElementById('assign-error');
  errEl.style.display = 'none';
  if (!email) { errEl.textContent = 'Email is required.'; errEl.style.display = 'block'; return; }
  if (editId && await _osaOwnAdminRow(editId) &&
      (role !== 'admin' || email.toLowerCase() !== (getCurrentUser()?.email || '').toLowerCase())) {
    errEl.textContent = _OSA_SELF_GUARD_MSG; errEl.style.display = 'block'; return;
  }
  // N-371 (S-8): one row per user — refuse an email another row (any state) already has.
  const lower = email.toLowerCase();
  if ((await getUserAssignments()).some(a => String(a.id) !== String(editId) && (a.UserEmail || '').trim().toLowerCase() === lower)) {
    errEl.textContent = 'This user already has a row — edit it instead.'; errEl.style.display = 'block'; return;
  }
  const btn = document.getElementById('osa-submit-assignment') ||
              document.querySelector('.form-container .btn-primary');
  setButtonLoading(btn);
  const fields = Object.assign({ Title: lower, UserName: name, AssignedRole: role }, _OSA_NO_PROJECT);
  try {
    if (editId) {
      await updateItem('UserAssignments', editId, fields);
    } else {
      await createItem('UserAssignments', fields);
    }
    await renderOsAdminPage('assignments');
  } catch(e) {
    clearButtonLoading(btn);
    errEl.textContent = `Error: ${e.message}`; errEl.style.display = 'block';
  }
}

async function toggleAssignmentActive(id, makeActive) {
  if (!makeActive && await _osaOwnAdminRow(id)) { toast(_OSA_SELF_GUARD_MSG, { type: 'error' }); return; } // N-281
  await updateItem('UserAssignments', id, { Active: makeActive });
  renderOsAdminPage('assignments');
}

async function _toggleShowInactiveAssignments(checked) {
  _showInactiveAssignments = checked;
  renderOsAdminPage('assignments');
}

// N-247c: debounced search — re-renders through renderOsAdminPage('assignments'),
// not a direct buildAssignmentsTab() splice (that pattern is reserved for
// entering edit mode without losing the tab shell — see showEditAssignment).
const _debouncedRenderOsAssignments = debounce(async () => { await renderOsAdminPage('assignments'); focusListSearchBox(); }, 250);
function setOsaSearch(val) { _osaSearch = val || ''; _debouncedRenderOsAssignments(); }
async function setOsaSort(key) { _osaSort = nextSortState(_osaSort, key); await renderOsAdminPage('assignments'); focusSortHeader(key); }

// ── Leadership Tab ───────────────────────────────────────────────────
async function buildLeadershipTab() {
  const list = await getLeadershipAccess();
  const rows = list.map(l => `
    <tr>
      <td>${photoFileName(l.PhotoUrl)
            ? `<img data-photo="${escAttr(photoFileName(l.PhotoUrl))}" alt="" style="width:28px;height:28px;border-radius:50%;object-fit:cover">`
            : '<span class="admin-faint">—</span>'}</td>
      <td>${escHtml(l.UserName || '—')}</td>
      <td>${escHtml(l.UserEmail)}</td>
      <td>
        <div class="row-actions" style="gap:6px">
          <input type="file" id="lead-photofile-${l.id}" accept="${uploadAcceptAttr('PHOTO')}">
          <button class="btn-secondary"${act('uploadLeadershipPhoto', Number(l.id))}>Upload photo</button>
          <button class="btn-danger"${act('deleteOsAdminRecord', 'LeadershipAccess', Number(l.id))}>Remove</button>
        </div>
      </td>
    </tr>`).join('');
  return `
    <h3>Leadership Access List</h3>
    <p class="admin-tab-intro">
      These individuals have read-only access to the Company Dashboard.
    </p>
    <table class="data-table" style="margin:0 0 24px">
      <thead><tr><th>Photo</th><th>Name</th><th>Email</th><th></th></tr></thead>
      <tbody>${rows || emptyStateRow({ colspan: 4, icon: 'shield', message: 'No leadership users yet.' })}</tbody>
    </table>
    <h3>Add User</h3>
    <div class="form-container" style="padding:0;max-width:500px">
      <div class="form-row">
        <div class="form-group">
          <label>Display Name</label>
          <input type="text" id="lead-name" placeholder="e.g. Alex Jones">
        </div>
        <div class="form-group">
          <label>Email *</label>
          <input type="email" id="lead-email" placeholder="alex@company.com">
        </div>
      </div>
      <div class="form-group">
        <label>Photo <span class="admin-optional">optional</span></label>
        <input type="file" id="lead-photofile" accept="${uploadAcceptAttr('PHOTO')}">
      </div>
      <div id="lead-error" class="form-error"></div>
      <button class="btn-primary" id="osa-submit-leadership"${act('submitLeadershipUser')}>Add User</button>
    </div>
  `;
}
async function submitLeadershipUser() {
  const name  = document.getElementById('lead-name').value.trim();
  const email = document.getElementById('lead-email').value.trim();
  const file  = document.getElementById('lead-photofile')?.files?.[0] || null;
  const errEl = document.getElementById('lead-error');
  errEl.style.display = 'none';
  if (!email) { errEl.textContent = 'Email is required.'; errEl.style.display = 'block'; return; }
  if (file) {                                   // N-284: fail before anything is saved
    const photoCheck = validateUpload(file, 'PHOTO');
    if (!photoCheck.ok) { errEl.textContent = photoCheck.reason; errEl.style.display = 'block'; return; }
  }
  const btn = document.getElementById('osa-submit-leadership');
  setButtonLoading(btn);
  try {
    const saved = await createItem('LeadershipAccess', { Title: email, UserName: name });
    if (file && saved?.id) {
      const url = await uploadPeoplePhoto('leader', saved.id, file);
      if (url) await updateItem('LeadershipAccess', saved.id, { PhotoUrl: url });
    }
    await renderOsAdminPage('leadership');
  } catch(e) {
    clearButtonLoading(btn);
    errEl.textContent = `Error: ${e.message}`; errEl.style.display = 'block';
  }
}
async function uploadLeadershipPhoto(id) {
  const input = document.getElementById('lead-photofile-' + id);
  const file = input?.files?.[0];
  if (!file) { toast('Choose an image first.', { type: 'error' }); return; }
  const photoCheck = validateUpload(file, 'PHOTO');                 // N-284
  if (!photoCheck.ok) { toast(photoCheck.reason, { type: 'error' }); input.value = ''; return; }
  const btn = input.nextElementSibling;
  setButtonLoading(btn);
  try {
    const url = await uploadPeoplePhoto('leader', id, file);
    await updateItem('LeadershipAccess', id, { PhotoUrl: url });
    await renderOsAdminPage('leadership');
  } catch (e) {
    clearButtonLoading(btn);
    toast('Error uploading photo: ' + e.message, { type: 'error' });
  }
}
async function deleteOsAdminRecord(listName, id) {
  if (listName === 'UserAssignments' && await _osaOwnAdminRow(id)) { toast(_OSA_SELF_GUARD_MSG, { type: 'error' }); return; } // N-281
  if (!(await confirmModal({ message: 'Remove this record?', confirmLabel: 'Remove', danger: true }))) return;
  // N-176: raw DELETE bypassed _cacheInvalidate(); deleteItem() is the same
  // request plus both-tier invalidation.
  await deleteItem(listName, id);
  await renderOsAdminPage(_osAdminTab);
}
// ── Homepage Tab ───────────────────────────────────────────────────
async function buildHomepageTab() {
  const [current, active] = await Promise.all([
    getAnnouncementMessage(),
    getSeasonalEffect(),
  ]);
  const effects = [
    { key: 'spring', label: '🌸 Spring',           desc: 'Grass and flowers along the bottom of the screen' },
    { key: 'summer', label: '☀ Summer Scene',      desc: 'Sun, sandy beach and gentle waves' },
    { key: 'autumn', label: '🍂 Autumn',           desc: 'Falling autumn leaves' },
    { key: 'snow',   label: '❄ Snowfall',         desc: 'Falling snow animation' },
    { key: 'lights', label: '🎄 Christmas Lights', desc: 'String of twinkling coloured lights across the top' },
    { key: 'football', label: '⚽ World Cup Football', desc: 'Full-screen grass pitch with line markings and a ball bouncing around' },
  ];
  const effectRows = effects.map(e => `
    <div class="admin-effect-row">
      <div>
        <div class="admin-effect-title">${e.label}</div>
        <div class="admin-effect-desc">${e.desc}</div>
      </div>
      <button class="btn-secondary"
        ${act('setFx', active === e.key ? 'none' : e.key)} style="min-width:80px">
        ${active === e.key ? 'On' : 'Off'}
      </button>
    </div>`).join('');
  return `
    <h3>Announcement Banner</h3>
        <p class="admin-tab-intro">
      Set a scrolling message that appears at the bottom of the screen for all users.
      Clear the field and save to remove it.
    </p>
    <div class="admin-card admin-card--form admin-card--spaced">
      <div class="form-group">
        <label>Message</label>
        <textarea id="announcement-text" rows="3"
          placeholder="e.g. Welcome to Newton — Q2 targets are live!"
          style="resize:vertical">${current ? escHtml(current) : ''}</textarea>
      </div>
      <div id="announcement-status" style="display:none;font-size:13px;margin-bottom:12px"></div>
      <div style="display:flex;gap:10px;align-items:center">
        <button class="btn-primary" id="osa-submit-announcement"${act('submitAnnouncement')}>Save</button>
        <button class="btn-secondary"${act('clearAnnouncement')}>Clear Banner</button>
      </div>
    </div>
    <h3>Seasonal Effects</h3>
        <p class="admin-tab-intro">
      One effect can be active at a time. Changes take effect on the Newton home screen immediately.
    </p>
    <div class="admin-card admin-card--tight">
      ${effectRows}
    </div>`;
}
async function setFx(key) {
  const btn = event?.target;
  setButtonLoading(btn, key === 'none' ? 'Turning off…' : 'Turning on…');
  await setSeasonalEffect(key);
  renderOsAdminPage('homepage');
}
async function submitAnnouncement() {
  const msg    = document.getElementById('announcement-text').value.trim();
  const status = document.getElementById('announcement-status');
  const btn    = document.getElementById('osa-submit-announcement');
  status.style.display = 'none';
  setButtonLoading(btn);
  try {
    await setAnnouncementMessage(msg);
    clearButtonLoading(btn);
    status.style.color   = 'var(--status-success)';
    status.textContent   = msg ? 'Banner updated.' : 'Banner cleared.';
    status.style.display = 'block';
  } catch(e) {
    clearButtonLoading(btn);
    status.style.color   = 'var(--status-danger)';
    status.textContent   = `Error: ${e.message}`;
    status.style.display = 'block';
  }
}
async function clearAnnouncement() {
  document.getElementById('announcement-text').value = '';
  await submitAnnouncement();
}

// ── Ghost Mode Tab ───────────────────────────────────────────────────
async function buildGhostTab() {
  const currentEmail = getGhostUser();
  const currentLabel = getGhostLabel();

  const [assignable, leadership] = await Promise.all([
    getAllAssignableUsers(), getLeadershipAccess()
  ]);
  const merged = new Map();
  assignable.forEach(u => merged.set(u.UserEmail.toLowerCase(), u.UserName || u.UserEmail));
  leadership.forEach(l => {
    if (l.UserEmail) merged.set(l.UserEmail.toLowerCase(), l.UserName || l.UserEmail);
  });
  const users = [...merged.entries()]
    .map(([email, name]) => ({ email, name }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const userOptions = users.map(u => `
    <option value="${escAttr(u.email)}" data-name="${escAttr(u.name)}" ${currentEmail === u.email ? 'selected' : ''}>
      ${escHtml(u.name)} (${escHtml(u.email)})
    </option>`).join('');

  const activateBtn = `
    <button class="btn-primary" style="margin-top:16px"${act('activateGhostUser')}>
      Activate Ghost Mode
    </button>`;

  return `
    <h3>Ghost Mode</h3>
        <p class="admin-tab-intro admin-tab-intro--lg">
      Temporarily view Newton as a specific real user — their real resolved role and real
      project scope. A banner will appear at the top of every page while ghost mode is
      active. Navigate to any module to see their experience. Your real admin access is
      restored when you exit.
    </p>
    <div class="admin-card admin-card--form">
      ${currentEmail ? `
        <div class="admin-ghost-note">
          👻 Currently ghosting as <strong>${escHtml(currentLabel || currentEmail)}</strong>
          (${escHtml(currentEmail)})
        </div>` : ''}
      <div class="form-group" style="max-width:420px">
        <label>User to ghost as</label>
        <select id="ghost-user-select">
          <option value="">-- Select user --</option>
          ${userOptions}
        </select>
      </div>
      ${activateBtn}
      ${currentEmail ? `
        <button class="btn-danger" style="margin-top:12px"${act('deactivateGhost')}>Exit Ghost Mode</button>` : ''}
    </div>
  `;
}

function activateGhostUser() {
  const sel = document.getElementById('ghost-user-select');
  const email = sel?.value;
  if (!email) {
    toast('Please select a user before activating ghost mode.', { type: 'error' });
    return;
  }
  const opt = sel.options[sel.selectedIndex];
  // N-282: refused unless the signed-in account is a real admin.
  if (!setGhostUser(email, opt?.dataset.name || email)) {
    toast('Ghost Mode is only available to Newton admins.', { type: 'error' });
    return;
  }
  window.location.href = 'reporting.html';
}

function deactivateGhost() {
  clearGhostUser();
  window.location.reload();
}
// ── Data Health Tab (F-10 / N-092) ───────────────────────────────────
async function buildDataHealthTab() {
  const data = await _dhFetchSectionData();
  return _dhRenderRowCountsHtml(data)
    + _dhRenderListGrowthHtml(data)
    + _dhRenderDataIntegrityHtml(data)
    + _dhRenderHeadcountIntegrityHtml(data)
    + _dhRenderSlaTargetsHtml(data)
    + _dhRenderProjectTeamHtml(data)
    + _dhRenderProjectTeamIntegrityHtml(data)
    + _dhRenderPdpIdentityHtml(data)
    + _dhRenderPdpAccessHtml()
    + _dhRenderOnboardingPlansHtml(data)
    + _dhRenderWeeklyAnomaliesHtml(data)
    + _dhRenderIndexStatusHtml(data)
    + _dhRenderSchemaCheckHtml(data)
    + _dhRenderErrorTelemetryHtml(data)
    + _dhRenderGraphHealthHtml(data)
    + _dhRenderSurveyKeysHtml()
    + _dhRenderHeadcountKeysHtml()
    + _dhRenderDiagRetentionHtml();
}

// Diagnostics ErrorTypes Error Telemetry never shows. 'scope-shadow' = the retired
// N-367 access-shadow rows: not errors (N-472 moved the value here from CONFIG.ACCESS_SCOPE).
// N-564: they are purged by age like every other row (Diagnostics retention).
const DH_RETIRED_ERROR_TYPES = ['scope-shadow'];

// ── Data Health Tab — data fetch (no DOM) ────────────────────────────
async function _dhFetchSectionData() {
  // N-154 (F-10b): every registered list, not just the ones with a
  // LIST_FIELDS projection entry. See getMonitoredLists().
  const lists = getMonitoredLists();
  const counts = await Promise.all(lists.map(l => getListItemCount(l).catch(e => {
    console.warn('Data Health: row count failed for list "' + l + '"', e);
    return null;  // one broken list must not take out the whole tab
  })));
  // N-285: getListItemCount() returns null for a list this account cannot
  // read. Capture which, now — the denial memo has a short window and the
  // rest of this function takes a while.
  const deniedLists = lists.map(l => wasListDenied(l));
  const excludedLists = CONFIG.DATA_HEALTH_EXCLUDED_LISTS || [];

  // N-565 (R4-3 / S-11): record this month's counts (first open of the month only), then read the history.
  // Reuses the counts above (no extra list reads). Never throws.
  const growth = await _dhFetchListGrowth(lists, counts, deniedLists);

  const { ok: nullProjectOk, count: nullProjectCount } = await getWeeklyActivityNullProjectCount();
  const { ok: nullWeekEndingOk, count: nullWeekEndingCount } = await getWeeklyActivityNullWeekEndingCount();

  const targetLists = [...new Set(CONFIG.INDEX_TARGETS.map(t => t.list))];
  const statusByList = {};
  await Promise.all(targetLists.map(async l => {
    const names = CONFIG.INDEX_TARGETS.filter(t => t.list === l).map(t => t.column);
    statusByList[l] = await getColumnIndexStatus(l, names).catch(() => []);
  }));

  // N-174 (F-11a): schema contract check. One row per list registered in
  // FIELD_ALIASES; getSchemaDiffs() already tolerates a single list's
  // failure, so no extra .catch() batching is needed here.
  const schemaResults = await getSchemaDiffs();

  // N-173: client-side read + group. Graph has no GROUP BY; this mirrors
  // the dedupe key diagnostics.js:reportError() uses (errorType|message|
  // first real stack line) via the SAME diagStackHead() helper — reused,
  // not duplicated, since diagnostics.js loads before this file in every
  // shell that has this tab.
  const diagRows = await getDiagnostics().catch(e => {
    console.warn('Data Health: diagnostics fetch failed', e);
    return [];
  });
  const diagGroups = {};
  diagRows.forEach(r => {
    // N-367 / N-368: historic access-shadow rows are not errors (DH_RETIRED_ERROR_TYPES).
    if (DH_RETIRED_ERROR_TYPES.includes(r.ErrorType)) return;
    const key = r.ErrorType + '|' + r.Message + '|' + diagStackHead(r.Stack);
    if (!diagGroups[key]) {
      diagGroups[key] = { message: r.Message, module: r.Module, users: new Set(), ids: [], lastSeen: r.OccurredAt, count: 0 };
    }
    const g = diagGroups[key];
    g.count++;
    g.ids.push(r.id);
    if (r.UserEmail) g.users.add(r.UserEmail);
    if (r.OccurredAt > g.lastSeen) { g.lastSeen = r.OccurredAt; g.module = r.Module; }
  });
  const diagList = Object.values(diagGroups).sort((a, b) => b.lastSeen.localeCompare(a.lastSeen));

  // N-271: WeeklyActivity anomaly flags. Never throws — a failure is
  // { ok: false } and renders as a Query error, not as zeros.
  const anomalies = await _dhFetchAnomalies();

  // N-306: headcount integrity. Pure check (checkHeadcountIntegrity, headcount.js);
  // a failed read is { ok: false } and renders as Query error, never zeros.
  let headcountIntegrity;
  try {
    const [hRoles, hRows, hPlacements] = await Promise.all([getAllRoles(), getAllHeadcount(), getPlacements()]);
    headcountIntegrity = { ok: true, checks: checkHeadcountIntegrity({ roles: hRoles, headcount: hRows, placements: hPlacements }) };
  } catch (e) {
    console.warn('Data Health: headcount integrity read failed', e);
    headcountIntegrity = { ok: false, checks: [] };
  }

  // N-361: cheap column preflight only. The full Assignments / Projects / UserAssignments
  // reads happen when Run reconciliation report is clicked, not on tab load.
  const ptColumns = await getAssignmentTeamColumnStatus();
  // N-381: SLA targets - column preflight, then the rows. Never throws.
  const slaTargets = await _dhFetchSlaTargets();
  // N-373: Project Team integrity. Pure check (ptCheckTeamIntegrity, project-team.js); a failed
  // read is { ok: false } and renders as Query error, never zeros.
  let projectTeamIntegrity;
  try {
    projectTeamIntegrity = { ok: true, checks: ptCheckTeamIntegrity({ ...(await getTeamIntegrityInputs()), todayISO: localDayISO() }) };
  } catch (e) {
    console.warn('Data Health: Project Team integrity read failed', e);
    projectTeamIntegrity = { ok: false, checks: [] };
  }

  // N-433: PDP identity integrity. Pure check (pdpCheckIdentity, pdp-identity.js); a failed read
  // (including a missing People.WorkEmail column) is { ok: false } and renders as Query error.
  let pdpIdentity;
  try {
    pdpIdentity = { ok: true, checks: pdpCheckIdentity(await getPdpIdentityInputs()) };
  } catch (e) {
    console.warn('Data Health: PDP identity read failed', e);
    pdpIdentity = { ok: false, checks: [] };
  }

  // N-497: onboarding plan integrity. Pure check (onbCheckPlans, onboarding-logic.js); a failed read (including a
  // missing OnboardingPlans list) is { ok: false } and renders as Query error, never zeros.
  let onboardingPlans;
  try {
    onboardingPlans = { ok: true, checks: onbCheckPlans(await getOnboardingPlanInputs()) };
  } catch (e) {
    console.warn('Data Health: onboarding plans read failed', e);
    onboardingPlans = { ok: false, checks: [] };
  }

  // N-563 (R4-1 / S-5): sampled Graph metrics rows. Never throws: a failed read is
  // { ok: false } and renders as Query error, never zeros; a 403 (Tier 2 lock) is { denied }.
  let graphMetrics;
  try {
    const gmRows = await getGraphMetricRows();
    const gmCfg = CONFIG.DIAGNOSTICS.metrics;
    graphMetrics = wasListDenied('Diagnostics')
      ? { ok: true, denied: true, agg: null }
      : { ok: true, denied: false, agg: gmAggregate(gmRows, Date.now(), gmCfg.panelDays, gmCfg.throttleWatchPct, gmCfg.dupWatchPct) };
  } catch (e) {
    console.warn('Data Health: Graph metrics read failed', e);
    graphMetrics = { ok: false, denied: false, agg: null };
  }

  return {
    lists, counts, deniedLists, excludedLists, growth,
    ptColumns, slaTargets, projectTeamIntegrity, pdpIdentity, onboardingPlans,
    nullProjectOk, nullProjectCount, nullWeekEndingOk, nullWeekEndingCount,
    statusByList,
    schemaResults,
    diagList,
    anomalies,
    headcountIntegrity,
    graphMetrics,
  };
}

// ── Data Health Tab — data fetch: WeeklyActivity anomalies (N-271) ────
// No DOM. The detection is pure (detectWeeklyActivityAnomalies, analytics.js);
// this only fetches. A rejected query is { ok: false }, never zeros — a check
// that did not run must not read as a clean bill of health (N-138).
// N-273: what the Acknowledge / Restore handlers act on. Set by
// _dhFetchAnomalies from the FETCHED flags — the handlers never read a role's
// breach or an ack id back out of the DOM.
//   flags  — roleId → funnel flag (open or acknowledged)
//   ackIds — roleId → ids of the active ack rows matching that role's flag
let _dhAnomalyState = { flags: new Map(), ackIds: new Map() };

async function _dhFetchAnomalies() {
  _dhAnomalyState = { flags: new Map(), ackIds: new Map() };
  try {
    const [roles, activity, nameMap, acksRes] = await Promise.all([
      getAllRoles(),
      getWeeklyActivity(null, null),
      getTalentPartnerDisplayMap().catch(() => ({})),
      // N-273: an unreadable AnomalyAcks list must never hide a flag or fail the
      // check — every flag is simply shown, with a note.
      getAnomalyAcks().then(rows => ({ ok: true, rows }), e => {
        console.warn('Data Health: could not read AnomalyAcks', e);
        return { ok: false, rows: [] };
      }),
    ]);
    // A projected fetch (rows with no role key — e.g. an id-only delta baseline)
    // would come out as "no anomalies". Fail loudly instead.
    if (!weeklyActivityRowsUsable(activity)) {
      console.error('Data Health: WeeklyActivity rows carry no role key — the fetch was projected, not full');
      return { ok: false };
    }
    const result = detectWeeklyActivityAnomalies(roles, activity);
    const partition = partitionAcknowledgedFunnels(result.impossibleFunnels, acksRes.rows);
    _dhAnomalyState = {
      flags: new Map(result.impossibleFunnels.map(f => [String(f.roleId), f])),
      ackIds: new Map(partition.acknowledged.map(e => [String(e.flag.roleId), e.acks.map(a => a.id)])),
    };
    return { ok: true, result, nameMap, acksOk: acksRes.ok, partition };
  } catch (e) {
    console.error('Data Health: WeeklyActivity anomaly check failed', e);
    return { ok: false };
  }
}


// ── Data Health Tab — data fetch: list growth (N-565, R4-3 / S-11) ──────
// Records the month's counts once (an Admin only), then reads the ListGrowth history. A count that failed
// on a readable list means the month is NOT recorded (a partial snapshot must never be locked in); a
// restricted list this account cannot read is simply absent. ListGrowth itself is ignored in that check so
// a missing list reports 'failed' (the real cause) and not 'incomplete'. Never throws: telemetry must not
// take Data Health down.
async function _dhFetchListGrowth(lists, counts, deniedLists) {
  const month = lgMonthKey(new Date());
  const countMap = {};
  let incomplete = false;
  lists.forEach((l, i) => {
    if (typeof counts[i] === 'number') countMap[l] = counts[i];
    else if (!(deniedLists && deniedLists[i]) && l !== 'ListGrowth') incomplete = true;
  });
  let status;
  try {
    if (incomplete) status = 'incomplete';
    else if (!(await checkListGrowthWriteAllowed()).ok) status = 'read-only';
    else status = await recordListGrowthSnapshot(countMap, readDeltaBaselineSizes());
  } catch (e) {
    console.warn('Data Health: list growth recording failed', e);
    status = 'failed';
  }
  let rows = [];
  try {
    rows = await getListGrowthRows();
  } catch (e) {
    console.warn('Data Health: list growth read failed', e);
  }
  return { rows, status, month, liveBaselines: readDeltaBaselineSizes() };
}

// ── Data Health Tab — render: List Growth (N-565) ────────────────────
const _DH_GROWTH_STATUS = {
  'created':        m => 'Recorded this month\'s counts (' + m + ').',
  'exists':         m => 'Already recorded for ' + m + '.',
  'baseline-added': m => 'Baseline size added to ' + m + '.',
  'skipped':        m => 'Nothing to record for ' + m + '.',
  'incomplete':     m => 'Not recorded for ' + m + ': some counts failed (see the browser console).',
  'read-only':      m => 'Not recorded for ' + m + ': only an Admin records list growth.',
  'failed':         m => 'Could not record ' + m + ' (see the browser console). Does the ListGrowth list exist?',
};

function _dhGrowthForecastCell(f, threshold) {
  const n = v => v.toLocaleString('en-GB');
  if (f.state === 'over')      return '<span class="dh-badge dh-badge-warn">At or over ' + n(threshold) + '</span>';
  if (f.state === 'nohistory') return '<span class="dh-muted">Not enough history</span>';
  if (f.state === 'flat')      return '<span class="dh-muted">Not growing</span>';
  if (f.state === 'far')       return '<span class="dh-muted">More than ' + (CONFIG.LIST_GROWTH.forecastHorizonMonths / 12) + ' years</span>';
  return '~' + f.months + (f.months === 1 ? ' month' : ' months');
}

function _dhGrowthPerMonthCell(perMonth) {
  if (perMonth == null) return '<span class="dh-muted">Not enough history</span>';
  const r = Math.round(perMonth * 10) / 10;
  return (r > 0 ? '+' : r < 0 ? '\u2212' : '') + Math.abs(r).toLocaleString('en-GB');
}

function _dhGrowthValueText(t) {
  if (t.value === null) return '<span class="dh-muted">Not measured</span>';
  return t.metric === 'baselineBytes'
    ? Math.round(t.value / 1024).toLocaleString('en-GB') + ' KB'
    : t.value.toLocaleString('en-GB');
}

function _dhGrowthAtText(t) {
  return t.metric === 'baselineBytes'
    ? Math.round(t.at / 1024).toLocaleString('en-GB') + ' KB'
    : t.at.toLocaleString('en-GB');
}

function _dhRenderListGrowthHtml(data) {
  const g = data.growth || { rows: [], status: 'failed', month: '', liveBaselines: {} };
  const cfg = CONFIG.LIST_GROWTH;
  const threshold = CONFIG.LIST_ROW_COUNT_WARNING_THRESHOLD;
  const parsed = (g.rows || []).map(lgParseRow).filter(p => p.monthIdx !== null).sort((a, b) => a.monthIdx - b.monthIdx);
  const latest = parsed.length ? parsed[parsed.length - 1] : null;

  const rowsNow = {};
  data.lists.forEach((l, i) => { if (typeof data.counts[i] === 'number') rowsNow[l] = data.counts[i]; });
  const baselines = Object.assign({}, latest ? latest.baselineBytes : {}, g.liveBaselines || {});
  const enrolled = (CONFIG.DELTA && CONFIG.DELTA.enrolledLists) || [];

  const tableRows = data.lists.map(l => {
    const series = lgSeries(parsed, l, 'rows');
    if (!series.length) return '';
    const current = typeof rowsNow[l] === 'number' ? rowsNow[l] : series[series.length - 1].value;
    const f = lgForecast(series, current, threshold, cfg);
    return `
    <tr>
      <td>${escHtml(l)}</td>
      <td>${current.toLocaleString('en-GB')}</td>
      <td>${_dhGrowthPerMonthCell(f.perMonth)}</td>
      <td>${_dhGrowthForecastCell(f, threshold)}</td>
    </tr>`;
  }).join('');

  const trig = lgEvaluateTriggers({ rows: rowsNow, baselineBytes: baselines }, cfg.triggers, threshold, enrolled);
  const trigBadge = t => t.value === null ? '<span class="dh-muted">Not measured</span>'
    : t.reached ? '<span class="dh-badge dh-badge-warn">Reached</span>'
    : '<span class="dh-badge dh-badge-success">Not reached</span>';
  const trigLabel = t => escHtml(t.list) + (t.metric === 'baselineBytes' ? ' delta baseline' : ' rows');
  const trigRows = trig.map(t => `
    <tr>
      <td>${trigLabel(t)}</td>
      <td>${_dhGrowthValueText(t)}</td>
      <td>${_dhGrowthAtText(t)}</td>
      <td>${escHtml(t.ref)}</td>
      <td>${trigBadge(t)}</td>
    </tr>`).join('');

  const baseRows = trig.filter(t => t.metric === 'baselineBytes' && t.value !== null).map(t => `
    <tr>
      <td>${escHtml(t.list)}</td>
      <td>${_dhGrowthValueText(t)}</td>
      <td>${trigBadge(t)}</td>
    </tr>`).join('');

  const msg = (_DH_GROWTH_STATUS[g.status] || _DH_GROWTH_STATUS.failed)(escHtml(g.month));
  return `    <h3>List Growth</h3>
    <p class="dh-note">
      Counts are recorded once a month, the first time an Admin opens this tab; a month nobody opened has no
      point, and nothing runs on a schedule. Growth is the average change per month across the last
      ${cfg.forecastWindow} snapshots (shown from ${cfg.forecastMinSnapshots}). Delta baseline sizes are only
      recorded when the browser tab holds one.
    </p>
    <p class="dh-muted">${msg}</p>
    <div class="table-scroll">
    <table class="data-table dh-table">
      <thead><tr><th>List</th><th>Rows now</th><th>Per month</th><th>Crosses ${threshold.toLocaleString('en-GB')}</th></tr></thead>
      <tbody>${tableRows || emptyStateRow({ colspan: 4, icon: 'database', message: 'No history recorded yet.' })}</tbody>
    </table>
    </div>
${baseRows ? `    <h4>Delta baselines</h4>
    <div class="table-scroll">
    <table class="data-table dh-table-tight">
      <thead><tr><th>List</th><th>Size</th><th>Status</th></tr></thead>
      <tbody>${baseRows}</tbody>
    </table>
    </div>
` : ''}    <h4>Revisit triggers</h4>
    <div class="table-scroll">
    <table class="data-table dh-table-tight">
      <thead><tr><th>Trigger</th><th>Now</th><th>Threshold</th><th>Recorded in</th><th>Status</th></tr></thead>
      <tbody>${trigRows}</tbody>
    </table>
    </div>
`;
}

// ── Data Health Tab — render: List Row Counts ────────────────────────
function _dhRenderRowCountsHtml(data) {
  const { lists, counts, deniedLists, excludedLists } = data;
  const countRows = lists.map((l, i) => {
    const count = counts[i];
    const warn = count !== null && count >= CONFIG.LIST_ROW_COUNT_WARNING_THRESHOLD;
    const noCount = (deniedLists && deniedLists[i]) ? 'No access' : '—';
    return `
    <tr>
      <td>${escHtml(l)}</td>
      <td>${count === null ? '<span class="dh-muted">' + noCount + '</span>' : count.toLocaleString('en-GB')}</td>
      <td>${warn ? '<span class="dh-badge dh-badge-warn">Amber</span>' : ''}</td>
    </tr>`;
  }).join('');

  return `
    <h3>List Row Counts</h3>
    <p class="dh-note">
      SharePoint scans the whole list to evaluate a filter on an unindexed
      column, and throws once a result set passes 5,000 rows. Amber below
      flags a list approaching that — index the columns below before it does.
      Every list Newton is registered against is watched.
      ${excludedLists.length
        ? 'Deliberately excluded: ' + escHtml(excludedLists.join(', ')) + '.'
        : 'No lists are excluded.'}
      An em-dash means the count failed, not that the list is empty — the
      browser console names which. "No access" means this account cannot read
      the list (CONFIG.RESTRICTED_LISTS), so no count is available. Each
      month's counts are kept in the List Growth panel below.
    </p>
    <div class="table-scroll">
    <table class="data-table dh-table">
      <thead><tr><th>List</th><th>Row count</th><th></th></tr></thead>
      <tbody>${countRows || emptyStateRow({ colspan: 3, icon: 'database', message: 'No lists configured.' })}</tbody>
    </table>
    </div>
`;
}

// ── Data Health Tab — render: Data Integrity ─────────────────────────
function _dhRenderDataIntegrityHtml(data) {
  const { nullProjectOk, nullProjectCount, nullWeekEndingOk, nullWeekEndingCount } = data;
  return `    <h3>Data Integrity</h3>
    <p class="dh-note">
      WeeklyActivity.ProjectID is a copy of the role's project. Since N-315 no
      page filters on it — the Project Dashboard and Report Builder scope
      activity by role — and every new row is checked on save, with any drop
      repaired and reported under Error telemetry. This should read zero and
      is read-only: a non-zero count means a row slipped past the save-time
      check, so look in Error telemetry. A "Query error" badge means the check itself
      failed — unknown, not zero — see the browser console for the underlying
      error.
    </p>
    <div class="table-scroll">
    <table class="data-table dh-table">
      <thead><tr><th>Check</th><th>Rows</th><th></th></tr></thead>
      <tbody>
        <tr>
          <td>WeeklyActivity rows missing ProjectID</td>
          <td>${nullProjectOk ? nullProjectCount.toLocaleString('en-GB') : '<span class="dh-badge dh-badge-danger">Query error</span>'}</td>
          <td>${nullProjectOk && nullProjectCount ? `<span class="dh-badge dh-badge-warn">Amber</span>` : ''}</td>
        </tr>
        <tr>
          <td>WeeklyActivity rows missing WeekEndingDate</td>
          <td>${nullWeekEndingOk ? nullWeekEndingCount.toLocaleString('en-GB') : '<span class="dh-badge dh-badge-danger">Query error</span>'}</td>
          <td>${nullWeekEndingOk && nullWeekEndingCount ? '<span class="dh-badge dh-badge-warn">Amber</span>' : ''}</td>
        </tr>
      </tbody>
    </table>
    </div>
`;
}

// ── Data Health Tab — render: Headcount integrity (N-306) ────────────
function _dhRenderHeadcountIntegrityHtml(data) {
  const h = data.headcountIntegrity || { ok: false, checks: [] };
  const cap = CONFIG.WEEKLY_ANOMALIES.displayRows;
  const body = !h.ok
    ? `<tr><td>Headcount checks</td><td><span class="dh-badge dh-badge-danger">Query error</span></td><td></td></tr>`
    : h.checks.map(c => `
        <tr>
          <td>${escHtml(c.label)}${c.count ? `
            <details><summary class="dh-muted">Show</summary>
              <span class="dh-muted">${c.sample.slice(0, cap).map(escHtml).join(', ')}${c.count > cap ? ` +${c.count - cap} more` : ''}</span>
            </details>` : ''}</td>
          <td>${c.count.toLocaleString('en-GB')}</td>
          <td>${c.count ? '<span class="dh-badge dh-badge-warn">Amber</span>' : ''}</td>
        </tr>`).join('');
  return `    <h3>Headcount integrity (N-306)</h3>
    <p class="dh-note">
      Roles are pipelines; each RoleHeadcount row is one hire. Every check must
      read zero once the headcount migration below has run — except "Closed
      pipelines with open headcount", which also lists closed roles that never
      had a placement recorded: add the placement, or cancel the headcount.
      A "Query error" badge means the check itself failed — unknown, not zero.
    </p>
    <div class="table-scroll">
    <table class="data-table dh-table">
      <thead><tr><th>Check</th><th>Rows</th><th></th></tr></thead>
      <tbody>${body}</tbody>
    </table>
    </div>
`;
}

// ── Data Health Tab — render + actions: Project Team report (N-361 / PT-1) ──
// Read-only reconciliation report: Delivery Managers with no Assignments row, and users holding
// more than one functional role (project-team.js ptBuildReconciliation), each with a CSV download.
// (The N-361 backfill that filled Assignments.ProjectID / UserEmail / IsLeadDM was retired in
// N-471 after it ran in production.) The full reads happen when Run report is clicked, never on
// tab load. State lives here and the actions read it, never the DOM (N-273 precedent).
let _ptBackfill = { report: null };

function _dhRenderProjectTeamHtml(data) {
  const cols = data.ptColumns || { ok: false, missing: [] };
  let body;
  if (!cols.ok) {
    body = `<p><span class="dh-badge dh-badge-danger">Query error</span> <span class="dh-muted">The Assignments columns could not be read — unknown, not missing. See the browser console.</span></p>`;
  } else if (cols.missing.length) {
    body = `<p><span class="dh-badge dh-badge-danger">Columns missing</span> ${cols.missing.map(escHtml).join(', ')} — create them on the Assignments list in SharePoint (Readme → Data model), then reload this tab.</p>`;
  } else {
    body = `<p><span class="dh-badge dh-badge-success">Columns present</span></p>
    <p>
      <button class="btn-secondary"${act('runProjectTeamReport')}>Run reconciliation report</button>
    </p>
    ${_ptRenderReportHtml()}`;
  }
  return `    <h3>Project Team report (N-361)</h3>
    <p class="dh-note">
      Read-only. Lists Delivery Managers with no Assignments row on their project, and users who hold more than one functional role.
      Nothing is written.
    </p>
    ${body}
`;
}

// ── Data Health Tab — render: Project Team integrity (N-373 / PT-13) ──
// Read-only. The checks are pure (ptCheckTeamIntegrity, project-team.js); a failed read shows a
// Query error badge, never zeros.
function _dhRenderProjectTeamIntegrityHtml(data) {
  const h = data.projectTeamIntegrity || { ok: false, checks: [] };
  const cap = CONFIG.PROJECT_TEAM.DISPLAY_ROWS;
  const body = !h.ok
    ? `<tr><td>Project Team checks</td><td><span class="dh-badge dh-badge-danger">Query error</span></td><td></td></tr>`
    : h.checks.map(c => `
        <tr>
          <td>${escHtml(c.label)}${c.count ? `
            <details><summary class="dh-muted">Show</summary>
              <span class="dh-muted">${c.sample.slice(0, cap).map(escHtml).join('; ')}${c.count > cap ? ` +${c.count - cap} more` : ''}</span>
            </details>` : ''}</td>
          <td>${c.count.toLocaleString('en-GB')}</td>
          <td>${c.count ? '<span class="dh-badge dh-badge-warn">Amber</span>' : ''}</td>
        </tr>`).join('');
  return `    <h3>Project Team integrity (N-373)</h3>
    <p class="dh-note">
      Every check should read zero. The first two ignore assignments that ended more than
      ${escHtml(String(CONFIG.PROJECT_TEAM.PROBE_RECENT_DAYS))} days ago (old customers with no Newton project).
      "On the team" means the assignment is current, upcoming or ended within the
      ${escHtml(String(CONFIG.PROJECT_TEAM.WRITE_GRACE_DAYS))}-day write window; forecast rows never count.
      A "Query error" badge means the check itself failed — unknown, not zero.
    </p>
    <div class="table-scroll">
    <table class="data-table dh-table">
      <thead><tr><th>Check</th><th>Rows</th><th></th></tr></thead>
      <tbody>${body}</tbody>
    </table>
    </div>
`;
}

// ── Data Health Tab — render: Onboarding plans (N-497 / ONB-2) ──
// Read-only. The checks are pure (onbCheckPlans, onboarding-logic.js); a failed read shows a Query error badge, never zeros.
function _dhRenderOnboardingPlansHtml(data) {
  const h = data.onboardingPlans || { ok: false, checks: [] };
  const cap = CONFIG.ONBOARDING.DISPLAY_ROWS;
  const body = !h.ok
    ? `<tr><td>Onboarding plan checks</td><td><span class="dh-badge dh-badge-danger">Query error</span></td><td></td></tr>`
    : h.checks.map(c => `
        <tr>
          <td>${escHtml(c.label)}${c.count ? `
            <details><summary class="dh-muted">Show</summary>
              <span class="dh-muted">${c.sample.slice(0, cap).map(escHtml).join('; ')}${c.count > cap ? ` +${c.count - cap} more` : ''}</span>
            </details>` : ''}</td>
          <td>${c.count.toLocaleString('en-GB')}</td>
          <td>${c.count ? '<span class="dh-badge dh-badge-warn">Amber</span>' : ''}</td>
        </tr>`).join('');
  return `    <h3>Onboarding plans (N-497)</h3>
    <p class="dh-note">
      Every check should read zero. A plan needs its person in People with a start date, a work email that still matches,
      a line manager (People.ReportsTo) and a track with steps. A "Query error" badge means the check itself failed
      (for example the OnboardingPlans list is missing) — unknown, not zero.
    </p>
    <div class="table-scroll">
    <table class="data-table dh-table">
      <thead><tr><th>Check</th><th>Plans</th><th></th></tr></thead>
      <tbody>${body}</tbody>
    </table>
    </div>
`;
}

function _ptRenderReportHtml() {
  const rep = _ptBackfill.report;
  if (!rep) return '';
  const cap = CONFIG.PROJECT_TEAM.DISPLAY_ROWS;
  return '<h4>Reconciliation report</h4>' + Object.keys(PT_REPORTS).map(key => {
    const def = PT_REPORTS[key];
    const items = rep[key] || [];
    const head = def.columns.map(c => `<th>${escHtml(c.label)}</th>`).join('');
    const bodyRows = items.slice(0, cap).map(r =>
      `<tr>${def.columns.map(c => `<td>${escHtml(r[c.key])}</td>`).join('')}</tr>`).join('');
    const more = items.length > cap ? `<p class="dh-muted">+${items.length - cap} more — download the CSV for all ${items.length.toLocaleString('en-GB')}.</p>` : '';
    return `
    <h5>${escHtml(def.title)} (${items.length.toLocaleString('en-GB')})</h5>
    <p class="dh-note">${escHtml(def.note)}</p>
    ${items.length ? `<div class="table-scroll">
    <table class="data-table dh-table-tight">
      <thead><tr>${head}</tr></thead>
      <tbody>${bodyRows}</tbody>
    </table>
    </div>${more}
    <p><button class="btn-secondary"${act('downloadProjectTeamCsv', key)}>Download CSV</button></p>` : '<p class="dh-muted">None.</p>'}`;
  }).join('');
}

async function runProjectTeamReport() {
  const btn = event?.target;
  setButtonLoading(btn);
  try {
    _ptBackfill.report = ptBuildReconciliation(await getBackfillInputs());
    await renderOsAdminPage('datahealth');
  } catch (e) {
    clearButtonLoading(btn);
    toast('Error building the report: ' + e.message, { type: 'error' });
  }
}

function downloadProjectTeamCsv(key) {
  const rows = _ptBackfill.report && Object.prototype.hasOwnProperty.call(PT_REPORTS, key) ? _ptBackfill.report[key] : null;
  if (!rows) { toast('Run the reconciliation report first.', { type: 'error' }); return; }
  const blob = new Blob(['﻿' + ptToCsv(PT_REPORTS[key].columns, rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `newton-pt-${safeFilename(key, 'report')}-${localDayISO()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ── Data Health Tab — Identity (PDP) (N-433 / PDP-1) ──────────────────
// Integrity checks (read-only), then two previewed backfills: People.WorkEmail, then line
// managers (People.ReportsTo). The planners are pure (pdp-identity.js); Apply re-reads, confirms
// with counts and writes only blank fields.
let _pdpWe = { inputs: null, picks: {}, result: null };
let _pdpLm = { inputs: null, picks: {}, result: null };

function _dhRenderPdpIdentityHtml(data) {
  const h = data.pdpIdentity || { ok: false, checks: [] };
  const cap = CONFIG.PDP.DISPLAY_ROWS;
  const body = !h.ok
    ? `<tr><td>Identity checks</td><td><span class="dh-badge dh-badge-danger">Query error</span></td><td></td></tr>`
    : h.checks.map(c => `
        <tr>
          <td>${escHtml(c.label)}${c.count ? `
            <details><summary class="dh-muted">Show</summary>
              <span class="dh-muted">${c.sample.slice(0, cap).map(escHtml).join('; ')}${c.count > cap ? ` +${c.count - cap} more` : ''}</span>
            </details>` : ''}</td>
          <td>${c.count.toLocaleString('en-GB')}</td>
          <td>${c.count ? '<span class="dh-badge dh-badge-warn">Amber</span>' : ''}</td>
        </tr>`).join('');
  return `    <h3>Identity (PDP) (N-433)</h3>
    <p class="dh-note">
      Newton maps the signed-in user to their People row by <strong>People.WorkEmail</strong> and finds their
      line manager and CSD through <strong>People.ReportsTo</strong>. Do step 1 before step 2. Each step is
      previewed first: nothing is written until Apply, a value already on a row is never overwritten, and it is
      safe to run again. A "Query error" badge usually means the WorkEmail column does not exist on the People
      list yet (Readme &rarr; Data model).
    </p>
    <div class="table-scroll">
    <table class="data-table dh-table">
      <thead><tr><th>Check</th><th>People</th><th></th></tr></thead>
      <tbody>${body}</tbody>
    </table>
    </div>
    <h4>Step 1 &mdash; WorkEmail</h4>
    <p class="dh-note">Matches each active person's name to a User Assignments login. Ambiguous or unmatched names are chosen per row.</p>
    <p><button class="btn-primary"${act('runPdpWorkEmailPreview')}>Preview WorkEmail</button></p>
    ${_pdpWeResultHtml()}${_pdpWePreviewHtml()}
    <h4>Step 2 &mdash; Line managers</h4>
    <p class="dh-note">For in-scope people with no line manager. Suggested from the person's current project: a TP or STP gets the project's Lead DM (else its CSD); an SDM or PTP gets the project's CSD. Several projects, or none, means you choose. Any CSD, SDM or STP with a WorkEmail can be picked.</p>
    <p><button class="btn-primary"${act('runPdpLineManagerPreview')}>Preview line managers</button></p>
    ${_pdpLmResultHtml()}${_pdpLmPreviewHtml()}
`;
}

function _pdpResultHtml(r) {
  if (!r) return '';
  const failed = r.failed.length
    ? ` <span class="dh-badge dh-badge-danger">${r.failed.length} failed</span> <span class="dh-muted">${r.failed.map(f => escHtml(f.employee + ': ' + f.message)).join('; ')}</span>`
    : '';
  return `<p>Last apply: ${r.written.toLocaleString('en-GB')} rows written.${failed}</p>`;
}
function _pdpWeResultHtml() { return _pdpResultHtml(_pdpWe.result); }
function _pdpLmResultHtml() { return _pdpResultHtml(_pdpLm.result); }

function _pdpWePreviewHtml() {
  const inputs = _pdpWe.inputs;
  if (!inputs) return '';
  const { rows, pool, summary: s } = pdpBuildWorkEmailPlan(inputs, _pdpWe.picks);
  // Pick rows come from the plan WITHOUT picks so a row stays listed after it has been chosen.
  const listed = new Set(pdpBuildWorkEmailPlan(inputs, {}).rows.filter(r => r.state !== 'matched').map(r => r.id));
  const pickRows = rows.filter(r => listed.has(r.id)).map(r => {
    const options = [...pool.entries()].map(([e, label]) =>
      `<option value="${escHtml(e)}"${e === r.value ? ' selected' : ''}>${escHtml(label)}</option>`).join('');
    return `
        <tr>
          <td>${escHtml(r.employee)}</td>
          <td>${escHtml(r.level)}</td>
          <td>${escHtml(r.state)}</td>
          <td>
            <select${actOn('change', 'setPdpWorkEmailPick', r.id, ACT_VALUE)}>
              <option value="">— Choose —</option><option value="-"${r.state === 'skipped' ? ' selected' : ''}>— Skip —</option>${options}
            </select>
          </td>
        </tr>`;
  }).join('');
  const line = (label, count) => `
        <tr><td>${label}</td><td>${count.toLocaleString('en-GB')}</td></tr>`;
  const apply = s.toWrite
    ? `<p><button class="btn-primary"${act('applyPdpWorkEmail')}>Apply — write ${s.toWrite.toLocaleString('en-GB')} rows</button></p>`
    : `<p class="dh-muted">Nothing to write.</p>`;
  return `
    <h5>Preview</h5>
    <div class="table-scroll">
    <table class="data-table dh-table">
      <thead><tr><th>Check</th><th>People</th></tr></thead>
      <tbody>${line('Active people with no WorkEmail', s.total)}${line('Matched by name (will be written)', s.matched)}${line('Chosen by you (will be written)', s.picked)}${line('Skipped', s.skipped)}${line('Need your pick (below)', s.needsPick)}
      </tbody>
    </table>
    </div>
    ${pickRows ? `
    <p class="dh-note">Choose a login for each row below. Rows left on "— Choose —" stay blank and are listed again next time. A login already used as a WorkEmail is not offered.</p>
    <div class="table-scroll">
    <table class="data-table dh-table">
      <thead><tr><th>Person</th><th>Level</th><th>Status</th><th>Login</th></tr></thead>
      <tbody>${pickRows}
      </tbody>
    </table>
    </div>` : ''}
    ${apply}`;
}

function _pdpLmPreviewHtml() {
  const inputs = _pdpLm.inputs;
  if (!inputs) return '';
  const { rows, managers, summary: s } = pdpBuildLineManagerPlan(inputs, _pdpLm.picks);
  const pickRows = rows.map(r => {
    const options = managers.filter(m => m.id !== r.id).map(m =>
      `<option value="${escHtml(m.id)}"${m.id === r.managerId ? ' selected' : ''}>${escHtml(m.name + ' (' + m.level + ')')}</option>`).join('');
    const why = r.candidates.length
      ? r.candidates.map(c => escHtml(c.name + ' — ' + c.sources.join(', ') + (c.hasEmail ? '' : ' (needs WorkEmail first)'))).join('<br>')
      : '<span class="dh-muted">No current project</span>';
    return `
        <tr>
          <td>${escHtml(r.employee)}</td>
          <td>${escHtml(r.level)}</td>
          <td>${why}</td>
          <td>
            <select${actOn('change', 'setPdpLineManagerPick', r.id, ACT_VALUE)}>
              <option value="">— Choose —</option><option value="-"${r.state === 'skipped' ? ' selected' : ''}>— Skip —</option>${options}
            </select>
          </td>
        </tr>`;
  }).join('');
  const line = (label, count) => `
        <tr><td>${label}</td><td>${count.toLocaleString('en-GB')}</td></tr>`;
  const apply = s.toWrite
    ? `<p><button class="btn-primary"${act('applyPdpLineManager')}>Apply — write ${s.toWrite.toLocaleString('en-GB')} rows</button></p>`
    : `<p class="dh-muted">Nothing to write.</p>`;
  return `
    <h5>Preview</h5>
    <div class="table-scroll">
    <table class="data-table dh-table">
      <thead><tr><th>Check</th><th>People</th></tr></thead>
      <tbody>${line('In-scope people with no line manager', s.total)}${line('Suggested from their project (will be written)', s.suggested)}${line('Chosen by you (will be written)', s.picked)}${line('Skipped', s.skipped)}${line('Several candidates (choose)', s.choose)}${line('Candidate has no WorkEmail yet (do step 1)', s.blocked)}${line('No suggestion', s.none)}
      </tbody>
    </table>
    </div>
    ${rows.length ? `
    <p class="dh-note">The selected manager in each row is what Apply will write. Pick "— Skip —" to leave a person blank. Rows left on "— Choose —" stay blank.</p>
    <div class="table-scroll">
    <table class="data-table dh-table">
      <thead><tr><th>Person</th><th>Level</th><th>Candidates from their project</th><th>Line manager</th></tr></thead>
      <tbody>${pickRows}
      </tbody>
    </table>
    </div>` : ''}
    ${apply}`;
}

async function runPdpWorkEmailPreview() {
  const btn = event?.target;   // N-106: capture synchronously
  setButtonLoading(btn);
  try {
    _pdpWe = { inputs: await getPdpIdentityInputs(), picks: {}, result: null };
    await renderOsAdminPage('datahealth');
  } catch (e) {
    clearButtonLoading(btn);
    toast('Error reading People: ' + e.message, { type: 'error' });
  }
}

async function runPdpLineManagerPreview() {
  const btn = event?.target;
  setButtonLoading(btn);
  try {
    _pdpLm = { inputs: await getPdpIdentityInputs(), picks: {}, result: null };
    await renderOsAdminPage('datahealth');
  } catch (e) {
    clearButtonLoading(btn);
    toast('Error reading People: ' + e.message, { type: 'error' });
  }
}

// Stores the choice only; no re-render. Apply rebuilds the plan from this state.
function setPdpWorkEmailPick(personId, email) {
  if (email) _pdpWe.picks[personId] = email;
  else delete _pdpWe.picks[personId];
}
function setPdpLineManagerPick(personId, managerId) {
  if (managerId) _pdpLm.picks[personId] = managerId;
  else delete _pdpLm.picks[personId];
}

async function _applyPdpIdentity(state, buildPlan, title, noun) {
  const btn = event?.target;
  if (!state.inputs) { toast('Run Preview first.', { type: 'error' }); return; }
  // Re-read so the confirmed count describes what will really be written.
  let plan;
  setButtonLoading(btn);
  try {
    plan = buildPlan(await getPdpIdentityInputs(), state.picks);
  } catch (e) {
    clearButtonLoading(btn);
    toast('Error reading People: ' + e.message, { type: 'error' });
    return;
  }
  clearButtonLoading(btn);
  if (!plan.summary.toWrite) { toast('Nothing to write.'); return; }
  if (!(await confirmModal({
    title,
    message: `Write ${plan.summary.toWrite} People rows: ${noun}. Values already on a row are never overwritten.`,
    confirmLabel: 'Write',
  }))) return;
  setButtonLoading(btn);
  try {
    const out = await writePdpIdentityPatches(plan.rows);
    state.inputs = null; state.picks = {}; state.result = out;
    toast(out.failed.length ? `Wrote ${out.written} rows; ${out.failed.length} failed.` : `Wrote ${out.written} rows.`,
      { type: out.failed.length ? 'error' : 'success' });
    await renderOsAdminPage('datahealth');
  } catch (e) {
    clearButtonLoading(btn);
    toast('Error applying: ' + e.message, { type: 'error' });
  }
}

async function applyPdpWorkEmail() {
  await _applyPdpIdentity(_pdpWe, pdpBuildWorkEmailPlan, 'Write WorkEmail', 'WorkEmail');
}
async function applyPdpLineManager() {
  await _applyPdpIdentity(_pdpLm, pdpBuildLineManagerPlan, 'Write line managers', 'ReportsTo');
  // N-435: new line managers move PDP access. Non-blocking: the People writes stand either way,
  // and anything left behind shows as drift in PDP access below.
  if (_pdpLm.result && _pdpLm.result.written) {
    try {
      const out = await repointPdpAccess();
      if (out.failed.length) toast(`PDP access: ${out.failed.length} records not re-pointed — see PDP access.`, { type: 'error' });
    } catch (e) {
      toast('Line managers saved; PDP access not updated — run PDP access below.', { type: 'error' });
    }
  }
}

// ── Data Health Tab — PDP access (N-435 / PDP-3) ──────────────────────
// Each personal PDP item is locked by the PDP access flow to its snapshot (employee, line manager,
// CSD, ReadOnlyEmails). This section shows items the flow has not locked yet (older than
// CONFIG.PDP.ACCESS.UNSECURED_GRACE_MIN) and items whose snapshot no longer matches the current
// reporting line, with a previewed Re-point. Rules are pure (pdp-data.js); reads run on click.
let _pdpAcc = { report: null, error: '', result: null };

function _dhRenderPdpAccessHtml() {
  const cap = CONFIG.PDP.DISPLAY_ROWS;
  const r = _pdpAcc.report;
  const more = (n) => (n > cap ? `<p class="dh-muted">+${(n - cap).toLocaleString('en-GB')} more</p>` : '');
  const table = (head, rows) => `
    <div class="table-scroll">
    <table class="data-table dh-table">
      <thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead>
      <tbody>${rows}
      </tbody>
    </table>
    </div>`;
  let body = '';
  if (_pdpAcc.error) {
    body = `<p><span class="dh-badge dh-badge-danger">Query error</span> <span class="dh-muted">${escHtml(_pdpAcc.error)}</span></p>`;
  } else if (r) {
    const denied = r.denied.length
      ? `<p><span class="dh-badge dh-badge-danger">Denied</span> No read access to ${r.denied.map(escHtml).join(', ')}. Admin and People Ops must keep list-level access (permission matrix &rarr; PDP lists); the figures below leave those lists out.</p>`
      : '';
    const badge = n => (n ? '<span class="dh-badge dh-badge-warn">Amber</span>' : '<span class="dh-badge dh-badge-success">OK</span>');
    const summary = table(['Check', 'Records', ''], [
      ['Records in the personal lists', Object.values(r.counts).reduce((a, b) => a + b, 0), ''],
      [`Not locked by the flow after ${CONFIG.PDP.ACCESS.UNSECURED_GRACE_MIN} minutes`, r.unsecured.length, badge(r.unsecured.length)],
      ['Line manager or CSD out of date (re-point)', r.drift.length, badge(r.drift.length)],
      ['Cannot re-point (person not resolvable)', r.unresolved.length, badge(r.unresolved.length)],
    ].map(([l, n, b]) => `
        <tr><td>${l}</td><td>${n.toLocaleString('en-GB')}</td><td>${b}</td></tr>`).join(''));
    const unsec = r.unsecured.length ? `
    <h5>Not locked</h5>
    <p class="dh-note">Check the flow's run history for these items (Power Automate &rarr; the list's PDP access flow). Until the flow locks them, any Newton user who queries the list directly can read them.</p>
    ${table(['List', 'Item', 'Person ID', 'Age'], r.unsecured.slice(0, cap).map(u => `
        <tr><td>${escHtml(u.list)}</td><td>${escHtml(u.id)}</td><td>${escHtml(u.personId)}</td><td>${u.ageMin === null ? '&mdash;' : u.ageMin.toLocaleString('en-GB') + ' min'}</td></tr>`).join(''))}${more(r.unsecured.length)}` : '';
    const drift = r.drift.length ? `
    <h5>Out of date</h5>
    ${table(['Person', 'List', 'Item', 'Line manager', 'CSD'], r.drift.slice(0, cap).map(d => `
        <tr><td>${escHtml(d.personName || String(d.personId))}</td><td>${escHtml(d.list)}</td><td>${escHtml(d.id)}</td>
          <td>${escHtml(d.from.lm || '—')} &rarr; ${escHtml(d.to.lm)}</td><td>${escHtml(d.from.csd || '—')} &rarr; ${escHtml(d.to.csd || '—')}</td></tr>`).join(''))}${more(r.drift.length)}
    <p><button class="btn-primary"${act('applyPdpRepoint')}>Re-point ${r.drift.length.toLocaleString('en-GB')} records</button></p>` : '';
    const unres = r.unresolved.length ? `
    <h5>Cannot re-point</h5>
    <p class="dh-note">Fix the person in Identity (PDP) above (WorkEmail, line manager, a CSD up the chain), then check again. Their records keep their current access meanwhile.</p>
    ${table(['Person ID', 'List', 'Item', 'Reason'], r.unresolved.slice(0, cap).map(u => `
        <tr><td>${escHtml(u.personId)}</td><td>${escHtml(u.list)}</td><td>${escHtml(u.id)}</td><td>${escHtml(_PDP_UNRESOLVED_TEXT[u.reason] || u.reason)}</td></tr>`).join(''))}${more(r.unresolved.length)}` : '';
    body = denied + summary + unsec + drift + unres;
  }
  const last = _pdpAcc.result
    ? `<p>Last re-point: ${_pdpAcc.result.written.toLocaleString('en-GB')} records updated.${_pdpAcc.result.failed.length ? ` <span class="dh-badge dh-badge-danger">${_pdpAcc.result.failed.length} failed</span> <span class="dh-muted">${_pdpAcc.result.failed.map(f => escHtml(f.list + ' ' + f.id + ': ' + f.message)).join('; ')}</span>` : ''}</p>`
    : '';
  return `    <h3>PDP access (N-435)</h3>
    <p class="dh-note">
      Each Development &amp; Performance record is locked by a Power Automate flow to the employee, their line manager and
      their CSD (former managers keep read on past records). When a reporting line changes, Newton re-points the records and
      the flow re-locks them. Org Chart saves by Admin / People Ops re-point automatically; Leadership saves show up here.
      Reads run on click.
    </p>
    <p><button class="btn-primary"${act('runPdpAccessCheck')}>Check PDP access</button></p>
    ${last}${body}
`;
}

const _PDP_UNRESOLVED_TEXT = {
  noPerson: 'No People row for this Person ID',
  noWorkEmail: 'Person has no unique WorkEmail',
  noLineManager: 'Person has no line manager (ReportsTo)',
  noCsd: 'No CSD up the reporting chain',
};

async function runPdpAccessCheck() {
  const btn = event?.target;   // N-106: capture synchronously
  setButtonLoading(btn);
  try {
    _pdpAcc = { report: await getPdpAccessReport(), error: '', result: _pdpAcc.result };
  } catch (e) {
    console.warn('Data Health: PDP access read failed', e);
    _pdpAcc = { report: null, error: e && e.message ? e.message : String(e), result: _pdpAcc.result };
  }
  await renderOsAdminPage('datahealth');
}

async function applyPdpRepoint() {
  const btn = event?.target;
  const n = _pdpAcc.report ? _pdpAcc.report.drift.length : 0;
  if (!n) { toast('Nothing to re-point.'); return; }
  if (!(await confirmModal({
    title: 'Re-point PDP access',
    message: `Update the line manager / CSD on ${n} PDP records. The access flow then re-locks each one; former managers keep read on past records.`,
    confirmLabel: 'Re-point',
  }))) return;
  setButtonLoading(btn);
  try {
    const out = await repointPdpAccess();
    toast(out.failed.length ? `Re-pointed ${out.written}; ${out.failed.length} failed.` : `Re-pointed ${out.written} records.`,
      { type: out.failed.length ? 'error' : 'success' });
    _pdpAcc = { report: await getPdpAccessReport(), error: '', result: out };
  } catch (e) {
    toast('Error re-pointing: ' + e.message, { type: 'error' });
    _pdpAcc.result = null;
  }
  await renderOsAdminPage('datahealth');
}

// ── Data Health Tab — SLA targets (N-381 / DA-1) ──────────────────────
// Checks the SLATargets list and seeds the default rows (create-only, idempotent; the pure plan
// is slaSeedPlan, sla-targets.js). Fetch never throws: a list or column read that failed is
// { ok: false }, never "empty" or "missing". Last-run state lives here, never in the DOM.
let _slaSeed = { result: null };

async function _dhFetchSlaTargets() {
  const columns = await getSLATargetsColumnStatus();
  if (!columns.ok) return { ok: false, missing: [], rows: [] };
  // Missing columns: the projected row read would 400, so do not attempt it.
  if (columns.missing.length) return { ok: true, missing: columns.missing, rows: [] };
  let rows;
  try {
    rows = await getSLATargets();
  } catch (e) {
    console.warn('Data Health: SLATargets read failed', e);
    return { ok: false, missing: [], rows: [] };
  }
  // N-389: the two integrity checks need every project (any status). A failed Projects read
  // is { ok: false } and renders as Query error, never zeros (N-138); the section still shows.
  let integrity;
  try {
    integrity = Object.assign({ ok: true }, checkSlaIntegrity({ projects: await getProjects(false), rows }));
  } catch (e) {
    console.warn('Data Health: SLA checks could not read Projects', e);
    integrity = { ok: false };
  }
  return { ok: true, missing: [], rows, integrity };
}

function _dhRenderSlaTargetsHtml(data) {
  const s = data.slaTargets || { ok: false, missing: [], rows: [] };
  let body;
  if (!s.ok) {
    body = `<p><span class="dh-badge dh-badge-danger">Query error</span> <span class="dh-muted">The SLATargets list could not be read — unknown, not empty. Check the list exists (Readme → Data model). See the browser console.</span></p>`;
  } else if (s.missing.length) {
    body = `<p><span class="dh-badge dh-badge-danger">Columns missing</span> ${s.missing.map(escHtml).join(', ')} — add them to the SLATargets list in SharePoint (Readme → Data model), then reload this tab.</p>`;
  } else {
    const plan = slaSeedPlan(s.rows);
    const missingTypes = new Set(plan.map(r => r.ProjectType));
    const overrides = s.rows.filter(r => slaRowKind(r) === 'override').length;
    const typeRows = slaProjectTypes().map(t => `
        <tr><td>${escHtml(t)}</td><td>${missingTypes.has(t) ? '<span class="dh-badge dh-badge-danger">Missing</span>' : '<span class="dh-badge dh-badge-success">Present</span>'}</td></tr>`).join('');
    const seed = plan.length
      ? `<p><button class="btn-primary"${act('seedSlaDefaults')}>Seed defaults — create ${plan.length.toLocaleString('en-GB')} ${plan.length === 1 ? 'row' : 'rows'}</button></p>`
      : `<p class="dh-muted">Every default row is present. Nothing to seed.</p>`;
    body = `<p><span class="dh-badge dh-badge-success">List readable</span> <span class="dh-muted">${s.rows.length.toLocaleString('en-GB')} rows · ${overrides.toLocaleString('en-GB')} project overrides</span></p>
    <div class="table-scroll">
    <table class="data-table dh-table">
      <thead><tr><th>Project type</th><th>Default row</th></tr></thead>
      <tbody>${typeRows}
      </tbody>
    </table>
    </div>
    ${seed}${_dhSlaSeedResultHtml()}
    ${_dhSlaChecksHtml(s.integrity)}`;
  }
  return `    <h3>SLA targets (N-381)</h3>
    <p class="dh-note">
      Company default SLA targets live in the SLATargets list, one row per project type; Admin and Leadership can override them per project on the Project page.
      Seed defaults only creates a missing default row — an existing row is never changed — and it is safe to run again.
      Two checks follow. An active project whose targets are all blank is not being measured: set targets in the Config Panel SLA targets tab or on its Project page.
      An override row whose project no longer exists does nothing: delete the row in SharePoint.
    </p>
    ${body}
`;
}

// N-389: the two SLA integrity checks, in the Headcount integrity table shape. integrity is
// { ok, noTargets, orphanOverrides } from _dhFetchSlaTargets; { ok: false } is a failed read.
function _dhSlaChecksHtml(integrity) {
  const cap = CONFIG.WEEKLY_ANOMALIES.displayRows;
  const reasonText = { noRow: 'no targets set', blank: 'targets all blank' };
  const checks = (integrity && integrity.ok) ? [
    { label: 'Active projects with no resolvable SLA targets',
      items: integrity.noTargets.map(p => p.label + ' (' + p.type + ') — ' + (reasonText[p.reason] || '')) },
    { label: 'Override rows pointing at a missing project',
      items: integrity.orphanOverrides.map(r => 'Row ' + r.rowId + ' → project #' + r.projectId + (r.label ? ' (' + r.label + ')' : '')) },
  ] : null;
  const body = !checks
    ? `<tr><td>SLA checks</td><td><span class="dh-badge dh-badge-danger">Query error</span></td><td></td></tr>`
    : checks.map(c => `
        <tr>
          <td>${escHtml(c.label)}${c.items.length ? `
            <details><summary class="dh-muted">Show</summary>
              <span class="dh-muted">${c.items.slice(0, cap).map(escHtml).join('; ')}${c.items.length > cap ? ` +${c.items.length - cap} more` : ''}</span>
            </details>` : ''}</td>
          <td>${c.items.length.toLocaleString('en-GB')}</td>
          <td>${c.items.length ? '<span class="dh-badge dh-badge-warn">Amber</span>' : ''}</td>
        </tr>`).join('');
  return `<div class="table-scroll">
    <table class="data-table dh-table">
      <thead><tr><th>Check</th><th>Rows</th><th></th></tr></thead>
      <tbody>${body}</tbody>
    </table>
    </div>`;
}

function _dhSlaSeedResultHtml() {
  const r = _slaSeed.result;
  if (!r) return '';
  const failed = r.failed.length
    ? ` <span class="dh-badge dh-badge-danger">${r.failed.length.toLocaleString('en-GB')} failed</span> <span class="dh-muted">${r.failed.map(f => escHtml(f.type + ': ' + f.message)).join('; ')}</span>`
    : '';
  return `<p>Last run: ${r.created.toLocaleString('en-GB')} created · ${r.skipped.toLocaleString('en-GB')} already there.${failed}</p>`;
}

async function seedSlaDefaults() {
  const btn = event?.target;   // N-106: capture synchronously
  if (!(await confirmModal({
    title: 'Seed SLA defaults',
    message: 'Create any missing default SLA row (one per project type). Existing rows are never changed.',
    confirmLabel: 'Seed',
  }))) return;
  setButtonLoading(btn);
  try {
    // Fresh read so the plan describes what is really missing right now.
    const out = await createSlaDefaultRows(await getSLATargets());
    _slaSeed.result = out;
    toast(out.failed.length ? `Created ${out.created} rows; ${out.failed.length} failed.` : `Created ${out.created} default rows.`,
      { type: out.failed.length ? 'error' : 'success' });
    await renderOsAdminPage('datahealth');
  } catch (e) {
    clearButtonLoading(btn);
    toast('Error seeding SLA defaults: ' + e.message, { type: 'error' });
  }
}

// ── Data Health Tab — render: WeeklyActivity Anomalies (N-271) ───────
// '2026-09-27' → '27 Sep'. utcDateOnly + timeZone 'UTC': no local getter.
function _dhDay(iso) {
  const d = utcDateOnly(iso);
  return d ? d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' }) : escHtml(iso);
}

// One anomaly table: a label line with the count + badge, then the rows,
// capped at CONFIG.WEEKLY_ANOMALIES.displayRows.
function _dhAnomalyBlockHtml({ title, ok, items, head, rowFn, emptyMessage, icon }) {
  const cap = CONFIG.WEEKLY_ANOMALIES.displayRows;
  const badge = !ok
    ? '<span class="dh-badge dh-badge-danger">Query error</span>'
    : (items.length ? '<span class="dh-badge dh-badge-warn">Amber</span>' : '');
  let body;
  if (!ok) {
    body = emptyStateRow({ colspan: head.length, icon: 'alert-triangle', message: 'This check did not run — see the browser console.' });
  } else if (!items.length) {
    body = emptyStateRow({ colspan: head.length, icon, message: emptyMessage });
  } else {
    body = items.slice(0, cap).map(rowFn).join('')
      + (items.length > cap
        ? `<tr><td colspan="${head.length}" class="dh-muted">+${items.length - cap} more</td></tr>`
        : '');
  }
  return `
    <p class="dh-note"><strong>${escHtml(title)}</strong>${ok ? ' · ' + items.length.toLocaleString('en-GB') : ''} ${badge}</p>
    <div class="table-scroll">
    <table class="data-table dh-table">
      <thead><tr>${head.map(h => `<th>${escHtml(h)}</th>`).join('')}</tr></thead>
      <tbody>${body}</tbody>
    </table>
    </div>
`;
}

// '12 Sep 2026' from an ISO instant, in the viewer's own zone: an instant (an
// acknowledgement's timestamp), not a stored date-only value, so the local
// rendering is the right one — a 00:30 BST acknowledgement reads as that day.
function _dhInstant(iso) {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

// One funnel flag's breaches as plain-text lines: 'Responses 12 > Outreach 10'.
function _dhBreachLines(flag) {
  return flag.breaches.map(b => `${b.later} ${b.laterTotal.toLocaleString('en-GB')} > ${b.earlier} ${b.earlierTotal.toLocaleString('en-GB')}`);
}

// The collapsed "Acknowledged (n)" block under the funnels table, plus the
// note shown when the acknowledgements could not be read.
function _dhAckedFunnelsHtml(partition, acksOk, tp) {
  const unreadable = acksOk ? '' : `
    <p class="dh-note dh-muted">Acknowledgements could not be read — showing every flag.</p>`;
  if (!partition.acknowledged.length) return unreadable;
  const rows = partition.acknowledged.map(({ flag: f, acks }) => {
    const latest = acks.slice().sort((a, b) => String(b.AcknowledgedAt).localeCompare(String(a.AcknowledgedAt)))[0];
    return `
        <tr>
          <td>${escHtml(f.roleTitle)}</td>
          <td>${tp(f.tp)}</td>
          <td>${escHtml(f.stage)}</td>
          <td>${_dhBreachLines(f).map(escHtml).join('<br>')}</td>
          <td>${escHtml(latest.AcknowledgedBy || '')}</td>
          <td>${escHtml(_dhInstant(latest.AcknowledgedAt))}</td>
          <td>${latest.Note ? escHtml(latest.Note) : '<span class="dh-muted">—</span>'}</td>
          <td><button class="btn-secondary"${act('restoreFunnelFlag', String(f.roleId))}>Restore</button></td>
        </tr>`;
  }).join('');
  return `
    <details class="dh-ack">
      <summary>Acknowledged (${partition.acknowledged.length})</summary>
      <div class="table-scroll">
      <table class="data-table dh-table">
        <thead><tr><th>Role</th><th>Talent Partner</th><th>Stage</th><th>Breach</th><th>Acknowledged by</th><th>On</th><th>Note</th><th>Action</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      </div>
    </details>${unreadable}`;
}

function _dhRenderWeeklyAnomaliesHtml(data) {
  const { ok, result, nameMap, acksOk, partition } = data.anomalies;
  const C = CONFIG.WEEKLY_ANOMALIES;
  const N = C.noActivity.recentWeeks;
  const windowText = N === 1 ? 'this week' : N === 2 ? 'this week or last week' : `this week or in the previous ${N - 1} weeks`;
  const tp = v => escHtml(tpDisplay(v, nameMap || {}));
  const r = ok ? result : { impossibleFunnels: [], noActivity: [], spikes: [], meta: {} };
  // N-273: the funnels table shows OPEN flags only; acknowledged ones are in the
  // collapsed block below it.
  const part = ok ? partition : { open: [], acknowledged: [], reappeared: [] };
  const reappeared = new Set(part.reappeared);

  const funnels = _dhAnomalyBlockHtml({
    title: 'Impossible funnels', ok, items: part.open, icon: 'check-circle',
    emptyMessage: 'No role has a stage larger than the stage it depends on.',
    head: ['Role', 'Talent Partner', 'Stage', 'Breach', 'Action'],
    rowFn: f => `
        <tr>
          <td>${escHtml(f.roleTitle)}</td>
          <td>${tp(f.tp)}</td>
          <td>${escHtml(f.stage)}</td>
          <td>${_dhBreachLines(f).map(escHtml).join('<br>')}${reappeared.has(String(f.roleId)) ? '<br><span class="dh-muted">Acknowledged earlier at different totals</span>' : ''}</td>
          <td><button class="btn-secondary"${act('acknowledgeFunnelFlag', String(f.roleId))}>Acknowledge</button></td>
        </tr>`,
  });
  const ackedFunnels = ok ? _dhAckedFunnelsHtml(part, acksOk, tp) : '';
  const noActivity = _dhAnomalyBlockHtml({
    title: 'Open roles with no recent activity', ok, items: r.noActivity, icon: 'check-circle',
    emptyMessage: `Every open role has an entry for ${windowText}.`,
    head: ['Role', 'Talent Partner', 'Stage', 'Last entry (week ending)'],
    rowFn: n => `
        <tr>
          <td>${escHtml(n.roleTitle)}</td>
          <td>${tp(n.tp)}</td>
          <td>${escHtml(n.stage)}</td>
          <td>${n.lastEntryWeek ? _dhDay(n.lastEntryWeek) : '<span class="dh-muted">—</span>'}</td>
        </tr>`,
  });
  const spikes = _dhAnomalyBlockHtml({
    title: 'Spikes against the Talent Partner\'s own median', ok, items: r.spikes, icon: 'check-circle',
    emptyMessage: 'No week stands out from its Talent Partner\'s norm.',
    head: ['Talent Partner', 'Week ending', 'Field', 'Value', 'Their median (prior weeks)'],
    rowFn: s => `
        <tr>
          <td>${tp(s.tp)}</td>
          <td>${_dhDay(s.weekEnding)}</td>
          <td>${escHtml(s.field)}</td>
          <td>${s.value.toLocaleString('en-GB')}</td>
          <td>${s.median.toLocaleString('en-GB')} (${s.baselineWeeks} wks)</td>
        </tr>`,
  });

  const m = r.meta;
  const notes = [
    m.orphanRows    ? `${m.orphanRows} row(s) for roles that no longer exist were skipped` : '',
    m.offSundayRows ? `${m.offSundayRows} row(s) not dated on a Sunday were counted in the following week` : '',
    m.undatedRows   ? `${m.undatedRows} row(s) with no WeekEndingDate count toward funnel totals only` : '',
    m.noTpRows      ? `${m.noTpRows} row(s) with no Talent Partner were left out of the spike check` : '',
  ].filter(Boolean);

  return `    <h3>WeeklyActivity Anomalies</h3>
    <p class="dh-note">
      Read-only checks on the numbers Talent Partners log. Impossible funnel:
      a role's all-time total for a stage is larger than the stage it depends
      on. No recent activity: a role that is still open (Sourcing to Offered)
      with no WeeklyActivity row dated ${windowText}; a role is skipped until
      it has been open long enough to be judged. Spike: a Talent Partner's
      weekly total is over ${C.spikes.multiplier}&times; their own median for
      the previous ${C.spikes.baselineWeeks} weeks (needs
      ${C.spikes.minBaselineWeeks}+ weeks of history and a value of at least
      ${C.spikes.minValue}), checked over the last ${C.spikes.reportWeeks}
      weeks. Nothing is corrected automatically — fix the row in Activity,
      then reload this tab. A justified impossible funnel can be acknowledged;
      it stays out of the table until that role's totals change. A "Query
      error" badge means the check did not run.
    </p>${funnels}${ackedFunnels}${noActivity}${spikes}${notes.length ? `
    <p class="dh-note dh-muted">${escHtml(notes.join(' · '))}.</p>
` : ''}`;
}

// ── Data Health Tab — Acknowledge / Restore an impossible funnel (N-273) ──
// Both act on the flag held in _dhAnomalyState (set by the fetch), never on
// anything read back from the DOM.
async function acknowledgeFunnelFlag(roleId) {
  // N-106 pattern: capture the button synchronously — the implicit global
  // `event` is only populated during the synchronous dispatch.
  const btn = event?.target;
  const flag = _dhAnomalyState.flags.get(String(roleId));
  if (!flag) { toast('That flag is no longer shown — reload the tab.', { type: 'error' }); return; }
  const note = await promptModal({
    title: 'Acknowledge impossible funnel',
    message: `${flag.roleTitle}: ${_dhBreachLines(flag).join('; ')}. It stays out of the table until this role's totals change. Reason (optional):`,
    placeholder: 'e.g. Historic data, confirmed with the Talent Partner',
    confirmLabel: 'Acknowledge',
  });
  if (note === null) return;
  setButtonLoading(btn);
  try {
    await acknowledgeAnomaly({ checkType: 'funnel', subjectKey: flag.roleId, signature: anomalyFunnelSignature(flag), note });
    await renderOsAdminPage('datahealth');
  } catch (e) {
    clearButtonLoading(btn);
    toast('Error acknowledging: ' + e.message, { type: 'error' });
  }
}

async function restoreFunnelFlag(roleId) {
  const btn = event?.target;
  const ids = _dhAnomalyState.ackIds.get(String(roleId));
  if (!ids || !ids.length) { toast('That acknowledgement is no longer shown — reload the tab.', { type: 'error' }); return; }
  if (!(await confirmModal({
    message: 'Restore this flag? It will return to the Impossible funnels table.',
    confirmLabel: 'Restore',
  }))) return;
  setButtonLoading(btn);
  try {
    await restoreAnomalyAcks(ids);
    await renderOsAdminPage('datahealth');
  } catch (e) {
    clearButtonLoading(btn);
    toast('Error restoring: ' + e.message, { type: 'error' });
  }
}


// ── Data Health Tab — render: Index Status ───────────────────────────
function _dhRenderIndexStatusHtml(data) {
  const { statusByList } = data;
  const indexRows = CONFIG.INDEX_TARGETS.map(t => {
    const status = (statusByList[t.list] || []).find(s => s.name === t.column);
    const indexed = status?.indexed;
    return `
    <tr>
      <td>${escHtml(t.list)}</td>
      <td>${escHtml(t.column)}</td>
      <td>${indexed
            ? '<span class="dh-badge dh-badge-success">Indexed</span>'
            : '<span class="dh-badge dh-badge-warn">Not indexed</span>'}</td>
    </tr>`;
  }).join('');

  return `    <h3>Index Status</h3>
    <p class="dh-note">
      Columns Newton filters on server-side (N-093). Read-only since N-291: to
      index a column, a site owner uses SharePoint List settings → Indexed columns.
    </p>
    <div class="table-scroll">
    <table class="data-table dh-table-tight">
      <thead><tr><th>List</th><th>Column</th><th>Status</th></tr></thead>
      <tbody>${indexRows || emptyStateRow({ colspan: 3, icon: 'database', message: 'No index targets configured.' })}</tbody>
    </table>
    </div>
`;
}

// ── Data Health Tab — render: Schema Check ───────────────────────────
function _dhRenderSchemaCheckHtml(data) {
  const { schemaResults } = data;
  const schemaRows = schemaResults.map(r => {
    let statusCell;
    let detailCell;
    if (!r.checked) {
      statusCell = '<span class="dh-muted">Not checked</span>';
      detailCell = '<span class="dh-muted">No columns registered</span>';
    } else if (r.error) {
      statusCell = '<span class="dh-badge dh-badge-danger">Query error</span>';
      detailCell = '<span class="dh-muted">—</span>';
    } else if (r.missing.length === 0 && r.unexpected.length === 0) {
      statusCell = '<span class="dh-badge dh-badge-success">OK</span>';
      detailCell = '<span class="dh-muted">—</span>';
    } else {
      const parts = [];
      if (r.missing.length) parts.push(r.missing.length + ' missing');
      if (r.unexpected.length) parts.push(r.unexpected.length + ' unexpected');
      statusCell = '<span class="dh-badge dh-badge-warn">' + escHtml(parts.join(', ')) + '</span>';
      const detailParts = [];
      if (r.missing.length) detailParts.push('Missing: ' + escHtml(r.missing.join(', ')));
      if (r.unexpected.length) detailParts.push('Unexpected: ' + escHtml(r.unexpected.join(', ')));
      detailCell = detailParts.join('<br>');
    }
    return `
    <tr>
      <td>${escHtml(r.list)}</td>
      <td>${r.checked ? r.expectedCount.toLocaleString('en-GB') : '<span class="dh-muted">—</span>'}</td>
      <td>${detailCell}</td>
      <td>${statusCell}</td>
    </tr>`;
  }).join('');

  return `    <h3>Schema Check</h3>
    <p class="dh-note">
      Every list registered in FIELD_ALIASES, diffed against what Newton
      expects to read (CONFIG.LIST_FIELDS for a projected list, otherwise
      just its aliased columns). Missing means an expected column is gone;
      Unexpected means a real column exists that no projection knows about
      — a rename usually shows up as both at once, on the same list. Lists
      with nothing registered to check show "No columns registered" rather
      than a false pass.
    </p>
    <div class="table-scroll">
    <table class="data-table dh-table">
      <thead><tr><th>List</th><th>Checked columns</th><th>Detail</th><th>Status</th></tr></thead>
      <tbody>${schemaRows || emptyStateRow({ colspan: 4, icon: 'database', message: 'No lists registered.' })}</tbody>
    </table>
    </div>
`;
}

// ── Data Health Tab — render: Error Telemetry ────────────────────────
// ── Data Health Tab — render: Graph health (N-563 / R4-1 / S-5) ──────
// Built from the sampled metrics rows (diagnostics.js:flushGraphMetrics); every number comes from
// gmAggregate (graph-metrics.js). Read-only. The watch level is CONFIG.DIAGNOSTICS.metrics.throttleWatchPct.
function _dhRenderGraphHealthHtml(data) {
  const gm = data.graphMetrics;
  const mcfg = CONFIG.DIAGNOSTICS.metrics;
  const fmt = n => Number(n).toLocaleString('en-GB');
  const pct = n => (Math.round(n * 10) / 10).toLocaleString('en-GB') + '%';
  let body;
  if (!gm || !gm.ok) {
    body = '<p class="dh-note"><span class="dh-badge dh-badge-warn">Query error</span> The metrics rows could not be read; the browser console has the reason.</p>';
  } else if (gm.denied) {
    body = '<p class="dh-note"><span class="dh-muted">No access</span> This account cannot read the Diagnostics list (CONFIG.RESTRICTED_LISTS).</p>';
  } else {
    const a = gm.agg;
    const listRows = a.lists.map(l => `
    <tr>
      <td>${escHtml(l.list)}</td>
      <td>${fmt(l.req)}</td>
      <td>${fmt(l.dup)}</td>
      <td>${fmt(l.p50)}</td>
      <td>${fmt(l.p95)}</td>
      <td>${fmt(l.worstP95)}</td>
    </tr>`).join('');
    body = `
    <p class="dh-note">
      ${fmt(a.pageLoads)} sampled page loads from ${fmt(a.sessions)} sessions &middot;
      ${fmt(a.req)} requests &middot; ${pct(a.retryPct)} retried &middot;
      ${fmt(a.timeouts)} timeouts &middot; ${fmt(a.fail)} failed calls &middot;
      429 seen in ${pct(a.pct429)} of sampled sessions (watch level ${mcfg.throttleWatchPct}%)
      ${a.over ? '<span class="dh-badge dh-badge-warn">Amber</span>' : ''}
      ${a.skipped ? ' &middot; ' + fmt(a.skipped) + ' unreadable rows skipped' : ''}
    </p>
    ${_dhGraphHealthDupNoteHtml(a, fmt, pct)}
    <div class="table-scroll">
    <table class="data-table dh-table">
      <thead><tr><th>List</th><th>Requests</th><th>Dup reads</th><th>Typical p50 (ms)</th><th>Typical p95 (ms)</th><th>Worst p95 (ms)</th></tr></thead>
      <tbody>${listRows || emptyStateRow({ colspan: 6, icon: 'database', message: 'No metrics rows yet.' })}</tbody>
    </table>
    </div>${_dhGraphHealthModulesHtml(a, fmt, pct)}`;
  }
  return `    <h3>Graph health (last ${mcfg.panelDays} days)</h3>
    <p class="dh-note">
      How Newton's SharePoint calls are performing (N-563). One in ${mcfg.sampleOneIn} sessions
      reports, so these figures are a sample. Typical is the median across page loads; worst is
      the highest page-load p95. Batched reads share one round trip, so their latency is the
      batch's. Timeouts read 0 until the Graph timeout lands (N-569).
    </p>${body}
`;
}

// N-572 (R4-10 / S-4): duplicate getItems reads — the figure that decides whether in-flight read
// coalescing is built. Build level is CONFIG.DIAGNOSTICS.metrics.dupWatchPct; Amber above it.
function _dhGraphHealthDupNoteHtml(a, fmt, pct) {
  const level = CONFIG.DIAGNOSTICS.metrics.dupWatchPct;
  return `<p class="dh-note">
      ${fmt(a.dup)} duplicate reads of ${fmt(a.reads)} network reads (${pct(a.dupPct)}, build level ${fmt(level)}%)
      ${a.dupOver ? '<span class="dh-badge dh-badge-warn">Amber</span>' : ''}
      ${a.legacyRows ? ' &middot; counted since N-572; ' + fmt(a.legacyRows) + ' earlier rows lack it' : ''}
    </p>`;
}

// N-572: duplicate reads by module (the row's Module). Only once some row carries the counter.
function _dhGraphHealthModulesHtml(a, fmt, pct) {
  if (!a.modules.length) return '';
  const rows = a.modules.map(g => `
    <tr>
      <td>${escHtml(g.module)}</td>
      <td>${fmt(g.pageLoads)}</td>
      <td>${fmt(g.reads)}</td>
      <td>${fmt(g.dup)}</td>
      <td>${pct(g.dupPct)}</td>
    </tr>`).join('');
  return `
    <div class="table-scroll">
    <table class="data-table dh-table">
      <thead><tr><th>Module</th><th>Page loads</th><th>Reads</th><th>Duplicates</th><th>%</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    </div>`;
}

function _dhRenderErrorTelemetryHtml(data) {
  const { diagList } = data;
  const diagTableRows = diagList.map(g => {
    const users = [...g.users];
    // Display-only truncation, not a business threshold — no CONFIG entry.
    const usersDisplay = users.length > 3
      ? escHtml(users.slice(0, 3).join(', ')) + ' <span class="dh-muted">+' + (users.length - 3) + ' more</span>'
      : escHtml(users.join(', ') || '—');
    const lastSeenDisplay = new Date(g.lastSeen).toLocaleString('en-GB', {day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
    return `
    <tr>
      <td>${escHtml(g.message)}</td>
      <td>${escHtml(g.module)}</td>
      <td>${g.count}</td>
      <td>${usersDisplay}</td>
      <td>${lastSeenDisplay}</td>
      <td><button class="btn-secondary"${act('acknowledgeDiagnosticsGroup', g.ids.join(','))}>Acknowledge</button></td>
    </tr>`;
  }).join('');

  return `    <h3>Error Telemetry</h3>
    <p class="dh-note">
      Uncaught errors and unhandled promise rejections from any Newton screen
      (N-172), grouped by message. Acknowledging a group clears it from this
      view — the underlying Diagnostics rows are not deleted. Rows older than
      ${CONFIG.DIAGNOSTICS.retentionDays} days can be purged (Diagnostics retention, below).
    </p>
    <div class="table-scroll">
    <table class="data-table dh-table">
      <thead><tr><th>Message</th><th>Module</th><th>Occurrences</th><th>Users</th><th>Last seen</th><th></th></tr></thead>
      <tbody>${diagTableRows || emptyStateRow({ colspan: 6, icon: 'bug', message: 'No unacknowledged errors.' })}</tbody>
    </table>
    </div>
  `;
}
// ── Data Health Tab — Diagnostics retention (N-564 / R4-2 / S-6) ─────
// A manual, Admin-only purge of rows older than CONFIG.DIAGNOSTICS.retentionDays. No count is read on
// page load: the preview happens when the button is clicked. The rules are in diag-retention.js, the
// reads and deletes in api-admin.js.
function _dhRenderDiagRetentionHtml() {
  const d = CONFIG.DIAGNOSTICS;
  return `    <h3>Diagnostics retention</h3>
    <p class="dh-note">
      Diagnostics rows older than ${d.retentionDays} days can be purged here, whatever their status.
      Purging is manual; nothing runs on a schedule. Error history and the Error Telemetry counts reset
      beyond that window. Each run deletes up to ${d.purgeMaxPerRun.toLocaleString('en-GB')} rows, oldest first.
    </p>
    <p><button class="btn-secondary"${act('dhPurgeDiagnostics')}>Purge old rows&hellip;</button></p>
  `;
}

// The toast after a purge: what went, what failed, what is left.
function _dhPurgeToast(result, remaining) {
  const n = v => v.toLocaleString('en-GB');
  let msg = 'Deleted ' + n(result.deleted) + ' old rows';
  if (result.failed) msg += ', ' + n(result.failed) + ' failed';
  if (result.aborted) return { msg: msg + '. Stopped: ' + result.firstError, type: 'error' };
  if (remaining > 0) msg += '. ' + n(remaining) + ' older rows remain: run again';
  return { msg, type: result.failed ? 'error' : 'success' };
}

async function dhPurgeDiagnostics() {
  const btn = event?.target;   // N-106 pattern: capture before the first await
  const n = v => v.toLocaleString('en-GB');
  const gate = await checkDiagnosticsPurgeAllowed();
  if (!gate.ok) { toast(gate.reason, { type: 'error' }); return; }
  let rows;
  try { rows = await getDiagnosticsRetentionRows(); } catch (e) {
    toast('Could not read Diagnostics: ' + e.message + '. Nothing was deleted.', { type: 'error' });
    return;
  }
  if (wasListDenied('Diagnostics')) { toast('No access to the Diagnostics list.', { type: 'error' }); return; }
  const days = CONFIG.DIAGNOSTICS.retentionDays;
  const sel = drSelectPurgeable(rows, Date.now(), days);
  if (!sel.eligible) {
    toast('Nothing older than ' + days + ' days' + (sel.unreadable ? '; ' + n(sel.unreadable) + ' rows have no readable date and were kept' : ''));
    return;
  }
  const plan = drPlanRun(sel.ids, CONFIG.DIAGNOSTICS.purgeMaxPerRun);
  const cutoff = new Date(sel.cutoffIso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  if (!(await confirmModal({
    title: 'Purge old Diagnostics rows?',
    message: n(sel.eligible) + ' rows are older than ' + cutoff + '. Delete the oldest ' + n(plan.run.length)
      + ' now? This cannot be undone and may take a minute.'
      + (plan.remaining ? ' ' + n(plan.remaining) + ' more would remain.' : ''),
    confirmLabel: 'Delete', danger: true,
  }))) return;
  setButtonLoading(btn);
  const result = await purgeDiagnosticsRows(plan.run);
  await writeDiagnosticsPurgeAudit({ days, cutoffIso: sel.cutoffIso, deleted: result.deleted, failed: result.failed, remaining: sel.eligible - result.deleted });
  clearButtonLoading(btn);
  const t = _dhPurgeToast(result, sel.eligible - result.deleted);
  toast(t.msg, { type: t.type });
  await renderOsAdminPage('datahealth');
}

async function acknowledgeDiagnosticsGroup(idsCsv) {
  // N-106 pattern: capture the button synchronously — the implicit global
  // `event` is only populated during the synchronous dispatch, so reading it
  // after the confirmModal await would yield undefined.
  const btn = event?.target;
  if (!(await confirmModal({
    message: 'Acknowledge this error group? It will disappear from this view.',
    confirmLabel: 'Acknowledge',
  }))) return;
  setButtonLoading(btn);
  try {
    await acknowledgeDiagnosticGroup(idsCsv.split(',').map(Number));
    await renderOsAdminPage('datahealth');
  } catch (e) {
    clearButtonLoading(btn);
    toast('Error acknowledging group: ' + e.message, { type: 'error' });
  }
}

// ── Data Health Tab — RoleHeadcount keys (N-579 / R4-6b / S-1) — ONE-OFF ──
// Finds pipelines with two headcount sharing a number, renumbers all but the lowest-id row of each clash
// (the pipeline's next free number; nothing is deleted - placements and plan links are by id) and writes
// HeadcountKey onto existing rows, before Enforce unique values is switched on for HeadcountKey in
// SharePoint. Nothing is read until Check is pressed (a full RoleHeadcount read). Rules:
// headcount-key-audit.js; reads and writes: api-headcount.js. The permanent clash count is the Headcount
// integrity table's "Pipelines with two headcount sharing a number". The actions act on _hkState, never on
// the DOM (N-273). RETIRE with headcount-key-audit.js (backlog "[retire, from N-579]").
let _hkState = { audit: null, plan: [], error: '' };

function _dhRenderHeadcountKeysHtml() {
  return `    <h3>RoleHeadcount keys (N-579)</h3>
    <p class="dh-note">
      One-off. Finds pipelines with two headcount sharing a number, gives all but the lowest-id row of each
      clash the pipeline's next free number and writes the HeadcountKey onto existing rows. Run it before
      Enforce unique values is switched on for HeadcountKey in SharePoint. Nothing is deleted; placements
      and plan links point at the row id, so only the number shown changes.
    </p>
    <p><button class="btn-secondary"${act('dhHkCheck')}>Check keys and clashes</button></p>
    ${_dhHeadcountKeysResultHtml()}
  `;
}

function _dhHeadcountKeysResultHtml() {
  if (_hkState.error) {
    return `<p><span class="dh-badge dh-badge-danger">Query error</span> <span class="dh-muted">${escHtml(_hkState.error)}</span></p>`;
  }
  const a = _hkState.audit;
  if (!a) return '';
  const n = v => v.toLocaleString('en-GB');
  const s = (v, w) => n(v) + ' ' + w + (v === 1 ? '' : 's');
  const moves = _hkState.plan.length;
  const fixes = a.fixes.length;
  const renumber = moves
    ? `<button class="btn-secondary"${act('dhHkRenumber')}>Renumber ${s(moves, 'headcount')}&hellip;</button>`
    : '<span class="dh-badge dh-badge-success">No clashes</span>';
  const write = !fixes ? '<span class="dh-badge dh-badge-success">Every keyable row is keyed</span>'
    : a.groups.length ? `<button class="btn-secondary" disabled>Write ${s(fixes, 'key')}&hellip;</button> <span class="dh-muted">Renumber clashes first.</span>`
    : `<button class="btn-secondary"${act('dhHkWrite')}>Write ${s(fixes, 'key')}&hellip;</button>`;
  const unkeyable = a.unkeyable.length ? ' (ids ' + escHtml(a.unkeyable.join(', ')) + ')' : '';
  return `<p>${s(a.total, 'row')}: ${n(a.keyed)} keyed, ${n(a.missing.length)} missing a key, ${n(a.wrong.length)} with a wrong key,
      ${n(a.unkeyable.length)} with no role or sequence, so no key${unkeyable}. ${s(a.groups.length, 'clash')}.</p>
    <p>${renumber} ${write}</p>
    ${_dhHeadcountKeysGroupsHtml(a, _hkState.plan)}`;
}

function _dhHeadcountKeysGroupsHtml(a, plan) {
  if (!a.groups.length) return '';
  const cap = CONFIG.WEEKLY_ANOMALIES.displayRows;
  const body = a.groups.slice(0, cap).map(g => {
    const moved = plan.filter(m => g.ids.indexOf(m.id) > -1).map(m => m.id + ' → ' + m.to);
    return `<tr><td>${escHtml(g.roleId)}</td><td>${escHtml(g.sequence)}</td><td>${escHtml(g.ids.join(', '))}</td>`
      + `<td>${escHtml(g.ids[0])}</td><td>${escHtml(moved.join(', '))}</td></tr>`;
  }).join('');
  const more = a.groups.length > cap ? `<p class="dh-muted">+${(a.groups.length - cap).toLocaleString('en-GB')} more clashes (all are renumbered).</p>` : '';
  return `<div class="table-scroll">
    <table class="data-table dh-table-tight">
      <thead><tr><th>Role id</th><th>Number</th><th>Row ids</th><th>Keeps number</th><th>Renumbered (id → new number)</th></tr></thead>
      <tbody>${body}</tbody>
    </table>
    </div>${more}`;
}

// Reads every row and audits it; a failed or denied read shows as a Query error, never as zero clashes.
async function _dhHeadcountKeysRecheck() {
  try {
    const rows = await getHeadcountKeyAuditRows();
    if (wasListDenied('RoleHeadcount')) throw new Error('no access to the RoleHeadcount list');
    const audit = hkAudit(rows);
    _hkState = { audit, plan: hkRenumberPlan(rows, audit), error: '' };
  } catch (e) {
    console.error('Data Health: RoleHeadcount key check failed', e);
    _hkState = { audit: null, plan: [], error: 'Could not read RoleHeadcount (' + e.message + '). Does the HeadcountKey column exist?' };
  }
  await renderOsAdminPage('datahealth');
}

async function dhHkCheck() {
  const btn = event?.target;   // N-106 pattern: capture before the first await
  setButtonLoading(btn);
  await _dhHeadcountKeysRecheck();
}

async function dhHkRenumber() {
  const btn = event?.target;   // N-106
  const plan = _hkState.plan;
  if (!_hkState.audit || !plan.length) { toast('Run the check first.', { type: 'error' }); return; }
  const gate = await checkHeadcountKeyToolAllowed();
  if (!gate.ok) { toast(gate.reason, { type: 'error' }); return; }
  const cap = CONFIG.WEEKLY_ANOMALIES.displayRows;
  const lines = plan.slice(0, cap).map(m => 'Headcount id ' + m.id + ' on role ' + m.roleId + ': ' + m.from + ' → ' + m.to);
  if (plan.length > cap) lines.push('+' + (plan.length - cap) + ' more');
  if (!(await confirmModal({
    title: 'Renumber clashing headcount?',
    message: 'The lowest-id row in each clash keeps its number; the others get the pipeline\'s next free number. '
      + 'Placements and plan links are by id and are not affected. ' + lines.join('; ') + '.',
    confirmLabel: 'Renumber',
  }))) return;
  setButtonLoading(btn);
  const r = await renumberHeadcountRows(plan);
  await writeHeadcountKeyAudit('renumber', { planned: r.planned, moved: r.moved, failed: r.failed, leftover: r.leftover, moves: plan.map(m => [m.id, m.from, m.to]) });
  let msg = 'Renumbered ' + r.moved + ' headcount';
  if (r.failed) msg += '. ' + r.failed + ' failed (' + r.firstError + '): ids ' + r.leftover.join(', ');
  toast(msg, { type: r.failed ? 'error' : 'success' });
  await _dhHeadcountKeysRecheck();
}

async function dhHkWrite() {
  const btn = event?.target;   // N-106
  const plan = hkBackfillPlan(_hkState.audit);
  if (plan.blocked) { toast('Renumber clashes first.', { type: 'error' }); return; }
  if (!plan.items.length) { toast('Run the check first, or nothing needs a key.', { type: 'error' }); return; }
  const gate = await checkHeadcountKeyToolAllowed();
  if (!gate.ok) { toast(gate.reason, { type: 'error' }); return; }
  if (!(await confirmModal({
    title: 'Write HeadcountKey values?',
    message: 'Write the HeadcountKey onto ' + plan.items.length + ' RoleHeadcount rows? Nothing else on the rows changes.',
    confirmLabel: 'Write keys',
  }))) return;
  setButtonLoading(btn);
  const r = await writeHeadcountKeys(plan.items);
  await writeHeadcountKeyAudit('backfill', { planned: plan.items.length, written: r.written, failed: r.failed, aborted: r.aborted });
  let msg = 'Wrote ' + r.written + ' keys';
  if (r.failed) msg += ', ' + r.failed + ' failed: ' + r.firstError;
  if (r.aborted) msg += '. Stopped early';
  toast(msg, { type: r.failed ? 'error' : 'success' });
  await _dhHeadcountKeysRecheck();
}

// ── Data Health Tab — SurveyCompletions keys (N-580 / R4-6c / S-1) — ONE-OFF ──
// Finds SurveyCompletions rows recorded twice for one survey run and respondent, deletes all but the
// lowest-id row of each group and writes CompletionKey onto existing rows, before Enforce unique values
// is switched on for CompletionKey in SharePoint. Nothing is read until Check is pressed (a full
// SurveyCompletions read). Rules: survey-key-audit.js; reads and writes: api-engagement.js. Survey
// confidentiality: the card and the audit row show run ids, row ids and counts, never an email or a key.
// The actions act on _skState, never on the DOM (N-273). RETIRE with survey-key-audit.js (backlog
// "[retire, from N-580]").
let _skState = { audit: null, error: '' };

function _dhRenderSurveyKeysHtml() {
  return `    <h3>SurveyCompletions keys (N-580)</h3>
    <p class="dh-note">
      One-off. Finds survey completions recorded twice for the same run and respondent, deletes all but the
      lowest-id row of each group and writes the CompletionKey onto existing rows. Run it before Enforce
      unique values is switched on for CompletionKey in SharePoint. Past runs' completion counts and
      response rates fall by the number of rows deleted.
    </p>
    <p><button class="btn-secondary"${act('dhSurveyKeysCheck')}>Check keys and duplicates</button></p>
    ${_dhSurveyKeysResultHtml()}
  `;
}

function _dhSurveyKeysResultHtml() {
  if (_skState.error) {
    return `<p><span class="dh-badge dh-badge-danger">Query error</span> <span class="dh-muted">${escHtml(_skState.error)}</span></p>`;
  }
  const a = _skState.audit;
  if (!a) return '';
  const n = v => v.toLocaleString('en-GB');
  const s = (v, w) => n(v) + ' ' + w + (v === 1 ? '' : 's');
  const groups = a.groups.length;
  const fixes = a.fixes.length;
  const merge = groups
    ? `<button class="btn-secondary"${act('dhSurveyKeysMerge')}>Merge ${s(groups, 'duplicate group')}&hellip;</button>`
    : '<span class="dh-badge dh-badge-success">No duplicates</span>';
  const write = !fixes ? '<span class="dh-badge dh-badge-success">Every keyable row is keyed</span>'
    : groups ? `<button class="btn-secondary" disabled>Write ${s(fixes, 'key')}&hellip;</button> <span class="dh-muted">Merge the duplicates first.</span>`
    : `<button class="btn-secondary"${act('dhSurveyKeysWrite')}>Write ${s(fixes, 'key')}&hellip;</button>`;
  const unkeyable = a.unkeyable.length ? ' (ids ' + escHtml(a.unkeyable.join(', ')) + ')' : '';
  return `<p>${s(a.total, 'row')}: ${n(a.keyed)} keyed, ${n(a.missing.length)} missing a key, ${n(a.wrong.length)} with a wrong key,
      ${n(a.unkeyable.length)} with no run or respondent, so no key${unkeyable}.</p>
    <p>${merge} ${write}</p>
    ${_dhSurveyKeysGroupsHtml(a)}`;
}

function _dhSurveyKeysGroupsHtml(a) {
  if (!a.groups.length) return '';
  const cap = CONFIG.WEEKLY_ANOMALIES.displayRows;
  const body = a.groups.slice(0, cap).map(g => {
    const plan = skMergePlan(g);
    return `<tr><td>${escHtml(g.runId)}</td><td>${escHtml(g.ids.join(', '))}</td>`
      + `<td>${escHtml(plan.keepId)}</td><td>${g.ids.length}</td></tr>`;
  }).join('');
  const more = a.groups.length > cap ? `<p class="dh-muted">+${(a.groups.length - cap).toLocaleString('en-GB')} more groups (all are merged).</p>` : '';
  return `<div class="table-scroll">
    <table class="data-table dh-table-tight">
      <thead><tr><th>Run id</th><th>Row ids</th><th>Kept</th><th>Rows</th></tr></thead>
      <tbody>${body}</tbody>
    </table>
    </div>${more}`;
}

// Reads every row and audits it; a failed or denied read shows as a Query error, never as zero duplicates.
async function _dhSurveyKeysRecheck() {
  try {
    const rows = await getSurveyCompletionAuditRows();
    if (wasListDenied('SurveyCompletions')) throw new Error('no access to the SurveyCompletions list');
    _skState = { audit: skAudit(rows), error: '' };
  } catch (e) {
    console.error('Data Health: SurveyCompletions key check failed', e);
    _skState = { audit: null, error: 'Could not read SurveyCompletions (' + e.message + '). Does the CompletionKey column exist?' };
  }
  await renderOsAdminPage('datahealth');
}

async function dhSurveyKeysCheck() {
  const btn = event?.target;   // N-106 pattern: capture before the first await
  setButtonLoading(btn);
  await _dhSurveyKeysRecheck();
}

// The toast after a merge: what was deleted, and any rows left behind (delete them in the Config Panel).
function _dhSurveyMergeToast(r) {
  let msg = 'Merged ' + r.groups + ' groups, deleted ' + r.deleted + ' rows';
  if (r.failed) msg += '. ' + r.failed + ' could not be deleted (' + r.firstError + '). Rows ' + r.leftover.join(', ') + ': delete them in the Config Panel';
  return { msg, type: r.failed ? 'error' : 'success' };
}

async function dhSurveyKeysMerge() {
  const btn = event?.target;   // N-106
  const a = _skState.audit;
  if (!a || !a.groups.length) { toast('Run the check first.', { type: 'error' }); return; }
  const gate = await checkSurveyKeyToolAllowed();
  if (!gate.ok) { toast(gate.reason, { type: 'error' }); return; }
  const plans = a.groups.map(skMergePlan);
  const drop = plans.reduce((t, p) => t + p.deleteIds.length, 0);
  if (!(await confirmModal({
    title: 'Merge SurveyCompletions duplicates?',
    message: 'Keep the lowest-id row in each of the ' + plans.length + ' groups and delete the other '
      + drop + ' rows? This cannot be undone.',
    confirmLabel: 'Merge', danger: true,
  }))) return;
  setButtonLoading(btn);
  const r = await mergeSurveyDuplicateGroups(plans);
  await writeSurveyKeyAudit('merge', { groups: r.groups, deleted: r.deleted, failed: r.failed, leftover: r.leftover, keptIds: plans.map(p => p.keepId) });
  const t = _dhSurveyMergeToast(r);
  toast(t.msg, { type: t.type });
  await _dhSurveyKeysRecheck();
}

async function dhSurveyKeysWrite() {
  const btn = event?.target;   // N-106
  const plan = skBackfillPlan(_skState.audit);
  if (plan.blocked) { toast('Merge the duplicates first.', { type: 'error' }); return; }
  if (!plan.items.length) { toast('Run the check first, or nothing needs a key.', { type: 'error' }); return; }
  const gate = await checkSurveyKeyToolAllowed();
  if (!gate.ok) { toast(gate.reason, { type: 'error' }); return; }
  if (!(await confirmModal({
    title: 'Write CompletionKey values?',
    message: 'Write the CompletionKey onto ' + plan.items.length + ' SurveyCompletions rows? Nothing else on the rows changes.',
    confirmLabel: 'Write keys',
  }))) return;
  setButtonLoading(btn);
  const r = await writeSurveyCompletionKeys(plan.items);
  await writeSurveyKeyAudit('backfill', { planned: plan.items.length, written: r.written, failed: r.failed, aborted: r.aborted });
  let msg = 'Wrote ' + r.written + ' keys';
  if (r.failed) msg += ', ' + r.failed + ' failed: ' + r.firstError;
  if (r.aborted) msg += '. Stopped early';
  toast(msg, { type: r.failed ? 'error' : 'success' });
  await _dhSurveyKeysRecheck();
}

// N-302a / N-302e: delegated actions this file owns (js/actions.js).
// Never register a name twice.
registerActions({
  setOsaSearch,
  setOsaSort,
  renderOsAdminPage,
  showEditAssignment,
  toggleAssignmentActive,
  deleteOsAdminRecord,
  submitAssignment,
  _toggleShowInactiveAssignments,
  uploadLeadershipPhoto,
  submitLeadershipUser,
  setFx,
  submitAnnouncement,
  clearAnnouncement,
  activateGhostUser,
  deactivateGhost,
  restoreFunnelFlag,
  acknowledgeFunnelFlag,
  acknowledgeDiagnosticsGroup,
  dhPurgeDiagnostics,
  dhSurveyKeysCheck,   // N-580 one-off (retire with survey-key-audit.js)
  dhSurveyKeysMerge,
  dhSurveyKeysWrite,
  dhHkCheck,   // N-579 one-off (retire with headcount-key-audit.js)
  dhHkRenumber,
  dhHkWrite,
  runProjectTeamReport,
  downloadProjectTeamCsv,
  runPdpWorkEmailPreview,
  setPdpWorkEmailPick,
  applyPdpWorkEmail,
  runPdpLineManagerPreview,
  setPdpLineManagerPick,
  applyPdpLineManager,
  runPdpAccessCheck,
  applyPdpRepoint,
  seedSlaDefaults,
});