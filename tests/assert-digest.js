// tests/assert-digest.js — N-600 (MOB-10, epic N-590 "Director Mobile"): the morning digest's pure rules (js/digest-logic.js),
// CONFIG.DIGEST and its load check, the signoffs:false option of buildBriefing, and source guards (no second implementation, the list is
// registered, no page loads the digest files). The producer end to end is tests/digest-worker-check.js (async).
// Loads after tests/assert-activity-reminder.js. Source guards skip under tests/index.html, where ALL_SOURCES / REPO_FILES are not defined.
// Spec: specs/N-600.md.

const _dgToday = '2026-12-10';   // a Thursday
function _dgBriefing(o) {
  return buildBriefing(Object.assign({
    today: _dgToday, baseline: { day: '2026-12-09', kind: 'digest' }, core: _brCore(), people: [], goals: [], actions: [],
    signoffs: false, health: false,
  }, o || {}));
}
const _dgCfg = () => JSON.parse(JSON.stringify(CONFIG.DIGEST));

ASSERTIONS.push(
  {
    name: 'N-600 AC1 CONFIG.DIGEST passes its own check; bad skip lists, look-backs and copy are refused',
    fn: function () {
      _assertEqual(digestConfigCheck(), true, 'AC1 the live block');
      const bad = f => { const c = _dgCfg(); f(c); let t = null; try { digestConfigCheck(c); } catch (e) { t = e; } return t; };
      _assertEqual(!!bad(c => { c.SKIP_DAYS = ['2026-12-28', '2026-12-25']; }), true, 'AC1 unsorted');
      _assertEqual(!!bad(c => { c.SKIP_DAYS = ['2026-12-25', '2026-12-25']; }), true, 'AC1 repeated');
      _assertEqual(!!bad(c => { c.SKIP_DAYS = ['2026-02-30']; }), true, 'AC1 not a real day');
      _assertEqual(!!bad(c => { c.SKIP_DAYS = ['25/12/2026']; }), true, 'AC1 not YYYY-MM-DD');
      _assertEqual(!!bad(c => { c.BASELINE.MAX_LOOKBACK_DAYS = 3; }), true, 'AC1 look-back too short');
      _assertEqual(!!bad(c => { c.TEXT.subject = 'Newton'; }), true, 'AC1 copy without its {day}');
      _assertEqual(!!bad(c => { c.TEXT.unavailable = 'unavailable'; }), true, 'AC1 unavailable copy without {label}');
      _assertEqual(!!bad(c => { c.MONTHS = ['Jan']; }), true, 'AC1 month names');
      _assertEqual(digestConfigCheck(Object.assign(_dgCfg(), { SKIP_DAYS: [] })), true, 'AC1 an empty skip list is fine');
      _assertEqual(CONFIG.DIGEST.SKIP_DAYS, ['2026-12-25', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01'], 'AC1 the seeded skip days (25 Dec and the week of 28 Dec)');
      _assertEqual(digestIsWorkday('2027-01-04') && !digestIsSkipped('2027-01-04'), true, 'AC1 Mon 4 Jan 2027 is the first digest after the break');
    },
  },
  {
    name: 'N-600 AC2 baseline day: the previous SEND day, so weekends and skipped days never swallow what happened before them',
    fn: function () {
      _assertEqual(digestBaselineDay('2026-12-10'), '2026-12-09', 'AC2 Thu -> Wed');
      _assertEqual(digestBaselineDay('2026-12-07'), '2026-12-04', 'AC2 Mon -> the Friday before');
      _assertEqual(digestBaselineDay('2027-01-04'), '2026-12-24', 'AC2 Mon 4 Jan -> Thu 24 Dec (25 Dec and the week of 28 Dec are skipped)');
      _assertEqual(digestBaselineDay('2026-12-29'), '2026-12-24', 'AC2 a manual run on a skipped day looks back over the skipped run too');
      _assertEqual(digestBaselineDay('2026-12-24'), '2026-12-23', 'AC2 Thu 24 Dec -> Wed 23 Dec');
      _assertEqual(digestBaselineDay('2026-12-10', { SKIP_DAYS: [], BASELINE: { MAX_LOOKBACK_DAYS: 7 } }), '2026-12-09', 'AC2 an explicit config is honoured');
      const allSkipped = { SKIP_DAYS: ['2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09'], BASELINE: { MAX_LOOKBACK_DAYS: 7 } };
      _assertEqual(digestBaselineDay('2026-12-10', allSkipped), '2026-12-09', 'AC2 no send day inside the look-back: yesterday');
    },
  },
  {
    name: 'N-600 AC3 skip rules: weekends and the configured days; the key is dg:<day>, a resend adds the time',
    fn: function () {
      _assertEqual(['2026-12-12', '2026-12-13', '2026-12-14'].map(d => digestIsWorkday(d)), [false, false, true], 'AC3 Sat, Sun, Mon');
      _assertEqual(digestIsWorkday('nonsense'), false, 'AC3 garbage is not a workday');
      _assertEqual(['2026-12-25', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01'].map(d => digestSkipReason(d)),
        ['excluded', 'excluded', 'excluded', 'excluded', 'excluded', 'excluded'], 'AC3 the six excluded days');
      _assertEqual(['2026-12-24', '2027-01-04', '2026-12-10'].map(d => digestSkipReason(d)), ['', '', ''], 'AC3 24 Dec, 4 Jan and an ordinary Thursday send');
      _assertEqual(['2026-12-26', '2026-12-27'].map(d => digestSkipReason(d)), ['weekend', 'weekend'], 'AC3 weekends');
      _assertEqual([digestKey('2026-12-10'), digestKey('2026-12-10', '0941')], ['dg:2026-12-10', 'dg:2026-12-10:0941'], 'AC3 keys');
    },
  },
  {
    name: 'N-600 AC4 the London day and time come from Europe/London, not the runner timezone (GMT, BST, the clock change)',
    fn: function () {
      const at = (y, m, d, h, mi) => Date.UTC(y, m - 1, d, h, mi);
      _assertEqual([digestLondonDay(at(2026, 12, 10, 8, 7)), digestLondonHHMM(at(2026, 12, 10, 8, 7))], ['2026-12-10', '0807'], 'AC4 GMT');
      _assertEqual([digestLondonDay(at(2026, 7, 10, 7, 7)), digestLondonHHMM(at(2026, 7, 10, 7, 7))], ['2026-07-10', '0807'], 'AC4 BST: 07:07 UTC is 08:07 London');
      _assertEqual(digestLondonDay(at(2026, 7, 10, 23, 30)), '2026-07-11', 'AC4 23:30 UTC in summer is already tomorrow in London');
      _assertEqual(digestLondonDay(at(2026, 3, 29, 0, 30)), '2026-03-29', 'AC4 the clock-change morning');
      _assertEqual(digestLondonHHMM(at(2026, 3, 29, 1, 30)), '0230', 'AC4 01:30 UTC on the change day is 02:30 BST');
      _assertEqual(digestDayLabel('2026-12-10'), 'Thu 10 Dec', 'AC4 day label');
      _assertEqual(digestDayLabel('2027-01-04'), 'Mon 4 Jan', 'AC4 day label, no leading zero');
      _assertEqual(digestDayLabel('x'), '', 'AC4 not a day');
    },
  },
  {
    name: 'N-600 AC5 signoffs:false leaves the sign-offs line out of the briefing AND out of "nothing to report"; undefined and a real slot behave as before',
    fn: function () {
      const off = _dgBriefing();
      _assertEqual(off.groups.some(g => g.lines.some(l => l.key === 'signoffs')), false, 'AC5 no sign-offs line');
      _assertEqual(off.clear.includes('Sign-offs'), false, 'AC5 not listed as clear');
      _assertEqual(off.clear.includes('SLA breaches'), true, 'AC5 control: the other quiet lines are still listed');
      const pending = _dgBriefing({ signoffs: undefined });
      _assertEqual(pending.groups.some(g => g.lines.some(l => l.key === 'signoffs' && l.state === 'pending')), true, 'AC5 undefined is still a pending line');
      const none = _dgBriefing({ signoffs: { pdp: [], onboarding: [] } });
      _assertEqual(none.clear.includes('Sign-offs'), true, 'AC5 an empty real slot is still "nothing to report"');
      const one = _dgBriefing({ signoffs: { pdp: [{ id: 1, personName: 'Pat' }], onboarding: [] } });
      _assertEqual(one.groups.some(g => g.lines.some(l => l.key === 'signoffs' && l.count === 1)), true, 'AC5 a real slot still counts');
    },
  },
  {
    name: 'N-600 AC6 render: an all-clear briefing is short, marked in the subject, and carries the link; every string is escaped',
    fn: function () {
      const r = digestRender(_dgBriefing(), { day: _dgToday, baselineDay: '2026-12-09' });
      _assertEqual(r.clear, true, 'AC6 clear');
      _assertEqual(r.subject, 'Newton · Morning briefing · Thu 10 Dec · all clear', 'AC6 subject');
      _assertEqual(r.emailHtml.includes('Nothing needs you this morning.') && r.emailHtml.includes('Open on desktop') && r.emailHtml.includes('Open on phone') && r.emailHtml.includes('https://momentumglobal.github.io/newton/mobile.html'), true, 'AC6 body and links (N-613: two buttons)');
      _assertEqual(r.teamsText, 'Newton morning briefing · Thu 10 Dec\nSince Wed 9 Dec\n\nNothing needs you this morning.\n\nDesktop: https://momentumglobal.github.io/newton/command-centre.html\nPhone: https://momentumglobal.github.io/newton/mobile.html', 'AC6 Teams text (N-613: ends with the two links)');
      _assertEqual(r.counts, { needsYou: 0, risk: 0, movement: 0, unavailable: 0, new: 0, worse: 0, cleared: 0 }, 'AC6 counts');
      const btn = emailBrandButton('Open <Newton>', 'https://x.test/a?b=1&c="2"');
      _assertEqual(btn.includes('Open &lt;Newton&gt;') && btn.includes('href="https://x.test/a?b=1&amp;c=&quot;2&quot;"') && btn.includes('bgcolor="' + CONFIG.EMAIL_BRAND.COLOURS.navy + '"'), true, 'AC6 the kit button escapes its label and address and fills the cell');
      const evil = '<img src=x onerror=alert(1)>';
      const b = _dgBriefing({ people: [{ id: 1, EmployeeName: evil, Title: evil, StartDate: '2026-12-11', IsActive: true }] });
      const e = digestRender(b, { day: _dgToday, baselineDay: '2026-12-09' });
      _assertEqual(e.clear, false, 'AC6 a joiner makes a digest');
      _assertEqual(e.emailHtml.includes('<img src=x') || e.emailHtml.includes('onerror=alert') && !e.emailHtml.includes('&lt;img'), false, 'AC6 data never becomes a tag');
      _assertEqual(e.emailHtml.includes('&lt;img src=x onerror=alert(1)&gt;'), true, 'AC6 control: the text is there, escaped');
      _assertEqual(e.subject, 'Newton · Morning briefing · Thu 10 Dec', 'AC6 not marked all clear');
    },
  },
  {
    name: 'N-600 AC7 render: a failed read is a line that says so (never all clear, never zero); severity is a word, not only a colour; counts are numbers',
    fn: function () {
      const r = digestRender(_dgBriefing({ goals: null, actions: null }), { day: _dgToday, baselineDay: '2026-12-09' });
      _assertEqual(r.clear, false, 'AC7 a failed read is not all clear');
      _assertEqual(r.emailHtml.includes('Goals & Actions could not be read this morning') === false && r.emailHtml.includes('Goals &amp; Actions could not be read this morning'), true, 'AC7 the line, escaped');
      _assertEqual(/Pull down/.test(r.emailHtml + r.teamsText), false, 'AC7 no app wording in an email');
      _assertEqual(r.counts.unavailable, 1, 'AC7 counted');
      const danger = _dgBriefing({ core: _brSlaCore() });
      const d = digestRender(danger, { day: '2026-10-28', baselineDay: '2026-10-27' });
      _assertEqual(typeof d.counts.needsYou === 'number' && typeof d.counts.risk === 'number' && typeof d.counts.unavailable === 'number', true, 'AC7 counts are numbers');
      const lines = [];
      danger.groups.forEach(g => g.lines.forEach(l => lines.push(l)));
      if (lines.some(l => l.state === 'ok' && l.severity === 'danger')) _assertEqual(/Alert · /.test(d.teamsText), true, 'AC7 a danger line carries the word Alert');
    },
  },
  {
    name: 'N-600 AC9 load-list lint: the three digest files are worker-only (listed in both test lists, loaded by no shell); the exemption is checked, not a free pass',
    fn: function () {
      if (typeof lintLoadLists === 'undefined' || typeof LOAD_LISTS_WORKER_ONLY === 'undefined') _skip('lint-load-lists.js not loaded - runs under node tests/run.js.');
      _assertEqual(Object.keys(LOAD_LISTS_WORKER_ONLY).sort(), ['js/api-digest.js', 'js/digest-config.js', 'js/digest-logic.js'], 'AC9 exactly the digest files');
      const mk = o => Object.assign({ html: { 'p.html': '<script src="js/a.js"></script>' }, runFiles: ['js/a.js', 'js/w.js'],
        indexHtml: '<script src="../js/a.js"></script><script src="../js/w.js"></script>', mcpScripts: [], files: ['js/a.js', 'js/w.js'] }, o || {});
      const cfg = w => ({ shellOnly: [], indexOnly: {}, workerOnly: w });
      const has = (out, re) => out.some(s => re.test(s));
      _assertEqual(lintLoadLists(mk(), cfg({ 'js/w.js': 'a worker' })), [], 'AC9 a named worker-only file is clean');
      _assertEqual(has(lintLoadLists(mk(), cfg({})), /js\/w\.js is in a test list but no shell loads it/), true, 'AC9 control: unnamed, the same file is flagged');
      _assertEqual(has(lintLoadLists(mk({ html: { 'p.html': '<script src="js/a.js"></script><script src="js/w.js"></script>' } }), cfg({ 'js/w.js': 'a worker' })), /names js\/w\.js, which is now loaded by p\.html/), true, 'AC9 an entry a shell now loads is stale');
      _assertEqual(has(lintLoadLists(mk({ runFiles: ['js/a.js'], indexHtml: '<script src="../js/a.js"></script>' }), cfg({ 'js/w.js': 'a worker' })), /names js\/w\.js, which is in no test list/), true, 'AC9 an entry in no test list is stale');
      _assertEqual(lintLoadLists(mk({ files: ['js/a.js'] }), cfg({ 'js/w.js': 'a worker' })).some(s => /WORKER_ONLY/.test(s)), false, 'AC9 an entry for a file missing from disk is not a second finding');
    },
  },
  {
    name: 'N-600 AC8 source guards: no second implementation, no hex colour, no inline rule; the Graph writer has one caller; no page loads the digest files; the list is registered',
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined' || typeof REPO_FILES === 'undefined') _skip('AC8 source checks need the filesystem (node tests/run.js)');
      const strip = s => _vendorStripJsComments(s);
      ['js/digest-logic.js', 'js/api-digest.js', 'tools/digest-worker.js'].forEach(f => {
        const src = f.startsWith('tools/') ? REPO_FILES.digestWorker : ALL_SOURCES[f.replace(/^js\//, '')];
        _assertEqual(typeof src === 'string' && src.length > 0, true, 'AC8 ' + f + ' is readable');
        const code = strip(src);
        ['slaProjectResults', 'slaPanelModel', 'roleFlagReasons', 'isRoleFlagged', 'tallyRoleFlags', 'bizgoalsOverdueActions', 'peopleStartingBetween', 'approvalsModel', 'oldestOpenHeadcountIndex'].forEach(fn =>
          _assertEqual(code.includes(fn), false, 'AC8 ' + f + ' holds no ' + fn + ' (the rules are briefing-logic.js\'s)'));
      });
      _assertEqual(/#[0-9a-fA-F]{6}\b/.test(strip(ALL_SOURCES['digest-logic.js'])), false, 'AC8 digest-logic.js holds no hex colour');
      _assertEqual(/buildBriefing\(/.test(strip(REPO_FILES.digestWorker)), false, 'AC8 the worker does not build the briefing');
      _assertEqual(/writeDigestForDay\(/.test(REPO_FILES.digestWorker), true, 'AC8 the worker calls the writer');
      _assertEqual(/signoffs: false/.test(strip(ALL_SOURCES['api-digest.js'])) && /health: false/.test(strip(ALL_SOURCES['api-digest.js'])), true, 'AC8 the digest asks for no sign-offs and no Data Health');
      _assertEqual(/topN: D\.NAMES_MAX/.test(strip(ALL_SOURCES['api-digest.js'])) && /riskModel\(/.test(strip(ALL_SOURCES['api-digest.js'])), true, 'AC8 N-613: the digest passes its own name limit and takes its risk rows from riskModel');
      _assertEqual(/getTodaySignoffs|getApprovalsInputs/.test(strip(ALL_SOURCES['api-digest.js'])), false, 'AC8 the digest never reads the PDP / onboarding lists');
      Object.keys(ALL_HTML).forEach(page => _assertEqual(/src="[^"]*(digest-config|digest-logic|api-digest)\.js"/.test(ALL_HTML[page]), false, 'AC8 ' + page + ' does not load a digest file'));
      ['digest-config.js', 'digest-logic.js', 'api-digest.js'].forEach(f => _assertEqual(/\b(document|window|localStorage|sessionStorage|registerActions)\b/.test(strip(ALL_SOURCES[f])), false, 'AC8 ' + f + ' is declarations-only: no DOM, storage or action registration'));
      _assertEqual(CONFIG.MCP.scripts.some(s => /digest/.test(s)), false, 'AC8 CONFIG.MCP.scripts does not list a digest file');
      _assertEqual(CONFIG.LIST_FIELDS.DigestQueue, ['Title', 'TriggerKey', 'RecipientEmail', 'DigestDay', 'Status', 'EmailHtml', 'TeamsText', 'RiskState'], 'AC8 LIST_FIELDS (N-613: RiskState)');
      _assertEqual(FIELD_ALIASES.DigestQueue, {}, 'AC8 FIELD_ALIASES is {} (so the schema check watches it)');
    },
  },
);

// ── N-613 (MOB-10c): digest content v2 — names, two buttons, risk detail and its comparison with the last send ──────────────────────────
// Spec: specs/N-613.md. Fixture: Acme (900) with one ongoing first-submission breach (hire 500, role 50), Beta (901) with a stalled role (51) and a
// low-conversion role (52); the customer and role names are markup on purpose. Today 2026-10-28, the previous send 2026-10-27.
(function () {
  const TODAY = '2026-10-28', PREV = '2026-10-27';
  const at = d => d + 'T12:00:00Z';
  const CUST = 'Acme <b>&Co "x"', ROLE = 'Dev <i>role</i>';
  const lowConv = id => [{ RoleIDLookupId: id, WeekEndingDate: at('2026-10-25'), Submitted: CONFIG.ROLE_FLAG.conversion.minSubmitted + 5, Interview1: 0 }];
  const stage = (roleId, day, to) => ({ RoleIDLookupId: roleId, Field: 'Stage', OldValue: null, NewValue: to, ChangedAt: at(day) });
  const core = o => _brSlaCore(Object.assign({
    projects: [{ id: 900, CustomerName: CUST, ProjectType: 'Embedded' }, { id: 901, CustomerName: 'Beta', ProjectType: 'Embedded' }],
    roles: [Object.assign({}, FIXTURES.slaEngine.role, { RoleTitle: ROLE }), { id: 51, Stage: 'Submitted', ProjectIDLookupId: 901, RoleTitle: 'Stalled' },
      { id: 52, Stage: 'Sourcing', ProjectIDLookupId: 901, RoleTitle: 'Slow converter' }],
    stageRows: _brStageOpen().concat([stage(51, '2026-10-10', 'Submitted'), stage(52, '2026-10-26', 'Sourcing')]),
    activity: lowConv(52),
  }, o || {}));
  const model = (o, day) => riskModel({ core: core(o), today: day || TODAY });
  const brief = (o, day) => buildBriefing({ today: day || TODAY, baseline: { day: PREV, kind: 'digest' }, core: core(o), people: [], goals: [], actions: [], signoffs: false, health: false });
  const render = (o, risk, cfg) => {
    const c = core(o);
    return digestRender(brief(o), { day: TODAY, baselineDay: PREV, cfg, risk: risk === undefined ? undefined : Object.assign({ model: riskModel({ core: c, today: TODAY }), prev: null, prevDay: PREV, roles: c.roles }, risk) });
  };
  const withState = f => { const st = JSON.parse(digestRiskStateText(digestRiskState(model()))); f(st); return digestRiskStateParse(JSON.stringify(st)); };
  const changes = d => ({ sla: d.sla.map(x => x.change), flagged: d.flagged.map(x => [x.row.roleId, x.change]) });

  ASSERTIONS.push(
    {
      name: 'N-613 AC1/AC17 config: names, links and risk numbers are checked; the new copy needs its placeholders',
      fn: function () {
        _assertEqual(digestConfigCheck(), true, 'AC17 the live block');
        const bad = f => { const c = _dgCfg(); f(c); let t = null; try { digestConfigCheck(c); } catch (e) { t = e; } return t; };
        _assertEqual(CONFIG.DIGEST.NAMES_MAX, 8, 'AC9 the digest lists up to 8 names');
        _assertEqual(CONFIG.DIGEST.LINKS.map(l => l.key + ':' + l.path), ['desktop:command-centre.html', 'phone:mobile.html'], 'AC7 desktop then phone');
        _assertEqual(CONFIG.DIGEST.LINK_PATH, undefined, 'the single link is gone');
        [c => { c.LINKS = [c.LINKS[1], c.LINKS[0]]; }, c => { c.LINKS.pop(); }, c => { c.LINKS[0].path = 'command-centre'; },
          c => { c.LINKS[1].text = 'noSuchKey'; }, c => { c.TEXT.teamsPhone = 'Phone'; },
          c => { c.NAMES_MAX = 2; }, c => { c.NAMES_MAX = 21; }, c => { c.NAMES_MAX = 8.5; },
          c => { c.RISK.MAX_ROWS = 0; }, c => { c.RISK.MAX_ROWS = 51; }, c => { c.RISK.STEP_DAYS = 0; }, c => { c.RISK.STEP_DAYS = 32; },
          c => { c.RISK.PREV_TRIES = 0; }, c => { c.RISK.PREV_TRIES = 11; }, c => { delete c.RISK; },
          c => { c.TEXT.riskSlaDays = 'late'; }, c => { c.TEXT.riskMore = 'more'; }, c => { c.TEXT.riskCleared = 'Cleared {day}'; },
          c => { c.TEXT.riskCompared = 'Change'; }, c => { c.TEXT.riskNew = ''; }, c => { delete c.TEXT.riskNoCompare; },
        ].forEach((f, i) => _assertEqual(!!bad(f), true, 'AC17 bad block #' + i + ' is refused'));
      },
    },
    {
      name: 'N-613 AC3 RiskState: ids, metric keys and numbers only (no name survives); the text round-trips; blank, bad JSON, another version and a wrong shape are null',
      fn: function () {
        const m = model();
        _assertEqual([m.sla.rows.length, m.flagged.rows.length], [1, 2], 'control: one breach, two flagged roles');
        const st = digestRiskState(m);
        const text = digestRiskStateText(st);
        [CUST, ROLE, 'Acme', 'Beta', 'Stalled', 'Slow converter', 'Time to first submission', 'Dev'].forEach(n => _assertEqual(text.includes(n), false, 'AC3 no "' + n + '" in the state'));
        _assertEqual(Object.keys(st), ['v', 'sla', 'flag'], 'AC3 the shape');
        const sk = Object.keys(st.sla)[0];
        _assertEqual(st.sla[sk], { p: '900', r: '50', m: 'firstSubmissionDays', d: 2 }, 'AC3 breach: project, role, metric key, days past target');
        _assertEqual(st.flag, { '51': { p: '901', s: 1, c: 0, o: 11 }, '52': { p: '901', s: 0, c: 1, o: 0 } }, 'AC3 flagged roles: reasons as bits, days over budget');
        _assertEqual(digestRiskStateParse(text), st, 'AC3 lossless round trip');
        ['', null, undefined, 'x', '[]', '{}', '{"v":2,"sla":{},"flag":{}}', '{"v":1,"sla":[],"flag":{}}', '{"v":1,"sla":{"a":{"p":"1"}},"flag":{}}',
          '{"v":1,"sla":{},"flag":{"1":{"p":"1","s":2,"c":0,"o":0}}}', '{"v":1,"sla":{},"flag":{"1":{"p":"1","s":0,"c":0}}}',
        ].forEach((t, i) => _assertEqual(digestRiskStateParse(t), null, 'AC3 unusable text #' + i + ' is null'));
        _assertEqual(digestRiskState(riskModel({ core: null, today: TODAY })), null, 'AC12 an unavailable model has no state');
        _assertEqual(digestRiskStateText(null), '', 'AC12 and writes a blank column');
        _assertEqual(digestRiskStateParse(digestRiskStateText(digestRiskState(model({ roles: [], headcount: [], activity: [] })))) !== null, true, 'a quiet day still has a (empty) state to compare with tomorrow');
      },
    },
    {
      name: 'N-613 AC4 comparison: no earlier state tags nothing; new, worse (new reason, whole-week step), unchanged and cleared; a weekly metric is never worse',
      fn: function () {
        const m = model();
        const none = digestRiskDiff(m, null);
        _assertEqual([none.comparable, none.cleared, none.counts], [false, [], { new: 0, worse: 0, cleared: 0 }], 'AC4 nothing to compare with: no tags, no cleared');
        _assertEqual(changes(none), { sla: [''], flagged: [['51', ''], ['52', '']] }, 'AC4 a first digest never claims new');
        const same = digestRiskDiff(m, withState(() => {}));
        _assertEqual([same.comparable, changes(same), same.counts], [true, { sla: [''], flagged: [['51', ''], ['52', '']] }, { new: 0, worse: 0, cleared: 0 }], 'AC4 the same picture: nothing changed');
        const fresh = digestRiskDiff(m, withState(st => { delete st.sla[Object.keys(st.sla)[0]]; delete st.flag['52']; }));
        _assertEqual(changes(fresh), { sla: ['new'], flagged: [['51', ''], ['52', 'new']] }, 'AC4 a key or role missing from the last state is new');
        _assertEqual(fresh.counts, { new: 2, worse: 0, cleared: 0 }, 'AC4 counts');
        const step = digestRiskDiff(m, withState(st => { st.flag['51'].o = 4; }));
        _assertEqual(changes(step).flagged, [['51', 'worse'], ['52', '']], 'AC4 days over budget 4 -> 11 crosses the 7-day band');
        const same7 = digestRiskDiff(m, withState(st => { st.flag['51'].o = 8; }));
        _assertEqual(changes(same7).flagged, [['51', ''], ['52', '']], 'AC4 8 -> 11 stays inside the band: not worse (days grow daily)');
        const reason = digestRiskDiff(m, withState(st => { st.flag['52'].c = 0; }));
        _assertEqual(changes(reason).flagged, [['51', ''], ['52', 'worse']], 'AC4 a role that gained a reason is worse');
        const reasonS = digestRiskDiff(m, withState(st => { st.flag['51'].s = 0; st.flag['51'].o = 0; }));
        _assertEqual(changes(reasonS).flagged[0], ['51', 'worse'], 'AC4 stalled newly added is worse');
        const sk = Object.keys(digestRiskState(m).sla)[0];
        const late = digestRiskDiff(model({}, '2026-11-04'), withState(() => {}));
        _assertEqual(changes(late).sla, ['worse'], 'AC4 days past target 2 -> 9 crosses the band (7 days later)');
        _assertEqual(digestRiskDiff(m, withState(st => { st.sla[sk].d = 1; })).sla.map(x => x.change), [''], 'AC4 2 vs 1: same band, not worse');
        const weekly = JSON.parse(JSON.stringify(m)); weekly.sla.rows[0].weekly = true; weekly.sla.rows[0].value = null;
        _assertEqual(digestRiskDiff(weekly, withState(st => { st.sla[sk].d = null; })).sla.map(x => x.change), [''], 'AC4 a weekly-metric row is never worse');
        _assertEqual(digestRiskDiff(weekly, withState(() => {})).sla.map(x => x.change), [''], 'AC4 ... even against a day count');
        const gone = digestRiskDiff(m, withState(st => { st.flag['77'] = { p: '900', s: 1, c: 0, o: 3 }; st.sla['900:ghost'] = { p: '901', r: '51', m: 'timeToHireDays', d: 4 }; }));
        _assertEqual(gone.cleared, [{ kind: 'sla', projectId: '901', roleId: '51', metric: 'timeToHireDays' }, { kind: 'flag', projectId: '900', roleId: '77', metric: '' }], 'AC4 in the last state, not today: cleared');
        _assertEqual(gone.counts.cleared, 2, 'AC4 cleared counted');
        const names = digestClearedTexts(gone, m, core().roles, CONFIG.DIGEST);
        _assertEqual(names, ['Beta · Stalled · Time to hire', CUST + ' · ' + CONFIG.DIGEST.TEXT.riskGone], 'AC4 cleared items are named from today\'s reads; a role no longer on the list says so');
        const lost = digestClearedTexts({ cleared: [{ kind: 'flag', projectId: '555', roleId: '556', metric: '' }] }, m, core().roles, CONFIG.DIGEST);
        _assertEqual(lost, [CONFIG.DIGEST.TEXT.riskGone], 'AC4 nothing resolves: one plain phrase');
        const unavailable = digestRiskDiff(riskModel({ core: null, today: TODAY }), withState(() => {}));
        _assertEqual([unavailable.comparable, unavailable.sla, unavailable.flagged, unavailable.cleared], [false, [], [], []], 'AC12 an unavailable model compares nothing');
        _assertEqual(digestRiskDiff(null, null).sla, [], 'no model does not throw');
      },
    },
    {
      name: 'N-613 AC5/AC6/AC8 render: names, days and reasons, new / worse as words, changes first under the cap, cleared in full, escaped; Teams in step',
      fn: function () {
        const prev = withState(st => { delete st.flag['52']; st.flag['51'].o = 4; st.flag['99'] = { p: '901', s: 1, c: 0, o: 0 }; });
        const r = render({}, { prev });
        const html = r.emailHtml;
        _assertEqual(html.includes('>Acme &lt;b&gt;&amp;Co &quot;x&quot; (1)</p>') && html.includes('Dev &lt;i&gt;role&lt;/i&gt; · Time to first submission'), true, 'AC6 customer line and role row are present and escaped');
        _assertEqual(/<b>|<i>|<script/.test(html), false, 'AC6 no markup from the data');
        _assertEqual(html.includes('Time to first submission: 2 days past target (7 days)'), true, 'AC6 how late, against what');
        _assertEqual(html.includes('18 days in Submitted (budget 7)') && html.includes('Low conversion'), true, 'AC6 the flagged reasons carry their days');
        _assertEqual(html.includes('>Worse · Stalled · '), true, 'AC6 worse is a word');
        _assertEqual(html.includes('>New · Slow converter · '), true, 'AC6 new is a word');
        _assertEqual(html.includes('Change since Tue 27 Oct'), true, 'AC5 the caption names the day compared with');
        _assertEqual(html.includes('Cleared since Tue 27 Oct: Beta · a role no longer on the list'), true, 'AC5 the cleared line: role 99 is not in today\'s reads, so it says so, with its project');
        _assertEqual(/rgba\(|display:flex/.test(html), false, 'AC6 no rgba, no flex');
        _assertEqual(r.counts, Object.assign({ needsYou: 0, risk: 3, movement: 0, unavailable: 0 }, { new: 1, worse: 1, cleared: 1 }), 'AC4 counts are numbers');
        const t = r.teamsText.split('\n');
        _assertEqual(t.filter(x => x.startsWith('• ')).length, 2 + 3, 'AC8 one bullet per briefing line (2) and per risk row (3)');
        const iNew = t.findIndex(x => x.startsWith('• New · ')), iWorse = t.findIndex(x => x.startsWith('• Worse · '));
        _assertEqual(iNew > -1 && iWorse > -1 && iNew < iWorse, true, 'AC5 within a section new comes before worse');
        _assertEqual(t.slice(-2), ['Desktop: https://momentumglobal.github.io/newton/command-centre.html', 'Phone: https://momentumglobal.github.io/newton/mobile.html'], 'AC8 the two links end the Teams text');
        _assertEqual(/&amp;|&lt;|&quot;|<table|<p[ >]|<td/.test(r.teamsText), false, 'AC8 Teams text is plain: no HTML markup or entities (the name\'s own characters stay as typed)');
        _assertEqual(r.teamsText.includes(CUST), true, 'AC8 control: the customer name is there, as plain text');
        // the email's words are the Teams words
        t.filter(x => x.startsWith('• ')).forEach(x => _assertEqual(html.includes(escHtml(x.slice(2))), true, 'AC8 in step: ' + x));
        // order and cap: one row per section, changes first
        const cfg1 = _dgCfg(); cfg1.RISK.MAX_ROWS = 1;
        const c1 = render({}, { prev: withState(st => { delete st.flag['52']; }) }, cfg1);
        const f = c1.teamsText.split('\n');
        _assertEqual(f.filter(x => x.startsWith('• ') && /Stalled|Slow converter/.test(x)).length, 1, 'AC5 the cap shows one flagged row');
        _assertEqual(f.some(x => x.startsWith('• New · Slow converter')), true, 'AC5 the new row that sits last in riskModel order survives the cap');
        _assertEqual(f.includes('+1 more, open Newton'), true, 'AC5 the cut is said');
        const c0 = render({}, { prev: withState(() => {}) }, cfg1);
        _assertEqual(c0.teamsText.split('\n').filter(x => x.startsWith('• ') && /Stalled|Slow converter/.test(x))[0].includes('Stalled'), true, 'AC5 with no changes the worst-first order stands');
        // no earlier state
        const n = render({}, { prev: null, prevDay: '' });
        _assertEqual(n.emailHtml.includes('No earlier digest to compare with') && !/New · |Worse · |Cleared since/.test(n.emailHtml), true, 'AC5 caption, no tags, no cleared line');
        _assertEqual(n.counts.new + n.counts.worse + n.counts.cleared, 0, 'AC5 nothing counted');
        _assertEqual(n.teamsText.includes('No earlier digest to compare with'), true, 'AC8 Teams says so too');
        // no risk option at all = today's digest, bar the buttons
        const plain = digestRender(brief(), { day: TODAY, baselineDay: PREV });
        _assertEqual(/Change since|No earlier digest|Cleared since/.test(plain.emailHtml), false, 'AC5 no risk input, no risk detail');
      },
    },
    {
      name: 'N-613 AC5 an all-clear morning that has cleared items still says so; the subject stays all clear',
      fn: function () {
        const quiet = { roles: [], headcount: [], activity: [], stageRows: [] };
        const prev = withState(() => {});
        const r = render(quiet, { prev });
        _assertEqual(r.clear, true, 'AC5 nothing at risk: all clear');
        _assertEqual(r.subject, 'Newton · Morning briefing · Wed 28 Oct · all clear', 'AC5 subject');
        _assertEqual(/Cleared since Tue 27 Oct: /.test(r.emailHtml) && r.emailHtml.includes('Delivery risk'), true, 'AC5 the cleared line sits in its own risk card');
        _assertEqual(r.counts.cleared, 3, 'AC5 three cleared');
        _assertEqual(r.teamsText.includes('Nothing needs you this morning.') && r.teamsText.includes('Cleared since Tue 27 Oct: '), true, 'AC8 Teams too');
        const none = render(quiet, { prev: digestRiskStateParse(digestRiskStateText(digestRiskState(model(quiet)))) });
        _assertEqual(/Cleared since|No earlier digest|Change since/.test(none.emailHtml), false, 'AC5 a quiet day against a quiet day says nothing more');
        const noModel = digestRender(brief({ roles: null }), { day: TODAY, baselineDay: PREV, risk: { model: null, prev, prevDay: PREV, roles: [] } });
        _assertEqual(/Cleared since|No earlier digest|Change since/.test(noModel.emailHtml), false, 'AC12 no risk rows, no risk detail');
      },
    },
    {
      name: 'N-613 AC7 two buttons in ONE table, desktop then phone, escaped and cell-filled; the single emailBrandButton is unchanged',
      fn: function () {
        const r = render({}, { prev: null });
        const i1 = r.emailHtml.indexOf('Open on desktop'), i2 = r.emailHtml.indexOf('Open on phone');
        _assertEqual(i1 > 0 && i2 > i1, true, 'AC7 desktop first');
        _assertEqual(r.emailHtml.slice(i1, i2).includes('</table>'), false, 'AC7 same table: nothing closes between the buttons');
        _assertEqual(r.emailHtml.includes('href="https://momentumglobal.github.io/newton/command-centre.html"') && r.emailHtml.includes('href="https://momentumglobal.github.io/newton/mobile.html"'), true, 'AC7 both links');
        _assertEqual(r.emailHtml.includes('Open Newton'), false, 'AC7 the single button is gone');
        const row = emailBrandButtonRow([{ label: 'A <1>', href: 'https://x.test/?a=1&b="2"' }, { label: 'B', href: 'https://x.test/b' }]);
        _assertEqual((row.match(/<table/g) || []).length, 1, 'AC7 one table');
        _assertEqual((row.match(/<td bgcolor="/g) || []).length, 2, 'AC7 one filled cell per button');
        _assertEqual(row.includes('A &lt;1&gt;') && row.includes('href="https://x.test/?a=1&amp;b=&quot;2&quot;"') && row.includes('bgcolor="' + CONFIG.EMAIL_BRAND.COLOURS.navy + '"'), true, 'AC7 escaped, cell-filled');
        _assertEqual(/rgba\(|display:flex|float:/.test(row), false, 'AC7 Outlook-safe');
        _assertEqual([emailBrandButtonRow([]), emailBrandButtonRow(null), emailBrandButtonRow([{ label: '', href: 'x' }])], ['', '', ''], 'AC7 nothing to draw');
        const one = emailBrandButton('Go', 'https://x.test/');
        _assertEqual(one.includes('<table') && one.includes('>Go</a>') && !one.includes('buttonGap'), true, 'AC7 emailBrandButton is as it was');
      },
    },
    {
      name: 'N-613 AC1/AC9 names: the digest lists up to 8 per line with "+N more"; without topN the phone still lists 3',
      fn: function () {
        const day = '2026-12-10';
        const people = n => Array.from({ length: n }, (x, i) => ({ id: i + 1, EmployeeName: 'P' + (i + 1), Title: 'P' + (i + 1), StartDate: '2026-12-11', IsActive: true }));
        const line = (n, topN) => _brLine(buildBriefing({ today: day, baseline: { day: '2026-12-09', kind: 'digest' }, core: _brCore(), people: people(n), goals: [], actions: [], signoffs: false, health: false, topN }), 'joiners').text;
        const names = t => t.split(': ')[1];
        _assertEqual(names(line(8, 8)), 'P1 (Fri), P2 (Fri), P3 (Fri), P4 (Fri), P5 (Fri), P6 (Fri), P7 (Fri), P8 (Fri)', 'AC9 exactly 8: all 8, no tail');
        _assertEqual(names(line(9, 8)).endsWith('P8 (Fri) +1 more'), true, 'AC9 9 names: 8 and "+1 more"');
        _assertEqual(names(line(9)), 'P1 (Fri), P2 (Fri), P3 (Fri) +6 more', 'AC1 no topN: the phone\'s 3');
        _assertEqual(names(line(9, 0)).endsWith('+6 more') && names(line(9, 'x')).endsWith('+6 more'), true, 'AC1 a bad topN falls back to TOP_N');
        _assertEqual(briefingNames(['a', 'b', 'c', 'd'], 4), 'a, b, c, d', 'AC1 briefingNames takes the limit');
        const sla = _brLine(buildBriefing({ today: _brToday, baseline: { day: '2026-10-27', kind: 'digest' }, core: core({ projects: [1, 2, 3, 4, 5].map(i => ({ id: 900 + i - 1, CustomerName: 'C' + i, ProjectType: 'Embedded' })) }), people: [], goals: [], actions: [], signoffs: false, health: false, topN: 8 }), 'slaBreaches');
        _assertEqual(sla.text.includes('C1'), true, 'AC9 the SLA line names customers through the same limit');
      },
    },
    {
      name: 'N-613 AC15 counts agree: riskModel and the briefing count the same breaches and flagged roles on the same input',
      fn: function () {
        [{}, { roles: [], headcount: [] }, { activity: [] }].forEach((o, i) => {
          const m = model(o), b = brief(o);
          _assertEqual([m.sla.count, m.flagged.count], [(_brLine(b, 'slaBreaches') || { count: 0 }).count, (_brLine(b, 'flaggedRoles') || { count: 0 }).count], 'AC15 case ' + i);
        });
      },
    },
    {
      name: 'N-613.1 AC1-AC3/AC5/AC6/AC7 layout: note, headline lines, sub-headings, one line per customer, rows under it; the caption once; Teams in step',
      fn: function () {
        const C = CONFIG.EMAIL_BRAND.COLOURS;
        const h = render({}, { prev: null, prevDay: '' }).emailHtml;
        const order = ['>Delivery risk</p>', 'Current state · No earlier digest to compare with', '>Alert · ', '>SLA breaches</p>', '>Acme &lt;b&gt;&amp;Co &quot;x&quot; (1)</p>',
          '>Flagged roles</p>', '>Beta (2)</p>'].map(x => h.indexOf(x));
        _assertEqual(order.every((x, i) => x > -1 && (i === 0 || x > order[i - 1])), true, 'AC1 the card reads title, note, headline lines, SLA breaches, customer, Flagged roles, customer: ' + order.join(','));
        _assertEqual(h.split('Current state').length - 1, 1, 'AC5 the caption is there once');
        _assertEqual(/\(current state\)/i.test(h) && true, false, 'AC5 no caption in brackets after the line');
        _assertEqual(h.split('No earlier digest to compare with').length - 1, 1, 'AC5 the comparison caption is there once');
        _assertEqual(h.includes('color:' + C.muted) && !h.includes('Beta · Stalled'), true, 'AC2 the note is grey; the customer name is not repeated on its rows');
        _assertEqual(h.split('>Beta (2)</p>').length - 1, 1, 'AC2 one line for the customer');
        _assertEqual(render({}, { prev: withState(() => {}) }).emailHtml.includes('Current state · Change since Tue 27 Oct'), true, 'AC5 with a comparison the note says which day');
        const bare = digestRender(brief(), { day: TODAY, baselineDay: PREV }).emailHtml;
        _assertEqual(bare.split('Current state').length - 1 === 1 && !/\(current state\)/i.test(bare), true, 'AC5 without the risk option the caption still moves to the note');
        const quiet = render({ roles: [], headcount: [], activity: [], stageRows: [] }, { prev: withState(() => {}) }).emailHtml;
        _assertEqual(quiet.includes('Current state') || quiet.includes(C.muted), false, 'AC5 nothing to caption, no note');
        const t = render({}, { prev: null, prevDay: '' }).teamsText.split('\n');
        const iSla = t.indexOf('SLA breaches'), iFl = t.indexOf('Flagged roles');
        _assertEqual(iSla > 0 && t[iSla - 1] === '' && t[iSla + 1] === '' && t[iSla + 2] === CUST + ' (1)' && t[iSla + 3].startsWith('• Dev <i>role</i> · Time to first submission'), true, 'AC7 Teams: sub-heading and customer line each after a blank line, rows as bullets');
        _assertEqual(iFl > iSla && t[iFl + 2] === 'Beta (2)', true, 'AC7 Teams: flagged section');
        _assertEqual(t.indexOf('Current state · No earlier digest to compare with') < t.findIndex(x => x.startsWith('• ')), true, 'AC7 Teams: the note comes before the lines');
        _assertEqual(/<[a-z\/]|&amp;|&lt;|&quot;/.test(t.filter(x => !x.includes(CUST) && !x.includes(ROLE)).join('\n')), false, 'AC7 Teams has no layout markup');
      },
    },
    {
      name: 'N-613.1 AC2-AC4 grouping: customers in first-row order, counts from the full list, hire label only for a role with two rows; the cap still counts',
      fn: function () {
        const cfg = _dgCfg();
        const row = (id, proj, role, hire) => ({ id, row: { projectId: proj, project: 'P' + proj, roleId: role, hireLabel: hire } });
        const wording = (it, c, withHire) => it.id + (withHire ? '+' + it.row.hireLabel : '');
        const A1 = row('a1', '1', 'r1', 'H1'), B1 = row('b1', '2', 'r2', 'H1'), A2 = row('a2', '1', 'r1', 'H2'), A3 = row('a3', '1', 'r3', 'H1');
        const g = digestRiskGroups([B1, A1, A2], [A1, B1, A2, A3], wording, cfg);
        _assertEqual(g, [{ customer: 'P2', count: 1, rows: ['b1'] }, { customer: 'P1', count: 3, rows: ['a1+H1', 'a2+H2'] }], 'AC2/AC3 order of first shown row; count from the full list; hire only where r1 has two rows');
        _assertEqual(digestRiskGroups([A1], [A1, A2], wording, cfg)[0].rows, ['a1+H1'], 'AC4 the rule reads the full list, not the rows shown');
        _assertEqual(digestRiskGroups([A3], [A1, A3], wording, cfg)[0].rows, ['a3'], 'AC4 one row for a role: no hire label');
        _assertEqual(digestRiskGroups([{ id: 'x', row: { projectId: null, project: 'Other', roleId: 'r9' } }], [{ id: 'x', row: { projectId: null, project: 'Other', roleId: 'r9' } }], wording, cfg)[0].customer, 'Other', 'AC2 no project: grouped under its label');
        const sla = model().sla.rows[0];
        _assertEqual(typeof sla.hireLabel === 'string' && sla.hireLabel.length > 0, true, 'AC4 control: the fixture breach has a hire label');
        const off = digestSlaRowText({ row: sla, change: '' }, CONFIG.DIGEST, false), on = digestSlaRowText({ row: sla, change: '' }, CONFIG.DIGEST, true);
        _assertEqual([off.includes(sla.hireLabel), on.includes(' · ' + sla.hireLabel), off.includes(sla.project)], [false, true, false], 'AC4 the SLA row: hire label on request, never the customer');
        const c1 = _dgCfg(); c1.RISK.MAX_ROWS = 1;
        const r = render({}, { prev: null, prevDay: '' }, c1);
        _assertEqual(r.emailHtml.includes('>Beta (2)</p>') && r.emailHtml.includes('>+1 more, open Newton</p>') && r.counts.risk === 3, true, 'AC3 the customer line counts both roles while one is shown; the cut is said');
      },
    },
    {
      name: 'N-613.1 AC8/AC16-AC18 look and width: the grey passes contrast, no hex or px in digest-logic.js, fluid up to the configured width with the Outlook ghost table, the config check',
      fn: function () {
        const C = CONFIG.EMAIL_BRAND.COLOURS, D = CONFIG.DIGEST;
        const lum = hex => { const v = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 3 - 1), 16) / 255).map(x => (x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4))); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
        const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
        _assertEqual([ratio(C.muted, C.card) >= 4.5, ratio(C.muted, C.white) >= 4.5], [true, true], 'AC8 the muted grey reads on the card and on white');
        const src = _vendorStripJsComments(ALL_SOURCES['digest-logic.js']);
        _assertEqual([/#[0-9a-fA-F]{3,8}\b/.test(src), /\b\d+px\b/.test(src), /max-width|width=/.test(src)], [false, false, false], 'AC8/AC17 no colour, size or width written in digest-logic.js');
        const h = render({}, { prev: null, prevDay: '' }).emailHtml;
        const W = D.EMAIL_MAX_WIDTH;
        _assertEqual(W, 720, 'AC17 the digest maximum');
        _assertEqual(h.startsWith('<!--[if mso]><table role="presentation" width="' + W + '" align="center"') && h.endsWith('</table><!--[if mso]></td></tr></table><![endif]-->'), true, 'AC17 the ghost table wraps the email, once');
        _assertEqual(h.split('<!--[if mso]>').length - 1 === 2 && h.split('<![endif]-->').length - 1 === 2, true, 'AC17 two conditional comments, both closed');
        _assertEqual(h.includes('width="100%"') && h.includes('max-width:' + W + 'px;margin:0 auto') && !h.includes('width:600px'), true, 'AC17 the table is fluid up to the maximum, centred');
        _assertEqual(h.split('<table').length === h.split('</table>').length, true, 'AC17 tables balance');
        _assertEqual(h.includes('src="https://momentumglobal.github.io/newton/') && /width="169"/.test(h), true, 'AC17 the logo keeps its fixed size');
        const plain = emailBrandHtml({ sections: ['<p>a</p>'] });
        _assertEqual(plain.startsWith('<table role="presentation" width="600"') && !plain.includes('[if mso]') && !plain.includes('max-width:' + W), true, 'AC16 without maxWidth the kit is the fixed 600px email');
        [0, -5, 1.5, '720', null, NaN].forEach(w => _assertEqual(emailBrandHtml({ sections: ['<p>a</p>'], maxWidth: w }), plain, 'AC16 a bad maxWidth (' + String(w) + ') changes nothing'));
        const bad = f => { const c = _dgCfg(); f(c); let t = null; try { digestConfigCheck(c); } catch (e) { t = e; } return t; };
        [c => { c.EMAIL_MAX_WIDTH = 559; }, c => { c.EMAIL_MAX_WIDTH = 901; }, c => { c.EMAIL_MAX_WIDTH = 720.5; }, c => { delete c.EMAIL_MAX_WIDTH; },
          c => { c.TEXT.riskGroup = '{customer}'; }, c => { c.TEXT.riskGroup = '({n})'; }, c => { c.TEXT.subSla = ''; }, c => { c.TEXT.subFlagged = ''; }, c => { c.TEXT.riskNoteJoin = ''; },
        ].forEach((f, i) => _assertEqual(!!bad(f), true, 'AC18 bad block #' + i + ' is refused'));
        _assertEqual(digestConfigCheck(), true, 'AC18 the live block');
      },
    },
  );
}());
