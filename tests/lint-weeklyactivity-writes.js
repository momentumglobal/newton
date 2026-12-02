// tests/lint-weeklyactivity-writes.js — N-315 guard: WeeklyActivity rows are
// created only through api.js createWeeklyActivity().
//
// createWeeklyActivity derives a missing ProjectIDLookupId from the role,
// verifies the stored value after the create, heals a drop once and reports
// it to Diagnostics. A raw createItem('WeeklyActivity', …) anywhere else
// skips all of that — which is how mobile quick-log came to write every row
// with a blank ProjectID.
//
// Violation: a createItem( call whose first argument is the string
// 'WeeklyActivity' (any quote style), in any js/ file except api.js. Inside
// api.js, exactly one such call is allowed — the one in createWeeklyActivity —
// and the assertion counts it separately. Updates and reads are not flagged.
//
// Pure function over data. tests/run.js passes ALL_SOURCES; the assertion
// skips when it is undefined (browser harness, no filesystem).

var _WA_CREATE_RE = /\bcreateItem\s*\(\s*(['"`])WeeklyActivity\1/;

function lintWeeklyActivityCreates(sources) {
  var out = [];
  Object.keys(sources || {}).sort().forEach(function (file) {
    if (file === 'api.js') return;
    String(sources[file]).split('\n').forEach(function (text, i) {
      if (_WA_CREATE_RE.test(text)) out.push({ file: file, line: i + 1, text: text.trim() });
    });
  });
  return out;
}

// How many raw WeeklyActivity creates a source string holds (api.js: must be 1).
function countWeeklyActivityCreates(src) {
  return String(src || '').split('\n').filter(function (t) { return _WA_CREATE_RE.test(t); }).length;
}

// N-568 (R4-6 / S-1): updates too. Every WeeklyActivity update goes through api-weekly.js
// updateWeeklyActivity(), which recomputes ActivityKey whenever a body moves the row. A raw
// updateItem('WeeklyActivity', ...) is allowed only as counted in WA_UPDATE_ALLOWED: api.js 1 (the
// N-315 heal PATCH, ProjectID only) and api-weekly.js 2 (updateWeeklyActivity itself + the one-off
// backfill's setWeeklyActivityKey; drop to 1 when that is retired). Any other file: each line is a
// violation. An allowed file with a different count is one violation (line 0).
var _WA_UPDATE_RE = /\bupdateItem\s*\(\s*(['"`])WeeklyActivity\1/;
var WA_UPDATE_ALLOWED = { 'api.js': 1, 'api-weekly.js': 2 };

function lintWeeklyActivityUpdates(sources, allowed) {
  var allow = allowed || WA_UPDATE_ALLOWED;
  var out = [];
  Object.keys(sources || {}).sort().forEach(function (file) {
    var hits = [];
    String(sources[file]).split('\n').forEach(function (text, i) {
      if (_WA_UPDATE_RE.test(text)) hits.push({ file: file, line: i + 1, text: text.trim() });
    });
    if (Object.prototype.hasOwnProperty.call(allow, file)) {
      if (hits.length !== allow[file]) out.push({ file: file, line: 0, text: hits.length + ' raw WeeklyActivity updates, expected ' + allow[file] });
    } else {
      out = out.concat(hits);
    }
  });
  return out;
}

// N-568: the token ActivityKey appears only in the files that own the key (the rules, the two
// writers, the one-off key tool and its Data Health card, CONFIG). Everywhere else a write builds its
// body through weeklyFields / weeklyWithKey and never names the column.
var WA_KEY_FILES = ['weekly-activity-logic.js', 'api.js', 'api-weekly.js', 'wa-key-audit.js', 'os-admin.js', 'config.js'];

function lintActivityKeyToken(sources, files) {
  var own = files || WA_KEY_FILES;
  var out = [];
  Object.keys(sources || {}).sort().forEach(function (file) {
    if (own.indexOf(file) !== -1) return;
    String(sources[file]).split('\n').forEach(function (text, i) {
      if (/\bActivityKey\b/.test(text)) out.push({ file: file, line: i + 1, text: text.trim() });
    });
  });
  return out;
}