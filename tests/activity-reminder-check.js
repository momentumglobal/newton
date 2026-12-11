// tests/activity-reminder-check.js - N-604 (AR-1, epic N-603): Node-side checks of runActivityReminderClear
// (js/api-activity-reminder.js), the once-per-page-load clearing of a Talent Partner's own Activity Reminder from the bell.
// Run by tests/run.js after tests/list-growth-check.js, in the same totals and exit code. They need async and stubs, so the
// synchronous ASSERTIONS list cannot hold them; the pure rules and the wiring are in tests/assert-activity-reminder.js.
//
// Each check builds a fresh vm context holding the REAL js/config.js, utils.js, headcount.js, graph-client.js, api.js,
// activity-reminder-config.js, activity-reminder.js and api-activity-reminder.js, with the Graph reads and the one clearing
// write replaced by an in-memory Notifications list. "Today" is Monday 2026-12-14 unless a check sets opts.today, so this week's
// Sunday is 2026-12-20 and the oldest week still checked (STALE_WEEKS = 1) is 2026-12-13. Nothing touches a network.
// Addendum 1 (8 Dec 2026): only the newest reminder stays; an earlier week's reminder is cleared with no read for it (AC17).
//
// run() resolves [{ name, ok, message }].
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const JS = path.join(__dirname, '..', 'js');
const ME = 'ann@mg.test', OTHER = 'ben@mg.test';
const WK = '2026-12-13', OLD = '2026-12-06';
const KEY = (email, week) => 'ar:activityReminder:' + email + ':' + week;

function eq(a, b, msg) {
  const ja = JSON.stringify(a), jb = JSON.stringify(b);
  if (ja !== jb) throw new Error(`${msg}: expected ${jb}, got ${ja}`);
}
function note(id, email, key, extra) {
  return Object.assign({ id: String(id), RecipientEmail: email, TriggerType: 'activityReminder', TriggerKey: key, Status: 'active' }, extra || {});
}
const role = (id, stage, tp) => ({ id: String(id), Stage: stage, TalentPartner: tp });
const act = (roleId, week) => ({ RoleIDLookupId: String(roleId), WeekEndingDate: week + 'T12:00:00Z' });   // N-617: the isoDate() shape

// opts: { notes, roles, weekRows: { week: [rows] }, email, today, ghost, notesThrows, rolesThrows }
function makeCtx(opts = {}) {
  const log = { reads: [], roleReads: 0, weekReads: [], updates: [], bells: 0, ghostGate: 0 };
  const sb = { console: { log() {}, warn() {}, error() {}, debug() {}, info() {} }, navigator: { userAgent: 'test-agent' }, setTimeout, clearTimeout };
  vm.createContext(sb);
  const load = f => vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), sb, { filename: f });
  ['config.js', 'utils.js', 'headcount.js', 'graph-client.js', 'api.js', 'activity-reminder-config.js', 'activity-reminder.js', 'api-activity-reminder.js'].forEach(load);
  const notes = (opts.notes || []).map(n => Object.assign({}, n));
  Object.assign(sb, {
    localDayISO: () => opts.today || '2026-12-14',
    getCurrentUser: () => ({ email: opts.email === undefined ? 'Ann@MG.test' : opts.email }),
    getGhostUser: () => !!opts.ghost,
    _ensureGhostGate: async () => { log.ghostGate++; },
    getItems: async (list, filter) => {
      log.reads.push([list, filter]);
      if (opts.notesThrows) throw new Error('graph down');
      // The filter is always "RecipientEmail eq '<email>' and Status eq 'active'": serve exactly that.
      const m = /RecipientEmail eq '([^']*)'/.exec(filter || '');
      return notes.filter(n => n.RecipientEmail === (m && m[1]) && n.Status === 'active').map(n => Object.assign({}, n));
    },
    getRolesForUser: async () => { log.roleReads++; if (opts.rolesThrows) throw new Error('roles down'); return (opts.roles || []).map(r => Object.assign({}, r)); },
    getWeeklyActivityForWeek: async w => { log.weekReads.push(w); return ((opts.weekRows || {})[w] || []).map(r => Object.assign({}, r)); },
    updateItem: async (list, id, fields) => { log.updates.push([list, id, fields]); const n = notes.find(x => x.id === String(id)); if (n) Object.assign(n, fields); return {}; },
    renderNotificationBell: async () => { log.bells++; },
  });
  sb.__log = log;
  sb.__notes = notes;
  return sb;
}

async function run() {
  const results = [];
  async function check(name, fn) {
    try { await fn(); results.push({ name: 'N-604 ' + name, ok: true }); }
    catch (e) { results.push({ name: 'N-604 ' + name, ok: false, message: e.message }); }
  }

  await check('AC12 no reminder rows: one read of the user\'s own active rows (lower-cased), nothing else read or written', async () => {
    const sb = makeCtx({ notes: [note(1, OTHER, KEY(OTHER, WK)), note(2, ME, 'onb:onbDue:ann@mg.test:2026-12-14', { TriggerType: 'onbDue' })] });
    await sb.runActivityReminderClear();
    eq(sb.__log.reads, [['Notifications', "fields/RecipientEmail eq 'ann@mg.test' and fields/Status eq 'active'"]], 'one filtered read');
    eq([sb.__log.roleReads, sb.__log.weekReads, sb.__log.updates, sb.__log.bells], [0, [], [], 0], 'no roles, no activity, no write, no bell');
    eq(sb.__notes.map(n => n.Status), ['active', 'active'], 'both rows untouched');
  });

  await check('AC12 everything now logged: the row is set to cleared, once, and the bell re-renders', async () => {
    const sb = makeCtx({
      notes: [note(1, ME, KEY(ME, WK))], roles: [role(1, 'Sourcing', ME), role(2, 'Submitted', ME + ';' + OTHER)],
      weekRows: { [WK]: [act(1, WK), act(2, WK)] },
    });
    await sb.runActivityReminderClear();
    eq(sb.__log.updates, [['Notifications', '1', { Status: 'cleared' }]], 'cleared');
    eq([sb.__log.roleReads, sb.__log.weekReads, sb.__log.bells], [1, [WK], 1], 'one roles read, that week read, bell once');
  });

  await check('AC12 a co-owner\'s row clears it too (any owner\'s row counts)', async () => {
    const sb = makeCtx({ notes: [note(1, ME, KEY(ME, WK))], roles: [role(1, 'Sourcing', ME + ';' + OTHER)], weekRows: { [WK]: [act(1, WK)] } });
    await sb.runActivityReminderClear();
    eq(sb.__log.updates.length, 1, 'cleared');
  });

  await check('AC12 still missing: the row is untouched and the bell is not re-rendered', async () => {
    const sb = makeCtx({ notes: [note(1, ME, KEY(ME, WK))], roles: [role(1, 'Sourcing', ME), role(2, 'Submitted', ME)], weekRows: { [WK]: [act(1, WK)] } });
    await sb.runActivityReminderClear();
    eq([sb.__log.updates, sb.__log.bells, sb.__notes[0].Status], [[], 0, 'active'], 'kept');
  });

  await check('AC12 a role that has left the band (or the user\'s ownership) no longer holds the reminder', async () => {
    const sb = makeCtx({ notes: [note(1, ME, KEY(ME, WK))], roles: [role(1, 'Offered', ME), role(2, 'Sourcing', OTHER)], weekRows: {} });
    await sb.runActivityReminderClear();
    eq(sb.__log.updates.length, 1, 'cleared: nothing of the user\'s is missing');
  });

  await check('AC12 a week older than STALE_WEEKS is cleared outright, with no roles or activity read; the boundary week is still checked', async () => {
    const sb = makeCtx({ notes: [note(1, ME, KEY(ME, OLD))] });
    await sb.runActivityReminderClear();
    eq(sb.__log.updates, [['Notifications', '1', { Status: 'cleared' }]], 'stale cleared');
    eq([sb.__log.roleReads, sb.__log.weekReads, sb.__log.bells], [0, [], 1], 'no reads, bell once');
    const edge = makeCtx({ notes: [note(1, ME, KEY(ME, WK))], roles: [role(1, 'Sourcing', ME)], weekRows: {} });
    await edge.runActivityReminderClear();
    eq([edge.__log.updates, edge.__log.weekReads], [[], [WK]], 'the previous week is evaluated, and still missing');
  });

  await check('AC17 two weeks: the older reminder is superseded and cleared with no read for it; the newest is judged on its own', async () => {
    const W2 = '2026-12-20';
    const still = makeCtx({
      today: '2026-12-18', notes: [note(1, ME, KEY(ME, WK)), note(2, ME, KEY(ME, W2))], roles: [role(1, 'Sourcing', ME)],
      weekRows: { [WK]: [act(1, WK)], [W2]: [] },
    });
    await still.runActivityReminderClear();
    eq(still.__log.updates.map(u => u[1]), ['1'], 'the 13 Dec row cleared, the 20 Dec row kept while a role is missing');
    eq([still.__log.roleReads, still.__log.weekReads], [1, [W2]], 'one roles read; only the newest week read');
    eq(still.__notes.map(n => n.Status), ['cleared', 'active'], 'statuses');
    const done = makeCtx({
      today: '2026-12-18', notes: [note(1, ME, KEY(ME, WK)), note(2, ME, KEY(ME, W2))], roles: [role(1, 'Sourcing', ME)],
      weekRows: { [W2]: [act(1, W2)] },
    });
    await done.runActivityReminderClear();
    eq(done.__log.updates.map(u => u[1]).sort(), ['1', '2'], 'both cleared when the newest has nothing missing');
    eq(done.__log.bells, 1, 'bell once');
  });

  await check('AC17 with no newer reminder the old one stays through the Sunday and goes from the Monday after (STALE_WEEKS 1)', async () => {
    for (const today of ['2026-12-14', '2026-12-18', '2026-12-20']) {
      const sb = makeCtx({ today, notes: [note(1, ME, KEY(ME, WK))], roles: [role(1, 'Sourcing', ME)], weekRows: {} });
      await sb.runActivityReminderClear();
      eq([today, sb.__log.updates], [today, []], 'still shown on ' + today);
    }
    const mon = makeCtx({ today: '2026-12-21', notes: [note(1, ME, KEY(ME, WK))], roles: [role(1, 'Sourcing', ME)], weekRows: {} });
    await mon.runActivityReminderClear();
    eq(mon.__log.updates.map(u => u[1]), ['1'], 'cleared on the first page load from Monday 21 Dec');
    eq([mon.__log.roleReads, mon.__log.weekReads], [0, []], 'with no reads');
  });

  await check('AC17 a key that does not parse is never the newest; another person\'s newer reminder supersedes nothing', async () => {
    const sb = makeCtx({
      today: '2026-12-18',
      notes: [note(1, ME, KEY(ME, WK)), note(2, ME, 'ar:activityReminder:ann@mg.test:nonsense'), note(3, OTHER, KEY(OTHER, '2026-12-20'))],
      roles: [role(1, 'Sourcing', ME)], weekRows: { [WK]: [] },
    });
    await sb.runActivityReminderClear();
    eq(sb.__log.updates, [], 'the 13 Dec row is the newest parsed row and is still missing: kept');
    eq(sb.__notes.map(n => n.Status), ['active', 'active', 'active'], 'nothing else touched');
  });

  await check('AC12 a key that does not parse is left alone; so are other types and other people\'s rows', async () => {
    const sb = makeCtx({
      notes: [note(1, ME, 'ar:activityReminder:ann@mg.test:nonsense'), note(2, ME, 'pdp:x:2026-12', { TriggerType: 'pdpPrep' }), note(3, OTHER, KEY(OTHER, OLD))],
      roles: [], weekRows: {},
    });
    await sb.runActivityReminderClear();
    eq(sb.__log.updates, [], 'no write');
    eq(sb.__log.roleReads, 0, 'no roles read: nothing parsed to check');
  });

  await check('AC12 only the signed-in user\'s own rows are ever cleared', async () => {
    const sb = makeCtx({ notes: [note(1, ME, KEY(ME, OLD)), note(2, OTHER, KEY(OTHER, OLD)), note(3, OTHER, KEY(OTHER, WK))] });
    await sb.runActivityReminderClear();
    eq(sb.__log.updates.map(u => u[1]), ['1'], 'only Ann\'s row');
    eq(sb.__notes.map(n => n.Status), ['cleared', 'active', 'active'], 'Ben\'s rows stay active');
  });

  await check('AC12 ghost mode and a missing email do nothing; a second call in the same page load does nothing', async () => {
    const g = makeCtx({ ghost: true, notes: [note(1, ME, KEY(ME, OLD))] });
    await g.runActivityReminderClear();
    eq([g.__log.ghostGate, g.__log.reads, g.__log.updates], [1, [], []], 'ghost: gate awaited, nothing read');
    const n = makeCtx({ email: '', notes: [note(1, ME, KEY(ME, OLD))] });
    await n.runActivityReminderClear();
    eq([n.__log.reads, n.__log.updates], [[], []], 'no email: nothing read');
    const once = makeCtx({ notes: [note(1, ME, KEY(ME, OLD))] });
    await once.runActivityReminderClear();
    await once.runActivityReminderClear();
    eq([once.__log.reads.length, once.__log.updates.length], [1, 1], 'second call is a no-op');
  });

  await check('AC12 a failed read never propagates and writes nothing', async () => {
    const a = makeCtx({ notes: [note(1, ME, KEY(ME, WK))], notesThrows: true });
    await a.runActivityReminderClear();
    eq(a.__log.updates, [], 'notes read failed');
    const b = makeCtx({ notes: [note(1, ME, KEY(ME, WK))], rolesThrows: true });
    await b.runActivityReminderClear();
    eq([b.__log.updates, b.__notes[0].Status], [[], 'active'], 'roles read failed: reminder kept');
  });

  // N-617: the real getWeeklyActivityForWeek (api.js) against a stand-in for SharePoint's date filter. `serve` models the
  // server: a ge/lt day range returns rows stored inside it; a bare-date eq returns only 'T00:00:00Z' values; overReturn
  // ignores the filter, to prove the client backstop.
  function makeReadCtx(rows, overReturn) {
    const sb = { console: { log() {}, warn() {}, error() {}, debug() {}, info() {} }, navigator: { userAgent: 'test-agent' }, setTimeout, clearTimeout };
    vm.createContext(sb);
    ['config.js', 'utils.js', 'headcount.js', 'graph-client.js', 'api.js'].forEach(f => vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), sb, { filename: f }));
    const log = { reads: [] };
    sb.getItems = async (list, filter) => {
      log.reads.push([list, filter]);
      if (overReturn) return rows.map(r => Object.assign({}, r));
      const range = /^fields\/WeekEndingDate ge '([^']+)' and fields\/WeekEndingDate lt '([^']+)'$/.exec(filter || '');
      const bare = /^fields\/WeekEndingDate eq '(\d{4}-\d{2}-\d{2})'$/.exec(filter || '');
      return rows.filter(r => {
        const v = r.WeekEndingDate;
        if (!v) return false;
        if (range) return v >= range[1] + 'T00:00:00Z' && v < range[2] + 'T00:00:00Z';
        return !!bare && v === bare[1] + 'T00:00:00Z';
      }).map(r => Object.assign({}, r));
    };
    sb.__log = log;
    return sb;
  }
  const wrow = (id, v) => ({ id: String(id), WeekEndingDate: v });
  const WROWS = [wrow(1, '2026-12-13T12:00:00Z'), wrow(2, '2026-12-13T00:00:00Z'), wrow(3, '2026-12-12T23:00:00Z'),
    wrow(4, '2026-12-12T12:00:00Z'), wrow(5, '2026-12-14T12:00:00Z'), wrow(6, '2026-12-06T12:00:00Z'), wrow(7, null)];
  const ids = rows => rows.map(r => r.id);
  async function check617(name, fn) {
    try { await fn(); results.push({ name: 'N-617 ' + name, ok: true }); }
    catch (e) { results.push({ name: 'N-617 ' + name, ok: false, message: e.message }); }
  }

  await check617('AC1/AC2/AC6 getWeeklyActivityForWeek reads the Saturday-to-Monday day range and returns the noon, midnight and BST bare-date rows of that Sunday', async () => {
    const sb = makeReadCtx(WROWS);
    eq(ids(await sb.getWeeklyActivityForWeek(WK)), ['1', '2', '3'], 'the three stored shapes of 13 Dec');
    eq(sb.__log.reads, [['WeeklyActivity', "fields/WeekEndingDate ge '2026-12-12' and fields/WeekEndingDate lt '2026-12-14'"]], 'one read, exact filter');
  });

  await check617('AC3 a Saturday-noon or Monday row the server over-returns is dropped by the client backstop', async () => {
    const sb = makeReadCtx(WROWS, true);
    eq(ids(await sb.getWeeklyActivityForWeek(WK)), ['1', '2', '3'], 'only the Sunday shapes survive');
  });

  await check617('AC4 the isoDate() shape of the week gives the same rows and the same filter as the bare day', async () => {
    const sb = makeReadCtx(WROWS);
    const a = ids(await sb.getWeeklyActivityForWeek(WK + 'T12:00:00Z'));
    eq(a, ['1', '2', '3'], 'same rows');
    eq(sb.__log.reads[0][1], "fields/WeekEndingDate ge '2026-12-12' and fields/WeekEndingDate lt '2026-12-14'", 'same filter');
  });

  await check617('AC5 an empty, null or non-date week returns [] with no read', async () => {
    const sb = makeReadCtx(WROWS);
    for (const bad of ['', null, undefined, 'last week']) eq(await sb.getWeeklyActivityForWeek(bad), [], 'bad week ' + String(bad));
    eq(sb.__log.reads, [], 'no read');
  });

  return results;
}

module.exports = { run };
