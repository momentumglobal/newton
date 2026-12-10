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
      _assertEqual(r.emailHtml.includes('Nothing needs you this morning.') && r.emailHtml.includes('Open Newton') && r.emailHtml.includes('https://momentumglobal.github.io/newton/mobile.html'), true, 'AC6 body and link');
      _assertEqual(r.teamsText, 'Newton morning briefing · Thu 10 Dec\nSince Wed 9 Dec\n\nNothing needs you this morning.', 'AC6 Teams text');
      _assertEqual(r.counts, { needsYou: 0, risk: 0, movement: 0, unavailable: 0 }, 'AC6 counts');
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
        ['slaProjectResults', 'tallyRoleFlags', 'bizgoalsOverdueActions', 'peopleStartingBetween', 'approvalsModel', 'oldestOpenHeadcountIndex'].forEach(fn =>
          _assertEqual(code.includes(fn), false, 'AC8 ' + f + ' holds no ' + fn + ' (the rules are briefing-logic.js\'s)'));
      });
      _assertEqual(/#[0-9a-fA-F]{6}\b/.test(strip(ALL_SOURCES['digest-logic.js'])), false, 'AC8 digest-logic.js holds no hex colour');
      _assertEqual(/buildBriefing\(/.test(strip(REPO_FILES.digestWorker)), false, 'AC8 the worker does not build the briefing');
      _assertEqual(/writeDigestForDay\(/.test(REPO_FILES.digestWorker), true, 'AC8 the worker calls the writer');
      _assertEqual(/signoffs: false/.test(strip(ALL_SOURCES['api-digest.js'])) && /health: false/.test(strip(ALL_SOURCES['api-digest.js'])), true, 'AC8 the digest asks for no sign-offs and no Data Health');
      _assertEqual(/getTodaySignoffs|getApprovalsInputs/.test(strip(ALL_SOURCES['api-digest.js'])), false, 'AC8 the digest never reads the PDP / onboarding lists');
      Object.keys(ALL_HTML).forEach(page => _assertEqual(/src="[^"]*(digest-config|digest-logic|api-digest)\.js"/.test(ALL_HTML[page]), false, 'AC8 ' + page + ' does not load a digest file'));
      ['digest-config.js', 'digest-logic.js', 'api-digest.js'].forEach(f => _assertEqual(/\b(document|window|localStorage|sessionStorage|registerActions)\b/.test(strip(ALL_SOURCES[f])), false, 'AC8 ' + f + ' is declarations-only: no DOM, storage or action registration'));
      _assertEqual(CONFIG.MCP.scripts.some(s => /digest/.test(s)), false, 'AC8 CONFIG.MCP.scripts does not list a digest file');
      _assertEqual(CONFIG.LIST_FIELDS.DigestQueue, ['Title', 'TriggerKey', 'RecipientEmail', 'DigestDay', 'Status', 'EmailHtml', 'TeamsText'], 'AC8 LIST_FIELDS');
      _assertEqual(FIELD_ALIASES.DigestQueue, {}, 'AC8 FIELD_ALIASES is {} (so the schema check watches it)');
    },
  },
);
