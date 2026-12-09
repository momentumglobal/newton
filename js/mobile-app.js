// js/mobile-app.js - Mobile entry point, auth, and navigation controller

let _mobileRole    = null;  // Resolved role for current user
let _mobileUser    = null;  // { email, name }
let _mobileTab     = 'today'; // Active tab: a MOBILE_SCREENS key (N-592)
let _mobileDetail  = [];      // Drill-down stack for the active tab: { title, fn, args } (N-592)
let _mobileLayout  = 'single';// 'single' | 'two-pane', from mobileLayoutFor(innerWidth) (N-592)
let _mobileSheetOpen = false; // N-199: true while the bottom sheet is open
let _mToastTimer = null; // N-218d: tracks the active auto-dismiss timer so a
                          // second toast (e.g. an error/Retry toast right
                          // after a success toast) doesn't get hidden early
                          // by the first one's timeout

async function mobileInit() {
  document.getElementById('login-screen').style.display = 'flex';
  document.getElementById('app-shell').style.display    = 'none';

  try {
    // Always process a pending redirect response FIRST (auth.js authReady(),
    // N-290). After a fresh login this returns the auth result; on a normal
    // load it returns null.
    const redirectResponse = await authReady();

    // Resolve the active account (from the redirect response, or the cache).
    const account =
      (redirectResponse && redirectResponse.account) ||
      msalInstance.getAllAccounts()[0];

    if (!account) {
      // Not signed in - leave the login screen showing.
      return;
    }

    // Persist the display name straight from the MSAL account. Identity (the
    // email) is read from MSAL by getCurrentUser() — never stored (N-282).
    if (account.name)     localStorage.setItem('userName',  account.name);

    // N-290: no separate token warm-up. The first Graph call gets its token
    // through getToken() in auth.js.
    await mobileOnSignedIn();
  } catch (e) {
    console.warn('Mobile auth:', e && e.message);
  }
}

async function mobileOnSignedIn() {
  const user = getCurrentUser();
  if (!user || !user.email) return;
  _mobileUser = user;
  _mobileRole = await getEffectiveRole(user.email);

  // N-591 (MOB-D1): mobile is for the Admin role only. The newton_mobile flag
  // (set by mobile-flag.js for any visitor) is cleared so the desktop pages
  // stop sending this device back here.
  if (_mobileRole !== 'admin') {
    try { localStorage.removeItem('newton_mobile'); } catch (e) { /* storage blocked */ }
    document.getElementById('login-screen').style.display = 'flex';
    document.getElementById('login-screen').innerHTML = `
      <div class="m-login-card" style="position:relative;z-index:2">
        <h1>Admin only</h1>
        <p>Newton mobile is for the Admin team. Please use Newton on desktop.</p>
        <button class="btn-signin"${act('mobileForceDesktop')}>Open Newton on desktop</button>
        <button class="btn-signin"${act('mobileSignOut')}>Sign out</button>
      </div>`;
    return;
  }

  document.getElementById('login-screen').style.display = 'none';
  document.getElementById('app-shell').style.display    = 'flex';

  // N-200: arm the pull-to-refresh gesture once per sign-in, before landing
  // on any view.
  mobileSetupPullToRefresh();

  // N-592: re-render when the foldable folds or unfolds, then land on Today.
  mobileSetupLayoutWatch();
  mobileRenderShell();

  // N-599: back from the one Teams consent redirect, reopen the nudge preview the user was on (never sends by itself).
  if (typeof mobileNudgeResume === 'function') mobileNudgeResume();
}

// signIn() comes from auth.js (N-290: the duplicate here was removed).
// Sign-out stays mobile-specific and is a separate function from auth.js's
// signOut() (N-344): it keeps localStorage, so the newton_mobile flag and
// theme survive a sign-out.
function mobileSignOut() {
  sessionStorage.clear();
  markSignedOut();
  msalInstance.logoutRedirect();
}

// === Navigation (N-592) ===
// State is { _mobileTab, _mobileDetail }. Per-tab history: tapping a tab opens its root
// and clears the drill-down stack; Back only walks within a tab.

// Open a tab (registered action: act('mobileNav', key)). Unknown key falls back to Today.
function mobileNav(tabKey) {
  if (_mobileSheetOpen) mobileCloseSheet();
  _mobileTab    = mobileScreenFor(tabKey) ? tabKey : 'today';
  _mobileDetail = [];
  mobileRenderShell();
}

// Drill into an item. fn(container, ...args) must fill the container it is handed (never
// getElementById('m-main')): the same renderer runs in the single column and in the
// detail pane. Called by screen code, not through data-act.
function mobileOpenDetail(title, fn, ...args) {
  if (_mobileSheetOpen) mobileCloseSheet();
  _mobileDetail = mobileDetailPush(_mobileDetail, { title, fn, args });
  mobileRenderShell();
}

function mobileBack() {
  if (_mobileSheetOpen) mobileCloseSheet();
  if (!_mobileDetail.length) return;
  _mobileDetail = mobileDetailPop(_mobileDetail);
  mobileRenderShell();
}

// === Bottom sheet (N-199) ===
// A single-level modal overlay for short data-entry forms (Add Role, Log
// Activity, Record Placement, Log Rejection) launched from a list or detail
// view. Opening a sheet never touches _mobileTab/_mobileDetail and never
// calls mobileRenderShell() — #m-main is left completely untouched, so
// whatever is showing behind the sheet (its scroll position and any
// already-loaded data) survives the sheet opening and closing unchanged.
// Dismiss is via the sheet's own close (X) button only — the scrim behind
// it does not dismiss on tap, so a stray tap outside a partially-filled
// form can't lose typed input.
function mobileOpenSheet(title, renderFn, ...args) {
  _mobileSheetOpen = true;
  document.getElementById('m-sheet-title').textContent = title;
  document.getElementById('m-sheet-body').innerHTML = '';
  document.getElementById('m-sheet-scrim').classList.add('open');
  document.getElementById('m-sheet').classList.add('open');
  renderFn(document.getElementById('m-sheet-body'), ...args);
}

function mobileCloseSheet() {
  _mobileSheetOpen = false;
  document.getElementById('m-sheet-scrim').classList.remove('open');
  document.getElementById('m-sheet').classList.remove('open');
  document.getElementById('m-sheet-body').innerHTML = '';
}

// === Shell render (N-592) ===

// Re-render the whole shell from state: layout class, both navs, list pane, detail pane,
// top bar. Safe to call repeatedly; screens re-read from the read cache.
function mobileRenderShell() {
  _mobileLayout = mobileLayoutFor(window.innerWidth);
  const two    = _mobileLayout === 'two-pane';
  const screen = mobileScreenFor(_mobileTab) || MOBILE_SCREENS[0];
  const top    = _mobileDetail.length ? _mobileDetail[_mobileDetail.length - 1] : null;

  document.getElementById('app-shell').classList.toggle('m-two-pane', two);
  document.getElementById('m-bottom-nav').innerHTML = mobileNavButtonsHtml('m-nav-item');
  document.getElementById('m-rail').innerHTML       = mobileNavButtonsHtml('m-rail-item');

  const main   = document.getElementById('m-main');
  const detail = document.getElementById('m-detail');
  if (two) {
    mobileRenderTab(main, screen);
    if (top) mobileRenderDetail(detail, top);
    else detail.innerHTML = '<div class="m-detail-empty">' + mobileEmptyState('Select an item to see details.') + '</div>';
  } else {
    detail.innerHTML = '';
    if (top) mobileRenderDetail(main, top);
    else mobileRenderTab(main, screen);
  }

  // The shell owns the top bar: tab label (or the open detail's title on the single column).
  const singleDetail = !two && !!top;
  document.getElementById('m-topbar-title').textContent = singleDetail ? top.title : screen.label;
  document.getElementById('m-topbar-sub').textContent   = 'Momentum Global';
  document.getElementById('m-back-btn').style.display   = singleDetail ? 'block' : 'none';
}

// Nav buttons for the bottom bar and the rail (same registry, different class).
function mobileNavButtonsHtml(cls) {
  return MOBILE_SCREENS.map(s => {
    const on = s.key === _mobileTab;
    return `<button class="${cls}${on ? ' active' : ''}"${act('mobileNav', s.key)}${on ? ' aria-current="page"' : ''}>` +
      `<svg viewBox="0 0 24 24" aria-hidden="true">${s.icon}</svg><span>${escHtml(s.label)}</span></button>`;
  }).join('');
}

// A tab's list screen: its renderer when the screen task has shipped, else a placeholder.
function mobileRenderTab(container, screen) {
  const fn = window[screen.render];
  if (typeof fn === 'function') mobileRunRenderer(container, fn, []);
  else container.innerHTML = mobileEmptyState(mobileComingSoonText(screen));
}

function mobileRenderDetail(container, entry) {
  mobileRunRenderer(container, entry.fn, entry.args);
}

function mobileRunRenderer(container, fn, args) {
  try {
    fn(container, ...args);
  } catch (e) {
    console.warn('Mobile screen failed:', e && e.message);
    mobileToast('Could not open this screen');
  }
}

// First-paint loader for screens (skeleton shimmer, N-192): screens use this instead of
// hand-written loading text.
function mobileSkeletonBlock() {
  return skeletonList(6);
}

// Injects each script of a lazy bundle in order, skipping any already on the page (N-593, moved here from mobile-today.js in N-594 so
// every screen shares one loader). `files` come from a CONFIG bundle list (CONFIG.BRIEFING.BUNDLES, CONFIG.RISK.BUNDLES): fixed
// same-origin paths only (script-src 'self'), never built from data. Rejects if a file fails to load.
function mobileLoadBundle(files) {
  return files.reduce((chain, src) => chain.then(() => new Promise((resolve, reject) => {
    if (document.querySelector('script[src="' + src + '"]')) { resolve(); return; }
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load ' + src));
    document.head.appendChild(s);
  })), Promise.resolve());
}

// Foldable fold/unfold: re-render only when the layout actually changes. Attached once.
let _mLayoutWatchAttached = false;
let _mLayoutTimer = null;
function mobileSetupLayoutWatch() {
  if (_mLayoutWatchAttached) return;
  _mLayoutWatchAttached = true;
  window.addEventListener('resize', () => {
    clearTimeout(_mLayoutTimer);
    _mLayoutTimer = setTimeout(() => {
      if (mobileLayoutFor(window.innerWidth) !== _mobileLayout) mobileRenderShell();
    }, 150);
  });
}

// === Chrome (top bar) ===

function mobileSetTitle(title, sub = 'Momentum Global') {
  // N-199: render functions invoked into an open sheet (Add Role, Log
  // Activity, Record Placement, Log Rejection) still call this internally —
  // while a sheet is open it must not touch the topbar behind it, which
  // belongs to the view the sheet is overlaying.
  if (_mobileSheetOpen) return;
  if (_mobileLayout === 'two-pane') return; // N-592: the shell owns the title in two-pane
  document.getElementById('m-topbar-title').textContent = title;
  document.getElementById('m-topbar-sub').textContent   = sub;
}

function mobileForceDesktop() {
  sessionStorage.setItem('newton_force_desktop', '1');
  try { localStorage.removeItem('newton_mobile'); } catch (e) {}
  window.location.href = 'reporting.html';
}

// === Toast ===

// N-218d: msg-only calls behave exactly as before. An optional
// { type: 'error', action: { label, onClick } } shows a longer-lived toast
// with a tappable action button -- the mobile equivalent of desktop
// toast()'s Retry affordance, used as optimisticWrite()'s toastFn on
// mobile (utils.js/style.css's own toast isn't usable here: mobile.html
// doesn't link css/style.css).
function mobileToast(msg, { type = 'info', action = null } = {}) {
  const toast = document.getElementById('m-toast');
  toast.className = 'm-toast' + (type === 'error' ? ' m-toast--error' : '');
  toast.innerHTML = '';

  const msgEl = document.createElement('span');
  msgEl.className = 'm-toast-message';
  msgEl.textContent = msg;
  toast.appendChild(msgEl);

  if (action) {
    const actionBtn = document.createElement('button');
    actionBtn.type = 'button';
    actionBtn.className = 'm-toast-action';
    actionBtn.textContent = action.label;
    actionBtn.addEventListener('click', () => {
      toast.classList.remove('show');
      action.onClick();
    });
    toast.appendChild(actionBtn);
  }

  toast.classList.add('show');
  clearTimeout(_mToastTimer);
  _mToastTimer = setTimeout(() => toast.classList.remove('show'), action ? 6000 : 2500);
}

// === Page error (N-171 / F-9b) ===
// Mobile's page-level failure state — mirrors utils.js's pageErrorBlock()
// but built with mobile.html's own markup (no lucide icon library loaded
// here). retryAct is an act() argument list, [spec, ...args] (N-302f), as in
// pageErrorBlock(): ['mobileRetryRoleDetail'] or
// ['mobileRetryActivityForm', rolePreselected]. Every mobile render function
// takes its container as a parameter, so the caller names a small registered
// mobileRetry* action in the file that owns the render function, and that
// action re-fetches the container by id (`document.getElementById('m-main')`);
// the caller's local `main` variable is gone by the time Retry is tapped.
function mobilePageError(message, retryAct) {
  return `<div class="m-empty m-empty--error">
    <div>${escHtml(message)}</div>
    <button class="m-btn-secondary m-empty-retry"${act(...retryAct)}>Retry</button>
  </div>`;
}

// === Empty state (N-418 / VF-7) ===
// Page- or panel-level "nothing here": icon + message, no buttons. Mirrors
// emptyStateBlock() in ui-kit.js, but mobile.html loads no lucide, so the two
// icons it needs are inline SVG (Lucide paths, as the bottom nav does).
// `message` is plain text and is escaped here. compact = for a panel inside a page.
const MOBILE_EMPTY_ICONS = {
  inbox:  '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
};
function mobileEmptyState(message, { icon = 'inbox', compact = false } = {}) {
  const paths = MOBILE_EMPTY_ICONS[icon] || MOBILE_EMPTY_ICONS.inbox;
  return `<div class="m-empty-state${compact ? ' m-empty-state--compact' : ''}">
    <svg class="m-empty-state__icon" viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>
    <p class="m-empty-state__msg">${escHtml(message)}</p>
  </div>`;
}

// === Pull-to-refresh (N-200) ===
// Each tab's refresh function is named in MOBILE_SCREENS (mobile-shell-logic.js): an async
// function that clears the read cache and repaints the list into the container it is given.
// Names, not references: screen files load after this file. A tab with no such function
// shows no indicator and the gesture is a no-op. In the single column with a detail open
// there is nothing to refresh.
function mobileRefreshName() {
  if (_mobileLayout === 'single' && _mobileDetail.length) return null;
  const screen = mobileScreenFor(_mobileTab);
  return screen && typeof window[screen.refresh] === 'function' ? screen.refresh : null;
}

// The element whose scroll position decides whether a pull may start: the list pane when
// the panes scroll internally (two-pane), else the document.
function mobileScrollEl() {
  return _mobileLayout === 'two-pane' ? document.getElementById('m-main') : document.scrollingElement;
}

const MOBILE_PTR_THRESHOLD = 60; // px pulled before release triggers a refresh
const MOBILE_PTR_MAX       = 90; // px the indicator travels before resisting further pull

let _mPtrListenersAttached = false;
let _mPtrStartY     = 0;
let _mPtrPulling    = false;
let _mPtrRefreshing = false;

// Attach once, from mobileOnSignedIn(). Attaching from mobileRenderShell()
// (called on every navigation) would stack a new listener per view change
// and fire one refresh per stacked listener on a single pull - the exact
// double-fetch this ticket exists to prevent. The _mPtrListenersAttached
// guard makes a second call harmless too.
function mobileSetupPullToRefresh() {
  if (_mPtrListenersAttached) return;
  _mPtrListenersAttached = true;

  document.addEventListener('touchstart', (e) => {
    if (_mPtrRefreshing || _mobileSheetOpen) return;
    if (!mobileRefreshName()) return;
    if (_mobileLayout === 'two-pane' && !(e.target.closest && e.target.closest('#m-main'))) return;
    if (mobileScrollEl().scrollTop > 0) return;
    _mPtrStartY = e.touches[0].clientY;
    _mPtrPulling = true;
  }, { passive: true });

  document.addEventListener('touchmove', (e) => {
    if (!_mPtrPulling) return;
    if (mobileScrollEl().scrollTop > 0) { _mobilePtrReset(); return; }
    const dy = e.touches[0].clientY - _mPtrStartY;
    if (dy <= 0) { _mobilePtrReset(); return; }
    _mobilePtrShow(Math.min(dy, MOBILE_PTR_MAX));
  }, { passive: true });

  document.addEventListener('touchend', () => {
    if (!_mPtrPulling) return;
    const el = document.getElementById('m-ptr');
    const pulled = el ? parseFloat(el.dataset.pull || '0') : 0;
    _mPtrPulling = false;
    if (pulled >= MOBILE_PTR_THRESHOLD) _mobilePtrRun();
    else _mobilePtrReset();
  }, { passive: true });
}

function _mobilePtrShow(pull) {
  const el = document.getElementById('m-ptr');
  if (!el) return;
  el.dataset.pull = pull;
  el.style.maxHeight = pull + 'px';
  el.classList.add('visible');
  el.classList.toggle('ready', pull >= MOBILE_PTR_THRESHOLD);
}

function _mobilePtrReset() {
  _mPtrPulling = false;
  const el = document.getElementById('m-ptr');
  if (!el) return;
  el.style.maxHeight = '';
  el.classList.remove('visible', 'ready', 'spinning');
  delete el.dataset.pull;
}

async function _mobilePtrRun() {
  const fnName = mobileRefreshName();
  const el = document.getElementById('m-ptr');
  if (!fnName) { _mobilePtrReset(); return; }

  _mPtrRefreshing = true;
  if (el) { el.style.maxHeight = MOBILE_PTR_THRESHOLD + 'px'; el.classList.add('spinning'); }

  // Minimum visible time so a fast response doesn't just flash the spinner.
  const minShow = new Promise(resolve => setTimeout(resolve, 400));
  try {
    await Promise.all([window[fnName](document.getElementById('m-main')), minShow]);
  } catch (e) {
    // N-200 QA fix: the finally block below already resets the indicator so
    // it never sticks, but that alone left a failed pull looking identical
    // to a successful one - console.warn is invisible on a phone. mobileToast
    // is this file's existing transient-feedback helper (see === Toast ===),
    // and this is the one call site every refresh function is awaited from,
    // so one line here covers them all.
    console.warn('Pull-to-refresh failed:', e && e.message);
    mobileToast('Refresh failed — check your connection');
  } finally {
    _mPtrRefreshing = false;
    _mobilePtrReset();
  }
}

// === Delegated actions (N-302f, SEC-12b) ===
// What mobile.html and the mobile templates call through act()/actOn() that
// this file defines.
registerActions({
  mobileSignOut,
  mobileBack,
  mobileForceDesktop,
  mobileCloseSheet,
  mobileNav,
});

// === Boot ===

document.addEventListener('DOMContentLoaded', mobileInit);
