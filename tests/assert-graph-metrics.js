// tests/assert-graph-metrics.js — N-563 (R4-1 / S-5): the pure parts of request tracing + Graph
// health metrics (js/graph-metrics.js, and graph-client.js's _tracePath / _newClientRequestId).
// The fetch-level checks (headers on the wire, error trace fields, the metrics flush) need async
// and a stubbed fetch, so they run in tests/graph-trace-check.js (Node-side, counted in run.js).
// Loads AFTER tests/assertions.js and pushes into ASSERTIONS.

ASSERTIONS.push(
  {
    name: 'N-563 AC5 _tracePath — no query string, no drive folder names, capped at 255',
    fn: function () {
      _assertEqual(_tracePath("/sites/x/lists/Roles/items?$filter=fields/UserEmail eq 'a@b.com'"), '/sites/x/lists/Roles/items', 'filter dropped');
      _assertEqual(_tracePath('/sites/x/lists/Roles/items?$expand=fields($select=*)'), '/sites/x/lists/Roles/items', 'expand dropped');
      _assertEqual(_tracePath('/me/drive/root:/Starter/Acme Ltd'), '/me/drive/root:', 'drive path cut at the colon');
      _assertEqual(_tracePath('/me/drive/items/abc?$select=id'), '/me/drive/items/abc', 'item id kept, query dropped');
      _assertEqual(_tracePath('/' + 'a'.repeat(400)).length, 255, 'capped');
      _assertEqual(_tracePath(null), '', 'null');
      _assertEqual(/@/.test(_tracePath("/x?a=b@c.com")), false, 'no @ survives');
    },
  },
  {
    name: 'N-563 AC1 _newClientRequestId — a 36-char v4 GUID, different each call',
    fn: function () {
      const re = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
      const a = _newClientRequestId(), b = _newClientRequestId();
      _assertEqual(re.test(a), true, 'shape ' + a);
      _assertEqual(a !== b, true, 'unique');
    },
  },
  {
    name: 'N-563 AC4 _graphError — a trace adds ids and path; no trace leaves the Error exactly as before',
    fn: function () {
      const plain = _graphError(404, { error: { message: 'nope', code: 'itemNotFound' } });
      _assertEqual([plain.status, plain.graphCode, plain.message], [404, 'itemNotFound', 'nope'], 'plain unchanged');
      _assertEqual('clientRequestId' in plain, false, 'no trace keys without a trace');
      const t = _graphError(500, { error: { message: 'boom', innerError: { 'request-id': 'g-1' } } },
        { clientRequestId: 'c-1', path: '/sites/x/lists/Roles/items?$filter=a', requestId: 'hdr-1' });
      _assertEqual([t.clientRequestId, t.graphRequestId, t.graphPath], ['c-1', 'g-1', '/sites/x/lists/Roles/items'], 'body request-id wins, path scrubbed');
      const h = _graphError(500, {}, { clientRequestId: 'c-2', path: '/me', requestId: 'hdr-2' });
      _assertEqual(h.graphRequestId, 'hdr-2', 'header is the fallback');
    },
  },
  {
    name: 'N-563 AC7 gmPercentile — nearest rank; samples capped while n keeps counting',
    fn: function () {
      const ten = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
      _assertEqual([gmPercentile(ten, 50), gmPercentile(ten, 95), gmPercentile(ten, 100), gmPercentile([7], 95)], [5, 10, 10, 7], 'nearest rank');
      _assertEqual(gmPercentile([], 50), null, 'empty');
      _assertEqual(ten[0], 10, 'input not sorted in place');
      gmReset();
      const cap = CONFIG.DIAGNOSTICS.metrics.maxSamplesPerList;
      for (let i = 1; i <= cap + 5; i++) { gmNoteAttempt('/sites/x/lists/Roles/items', i, 200); gmNoteRequest('/sites/x/lists/Roles/items', false); }
      const snap = gmSnapshot(60);
      _assertEqual(snap.lists.Roles[0], cap + 5, 'n keeps counting');
      _assertEqual(snap.lists.Roles[1], 5 + Math.ceil(cap / 2), 'oldest 5 samples were dropped (p50 of the newest ' + cap + ')');
      gmReset();
    },
  },
  {
    name: 'N-563 AC8 counters — retry + 429, failure, $batch, timeouts',
    fn: function () {
      gmReset();
      const roles = '/sites/x/lists/Roles/items';
      // One call: 429, retry, then 200 → one request, one retry, one 429.
      gmNoteAttempt(roles, 40, 429); gmNoteRetry(); gmNoteAttempt(roles, 80, 200); gmNoteRequest(roles, false);
      let s = gmSnapshot(60);
      _assertEqual([s.req, s.retries, s.r429, s.fail, s.batches, s.timeouts], [1, 1, 1, 0, 0, 0], '429 then success');
      // A final 500.
      gmNoteAttempt(roles, 20, 500); gmNoteRequest(roles, true);
      s = gmSnapshot(60);
      _assertEqual([s.req, s.fail, s.r429], [2, 1, 1], 'final failure counts as fail only');
      // One $batch of three sub-requests on two lists: envelope time under each sub-request's list.
      gmNoteBatch();
      ['/sites/x/lists/People/items', '/sites/x/lists/People/items', '/sites/x/lists/Projects/items'].forEach(p => { gmNoteAttempt(p, 100, 200); gmNoteRequest(p, false); });
      s = gmSnapshot(60);
      _assertEqual([s.req, s.batches, s.lists.People[0], s.lists.Projects[0], s.lists.People[1]], [5, 1, 2, 1, 100], 'batch of 3');
      _assertEqual(s.timeouts, 0, 'timeouts 0 until N-569');
      gmNoteTimeout(roles);
      _assertEqual(gmSnapshot(60).timeouts, 1, 'gmNoteTimeout increments');
      gmReset();
    },
  },
  {
    name: 'N-563 AC9 gmListOfPath — list name, drive, $batch, other',
    fn: function () {
      _assertEqual([
        gmListOfPath('/sites/x/lists/Roles/items?$filter=a'), gmListOfPath('/sites/x/lists/Roles/columns'),
        gmListOfPath('/me/drive/root:'), gmListOfPath('/drives/d/items/i'), gmListOfPath('/sites/x/drives'),
        gmListOfPath('/$batch'), gmListOfPath('/me'), gmListOfPath(''),
      ], ['Roles', 'Roles', 'drive', 'drive', 'drive', '$batch', 'other', 'other'], 'paths');
    },
  },
  {
    name: 'N-563 AC10 gmFitMessage — valid JSON within the limit, smallest lists dropped first',
    fn: function () {
      gmReset();
      for (let i = 0; i < 90; i++) {
        const p = '/sites/x/lists/List' + String(i).padStart(2, '0') + '/items';
        for (let k = 0; k <= i; k++) { gmNoteAttempt(p, 10 + k, 200); gmNoteRequest(p, false); }
      }
      const snap = gmSnapshot(60);
      snap.sid = 'abc'; snap.build = 'b1';
      const max = CONFIG.DIAGNOSTICS.maxMessageChars;
      const fitted = gmFitMessage(snap, max);
      const parsed = JSON.parse(fitted);
      _assertEqual(fitted.length <= max, true, 'within limit');
      _assertEqual(parsed.more > 0, true, 'more recorded');
      _assertEqual(Object.keys(parsed.lists).length + parsed.more, 90, 'every list kept or counted');
      _assertEqual(parsed.lists.List89 !== undefined && parsed.lists.List00 === undefined, true, 'busiest kept, quietest dropped');
      const small = JSON.parse(gmFitMessage({ v: 1, req: 1, lists: { Roles: [1, 5, 5] } }, max));
      _assertEqual('more' in small, false, 'small snapshot whole, no more');
      gmReset();
    },
  },
  {
    name: 'N-563 AC11 gmSampleSession — 1 in N, decided once and stored; 0 never samples',
    fn: function () {
      const mk = () => { const m = {}; return { read: k => (k in m ? m[k] : null), write: (k, v) => { m[k] = String(v); }, m }; };
      const a = mk();
      _assertEqual(gmSampleSession(10, 0.05, a.read, a.write), true, '0.05 in 10 → sampled');
      _assertEqual(gmSampleSession(10, 0.9, a.read, a.write), true, 'decision sticks');
      _assertEqual(a.read(GM_SID_KEY).length > 0, true, 'sid stored');
      const b = mk();
      _assertEqual(gmSampleSession(10, 0.5, b.read, b.write), false, '0.5 in 10 → not sampled');
      _assertEqual(gmSampleSession(10, 0.01, b.read, b.write), false, 'decision sticks');
      _assertEqual(b.read(GM_SID_KEY), null, 'no sid when not sampled');
      const c = mk();
      _assertEqual(gmSampleSession(0, 0, c.read, c.write), false, 'oneIn 0 never samples');
      _assertEqual(Object.keys(c.m).length, 0, 'and stores nothing');
    },
  },
  {
    name: 'N-563 AC13 gmAggregate — sums, sessions, 429 share, window, skipped rows, list order',
    fn: function () {
      const now = Date.parse('2026-12-10T12:00:00Z');
      const row = (m, at) => ({ Message: JSON.stringify(Object.assign({ v: 1 }, m)), OccurredAt: at });
      const rows = [
        row({ sid: 's1', req: 100, retries: 4, r429: 2, timeouts: 0, fail: 1, lists: { Roles: [60, 100, 300], People: [40, 50, 90], '$batch': [0, 30, 30] } }, '2026-12-09T10:00:00Z'),
        row({ sid: 's1', req: 50, retries: 0, r429: 0, timeouts: 1, fail: 0, lists: { Roles: [50, 200, 500] } }, '2026-12-09T10:05:00Z'),
        row({ sid: 's2', req: 10, retries: 1, r429: 0, timeouts: 0, fail: 0, lists: { People: [10, 70, 120] } }, '2026-12-08T10:00:00Z'),
        row({ sid: 's3', req: 999, lists: { Roles: [999, 1, 1] } }, '2026-11-01T10:00:00Z'),          // outside the window
        { Message: 'not json', OccurredAt: '2026-12-09T10:00:00Z' },                                   // unreadable
        { Message: JSON.stringify({ v: 2, req: 5 }), OccurredAt: '2026-12-09T10:00:00Z' },             // wrong version
        { Message: JSON.stringify({ v: 1, req: 5 }), OccurredAt: 'garbage' },                          // bad date
      ];
      const a = gmAggregate(rows, now, 7, 1);
      _assertEqual([a.pageLoads, a.sessions, a.sessionsWith429, a.skipped], [3, 2, 1, 3], 'counts (the out-of-window row is neither counted nor skipped; three unreadable rows are skipped)');
      _assertEqual([a.req, a.retries, a.timeouts, a.fail], [160, 5, 1, 1], 'sums');
      _assertEqual([Math.round(a.pct429), a.over, Math.round(a.retryPct * 100) / 100], [50, true, 3.13], '429 share and retry %');
      _assertEqual(a.lists.map(l => l.list), ['Roles', 'People'], 'sorted by requests desc');
      _assertEqual(a.lists[0], { list: 'Roles', req: 110, dup: 0, p50: 150, p95: 400, worstP95: 500 }, 'typical = median of page loads; worst = max p95 (N-572 added dup)');
      _assertEqual(gmAggregate(rows, now, 7, 60).over, false, 'under the watch level is not over');
      _assertEqual(gmAggregate([], now, 7, 1).pageLoads, 0, 'no rows');
    },
  },
  {
    name: 'N-563 config — tracing on, metrics block complete, Diagnostics fields carry the four trace columns',
    fn: function () {
      const d = CONFIG.DIAGNOSTICS, m = d.metrics;
      _assertEqual(d.tracing, true, 'tracing on');
      _assertEqual(['enabled', 'sampleOneIn', 'flushAfterMs', 'maxPerSession', 'maxSamplesPerList', 'panelDays', 'throttleWatchPct'].every(k => k in m), true, 'metrics keys');
      _assertEqual(m.sampleOneIn, 10, 'sample 1 in 10 (Chris, 1 Dec 2026)');
      _assertEqual(m.flushAfterMs, 60000, 'flush ~60s after load (Chris, 1 Dec 2026)');
      const fields = CONFIG.LIST_FIELDS.Diagnostics;
      _assertEqual(['ClientRequestId', 'GraphRequestId', 'HttpStatus', 'GraphPath'].every(f => fields.includes(f)), true, 'LIST_FIELDS');
    },
  },
  {
    name: 'N-572 AC10 gmNoteRead + gmSnapshot — reads, dup, 4-element list tuple, dup-only list',
    fn: function () {
      gmReset();
      const P = '/sites/x/lists/Roles/items';
      gmNoteAttempt(P, 100, 200); gmNoteRequest(P, false);
      gmNoteRead('Roles', false); gmNoteRead('Roles', true); gmNoteRead('People', true); gmNoteRead('People', false);
      const s = gmSnapshot(60);
      _assertEqual([s.reads, s.dup], [4, 2], 'reads / dup');
      _assertEqual(s.lists.Roles, [1, 100, 100, 1], 'Roles tuple carries dup as element 4');
      _assertEqual(s.lists.People, [0, 0, 0, 1], 'a list with dup reads but no completed request');
      gmReset();
      gmNoteAttempt(P, 50, 200); gmNoteRequest(P, false); gmNoteRead('Roles', false);
      _assertEqual(gmSnapshot(60).lists.Roles[3], 0, 'dup 0 when none');
      _assertEqual(Object.keys(gmSnapshot(60).lists), ['Roles'], 'a non-duplicate read adds no list entry of its own');
      gmReset();
      _assertEqual([gmSnapshot(60).reads, gmSnapshot(60).dup], [0, 0], 'reset clears the read counters');
    },
  },
  {
    name: 'N-572 AC11 gmFitMessage — never drops top-level reads / dup; stays within maxChars',
    fn: function () {
      const lists = {};
      for (let i = 0; i < 60; i++) lists['List' + i] = [i, 100, 200, i % 3];
      const summary = { v: 1, secs: 60, req: 999, batches: 1, retries: 0, r429: 0, timeouts: 0, fail: 0, reads: 321, dup: 45, lists };
      const text = gmFitMessage(summary, 400);
      const back = JSON.parse(text);
      _assertEqual(text.length <= 400, true, 'within cap');
      _assertEqual([back.reads, back.dup], [321, 45], 'reads / dup kept');
      _assertEqual(back.more > 0, true, 'some lists dropped');
    },
  },
  {
    name: 'N-572 AC12 gmAggregate — reads, dup, dupPct, dupOver, per-list dup, modules, legacy rows',
    fn: function () {
      const now = Date.parse('2026-12-10T12:00:00Z');
      const row = (m, mod, at) => ({ Message: JSON.stringify(Object.assign({ v: 1 }, m)), Module: mod, OccurredAt: at || '2026-12-09T10:00:00Z' });
      const rows = [
        row({ sid: 's1', req: 30, reads: 20, dup: 4, lists: { Roles: [20, 100, 200, 3], People: [10, 50, 90, 1] } }, 'Reporting'),
        row({ sid: 's2', req: 20, reads: 10, dup: 0, lists: { Roles: [10, 100, 200, 0] } }, 'Command Centre'),
        row({ sid: 's3', req: 5, reads: 10, dup: 2, lists: { Notes: [0, 0, 0, 2] } }, 'Reporting'),
        row({ sid: 's4', req: 8, lists: { Roles: [8, 100, 200] } }, 'People'),                       // pre-N-572 row
        row({ sid: 's5', req: 4, reads: 4, dup: 1 }, ''),                                             // blank Module
        row({ sid: 's6', req: 9, reads: 900, dup: 900 }, 'Reporting', '2026-11-01T10:00:00Z'),        // outside window
      ];
      const a = gmAggregate(rows, now, 7, 1, 10);
      _assertEqual([a.reads, a.dup, a.legacyRows], [44, 7, 1], 'sums; the legacy row counted only in legacyRows');
      _assertEqual(Math.round(a.dupPct * 100) / 100, 15.91, 'dupPct = 7 / 44');
      _assertEqual(a.dupOver, true, 'above 10%');
      _assertEqual(gmAggregate(rows, now, 7, 1, 20).dupOver, false, 'under the build level');
      _assertEqual(gmAggregate(rows, now, 7, 1).dupOver, false, 'never over when dupWatchPct is omitted');
      const byName = {}; a.lists.forEach(l => { byName[l.list] = l; });
      _assertEqual([byName.Roles.dup, byName.People.dup, byName.Notes.dup, byName.Notes.req], [3, 1, 2, 0], 'per-list dup; a dup-only list is shown');
      _assertEqual(a.modules, [
        { module: 'Reporting', pageLoads: 2, reads: 30, dup: 6, dupPct: 20 },
        { module: 'Command Centre', pageLoads: 1, reads: 10, dup: 0, dupPct: 0 },
        { module: '—', pageLoads: 1, reads: 4, dup: 1, dupPct: 25 },
      ], 'grouped by Module, reads desc then name; blank is —; the legacy People row is not a module');
      const legacyOnly = gmAggregate([row({ sid: 'x', req: 3, lists: { Roles: [3, 1, 1] } }, 'People')], now, 7, 1, 10);
      _assertEqual([legacyOnly.reads, legacyOnly.dupPct, legacyOnly.dupOver, legacyOnly.modules.length, legacyOnly.legacyRows], [0, 0, false, 0, 1], 'legacy-only window');
    },
  },
  {
    name: 'N-572 AC13 config — dupWatchPct is 10 under DIAGNOSTICS.metrics',
    fn: function () {
      _assertEqual(CONFIG.DIAGNOSTICS.metrics.dupWatchPct, 10, 'build level (S-4 trigger)');
    },
  },
);
