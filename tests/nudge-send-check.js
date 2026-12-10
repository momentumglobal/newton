// tests/nudge-send-check.js - N-599 (MOB-9): Node-side checks of the Teams nudge send (js/api-nudge.js sendNudge) and of the second
// sign-in (js/nudge-auth.js). Run by tests/run.js after tests/reminder-worker-check.js, in the same totals and exit code. They are async and
// use real timers and a real AbortController, which the synchronous ASSERTIONS sandbox does not have; the pure rules, the config pins and the
// source scans are in tests/assert-nudge.js.
//
// Each check builds a fresh vm context holding the REAL js/config.js, utils.js, permissions.js, activity-reminder-config.js, activity-reminder.js,
// nudge-config.js, nudge-logic.js and api-nudge.js (or nudge-auth.js), with Graph, fetch, the token and the user stubbed in memory.
// "Today" is 2026-12-10. Nothing touches a network.
//
// run() resolves [{ name, ok, message }].
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const JS = path.join(__dirname, '..', 'js');
const TODAY = '2026-12-10';
const CID = '00000000-0000-0000-0000-000000000001';

function eq(a, b, msg) {
  const ja = JSON.stringify(a), jb = JSON.stringify(b);
  if (ja !== jb) throw new Error(`${msg}: expected ${jb}, got ${ja}`);
}
const respond = (status, body) => ({ ok: status < 400, status, json: async () => body });
const ROW = (o) => Object.assign({ personId: '7', name: 'Tom TP', email: 'tom@x.com', group: 'tp', roles: { state: 'ok', health: { total: 6, flagged: 2 } }, pdp: { state: 'none' }, onboarding: { state: 'none' } }, o);

function loadInto(sb, files) {
  vm.createContext(sb);
  files.forEach(f => vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), sb, { filename: f }));
  vm.runInContext('this.CONFIG = CONFIG;', sb);   // a top-level const is not a property of the context
}

// ---- the send ----
function makeSend(o = {}) {
  const log = { calls: [], created: [], updates: [], fetches: [] };
  const st = Object.assign({
    tpls: [{ id: 3, Title: 'Thanks', Body: 'Hi {firstName},<br><br>thanks <b>{senderFirstName}</b>', IsActive: true }, { id: 4, Title: 'Old', Body: 'x', IsActive: false }, { id: 5, Title: 'PDP', Body: '{pdpStatus}', IsActive: true }],
    logRows: [], role: 'admin', ghost: null, logDenied: false, createFails: false, updateFails: false, tokenErr: null,
    fetchPlan: [respond(201, { id: '19:abc@thread' }), respond(201, { id: 'm1' })], clientId: CID, timeoutMs: 30000,
  }, o);
  const sb = { console: { log() {}, warn() {}, error() {}, debug() {}, info() {} }, navigator: { userAgent: 'test-agent' }, setTimeout, clearTimeout, AbortController };
  loadInto(sb, ['config.js', 'utils.js', 'permissions.js', 'activity-reminder-config.js', 'activity-reminder.js', 'nudge-config.js', 'nudge-logic.js', 'api-nudge.js']);
  sb.CONFIG.NUDGE.SEND.CLIENT_ID = st.clientId;
  sb.CONFIG.GRAPH_RETRY.timeoutMs = st.timeoutMs;
  const S = sb.CONFIG.NUDGE.SEND;
  Object.assign(sb, {
    getItems: async (l) => { log.calls.push('get:' + l); return l === 'NudgeTemplates' ? st.tpls : st.logRows; },
    wasListDenied: l => l === 'NudgeLog' && st.logDenied,
    createItem: async (l, f) => { log.calls.push('create:' + l); if (st.createFails) throw new Error('boom'); log.created.push(f); return { id: 91 }; },
    updateItem: async (l, i, f) => { log.calls.push('update:' + f.Status); if (st.updateFails) throw new Error('boom'); log.updates.push([i, f]); },
    _cacheInvalidate: () => {},
    _ensureGhostGate: async () => {},
    getCurrentUser: () => ({ email: 'chris@x.com', name: 'Chris Friend' }),
    getEffectiveRole: async () => st.role,
    getGhostUser: () => st.ghost,
    localDayISO: () => TODAY,
    getAllRoles: async () => [], getWeeklyActivityForWeek: async () => [],
    nudgeAuthToken: async () => { log.calls.push('token'); if (st.tokenErr) throw st.tokenErr; return 'TOKEN'; },
    fetch: async (url, opts) => {
      log.calls.push('fetch:' + url.replace(S.GRAPH, '').replace(/\/chats\/[^/]+\/messages/, '/chats/ID/messages'));
      log.fetches.push([url, opts]);
      const step = st.fetchPlan.shift();
      return typeof step === 'function' ? step(opts) : step;
    },
  });
  sb.__log = log; sb.__st = st; sb.__S = S;
  sb.__send = (x) => sb.sendNudge(Object.assign({ row: ROW(), templateId: '3' }, x));
  sb.__nFetch = () => log.calls.filter(c => c.startsWith('fetch')).length;
  return sb;
}

// ---- the sign-in ----
function makeAuth(o = {}) {
  const seen = { ctor: null, calls: [] };
  const st = Object.assign({ accounts: [], silent: async () => { throw new Error('no'); }, sso: async () => { throw new Error('no'); }, clientId: 'cid' }, o);
  const msal = { PublicClientApplication: function (c) {
    seen.ctor = c;
    this.initialize = async () => { seen.calls.push('init'); };
    this.getAllAccounts = () => st.accounts;
    this.acquireTokenSilent = async r => { seen.calls.push(['silent', r]); return st.silent(r); };
    this.ssoSilent = async r => { seen.calls.push(['sso', r]); return st.sso(r); };
    this.acquireTokenRedirect = async r => { seen.calls.push(['redirect', r]); };
    this.handleRedirectPromise = async () => { seen.calls.push('handle'); return null; };
  } };
  const sb = { console: { log() {}, warn() {}, error() {}, debug() {}, info() {} }, msal };
  loadInto(sb, ['config.js', 'nudge-config.js', 'nudge-auth.js']);
  sb.CONFIG.NUDGE.SEND.CLIENT_ID = st.clientId;
  sb.__seen = seen; sb.__st = st;
  sb.__tok = async () => { try { return await sb.nudgeAuthToken('Chris@X.com'); } catch (e) { return e && e.needsConnect ? 'needsConnect' : e && e.mismatch ? 'mismatch' : 'other'; } };
  return sb;
}

// ---- the screens (N-599 fix 1: the template list hung on the skeleton on the real page) ----
// Loads the files the nudge screens need, but ONLY those mobile.html actually lists (parsed from its <script> tags), so a script missing from
// the shell is missing here too. Everything else the screens call (the shell helpers, Team's roster, Graph reads) is stubbed.
const MOBILE_HTML = fs.readFileSync(path.join(__dirname, '..', 'mobile.html'), 'utf8');
const SCREEN_FILES = ['config.js', 'utils.js', 'headcount.js', 'graph-client.js', 'api.js', 'permissions.js', 'activity-reminder-config.js', 'activity-reminder.js',
  'nudge-config.js', 'nudge-logic.js', 'api-nudge.js', 'mobile-nudge-send.js'];
function makeScreens(o = {}) {
  const html = o.html || MOBILE_HTML;
  const listed = [...html.matchAll(/<script src="js\/([\w.-]+)"/g)].map(m => m[1]);
  const files = SCREEN_FILES.filter(f => listed.includes(f));
  const rows = [
    { personId: '6', name: 'Declan Test', email: 'declan@x.com', level: 'STP', group: 'tp', roles: { state: 'ok', health: { total: 6, flagged: 2 } }, pdp: { state: 'none' }, onboarding: { state: 'none' } },
    { personId: '8', name: 'Dana Test', email: 'dana@x.com', level: 'DM', group: 'dm', roles: { state: 'none' }, pdp: { state: 'none' }, onboarding: { state: 'none' } },
  ];
  const mkEl = () => ({ innerHTML: '', className: '', isConnected: false, appendChild(c) { c.isConnected = true; this.child = c; }, querySelector() { return null; } });
  const sb = { console: { log() {}, warn() {}, error() {}, debug() {}, info() {} }, navigator: { userAgent: 'test-agent' }, setTimeout, clearTimeout, AbortController,
    document: { createElement: mkEl }, registerActions() {} };
  loadInto(sb, files);
  const T = sb.CONFIG.NUDGE.TEXT;
  Object.assign(sb, {
    act: (n, ...a) => ` data-act="${n}" data-args="${a.join(',')}"`,
    mobileSkeletonBlock: () => 'SKELETON',
    mobilePageError: (m) => 'ERROR:' + m,
    mobileEmptyState: (m) => 'EMPTY:' + m,
    mobileOpenDetail() {},
    _mTeamEnsure: async () => ({ model: { state: 'ok', groups: [{ label: 'Talent Partners', rows }] } }),
    _mTeamEnsureHalves: async () => {},
    getItems: async (l) => { if (o.templatesThrow && l === 'NudgeTemplates') throw new Error('denied'); return l === 'NudgeTemplates' ? [{ id: 5, Title: 'Thanks / well done', Body: 'Hi {firstName}, thanks. {senderFirstName}', IsActive: true }, { id: 1, Title: 'Weekly', Body: 'Hi {firstName} {missingRoleCount}', IsActive: true }] : []; },
    wasListDenied: () => false,
    getAllRoles: async () => [], getWeeklyActivityForWeek: async () => [],
    getCurrentUser: () => ({ email: 'chris@x.com', name: 'Chris Friend' }),
    localDayISO: () => TODAY,
  });
  sb.__T = T;
  sb.__render = async (fn, ...args) => { const c = mkEl(); await sb[fn](c, ...args); return c.child ? c.child.innerHTML : c.innerHTML; };
  return sb;
}

async function run() {
  const results = [];
  async function check(name, fn) {
    try { await fn(); results.push({ name: 'N-599 ' + name, ok: true }); }
    catch (e) { results.push({ name: 'N-599 ' + name, ok: false, message: e.message }); }
  }
  const quiet = (sb) => eq(sb.__log.calls.filter(c => /^(create|update|token|fetch)/.test(c)), [], 'a refusal writes nothing, signs nothing, sends nothing');

  await check('AC7 sendNudge happy path - the order of calls, the row written as sending first, then both Graph calls, then sent', async () => {
    const sb = makeSend(), L = sb.__log, S = sb.__S;
    const ok = await sb.__send({ expectText: 'Hi Tom,<br><br>thanks <b>Chris</b>' });
    eq(L.calls, ['get:NudgeTemplates', 'get:NudgeLog', 'create:NudgeLog', 'token', 'fetch:/chats', 'fetch:/chats/ID/messages', 'update:sent'], 'the order of calls');
    eq([ok.state, !!ok.at, ok.logWarn], ['sent', true, false], 'sent');
    const c = L.created[0];
    eq([c.Status, c.Title, c.SentBy, c.TemplateId, c.TemplateName, c.Message], ['sending', 'tom@x.com', 'chris@x.com', '3', 'Thanks', 'Hi Tom,<br><br>thanks <b>Chris</b>'], 'written as sending first, with the exact text');
    eq(L.updates[0], [91, { Status: 'sent', Detail: '' }], 'then set to sent');
    eq(L.fetches[0][1].headers.Authorization, 'Bearer TOKEN', 'the Nudge Sender token');
    eq(JSON.parse(L.fetches[0][1].body), sb.nudgeChatBody('chris@x.com', 'tom@x.com'), 'chat body');
    eq(JSON.parse(L.fetches[1][1].body), { body: { contentType: 'html', content: 'Hi Tom,<br><br>thanks &lt;b&gt;Chris&lt;/b&gt;' } }, 'escaped HTML, the typed <br> as line breaks');
    eq(L.fetches[1][0], S.GRAPH + '/chats/19%3Aabc%40thread/messages', 'the chat id is encoded in the path');
  });

  await check('AC4/AC7 guard - same template, person and day is refused with the time; a failed row does not block; nothing written or sent', async () => {
    let sb = makeSend({ logRows: [{ id: 1, RecipientEmail: 'tom@x.com', TemplateId: '3', SentDay: TODAY, SentAt: '2026-12-10T09:12:00.000Z', Status: 'sent' }] });
    let r = await sb.__send();
    eq([r.state, r.text], ['refused', 'Already sent today at 09:12.'], 'guard'); quiet(sb);
    sb = makeSend({ logRows: [{ id: 1, RecipientEmail: 'tom@x.com', TemplateId: '3', SentDay: TODAY, SentAt: 'x', Status: 'failed' }] });
    eq((await sb.__send()).state, 'sent', 'a failed row allows a retry');
  });

  await check('AC7 refusals - inactive / unknown / unfillable template, a preview that changed, no email: nothing written, signed or sent', async () => {
    let sb = makeSend(); eq((await sb.__send({ templateId: '4' })).state, 'refused', 'inactive'); quiet(sb);
    sb = makeSend(); eq((await sb.__send({ templateId: '99' })).state, 'refused', 'unknown'); quiet(sb);
    sb = makeSend(); let r = await sb.__send({ templateId: '5' }); eq([r.state, r.text.includes('Tom')], ['refused', true], 'cannot be filled'); quiet(sb);
    sb = makeSend(); r = await sb.__send({ expectText: 'something else' }); eq([r.state, r.text], ['refused', sb.CONFIG.NUDGE.TEXT.changed], 'differs from the preview'); quiet(sb);
    sb = makeSend(); r = await sb.__send({ row: ROW({ email: '' }) }); eq(r.state, 'refused', 'no recipient email'); quiet(sb);
  });

  await check('AC8 gates - Ghost Mode, a non-Admin and a blank client ID refuse before any read; an unreadable log fails closed; a failed "sending" write sends nothing', async () => {
    let sb = makeSend({ ghost: 'someone@x.com' }); let r = await sb.__send();
    eq([r.state, r.text, sb.__log.calls], ['refused', sb.CONFIG.NUDGE.TEXT.ghost, []], 'Ghost Mode');
    sb = makeSend({ role: 'leadership' }); r = await sb.__send();
    eq([r.state, r.text, sb.__log.calls], ['refused', sb.CONFIG.NUDGE.TEXT.sendNotAllowed, []], 'non-Admin');
    sb = makeSend({ clientId: '' }); r = await sb.__send();
    eq([r.state, r.text, sb.__log.calls], ['refused', sb.CONFIG.NUDGE.TEXT.notSetUp, []], 'blank client ID');
    sb = makeSend({ logDenied: true }); r = await sb.__send();
    eq([r.state, r.text], ['refused', sb.CONFIG.NUDGE.TEXT.logDenied], 'unreadable log'); quiet(sb);
    sb = makeSend({ createFails: true }); r = await sb.__send();
    eq([r.state, r.text, sb.__log.calls.filter(c => /^(token|fetch)/.test(c))], ['refused', sb.CONFIG.NUDGE.TEXT.recordFail, []], 'failed log write');
  });

  await check('AC10 token trouble - needs connect marks the row failed and calls nothing; a Teams account for someone else is failed as wrong account', async () => {
    let sb = makeSend({ tokenErr: Object.assign(new Error('x'), { needsConnect: true }) }); let r = await sb.__send();
    eq([r.state, r.text, sb.__log.updates[0][1], sb.__nFetch()], ['connect', sb.CONFIG.NUDGE.TEXT.failNoConnect, { Status: 'failed', Detail: 'not connected' }, 0], 'needs connect');
    sb = makeSend({ tokenErr: Object.assign(new Error('x'), { mismatch: true }) }); r = await sb.__send();
    eq([r.state, r.text, sb.__log.updates[0][1].Detail], ['failed', sb.CONFIG.NUDGE.TEXT.failMismatch, 'wrong account'], 'mismatch');
  });

  await check('AC8 Graph failures - chat 404 stops before the message; 429 is failed and never retried; a lost connection after the message POST is unknown', async () => {
    let sb = makeSend({ fetchPlan: [respond(404, { error: { code: 'NotFound' } })] }); let r = await sb.__send();
    eq([r.state, r.text.includes('Tom'), sb.__log.updates[0][1], sb.__nFetch()], ['failed', true, { Status: 'failed', Detail: '404 NotFound' }, 1], 'chat 404');
    sb = makeSend({ fetchPlan: [respond(201, { id: 'c' }), respond(429, { error: { code: 'TooManyRequests' } })] }); r = await sb.__send();
    eq([r.state, r.text, sb.__nFetch()], ['failed', sb.CONFIG.NUDGE.TEXT.failBusy, 2], '429, two calls only');
    sb = makeSend({ fetchPlan: [respond(201, { id: 'c' }), () => { throw new Error('offline'); }] }); r = await sb.__send();
    eq([r.state, sb.__log.updates[0][1], r.text], ['unknown', { Status: 'unknown', Detail: 'network' }, sb.CONFIG.NUDGE.TEXT.unknownLine], 'connection lost after sending');
    sb = makeSend({ fetchPlan: [respond(201, {})] }); r = await sb.__send();
    eq([r.state, sb.__log.updates[0][1].Status], ['failed', 'failed'], 'a chat reply with no id');
  });

  await check('AC8 timeouts - a message POST with no answer is unknown (timeout); a chat call with no answer is failed; no retry either way', async () => {
    const hang = (o) => new Promise((res, rej) => o.signal.addEventListener('abort', () => rej(new Error('aborted'))));
    let sb = makeSend({ timeoutMs: 20, fetchPlan: [respond(201, { id: 'c' }), hang] }); let r = await sb.__send();
    eq([r.state, sb.__log.updates[0][1], sb.__nFetch()], ['unknown', { Status: 'unknown', Detail: 'timeout' }, 2], 'message timeout');
    sb = makeSend({ timeoutMs: 20, fetchPlan: [hang] }); r = await sb.__send();
    eq([r.state, sb.__log.updates[0][1], sb.__nFetch()], ['failed', { Status: 'failed', Detail: 'timeout' }, 1], 'chat timeout');
  });

  await check('AC8 a failed log update after a send is a warning, not a failure; the guard read is one read', async () => {
    let sb = makeSend({ updateFails: true }); const r = await sb.__send();
    eq([r.state, r.logWarn, sb.__nFetch()], ['sent', true, 2], 'sent with a warning');
    sb = makeSend(); await sb.getNudgeLog("O'Neil@X.com", TODAY);
    eq(sb.__log.calls, ['get:NudgeLog'], 'one read');
  });

  await check('AC10 nudge-auth - a blank client ID needs connect and builds nothing; the cached account gets a silent token on its own client, return page and the two scopes', async () => {
    let a = makeAuth({ clientId: '' });
    eq([await a.__tok(), a.__seen.ctor], ['needsConnect', null], 'blank client ID');
    a = makeAuth({ accounts: [{ username: 'chris@x.com' }], silent: async () => ({ accessToken: 'T1' }) });
    eq(await a.__tok(), 'T1', 'cached account, silent');
    const S = a.CONFIG.NUDGE.SEND, sreq = a.__seen.calls.find(c => c[0] === 'silent')[1], c = a.__seen.ctor;
    eq([c.auth.clientId, c.auth.redirectUri, c.cache.cacheLocation, sreq.scopes, sreq.redirectUri],
      ['cid', S.RETURN_URI, 'sessionStorage', ['Chat.Create', 'ChatMessage.Send'], a.CONFIG.SILENT_REDIRECT_URI], 'own client, return page, session cache, the two scopes, the silent bridge');
  });

  await check('AC10 nudge-auth - another account is never used; silent failure falls to ssoSilent; nothing silent means connect with no redirect started', async () => {
    let a = makeAuth({ accounts: [{ username: 'sue@x.com' }] });
    eq(await a.__tok(), 'mismatch', 'cached account is someone else');
    a = makeAuth({ accounts: [{ username: 'chris@x.com' }], silent: async () => { throw new Error('expired'); }, sso: async () => ({ accessToken: 'T2', account: { username: 'chris@x.com' } }) });
    eq(await a.__tok(), 'T2', 'silent fails, ssoSilent works');
    a = makeAuth({ sso: async () => ({ accessToken: 'T3', account: { username: 'chris@x.com' } }) });
    eq(await a.__tok(), 'T3', 'no account yet, ssoSilent with a login hint');
    a = makeAuth({ sso: async () => ({ accessToken: 'T4', account: { username: 'sue@x.com' } }) });
    eq(await a.__tok(), 'mismatch', 'ssoSilent for another account');
    a = makeAuth({ sso: async () => { throw new Error('interaction_required'); } });
    eq([await a.__tok(), a.__seen.calls.some(c => c[0] === 'redirect')], ['needsConnect', false], 'needs connect, no redirect by itself');
  });

  await check('AC10 nudge-auth - connect redirects with the two scopes, a lower-cased login hint and the nudge return page; return initialises then handles the redirect', async () => {
    let a = makeAuth();
    await a.nudgeAuthConnect('Chris@X.com');
    eq(a.__seen.calls.find(c => c[0] === 'redirect')[1], { scopes: ['Chat.Create', 'ChatMessage.Send'], loginHint: 'chris@x.com', redirectUri: a.CONFIG.NUDGE.SEND.RETURN_URI }, 'connect');
    a = makeAuth();
    await a.nudgeAuthReturn();
    eq(a.__seen.calls, ['init', 'handle'], 'return');
  });


  await check('AC12/AC13 screens - the template list and the preview render for a TP and a DM through the files mobile.html really loads (never the skeleton)', async () => {
    const sb = makeScreens();
    let h = await sb.__render('mobileNudgeTemplates', '6');
    eq([h.includes('SKELETON'), h.includes('ERROR:'), h.includes('Thanks / well done'), h.includes('data-act="mobileNudgeTemplate"')], [false, false, true, true], 'TP template list');
    eq(h.includes('Weekly'), true, 'the weekly-activity template is listed for a TP');
    h = await sb.__render('mobileNudgeTemplates', '8');
    eq([h.includes('SKELETON'), h.includes('ERROR:'), h.includes('Thanks / well done'), h.includes('m-nudge-off')], [false, false, true, true], 'DM template list: Thanks open, the weekly template greyed');
    h = await sb.__render('mobileNudgePreview', '6', '5');
    eq([h.includes('SKELETON'), h.includes('ERROR:'), h.includes('Hi Declan, thanks. Chris'), h.includes('m-nudge-send-actions')], [false, false, true, true], 'TP preview');
  });

  await check('AC12 screens - a missing dependency or a failing read ends on the Retry error, never on the loading skeleton', async () => {
    // Positive control: the same screen with the two Activity Reminder scripts taken out of mobile.html's list must fail loudly for a TP.
    const noAr = MOBILE_HTML.replace(/\s*<script src="js\/activity-reminder(-config)?\.js"[^>]*><\/script>/g, '');
    eq(noAr === MOBILE_HTML, false, 'control: the mutation changed mobile.html');
    const broken = makeScreens({ html: noAr });
    let h = await broken.__render('mobileNudgeTemplates', '6');
    eq([h.includes('SKELETON'), h.includes('ERROR:' + broken.__T.prepareError)], [false, true], 'a TP with activity-reminder.js not loaded: the Retry error');
    h = await makeScreens({ templatesThrow: true }).__render('mobileNudgeTemplates', '6');
    eq([h.includes('SKELETON'), h.includes('ERROR:')], [false, true], 'templates unreadable: the Retry error');
    h = await makeScreens({ templatesThrow: true }).__render('mobileNudgePreview', '6', '5');
    eq([h.includes('SKELETON'), h.includes('ERROR:')], [false, true], 'preview with templates unreadable: the Retry error');
  });

  return results;
}

module.exports = { run };
