// tests/assert-diag-retention.js — N-564 (R4-2 / S-6): the pure parts of Diagnostics retention
// (js/diag-retention.js) and its CONFIG. The purge loop, audit row, Admin gate and click flow need async
// and stubs, so they run in tests/diag-retention-check.js (Node-side, counted in run.js).
// Loads AFTER tests/assertions.js and pushes into ASSERTIONS.

function _n564Now() { return Date.UTC(2026, 11, 1, 12, 0, 0); }
function _n564Ago(days, extraMs) { return new Date(_n564Now() - days * 86400000 - (extraMs || 0)).toISOString(); }

ASSERTIONS.push(
  {
    name: 'N-564 AC1 CONFIG.DIAGNOSTICS — retention 90 days, 1,000 per run, chunks of 10, no new top-level key',
    fn: function () {
      _assertEqual(CONFIG.DIAGNOSTICS.retentionDays, 90, 'retentionDays');
      _assertEqual(CONFIG.DIAGNOSTICS.purgeMaxPerRun, 1000, 'purgeMaxPerRun');
      _assertEqual(CONFIG.DIAGNOSTICS.purgeChunkSize, 10, 'purgeChunkSize');
      _assertEqual(Object.prototype.hasOwnProperty.call(CONFIG, 'DIAGNOSTICS_RETENTION'), false, 'nothing new at top level');
    },
  },
  {
    name: 'N-564 AC2 drSelectPurgeable — 91 days old is eligible; 89 and exactly 90 are not; status / ErrorType never exclude',
    fn: function () {
      const rows = [
        { id: '1', OccurredAt: _n564Ago(91), Status: 'new', ErrorType: 'error' },
        { id: '2', OccurredAt: _n564Ago(89), Status: 'new' },
        { id: '3', OccurredAt: _n564Ago(90), Status: 'acknowledged' },
        { id: '4', OccurredAt: _n564Ago(120), Status: 'info', ErrorType: 'metrics' },
        { id: '5', OccurredAt: _n564Ago(200), Status: 'new', ErrorType: 'scope-shadow' },
        { id: '6', OccurredAt: _n564Ago(90, 1), Status: 'audit', ErrorType: 'purge' },
      ];
      const s = drSelectPurgeable(rows, _n564Now(), 90);
      _assertEqual(s.ids, ['5', '4', '1', '6'], 'eligible, oldest first (90 days + 1 ms counts, exactly 90 does not)');
      _assertEqual(s.eligible, 4, 'eligible count');
      _assertEqual(s.total, 6, 'total');
    },
  },
  {
    name: 'N-564 AC3 drSelectPurgeable — empty, missing or unparseable OccurredAt is kept and counted unreadable',
    fn: function () {
      const rows = [
        { id: '1', OccurredAt: '' }, { id: '2' }, { id: '3', OccurredAt: 'not a date' },
        { id: '4', OccurredAt: null }, { id: '5', OccurredAt: _n564Ago(100) },
      ];
      const s = drSelectPurgeable(rows, _n564Now(), 90);
      _assertEqual(s.ids, ['5'], 'only the readable old row');
      _assertEqual(s.unreadable, 4, 'unreadable');
    },
  },
  {
    name: 'N-564 AC4 drSelectPurgeable — oldest first, ties by id, oldest and cutoff reported, empty input is zeros',
    fn: function () {
      const same = _n564Ago(95);
      const rows = [
        { id: '30', OccurredAt: same }, { id: '4', OccurredAt: same }, { id: '9', OccurredAt: _n564Ago(300) },
      ];
      const s = drSelectPurgeable(rows, _n564Now(), 90);
      _assertEqual(s.ids, ['9', '4', '30'], 'oldest first; tie broken by numeric id');
      _assertEqual(s.oldestIso, _n564Ago(300), 'oldestIso');
      _assertEqual(s.cutoffIso, new Date(_n564Now() - 90 * 86400000).toISOString(), 'cutoffIso');
      const e = drSelectPurgeable([], _n564Now(), 90);
      _assertEqual([e.ids, e.total, e.eligible, e.unreadable, e.oldestIso], [[], 0, 0, 0, ''], 'empty');
      _assertEqual(drSelectPurgeable(null, _n564Now(), 90).eligible, 0, 'null input');
    },
  },
  {
    name: 'N-564 AC5 drPlanRun — caps the run oldest first; a bad cap means all',
    fn: function () {
      const ids = Array.from({ length: 2500 }, function (_, i) { return String(i); });
      const a = drPlanRun(ids, 1000);
      _assertEqual([a.run.length, a.remaining, a.run[0], a.run[999]], [1000, 1500, '0', '999'], '2500 / 1000');
      const b = drPlanRun(ids.slice(0, 40), 1000);
      _assertEqual([b.run.length, b.remaining], [40, 0], 'fewer than the cap');
      _assertEqual(drPlanRun(ids.slice(0, 5), 0).run.length, 5, 'cap 0');
      _assertEqual(drPlanRun(ids.slice(0, 5), NaN).run.length, 5, 'cap NaN');
      _assertEqual(drPlanRun(ids.slice(0, 5), undefined).run.length, 5, 'cap undefined');
    },
  },
  {
    name: 'N-564 AC6 drChunk — 25 ids by 10 is 10/10/5; size below 1 is 1',
    fn: function () {
      const ids = Array.from({ length: 25 }, function (_, i) { return i; });
      _assertEqual(drChunk(ids, 10).map(function (c) { return c.length; }), [10, 10, 5], '10/10/5');
      _assertEqual(drChunk([1, 2, 3], 0).length, 3, 'size 0 becomes 1');
      _assertEqual(drChunk([], 10), [], 'empty');
    },
  },
  {
    name: 'N-564 AC9 drAuditMessage — valid JSON, v 1, the five fields',
    fn: function () {
      const m = JSON.parse(drAuditMessage({ days: 90, cutoffIso: '2026-09-02T12:00:00.000Z', deleted: 7, failed: 1, remaining: 3 }));
      _assertEqual(m, { v: 1, days: 90, cutoff: '2026-09-02T12:00:00.000Z', deleted: 7, failed: 1, remaining: 3 }, 'message');
    },
  }
);
