// js/mobile-today.js — Director Mobile Today screen (N-593 / MOB-3)
// The DOM side of the briefing. The rules are briefing-logic.js (buildBriefing), the reads api-today.js, the copy and orders
// CONFIG.BRIEFING. This file draws, keeps the visit baseline, and asks mobileLoadBundle (mobile-app.js) for the lazy sign-off bundle. mobile-shell-logic.js already
// names mobileRenderToday / mobileRefreshToday; each fills the container it is handed. The baseline is device-local
// (localStorage, timestamps only) and falls back to an in-page copy when storage is blocked.

let _mTodayRun = 0;        // render token: a paint from an older run is dropped
let _mTodayState = null;   // { container, visit, core, people, goals, actions, signoffs }
let _mTodayMem = null;     // { key, next }: the visit record when storage is blocked
let _mTodayBundle = null;  // N-608: the in-flight / settled sign-off bundle load; the Data Health run waits for it (shared files, one insert each)
let _mTodayHealth = null;  // N-608: the Data Health row, { state, flags, caption }; page session only, a refresh keeps it and never re-runs it

const _MTODAY_DOT = { danger: 'red', warn: 'amber', info: 'grey', ok: 'green' };

function _mTodayKey() {
  return CONFIG.BRIEFING.BASELINE.STORAGE_PREFIX + String(getCurrentUser().email || '').toLowerCase();
}

// The visit for this render. A new visit starts after VISIT_GAP_MINUTES without a render; inside one the baseline is held
// (briefingNextVisit), so a fold, a pull-to-refresh or a reopened tab never moves it. Every render records itself.
function _mTodayVisit() {
  const key = _mTodayKey();
  let stored = _mTodayMem && _mTodayMem.key === key ? _mTodayMem.next : null;
  try {
    const raw = localStorage.getItem(key);
    if (raw) stored = JSON.parse(raw);
  } catch (e) { /* blocked or unreadable: the in-page copy, else the fallback window */ }
  const visit = briefingNextVisit({ stored, nowMs: Date.now() });
  _mTodayMem = { key, next: visit.next };
  try { localStorage.setItem(key, JSON.stringify(visit.next)); } catch (e) { /* blocked: nothing to do */ }
  return visit;
}

// 'Tue 8 Dec, 17:42' for an instant (device time zone).
function _mTodayWhen(iso) {
  return new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function _mTodayHeader(baseline) {
  const T = CONFIG.BRIEFING.TEXT;
  const text = baseline && baseline.kind === 'visit' ? T.visitCaption + ' · ' + _mTodayWhen(baseline.instant) : T.fallbackCaption;
  return `<div class="m-today-asof">${escHtml(text)}</div>`;
}

// One line: a tappable row. Meaning is in the words; the dot only repeats it.
function _mTodayLineHtml(line) {
  const T = CONFIG.BRIEFING.TEXT;
  const dot = _MTODAY_DOT[line.severity] || 'grey';
  const quiet = line.state === 'pending' || line.state === 'unavailable' || line.state === 'idle';
  let body = escHtml(line.text);
  if (line.state === 'pending') body = escHtml(line.label + ' · ' + T.pending);
  const sub = line.caption ? `<span class="m-today-caption">${escHtml(line.caption)}</span>` : '';
  // N-594: a line with a `focus` lands on that section of its tab; a single-project line opens that project.
  const one = line.detail && line.detail.ids && line.detail.ids.length === 1 ? String(line.detail.ids[0]) : '';
  const health = line.key === 'dataHealth';   // N-608: the one row that runs a check instead of opening a tab
  const spec = health ? ['mobileTodayHealth'] : (line.focus ? ['mobileTodayOpen', line.tab, line.focus, one] : ['mobileTodayOpen', line.tab]);
  const off = line.state === 'pending' || (health && line.state === 'running') ? ' disabled' : '';
  return `<button class="m-today-line${quiet ? ' m-today-line--quiet' : ''}"${act(...spec)}${off}>` +
    `<span class="m-an-dot m-an-dot--${dot}" aria-hidden="true"></span>` +
    `<span class="m-today-text">${body}${sub}</span>` +
    `<svg class="m-today-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></button>`;
}

function _mTodayBodyHtml(b) {
  const T = CONFIG.BRIEFING.TEXT;
  let html = b.groups.map(g =>
    `<div class="m-section-header">${escHtml(g.label)}</div>` + g.lines.map(_mTodayLineHtml).join('')).join('');
  if (b.clear.length) {
    const all = !b.groups.length && b.clear.length === CONFIG.BRIEFING.LINES.filter(l => l.key !== 'dataHealth').length;
    html += `<p class="m-today-clear">${escHtml(all ? T.clearAll : T.clearHead + ': ' + b.clear.join(', '))}</p>`;
  }
  return html;
}

function _mTodayPaint() {
  const st = _mTodayState;
  if (!st || !st.container.isConnected) return;
  if (typeof _mobileTab === 'string' && _mobileTab !== 'today') return;   // N-608: a slow check must not paint over another tab (m-main is shared)
  const b = buildBriefing({
    today: localDayISO(), baseline: st.visit.baseline, core: st.core, people: st.people, goals: st.goals, actions: st.actions,
    signoffs: st.signoffs, health: _mTodayHealth,   // idle until the viewer asks (N-608)
  });
  st.container.innerHTML = _mTodayHeader(st.visit.baseline) + _mTodayBodyHtml(b);
}

async function _mTodayLoadSignoffs(run) {
  let signoffs = null;
  try {
    _mTodayBundle = mobileLoadBundle(CONFIG.BRIEFING.BUNDLES.signoffs);
    await _mTodayBundle;
    signoffs = await getTodaySignoffs();
  } catch (e) {
    console.warn('Today: sign-offs unavailable', e && e.message);
  }
  if (run !== _mTodayRun || !_mTodayState) return;
  _mTodayState.signoffs = signoffs;
  _mTodayPaint();
}

async function mobileRenderToday(container) {
  const run = ++_mTodayRun;
  const visit = _mTodayVisit();
  container.innerHTML = _mTodayHeader(visit.baseline) + mobileSkeletonBlock();
  const reads = getTodayReads(getCurrentUser().email);
  const [core, people, goals, actions] = await Promise.all([reads.core, reads.people, reads.goals, reads.actions]);
  if (run !== _mTodayRun || !container.isConnected) return;
  if (core === null && people === null && goals === null && actions === null) {
    _mTodayState = null;
    container.innerHTML = _mTodayHeader(visit.baseline) + mobilePageError('Could not load the briefing.', ['mobileTodayRetry']);
    return;
  }
  _mTodayState = { container, visit, core, people, goals, actions, signoffs: undefined };
  _mTodayPaint();
  _mTodayLoadSignoffs(run);
}

// Pull-to-refresh: re-read, repaint, same baseline (the visit is held).
async function mobileRefreshToday(container) {
  dropTodayCaches();
  return mobileRenderToday(container);
}

// The Data Health row (N-608): load the `health` bundle, run the Overview's reads read-only, show the counts and the time.
// A tap while it runs is ignored; a tap after a result or a failure runs it again. The result survives a pull-to-refresh.
async function mobileTodayHealth() {
  if (_mTodayHealth && _mTodayHealth.state === 'running') return;
  _mTodayHealth = { state: 'running' };
  _mTodayPaint();
  try {
    // The Overview's reads use the PDP / onboarding / project-team files the sign-off bundle loads. Wait for that load instead of
    // listing the shared files again (two loaders would insert the same script twice); a failed sign-off load is that line's problem.
    if (_mTodayBundle) await _mTodayBundle.catch(() => {});
    await mobileLoadBundle(CONFIG.BRIEFING.BUNDLES.health);
    const { flags } = await getTodayHealth();
    const time = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    _mTodayHealth = { state: 'done', flags, caption: CONFIG.BRIEFING.TEXT.healthChecked.replace('{time}', time) };
  } catch (e) {
    console.warn('Today: Data Health check failed', e && e.message);
    _mTodayHealth = { state: 'failed' };
  }
  _mTodayPaint();
}

// A tap on a line. Cancels any paint still in flight for Today (the sign-off bundle can land after the tap and would otherwise
// repaint Today over the tab just opened). Risk takes the optional section / project (N-594); every other tab opens at its root.
function mobileTodayOpen(tabKey, focus, id) {
  _mTodayRun++;
  if (tabKey === 'risk' && typeof mobileRiskOpen === 'function') { mobileRiskOpen(focus || '', id || ''); return; }
  mobileNav(tabKey);
}

function mobileTodayRetry() { return mobileRenderToday(document.getElementById('m-main')); }

registerActions({ mobileTodayOpen, mobileTodayRetry, mobileTodayHealth });
