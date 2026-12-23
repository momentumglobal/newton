// js/weekly-activity-logic.js — N-548 (AMCP-4): the weekly-activity rules, DOM-free.
//
// One rule set for every writer of a WeeklyActivity row: the single-role form (forms-weekly.js),
// the bulk grid (bulk-activity.js) and the Newton for Claude
// log_weekly_activity tool (mcp/newton-write-tools.js). Declarations only — no DOM, no Graph, nothing
// runs at load. Loads after utils.js and before forms-weekly.js / bulk-activity.js
// in reporting.html and mobile.html, and in CONFIG.MCP.scripts. Runtime dependencies (call time only):
// getISOWeek / isoDate / spDateIn / addDaysISO / sundayOnOrAfterISO (utils.js), tpList (api.js).
// N-568 adds the ActivityKey rules (bottom of the file).
//
// Conventions kept exactly as the UIs always had them (specs/N-548.md Gotchas):
//  * WeekEndingDate is the SUNDAY of the week. Yeare is the ISO week-year, weeklyYear(day) (N-627), and
//    WeekNumber is getISOWeek(day) — never new Date(...).getFullYear(), which shifts a boundary day under BST (N-129).
//  * Field names are ASYMMETRIC: write Yeare / InterviewTwoPlus; the same values read back as Year /
//    Interview2Plus (FIELD_ALIASES.WeeklyActivity). `key` is the read name, `writeKey` the write name.

// The nine funnel counts, in funnel order. label = the bulk-grid column head; name = the full label.
const WEEKLY_COUNT_FIELDS = [
  { key: 'Outreach',       writeKey: 'Outreach',         label: 'Outreach',  name: 'Outreach' },
  { key: 'Responses',      writeKey: 'Responses',        label: 'Responses', name: 'Responses' },
  { key: 'Screened',       writeKey: 'Screened',         label: 'Screened',  name: 'Screened' },
  { key: 'Submitted',      writeKey: 'Submitted',        label: 'Submitted', name: 'Submitted' },
  { key: 'Interview1',     writeKey: 'Interview1',       label: 'IV1',       name: 'Interview 1' },
  { key: 'Interview2Plus', writeKey: 'InterviewTwoPlus', label: 'IV2+',      name: 'Interview 2+' },
  { key: 'FinalInterview', writeKey: 'FinalInterview',   label: 'Final IV',  name: 'Final interview' },
  { key: 'Offers',         writeKey: 'Offers',           label: 'Offers',    name: 'Offers' },
  { key: 'Hires',          writeKey: 'Hires',            label: 'Hires',     name: 'Hires' },
];

// Which Talent Partner a weekly row is written against. Prefers the signed-in user when they are one
// of the role's owners, so a TP logging their own week is always attributed to them; otherwise the
// first listed owner. Returns null when the role has NO owner — the caller must render that row
// disabled and exclude it from the save rather than attributing someone else's week to the user.
// (N-147 / N-237b; moved here from bulk-activity.js by N-548, body unchanged.)
function resolveRowTalentPartner(roleTalentPartnerValue, currentUserEmail) {
  const list = tpList(roleTalentPartnerValue);
  if (!list.length) return null;
  const me = String(currentUserEmail || '').trim().toLowerCase();
  return (me && list.includes(me)) ? me : list[0];
}

// One row per role x TalentPartner x week; the bulk grid's lookup key (role id | lower-case TP).
function weeklyRowKey(roleId, tpEmail) {
  return `${String(roleId === undefined || roleId === null ? '' : roleId)}|${String(tpEmail || '').trim().toLowerCase()}`;
}

// The stored row for a role x TP x week among `rows` (one role's WeeklyActivity rows, read names).
// { kind: 'none' | 'one' | 'many', row }. The week matches on the stored day string (spDateIn), so a
// row stored off-Sunday is not matched — as the bulk grid, whose lookup is an exact-date read.
function weeklyFindExisting(rows, roleId, tpEmail, sunday) {
  const key = weeklyRowKey(roleId, tpEmail);
  const hits = (rows || []).filter(r => {
    if (!r) return false;
    const rid = String(r.RoleIDLookupId || r.RoleID || '');
    return weeklyRowKey(rid, r.TalentPartner) === key
      && (r.WeekEndingDate ? spDateIn(r.WeekEndingDate) : null) === sunday;
  });
  return { kind: hits.length === 0 ? 'none' : (hits.length === 1 ? 'one' : 'many'), row: hits[0] || null };
}

// The Sunday a user-given week means. `input`: 'YYYY-MM-DD' (any day -> the Sunday on/after it),
// 'this week', 'last week', or blank (= this week). `today` = 'YYYY-MM-DD'. String maths only (F-12).
function weeklyResolveWeek(input, today) {
  const raw = String(input === undefined || input === null ? '' : input).trim().toLowerCase();
  const thisSunday = sundayOnOrAfterISO(today);
  if (!raw || raw === 'this week') return thisSunday;
  if (raw === 'last week') return addDaysISO(thisSunday, -7);
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw) && addDaysISO(raw, 0) === raw) return sundayOnOrAfterISO(raw);
  throw new Error('The week must be a date (YYYY-MM-DD), "this week" or "last week".');
}

// N-627: the ISO week-year of a 'YYYY-MM-DD' day, the year that goes with getISOWeek(day). It is the
// year of that week's Thursday, so 2027-01-03 is in 2026 (week 53). String maths only (F-12).
function weeklyYear(day) {
  return Number(addDaysISO(sundayOnOrAfterISO(day), -3).slice(0, 4));
}

// A message when `sunday` is a week that has not ended yet beyond this one (weeks ahead are never
// logged); null when it is this week or earlier.
function weeklyWeekRefusal(sunday, today) {
  return sunday > sundayOnOrAfterISO(today)
    ? 'That week is in the future. Newton takes activity for this week or earlier.'
    : null;
}

// Strict counts for the Claude tool: only the supplied ones, each a whole number >= 0.
// `raw` is keyed by WEEKLY_COUNT_FIELDS key. -> { ok, counts, errors }.
function weeklyCleanCounts(raw) {
  const counts = {};
  const errors = [];
  WEEKLY_COUNT_FIELDS.forEach(f => {
    const v = raw ? raw[f.key] : undefined;
    if (v === undefined || v === null) return;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) {
      errors.push(`${f.name} must be a whole number, 0 or more.`);
      return;
    }
    counts[f.key] = v;
  });
  return { ok: errors.length === 0, counts, errors };
}

// The body of a WeeklyActivity create, shared by every writer. `counts` is keyed by `key` and
// coerced the way the forms always did (parseInt || 0). projectId may be omitted (mobile quick-log:
// createWeeklyActivity derives it from the role). `now` = the write instant, an ISO string.
function weeklyFields({ projectId, roleId, tpEmail, weekEnding, counts, now }) {
  const fields = {};
  if (projectId !== undefined && projectId !== null) fields.ProjectIDLookupId = parseInt(projectId, 10);
  fields.RoleIDLookupId = parseInt(roleId, 10);
  fields.TalentPartner  = tpEmail || undefined;
  fields.Yeare          = weeklyYear(weekEnding);
  fields.WeekNumber     = getISOWeek(weekEnding);
  fields.WeekEndingDate = isoDate(weekEnding);
  WEEKLY_COUNT_FIELDS.forEach(f => {
    fields[f.writeKey] = parseInt(counts && counts[f.key], 10) || 0;
  });
  fields.SubmittedAt = now;
  const key = weeklyActivityKey(roleId, tpEmail, weekEnding);   // N-568: omitted when null, never sent blank
  if (key) fields.ActivityKey = key;
  return fields;
}

// The body of an edit from the Claude tool: only the supplied counts (by write name) + SubmittedAt.
// An edit never moves a row to another role, person or week.
function weeklyEditFields(counts, now) {
  const fields = {};
  WEEKLY_COUNT_FIELDS.forEach(f => {
    if (counts && counts[f.key] !== undefined && counts[f.key] !== null) fields[f.writeKey] = Number(counts[f.key]);
  });
  fields.SubmittedAt = now;
  return fields;
}

// Should the user be prompted to record a placement? A saved Hires > 0 on a create, or Hires rising
// on an edit.
function weeklyHiresTrigger({ isCreate, before, after }) {
  const a = Number(after) || 0;
  return a > 0 && (!!isCreate || a > (Number(before) || 0));
}

// ── N-568 (R4-6 / S-1): the ActivityKey idempotency key ───────────────
// One WeeklyActivity row per role x Talent Partner x week, enforced by SharePoint ("Enforce unique values"
// on ActivityKey; case-insensitive, and blank values never clash — specs/N-568-spike.md).
// Key = roleId|tpEmail (trimmed, lower-case)|day, where day is the 'YYYY-MM-DD' of WeekEndingDate AS
// STORED — the same match rule as weeklyFindExisting. A row missing any part has no key (null).
const WEEKLY_KEY_SEP = '|';
const WEEKLY_KEY_FIELDS = ['RoleIDLookupId', 'TalentPartner', 'WeekEndingDate'];
const WEEKLY_DUPLICATE_MESSAGE = 'This role already has activity logged for this Talent Partner and week. Edit that entry instead.';

// `day` may be a day string or a stored ISO datetime; only its leading YYYY-MM-DD is used.
function weeklyActivityKey(roleId, tpEmail, day) {
  const r = parseInt(roleId, 10);
  const tp = String(tpEmail === undefined || tpEmail === null ? '' : tpEmail).trim().toLowerCase();
  const d = day ? spDateIn(day) : null;
  if (!(r > 0) || !tp || !d) return null;
  return [String(r), tp, d].join(WEEKLY_KEY_SEP);
}

// The key a stored row (read names) should carry.
function weeklyActivityKeyForRow(row) {
  if (!row) return null;
  return weeklyActivityKey(row.RoleIDLookupId || row.RoleID, row.TalentPartner, row.WeekEndingDate);
}

// The first row among `rows` whose computed key is `key`, skipping the row `ignoreId` (an edit's own row).
// Computed, not the stored ActivityKey: rows written before N-568 carry none until the backfill.
function weeklyFindByKey(rows, key, ignoreId) {
  if (!key) return null;
  const k = String(key).toLowerCase();
  const skip = ignoreId === undefined || ignoreId === null ? null : String(ignoreId);
  return (rows || []).find(r => r && String(r.id) !== skip && weeklyActivityKeyForRow(r) === k) || null;
}

// 'none' | 'all' | 'partial': which of the three key fields a write body carries.
function weeklyKeyFieldsIn(fields) {
  const n = WEEKLY_KEY_FIELDS.filter(k => !!fields && Object.prototype.hasOwnProperty.call(fields, k)).length;
  return n === 0 ? 'none' : (n === WEEKLY_KEY_FIELDS.length ? 'all' : 'partial');
}

// A copy of a create body with ActivityKey recomputed from the body itself (a caller's value is
// replaced; no key -> the field is left out, never sent blank).
function weeklyWithKey(fields) {
  const out = { ...fields };
  delete out.ActivityKey;
  const key = weeklyActivityKey(out.RoleIDLookupId, out.TalentPartner, out.WeekEndingDate);
  if (key) out.ActivityKey = key;
  return out;
}

// The nine counts (write names) + SubmittedAt + Source of a body: what a create that hit an existing
// week writes onto that row instead (the row's role, person and week are already right).
function weeklyCountsOnly(fields) {
  const out = {};
  WEEKLY_COUNT_FIELDS.map(f => f.writeKey).concat(['SubmittedAt', 'Source']).forEach(k => {
    if (fields && fields[k] !== undefined) out[k] = fields[k];
  });
  return out;
}

// N-570: true when a stored row (read names) already holds the counts of a create body (write names), so
// a create refused by the unique key after a retry is our own earlier attempt, not someone else's entry.
// Missing / blank counts are 0. SubmittedAt, Source, role and project are not compared.
function weeklyCountsMatch(sent, row) {
  if (!sent || !row) return false;
  return WEEKLY_COUNT_FIELDS.every(f => (Number(sent[f.writeKey]) || 0) === (Number(row[f.key]) || 0));
}

// The error every WeeklyActivity writer throws for "this role / Talent Partner / week is already logged".
// noRetry: optimisticWrite shows the message without a Retry that would only fail the same way.
function weeklyDuplicateError(existingId) {
  const e = new Error(WEEKLY_DUPLICATE_MESSAGE);
  e.duplicate = true;
  e.noRetry = true;
  e.existingId = existingId === undefined ? null : existingId;
  return e;
}
