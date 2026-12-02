// tests/lint-etag-writes.js — N-571 (R4-9 / S-2) guard: every Roles / WeeklyActivity update that a
// user starts carries the row's eTag as it was opened (If-Match), so a change made by someone else in
// between is refused instead of overwritten.
//
// Checked calls (a function DEFINITION of the same name is not a call): updateRoleWithHistory(,
// applyRoleStageChange(, updateWeeklyActivity(, saveWeeklyRow(, and a raw updateItem('Roles' / updateItem(
// 'WeeklyActivity'. Violation: such a call whose argument text (up to its closing parenthesis) does not
// name `ifMatch`. ETAG_WRITE_ALLOWED lists the blind writes on purpose, per file and call, with the count
// allowed and the reason; an allowed entry with a different count is one violation (line 0).
//
// Pure function over data. tests/run.js passes ALL_SOURCES (js/) and MCP_SOURCES (mcp/); the assertions
// skip when they are undefined (browser harness, no filesystem).

var _ETAG_CALL_RES = [
  { name: 'updateRoleWithHistory', re: /\bupdateRoleWithHistory\s*\(/g },
  { name: 'applyRoleStageChange', re: /\bapplyRoleStageChange\s*\(/g },
  { name: 'updateWeeklyActivity', re: /\bupdateWeeklyActivity\s*\(/g },
  { name: 'saveWeeklyRow', re: /\bsaveWeeklyRow\s*\(/g },
  { name: "updateItem('Roles'", re: /\bupdateItem\s*\(\s*(['"`])Roles\1/g },
  { name: "updateItem('WeeklyActivity'", re: /\bupdateItem\s*\(\s*(['"`])WeeklyActivity\1/g },
];

var ETAG_WRITE_ALLOWED = {
  'api-headcount.js': { 'updateRoleWithHistory': { count: 1, reason: 'syncRoleOpenDate: a system write, stays blind (N-571 D2)' } },
  'api.js': { "updateItem('WeeklyActivity'": { count: 1, reason: 'the N-315 ProjectID heal PATCH, straight after its own create (N-571 D3)' } },
};

// The text of a call's arguments: from the '(' at openIdx to its matching ')'. Strings and comments
// are skipped well enough for this codebase's call sites; an unbalanced call returns the rest of the file.
function _etagCallArgs(src, openIdx) {
  var depth = 0, i = openIdx, quote = null;
  for (; i < src.length; i++) {
    var ch = src[i];
    if (quote) {
      if (ch === '\\') { i++; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '/' && src[i + 1] === '/') { var nl = src.indexOf('\n', i); i = nl === -1 ? src.length : nl; continue; }
    if (ch === '(') depth++;
    else if (ch === ')') { depth--; if (depth === 0) return src.slice(openIdx, i + 1); }
  }
  return src.slice(openIdx);
}

function lintETagWrites(sources, allowed) {
  var allow = allowed || ETAG_WRITE_ALLOWED;
  var out = [];
  Object.keys(sources || {}).sort().forEach(function (file) {
    var src = String(sources[file]);
    var blind = {};
    _ETAG_CALL_RES.forEach(function (c) {
      c.re.lastIndex = 0;
      var m;
      while ((m = c.re.exec(src)) !== null) {
        var before = src.slice(Math.max(0, m.index - 9), m.index);
        if (/function\s+$/.test(before)) continue;   // the definition, not a call
        var lineStart = src.lastIndexOf('\n', m.index) + 1;
        if (/^\s*\/\//.test(src.slice(lineStart, m.index))) continue;   // inside a // comment
        var open = src.indexOf('(', m.index);
        if (/\bifMatch\b/.test(_etagCallArgs(src, open))) continue;
        var line = src.slice(0, m.index).split('\n').length;
        (blind[c.name] = blind[c.name] || []).push({ file: file, line: line, text: src.slice(lineStart, src.indexOf('\n', m.index) === -1 ? src.length : src.indexOf('\n', m.index)).trim() });
      }
    });
    var fileAllow = Object.prototype.hasOwnProperty.call(allow, file) ? allow[file] : {};
    Object.keys(fileAllow).forEach(function (name) {
      var n = (blind[name] || []).length;
      if (n !== fileAllow[name].count) out.push({ file: file, line: 0, text: n + ' blind ' + name + ' call(s), expected ' + fileAllow[name].count + ' (' + fileAllow[name].reason + ')' });
      delete blind[name];
    });
    Object.keys(blind).forEach(function (name) { out = out.concat(blind[name]); });
  });
  return out;
}
