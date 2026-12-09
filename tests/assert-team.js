// tests/assert-team.js — N-595: the Director Mobile Team screen rules (js/team-logic.js, js/team-config.js, js/api-team.js).
// Pure fixtures (People rows, roles, activity, Assignments) run through the real buildScorecardCards / tallyRoleFlags; the PDP and onboarding
// slots are hand-built in the shape pdpTeamRows / onbTeamRow return. Loads AFTER tests/assert-risk.js and pushes this domain's entries
// into ASSERTIONS.

(function () {
  const TODAY = '2026-10-28';
  const at = d => d + 'T12:00:00Z';
  const P = (id, name, level, email, o) => Object.assign({ id, EmployeeName: name, Level: level, WorkEmail: email, IsActive: true, ReportsTo: 'dana@x.com', StartDate: '2024-03-04T00:00:00Z' }, o || {});
  const PEOPLE = [
    P(1, 'Dana DM', 'SDM', 'dana@x.com', { ReportsTo: 'chris@x.com' }),
    P(2, 'Tom TP', 'TP', 'tom@x.com'),
    P(3, 'Pat PTP', 'PTP', 'pat@x.com'),
    P(4, 'Sam STP', 'STP', 'sam@x.com'),
    P(5, 'Chris CSD', 'CSD', 'chris@x.com'),
    P(6, 'Ivy Internal', '', 'ivy@x.com', { StaffType: 'Internal' }),
    P(7, 'Ext Partner', '', 'ext@x.com', { StaffType: 'External' }),
    P(8, 'Gone TP', 'TP', 'gone@x.com', { IsActive: false }),
    P(9, 'Place Holder', 'TP', 'ph@x.com', { IsPlaceholder: true }),
    P(10, 'No Email', 'TP', ''),
    P(11, 'Dup Tom', 'TP', 'TOM@x.com', { id: 2 }),
  ];
  const PROJECTS = [{ id: 900, CustomerName: 'Acme', ProjectType: 'Embedded' }, { id: 901, CustomerName: 'Beta', ProjectType: 'Embedded' }];
  const role = (id, tp, proj, stage) => ({ id, Stage: stage || 'Sourcing', TalentPartner: tp, ProjectIDLookupId: proj, Department: 'Engineering', Location: 'UK', Title: 'Role ' + id });
  const ROLES = [
    role(1, 'tom@x.com', 900), role(2, 'tom@x.com', 900, 'Placed'), role(3, 'pat@x.com', 901), role(4, 'pat@x.com', 900), role(5, 'sam@x.com', 901, 'Backlog'),
  ];
  const act = (tp, roleId, o) => Object.assign({ TalentPartner: tp, RoleIDLookupId: roleId, WeekEndingDate: at('2026-10-25'), Outreach: 20, Responses: 8, Submitted: 5, Interview1: 3, Offers: 1, Hires: 0 }, o || {});
  // Tom: healthy conversion on role 1. Pat: role 3 is conversion-flagged (plenty submitted, no interviews). Sam: no activity at all.
  const ACTIVITY = [act('tom@x.com', 1), act('pat@x.com', 3, { Interview1: 0, Offers: 0, Responses: 2 }), act('pat@x.com', 4)];
  const DATA = { activity: ACTIVITY, placements: [], allRoles: ROLES, allProjects: PROJECTS, stageHistory: {}, openSince: new Map() };
  const ASSIGN = [
    { UserEmail: 'dana@x.com', ProjectID: 900 },
    { UserEmail: 'dana@x.com', ProjectID: 901, IsForecast: true },
    { UserEmail: 'tom@x.com', ProjectID: 901 },
  ];
  const CORE = { people: PEOPLE, data: DATA, assignments: ASSIGN };
  const model = o => teamModel(Object.assign({ core: CORE, today: TODAY }, o || {}));
  const rowOf = (m, id) => { let r = null; m.groups.forEach(g => g.rows.forEach(x => { if (x.personId === String(id)) r = x; })); return r; };
  const names = (m, key) => m.groups.find(g => g.key === key).rows.map(r => r.name);
  const allKeys = (v, out = []) => {
    if (Array.isArray(v)) v.forEach(x => allKeys(x, out));
    else if (v && typeof v === 'object' && !(v instanceof Map)) Object.keys(v).forEach(k => { out.push(k); allKeys(v[k], out); });
    return out;
  };
  const PDP = o => ({ today: TODAY, rows: [Object.assign({ personId: '2', attention: 'none', toSign: false, prepReady: false, noMeetings: false, lmName: 'Dana DM',
    summary: { total: 4, done: 1, skipped: 0, overdue: 0, due: 1, upcoming: 2 }, next: { label: 'Q4 monthly', due: '2026-10-31', state: 'due' },
    meetings: [{ MeetingType: 'Monthly', Period: '2026-10', Status: 'PrepOpen', DueDate: '2026-10-31T00:00:00Z' }] }, o || {})] });
  const SO = (k, label, o) => Object.assign({ label, signed: false, canSign: false }, o || {});
  const ONB = o => ({ rows: [Object.assign({ personId: '3', planId: 7, status: 'Active', dayNumber: 12, pct: 40, done: 4, total: 10, overdue: 1, next: { label: 'Role-play', dueISO: '2026-10-30' },
    show: { roleplay: true, countersign: true, pdp: true }, lineManagerName: 'Dana DM',
    signoff: { roleplay: SO('roleplay', 'Role-play'), day30lm: SO('day30lm', 'Day 30 line manager'), csd: SO('csd', 'CSD countersign') } }, o || {})] });
  const D12 = () => new Date(2026, 9, 28, 12);

  ASSERTIONS.push(
    {
      name: 'N-595 teamMembers — DM = SDM, TP = PTP / STP / TP; CSD, internal, external, inactive, placeholder, no-email and duplicate ids are absent; group order then A to Z',
      fn: function () {
        const m = teamMembers(PEOPLE);
        _assertEqual(m.map(x => [x.group, x.name]), [['dm', 'Dana DM'], ['tp', 'Pat PTP'], ['tp', 'Sam STP'], ['tp', 'Tom TP']], 'members');
        _assertEqual(m.map(x => x.email), ['dana@x.com', 'pat@x.com', 'sam@x.com', 'tom@x.com'], 'emails are lower-case keys');
        _assertEqual(teamMembers([]).length + teamMembers(null).length + teamMembers(undefined).length, 0, 'no people, no rows, no throw');
        _assertEqual(teamMembers([P(1, 'A', 'TP', 'a@x.com')], [{ key: 'x', levels: ['PTP'] }]).length, 0, 'a Level in no group never appears (control: the group list decides)');
        _assertEqual(CONFIG.TEAM.GROUPS.map(g => g.key + ':' + g.levels.join('/')), ['dm:SDM', 'tp:PTP/STP/TP'], 'the Level map is the config constant');
      },
    },
    {
      name: 'N-595 teamModel — not loaded = pending, failed people read = unavailable (never an empty list), a null slot degrades only its own part',
      fn: function () {
        _assertEqual([teamModel({ core: undefined, today: TODAY }).state, teamModel().state], ['pending', 'pending'], 'pending');
        _assertEqual([teamModel({ core: null, today: TODAY }).state, teamModel({ core: { people: null, data: DATA, assignments: [] }, today: TODAY }).state], ['unavailable', 'unavailable'], 'unavailable');
        const m = model();
        _assertEqual([m.state, m.asOf, m.periodLabel, m.groups.map(g => g.key)], ['ok', TODAY, 'Rolling quarter', ['dm', 'tp']], 'ok model and period label');
        const noData = teamModel({ core: { people: PEOPLE, data: null, assignments: ASSIGN }, today: TODAY });
        _assertEqual([rowOf(noData, 2).scorecard.state, rowOf(noData, 2).roles.state, rowOf(noData, 1).scorecard.state, rowOf(noData, 1).roles.state], ['unavailable', 'unavailable', 'na', 'unavailable'], 'a failed scorecard read blanks scorecard and roles, not the screen');
        const noAssign = teamModel({ core: { people: PEOPLE, data: DATA, assignments: null }, today: TODAY });
        _assertEqual([rowOf(noAssign, 1).roles.state, rowOf(noAssign, 2).roles.state], ['unavailable', 'ok'], 'a failed Assignments read blanks DM roles only');
        const none = teamModel({ core: { people: [], data: DATA, assignments: [] }, today: TODAY });
        _assertEqual([none.state, none.groups.map(g => g.rows.length)], ['ok', [0, 0]], 'a real empty list is empty rows, state ok');
      },
    },
    {
      name: 'N-595 scorecard slot — a TP headline equals the buildScorecardCards rows; no activity = none; a DM = na and carries no metrics',
      fn: function () {
        const period = scorecardPeriod(CONFIG.TEAM.PERIOD, D12());
        const cards = buildScorecardCards({ people: [{ email: 'tom@x.com', name: 'Tom TP' }], data: DATA, period, today: D12() }).cards;
        const m = model();
        const tom = rowOf(m, 2).scorecard;
        _assertEqual(tom.state, 'ok', 'Tom has a card');
        _assertEqual(tom.metrics, cards[0].scorecard.metrics, 'the six rows are the card\'s own');
        _assertEqual(tom.headline, teamScorecardHeadline(cards[0].scorecard.metrics), 'the headline is a view of those rows');
        _assertEqual(tom.headline.map(s => s.split(' ')[0]).sort(), ['Hires', 'Interview-to-offer', 'Submission'], 'the three ROW_METRICS labels');
        _assertEqual(rowOf(m, 4).scorecard, { state: 'none' }, 'a TP with no activity this period');
        _assertEqual(rowOf(m, 1).scorecard, { state: 'na' }, 'a DM has no scorecard');
        _assertEqual(teamMetricText({ value: 42, unit: '%' }) + '|' + teamMetricText({ value: 5.5, unit: ':1' }) + '|' + teamMetricText({ value: 30, unit: 'days' }) + '|' + teamMetricText({ value: 3, unit: 'hires' }) + '|' + teamMetricText({ value: null, unit: '%' }), '42%|5.5:1|30 days|3|—', 'metric text');
        _assertEqual(teamScorecardHeadline([{ label: 'Hires', value: 2, unit: 'hires' }], ['Hires', 'Nope']), ['Hires 2'], 'a label the card lacks is skipped');
      },
    },
    {
      name: 'N-595 teamRoleHealth — TP roles are the card\'s open roles; DM roles are open roles on assigned projects (forecast rows add none); health equals the card\'s roleHealth',
      fn: function () {
        const m = model();
        const pat = rowOf(m, 3).roles, tom = rowOf(m, 2).roles, dana = rowOf(m, 1).roles;
        _assertEqual(tom.openRoles.map(r => r.id), [1], 'Tom: the Placed role is closed');
        _assertEqual(pat.openRoles.map(r => r.id), [3, 4], 'Pat: two open roles');
        _assertEqual(dana.openRoles.map(r => r.id).sort(), [1, 4], 'Dana: open roles on project 900 only (901 is a forecast row)');
        _assertEqual(rowOf(m, 4).roles.openRoles.map(r => r.id), [], 'Sam: a Backlog role is not open');
        _assertEqual([pat.health.total, pat.health.flagged, pat.health.conversion], [2, 1, 1], 'Pat: one conversion-flagged role');
        _assertEqual([tom.health.total, tom.health.flagged], [1, 0], 'Tom: healthy');
        const cards = buildScorecardCards({ people: [{ email: 'pat@x.com', name: 'Pat' }, { email: 'tom@x.com', name: 'Tom' }], data: DATA, period: scorecardPeriod(CONFIG.TEAM.PERIOD, D12()), today: D12() }).cards;
        cards.forEach(c => _assertEqual(rowOf(m, c.email === 'pat@x.com' ? 3 : 2).roles.health, c.roleHealth, c.email + ': parity with buildScorecardCards roleHealth'));
        _assertEqual(typeof pat.health.behind, 'number', 'behind-pace is a count, never part of flagged');
        _assertEqual(teamRoleHealth({ member: { group: 'dm', email: 'nobody@x.com' }, data: DATA, assignments: ASSIGN, today: TODAY }).openRoles, [], 'a DM with no assignments has no roles');
      },
    },
    {
      name: 'N-595 PDP and onboarding slots — pending / unavailable / none / ok; the chip data equals the pdpTeamRows and onbTeamRow fields; no plan is quiet, not an error',
      fn: function () {
        const pend = model();
        _assertEqual([rowOf(pend, 2).pdp.state, rowOf(pend, 2).onboarding.state], ['pending', 'pending'], 'before the halves load');
        const bad = model({ pdp: null, onboarding: null });
        _assertEqual([rowOf(bad, 2).pdp.state, rowOf(bad, 2).onboarding.state], ['unavailable', 'unavailable'], 'failed reads');
        const off = model({ pdp: { none: true }, onboarding: { none: true } });
        _assertEqual([rowOf(off, 2).pdp, rowOf(off, 2).onboarding], [{ state: 'none', off: true }, { state: 'none' }], 'PDP gate off and no plans are quiet');
        const ok = model({ pdp: PDP({ attention: 'overdue', toSign: true }), onboarding: ONB() });
        const tom = rowOf(ok, 2).pdp;
        _assertEqual([tom.state, tom.attention, tom.toSign, tom.summary.done, tom.summary.total, tom.next.label, tom.lmName], ['ok', 'overdue', true, 1, 4, 'Q4 monthly', 'Dana DM'], 'PDP fields');
        _assertEqual(tom.meetings.length, 1, 'meeting list built');
        _assertEqual(typeof tom.meetings[0].label + typeof tom.meetings[0].state, 'stringstring', 'meeting label and state come from the PDP engine');
        _assertEqual(rowOf(ok, 3).pdp, { state: 'none' }, 'a person absent from the PDP view is none');
        const pat = rowOf(ok, 3).onboarding;
        _assertEqual([pat.state, pat.dayNumber, pat.pct, pat.overdue, pat.awaitsSignoff, pat.next.due], ['ok', 12, 40, 1, false, '2026-10-30'], 'onboarding fields');
        _assertEqual(rowOf(ok, 2).onboarding, { state: 'none' }, 'no plan is none');
        const sign = model({ onboarding: ONB({ signoff: { roleplay: SO('roleplay', 'Role-play'), day30lm: SO('day30lm', 'Day 30 line manager', { canSign: true }), csd: SO('csd', 'CSD') } }) });
        _assertEqual(rowOf(sign, 3).onboarding.awaitsSignoff, true, 'awaitsSignoff is onbRowAwaitsSignoff');
        _assertEqual(rowOf(sign, 3).attention, 'sign', 'a sign-off waiting is the sign attention');
      },
    },
    {
      name: 'N-595 attention order — overdue, sign, flagged, prep, due, onboarding overdue, none; ties by name; a stable total order inside each group',
      fn: function () {
        const r = (id, name, over) => Object.assign({ personId: String(id), name, pdp: { state: 'none' }, onboarding: { state: 'none' }, roles: { state: 'ok', health: { flagged: 0 } } }, over || {});
        const A = teamAttention;
        _assertEqual(A(r(1, 'a', { pdp: { state: 'ok', attention: 'overdue', toSign: true } })), 'overdue', 'overdue beats sign');
        _assertEqual(A(r(1, 'a', { pdp: { state: 'ok', attention: 'sign', toSign: true } })), 'sign', 'PDP sign');
        _assertEqual(A(r(1, 'a', { onboarding: { state: 'ok', awaitsSignoff: true, overdue: 2 } })), 'sign', 'onboarding sign beats onboarding overdue');
        _assertEqual(A(r(1, 'a', { roles: { state: 'ok', health: { flagged: 1 } } })), 'flagged', 'flagged roles');
        _assertEqual(A(r(1, 'a', { pdp: { state: 'ok', attention: 'prep', prepReady: true } })), 'prep', 'prep ready');
        _assertEqual(A(r(1, 'a', { pdp: { state: 'ok', attention: 'due' } })), 'due', 'due');
        _assertEqual(A(r(1, 'a', { onboarding: { state: 'ok', overdue: 1 } })), 'onboardingOverdue', 'onboarding overdue');
        _assertEqual(A(r(1, 'a', { pdp: { state: 'unavailable' }, onboarding: { state: 'pending' }, roles: { state: 'unavailable' } })), 'none', 'an unavailable slot never raises attention');
        const m = model({ pdp: { today: TODAY, rows: [
          { personId: '3', attention: 'due', toSign: false, prepReady: false, summary: {}, next: null, meetings: [] },
          { personId: '4', attention: 'overdue', toSign: false, prepReady: false, summary: {}, next: null, meetings: [] }] } });
        _assertEqual(names(m, 'tp'), ['Sam STP', 'Pat PTP', 'Tom TP'], 'TP group: overdue (Sam), then flagged roles (Pat), then none (Tom)');
        _assertEqual(CONFIG.TEAM.ATTENTION_ORDER, ['overdue', 'sign', 'flagged', 'prep', 'due', 'onboardingOverdue', 'none'], 'order is config');
        _assertEqual(names(model(), 'tp'), ['Pat PTP', 'Sam STP', 'Tom TP'], 'flagged first, then A to Z');
      },
    },
    {
      name: 'N-595 teamPersonDetail — roles carry their flag reasons (flagged first), the manager name and start date resolve, an unknown id is null, no RAG field on the person',
      fn: function () {
        const m = model({ pdp: PDP(), onboarding: ONB() });
        const d = teamPersonDetail(m, CORE, '3', TODAY);
        _assertEqual([d.name, d.level, d.group, d.lmName, d.startDate], ['Pat PTP', 'PTP', 'tp', 'Dana DM', '2024-03-04'], 'header facts');
        _assertEqual(d.roles.map(r => [r.flagged, r.reasons]), [[true, [CONFIG.TEAM.TEXT.lowConversion]], [false, []]], 'flagged role first with its reason');
        _assertEqual(d.roles[0].project + '|' + d.roles[1].project, 'Beta|Acme', 'project names resolve');
        _assertEqual([d.rolesHealth.total, d.rolesHealth.flagged], [2, 1], 'counts');
        _assertEqual(teamPersonDetail(m, CORE, '999', TODAY), null, 'unknown id');
        _assertEqual(teamPersonDetail(null, CORE, '3', TODAY), null, 'no model');
        const dm = teamPersonDetail(m, CORE, '1', TODAY);
        _assertEqual([dm.scorecard.state, dm.lmName], ['na', 'Chris CSD'], 'a DM: no scorecard, manager from ReportsTo');
        _assertEqual(allKeys(m.groups.map(g => g.rows.map(r => Object.assign({}, r, { scorecard: r.scorecard.headline || null })))).filter(k => /rag/i.test(k)).length, 0, 'no RAG field on a person row (N-294); the six scorecard rows keep their own per-metric rag');
      },
    },
    {
      name: 'N-595 team-logic.js / team-config.js stay declarations-only and DOM-free; mobile.html load order; the Team files need nothing beyond the static scripts and the signoffs bundle',
      fn: function () {
        if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
        ['team-logic.js', 'team-config.js', 'api-team.js'].forEach(f => {
          const code = _vendorStripJsComments(ALL_SOURCES[f]).join('\n');
          if (f !== 'api-team.js') ['document.', 'window.', 'localStorage', 'sessionStorage', 'getItems(', 'graphRequest(', 'fetch(', 'Date.now(', 'registerActions', 'console.'].forEach(t =>
            _assertEqual(code.indexOf(t), -1, f + ' does not use ' + t));
          _assertEqual(code.split('\n').filter(l => /^[^\s}\/]/.test(l) && !/^(function|async function|const|let|var|CONFIG\.TEAM)\b/.test(l)).length, 0, f + ': top level holds declarations only');
        });
        _assertEqual(_vendorStripJsComments(ALL_SOURCES['team-logic.js']).join('\n').replace(/new Date\(\)/g, '').indexOf('new Date('), -1, 'team-logic.js builds no Date of its own');
        const html = ALL_HTML['mobile.html'];
        const pos = f => html.indexOf('js/' + f);
        _assertEqual([pos('api-risk.js') < pos('team-config.js'), pos('team-config.js') < pos('team-logic.js'), pos('team-logic.js') < pos('api-team.js'), pos('mobile-risk.js') < pos('mobile-team.js')], [true, true, true, true], 'static order');
        ['team-config.js', 'team-logic.js', 'api-team.js', 'mobile-team.js'].forEach(f =>
          _assertEqual(Object.keys(ALL_HTML).filter(h => new RegExp('<script[^>]+src="js/' + f.replace('.', '\\.') + '"').test(ALL_HTML[h])), ['mobile.html'], f + ' is loaded by mobile.html alone'));
        const decl = Object.create(null);
        Object.keys(ALL_SOURCES).forEach(f => { _vendorStripJsComments(ALL_SOURCES[f]).join('\n').replace(/^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)|^(?:const|let|var)\s+([A-Za-z_$][\w$]*)/gm, (m, a, b) => { (decl[a || b] = decl[a || b] || new Set()).add(f); return m; }); });
        const staticSet = new Set((html.match(/src="js\/([^"]+\.js)"/g) || []).map(s => s.slice(8, -1)));
        const lazySet = new Set(CONFIG.BRIEFING.BUNDLES.signoffs.map(f => f.slice(3)));
        // Names a Team file uses that no static script declares: they must come from the signoffs bundle, and be exactly the five helpers.
        const lazyUsed = new Set(), missing = [];
        ['team-config.js', 'team-logic.js', 'api-team.js', 'mobile-team.js'].forEach(f => {
          const own = new Set(Object.keys(decl).filter(n => decl[n].has(f)));
          new Set(_vendorStripJsComments(ALL_SOURCES[f]).join('\n').match(/\b[A-Za-z_$][\w$]*\b/g)).forEach(id => {
            if (own.has(id) || !decl[id] || [...decl[id]].some(x => staticSet.has(x))) return;
            if ([...decl[id]].some(x => lazySet.has(x))) lazyUsed.add(id); else missing.push(f + ': ' + id);
          });
        });
        _assertEqual(missing, [], 'every first-party name the Team files use is on mobile.html or in the signoffs bundle');
        _assertEqual([...lazyUsed].sort(), ['getOnboardingTeamView', 'loadTeamDevelopment', 'onbRowAwaitsSignoff', 'pdpMeetingLabel', 'pdpMeetingState'], 'the lazy names are exactly the five PDP / onboarding helpers');
        const need = ['loadScorecardData', 'buildScorecardCards', 'getPeople', 'getAssignments', 'getActivityAll', 'getActivityForAnalytics', 'getHistoricalPlacements', 'getHistoricalPlacementRows', 'getAllRoles', 'getRoleStageHistory', 'getAllHeadcount', 'getPlacementHeadcountIds', 'getProjects', 'getTalentPartnerDisplayMap', 'projectIdsFromAssignments', 'isDeployablePerson', 'scorecardPeriod', 'tallyRoleFlags', 'roleFlagReasons', 'headcountRoleLabel', 'dropTodayCaches'];
        _assertEqual(need.filter(n => !decl[n] || ![...decl[n]].some(x => staticSet.has(x))), [], 'the scorecard readers and rules are all static on mobile.html');
      },
    },
    {
      name: 'N-595 mobile-team.js — registered actions, page-error sites, no inline style or colour literal, container-only rendering, no RAG pill on a row, shell registry names the screen',
      fn: function () {
        if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
        const code = _vendorStripJsComments(ALL_SOURCES['mobile-team.js']).join('\n');
        _assertEqual((/registerActions\(\{([^}]*)\}\)/.exec(code) || [, ''])[1].split(',').map(s => s.trim()).sort(), ['mobileTeamMore', 'mobileTeamPersonOpen', 'mobileTeamRetry'], 'registered actions');
        _assertEqual((code.match(/(^|[^\w.$])mobilePageError\s*\(/g) || []).length, 2, 'list and detail each draw the page error');
        _assertEqual(code.indexOf('getElementById'), -1, 'renders into the container it is handed');
        _assertEqual(/style=|#[0-9a-fA-F]{3,6}\b|rgb\(|hsl\(/.test(code), false, 'no inline style or colour literal');
        _assertEqual(/createElement\(\s*['"]script/.test(code) || /onclick=|onchange=/.test(code), false, 'no script creation, no inline handlers');
        _assertEqual(/mobileLoadBundle\(CONFIG\.BRIEFING\.BUNDLES\.signoffs\)/.test(code), true, 'the shared signoffs bundle through the shell loader');
        _assertEqual(/ragMarkerHTML|m-risk-rag|pill/i.test(code), false, 'no RAG pill on a person row (N-294)');
        const shell = MOBILE_SCREENS.find(s => s.key === 'team');
        _assertEqual([shell.render, shell.refresh], ['mobileRenderTeam', 'mobileRefreshTeam'], 'the shell registry already names the Team functions');
        _assertEqual(/function mobileRenderTeam\b/.test(code) && /function mobileRefreshTeam\b/.test(code), true, 'and mobile-team.js defines them');
      },
    }
  );
})();
