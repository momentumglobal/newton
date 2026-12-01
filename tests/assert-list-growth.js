// tests/assert-list-growth.js — N-565 (R4-3 / S-11): the pure parts of list growth telemetry
// (js/list-growth.js) and CONFIG.LIST_GROWTH. The record / Admin gate / Data Health checks need async and
// stubs, so they run in tests/list-growth-check.js (Node-side, counted in run.js).
// Loads AFTER tests/assertions.js and pushes into ASSERTIONS.

function _n565Row(month, counts, baselines, rec) {
  return lgParseRow({ id: month, Title: month, RecordedAt: rec || (month + '-05T09:00:00.000Z'),
    Counts: JSON.stringify(counts || {}), BaselineBytes: JSON.stringify(baselines || {}) });
}

ASSERTIONS.push(
  {
    name: 'N-565 AC1 CONFIG.LIST_GROWTH — window 3, min 2, horizon 60, the three triggers; 4,000 is not repeated',
    fn: function () {
      const c = CONFIG.LIST_GROWTH;
      _assertEqual([c.forecastWindow, c.forecastMinSnapshots, c.forecastHorizonMonths], [3, 2, 60], 'forecast parameters');
      _assertEqual(c.triggers.map(t => [t.id, t.list, t.metric, t.at]),
        [['wa-rows', 'WeeklyActivity', 'rows', 1500], ['pl-rows', 'Placements', 'rows', null], ['delta-bytes', '*delta', 'baselineBytes', 1048576]], 'triggers');
      _assertEqual(CONFIG.LIST_ROW_COUNT_WARNING_THRESHOLD, 4000, 'the forecast threshold stays the existing constant');
      _assertEqual(FIELD_ALIASES.ListGrowth, {}, 'ListGrowth registered as {}');
      _assertEqual(CONFIG.LIST_FIELDS.ListGrowth, ['Title', 'RecordedAt', 'Counts', 'BaselineBytes'], 'ListGrowth projection');
    },
  },
  {
    name: 'N-565 AC2 lgMonthKey / lgMonthIndex — zero-padded months; ordering across a year boundary',
    fn: function () {
      _assertEqual(lgMonthKey(new Date(2026, 0, 15)), '2026-01', 'January is -01');
      _assertEqual(lgMonthKey(new Date(2026, 11, 1)), '2026-12', 'December');
      _assertEqual(lgMonthIndex('2027-01') - lgMonthIndex('2026-12'), 1, 'one month apart across the year');
      _assertEqual([lgMonthIndex('nope'), lgMonthIndex(''), lgMonthIndex(null), lgMonthIndex('2026-13')], [null, null, null, null], 'not a month');
    },
  },
  {
    name: 'N-565 AC3 lgBuildSnapshot / lgParseRow — null counts dropped, sorted JSON; bad JSON never throws',
    fn: function () {
      const s = lgBuildSnapshot({ Roles: 10, Bad: null, Alpha: 3 }, { WeeklyActivity: 100 }, new Date(2026, 11, 1, 10, 0, 0));
      _assertEqual(s.Title, '2026-12', 'Title');
      _assertEqual(s.Counts, '{"Alpha":3,"Roles":10}', 'sorted, null dropped');
      _assertEqual(s.BaselineBytes, '{"WeeklyActivity":100}', 'baselines');
      _assertEqual(typeof s.RecordedAt === 'string' && !isNaN(Date.parse(s.RecordedAt)), true, 'ISO RecordedAt');
      _assertEqual(lgBuildSnapshot({ A: 1 }, {}, new Date(2026, 11, 1)).BaselineBytes, '{}', 'no baselines -> {}');
      const bad = lgParseRow({ id: '9', Title: '2026-12', Counts: '{oops', BaselineBytes: '[1,2]' });
      _assertEqual([bad.counts, bad.baselineBytes, bad.monthIdx], [{}, {}, lgMonthIndex('2026-12')], 'bad JSON -> empty objects');
      _assertEqual(lgParseRow(null).counts, {}, 'null row');
    },
  },
  {
    name: 'N-565 AC4 lgGrowthPerMonth — null under 2 points; 100/160/220 -> 60; gap-divided; last 3 only; falling is negative',
    fn: function () {
      const ser = pts => pts.map(p => ({ monthIdx: p[0], value: p[1] }));
      _assertEqual(lgGrowthPerMonth(ser([]), 3, 2), null, 'no points');
      _assertEqual(lgGrowthPerMonth(ser([[0, 100]]), 3, 2), null, 'one point');
      _assertEqual(lgGrowthPerMonth(ser([[0, 100], [1, 160], [2, 220]]), 3, 2), 60, 'three points');
      _assertEqual(lgGrowthPerMonth(ser([[0, 100], [2, 160]]), 3, 2), 30, 'a skipped month divides by the gap');
      _assertEqual(lgGrowthPerMonth(ser([[0, 0], [1, 1000], [2, 1010], [3, 1020], [4, 1030]]), 3, 2), 10, 'only the last 3 points');
      _assertEqual(lgGrowthPerMonth(ser([[0, 200], [1, 150]]), 3, 2), -50, 'falling');
      _assertEqual(lgGrowthPerMonth(ser([[0, 1], [1, 2]]), 3, 3), null, 'minN 3 with 2 points');
    },
  },
  {
    name: 'N-565 AC5 lgMonthsToThreshold — 3900 at 50/month -> 2; at/over -> 0; no or negative rate -> null; rounds up',
    fn: function () {
      _assertEqual(lgMonthsToThreshold(3900, 50, 4000), 2, '3900 @ 50');
      _assertEqual(lgMonthsToThreshold(3901, 50, 4000), 2, 'rounds up (1.98)');
      _assertEqual(lgMonthsToThreshold(3950, 30, 4000), 2, 'rounds up (1.67)');
      _assertEqual(lgMonthsToThreshold(4000, 50, 4000), 0, 'exactly at');
      _assertEqual(lgMonthsToThreshold(4200, -5, 4000), 0, 'over wins over a bad rate');
      _assertEqual([lgMonthsToThreshold(100, 0, 4000), lgMonthsToThreshold(100, -3, 4000), lgMonthsToThreshold(100, null, 4000)], [null, null, null], 'not growing');
    },
  },
  {
    name: 'N-565 AC6 lgEvaluateTriggers — 1,499 vs 1,500; Placements uses 4,000; *delta per enrolled list; 1 MB boundary; missing value',
    fn: function () {
      const T = CONFIG.LIST_GROWTH.triggers;
      const ev = (rows, bytes) => lgEvaluateTriggers({ rows: rows, baselineBytes: bytes }, T, 4000, ['WeeklyActivity', 'Placements']);
      const find = (r, id, list) => r.find(x => x.id === id && (!list || x.list === list));
      _assertEqual(find(ev({ WeeklyActivity: 1499 }, {}), 'wa-rows').reached, false, '1,499 not reached');
      _assertEqual(find(ev({ WeeklyActivity: 1500 }, {}), 'wa-rows').reached, true, '1,500 reached');
      _assertEqual(find(ev({ Placements: 3999 }, {}), 'pl-rows').at, 4000, 'Placements default threshold');
      _assertEqual(find(ev({ Placements: 3999 }, {}), 'pl-rows').reached, false, 'Placements 3,999');
      _assertEqual(find(ev({ Placements: 4000 }, {}), 'pl-rows').reached, true, 'Placements 4,000');
      const d = ev({}, { WeeklyActivity: 1048575, Placements: 1048576 }).filter(x => x.id === 'delta-bytes');
      _assertEqual(d.map(x => [x.list, x.reached]), [['WeeklyActivity', false], ['Placements', true]], 'one result per enrolled list, 1 MB boundary');
      const m = find(ev({}, {}), 'wa-rows');
      _assertEqual([m.value, m.reached], [null, false], 'missing value is not a pass');
    },
  },
  {
    name: 'N-565 AC7 lgBaselineSizes / lgSeries — string lengths only; earliest row per month; non-numeric skipped',
    fn: function () {
      _assertEqual(lgBaselineSizes({ A: 'abcd', B: null, C: 12, D: '' }), { A: 4, D: 0 }, 'string lengths, others ignored');
      _assertEqual(lgBaselineSizes(null), {}, 'null');
      const rows = [
        _n565Row('2026-12', { Roles: 20 }, {}, '2026-12-03T09:00:00.000Z'),
        _n565Row('2026-11', { Roles: 10 }),
        _n565Row('2026-12', { Roles: 99 }, {}, '2026-12-09T09:00:00.000Z'),
        _n565Row('2026-10', { Other: 1 }),
        lgParseRow({ id: 'x', Title: 'junk', Counts: '{"Roles":5}' }),
      ];
      const s = lgSeries(rows, 'Roles', 'rows');
      _assertEqual(s.map(p => p.value), [10, 20], 'ascending, earliest of a duplicated month, junk and missing skipped');
      _assertEqual(lgSeries([_n565Row('2026-11', {}, { WeeklyActivity: 400000 })], 'WeeklyActivity', 'baselineBytes').map(p => p.value), [400000], 'baselineBytes metric');
    },
  },
  {
    name: 'N-565 AC11 lgForecast — states: nohistory, flat, months, far, over',
    fn: function () {
      const c = CONFIG.LIST_GROWTH;
      const s = (a, b) => [{ monthIdx: 0, value: a }, { monthIdx: 1, value: b }];
      _assertEqual(lgForecast([{ monthIdx: 0, value: 5 }], 5, 4000, c).state, 'nohistory', 'one snapshot');
      _assertEqual(lgForecast(s(100, 100), 100, 4000, c).state, 'flat', 'flat');
      _assertEqual(lgForecast(s(100, 90), 90, 4000, c).state, 'flat', 'falling');
      const m = lgForecast(s(3800, 3900), 3900, 4000, c);
      _assertEqual([m.state, m.months, m.perMonth], ['months', 1, 100], 'months');
      _assertEqual(lgForecast(s(0, 1), 1, 4000, c).state, 'far', '3,999 months is over the horizon');
      _assertEqual(lgForecast(s(100, 160), 4000, 4000, c).state, 'over', 'at the threshold');
      _assertEqual(lgForecast([], 4500, 4000, c).state, 'over', 'over without any history');
    },
  }
);
