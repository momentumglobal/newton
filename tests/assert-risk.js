// tests/assert-risk.js — N-594: the Director Mobile Risk screen rules (js/risk-logic.js, js/risk-config.js, projectHealthCounts' `today`).
// Pure fixtures, built on assert-briefing.js's SLA scenario (project 900 "Acme", role 50, hire 500 opened 2026-10-19, today = 2026-10-28)
// and FIXTURES.rejectionIntel. Loads AFTER tests/assert-briefing.js and pushes this domain's entries into ASSERTIONS.

(function () {
  const TODAY = _brToday;
  const DATE = () => new Date(2026, 9, 28, 12);
  const C = () => CONFIG.ROLE_FLAG.conversion;
  // Conversion-flagged activity for a role: plenty submitted, no interviews.
  const lowConv = id => [{ RoleIDLookupId: id, WeekEndingDate: _brAt('2026-10-25'), Submitted: C().minSubmitted + 5, Interview1: 0 }];
  const stage = (roleId, day, to) => ({ RoleIDLookupId: roleId, Field: 'Stage', OldValue: null, NewValue: to, ChangedAt: _brAt(day) });
  // Two active projects (Acme 900 with the SLA scenario, Beta 901) plus an LCI project (no SLA type) so every card kind is covered.
  const proj = (id, name, type) => ({ id, CustomerName: name, ProjectType: type || 'Embedded' });
  const baseCore = o => Object.assign(_brSlaCore({ projects: [proj(900, 'Acme'), proj(901, 'Beta'), proj(902, 'Gamma', 'LCI')] }), o || {});
  const model = o => riskModel({ core: baseCore(o), today: TODAY });
  const row = (m, key, f) => m[key].rows.find(f);
  const allKeys = (v, out = []) => {
    if (Array.isArray(v)) v.forEach(x => allKeys(x, out));
    else if (v && typeof v === 'object') Object.keys(v).forEach(k => { out.push(k); allKeys(v[k], out); });
    return out;
  };
  const rj = F => F.rejectionIntel;
  const summary = inc => rejectionIntelSummary({ rejections: rj(FIXTURES).rejections, roles: rj(FIXTURES).roles, activity: rj(FIXTURES).activity,
    models: rj(FIXTURES).models, lciRows: rj(FIXTURES).lciRows, includeFigures: inc });
  const RP = [{ id: 10, CustomerName: 'Ten' }, { id: 20, CustomerName: 'Twenty' }];

  ASSERTIONS.push(
    {
      name: 'N-594 riskModel — not loaded = pending, failed read = unavailable (never a zero), no input does not throw',
      fn: function () {
        const pending = riskModel({ core: undefined, today: TODAY });
        const failed = riskModel({ core: null, today: TODAY });
        ['sla', 'flagged', 'projects'].forEach(k => {
          _assertEqual([pending[k].state, pending[k].count, pending[k].rows], ['pending', 0, []], k + ' pending');
          _assertEqual([failed[k].state, failed[k].count, failed[k].rows], ['unavailable', 0, []], k + ' unavailable, not zero');
        });
        _assertEqual(riskModel().sla.state, 'pending', 'no input at all does not throw');
        const ok = model();
        _assertEqual(['sla', 'flagged', 'projects'].map(k => ok[k].state), ['ok', 'ok', 'ok'], 'a loaded core is ok');
        _assertEqual(ok.asOf, TODAY, 'asOf echoed');
      },
    },
    {
      name: 'N-594 SLA section — one row per ongoing breach, equal to the briefing count, ineligible project types give no rows',
      fn: function () {
        const m = model();
        _assertEqual(m.sla.rows.length, 1, 'one ongoing breach (hire 500, first submission)');
        const r = m.sla.rows[0];
        _assertEqual([r.projectId, r.project, r.metricLabel], ['900', 'Acme', 'Time to first submission'], 'project and metric');
        _assertEqual(/^Ongoing.*target 7 days$/.test(r.status), true, 'status says ongoing and the target: ' + r.status);
        _assertEqual(m.sla.count, _brLine(_brBuild({ core: baseCore() }), 'slaBreaches').count, 'count = briefingSla ongoing total on the same input');
        _assertEqual(riskModel({ core: baseCore(), today: '2026-10-22' }).sla.rows.length, 0, 'no breach yet (D+3): no rows (the screen draws its quiet empty line)');
        const lci = model({ roles: [], headcount: [] });
        _assertEqual(lci.sla.rows.filter(x => x.projectId === '902').length, 0, 'an LCI project has no SLA rows');
        const card = row(m, 'projects', c => c.projectId === '902');
        _assertEqual([card.slaRag, card.slaSummary, card.ongoingBreaches], ['grey', CONFIG.RISK.TEXT.notRated, 0], 'LCI card: Not rated');
        // positive control: the engine itself reports the breach we expect
        const res = slaProjectResults({ projects: baseCore().projects, slaRows: baseCore().slaRows, roles: baseCore().roles, headcount: baseCore().headcount,
          placements: [], stageRows: baseCore().stageRows, activity: [], rejectedOffers: [], today: DATE() });
        _assertEqual(res['900'].breaches.filter(b => b.ongoing).length, 1, 'control: slaProjectResults reports one ongoing breach');
      },
    },
    {
      name: 'N-613 riskModel rows carry the numbers behind their sentences (additive: every field they had stays)',
      fn: function () {
        const m = model();
        const r = m.sla.rows[0];
        ['key', 'projectId', 'project', 'title', 'metricLabel', 'status'].forEach(k => _assertEqual(r[k] !== undefined, true, 'N-613 the old SLA field ' + k + ' stays'));
        const res = slaProjectResults({ projects: baseCore().projects, slaRows: baseCore().slaRows, roles: baseCore().roles, headcount: baseCore().headcount,
          placements: [], stageRows: baseCore().stageRows, activity: [], rejectedOffers: [], today: DATE() });
        const b = res['900'].breaches.find(x => x.ongoing);
        _assertEqual([r.roleId, r.metric, r.weekly, r.target, r.breachDay], ['50', 'firstSubmissionDays', false, 7, b.breachDay], 'N-613 SLA row: role, metric key, weekly flag, target, breach day (from the engine)');
        _assertEqual([typeof r.value, r.value > r.target, r.worstAvg], ['number', true, null], 'N-613 SLA row: the days so far, past the target; no weekly average for a days metric');
        _assertEqual([typeof r.roleLabel, typeof r.hireLabel, r.title === r.roleLabel + (r.hireLabel ? ' · ' + r.hireLabel : '')], ['string', 'string', true], 'N-613.1 SLA row: the role and the hire apart; title is still the two joined');
        const roles = [Object.assign({}, FIXTURES.slaEngine.role, { RoleTitle: 'Analyst' }), { id: 51, Stage: 'Submitted', ProjectIDLookupId: 901, RoleTitle: 'Stalled' }];
        const stageRows = _brStageOpen().concat([stage(51, '2026-10-10', 'Submitted')]);
        const f = riskModel({ core: baseCore({ roles, stageRows, activity: lowConv(50) }), today: TODAY }).flagged.rows;
        ['roleId', 'title', 'projectId', 'project', 'reasons', 'stalled', 'overBudget'].forEach(k => _assertEqual(f[0][k] !== undefined, true, 'N-613 the old flagged field ' + k + ' stays'));
        const a = f.find(x => x.roleId === '51'), c = f.find(x => x.roleId === '50');
        _assertEqual([a.stage, a.daysInStage, a.stageBudget, a.stuck, a.conversion, a.overBudget], ['Submitted', 18, 7, true, false, 11], 'N-613 stalled role: stage, days, budget, reasons as booleans');
        _assertEqual([c.stage, c.stuck, c.conversion, c.overBudget], ['Sourcing', false, true, 0], 'N-613 conversion-only role');
      },
    },
    {
      name: 'N-594 flagged section — flagged open roles only, reasons, order, parity with briefingFlags and the project cards',
      fn: function () {
        // 50 (Acme): low conversion. 51 (Beta): stalled in Submitted. 52 (Beta): healthy. 60 (project 777, not on the list): low conversion.
        const roles = [Object.assign({}, FIXTURES.slaEngine.role, { RoleTitle: 'Analyst' }), { id: 51, Stage: 'Submitted', ProjectIDLookupId: 901, RoleTitle: 'Stalled' },
          { id: 52, Stage: 'Sourcing', ProjectIDLookupId: 901, RoleTitle: 'Healthy' }, { id: 60, Stage: 'Sourcing', ProjectIDLookupId: 777, RoleTitle: 'Elsewhere' },
          { id: 53, Stage: 'Closed', ProjectIDLookupId: 901, RoleTitle: 'Closed' }];
        const stageRows = _brStageOpen().concat([stage(51, '2026-10-10', 'Submitted'), stage(52, '2026-10-26', 'Sourcing'), stage(60, '2026-10-26', 'Sourcing')]);
        const activity = lowConv(50).concat(lowConv(60));
        const core = baseCore({ roles, stageRows, activity });
        const m = riskModel({ core, today: TODAY });
        const reasons = roleFlagReasons(roles[1], [], groupStageHistoryByRole(stageRows), DATE(), {});
        _assertEqual(reasons.stuck, true, 'control: role 51 is stuck by the engine');
        const f51 = row(m, 'flagged', r => r.roleId === '51');
        _assertEqual(f51.reasons, [CONFIG.RISK.TEXT.flagStalled.replace('{days}', reasons.daysInStage).replace('{stage}', 'Submitted').replace('{budget}', reasons.stageBudget)], 'stalled text from days in stage and budget');
        _assertEqual(row(m, 'flagged', r => r.roleId === '50').reasons, [CONFIG.RISK.TEXT.flagConversion], 'conversion text');
        _assertEqual(m.flagged.rows.map(r => r.roleId), ['51', '50', '60'], 'stalled first, then conversion-only by role label');
        _assertEqual(row(m, 'flagged', r => r.roleId === '52'), undefined, 'healthy role absent');
        _assertEqual(row(m, 'flagged', r => r.roleId === '53'), undefined, 'closed role absent');
        const other = row(m, 'flagged', r => r.roleId === '60');
        _assertEqual([other.projectId, other.project], [null, CONFIG.RISK.TEXT.otherProject], 'a role on a project with no card is labelled and not linkable');
        const brief = _brLine(_brBuild({ core }), 'flaggedRoles');
        _assertEqual(m.flagged.count, brief.count, 'total = briefingFlags count');
        _assertEqual(m.projects.rows.reduce((n, c) => n + c.flagged, 0), m.flagged.rows.filter(r => r.projectId).length, 'sum of card flagged = rows that belong to a card');
        // the all-on-a-card fixture: parity of all three
        const tidy = baseCore({ roles: roles.filter(r => r.id !== 60), stageRows, activity: lowConv(50) });
        const mt = riskModel({ core: tidy, today: TODAY });
        _assertEqual([mt.flagged.count, mt.projects.rows.reduce((n, c) => n + c.flagged, 0), _brLine(_brBuild({ core: tidy }), 'flaggedRoles').count], [2, 2, 2], 'section total = card sum = briefing count');
      },
    },
    {
      name: 'N-594 project cards — counts and RAG from the analytics functions, worst first, quiet card, one card per project id',
      fn: function () {
        const roles = [FIXTURES.slaEngine.role, { id: 51, Stage: 'Submitted', ProjectIDLookupId: 901, RoleTitle: 'Stalled' }, { id: 52, Stage: 'Sourcing', ProjectIDLookupId: 901, RoleTitle: 'Ok' }];
        const stageRows = _brStageOpen().concat([stage(51, '2026-10-10', 'Submitted'), stage(52, '2026-10-26', 'Sourcing')]);
        const core = baseCore({ roles, stageRows, activity: lowConv(50) });
        const m = riskModel({ core, today: TODAY });
        const openSince = oldestOpenHeadcountIndex(core.headcount, core.placements);
        const hist = groupStageHistoryByRole(stageRows);
        m.projects.rows.forEach(c => {
          const mine = roles.filter(r => String(projectIdForRole(r)) === c.projectId);
          const t = projectHealthCounts(mine, core.activity, hist, openSince, DATE());
          _assertEqual([c.open, c.flagged, c.behind, c.healthRag], [t.open, t.flagged, t.behind, flaggedShareRAG(t.flagged, t.open)], 'card ' + c.name + ' = projectHealthCounts / flaggedShareRAG');
        });
        _assertEqual(m.projects.rows.map(c => c.name), ['Acme', 'Beta', 'Gamma'], 'worst first: Acme (red, SLA breach), Beta (watch), Gamma (quiet)');
        const g = row(m, 'projects', c => c.projectId === '902');
        _assertEqual([g.quiet, g.open, g.healthRag, g.slaRag], [true, 0, 'green', 'grey'], 'no open roles and not rated: quiet, never red');
        const same = riskModel({ core: baseCore({ projects: [proj(900, 'Acme'), proj(903, 'Acme')] }), today: TODAY });
        _assertEqual(same.projects.rows.map(c => c.projectId).sort(), ['900', '903'], 'two projects of one customer are two cards');
        _assertEqual(m.projects.count, 3, 'count');
      },
    },
    {
      name: 'N-594 projectHealthCounts — the optional `today` is inert when omitted and moves the stall rule when given',
      fn: function () {
        const core = baseCore();
        const hist = groupStageHistoryByRole(core.stageRows);
        const openSince = oldestOpenHeadcountIndex(core.headcount, core.placements);
        const four = projectHealthCounts(core.roles, [], hist, openSince);
        const old = (() => { const open = core.roles.filter(r => !ACTIVE_STAGES.includes(r.Stage)); const t = tallyRoleFlags(open, [], hist, undefined, { openSince }); return { open: open.length, flagged: t.flagged, behind: t.behind }; })();
        _assertEqual(four, old, 'four arguments: exactly the previous behaviour');
        const at = (y, mo, d) => projectHealthCounts(core.roles, [], hist, openSince, new Date(y, mo, d, 12));
        _assertEqual([at(2026, 9, 28).flagged, at(2026, 10, 25).flagged], [0, 1], 'Sourcing from 19 Oct: not stuck on 28 Oct, stuck by 25 Nov (budget passed)');
        _assertEqual(at(2026, 9, 28).open, 1, 'open count unchanged by today');
      },
    },
    {
      name: 'N-594 riskProjectDetail — SLA metrics, breaches ongoing-first, the project\'s flagged roles; unknown id is null; no-SLA type has no targets',
      fn: function () {
        const roles = [FIXTURES.slaEngine.role, { id: 51, Stage: 'Submitted', ProjectIDLookupId: 901, RoleTitle: 'Stalled' }];
        const stageRows = _brStageOpen().concat([stage(51, '2026-10-10', 'Submitted')]);
        const core = baseCore({ roles, stageRows });
        const m = riskModel({ core, today: TODAY });
        const d = riskProjectDetail(m, core, '900', TODAY);
        _assertEqual([d.name, d.hasTargets, d.metrics.length, d.card.projectId], ['Acme', true, CONFIG.SLA.METRICS.length, '900'], 'header, targets, one row per SLA metric');
        _assertEqual(d.metrics.map(x => x.key), CONFIG.SLA.METRICS.map(x => x.key), 'metric order = CONFIG.SLA.METRICS');
        const fs = d.metrics.find(x => x.key === 'firstSubmissionDays');
        _assertEqual([fs.hasTarget, fs.target, fs.ongoing], [true, '7 days', 1], 'first submission: target and ongoing count');
        _assertEqual([d.breachRows.length, d.breachRows[0].ongoing], [1, true], 'the ongoing breach');
        _assertEqual(d.flaggedRows.map(r => r.roleId), [], 'project 900 has no flagged role here');
        _assertEqual(riskProjectDetail(m, core, '901', TODAY).flaggedRows.map(r => r.roleId), ['51'], 'the other project\'s');
        _assertEqual(riskProjectDetail(m, core, '12345', TODAY), null, 'unknown id: null');
        _assertEqual(riskProjectDetail(null, core, '900', TODAY), null, 'no model: null');
        const lci = riskProjectDetail(m, core, '902', TODAY);
        _assertEqual([lci.hasTargets, lci.metrics, lci.breachRows, lci.slaRag], [false, [], [], 'grey'], 'an LCI project: no SLA');
        _assertEqual(riskCountsText({ met: 3, breached: 1, pending: 2, noun: 'hires' }), '3 of 4 hires on target · 2 running', 'counts text');
        _assertEqual(riskCountsText({ met: 0, breached: 0, pending: 0, noun: 'weeks' }), 'No weeks evaluated in this period', 'nothing evaluated');
        _assertEqual([riskBreachText({ metric: 'timeToHireDays', ongoing: false, value: 52, target: 45 }), riskBreachText({ metric: SLA_WEEKLY_METRIC_KEY, ongoing: true, worstAvg: 1.5, target: 2 })],
          ['Late: took 52 days, target 45 days', 'Ongoing: worst average 1.5, target 2 per week'], 'late and weekly breach wording');
      },
    },
    {
      name: 'N-594 portfolio rejection strip — claim gate, top reason, top projects in engine order, figures only when asked, benchmark gap hidden when unavailable',
      fn: function () {
        const s = summary(true);
        const strip = riskRejectionStrip({ summary: s, projects: RP, includeFigures: true, benchmarkUnavailable: false });
        const page = rejectionIntelPageModel({ summary: s, projects: RP, dim: 'project', includeFigures: true, benchmarkUnavailable: false, weeks: 0 });
        _assertEqual([strip.n, strip.claim, strip.empty], [page.totals.n, true, false], 'totals from the page model');
        const top = page.reasons.slice().sort((a, b) => b.n - a.n)[0];
        _assertEqual(strip.topReason, 'Top reason: ' + top.reason + ' (' + top.sharePct + '% of ' + page.totals.n + ')', 'top reason and share');
        _assertEqual(strip.topProjects.map(p => p.label), page.clusters.slice(0, CONFIG.RISK.CAPS.TOP_PROJECTS).map(c => c.label), 'projects in engine order, capped');
        _assertEqual(strip.topProjects.some(p => p.figures), true, 'control: a figures-allowed strip carries figures for a claimed cluster');
        const none = riskRejectionStrip({ summary: summary(false), projects: RP, includeFigures: false, benchmarkUnavailable: false });
        _assertEqual(strip.topProjects.some(p => p.gap), true, 'control: a gap sentence exists');
        _assertEqual(none.topProjects.every(p => p.figures === null), true, 'no includeFigures: no figures');
        _assertEqual(JSON.stringify(none).indexOf('Median'), -1, 'no includeFigures: no amount field anywhere');
        const noBench = riskRejectionStrip({ summary: s, projects: RP, includeFigures: true, benchmarkUnavailable: true });
        _assertEqual(noBench.topProjects.every(p => p.gap === null && p.figures === null) && noBench.benchmarkUnavailable, true, 'benchmark unavailable: no gap, no figures; flagged');
        const few = rejectionIntelSummary({ rejections: rj(FIXTURES).rejections.slice(0, 2), roles: rj(FIXTURES).roles, activity: [], models: [], lciRows: [], includeFigures: false });
        const fewStrip = riskRejectionStrip({ summary: few, projects: RP, includeFigures: false, benchmarkUnavailable: true });
        _assertEqual([fewStrip.claim, fewStrip.topReason, fewStrip.topProjects, /needs 5/.test(fewStrip.notEnough)], [false, null, [], true], 'under minRejections: no conclusions');
        const empty = rejectionIntelSummary({ rejections: [], roles: [], activity: [], models: [], lciRows: [], includeFigures: false });
        _assertEqual(riskRejectionStrip({ summary: empty, projects: [], includeFigures: false, benchmarkUnavailable: true }).empty, true, 'no rejections: empty');
        _assertEqual(riskMoneyText('RON', 63000), 'RON 63,000', 'money text');
        _assertEqual(riskMoneyText('', 5), '5', 'money text without a currency');
        if (typeof _rejIntelMoney === 'function') _assertEqual(riskMoneyText('RON', 63000), _rejIntelMoney('RON', 63000), 'same text as the desktop strip');
      },
    },
    {
      name: 'N-594 project rejection strip — rejectionIntelProjectStrip facts worded for the phone; empty and not-enough states',
      fn: function () {
        const withFig = riskProjectStrip({ summary: summary(true), projectId: 10, includeFigures: true, benchmarkUnavailable: false });
        const raw = rejectionIntelProjectStrip({ summary: summary(true), projectId: 10, includeFigures: true, benchmarkUnavailable: false });
        _assertEqual(withFig.empty, false, 'project 10 has rejections');
        _assertEqual(withFig.lines.some(l => l.indexOf('Top reason: ' + raw.topReason) === 0), true, 'top reason line');
        _assertEqual(withFig.lines.some(l => /^Offers .*\(.+ vs .+\)$/.test(l)), true, 'offers gap with figures for Admin');
        const noFig = riskProjectStrip({ summary: summary(false), projectId: 10, includeFigures: false, benchmarkUnavailable: false });
        _assertEqual(noFig.lines.some(l => /^Offers [^()]*$/.test(l)), true, 'offers gap without figures');
        _assertEqual(noFig.lines.some(l => /\(.+ vs .+\)/.test(l)), false, 'no figures without includeFigures');
        const nb = riskProjectStrip({ summary: summary(false), projectId: 10, includeFigures: false, benchmarkUnavailable: true });
        _assertEqual(nb.lines.includes(CONFIG.RISK.TEXT.stripNoBenchmark), true, 'benchmark unavailable is said');
        _assertEqual(riskProjectStrip({ summary: summary(false), projectId: 999, includeFigures: false, benchmarkUnavailable: false }).empty, true, 'a project with nothing to say: empty');
        _assertEqual(allKeys(withFig).includes('offerMedian'), false, 'no raw amount field leaks into the view');
      },
    },
    {
      name: 'N-594 risk-logic.js / risk-config.js stay declarations-only and DOM-free; Today\'s focus; mobile.html load order and the lazy bundle',
      fn: function () {
        if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
        ['risk-logic.js', 'risk-config.js', 'api-risk.js'].forEach(f => {
          const code = _vendorStripJsComments(ALL_SOURCES[f]).join('\n');
          if (f !== 'api-risk.js') ['document.', 'window.', 'localStorage', 'sessionStorage', 'getItems(', 'graphRequest(', 'fetch(', 'Date.now(', 'registerActions', 'console.'].forEach(t =>
            _assertEqual(code.indexOf(t), -1, f + ' does not use ' + t));
          _assertEqual(code.split('\n').filter(l => /^[^\s}\/]/.test(l) && !/^(function|async function|const|let|var|CONFIG\.RISK)\b/.test(l)).length, 0, f + ': top level holds declarations only');
        });
        _assertEqual(_vendorStripJsComments(ALL_SOURCES['risk-logic.js']).join('\n').replace(/new Date\(\)/g, '').indexOf('new Date('), -1, 'risk-logic.js builds no Date of its own');
        const html = ALL_HTML['mobile.html'];
        const at = f => html.indexOf('js/' + f);
        _assertEqual([at('api-today.js') < at('risk-config.js'), at('risk-config.js') < at('risk-logic.js'), at('risk-logic.js') < at('api-risk.js'), at('mobile-today.js') < at('mobile-risk.js')], [true, true, true, true], 'static order');
        ['risk-config.js', 'risk-logic.js', 'api-risk.js', 'mobile-risk.js'].forEach(f =>
          _assertEqual(Object.keys(ALL_HTML).filter(h => new RegExp('<script[^>]+src="js/' + f.replace('.', '\\.') + '"').test(ALL_HTML[h])), ['mobile.html'], f + ' is loaded by mobile.html alone'));
        const B = CONFIG.RISK.BUNDLES.rejection;
        _assertEqual(B.every(f => /^js\/[a-z0-9-]+\.js$/.test(f) && ALL_SOURCES[f.slice(3)] !== undefined), true, 'bundle paths are fixed same-origin js/ files that exist');
        _assertEqual(B.some(f => /-ui\.js$/.test(f)), false, 'no *-ui.js file on the phone');
        // Closure: every first-party function the bundle files call resolves from mobile.html's static scripts or the bundle itself.
        const decl = Object.create(null);
        Object.keys(ALL_SOURCES).forEach(f => { _vendorStripJsComments(ALL_SOURCES[f]).join('\n').replace(/^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)|^(?:const|let|var)\s+([A-Za-z_$][\w$]*)/gm, (m, a, b) => { (decl[a || b] = decl[a || b] || new Set()).add(f); return m; }); });
        const staticSet = new Set((html.match(/src="js\/([^"]+\.js)"/g) || []).map(s => s.slice(8, -1)).concat(B.map(f => f.slice(3))));
        const missing = [];
        B.forEach(f => {
          const code = _vendorStripJsComments(ALL_SOURCES[f.slice(3)]).join('\n');
          const own = new Set(Object.keys(decl).filter(n => decl[n].has(f.slice(3))));
          new Set(code.match(/\b[A-Za-z_$][\w$]*\b/g)).forEach(id => { if (!own.has(id) && decl[id] && ![...decl[id]].some(x => staticSet.has(x))) missing.push(f + ': ' + id); });
        });
        _assertEqual(missing, [], 'the rejection bundle needs nothing beyond mobile.html and itself');
        // Today's two Risk-bound lines carry a section focus; the others do not.
        _assertEqual(CONFIG.BRIEFING.LINES.filter(l => l.focus).map(l => [l.key, l.focus]), [['slaBreaches', 'sla'], ['flaggedRoles', 'flagged']], 'focus on exactly the two Risk lines');
        _assertEqual(CONFIG.BRIEFING.LINES.filter(l => l.focus).every(l => CONFIG.RISK.SECTIONS.some(s => s.key === l.focus)), true, 'every focus is a Risk section key');
        const l = _brLine(_brBuild({ core: baseCore() }), 'slaBreaches');
        _assertEqual([l.focus, l.detail.ids], ['sla', ['900']], 'the SLA line carries its focus and the one project id');
      },
    }
  );
})();
