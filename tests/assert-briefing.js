// tests/assert-briefing.js — N-593: the Director Mobile Today briefing rules (js/briefing-logic.js, js/briefing-config.js).
// Pure fixtures. Loads AFTER tests/assert-sla-engine.js (it reuses that file's FIXTURES.slaEngine scenario) and pushes this
// domain's entries into ASSERTIONS. Days are 'YYYY-MM-DD' strings; instants are built at local noon.

const _brToday = '2026-10-28';   // a Wednesday; D+9 of FIXTURES.slaEngine (openDay 2026-10-19)
const _brMs = (day, hh, mm) => { const p = day.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2], hh || 12, mm || 0, 0).getTime(); };
const _brLine = (b, key) => { let hit = null; b.groups.forEach(g => g.lines.forEach(l => { if (l.key === key) hit = l; })); return hit; };
const _brAt = d => d + 'T12:00:00Z';
const _brCore = o => Object.assign({
  projects: [Object.assign({ CustomerName: 'Acme' }, FIXTURES.slaEngine.project)], roles: [], headcount: [], placements: [], stageRows: [], activity: [], slaRows: FIXTURES.slaEngine.slaRows, rejectedOffers: [],
}, o || {});
// The SLA scenario: role 50 and hire 500 opened 2026-10-19, no submission yet.
const _brSlaCore = o => _brCore(Object.assign({ roles: [FIXTURES.slaEngine.role], headcount: [FIXTURES.slaEngine.hc], stageRows: _brStageOpen() }, o || {}));
const _brStageOpen = () => [{ RoleIDLookupId: 50, Field: 'Stage', OldValue: null, NewValue: 'Sourcing', ChangedAt: _brAt('2026-10-19') }];
const _brBuild = o => buildBriefing(Object.assign({ today: _brToday, baseline: { instant: '2026-10-27T10:00:00.000Z', day: '2026-10-27', kind: 'visit' },
  core: _brCore(), people: [], goals: [], actions: [], signoffs: { pdp: [], onboarding: [] }, health: undefined }, o || {}));

ASSERTIONS.push(
  {
    name: 'N-593 briefingNextVisit — first open, held baseline inside a visit, new visit after 120 minutes, clamps',
    fn: function () {
      const now = _brMs('2026-10-28', 9, 0);
      const first = briefingNextVisit({ stored: null, nowMs: now });
      _assertEqual([first.newVisit, first.baseline.kind, first.baseline.instant], [true, 'fallback', new Date(now - 24 * 3600000).toISOString()], 'first open: 24 hours ago');
      _assertEqual(first.next.seenAt, new Date(now).toISOString(), 'first open: seenAt = now');
      const t1 = first.next;
      const in10 = briefingNextVisit({ stored: t1, nowMs: now + 10 * 60000 });
      _assertEqual([in10.newVisit, in10.baseline.instant, in10.next.seenAt], [false, first.baseline.instant, t1.seenAt], 'inside the visit: baseline and seenAt held');
      _assertEqual(in10.next.renderedAt, new Date(now + 10 * 60000).toISOString(), 'inside the visit: renderedAt moves');
      _assertEqual(briefingNextVisit({ stored: in10.next, nowMs: now + 10 * 60000 + 119 * 60000 }).newVisit, false, '119 minutes since the last render is still the visit');
      const at120 = briefingNextVisit({ stored: in10.next, nowMs: now + 10 * 60000 + 120 * 60000 });
      _assertEqual([at120.newVisit, at120.baseline.kind, at120.baseline.instant], [true, 'visit', t1.seenAt], '120 minutes: a new visit whose baseline is the previous visit start');
      _assertEqual(briefingNextVisit({ stored: in10.next, nowMs: now + 20 * 60000 }).baseline.kind, 'fallback', 'a held fallback stays a fallback');
      const nineDays = new Date(now - 9 * 86400000).toISOString();
      _assertEqual(briefingNextVisit({ stored: { baselineAt: nineDays, baselineKind: 'visit', seenAt: nineDays, renderedAt: nineDays }, nowMs: now }).baseline.kind, 'fallback', 'a previous visit older than 7 days: fallback');
      const sevenDays = new Date(now - 7 * 86400000).toISOString();
      _assertEqual(briefingNextVisit({ stored: { seenAt: sevenDays, renderedAt: sevenDays }, nowMs: now }).baseline.kind, 'visit', 'exactly 7 days is still usable');
      const ahead = new Date(now + 3600000).toISOString();
      _assertEqual(briefingNextVisit({ stored: { seenAt: ahead, renderedAt: ahead, baselineAt: new Date(now).toISOString(), baselineKind: 'visit' }, nowMs: now }).baseline.kind, 'fallback', 'a seenAt in the future (clock change) is not a baseline');
      ['garbage', 42, [], { seenAt: 'x', renderedAt: 'y' }, { seenAt: null }].forEach((s, i) =>
        _assertEqual(briefingNextVisit({ stored: s, nowMs: now }).baseline.kind, 'fallback', 'unusable stored value #' + i + ': fallback, no throw'));
      _assertEqual(briefingNextVisit({ stored: null, nowMs: now }).baseline.day, localDayISO(new Date(now - 24 * 3600000)), 'day = the local day of the baseline instant');
    },
  },
  {
    name: 'N-593 buildBriefing — not loaded = pending, failed read = unavailable (never a zero), health false = not offered',
    fn: function () {
      const none = buildBriefing({ today: _brToday, baseline: { day: '2026-10-27', kind: 'fallback', instant: '2026-10-27T00:00:00.000Z' } });
      const keys = CONFIG.BRIEFING.LINES.map(l => l.key);
      _assertEqual(none.groups.reduce((n, g) => n + g.lines.length, 0), keys.length, 'every line is drawn while nothing has loaded');
      keys.filter(k => k !== 'dataHealth').forEach(k => _assertEqual(_brLine(none, k).state, 'pending', k + ' pending'));
      _assertEqual(_brLine(none, 'dataHealth').state, 'idle', 'Data Health idle until asked');
      _assertEqual(none.clear, [], 'nothing is "clear" while pending');
      const failed = _brBuild({ core: null, people: null, goals: null, actions: null, signoffs: null });
      ['signoffs', 'actionsOverdue', 'slaBreaches', 'flaggedRoles', 'offersRejections', 'joiners'].forEach(k => {
        const l = _brLine(failed, k);
        _assertEqual([l.state, l.count, /unavailable/.test(l.text)], ['unavailable', 0, true], k + ' unavailable, not zero');
      });
      _assertEqual(failed.clear, [], 'a failed read is not "nothing to report"');
      _assertEqual(failed.counts, { needsYou: 0, risk: 0, movement: 0 }, 'counts carry loaded lines only');
      _assertEqual(_brLine(_brBuild({ health: false }), 'dataHealth'), null, 'health:false leaves the line out');
      const one = _brBuild({ goals: null });
      _assertEqual([_brLine(one, 'actionsOverdue').state, _brLine(one, 'slaBreaches'), _brLine(one, 'joiners')], ['unavailable', null, null], 'one failed slot blanks only its own line');
      _assertEqual(buildBriefing().groups.length > 0, true, 'no input at all does not throw');
    },
  },
  {
    name: 'N-593 briefingSignoffs — PDP and onboarding rows add up, names capped at TOP_N, a failed half is unavailable, none = not drawn',
    fn: function () {
      const P = (id, n) => ({ id: 'p' + id, personName: n });
      const b = _brBuild({ signoffs: { pdp: [P(1, 'Ann'), P(2, 'Bo'), P(3, 'Cy')], onboarding: [{ id: 'o9', personName: 'Di' }, { id: 'o8', personName: 'Ed' }] } });
      const l = _brLine(b, 'signoffs');
      _assertEqual([l.count, l.text, l.tab, l.group], [5, '5 sign-offs awaiting you: Ann, Bo, Cy +2 more', 'actions', 'needsYou'], 'five rows, three names and a tail');
      _assertEqual(_brLine(_brBuild({ signoffs: { pdp: [P(1, 'Ann')], onboarding: [] } }), 'signoffs').text, '1 sign-off awaiting you: Ann', 'singular');
      _assertEqual(_brLine(_brBuild({ signoffs: { pdp: [P(1, 'Ann')], onboarding: null } }), 'signoffs').state, 'unavailable', 'one half failed: unavailable');
      const none = _brBuild({ signoffs: { pdp: [], onboarding: [] } });
      _assertEqual([_brLine(none, 'signoffs'), none.clear.includes('Sign-offs')], [null, true], 'none: not drawn, listed as clear');
      _assertEqual(briefingNames(['a', '', null, 'b']), 'a, b', 'blank names are dropped');
      _assertEqual(briefingNames(['a', 'b', 'c']), 'a, b, c', 'exactly TOP_N: no tail');
    },
  },
  {
    name: 'N-613 buildBriefing topN — a caller can list more names per line; without it TOP_N (3) applies; a bad value falls back',
    fn: function () {
      const P = n => Array.from({ length: n }, (x, i) => ({ id: 'p' + i, personName: 'N' + (i + 1) }));
      const line = (n, topN) => _brLine(_brBuild({ signoffs: { pdp: P(n), onboarding: [] }, topN }), 'signoffs').text;
      _assertEqual(line(9, 8), '9 sign-offs awaiting you: N1, N2, N3, N4, N5, N6, N7, N8 +1 more', 'topN 8: eight names and a tail');
      _assertEqual(line(8, 8), '8 sign-offs awaiting you: N1, N2, N3, N4, N5, N6, N7, N8', 'exactly topN: no tail');
      _assertEqual(line(5), '5 sign-offs awaiting you: N1, N2, N3 +2 more', 'no topN: the phone\'s three');
      _assertEqual([line(5, 0), line(5, -1), line(5, 'x'), line(5, 2.5)].every(t => t === line(5)), true, 'a bad topN is TOP_N');
      _assertEqual(briefingNames(['a', 'b', 'c', 'd'], 2), 'a, b +2 more', 'briefingNames takes the limit');
    },
  },
  {
    name: 'N-593 briefingGoals — overdue goals (tracker rule) and overdue actions (Command Centre rule); new = due on or after the baseline day',
    fn: function () {
      const G = (id, target, extra) => Object.assign({ id, Title: 'G' + id, GoalLevel: 'Annual', GoalYear: 2026, Status: 'Open', TargetDate: _brAt(target) }, extra || {});
      const A = (id, goalId, due, extra) => Object.assign({ id, GoalID: goalId, Title: 'A' + id, IsDone: false, DueDate: _brAt(due) }, extra || {});
      const goals = [G(1, '2026-10-20'), G(2, '2026-10-27'), G(3, '2026-10-28'), G(4, '2026-10-01', { Status: 'Achieved' }), G(5, '2025-10-01', { GoalYear: 2025 }),
        G(6, '2026-09-01', { Status: CONFIG.BIZGOALS.CARRIED })];
      const actions = [A(10, 1, '2026-10-26'), A(11, 1, '2026-10-27'), A(12, 1, '2026-10-28'), A(13, 1, '2026-10-01', { IsDone: true }), A(14, 5, '2025-09-01'), A(15, 6, '2026-09-01'), A(16, 99, '2026-09-01')];
      const l = _brLine(_brBuild({ goals, actions }), 'actionsOverdue');
      // Goals overdue now: 1 (20 Oct), 2 (27 Oct). Actions: 10, 11, 14 (any year, goal not carried). 12 due today, 13 done, 15 carried, 16 orphan.
      _assertEqual(l.count, 5, 'two goals + three actions');
      _assertEqual(l.newCount, 2, 'new = target / due on or after 2026-10-27 (goal 2, action 11)');
      _assertEqual(l.text, '5 overdue goals and actions · 2 newly overdue', 'text');
      _assertEqual(l.detail.ids.slice().sort(), ['a10', 'a11', 'a14', 'g1', 'g2'], 'ids');
      _assertEqual(_brLine(_brBuild({ goals: [G(3, '2026-10-28')], actions: [] }), 'actionsOverdue'), null, 'due today is not overdue');
      _assertEqual(bizgoalsOverviewTile({ goals, actions, today: _brToday }).actionsOverdue, bizgoalsOverdueActions(goals, actions, _brToday).length, 'the Command Centre tile and the helper agree');
      _assertEqual(bizgoalsOverdueActions(goals, actions, _brToday).map(x => [x.id, x.due]), [[10, '2026-10-26'], [11, '2026-10-27'], [14, '2025-09-01']], 'helper rows');
    },
  },
  {
    name: 'N-593 briefingSla — ongoing breaches counted, new = breach day on or after the baseline day (inclusive), none = not drawn',
    fn: function () {
      const core = _brSlaCore();
      // Hire 500 opened 2026-10-19 with no submission: first-submission breach day D+8 = 2026-10-27, still running on D+9.
      const direct = computeProjectSla({ project: core.projects[0], slaRows: core.slaRows, roles: core.roles, headcount: core.headcount, placements: [], stageRows: core.stageRows, activity: [], rejectedOffers: [], today: new Date(2026, 9, 28, 12) });
      _assertEqual(direct.breaches.map(b => [b.key, b.breachDay, b.ongoing]), [['firstSubmissionDays:500', '2026-10-27', true]], 'positive control: the engine reports the breach');
      const at = day => _brLine(_brBuild({ core, baseline: { day, instant: day + 'T00:00:00.000Z', kind: 'visit' } }), 'slaBreaches');
      _assertEqual([at('2026-10-27').count, at('2026-10-27').newCount, at('2026-10-27').text], [1, 1, '1 ongoing SLA breach · 1 new: Acme'], 'baseline day = breach day: counted as new (inclusive)');
      _assertEqual([at('2026-10-28').count, at('2026-10-28').newCount, at('2026-10-28').text], [1, 0, '1 ongoing SLA breach: Acme'], 'baseline day after the breach: ongoing, not new');
      _assertEqual([at('2026-10-27').severity, at('2026-10-27').tab], ['danger', 'risk'], 'severity and tab');
      _assertEqual(_brLine(_brBuild({ core, today: '2026-10-22' }), 'slaBreaches'), null, 'no breach yet (D+3): not drawn');
    },
  },
  {
    name: 'N-593 briefingFlags and briefingMovement — the analytics tally (current state, never new); offers and rejections since the baseline day',
    fn: function () {
      const C = CONFIG.ROLE_FLAG.conversion;
      const act = [{ RoleIDLookupId: 50, WeekEndingDate: _brAt('2026-10-25'), Submitted: C.minSubmitted + 5, Interview1: 0 }];
      const core = _brSlaCore({ activity: act });
      const t = tallyRoleFlags(core.roles, act, groupStageHistoryByRole(core.stageRows), new Date(2026, 9, 28, 12), { openSince: oldestOpenHeadcountIndex(core.headcount, core.placements) });
      _assertEqual(t.flagged, 1, 'positive control: the fixture role is flagged by conversion');
      const f = _brLine(_brBuild({ core }), 'flaggedRoles');
      _assertEqual([f.count, f.newCount, f.caption], [t.flagged, 0, 'Current state'], 'count = tallyRoleFlags().flagged, never "new"');
      _assertEqual(f.text, '1 open role flagged (' + t.stuck + ' stalled in stage, ' + t.conversion + ' low conversion)', 'text carries the reasons');
      _assertEqual(_brLine(_brBuild({ core: _brSlaCore({ stageRows: [] }) }), 'flaggedRoles'), null, 'no flags: not drawn');

      const pl = (id, d) => ({ id, RoleIDLookupId: 50, HeadcountID: 500, OfferAcceptedDate: d ? _brAt(d) : null });
      const rj = (id, d) => ({ id, RejectionDate: d ? _brAt(d) : null });
      const mv = o => _brLine(_brBuild({ core: _brCore(o) }), 'offersRejections');
      _assertEqual(mv({ placements: [pl(1, '2026-10-26'), pl(2, '2026-10-27'), pl(3, '2026-10-28'), pl(4, null)], rejectedOffers: [rj(1, '2026-10-26'), rj(2, '2026-10-27'), rj(3, null)] }).text,
        '2 offers accepted · 1 rejection', 'inclusive baseline day; blank dates not counted');
      _assertEqual(mv({ placements: [pl(1, '2026-10-27')], rejectedOffers: null }).text, '1 offer accepted · rejections unavailable', 'rejections read failed: offers still shown, the gap is said');
      _assertEqual(mv({ placements: [], rejectedOffers: null }).text, 'rejections unavailable', 'rejections failed and no offers: said, not zero');
      _assertEqual(mv({ placements: [pl(1, '2026-10-01')], rejectedOffers: [] }), null, 'nothing since the baseline: not drawn');
    },
  },
  {
    name: 'N-593 briefingJoiners — this calendar week (Monday to Sunday), the peopleJoiners filter, boundaries',
    fn: function () {
      const P = (name, start, extra) => Object.assign({ EmployeeName: name, StartDate: start ? _brAt(start) : '', IsActive: true, Level: 'TP' }, extra || {});
      const people = [P('Mon', '2026-10-26'), P('Wed', '2026-10-28'), P('Sun', '2026-11-01'), P('Prev Sun', '2026-10-25'), P('Next Mon', '2026-11-02'),
        P('Ghost', '2026-10-27', { IsPlaceholder: true }), P('Gone', '2026-10-27', { IsActive: false }), P('Blank', null)];
      const l = _brLine(_brBuild({ people }), 'joiners');
      _assertEqual([l.count, l.text], [3, '3 joiners this week: Mon (Mon), Wed (Wed), Sun (Sun)'], 'Mon 26 Oct to Sun 1 Nov, with the weekday');
      _assertEqual(briefingWeek('2026-11-01'), { from: '2026-10-26', to: '2026-11-01' }, 'a Sunday belongs to the week that ends on it');
      _assertEqual(briefingWeek('2026-11-02'), { from: '2026-11-02', to: '2026-11-08' }, 'a Monday starts its week');
      _assertEqual(briefingWeek('2026-03-29'), { from: '2026-03-23', to: '2026-03-29' }, 'across the clocks-forward Sunday');
      _assertEqual(_brLine(_brBuild({ people: [P('Next Mon', '2026-11-02')] }), 'joiners'), null, 'nobody this week: not drawn');
      _assertEqual(peopleStartingBetween(people, '2026-10-26', '2026-11-01').map(p => p.EmployeeName), ['Mon', 'Wed', 'Sun'], 'peopleStartingBetween: the filter, sorted by start day');
      _assertEqual(peopleJoiners(people, 2026, 10).map(p => p.EmployeeName), ['Prev Sun', 'Mon', 'Wed'], 'peopleJoiners is unchanged: October only');
    },
  },
  {
    name: 'N-593 briefingHealth — idle, running, failed, clear and flagged states; never part of "nothing to report"',
    fn: function () {
      const h = health => _brLine(_brBuild({ health }), 'dataHealth');
      _assertEqual([h(undefined).state, h(undefined).text], ['idle', 'Data Health: tap to check'], 'idle');
      _assertEqual(h({ state: 'running' }).state, 'running', 'running');
      _assertEqual([h({ state: 'failed' }).state, h({ state: 'failed' }).severity], ['failed', 'danger'], 'failed');
      _assertEqual([h({ state: 'done', flags: [] }).text, h({ state: 'done', flags: [] }).severity], ['Data Health: no flags', 'ok'], 'no flags');
      const fl = h({ state: 'done', flags: [{ severity: 'red' }, { severity: 'red' }, { severity: 'amber' }, { severity: 'info' }] });
      _assertEqual([fl.text, fl.severity, fl.count], ['Data Health: 2 red, 1 amber, 1 info', 'danger', 4], 'counts by severity');
      _assertEqual(h({ state: 'done', flags: [{ severity: 'info' }] }).severity, 'info', 'info only');
      _assertEqual(_brBuild().clear.includes('Data Health'), false, 'Data Health is never in the clear list');
    },
  },
  {
    name: 'N-593 buildBriefing — group order, clear footer, counts are numbers only',
    fn: function () {
      const allClear = _brBuild();
      _assertEqual(allClear.groups.map(g => g.key), ['health'], 'only the idle Data Health row when nothing is reportable');
      _assertEqual(allClear.clear, ['Sign-offs', 'Goals & Actions', 'SLA breaches', 'Flagged roles', 'Offers and rejections', 'Joiners'], 'six clear labels in draw order');
      const b = _brBuild({ core: _brSlaCore(), signoffs: { pdp: [{ id: 'p1', personName: 'Ann' }], onboarding: [] },
        people: [{ EmployeeName: 'Zed', StartDate: _brAt('2026-10-28'), IsActive: true, Level: 'TP' }] });
      _assertEqual(b.groups.map(g => g.key), ['needsYou', 'risk', 'movement', 'health'], 'groups in draw order');
      _assertEqual(b.groups.map(g => g.label), ['Needs you', 'Delivery risk', 'What moved', 'System'], 'group labels');
      _assertEqual(b.counts, { needsYou: 1, risk: 1, movement: 1 }, 'counts');
      _assertEqual(b.clear, ['Goals & Actions', 'Flagged roles', 'Offers and rejections'], 'clear = the lines not drawn');
      _assertEqual(JSON.stringify(b.counts).indexOf('Ann'), -1, 'counts hold no names (the worker logs them on a public run)');
      _assertEqual([b.asOf, b.baseline.day], [_brToday, '2026-10-27'], 'asOf and baseline echoed');
    },
  },
  {
    name: 'N-593 briefing-logic.js stays declarations-only and DOM-free; every line key has a rule; the sign-off predicate is the My Team one',
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
      const code = _vendorStripJsComments(ALL_SOURCES['briefing-logic.js']).join('\n');
      ['document.', 'window.', 'localStorage', 'sessionStorage', 'getItems(', 'graphRequest(', 'fetch(', 'Date.now(', 'console.'].forEach(t =>
        _assertEqual(code.indexOf(t), -1, 'briefing-logic.js does not use ' + t));
      _assertEqual(code.split('\n').filter(l => /^[^\s}\/]/.test(l) && !/^(function|async function|const|let|var)\b/.test(l)).length, 0, 'top level holds declarations only');
      const run = buildBriefing({ today: _brToday, baseline: { day: '2026-10-27', kind: 'fallback', instant: '2026-10-27T00:00:00.000Z' } });
      _assertEqual(run.groups.reduce((a, g) => a.concat(g.lines.map(l => l.key)), []).sort(), CONFIG.BRIEFING.LINES.map(l => l.key).sort(), 'every configured line has a rule');
      _assertEqual(CONFIG.BRIEFING.LINES.every(l => CONFIG.BRIEFING.GROUPS.some(g => g.key === l.group)), true, 'every line is in a configured group');
      _assertEqual(CONFIG.BRIEFING.BUNDLES.signoffs.every(f => /^js\/[a-z0-9-]+\.js$/.test(f)), true, 'bundle paths are fixed same-origin js/ files');
      const row = (c, t) => ({ signoff: { roleplay: { canSign: !!c }, day30lm: { canSign: false, signed: !!t }, csd: { canSign: false, signed: false } }, show: { countersign: !!t } });
      _assertEqual([onbRowAwaitsSignoff(row(true)), onbRowAwaitsSignoff(row(false)), onbRowAwaitsSignoff(row(false, true)), onbRowAwaitsSignoff(row(false, false))], [true, false, true, false], 'onbRowAwaitsSignoff: can sign now, or countersign still to come');
    },
  }
);
