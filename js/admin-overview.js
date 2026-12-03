// js/admin-overview.js — Admin OS Overview page renderer (N-584 / ADM-2). admin.html only, after os-admin.js.
// Runs every Data Health fetch plus the Access / Homepage / retention reads in parallel (ADM2-D1), fills each
// block as its read settles, and turns the results into flags (admin-overview-logic.js). A flag opens its
// Data Health sub-tab with the panel highlighted (ADM2-D3). No check logic lives here.

let _ovCache = null;   // { at, data } — the last full run; reused for CONFIG.ADMIN_OS.OVERVIEW.CACHE_MS
let _ovRunId = 0;      // a newer run (Refresh, re-entry) stops an older one painting

const _OV_READS = {
  lists:     () => _dhFetchLists(),
  quality:   () => _dhFetchQuality(),
  people:    () => _dhFetchPeople(),
  system:    () => _dhFetchSystem(),
  access:    async () => { const [assignments, leadership] = await Promise.all([getUserAssignments(), getLeadershipAccess()]); return { assignments, leadership }; },
  homepage:  async () => { const [announcement, effect] = await Promise.all([getAnnouncementMessage(), getSeasonalEffect()]); return { announcement, effect }; },
  retention: async () => drSelectPurgeable(await getDiagnosticsRetentionRows(), Date.now(), CONFIG.DIAGNOSTICS.retentionDays),
};

// The page body. The blocks are filled in by _ovRun once the page is on screen.
async function buildOverviewTab() {
  setTimeout(() => _ovRun(false), 0);
  return `<div class="ov-toolbar">
      <span class="admin-faint" id="ov-checked">Checking&hellip;</span>
      <button type="button" class="btn-secondary" id="ov-refresh"${act('ovRefresh')}>Refresh</button>
    </div>
    <div class="dash-panel ov-attention" id="ov-flags">${skeletonPanel(3)}</div>
    <div class="ov-grid">
      <div class="dash-panel ov-block" id="ov-access">${skeletonPanel(3)}</div>
      <div class="dash-panel ov-block" id="ov-lists">${skeletonPanel(4)}</div>
      <div class="dash-panel ov-block" id="ov-quality">${skeletonPanel(4)}</div>
      <div class="dash-panel ov-block" id="ov-system">${skeletonPanel(4)}</div>
    </div>`;
}

async function ovRefresh() { _ovCache = null; await _ovRun(true); }

async function _ovRun(force) {
  const O = CONFIG.ADMIN_OS.OVERVIEW;
  const id = ++_ovRunId;
  if (!force && _ovCache && Date.now() - _ovCache.at < O.CACHE_MS) { _ovPaint(_ovCache.data, true, _ovCache.at); return; }
  const btn = document.getElementById('ov-refresh');
  if (btn) setButtonLoading(btn, 'Checking…');
  const data = {};
  const keys = Object.keys(_OV_READS);
  await Promise.all(keys.map(k => _OV_READS[k]()
    .then(r => { data[k] = Object.assign({}, r, { ok: true }); })
    .catch(e => { console.warn('Overview: ' + k + ' read failed', e); data[k] = { ok: false }; })
    .then(() => { if (id === _ovRunId) _ovPaint(data, Object.keys(data).length === keys.length, Date.now()); })));
  if (id !== _ovRunId) return;
  _ovCache = { at: Date.now(), data };
  const b = document.getElementById('ov-refresh');
  if (b) clearButtonLoading(b);
}

function _ovSet(id, html) {
  const el = document.getElementById(id);
  if (!el) return null;
  el.innerHTML = html;
  return el;
}

function _ovPaint(data, done, at) {
  if (!document.getElementById('ov-flags')) return;   // the admin has moved to another page
  const now = Date.now();
  const k = adminOverviewKpis(data, now);
  const stamp = new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const settled = Object.keys(data).length, total = Object.keys(_OV_READS).length;
  _ovSet('ov-checked', done ? 'Checked at ' + stamp : 'Checking&hellip; (' + settled + ' of ' + total + ')');
  _ovSet('ov-flags', done ? _ovFlagsHtml(adminOverviewFlags(data, now), stamp) : _ovPendingFlagsHtml(data, now));
  if ('access' in data) _ovBlock('ov-access', _ovAccessHtml(k.access));
  if ('lists' in data) _ovBlock('ov-lists', _ovListsHtml(k.lists));
  if (['quality', 'people', 'lists'].every(s => s in data)) _ovBlock('ov-quality', _ovQualityHtml(k.quality));
  if (['system', 'homepage', 'retention'].every(s => s in data)) _ovBlock('ov-system', _ovSystemHtml(k.system, k.homepage));
  lucide.createIcons();
}

function _ovBlock(id, html) {
  const el = document.getElementById(id);
  if (!el || el._ovHtml === html) return;   // unchanged since the last paint: no re-render, no re-animation
  el._ovHtml = html;
  el.innerHTML = html;
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) el.querySelectorAll('.kpi-value').forEach(animateCountUp);
}

// ── Needs attention ──────────────────────────────────────────────────
function _ovFlagRowHtml(f) {
  return `<li><button type="button" class="ov-flag ov-flag--${escAttr(f.severity)}"${act('ovOpenFlag', f.sub, f.panel)}>
      <span class="ov-flag-count">${f.count.toLocaleString('en-GB')}</span>
      <span class="ov-flag-text"><span class="ov-flag-label">${escHtml(f.label)}</span>${f.detail ? `<span class="ov-flag-detail">${escHtml(f.detail)}</span>` : ''}</span>
      <span class="ov-flag-go" aria-hidden="true">Open &rarr;</span>
    </button></li>`;
}

function _ovFlagsHtml(flags, stamp) {
  if (!flags.length) {
    return `<h3 class="panel-title">Needs attention</h3>
      <div class="ov-clear"><i data-lucide="check-circle"></i> All clear &mdash; every check ran and nothing needs you. Checked at ${escHtml(stamp)}.</div>`;
  }
  const n = s => flags.filter(f => f.severity === s).length;
  return `<h3 class="panel-title">Needs attention <span class="ov-flag-summary">${n('red')} red &middot; ${n('amber')} amber &middot; ${n('info')} info</span></h3>
    <ul class="ov-flag-list">${flags.map(_ovFlagRowHtml).join('')}</ul>`;
}

// While reads are still out, show what has been found so far; never "All clear" before every check has run.
function _ovPendingFlagsHtml(data, now) {
  // Reads still out are missing slots, which adminOverviewFlags counts as failed: leave those for the final paint.
  const partial = adminOverviewFlags(data, now).filter(f => f.key !== 'checkFailed');
  return `<h3 class="panel-title">Needs attention</h3>
    ${partial.length ? `<ul class="ov-flag-list">${partial.map(_ovFlagRowHtml).join('')}</ul>` : ''}
    <p class="admin-faint">Running the Data Health checks&hellip;</p>`;
}

// Flag click: open the Data Health sub-tab and highlight the panel (os-admin.js consumes _adminHighlightPanel).
function ovOpenFlag(sub, panel) {
  _adminHighlightPanel = panel || '';
  switchTab(sub);
}

// ── Blocks ───────────────────────────────────────────────────────────
function _ovHead(title, page) {
  return `<div class="ov-block-head"><h3 class="panel-title">${escHtml(title)}</h3>
    <button type="button" class="ov-open"${act('switchTab', page)}>Open &rarr;</button></div>`;
}
function _ovFailed(title, page) {
  return _ovHead(title, page) + '<p><span class="dh-badge dh-badge-danger">Check failed</span> <span class="dh-muted">Open the page to see the error.</span></p>';
}
function _ovKpi(value, label, sub) {
  return `<div class="kpi-card"><div class="kpi-value">${value}</div><div class="kpi-label">${escHtml(label)}</div>${sub ? `<div class="kpi-sub">${sub}</div>` : ''}</div>`;
}

function _ovAccessHtml(a) {
  if (!a) return _ovFailed('Access', 'access');
  const roles = Object.keys(a.byRole).sort((x, y) => a.byRole[y] - a.byRole[x])
    .map(r => `<li><span>${escHtml(CONFIG.ROLE_LABELS[r] || r || 'No role')}</span><span>${a.byRole[r]}</span></li>`).join('');
  return _ovHead('Access', 'access') + `<div class="kpi-strip ov-kpis">
      ${_ovKpi(a.active, 'Active users', a.inactive + ' inactive')}
      ${_ovKpi(a.leadership, 'Leadership access', '')}
    </div>
    <ul class="ov-breakdown">${roles}</ul>`;
}

function _ovListsHtml(l) {
  if (!l) return _ovFailed('List capacity', 'dh-lists');
  const O = CONFIG.ADMIN_OS.OVERVIEW;
  const warn = CONFIG.LIST_ROW_COUNT_WARNING_THRESHOLD;
  const bars = l.top.map(c => {
    const state = c.count >= O.LIST_HARD_LIMIT ? 'danger' : c.count >= warn ? 'warn' : 'ok';
    const pct = Math.min(100, Math.round(100 * c.count / O.LIST_HARD_LIMIT));
    return `<li class="ov-bar ov-bar--${state}">
        <span class="ov-bar-name">${escHtml(c.list)}</span>
        <progress class="ov-bar-track" max="100" value="${pct}" aria-label="${escAttr(c.list)}: ${escAttr(c.count + ' of ' + O.LIST_HARD_LIMIT)} rows"></progress>
        <span class="ov-bar-val">${c.count.toLocaleString('en-GB')}</span>
      </li>`;
  }).join('');
  const nearest = l.nearest
    ? `Nearest: <strong>${escHtml(l.nearest.list)}</strong> reaches ${warn.toLocaleString('en-GB')} rows in ~${l.nearest.forecast.months} months.`
    : 'No list is forecast to reach the warning threshold.';
  return _ovHead('List capacity', 'dh-lists') + `<p class="dh-muted">${l.watched} lists watched &middot; limit ${O.LIST_HARD_LIMIT.toLocaleString('en-GB')} &middot; Amber at ${warn.toLocaleString('en-GB')}</p>
    <ul class="ov-bars">${bars}</ul>
    <p class="ov-foot">${nearest}</p>`;
}

function _ovQualityHtml(q) {
  if (!q) return _ovFailed('Data quality', 'dh-quality');
  const chip = c => c.n === null ? `<li class="ov-chip ov-chip--fail">${escHtml(c.name)}: not run</li>`
    : `<li class="ov-chip ov-chip--${c.n ? 'warn' : 'ok'}">${escHtml(c.name)}${c.n ? ': ' + c.n : ''}</li>`;
  return _ovHead('Data quality', 'dh-quality') + `<div class="kpi-strip ov-kpis">
      ${_ovKpi(q.clean, 'Checks clean', 'of ' + q.chips.length)}
      ${_ovKpi(q.anomalies === null ? '—' : q.anomalies, 'Open anomalies', '')}
    </div>
    <ul class="ov-chips">${q.chips.map(chip).join('')}</ul>`;
}

function _ovSystemHtml(s, h) {
  const sys = s ? `<div class="kpi-strip ov-kpis">
      ${_ovKpi(s.pct429 === null ? '—' : s.pct429.toFixed(1), 'Sessions throttled %', '')}
      ${_ovKpi(s.recentErrors, 'Error groups', 'last ' + CONFIG.ADMIN_OS.OVERVIEW.ERROR_RECENT_DAYS + ' days')}
      ${_ovKpi(s.diagRows === null ? '—' : s.diagRows, 'Diagnostics rows', s.purgeable ? s.purgeable + ' ready to purge' : '')}
    </div>` : '<p><span class="dh-badge dh-badge-danger">Check failed</span></p>';
  const home = h ? `<dl class="ov-home">
      <dt>Announcement</dt><dd>${h.announcement ? escHtml(h.announcement) : '<span class="dh-muted">None</span>'}</dd>
      <dt>Seasonal effect</dt><dd>${h.effect === 'none' ? '<span class="dh-muted">Off</span>' : escHtml(h.effect)}</dd>
    </dl>` : '<p><span class="dh-badge dh-badge-danger">Homepage read failed</span></p>';
  return _ovHead('System & Homepage', 'dh-system') + sys
    + `<div class="ov-block-head"><h4>Homepage</h4><button type="button" class="ov-open"${act('switchTab', 'homepage')}>Open &rarr;</button></div>` + home;
}

registerActions({ ovRefresh, ovOpenFlag });
