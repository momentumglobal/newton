// js/mobile-today.js — Director Mobile Today screen (N-593 / MOB-3)
// The DOM side of the briefing. The rules are briefing-logic.js (buildBriefing), the reads api-today.js, the copy and orders
// CONFIG.BRIEFING. This file draws, keeps the visit baseline, and loads the two lazy script bundles. mobile-shell-logic.js already
// names mobileRenderToday / mobileRefreshToday; each fills the container it is handed. The baseline is device-local
// (localStorage, timestamps only) and falls back to an in-page copy when storage is blocked.

let _mTodayRun = 0;        // render token: a paint from an older run is dropped
let _mTodayState = null;   // { container, visit, core, people, goals, actions, signoffs }
let _mTodayMem = null;     // { key, next }: the visit record when storage is blocked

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
  const spec = ['mobileTodayOpen', line.tab];
  const off = line.state === 'pending' ? ' disabled' : '';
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
  const b = buildBriefing({
    today: localDayISO(), baseline: st.visit.baseline, core: st.core, people: st.people, goals: st.goals, actions: st.actions,
    signoffs: st.signoffs, health: false,   // the tap-to-run Data Health row is its own task (spec N-593 Part B)
  });
  st.container.innerHTML = _mTodayHeader(st.visit.baseline) + _mTodayBodyHtml(b);
}

// Injects each script of a bundle in order, skipping any already on the page. Fixed same-origin paths only (script-src 'self').
function _mTodayLoadBundle(files) {
  return files.reduce((chain, src) => chain.then(() => new Promise((resolve, reject) => {
    if (document.querySelector('script[src="' + src + '"]')) { resolve(); return; }
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load ' + src));
    document.head.appendChild(s);
  })), Promise.resolve());
}

async function _mTodayLoadSignoffs(run) {
  let signoffs = null;
  try {
    await _mTodayLoadBundle(CONFIG.BRIEFING.BUNDLES.signoffs);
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

function mobileTodayOpen(tabKey) { mobileNav(tabKey); }

function mobileTodayRetry() { return mobileRenderToday(document.getElementById('m-main')); }

registerActions({ mobileTodayOpen, mobileTodayRetry });
