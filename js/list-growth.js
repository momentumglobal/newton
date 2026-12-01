// js/list-growth.js — N-565 (R4-3 / S-11): list growth telemetry rules.
//
// PURE: no DOM, no Graph, no storage. Data Health (os-admin.js) records one ListGrowth row per month
// (api-admin.js recordListGrowthSnapshot) and renders growth, the "crosses N in ~M months" forecast and the
// recorded revisit triggers from these helpers. Declarations only; loads on admin.html, before os-admin.js.
//
// ListGrowth row (flat, display-name columns): Title = 'YYYY-MM' TEXT (never a date, so the UTC->BST shift
// cannot move a month), RecordedAt = ISO instant, Counts / BaselineBytes = compact JSON objects keyed by list.

// 'YYYY-MM' from the local calendar month (UK time, how the admin reads "this month").
function lgMonthKey(date) {
  const d = date instanceof Date ? date : new Date(date);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}

// 'YYYY-MM' -> a month number that orders across year boundaries; null when the key is not a month.
function lgMonthIndex(key) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(key == null ? '' : key));
  if (!m) return null;
  const mon = Number(m[2]);
  if (mon < 1 || mon > 12) return null;
  return Number(m[1]) * 12 + (mon - 1);
}

// Compact JSON with sorted keys; null / non-finite values are dropped (a failed count is absent, never 0).
function lgJson(obj) {
  const out = {};
  Object.keys(obj || {}).sort().forEach(k => {
    const v = obj[k];
    if (typeof v === 'number' && isFinite(v)) out[k] = v;
  });
  return JSON.stringify(out);
}

// The fields of one new ListGrowth row.
function lgBuildSnapshot(counts, baselineBytes, now) {
  const d = now instanceof Date ? now : new Date(now);
  return {
    Title:         lgMonthKey(d),
    RecordedAt:    d.toISOString(),
    Counts:        lgJson(counts),
    BaselineBytes: lgJson(baselineBytes),
  };
}

function _lgParseObject(text) {
  try {
    const v = JSON.parse(String(text == null ? '' : text));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch (e) {
    return {};
  }
}

// A stored row -> { id, month, monthIdx, recordedAt, counts, baselineBytes }. Never throws.
function lgParseRow(row) {
  const r = row || {};
  return {
    id:            r.id,
    month:         String(r.Title == null ? '' : r.Title),
    monthIdx:      lgMonthIndex(r.Title),
    recordedAt:    String(r.RecordedAt == null ? '' : r.RecordedAt),
    counts:        _lgParseObject(r.Counts),
    baselineBytes: _lgParseObject(r.BaselineBytes),
  };
}

// Ascending [{ monthIdx, value }], one point per month where `value` is a finite number. metric: 'rows'
// reads Counts, 'baselineBytes' reads BaselineBytes. A month recorded twice keeps its earliest row.
function lgSeries(parsedRows, list, metric) {
  const key = metric === 'baselineBytes' ? 'baselineBytes' : 'counts';
  const byMonth = new Map();
  (parsedRows || []).forEach(p => {
    if (p.monthIdx == null) return;
    const v = p[key] ? p[key][list] : undefined;
    if (typeof v !== 'number' || !isFinite(v)) return;
    const seen = byMonth.get(p.monthIdx);
    if (!seen || p.recordedAt < seen.recordedAt) byMonth.set(p.monthIdx, { monthIdx: p.monthIdx, value: v, recordedAt: p.recordedAt });
  });
  return Array.from(byMonth.values()).sort((a, b) => a.monthIdx - b.monthIdx).map(x => ({ monthIdx: x.monthIdx, value: x.value }));
}

// Average change per month across the last `windowN` points. Divides by the month GAP, not the point count,
// so a skipped month does not overstate growth. null with fewer than `minN` points (or fewer than 2).
function lgGrowthPerMonth(series, windowN, minN) {
  const s = series || [];
  if (s.length < Math.max(2, Number(minN) || 2)) return null;
  const w = s.slice(-Math.max(2, Number(windowN) || 2));
  const first = w[0], last = w[w.length - 1];
  const gap = last.monthIdx - first.monthIdx;
  return gap > 0 ? (last.value - first.value) / gap : null;
}

// 0 when already at / over; null when not growing (or no rate); else whole months, rounded up.
function lgMonthsToThreshold(current, perMonth, threshold) {
  if (current >= threshold) return 0;
  if (typeof perMonth !== 'number' || !isFinite(perMonth) || perMonth <= 0) return null;
  return Math.ceil((threshold - current) / perMonth);
}

// One call for the panel. state: 'over' | 'nohistory' | 'flat' | 'far' | 'months'.
function lgForecast(series, current, threshold, cfg) {
  const perMonth = lgGrowthPerMonth(series, cfg.forecastWindow, cfg.forecastMinSnapshots);
  if (typeof current === 'number' && current >= threshold) return { perMonth, state: 'over', months: 0 };
  if (perMonth == null) return { perMonth: null, state: 'nohistory', months: null };
  const months = lgMonthsToThreshold(current, perMonth, threshold);
  if (months == null) return { perMonth, state: 'flat', months: null };
  if (months > cfg.forecastHorizonMonths) return { perMonth, state: 'far', months };
  return { perMonth, state: 'months', months };
}

// values = { rows: { list: n }, baselineBytes: { list: n } }. A trigger with list '*delta' is evaluated once
// per enrolled list. `at: null` on a rows trigger means the default row threshold. A missing value is
// { value: null, reached: false } (not measured, never a pass).
function lgEvaluateTriggers(values, triggers, defaultRowThreshold, enrolledLists) {
  const v = values || {};
  const out = [];
  (triggers || []).forEach(t => {
    const lists = t.list === '*delta' ? (enrolledLists || []) : [t.list];
    lists.forEach(list => {
      const src = t.metric === 'baselineBytes' ? v.baselineBytes : v.rows;
      const raw = src ? src[list] : undefined;
      const value = typeof raw === 'number' && isFinite(raw) ? raw : null;
      const at = t.at == null ? defaultRowThreshold : t.at;
      out.push({ id: t.id, list, metric: t.metric, at, value, reached: value !== null && value >= at, ref: t.ref });
    });
  });
  return out;
}

// { list: rawString } -> { list: string length }. Non-strings (absent entries) are ignored, never 0.
function lgBaselineSizes(entries) {
  const out = {};
  Object.keys(entries || {}).forEach(k => {
    if (typeof entries[k] === 'string') out[k] = entries[k].length;
  });
  return out;
}
