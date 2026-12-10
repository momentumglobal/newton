// tests/assert-prep.js — N-596: the Director Mobile Prep tab rules (js/prep-logic.js, js/prep-config.js, js/api-prep.js, js/mobile-prep.js).
// Pure fixtures run through the real teamModel / teamPersonDetail (N-595), so the one-pager is checked against the Team detail it reuses.
// Loads AFTER tests/assert-team.js and pushes this domain's entries into ASSERTIONS.

(function () {
  const TODAY = '2026-10-28';   // a Wednesday: the week in progress ends Sunday 2026-11-01
  const at = d => d + 'T12:00:00Z';
  const P = (id, name, level, email, o) => Object.assign({ id, EmployeeName: name, Level: level, WorkEmail: email, IsActive: true, ReportsTo: 'dana@x.com', StartDate: '2024-03-04T00:00:00Z' }, o || {});
  const PEOPLE = [P(1, 'Dana DM', 'SDM', 'dana@x.com', { ReportsTo: 'chris@x.com' }), P(2, 'Tom TP', 'TP', 'tom@x.com'), P(3, 'Pat PTP', 'PTP', 'pat@x.com')];
  const PROJECTS = [{ id: 900, CustomerName: 'Acme', ProjectType: 'Embedded' }];
  const role = (id, tp, stage) => ({ id, Stage: stage || 'Sourcing', TalentPartner: tp, ProjectIDLookupId: 900, Department: 'Engineering', Location: 'UK', Title: 'Role ' + id });
  const ROLES = [role(1, 'tom@x.com'), role(2, 'tom@x.com', 'Placed'), role(3, 'pat@x.com')];
  const act = (tp, roleId, day, o) => Object.assign({ TalentPartner: tp, RoleIDLookupId: roleId, WeekEndingDate: at(day), Outreach: 20, Responses: 8, Submitted: 5, Interview1: 3, Offers: 1, Hires: 0 }, o || {});
  // Tom: two rows in the week ending 25 Oct (two roles, summed), one in the week ending 11 Oct; nothing in 18 Oct or the week in progress.
  const ACTIVITY = [act('tom@x.com', 1, '2026-10-25'), act('Tom@x.com', 2, '2026-10-25', { Outreach: 5 }), act('tom@x.com', 1, '2026-10-11', { Outreach: 0, Responses: 0, Submitted: 0, Interview1: 0, Offers: 0 }), act('pat@x.com', 3, '2026-10-25')];
  const hist = (roleId, from, to, when) => ({ RoleIDLookupId: roleId, Field: 'Stage', OldValue: from, NewValue: to, ChangedAt: when });
  const STAGES = {
    '1': [hist(1, null, 'Sourcing', '2026-08-01T09:00:00Z'), hist(1, 'Sourcing', 'Interviewing', '2026-10-20T09:00:00Z'), hist(1, 'Interviewing', 'Offer', '2026-10-27T10:00:00Z')],
    '2': [hist(2, 'Offer', 'Placed', '2026-10-26T10:00:00Z')],
  };
  const DATA = { activity: ACTIVITY, placements: [], allRoles: ROLES, allProjects: PROJECTS, stageHistory: STAGES, openSince: new Map() };
  const CORE = { people: PEOPLE, data: DATA, assignments: [{ UserEmail: 'dana@x.com', ProjectID: 900 }] };
  const model = () => teamModel({ core: CORE, today: TODAY });
  const detailOf = id => teamPersonDetail(model(), CORE, id, TODAY);

  ASSERTIONS.push(
    {
      name: 'N-596 prepSections — 1:1, Project, Board in order; Project (N-609) and Board (N-610) are live; 1:1 rows are the Team rows in Team order with their group label',
      fn: function () {
        const s = prepSections(model());
        _assertEqual(s.map(x => [x.key, x.ready, x.task]), [['oneToOne', true, 'N-596'], ['project', true, 'N-609'], ['board', true, 'N-610']], 'sections: all three live, no placeholder left');
        _assertEqual(s[0].rows.map(r => [r.groupLabel, r.name]), [['Delivery Managers', 'Dana DM'], ['Talent Partners', 'Pat PTP'], ['Talent Partners', 'Tom TP']], 'Team order (groups, then attention, then A to Z)');
        _assertEqual(s[1].rows.length + s[2].rows.length, 0, 'the Project and Board sections carry no 1:1 rows');
        _assertEqual(prepSections(null).map(x => x.rows.length), [0, 0, 0], 'no model, no rows, no throw');
        _assertEqual(prepSections(teamModel({ core: { people: [P(9, 'Chris CSD', 'CSD', 'chris@x.com')], data: DATA, assignments: [] }, today: TODAY }))[0].rows.length, 0, 'a person Team excludes never appears (control: CSD)');
      },
    },
    {
      name: 'N-596 prepRecentActivity — four week-ending Sundays newest first, the week in progress first; rows summed per week; an empty week is "not logged", never a zero',
      fn: function () {
        const r = prepRecentActivity({ activity: ACTIVITY, personEmail: 'tom@x.com', group: 'tp', today: TODAY });
        _assertEqual(r.state, 'ok', 'state');
        _assertEqual(r.weeks.map(w => w.weekEnding), ['2026-11-01', '2026-10-25', '2026-10-18', '2026-10-11'], 'Sundays, newest first');
        _assertEqual(r.weeks.map(w => [w.current, w.logged]), [[true, false], [false, true], [false, false], [false, true]], 'logged flags: a gap is not a zero');
        _assertEqual(r.weeks[1].counts, [{ label: 'Outreach', value: 25 }, { label: 'Responses', value: 16 }, { label: 'Submitted', value: 10 }, { label: 'IV1', value: 6 }, { label: 'Offers', value: 2 }], 'two roles summed, zero counts left out (Hires 0)');
        _assertEqual([r.weeks[3].logged, r.weeks[3].counts], [true, []], 'a logged week of all zeros is logged with no counts');
        _assertEqual(prepRecentActivity({ activity: ACTIVITY, personEmail: 'TOM@x.com', group: 'tp', today: TODAY }).weeks[1].logged, true, 'email match ignores case');
        _assertEqual(prepRecentActivity({ activity: ACTIVITY, personEmail: 'sam@x.com', group: 'tp', today: TODAY }).weeks.every(w => !w.logged), true, 'a person with no rows has no logged week');
        _assertEqual(prepRecentActivity({ activity: ACTIVITY, personEmail: '', group: 'tp', today: TODAY }).weeks.every(w => !w.logged), true, 'no email matches nothing');
        _assertEqual(prepRecentActivity({ activity: ACTIVITY, personEmail: 'dana@x.com', group: 'dm', today: TODAY }).state, 'na', 'a DM has no weekly activity');
        _assertEqual([null, undefined].map(a => prepRecentActivity({ activity: a, personEmail: 'tom@x.com', group: 'tp', today: TODAY }).state), ['unavailable', 'unavailable'], 'a failed read is unavailable, never an empty list');
        _assertEqual(prepRecentActivity({ activity: ACTIVITY, personEmail: 'tom@x.com', group: 'tp', today: '2026-11-01' }).weeks[0].weekEnding, '2026-11-01', 'on the Sunday itself that week is the one in progress');
        _assertEqual(prepRecentActivity({ activity: [], personEmail: 'tom@x.com', group: 'tp', today: TODAY, weeks: 2 }).weeks.length, 2, 'the week count is a parameter (default CONFIG.PREP.ACTIVITY_WEEKS)');
      },
    },
    {
      name: 'N-596 prepStageMoves — only the given open roles, inside the window, newest first; a creation row has no from; no history or no roles = unavailable',
      fn: function () {
        const open = [ROLES[0]];
        const m = prepStageMoves({ stageHistory: STAGES, roles: open, today: TODAY });
        _assertEqual(m.state, 'ok', 'state');
        _assertEqual(m.moves.map(x => [x.roleLabel === headcountRoleLabel(ROLES[0]), x.from, x.to]), [[true, 'Interviewing', 'Offer'], [true, 'Sourcing', 'Interviewing']], 'newest first; the August creation row is outside the 4-week window');
        _assertEqual(m.moves.map(x => x.day), m.moves.map(x => localDayISO(new Date(x.at))), 'the day is the local day of ChangedAt');
        _assertEqual(prepStageMoves({ stageHistory: STAGES, roles: open, today: TODAY, weeks: 26 }).moves.pop().from, '', 'a creation row (null OldValue) has from empty');
        _assertEqual(m.moves.some(x => x.to === 'Placed'), false, 'a closed role (not in `roles`) never shows');
        _assertEqual(prepStageMoves({ stageHistory: STAGES, roles: [], today: TODAY }).moves, [], 'no open roles = no moves (ok, not unavailable)');
        _assertEqual([prepStageMoves({ stageHistory: null, roles: open, today: TODAY }).state, prepStageMoves({ stageHistory: STAGES, roles: null, today: TODAY }).state], ['unavailable', 'unavailable'], 'unavailable');
      },
    },
    {
      name: 'N-596 prepGoalsBlock — pending / unavailable / hidden (PDP gate off) / ok; only Open goals, soonest target first, no target last; next meeting carried',
      fn: function () {
        const ok = { state: 'ok', next: { label: 'Q4 review', due: '2026-12-01' } };
        const G = [{ Title: 'B goal', Category: 'Skills', Status: 'Open', TargetDate: at('2026-12-31') }, { Title: 'A goal', Category: 'Delivery', TargetDate: at('2026-11-30') },
          { Title: 'Done goal', Category: 'Skills', Status: 'Closed', TargetDate: at('2026-10-01') }, { Title: 'No date', Category: 'Skills', Status: 'Open' }];
        _assertEqual(prepGoalsBlock({ state: 'pending' }, undefined).state, 'pending', 'PDP pending');
        _assertEqual(prepGoalsBlock({ state: 'unavailable' }, []).state, 'unavailable', 'PDP read failed');
        _assertEqual(prepGoalsBlock({ state: 'none', off: true }, undefined).state, 'hidden', 'PDP gate off hides the block');
        _assertEqual(prepGoalsBlock({ state: 'none' }, undefined), { state: 'ok', rows: [], next: null }, 'no PDP meetings: ok and empty, not unavailable');
        _assertEqual(prepGoalsBlock(ok, undefined).state, 'pending', 'goals not read yet');
        _assertEqual(prepGoalsBlock(ok, null).state, 'unavailable', 'goals read failed (null), never []');
        const b = prepGoalsBlock(ok, G);
        _assertEqual(b.rows.map(r => r.title), ['A goal', 'B goal', 'No date'], 'open only; soonest target first; no target last');
        _assertEqual([b.rows[0].target, b.rows[2].target, b.next], ['2026-11-30', '', { label: 'Q4 review', due: '2026-12-01' }], 'target as a day, next meeting carried');
        _assertEqual(prepGoalsBlock(ok, []).rows, [], 'an empty goals read is an empty block');
      },
    },
    {
      name: 'N-596 prepOneToOne — reuses the Team detail slots unchanged; TP gets weekly activity and stage moves; a DM gets the note and moves on his assigned-project roles; unknown person = null',
      fn: function () {
        _assertEqual(prepOneToOne({ detail: null }), null, 'unknown person');
        _assertEqual(prepOneToOne(), null, 'no input');
        const d = detailOf(2);
        const o = prepOneToOne({ detail: d, goals: undefined, activity: ACTIVITY, stageHistory: STAGES, today: TODAY });
        _assertEqual(o.header, { name: 'Tom TP', level: 'TP', group: 'tp', lmName: d.lmName || '', startDate: '2024-03-04' }, 'header');
        _assertEqual([o.blocks.scorecard === d.scorecard, o.blocks.onboarding === d.onboarding], [true, true], 'scorecard and onboarding are the Team detail slots themselves (no second path)');
        _assertEqual(o.blocks.roles.rows, d.roles, 'open roles = the Team detail rows');
        _assertEqual(o.blocks.goals.state, 'pending', 'PDP slot pending (halves not loaded) = goals pending');
        _assertEqual(o.blocks.recent.weeks.weeks.length, 4, 'four weeks');
        _assertEqual(o.blocks.recent.moves.moves.length, 2, 'two moves on his one open role');
        const dm = prepOneToOne({ detail: detailOf(1), goals: undefined, activity: ACTIVITY, stageHistory: STAGES, today: TODAY });
        _assertEqual([dm.blocks.recent.weeks.state, dm.blocks.recent.moves.state], ['na', 'ok'], 'DM: no weekly activity, moves on assigned-project open roles');
        _assertEqual(dm.blocks.recent.moves.moves.length, 2, 'Acme has two open roles (1 and 3): role 1 has two in-window moves, role 3 has no history; the closed role 2 never shows');
        const noData = prepOneToOne({ detail: teamPersonDetail(teamModel({ core: { people: PEOPLE, data: null, assignments: [] }, today: TODAY }), { people: PEOPLE, data: null, assignments: [] }, 2, TODAY), activity: null, stageHistory: null, today: TODAY });
        _assertEqual([noData.blocks.recent.weeks.state, noData.blocks.recent.moves.state, noData.blocks.roles.health], ['unavailable', 'unavailable', null], 'failed scorecard data degrades activity, moves and roles only');
      },
    },
    {
      name: 'N-596 files — prep-logic / prep-config stay declarations-only and DOM-free, api-prep returns null on failure, mobile.html order, every name the Prep files use is static or in the signoffs bundle',
      fn: function () {
        if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
        const code = f => _vendorStripJsComments(ALL_SOURCES[f]).join('\n');
        ['prep-logic.js', 'prep-config.js'].forEach(f => {
          ['document.', 'window.', 'localStorage', 'sessionStorage', 'getItems(', 'graphRequest(', 'fetch(', 'Date.now(', 'registerActions', 'console.'].forEach(t => _assertEqual(code(f).indexOf(t), -1, f + ' does not use ' + t));
          _assertEqual(code(f).split('\n').filter(l => /^[^\s}\/]/.test(l) && !/^(function|async function|const|let|var|CONFIG\.PREP)\b/.test(l)).length, 0, f + ': top level holds declarations only');
        });
        _assertEqual(code('prep-logic.js').replace(/new Date\(h\.ChangedAt\)/g, '').indexOf('new Date('), -1, 'prep-logic.js builds a Date only from ChangedAt');
        const api = code('api-prep.js');
        _assertEqual([/catch \(e\)/.test(api), /return null;/.test(api), /return \[\]/.test(api)], [true, true, false], 'getPrepGoals returns null on failure, never []');
        const html = ALL_HTML['mobile.html'];
        const pos = f => html.indexOf('js/' + f);
        _assertEqual([pos('api-team.js') < pos('prep-config.js'), pos('prep-config.js') < pos('prep-logic.js'), pos('prep-logic.js') < pos('api-prep.js'), pos('mobile-team.js') < pos('mobile-prep.js')], [true, true, true, true], 'static order');
        ['prep-config.js', 'prep-logic.js', 'api-prep.js', 'mobile-prep.js'].forEach(f =>
          _assertEqual(Object.keys(ALL_HTML).filter(h => new RegExp('<script[^>]+src="js/' + f.replace('.', '\\.') + '"').test(ALL_HTML[h])), ['mobile.html'], f + ' is loaded by mobile.html alone'));
        const decl = Object.create(null);
        Object.keys(ALL_SOURCES).forEach(f => { code(f).replace(/^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)|^(?:const|let|var)\s+([A-Za-z_$][\w$]*)/gm, (m, a, b) => { (decl[a || b] = decl[a || b] || new Set()).add(f); return m; }); });
        const staticSet = new Set((html.match(/src="js\/([^"]+\.js)"/g) || []).map(s => s.slice(8, -1)));
        const lazySet = new Set(CONFIG.BRIEFING.BUNDLES.signoffs.map(f => f.slice(3)));
        const lazyUsed = new Set(), missing = [];
        ['prep-config.js', 'prep-logic.js', 'api-prep.js', 'mobile-prep.js'].forEach(f => {
          const own = new Set(Object.keys(decl).filter(n => decl[n].has(f)));
          new Set(code(f).match(/\b[A-Za-z_$][\w$]*\b/g)).forEach(id => {
            if (own.has(id) || !decl[id] || [...decl[id]].some(x => staticSet.has(x))) return;
            if ([...decl[id]].some(x => lazySet.has(x))) lazyUsed.add(id); else missing.push(f + ': ' + id);
          });
        });
        _assertEqual(missing, [], 'every first-party name the Prep files use is on mobile.html or in the signoffs bundle');
        _assertEqual([...lazyUsed].sort(), ['loadTeamPerson'], 'the only lazy name is the Team Development tracker reader (api-pdp.js), called after Team loads the signoffs bundle');
      },
    },
    {
      name: 'N-596 mobile-prep.js — registered actions, page-error sites, no inline style or colour literal, container-only rendering, reuse of Team helpers, Team links to it, shell registry names the screen',
      fn: function () {
        if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
        const code = _vendorStripJsComments(ALL_SOURCES['mobile-prep.js']).join('\n');
        _assertEqual((/registerActions\(\{([^}]*)\}\)/.exec(code) || [, ''])[1].split(',').map(s => s.trim()).sort(), ['mobilePrepMore', 'mobilePrepOpen', 'mobilePrepRetry'], 'registered actions (N-609 adds none)');
        _assertEqual((code.match(/(^|[^\w.$])mobilePageError\s*\(/g) || []).length, 3, 'list, 1:1 one-pager and Project one-pager (N-609) each draw the page error');
        _assertEqual(code.indexOf('getElementById'), -1, 'renders into the container it is handed');
        _assertEqual(/style=|#[0-9a-fA-F]{3,6}\b|rgb\(|hsl\(/.test(code), false, 'no inline style or colour literal');
        _assertEqual(/createElement\(\s*['"]script/.test(code) || /onclick=|onchange=/.test(code), false, 'no script creation, no inline handlers');
        _assertEqual(/mobileLoadBundle/.test(code), false, 'no bundle of its own: Team loads the signoffs bundle');
        _assertEqual(['_mTeamEnsure(', '_mTeamEnsureHalves(', '_mTeamScorecardSection(', '_mTeamOnbSection(', '_mTeamRoleRow'].every(t => code.indexOf(t) !== -1), true, 'uses Team\'s loader and section helpers (no second implementation)');
        _assertEqual(/ragMarkerHTML|m-risk-rag|pill/i.test(code), false, 'no RAG pill (N-294)');
        const team = _vendorStripJsComments(ALL_SOURCES['mobile-team.js']).join('\n');
        _assertEqual(/act\('mobilePrepOpen', 'oneToOne', d\.personId\)/.test(team), true, 'the Team person detail links to the 1:1 one-pager');
        const shell = MOBILE_SCREENS.find(s => s.key === 'prep');
        _assertEqual([shell.render, shell.refresh], ['mobileRenderPrep', 'mobileRefreshPrep'], 'the shell registry already names the Prep functions');
        _assertEqual(/function mobileRenderPrep\b/.test(code) && /function mobileRefreshPrep\b/.test(code), true, 'and mobile-prep.js defines them');
      },
    }
  );

  // ---- N-609: Project one-pager ----
  const PT = (id, name, level, o) => Object.assign({ id, EmployeeName: name, Level: level, Customer: 'Acme', ProjectID: 900, UserEmail: name.toLowerCase().split(' ')[0] + '@x.com',
    StartDate: at('2026-01-05'), EndDate: at('2026-12-31'), IsLeadDM: false, AutoGenerated: false }, o || {});
  const TEAM = [
    PT(11, 'Tom TP', 'TP'),
    PT(12, 'Dana DM', 'SDM', { IsLeadDM: true }),
    PT(13, 'Uma Upcoming', 'TP', { StartDate: at('2026-11-16') }),
    PT(14, 'Eve Ended', 'TP', { EndDate: at('2026-09-30') }),
    PT(15, 'Fay Forecast', 'TP', { IsForecast: true }),
    PT(16, 'Ben Bench', 'TP', { Customer: '', AutoGenerated: true }),
    PT(17, 'Sam Stringy', 'TP', { ProjectID: '900' }),
    PT(18, 'Otto Other', 'TP', { ProjectID: 901 }),
    PT(19, 'Nora NoId', 'TP', { ProjectID: null }),
  ];
  const projRoles = [role(21, 'tom@x.com', 'Sourcing'), role(22, 'tom@x.com', 'Interviewing'), role(23, 'pat@x.com', 'Sourcing'), role(24, 'tom@x.com', 'Placed'),
    Object.assign(role(25, 'tom@x.com', 'Sourcing'), { ProjectIDLookupId: 901 })];
  const RCORE = { projects: PROJECTS, roles: projRoles, activity: [], placements: [], headcount: [], slaRows: [], stageRows: [], rejectedOffers: [] };
  const RMODEL = () => riskModel({ core: RCORE, today: TODAY });

  ASSERTIONS.push(
    {
      name: 'N-609 prepProjectRows — the Risk cards in Risk order, quiet ones left out; pending / unavailable states, never an empty list for a failed read',
      fn: function () {
        const m = RMODEL();
        const r = prepProjectRows(m);
        _assertEqual(r.state, 'ok', 'state');
        _assertEqual(r.rows.map(x => x.projectId), m.projects.rows.filter(c => !c.quiet).map(c => c.projectId), 'Risk order, quiet cards omitted');
        _assertEqual(Object.keys(r.rows[0]).sort(), ['flagged', 'healthRag', 'name', 'ongoingBreaches', 'open', 'projectId', 'slaRag'], 'row shape');
        const quiet = riskModel({ core: Object.assign({}, RCORE, { roles: [] }), today: TODAY });
        _assertEqual([quiet.projects.rows.length, prepProjectRows(quiet).rows.length], [1, 0], 'a project with no open roles and no SLA rating is quiet: listed by Risk, not by Prep (control: the card exists)');
        _assertEqual([prepProjectRows(undefined).state, prepProjectRows(null).state, prepProjectRows(riskModel({ core: null, today: TODAY })).state], ['pending', 'unavailable', 'unavailable'], 'states');
      },
    },
    {
      name: 'N-609 prepProjectTeam — current and upcoming only, Lead DM first, bench / forecast / ended / other-project / no-ProjectID rows never appear; ProjectID number or string; null = unavailable',
      fn: function () {
        const t = prepProjectTeam({ assignments: TEAM, projectId: 900, today: TODAY });
        _assertEqual(t.state, 'ok', 'state');
        _assertEqual(t.rows.map(r => r.name), ['Dana DM', 'Sam Stringy', 'Tom TP', 'Uma Upcoming'], 'Lead DM first, then start date and name; string ProjectID matched, bench / forecast / ended / other project / no id dropped');
        _assertEqual(t.rows.map(r => [r.leadDm, r.status, r.startsOn]), [[true, 'current', ''], [false, 'current', ''], [false, 'current', ''], [false, 'upcoming', '2026-11-16']], 'flags; startsOn only for upcoming');
        _assertEqual(prepProjectTeam({ assignments: TEAM, projectId: '900', today: TODAY }).rows.length, 4, 'a string project id matches too');
        _assertEqual(prepProjectTeam({ assignments: [], projectId: 900, today: TODAY }), { state: 'ok', rows: [] }, 'no rows = ok and empty, not unavailable');
        _assertEqual([null, undefined].map(a => prepProjectTeam({ assignments: a, projectId: 900, today: TODAY }).state), ['unavailable', 'unavailable'], 'a failed read is unavailable');
        const edge = o => prepProjectTeam({ assignments: [PT(31, 'Edge E', 'TP', o)], projectId: 900, today: '2026-10-28' }).rows.map(r => r.status);
        _assertEqual([edge({ StartDate: at('2026-10-28') }), edge({ StartDate: at('2026-10-29') }), edge({ EndDate: at('2026-10-28') }), edge({ EndDate: at('2026-10-27') })],
          [['current'], ['upcoming'], ['current'], []], 'day boundaries: start today = current, start tomorrow = upcoming, end today = current, end yesterday = ended (dates compared as day strings, no timezone shift)');
      },
    },
    {
      name: 'N-609 prepProject — blocks are riskProjectDetail unchanged; pipeline counts open roles of this project only, in CONFIG.ROLE_STAGES order; team pending / unavailable leave the other blocks; unknown project = null',
      fn: function () {
        const m = RMODEL();
        const d = riskProjectDetail(m, RCORE, 900, TODAY);
        const o = prepProject({ model: m, core: RCORE, projectId: 900, assignments: TEAM, today: TODAY });
        _assertEqual(o.header, { name: 'Acme', healthRag: d.card.healthRag, slaRag: d.slaRag }, 'header');
        _assertEqual([o.blocks.pipeline.open, o.blocks.pipeline.flagged, o.blocks.pipeline.behind], [d.card.open, d.card.flagged, d.card.behind], 'headline counts are the Risk card, not recomputed');
        _assertEqual(o.blocks.pipeline.open, 3, 'three open roles on this project (the Placed one and the other project\'s role are out)');
        _assertEqual(o.blocks.pipeline.stages, CONFIG.ROLE_STAGES.map(s => ({ stage: s, n: { Sourcing: 2, Interviewing: 1 }[s] || 0 })).filter(x => x.n), 'per stage, CONFIG.ROLE_STAGES order, non-zero only');
        _assertEqual([o.blocks.sla.hasTargets, o.blocks.sla.metrics, o.blocks.sla.gapNotes], [d.hasTargets, d.metrics, d.gapNotes], 'SLA block is the Risk detail');
        _assertEqual([o.blocks.risks.flagged, o.blocks.risks.breaches], [d.flaggedRows, d.breachRows.filter(r => r.ongoing)], 'risks: flagged rows and ongoing breaches only');
        _assertEqual(o.blocks.team.rows.length, 4, 'team');
        _assertEqual(prepProject({ model: m, core: RCORE, projectId: 900, today: TODAY }).blocks.team.state, 'pending', 'assignments not read yet = pending');
        const f = prepProject({ model: m, core: RCORE, projectId: 900, assignments: null, today: TODAY });
        _assertEqual([f.blocks.team.state, f.blocks.pipeline.open, f.header.name], ['unavailable', 3, 'Acme'], 'a failed team read blanks the team block only');
        _assertEqual(prepProject({ model: m, core: RCORE, projectId: 12345, assignments: TEAM, today: TODAY }), null, 'project not on the list');
        _assertEqual(prepProject({ model: null, core: RCORE, projectId: 900 }), null, 'no model, no throw');
        const none = prepProject({ model: riskModel({ core: Object.assign({}, RCORE, { roles: [] }), today: TODAY }), core: Object.assign({}, RCORE, { roles: [] }), projectId: 900, assignments: [], today: TODAY });
        _assertEqual([none.blocks.pipeline.open, none.blocks.pipeline.stages, none.blocks.team.rows], [0, [], []], 'no open roles and no team: zeros and empty lists, not unavailable');
      },
    },
    {
      name: 'N-609 files — project-team.js loads on mobile.html after permissions.js; getPrepAssignments returns null on failure; the Project one-pager draws from Risk\'s helpers, reads nothing else, Risk detail links to it',
      fn: function () {
        if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
        const code = f => _vendorStripJsComments(ALL_SOURCES[f]).join('\n');
        const html = ALL_HTML['mobile.html'];
        _assertEqual([html.indexOf('js/permissions.js') < html.indexOf('js/project-team.js'), html.indexOf('js/project-team.js') < html.indexOf('js/api.js')], [true, true], 'static order: straight after permissions.js, before api.js');
        const api = code('api-prep.js');
        _assertEqual(/getPrepAssignments[\s\S]*?catch \(e\)[\s\S]*?return null;/.test(api) && api.indexOf('return []') === -1, true, 'getPrepAssignments returns null on failure, never []');
        _assertEqual(/getAssignments\(\{ projectId \}\)/.test(api), true, 'one project\'s rows by the indexed ProjectID');
        const prep = code('mobile-prep.js');
        _assertEqual(['_mRiskEnsure(', '_mRiskMetricHtml', '_mRiskRowHtml', 'getPrepAssignments('].every(t => prep.indexOf(t) !== -1), true, 'uses Risk\'s loader and row helpers (no second implementation)');
        _assertEqual(/getItems\(|graphRequest\(|rejection/.test(prep), false, 'no list reader of its own, no rejection bundle');
        _assertEqual(/act\('mobilePrepOpen', 'project', d\.projectId\)/.test(code('mobile-risk.js')), true, 'the Risk project detail links to the Project one-pager');
        const pl = code('prep-logic.js');
        _assertEqual(['ptSortTeam(', 'ptMemberStatus(', 'isLeadDmAssignment(', 'riskProjectDetail('].every(t => pl.indexOf(t) !== -1), true, 'team rules and Risk detail are reused');
        _assertEqual(/isBenchAssignment|IsForecast|AutoGenerated/.test(pl), false, 'no second bench / forecast rule in prep-logic.js');
      },
    }
  );

  // ---- N-610: Board one-pager ----
  const BTODAY = '2026-10-28';
  const BG = (id, o) => Object.assign({ id: String(id), Title: 'Goal ' + id, GoalYear: 2026, GoalLevel: 'Annual', Period: '2026', Status: 'Open', OwnerEmail: 'ann@x.com', OwnerName: 'Ann Admin' }, o || {});
  const GOALS = [
    BG(1, { Title: 'Grow Iberia', Rag: 'Amber', TargetDate: at('2026-12-31') }),
    BG(2, { Title: 'H2 pipeline', GoalLevel: 'H2', Period: '2026-H2', Rag: 'Red', ParentGoalID: 1 }),
    BG(3, { Title: 'Q4 hires', GoalLevel: 'Quarterly', Period: '2026-Q4', Rag: 'Green', ParentGoalID: 2 }),
    BG(4, { Title: 'Win Pirum', Rag: 'Green', TargetDate: at('2026-10-01'), OwnerEmail: 'bob@x.com', OwnerName: '' }),
    BG(5, { Title: 'Unrated one' }),
    BG(6, { Title: 'Dropped', Status: 'Dropped', Rag: 'Red' }),
    BG(7, { Title: 'Last year', GoalYear: 2025, Period: '2025', Rag: 'Red' }),
    BG(8, { Title: 'Carried', Status: 'Carried forward' }),
    BG(9, { Title: 'Loose quarter', GoalLevel: 'Quarterly', Period: '2026-Q3', TargetDate: at('2026-09-30') }),
  ];
  const BA = (id, goalId, o) => Object.assign({ id: String(id), Title: 'Action ' + id, GoalID: goalId, IsDone: false, DueDate: at('2026-10-20'), OwnerEmail: 'ann@x.com', OwnerName: 'Ann Admin' }, o || {});
  const ACTIONS = [
    BA(1, 1), BA(2, 8), BA(3, 99), BA(4, 1, { IsDone: true }), BA(5, 4, { DueDate: at('2026-10-28') }), BA(6, 7, { DueDate: at('2025-12-01') }),
  ];
  const LONG = 'Signed the first two customers and the pipeline is building well across all three markets with strong inbound interest from several large accounts ' +
    'that we expect to convert over the next quarter, subject to procurement timelines and legal review of the framework terms.';
  const UPDATES = [
    { id: '1', GoalID: 1, UpdateText: 'Older note', Created: '2026-10-01T09:00:00Z' },
    { id: '2', GoalID: 1, UpdateText: LONG, Created: '2026-10-20T09:00:00Z' },
  ];
  const card = (id, o) => Object.assign({ projectId: String(id), name: 'P' + id, open: 2, flagged: 1, behind: 0, healthRag: 'amber', slaRag: 'green', ongoingBreaches: 1, quiet: false }, o || {});
  const fakeRisk = cards => ({ asOf: BTODAY, projects: { state: 'ok', rows: cards } });

  ASSERTIONS.push(
    {
      name: 'N-610 prepBoardPortfolio — totals and RAG counts over the active Risk cards (quiet left out), worst-first order kept; pending / unavailable states; no projects is ok and empty',
      fn: function () {
        const cards = [card(1, { healthRag: 'red', slaRag: 'red', open: 3, flagged: 2, ongoingBreaches: 2 }), card(2), card(3, { quiet: true, open: 0, flagged: 0, slaRag: 'grey', ongoingBreaches: 0 }),
          card(4, { healthRag: 'green', slaRag: 'grey', open: 4, flagged: 0, ongoingBreaches: 0 })];
        const p = prepBoardPortfolio(fakeRisk(cards));
        _assertEqual(p.state, 'ok', 'state');
        _assertEqual(p.rows.map(r => r.projectId), ['1', '2', '4'], 'quiet card out, Risk order kept');
        _assertEqual(p.totals, { projects: 3, open: 9, flagged: 3, breaches: 3, health: { red: 1, amber: 1, green: 1 }, sla: { red: 1, amber: 0, green: 1, grey: 1 } }, 'totals are sums over the same cards the Project list shows');
        _assertEqual(prepBoardPortfolio(fakeRisk([card(3, { quiet: true })])), { state: 'ok', rows: [], totals: { projects: 0, open: 0, flagged: 0, breaches: 0, health: { red: 0, amber: 0, green: 0 }, sla: { red: 0, amber: 0, green: 0, grey: 0 } } }, 'all quiet = ok and empty');
        _assertEqual([prepBoardPortfolio(undefined).state, prepBoardPortfolio(null).state], ['pending', 'unavailable'], 'states');
        const seven = fakeRisk([1, 2, 3, 4, 5, 6, 7].map(i => card(i)));
        _assertEqual([prepBoardPortfolio(seven).rows.length, CONFIG.PREP.CAPS.BOARD_PROJECTS], [7, 5], 'the logic returns every row; the screen caps at BOARD_PROJECTS');
        const real = RMODEL();
        _assertEqual(prepBoardPortfolio(real).rows, prepProjectRows(real).rows, 'on a real Risk model the rows are the Project list rows');
      },
    },
    {
      name: 'N-610 prepBoardGoals — this year\'s open Annual goals, tile counts, worst rolled RAG first, owner / target / past-target, latest update by newest Created and cut at a word; other years, closed and non-Annual goals out',
      fn: function () {
        const g = prepBoardGoals({ goals: GOALS, updates: UPDATES, today: BTODAY });
        _assertEqual([g.state, g.year, g.updatesState], ['ok', 2026, 'ok'], 'state');
        _assertEqual(g.rows.map(r => r.title), ['Grow Iberia', 'Win Pirum', 'Unrated one'], 'Annual open 2026 only; Red (rolled up from the H2 child) before Green before unrated; dropped, carried, 2025 and quarterly goals out');
        const tile = bizgoalsOverviewTile({ goals: GOALS, actions: [], today: BTODAY });
        _assertEqual(g.counts, { open: tile.open, red: tile.red, amber: tile.amber, green: tile.green, unrated: tile.unrated }, 'counts are the Command Centre tile\'s');
        _assertEqual(g.counts, { open: 3, red: 1, amber: 0, green: 1, unrated: 1 }, 'and the fixture\'s expected values (control: the roll-up turned Amber into Red)');
        _assertEqual(g.rows.map(r => r.rag), ['Red', 'Green', ''], 'rolled-up RAG');
        _assertEqual(g.rows.map(r => [r.owner, r.target, r.pastTarget]), [['Ann Admin', '2026-12-31', false], ['bob@x.com', '2026-10-01', true], ['Ann Admin', '', false]], 'owner (snapshot name, else email), target day, past target');
        const l = g.rows[0].latest;
        _assertEqual([l.day, l.text.length <= CONFIG.PREP.CAPS.UPDATE_CHARS + 1, l.text.slice(-1), LONG.indexOf(l.text.slice(0, -1)) === 0, /\s…$/.test(l.text)], ['2026-10-20', true, '…', true, false], 'the newest update, cut at a word boundary with an ellipsis');
        _assertEqual([g.rows[1].latest, g.rows[2].latest], [null, null], 'no update = no line');
        _assertEqual(_prepCut('short  text', 200), 'short text', 'short text is kept, whitespace collapsed');
        const nu = prepBoardGoals({ goals: GOALS, updates: null, today: BTODAY });
        _assertEqual([nu.state, nu.updatesState, nu.rows.length, nu.rows.every(r => r.latest === null)], ['ok', 'unavailable', 3, true], 'updates failed: rows stay, update lines go');
        _assertEqual([prepBoardGoals({ goals: undefined }).state, prepBoardGoals({ goals: null }).state], ['pending', 'unavailable'], 'states');
        _assertEqual(prepBoardGoals({ goals: [], updates: [], today: BTODAY }).rows, [], 'no goals = ok and empty');
        _assertEqual(prepBoardGoals({ goals: GOALS, today: '2027-01-04' }).rows, [], 'a new year starts empty: nothing is carried in implicitly');
      },
    },
    {
      name: 'N-610 prepBoardOverdue — overdue actions (any year, not on Carried forward / missing goals, not done, due today is not overdue) plus current-year goals past target, most days first; total equals Today\'s line',
      fn: function () {
        const o = prepBoardOverdue({ goals: GOALS, actions: ACTIONS, today: BTODAY });
        _assertEqual(o.state, 'ok', 'state');
        _assertEqual(o.rows.map(r => [r.kind, r.title, r.days]), [['action', 'Action 6', 331], ['goal', 'Loose quarter', 28], ['goal', 'Win Pirum', 27], ['action', 'Action 1', 8]], 'merged, most days overdue first');
        _assertEqual(o.counts, { actions: 2, goals: 2 }, 'counts split actions and goals');
        _assertEqual(o.rows.map(r => r.context), ['Last year', 'Quarterly', 'Annual', 'Grow Iberia'], 'an action names its goal, a goal its level');
        _assertEqual(o.rows[2].owner, 'bob@x.com', 'owner falls back to the email');
        const b = briefingGoals({ goals: GOALS, actions: ACTIONS, today: BTODAY, baselineDay: '2000-01-01' });
        _assertEqual(b.count, o.rows.length, 'the total is the number Today\'s overdue line gives for the same data (no drift between the two walks)');
        const edge = prepBoardOverdue({ goals: [BG(1)], actions: [BA(1, 1, { DueDate: '2026-10-27T23:30:00Z' }), BA(2, 1, { DueDate: '2026-10-28T23:30:00Z' })], today: BTODAY });
        _assertEqual(edge.rows.map(r => [r.due, r.days]), [['2026-10-27', 1]], 'dates compare as day strings: yesterday is 1 day overdue, today is not overdue (no timezone shift)');
        _assertEqual([prepBoardOverdue({ goals: GOALS, actions: null, today: BTODAY }).state, prepBoardOverdue({ goals: null, actions: [] }).state, prepBoardOverdue({ goals: GOALS, actions: undefined }).state], ['unavailable', 'unavailable', 'pending'], 'either list failed = unavailable (a partial list would undercount); not here yet = pending');
        _assertEqual(prepBoardOverdue({ goals: [BG(1)], actions: [], today: BTODAY }), { state: 'ok', rows: [], counts: { actions: 0, goals: 0 } }, 'nothing overdue = ok and empty, not unavailable');
        _assertEqual([_prepDaysBetween('2026-03-28', '2026-03-30'), _prepDaysBetween('2026-10-24', '2026-10-26'), _prepDaysBetween('2025-12-31', '2026-01-01')], [2, 2, 1], 'whole days across both DST changes and the year end');
      },
    },
    {
      name: 'N-610 prepBoard — three blocks from one call; goalsData pending leaves Portfolio painted; denied blanks Goals and Overdue only; a failed Risk read blanks Portfolio only',
      fn: function () {
        const risk = fakeRisk([card(1)]);
        const full = prepBoard({ riskModel: risk, goalsData: { goals: GOALS, actions: ACTIONS, updates: UPDATES, denied: false } });
        _assertEqual([full.header.asOf, full.blocks.portfolio.state, full.blocks.goals.state, full.blocks.overdue.state], [BTODAY, 'ok', 'ok', 'ok'], 'all three ok; today comes from the Risk model');
        const pend = prepBoard({ riskModel: risk, goalsData: undefined });
        _assertEqual([pend.blocks.portfolio.state, pend.blocks.goals.state, pend.blocks.overdue.state], ['ok', 'pending', 'pending'], 'goals read not back yet');
        const den = prepBoard({ riskModel: risk, goalsData: { goals: [], actions: [], updates: [], denied: true } });
        _assertEqual([den.blocks.portfolio.state, den.blocks.goals.state, den.blocks.overdue.state], ['ok', 'denied', 'denied'], 'denied');
        const down = prepBoard({ riskModel: null, goalsData: { goals: GOALS, actions: ACTIONS, updates: UPDATES, denied: false }, today: BTODAY });
        _assertEqual([down.blocks.portfolio.state, down.blocks.goals.state, down.blocks.overdue.state], ['unavailable', 'ok', 'ok'], 'Risk failed: Portfolio only');
        const bad = prepBoard({ riskModel: risk, goalsData: { goals: null, actions: ACTIONS, updates: UPDATES, denied: false } });
        _assertEqual([bad.blocks.goals.state, bad.blocks.overdue.state], ['unavailable', 'unavailable'], 'goals failed: both Goals blocks');
        const noAct = prepBoard({ riskModel: risk, goalsData: { goals: GOALS, actions: null, updates: UPDATES, denied: false } });
        _assertEqual([noAct.blocks.goals.state, noAct.blocks.overdue.state], ['ok', 'unavailable'], 'actions failed: Overdue only');
      },
    },
    {
      name: 'N-610 files — getPrepBoard settles each list on its own (null on failure) and reports denial; the Board draws from Risk\'s state and getPrepBoard only, reuses Risk / Prep helpers, Portfolio rows open the Project page; no new tag on mobile.html',
      fn: function () {
        if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
        const code = f => _vendorStripJsComments(ALL_SOURCES[f]).join('\n');
        const api = code('api-prep.js');
        _assertEqual(/async function getPrepBoard[\s\S]*?catch\(e =>[\s\S]*?return null;[\s\S]*?wasListDenied/.test(api) && api.indexOf('return []') === -1, true, 'each read catches to null, never []; denial comes from wasListDenied');
        _assertEqual(/getBusinessGoalsData/.test(api), false, 'not the tracker\'s reader (no owner-candidates read)');
        _assertEqual(/console\.warn\([^)]*(Title|Owner|UpdateText)/.test(api), false, 'the warning carries no row values');
        const prep = code('mobile-prep.js');
        _assertEqual(['mobilePrepBoard', 'getPrepBoard(', '_mRiskEnsure(', '_mRiskRowHtml', '_mRiskRagHtml', '_mPrepProjectRowHtml', "act('mobilePrepOpen', 'board', 'board')"].every(t => prep.indexOf(t) !== -1), true, 'the Board page, its read, Risk\'s loader and the shared row helpers');
        _assertEqual(/getItems\(|graphRequest\(|getBusinessGoals\(|getBusinessActions\(/.test(prep), false, 'the DOM file reads only through getPrepBoard');
        _assertEqual((prep.match(/(^|[^\w.$])mobilePageError\s*\(/g) || []).length, 3, 'the Board adds no page-error site: a failed Risk read blanks Portfolio only');
        _assertEqual(/\bstyle=|#[0-9a-fA-F]{3,6}\b|rgb\(/.test(prep), false, 'no inline style or colour literal');
        const pl = code('prep-logic.js');
        _assertEqual(['bizgoalsOverviewTile(', 'bizgoalsTrackerModel(', 'bizgoalsOverdueActions(', 'bizgoalsOwnerView(', 'bizgoalsInstantDay(', 'prepProjectRows('].every(t => pl.indexOf(t) !== -1), true, 'goal, overdue and portfolio rules are reused, not rewritten');
        const html = ALL_HTML['mobile.html'];
        _assertEqual(['bizgoals-track.js', 'api-bizgoals.js', 'prep-logic.js'].map(f => html.indexOf('js/' + f) > 0), [true, true, true], 'already on mobile.html');
        _assertEqual(html.indexOf('js/bizgoals-track.js') < html.indexOf('js/prep-logic.js') && html.indexOf('js/api-bizgoals.js') < html.indexOf('js/api-prep.js'), true, 'in an order where the Board\'s names exist');
      },
    }
  );
})();
