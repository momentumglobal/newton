// js/nudge-auth.js — the "Newton Nudge Sender" sign-in (N-599 / MOB-9)
// A SECOND MSAL instance, for a SECOND Entra app (CONFIG.NUDGE.SEND.CLIENT_ID) that holds only the two delegated chat scopes
// (CONFIG.NUDGE.SEND.SCOPES). Why a separate app: Entra puts every consented scope of an app in that app's tokens (see the N-291 note in
// auth.js), so adding the chat scopes to the Newton app would put them in Newton tokens on every page. Here only this file asks for them,
// only for the send path on mobile.html, and Newton's own loginRequest is untouched.
//   nudgeAuthToken(email)   an access token for the two chat calls, or throws { needsConnect } / { mismatch }. Silent only: cached
//                           account first, then ssoSilent through the redirect bridge. It never starts a redirect by itself.
//   nudgeAuthConnect(email) the one redirect to Microsoft (consent the first time, no prompt after), back to nudge-return.html.
//   nudgeAuthReturn()       run by nudge-return.html: finishes that redirect, then the page goes back to mobile.html.
// The token lives in the instance's sessionStorage cache (gone with the tab; auth.js signOut / mobileSignOut clear sessionStorage) and is
// never logged, stored elsewhere or sent anywhere but graph.microsoft.com (api-nudge.js). Loaded on mobile.html and nudge-return.html
// only. Nothing runs at load: the instance is created on first use. Needs CONFIG (config.js, nudge-config.js) and the vendored msal.

let _nudgeMsalInstance = null;

function _nudgeAuthApp() {
  if (!_nudgeMsalInstance) {
    const S = CONFIG.NUDGE.SEND;
    _nudgeMsalInstance = new msal.PublicClientApplication({
      auth: { clientId: S.CLIENT_ID, authority: CONFIG.AUTHORITY, redirectUri: S.RETURN_URI },
      cache: { cacheLocation: 'sessionStorage' },
    });
  }
  return _nudgeMsalInstance;
}

function _nudgeAuthError(flag) {
  return Object.assign(new Error(flag), { [flag]: true });
}

function _nudgeAuthSame(account, email) {
  return !!account && String(account.username || '').toLowerCase() === String(email || '').toLowerCase();
}

async function nudgeAuthToken(email) {
  const S = CONFIG.NUDGE.SEND;
  if (!S.CLIENT_ID) throw _nudgeAuthError('needsConnect');
  const app = _nudgeAuthApp();
  await app.initialize();
  const want = String(email || '').toLowerCase();
  const accounts = app.getAllAccounts();
  const mine = accounts.find(a => _nudgeAuthSame(a, want));
  if (!mine && accounts.length) throw _nudgeAuthError('mismatch');   // a Teams sign-in for someone else is never used
  const req = { scopes: S.SCOPES, redirectUri: CONFIG.SILENT_REDIRECT_URI };
  if (mine) {
    try { return (await app.acquireTokenSilent(Object.assign({ account: mine }, req))).accessToken; } catch (e) { /* fall through to ssoSilent */ }
  }
  let res = null;
  try { res = await app.ssoSilent(Object.assign({ loginHint: want }, req)); } catch (e) { /* needs the consent redirect */ }
  if (res && res.accessToken) {
    if (!_nudgeAuthSame(res.account, want)) throw _nudgeAuthError('mismatch');
    return res.accessToken;
  }
  throw _nudgeAuthError('needsConnect');
}

// Starts the redirect; the page is left, so the promise never settles in practice. The caller saves its intent first.
async function nudgeAuthConnect(email) {
  const S = CONFIG.NUDGE.SEND;
  const app = _nudgeAuthApp();
  await app.initialize();
  await app.acquireTokenRedirect({ scopes: S.SCOPES, loginHint: String(email || '').toLowerCase(), redirectUri: S.RETURN_URI });
}

// nudge-return.html only: processes Microsoft's response for the Nudge Sender app. Resolves when done (success or not); the page then
// goes back to mobile.html, where a failed connect simply shows the Connect card again on the next Send.
async function nudgeAuthReturn() {
  const app = _nudgeAuthApp();
  await app.initialize();
  await app.handleRedirectPromise();
}
