// js/mobile-app.js - Mobile entry point, auth, and navigation controller

let _mobileRole    = null;  // Resolved role for current user
let _mobileUser    = null;  // { email, name }
let _mobileView    = 'home';// Current view
let _mobileHistory = [];    // Simple back-stack (stores view keys)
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

  // Land on the placeholder (N-593 replaces it with Today)
  mobileNav('home', false);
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

// === Navigation ===

// Navigate to a view.
function mobileNav(view, pushHistory = true) {
  if (_mobileSheetOpen) mobileCloseSheet();
  if (pushHistory && _mobileView !== view) {
    _mobileHistory.push(_mobileView);
  }
  _mobileView = view;
  mobileSyncChrome();
  mobileRenderView();
}

function mobileBack() {
  if (_mobileSheetOpen) mobileCloseSheet();
  if (_mobileHistory.length) {
    _mobileView = _mobileHistory.pop();
    mobileSyncChrome();
    mobileRenderView();
  }
}

// === Bottom sheet (N-199) ===
// A single-level modal overlay for short data-entry forms (Add Role, Log
// Activity, Record Placement, Log Rejection) launched from a list or detail
// view. Opening a sheet never touches _mobileView/_mobileHistory and never
// calls mobileSyncChrome() — #m-main is left completely untouched, so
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

// Render the current view.
// One view until N-593; each screen task adds its case here.
function mobileRenderView() {
  mobileRenderPlaceholder(document.getElementById('m-main'));
}

// N-591: what an admin sees until N-593 builds Today.
function mobileRenderPlaceholder(main) {
  mobileSetTitle('Director Mobile');
  main.innerHTML = mobileEmptyState('Today, Risk, Team, Prep and Actions are on the way. Use Newton on desktop for now.');
}

// === Chrome (top bar) ===

// Keep the back button in sync with state: shown whenever there's history.
function mobileSyncChrome() {
  const backBtn = document.getElementById('m-back-btn');
  if (backBtn) backBtn.style.display = _mobileHistory.length ? 'block' : 'none';
}

function mobileSetTitle(title, sub = 'Momentum Global') {
  // N-199: render functions invoked into an open sheet (Add Role, Log
  // Activity, Record Placement, Log Rejection) still call this internally —
  // while a sheet is open it must not touch the topbar behind it, which
  // belongs to the view the sheet is overlaying.
  if (_mobileSheetOpen) return;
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
// Views that support a downward pull to refresh their data, mapped to the
// NAME of the async function that clears the read cache and re-fetches.
// Function names, not references: screen files load after this file, so a
// direct function reference here would throw ReferenceError
// before those functions exist. A view not listed shows no indicator and
// the gesture is a no-op - extending coverage later is a one-line addition.
const MOBILE_PULL_REFRESH = {};   // N-591: empty until a screen registers (N-592+)

const MOBILE_PTR_THRESHOLD = 60; // px pulled before release triggers a refresh
const MOBILE_PTR_MAX       = 90; // px the indicator travels before resisting further pull

let _mPtrListenersAttached = false;
let _mPtrStartY     = 0;
let _mPtrPulling    = false;
let _mPtrRefreshing = false;

// Attach once, from mobileOnSignedIn(). Attaching from mobileRenderView()
// (called on every navigation) would stack a new listener per view change
// and fire one refresh per stacked listener on a single pull - the exact
// double-fetch this ticket exists to prevent. The _mPtrListenersAttached
// guard makes a second call harmless too.
function mobileSetupPullToRefresh() {
  if (_mPtrListenersAttached) return;
  _mPtrListenersAttached = true;

  document.addEventListener('touchstart', (e) => {
    if (_mPtrRefreshing || _mobileSheetOpen) return;
    if (!MOBILE_PULL_REFRESH[_mobileView]) return;
    if (document.scrollingElement.scrollTop > 0) return;
    _mPtrStartY = e.touches[0].clientY;
    _mPtrPulling = true;
  }, { passive: true });

  document.addEventListener('touchmove', (e) => {
    if (!_mPtrPulling) return;
    if (document.scrollingElement.scrollTop > 0) { _mobilePtrReset(); return; }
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
  const fnName = MOBILE_PULL_REFRESH[_mobileView];
  const el = document.getElementById('m-ptr');
  if (!fnName || typeof window[fnName] !== 'function') { _mobilePtrReset(); return; }

  _mPtrRefreshing = true;
  if (el) { el.style.maxHeight = MOBILE_PTR_THRESHOLD + 'px'; el.classList.add('spinning'); }

  // Minimum visible time so a fast response doesn't just flash the spinner.
  const minShow = new Promise(resolve => setTimeout(resolve, 400));
  try {
    await Promise.all([window[fnName](), minShow]);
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
