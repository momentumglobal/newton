// tests/assert-activity-reminder.js — N-604 (AR-1, epic N-603 "Activity Reminder"): the pure missing-activity rules
// (activity-reminder.js), CONFIG.ACTIVITY_REMINDER and its load check, and source guards for the page wiring.
// Loads after tests/assert-onboarding-reminders.js. The Graph runner (api-activity-reminder.js) is async, so it is
// tests/activity-reminder-check.js. Source guards skip under tests/index.html, where ALL_SOURCES / ALL_HTML are not defined.
// Spec: specs/N-604.md (and its Addendum 1: the week in the body, AC16-AC19).

const _ART_WEEK = '2026-12-13';          // a Sunday; the Friday it is sent is 2026-12-11
const _ART_A = 'ann@mg.test', _ART_B = 'ben@mg.test', _ART_C = 'cat@mg.test';
function _artRole(id, stage, tp, extra) { return Object.assign({ id: String(id), Stage: stage, TalentPartner: tp, Title: 'Role ' + id }, extra || {}); }
function _artRow(roleId, week, extra) { return Object.assign({ RoleIDLookupId: String(roleId), TalentPartner: _ART_A, WeekEndingDate: (week || _ART_WEEK) + 'T00:00:00Z' }, extra || {}); }
function _artPlan(roles, rows, extra) { return activityReminderPlan(Object.assign({ roles: roles, weekRows: rows || [], week: _ART_WEEK }, extra || {})); }
const _artFor = (plan, email) => plan.send.find(s => s.email === email) || null;
const _ART_BAND = ['Sourcing', 'Submitted', 'Interview 1', 'Interview 2+', 'Final Interview'];

ASSERTIONS.push(
  {
    name: 'N-604 AC1 the active band is Sourcing to Final Interview and equals the SLA band',
    fn: function () {
      _assertEqual(activityReminderStages(), _ART_BAND, 'AC1 the five stages');
      if (typeof slaStageBand === 'function') {
        _assertEqual(activityReminderStages(), slaStageBand(CONFIG.SLA.ENGINE.activeWeekBand), 'AC1 equals slaStageBand(activeWeekBand)');
      }
      _assertEqual(activityReminderConfigCheck(), true, 'AC1 the live config passes its own check');
    },
  },
  {
    name: 'N-604 AC2 only band stages are reported; every other stage is ignored',
    fn: function () {
      const others = CONFIG.ROLE_STAGES.filter(s => !_ART_BAND.includes(s));
      _assertEqual(others.sort(), ['Backlog', 'Cancelled', 'Closed', 'Offered', 'On-hold', 'Planning'], 'AC2 the ignored stages');
      const roles = _ART_BAND.concat(others).map((s, i) => _artRole(i + 1, s, _ART_A));
      const item = _artFor(_artPlan(roles), _ART_A);
      _assertEqual(item.roleIds, ['1', '2', '3', '4', '5'], 'AC2 the five band roles, none of the six others');
      _assertEqual(_artPlan(others.map((s, i) => _artRole(i + 1, s, _ART_A))), { send: [], keep: [] }, 'AC2 nothing when no role is in the band');
    },
  },
  {
    name: 'N-604 AC3 a role with no row is missing; any row, all zeros included, counts as logged',
    fn: function () {
      const roles = [_artRole(1, 'Sourcing', _ART_A), _artRole(2, 'Sourcing', _ART_A)];
      _assertEqual(_artFor(_artPlan(roles, []), _ART_A).roleIds, ['1', '2'], 'AC3 no rows: both missing');
      const zeros = _artRow(1, null, { Outreach: 0, Responses: 0, Hires: 0 });
      _assertEqual(_artFor(_artPlan(roles, [zeros]), _ART_A).roleIds, ['2'], 'AC3 an all-zero row still counts as logged');
      _assertEqual(_artPlan(roles, [_artRow(1), _artRow(2)]), { send: [], keep: [] }, 'AC3 all logged: no reminder');
      _assertEqual(_artFor(_artPlan(roles, [{ RoleID: '1', WeekEndingDate: _ART_WEEK }]), _ART_A).roleIds, ['2'], 'AC3 the RoleID read name matches too');
    },
  },
  {
    name: 'N-604 AC4 co-owned role: any owner\'s row counts; with no row both owners are reminded',
    fn: function () {
      const roles = [_artRole(1, 'Submitted', _ART_A + ';' + _ART_B)];
      const logged = _artPlan(roles, [_artRow(1, null, { TalentPartner: _ART_B })]);
      _assertEqual(logged, { send: [], keep: [] }, 'AC4 one owner logged: neither is reminded');
      const none = _artPlan(roles, []);
      _assertEqual(none.send.map(s => s.email), [_ART_A, _ART_B], 'AC4 no row: both owners');
      _assertEqual(none.send.map(s => s.roleIds), [['1'], ['1']], 'AC4 the same role for each');
    },
  },
  {
    name: 'N-604 AC5 a partial logger is reminded about the missing roles only',
    fn: function () {
      const roles = [_artRole(1, 'Sourcing', _ART_A), _artRole(2, 'Interview 1', _ART_A), _artRole(3, 'Final Interview', _ART_A)];
      const item = _artFor(_artPlan(roles, [_artRow(1), _artRow(3)]), _ART_A);
      _assertEqual([item.n, item.roleIds], [1, ['2']], 'AC5 3 roles, 2 logged: n = 1');
      _assertEqual(_artPlan(roles, [_artRow(1), _artRow(2), _artRow(3)]).send, [], 'AC5 all logged: no item');
    },
  },
  {
    name: 'N-604 AC6 a row for another week, or stored off-Sunday, does not count',
    fn: function () {
      const roles = [_artRole(1, 'Sourcing', _ART_A)];
      _assertEqual(_artFor(_artPlan(roles, [_artRow(1, '2026-12-06')]), _ART_A).roleIds, ['1'], 'AC6 last week\'s row does not count');
      _assertEqual(_artFor(_artPlan(roles, [_artRow(1, '2026-12-20')]), _ART_A).roleIds, ['1'], 'AC6 next week\'s row does not count');
      _assertEqual(_artFor(_artPlan(roles, [_artRow(1, '2026-12-11')]), _ART_A).roleIds, ['1'], 'AC6 a row stored on the Friday does not count');
      _assertEqual(_artPlan(roles, [{ RoleIDLookupId: '1', WeekEndingDate: _ART_WEEK }]).send, [], 'AC6 control: a bare Sunday day string counts');
      _assertEqual(_artPlan(roles, [_artRow(2)]).send.length, 1, 'AC6 a row for a different role does not count');
      _assertEqual(_artPlan(roles, [{ RoleIDLookupId: '1' }]).send.length, 1, 'AC6 a row with no week does not count');
    },
  },
  {
    name: 'N-604 AC7 no owner is skipped; owner lists are case-insensitive and de-duplicated per role',
    fn: function () {
      _assertEqual(_artPlan([_artRole(1, 'Sourcing', ''), _artRole(2, 'Sourcing', null), _artRole(3, 'Sourcing', ' ; ')]), { send: [], keep: [] }, 'AC7 no owner');
      const p = _artPlan([_artRole(1, 'Sourcing', 'Ann@MG.test; ann@mg.test ;BEN@mg.test')]);
      _assertEqual(p.send.map(s => [s.email, s.n]), [[_ART_A, 1], [_ART_B, 1]], 'AC7 lower-cased, ann counted once');
    },
  },
  {
    name: 'N-604 AC8 one item per Talent Partner: count, singular and plural fixed text, nothing from a record',
    fn: function () {
      const roles = [_artRole(10, 'Sourcing', _ART_A, { Title: 'Secret Customer Lead Engineer' }), _artRole(2, 'Submitted', _ART_A), _artRole(3, 'Submitted', _ART_B)];
      const p = _artPlan(roles);
      _assertEqual(p.send.map(s => [s.email, s.n]), [[_ART_A, 2], [_ART_B, 1]], 'AC8 one item each, n = missing roles');
      _assertEqual(_artFor(p, _ART_A).roleIds, ['2', '10'], 'AC8 role ids ascending (numeric, not text)');
      _assertEqual(_artFor(p, _ART_A).body, 'You have 2 roles with no activity logged for week 50 (w/e 13 Dec).', 'AC8 plural text');
      _assertEqual(_artFor(p, _ART_B).body, 'You have 1 role with no activity logged for week 50 (w/e 13 Dec).', 'AC8 singular text');
      p.send.forEach(s => _assertEqual(/Secret|Customer|Engineer|@|Role \d/.test(s.body), false, 'AC8 no record data in the body'));
      _assertEqual(activityReminderBody(1, _ART_WEEK), 'You have 1 role with no activity logged for week 50 (w/e 13 Dec).', 'AC8 body(1) is TEXT.one filled');
      _assertEqual(activityReminderBody(7, _ART_WEEK), 'You have 7 roles with no activity logged for week 50 (w/e 13 Dec).', 'AC8 body(7)');
      _assertEqual(activityReminderBody(3, '2026-12-11'), null, 'AC8 body: a Friday is not a week-ending Sunday');
      _assertEqual(activityReminderBody(3), null, 'AC8 body: no week');
      p.send.forEach(s => _assertEqual([s.type, s.link, s.tone], ['activityReminder', 'reporting.html#activity', 'attention'], 'AC8 type, link and tone come from CONFIG'));
    },
  },
  {
    name: 'N-604 AC9 the key is ar:activityReminder:<lower email>:<week>, stable, and different per week and person',
    fn: function () {
      _assertEqual(activityReminderKey('Ann@MG.test ', _ART_WEEK), 'ar:activityReminder:ann@mg.test:2026-12-13', 'AC9 shape');
      _assertEqual(activityReminderKey(_ART_A, _ART_WEEK), activityReminderKey(_ART_A, _ART_WEEK), 'AC9 stable');
      _assertEqual(activityReminderKey(_ART_A, '2026-12-20') !== activityReminderKey(_ART_A, _ART_WEEK), true, 'AC9 other week');
      _assertEqual(activityReminderKey(_ART_B, _ART_WEEK) !== activityReminderKey(_ART_A, _ART_WEEK), true, 'AC9 other person');
      const p = _artPlan([_artRole(1, 'Sourcing', _ART_A)]);
      _assertEqual(p.send[0].key, 'ar:activityReminder:ann@mg.test:2026-12-13', 'AC9 the plan item carries it');
    },
  },
  {
    name: 'N-604 AC10 email filter, ordering, keep list, no mutation, no week -> nothing',
    fn: function () {
      const roles = [_artRole(5, 'Sourcing', _ART_C + ';' + _ART_A), _artRole(1, 'Submitted', _ART_B), _artRole(9, 'Sourcing', _ART_A)];
      const rows = [_artRow(9)];
      const before = JSON.stringify([roles, rows]);
      const all = _artPlan(roles, rows);
      _assertEqual(all.send.map(s => s.email), [_ART_A, _ART_B, _ART_C], 'AC10 sorted by email');
      _assertEqual(all.keep, all.send.map(s => s.key), 'AC10 keep = the keys of send');
      const mine = _artPlan(roles, rows, { email: ' BEN@mg.test ' });
      _assertEqual(mine.send.map(s => s.email), [_ART_B], 'AC10 email filter (case and space insensitive)');
      _assertEqual(mine.keep, [activityReminderKey(_ART_B, _ART_WEEK)], 'AC10 filtered keep');
      _assertEqual(_artPlan(roles, rows, { email: 'nobody@mg.test' }), { send: [], keep: [] }, 'AC10 unknown email');
      _assertEqual(JSON.stringify([roles, rows]), before, 'AC10 inputs not mutated');
      _assertEqual(activityReminderPlan({ roles: roles, weekRows: rows }), { send: [], keep: [] }, 'AC10 no week: nothing');
      ['2026-12-11', 'soon', '2026-02-30'].forEach(w => _assertEqual(activityReminderPlan({ roles: roles, weekRows: rows, week: w }), { send: [], keep: [] }, 'AC10 not a Sunday day string: nothing (' + w + ')'));
      _assertEqual(activityReminderPlan(), { send: [], keep: [] }, 'AC10 no options: nothing');
      _assertEqual(activityReminderPlan({ roles: null, weekRows: null, week: _ART_WEEK }), { send: [], keep: [] }, 'AC10 null lists');
    },
  },
  {
    name: 'N-604 AC11 activityReminderWeekOfKey: the Sunday of a valid key, null for anything else',
    fn: function () {
      _assertEqual(activityReminderWeekOfKey('ar:activityReminder:ann@mg.test:2026-12-13'), '2026-12-13', 'AC11 valid');
      _assertEqual(activityReminderWeekOfKey(activityReminderKey(_ART_A, '2027-01-03')), '2027-01-03', 'AC11 round trip');
      ['ar:activityReminder:ann@mg.test:2026-12-11', 'ar:activityReminder:ann@mg.test:2026-02-30', 'ar:activityReminder:ann@mg.test:soon',
       'ar:activityReminder::2026-12-13', 'ar:activityReminder:2026-12-13', 'onb:onbDue:ann@mg.test:2026-12-13', 'pdp:x:2026-12',
       '', null, undefined, 42].forEach(k => _assertEqual(activityReminderWeekOfKey(k), null, 'AC11 null for ' + JSON.stringify(k)));
    },
  },
  {
    name: 'N-604 AC13 the config check throws on a broken block and the live block restores',
    fn: function () {
      const good = CONFIG.ACTIVITY_REMINDER;
      const bad = patch => Object.assign({}, good, patch);
      _assertEqual(activityReminderConfigCheck(good), true, 'AC13 control: the live block passes');
      const throws = (cfg, label) => {
        let t = null; try { activityReminderConfigCheck(cfg); } catch (e) { t = e; }
        _assertEqual(!!t, true, 'AC13 throws: ' + label);
      };
      throws(bad({ TEXT: { one: 'x', many: 'no count here' } }), 'TEXT.many without {n}');
      throws(bad({ TEXT: { many: 'You have {n}' } }), 'TEXT.one missing');
      throws(bad({ STALE_WEEKS: -1 }), 'negative STALE_WEEKS');
      throws(bad({ STALE_WEEKS: 1.5 }), 'fractional STALE_WEEKS');
      throws(bad({ TEXT: { one: 'You have 1 role for week {week}.', many: 'You have {n} roles for week {week} (w/e {date}).' } }), 'TEXT.one without {date}');
      throws(bad({ TEXT: { one: 'You have 1 role (w/e {date}).', many: 'You have {n} roles for week {week} (w/e {date}).' } }), 'TEXT.one without {week}');
      throws(bad({ TEXT: { one: 'You have 1 role for week {week} (w/e {date}).', many: 'You have {n} roles for week {week}.' } }), 'TEXT.many without {date}');
      throws(bad({ MONTHS: good.MONTHS.slice(0, 11) }), 'MONTHS with 11 names');
      throws(bad({ MONTHS: good.MONTHS.map((m, i) => i === 8 ? '' : m) }), 'MONTHS with an empty name');
      throws(bad({ MONTHS: undefined }), 'no MONTHS');
      throws(bad({ TYPE: '' }), 'no TYPE');
      throws(bad({ LINK: '' }), 'no LINK');
      throws(null, 'no block');
      const band = CONFIG.SLA.ENGINE.activeWeekBand;
      try {
        CONFIG.SLA.ENGINE.activeWeekBand = { from: 'Nowhere', to: 'Final Interview' };
        throws(good, 'a band stage that is not a role stage');
        CONFIG.SLA.ENGINE.activeWeekBand = { from: 'Final Interview', to: 'Sourcing' };
        throws(good, 'an inverted band');
      } finally { CONFIG.SLA.ENGINE.activeWeekBand = band; }
      _assertEqual(activityReminderConfigCheck(), true, 'AC13 restored');
    },
  },
  {
    name: 'N-604 AC16 the week label: ISO week number (independent check) and a fixed-month date; null unless a Sunday day string',
    fn: function () {
      _assertEqual(activityReminderWeekLabel('2026-12-13'), { num: 50, date: '13 Dec' }, 'AC16 the example');
      _assertEqual(activityReminderWeekLabel('2026-09-06'), { num: 36, date: '6 Sep' }, 'AC16 no leading zero, Sep not Sept');
      _assertEqual(activityReminderWeekLabel('2026-12-27'), { num: 52, date: '27 Dec' }, 'AC16 week 52');
      _assertEqual(activityReminderWeekLabel('2027-01-03'), { num: 53, date: '3 Jan' }, 'AC16 week 53 across the year end');
      // The ISO week number by independent UTC maths (Thursday rule), for every Sunday of 2026 and 2027.
      const isoWeek = (y, m, d) => {
        const t = new Date(Date.UTC(y, m - 1, d)); t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
        return Math.ceil((((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 86400000) + 1) / 7);
      };
      let day = '2026-01-04', count = 0;
      while (day < '2028-01-01') {
        const [y, m, d] = day.split('-').map(Number);
        const l = activityReminderWeekLabel(day);
        _assertEqual(l.num, isoWeek(y, m, d), 'AC16 week number for ' + day);
        _assertEqual(l.date, d + ' ' + CONFIG.ACTIVITY_REMINDER.MONTHS[m - 1], 'AC16 date for ' + day);
        day = addDaysISO(day, 7); count++;
      }
      _assertEqual(count, 104, 'AC16 every Sunday of 2026 and 2027 was checked');
      ['2026-12-11', '2026-12-14', '2026-12-13T00:00:00Z', '2026-02-29', '13 Dec 2026', '', null, undefined, 50].forEach(w => _assertEqual(activityReminderWeekLabel(w), null, 'AC16 null for ' + JSON.stringify(w)));
      _assertEqual(CONFIG.ACTIVITY_REMINDER.MONTHS.length, 12, 'AC16 twelve months');
    },
  },
  {
    name: 'N-604 AC19 the body names the week and holds nothing from a record, whatever the clock or timezone',
    fn: function () {
      const p = _artPlan([_artRole(1, 'Sourcing', _ART_A, { Title: 'Secret Customer Lead Engineer' })]);
      _assertEqual(p.send[0].body, 'You have 1 role with no activity logged for week 50 (w/e 13 Dec).', 'AC19 the example text');
      _assertEqual(/this week|\{|\}|undefined|null|NaN/.test(p.send[0].body), false, 'AC19 no "this week", no unfilled token');
      _assertEqual(p.send[0].key.endsWith(':' + _ART_WEEK), true, 'AC19 the key still carries the Sunday');
      // The same Sunday gives the same text however the plan is asked (worker: everyone; client: one person).
      _assertEqual(_artPlan([_artRole(1, 'Sourcing', _ART_A)], [], { email: _ART_A }).send[0].body, p.send[0].body, 'AC19 filtered and unfiltered agree');
    },
  },
  {
    name: 'N-604 AC14 wiring: three files on reporting.html and index.html in order, the two pure ones also on mobile.html (N-599), nowhere else; one start call each; no reminder written here',
    fn: function () {
      if (typeof ALL_HTML === 'undefined' || typeof ALL_SOURCES === 'undefined') _skip('AC14 source checks need the filesystem (node tests/run.js)');
      const files = ['activity-reminder-config.js', 'activity-reminder.js', 'api-activity-reminder.js'];
      const loadsOf = html => (html.match(/<script[^>]+src="js\/([^"]+)"/g) || []).map(t => /js\/([^"]+)"/.exec(t)[1]);
      Object.keys(ALL_HTML).filter(f => /\.html$/.test(f)).forEach(f => {
        const l = loadsOf(ALL_HTML[f]);
        const mine = l.filter(x => files.includes(x));
        if (f === 'reporting.html' || f === 'index.html') {
          _assertEqual(mine, files, 'AC14 ' + f + ' loads the three files in order');
          _assertEqual(l.indexOf('notifications.js') >= 0 && l.indexOf('notifications.js') < l.indexOf(files[0]), true, 'AC14 ' + f + ': after notifications.js');
          _assertEqual(l.indexOf(files[0]) < l.indexOf(files[1]) && l.indexOf(files[1]) < l.indexOf(files[2]), true, 'AC14 ' + f + ': config, logic, api');
        } else if (f === 'mobile.html') {
          // N-599: the nudge send reuses the pure rules, so mobile.html loads the config and the rules, in order, before the nudge files. It never
          // loads api-activity-reminder.js: the mobile app starts no clear and writes no reminder.
          _assertEqual(mine, files.slice(0, 2), 'AC14 ' + f + ' loads only the config and the pure rules (N-599), in order');
          _assertEqual(l.indexOf(files[1]) < l.indexOf('nudge-config.js'), true, 'AC14 ' + f + ': before the nudge files');
        } else {
          _assertEqual(mine, [], 'AC14 ' + f + ' does not load them');
        }
      });
      const calls = src => (src.match(/\brunActivityReminderClear\s*\(/g) || []).length;
      _assertEqual(calls(ALL_SOURCES['app.js']), 1, 'AC14 app.js starts it once');
      _assertEqual(calls(ALL_SOURCES['home.js']), 1, 'AC14 home.js starts it once');
      _assertEqual(Object.keys(ALL_SOURCES).filter(k => !['api-activity-reminder.js', 'app.js', 'home.js'].includes(k) && calls(ALL_SOURCES[k]) > 0), [], 'AC14 no other caller');
      const strip = s => (typeof _vendorStripJsComments === 'function' ? [].concat(_vendorStripJsComments(s)).join('\n') : s);   // lint-vendor.js loads first under run.js
      // N-605 baseline shift (deliberate): the file now also holds writeActivityRemindersForWeek, the worker's create. N-604 AC15
      // ("nothing here writes a Notifications row") becomes: the page runner still only clears, the writer only creates, and no
      // page-side file calls the writer.
      const apiAll = strip(ALL_SOURCES['api-activity-reminder.js']);
      const cut = apiAll.indexOf('async function writeActivityRemindersForWeek');
      _assertEqual(cut > 0, true, 'AC15 the writer is declared after the runner');
      const api = apiAll.slice(0, cut), writer = apiAll.slice(cut);
      _assertEqual(/createItem\s*\(|fireNotification\s*\(|deleteItem\s*\(/.test(api), false, 'AC15 the runner creates and deletes nothing');
      _assertEqual((api.match(/updateItem\s*\(/g) || []).length, 1, 'AC15 its only write is the one clearing update');
      _assertEqual(/Status:\s*'cleared'/.test(api), true, 'AC15 which sets Status to cleared');
      _assertEqual((writer.match(/createItem\s*\(/g) || []).length, 1, 'N-605 AC10 the writer has exactly one create');
      _assertEqual(/createItem\('Notifications'/.test(writer), true, 'N-605 AC10 into Notifications');
      _assertEqual(/updateItem\s*\(|deleteItem\s*\(|fireNotification\s*\(/.test(writer), false, 'N-605 AC10 the writer edits, clears and deletes nothing');
      _assertEqual(/activityReminderPlan\s*\(/.test(writer), true, 'N-605 AC9 the writer takes who and what from activityReminderPlan');
      const callers = Object.keys(ALL_SOURCES).filter(k => k !== 'api-activity-reminder.js' && /\bwriteActivityRemindersForWeek\b/.test(ALL_SOURCES[k]));
      _assertEqual(callers, [], 'N-605 AC10 no page file, shell script or other module references the writer');
      if (typeof REPO_FILES !== 'undefined' && REPO_FILES.reminderWorker !== undefined) {
        _assertEqual(/writeActivityRemindersForWeek\(/.test(REPO_FILES.reminderWorker), true, 'N-605 tools/reminder-worker.js is the one caller');
      }
      const pure = strip(ALL_SOURCES['activity-reminder.js']), pureCfg = strip(ALL_SOURCES['activity-reminder-config.js']);
      _assertEqual(/createItem\s*\(|fireNotification\s*\(|updateItem\s*\(|getItems\s*\(/.test(pure), false, 'AC14 the logic file touches no Graph helper');
      _assertEqual(/document\.|window\.|localStorage|sessionStorage/.test(pure + pureCfg), false, 'AC14 pure files use no DOM or storage');
    },
  }
);

ASSERTIONS.push(
  {
    name: 'N-605 AC13 the skipped week (AR-D12): activityReminderWeekSkipped, the SKIP_WEEKS config and its load check; the plan never reads it',
    fn: function () {
      _assertEqual(CONFIG.ACTIVITY_REMINDER.SKIP_WEEKS, ['2027-01-03'], 'AC13 the week of Fri 1 Jan 2027');
      _assertEqual(activityReminderWeekSkipped('2027-01-03'), true, 'AC13 3 Jan 2027 is skipped');
      ['2026-12-27', '2027-01-10', '2026-12-13', '2027-01-02', '', null, undefined].forEach(w =>
        _assertEqual(activityReminderWeekSkipped(w), false, 'AC13 not skipped: ' + w));
      const good = CONFIG.ACTIVITY_REMINDER;
      const bad = list => Object.assign({}, good, { SKIP_WEEKS: list });
      const throws = (cfg, label) => {
        let t = null; try { activityReminderConfigCheck(cfg); } catch (e) { t = e; }
        _assertEqual(!!t, true, 'AC13 throws: ' + label);
      };
      _assertEqual(activityReminderConfigCheck(bad([])), true, 'AC13 an empty list is fine');
      _assertEqual(activityReminderConfigCheck(bad(['2026-12-27', '2027-01-03'])), true, 'AC13 two sorted Sundays are fine');
      throws(bad(['2027-01-01']), 'a Friday');
      throws(bad(['2027-02-30']), 'a day that does not exist');
      throws(bad(['03/01/2027']), 'a malformed day');
      throws(bad(['2027-01-03', '2026-12-27']), 'unsorted');
      throws(bad(['2027-01-03', '2027-01-03']), 'duplicated');
      throws(bad('2027-01-03'), 'a string, not a list');
      throws(bad(undefined), 'no list');
      // The plan decides for any week it is given: only the worker's default-week path honours the skip list.
      const p = activityReminderPlan({ roles: [_artRole(1, 'Sourcing', _ART_A)], weekRows: [], week: '2027-01-03' });
      _assertEqual(p.send.length, 1, 'AC13 the plan still plans a skipped week when it is asked to');
      _assertEqual(p.send[0].body, 'You have 1 role with no activity logged for week 53 (w/e 3 Jan).', 'AC13 and says week 53');
    },
  }
);
