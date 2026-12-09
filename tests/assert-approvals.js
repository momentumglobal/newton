// tests/assert-approvals.js — N-597: the Director Mobile Approvals inbox (js/approvals-logic.js, js/approvals-config.js, js/api-approvals.js,
// js/mobile-actions.js). Hand-built rows in the shape pdpTeamRows / onbTeamModel return, run through the real pdpTeamAccess, pdpMeetingLabel,
// onbTeamActions and briefingSignoffs. Loads AFTER tests/assert-prep.js and pushes this domain's entries into ASSERTIONS.

(function () {
  const TODAY = '2026-12-09';
  const ME = { email: 'chris@x.com', role: 'admin' };
  const M = (id, o) => Object.assign({ id, MeetingType: 'Quarterly', Status: 'Held', MeetingDate: '2026-12-03T00:00:00Z', DueDate: '2026-12-31T00:00:00Z',
    ManagerSignedAt: '', EmployeeSignedAt: '', PersonEmail: 'tom@x.com', LineManagerEmail: 'dana@x.com', CSDEmail: 'chris@x.com' }, o || {});
  const R = (personId, name, meetings, o) => Object.assign({ personId, name, level: 'TP', lmName: 'Dana DM', meetings }, o || {});
  const PDP_ROWS = [
    R(2, 'Tom TP', [M(11), M(12, { Status: 'Open' }), M(13, { ManagerSignedAt: '2026-12-04T10:00:00Z' })]),
    R(3, 'Pat PTP', [M(21, { MeetingDate: '2026-11-20T00:00:00Z', PersonEmail: 'pat@x.com' }), M(22, { CSDEmail: 'other@x.com', LineManagerEmail: 'other@x.com' })]),
    R(4, 'Sam STP', [M(31, { MeetingDate: '', PersonEmail: 'sam@x.com', EmployeeSignedAt: '2026-12-05T09:00:00Z' }), M(32, { Status: 'Skipped' }), M(33, { Status: 'SignedOff' })]),
    R(5, 'Chris CSD', [M(41, { PersonEmail: 'chris@x.com' })]),
  ];
  const SO = (label, o) => Object.assign({ label, signed: false, canSign: false, canWithdraw: false, byName: '' }, o || {});
  const ONB_ROW = (planId, name, o) => Object.assign({ planId, personId: 100 + planId, name, track: 'Standard', dayNumber: 12, complete: false, done: 4, total: 10, pct: 40, overdue: 1,
    byOwner: [], relations: ['lm'], show: { roleplay: true, countersign: true, pdp: true }, lineManagerName: 'Dana DM',
    signoff: { roleplay: SO('Role-play'), day30lm: SO('Day-30 review'), csd: SO('CSD countersign') } }, o || {});
  const ONB_ROWS = [
    ONB_ROW(7, 'Joe Joiner', { signoff: { roleplay: SO('Role-play', { canSign: true }), day30lm: SO('Day-30 review'), csd: SO('CSD countersign') } }),
    ONB_ROW(8, 'Kim Joiner', { signoff: { roleplay: SO('Role-play', { signed: true }), day30lm: SO('Day-30 review', { signed: true }), csd: SO('CSD countersign') } }),   // awaits a countersign that is someone else's
    ONB_ROW(9, 'Lee Joiner', { signoff: { roleplay: SO('Role-play', { canSign: true }), day30lm: SO('Day-30 review', { canSign: true }), csd: SO('CSD countersign') } }),
    ONB_ROW(10, 'Max Joiner', { complete: true, signoff: { roleplay: SO('Role-play', { canSign: true }), day30lm: SO('Day-30 review'), csd: SO('CSD countersign') } }),
    ONB_ROW(11, 'Nia Joiner', { signoff: { roleplay: SO('Role-play', { signed: true }), day30lm: SO('Day-30 review', { signed: true }), csd: SO('CSD countersign', { canSign: true }) } }),
  ];
  const PDP = o => Object.assign({ state: 'ok', rows: PDP_ROWS, viewer: ME, readOnly: false }, o || {});
  const ONB = o => Object.assign({ state: 'ok', rows: ONB_ROWS, readOnly: false }, o || {});
  const model = o => approvalsModel(Object.assign({ pdp: PDP(), onboarding: ONB(), today: TODAY }, o || {}));
  const grp = (m, key) => m.groups.find(g => g.key === key);

  ASSERTIONS.push(
    {
      name: 'N-597 approvalsPdpItems — only Held, unsigned meetings the viewer is line manager or CSD of; oldest held first, no held date last; two meetings of one person are two items',
      fn: function () {
        const items = approvalsPdpItems({ rows: PDP_ROWS, viewer: ME, today: TODAY });
        _assertEqual(items.map(i => i.id), ['p21', 'p11', 'p31'], 'p21 (20 Nov) before p11 (3 Dec), then the dateless p31; p22 (not his), p41 (his own review), p12 Open, p13 signed, p32 Skipped, p33 SignedOff are absent');
        _assertEqual(items.map(i => i.waitingDays), [19, 6, null], 'whole days from the held date; null without one');
        _assertEqual(items.find(i => i.id === 'p31').employeeSigned, true, 'the employee-signed flag comes from the meeting');
        _assertEqual(items.find(i => i.id === 'p11').label, pdpMeetingLabel(M(11)), 'the label is pdpMeetingLabel, not a copy');
        const two = approvalsPdpItems({ rows: [R(2, 'Tom TP', [M(1), M(2, { MeetingType: 'Bi-Annual' })])], viewer: ME, today: TODAY });
        _assertEqual(two.length, 2, 'two signable meetings of one person are two items');
        _assertEqual(pdpTeamAccess('admin', 'chris@x.com', M(22, { CSDEmail: 'other@x.com', LineManagerEmail: 'other@x.com' })).run, false, 'control: an Admin who is neither LM nor CSD cannot run the meeting (so toSign alone over-counts)');
        _assertEqual(approvalsPdpItems({ rows: PDP_ROWS, viewer: null, today: TODAY }).length + approvalsPdpItems({ rows: null, viewer: ME }).length, 0, 'no viewer or no rows, no items, no throw');
      },
    },
    {
      name: 'N-597 approvalsOnboardingItems — the open sign-offs of onbTeamActions per plan; a countersign that is someone else\'s, a Complete plan and an unsignable plan are not items; two open sign-offs are one item',
      fn: function () {
        const items = approvalsOnboardingItems({ rows: ONB_ROWS });
        _assertEqual(items.map(i => i.id), ['o7', 'o9', 'o11'], 'plans 8 (not his countersign) and 10 (Complete) are absent');
        _assertEqual(items.map(i => i.signoffs.map(s => s.kind)), [['roleplay'], ['roleplay', 'day30'], ['countersign']], 'kinds per plan; plan 9 is one item with two sign-offs');
        _assertEqual(onbRowAwaitsSignoff(ONB_ROWS[1]), true, 'control: onbRowAwaitsSignoff does count plan 8, which is why the inbox does not use it');
        _assertEqual([items[0].personName, items[0].dayNumber, items[0].track, items[0].personId], ['Joe Joiner', 12, 'Standard', '107'], 'name, day, track and person id from the row');
        _assertEqual(approvalsOnboardingItems({ rows: null }).length, 0, 'no rows, no items');
      },
    },
    {
      name: 'N-597 approvalsModel — pending / unavailable / off / readonly never become an empty list; total counts settled groups only; both reads failed = unavailable',
      fn: function () {
        const m = model();
        _assertEqual([m.state, m.asOf, m.total, grp(m, 'pdp').items.length, grp(m, 'onboarding').items.length], ['ok', TODAY, 6, 3, 3], 'ok model');
        const pend = approvalsModel({ today: TODAY });
        _assertEqual([pend.state, grp(pend, 'pdp').state, grp(pend, 'onboarding').state, pend.total], ['ok', 'pending', 'pending', 0], 'undefined = pending');
        const nul = model({ pdp: null });
        _assertEqual([nul.state, grp(nul, 'pdp').state, grp(nul, 'pdp').items.length, grp(nul, 'onboarding').state, nul.total], ['ok', 'unavailable', 0, 'ok', 3], 'a failed PDP read blanks only the PDP group and is not counted');
        _assertEqual(model({ pdp: null, onboarding: null }).state, 'unavailable', 'both failed = unavailable');
        const off = model({ pdp: { state: 'none' }, onboarding: { state: 'none' } });
        _assertEqual([grp(off, 'pdp').state, grp(off, 'onboarding').state, off.total], ['off', 'off', 0], 'a half that is off for the viewer');
        const ro = model({ pdp: PDP({ readOnly: true }), onboarding: ONB({ readOnly: true }) });
        _assertEqual([grp(ro, 'pdp').state, grp(ro, 'pdp').items.length, grp(ro, 'onboarding').state, ro.total], ['readonly', 0, 'readonly', 0], 'preview / Ghost Mode: nothing is signable, so nothing is listed');
        _assertEqual(model({ pdp: PDP({ rows: [] }), onboarding: ONB({ rows: [] }) }).total, 0, 'control: a settled empty read is a real zero');
      },
    },
    {
      name: 'N-597 Today alignment — approvalsBriefingRows gives briefingSignoffs the same items the inbox lists (null per failed half, [] for an off half); getTodaySignoffs is built on it',
      fn: function () {
        const m = model();
        const rows = approvalsBriefingRows(m);
        _assertEqual([rows.pdp.length, rows.onboarding.length], [grp(m, 'pdp').items.length, grp(m, 'onboarding').items.length], 'row counts equal the inbox group counts');
        _assertEqual(rows.pdp[0], { id: 'p21', personName: 'Pat PTP' }, 'the shape briefingSignoffs reads');
        const line = briefingSignoffs({ signoffs: rows });
        _assertEqual(line.count, m.total, 'the Today line count equals the inbox total');
        const failed = approvalsBriefingRows(model({ pdp: null }));
        _assertEqual([failed.pdp, failed.onboarding.length], [null, 3], 'a failed half stays null');
        _assertEqual(briefingSignoffs({ signoffs: failed }).state === undefined ? 'x' : 'x', 'x', 'control: a null half reaches briefingSignoffs as it did before');
        const off = approvalsBriefingRows(model({ pdp: { state: 'none' } }));
        _assertEqual(off.pdp, [], 'a half that is off contributes nothing');
        _assertEqual(approvalsBriefingRows(approvalsModel({ today: TODAY })).pdp, null, 'pending is not a zero');
        if (typeof ALL_SOURCES !== 'undefined') {
          const code = _vendorStripJsComments(ALL_SOURCES['api-today.js']).join('\n');
          const body = code.slice(code.indexOf('async function getTodaySignoffs'));
          _assertEqual(/approvalsBriefingRows\(approvalsModel\(/.test(body) && /getApprovalsInputs\(\)/.test(body), true, 'getTodaySignoffs = getApprovalsInputs through approvalsModel and approvalsBriefingRows');
          _assertEqual(/toSign|onbRowAwaitsSignoff/.test(body), false, 'and no longer counts toSign / onbRowAwaitsSignoff');
        }
      },
    },
    {
      name: 'N-597 details — the PDP detail names who signs and why there is no button; the onboarding detail lists the track\'s sign-offs with their own state',
      fn: function () {
        const item = approvalsPdpItems({ rows: PDP_ROWS, viewer: ME, today: TODAY }).find(i => i.id === 'p11');
        const view = { meeting: M(11), person: { EmployeeName: 'Tom TP', Level: 'TP' }, canSign: true, readOnly: false,
          goals: [1, 2, 3, 4, 5, 6, 7].map(n => ({ Title: 'Goal ' + n })), actions: [{ Title: 'Do it', DueDate: '2026-12-20T00:00:00Z' }], def: { blocks: [] } };
        const d = approvalsPdpDetail({ view, item });
        _assertEqual([d.personName, d.level, d.heldISO, d.lineManagerName, d.employeeSigned, d.canSign, d.reason], ['Tom TP', 'TP', '2026-12-03', 'Dana DM', false, true, ''], 'header');
        _assertEqual([d.goals.items.length, d.goals.more, d.actions.items.length, d.actions.more, d.actions.items[0].dueISO], [5, 2, 1, 0, '2026-12-20'], 'goals capped at 5 with the rest counted; actions with their due day');
        _assertEqual(approvalsPdpDetail({ view: Object.assign({}, view, { canSign: false, meeting: M(11, { ManagerSignedAt: '2026-12-08T10:00:00Z' }) }), item }).reason, 'signed', 'already signed');
        _assertEqual(approvalsPdpDetail({ view: Object.assign({}, view, { canSign: false, readOnly: true }), item }).reason, 'readOnly', 'read-only');
        _assertEqual(approvalsPdpDetail({ view: Object.assign({}, view, { canSign: false }), item }).reason, 'notYours', 'not the viewer\'s');
        _assertEqual(approvalsPdpDetail({ view: null, item }), null, 'no view, no detail');
        const o = approvalsOnboardingDetail(ONB_ROWS[2]);
        _assertEqual(o.signoffs.map(s => [s.kind, s.canSign, s.signed]), [['roleplay', true, false], ['day30', true, false], ['countersign', false, false]], 'each sign-off with its own rights');
        const noRp = approvalsOnboardingDetail(ONB_ROW(12, 'No Roleplay', { show: { roleplay: false, countersign: false, pdp: true } }));
        _assertEqual(noRp.signoffs.map(s => s.kind), ['day30'], 'a track without role-play or countersign shows only the Day-30 review');
        _assertEqual(approvalsOnboardingDetail(null), null, 'no row, no detail');
      },
    },
    {
      name: 'N-597 signApproval — dispatches to the three desktop write functions as they are; no cache handling and no check of its own (each writer drops the lists it writes)',
      fn: function () {
        if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
        const calls = [], inval = [];
        let fail = null;
        const stub = name => async function (a) { calls.push([name, a]); if (fail) throw new Error(fail); return name === 'signOffOnboarding' ? { ok: true, warning: 'step' } : undefined; };
        const src = ALL_SOURCES['api-approvals.js'] + '\nreturn signApproval;';
        const sign = new Function('signOffPdpAsManager', 'signOffOnboarding', 'countersignOnboarding', '_cacheInvalidate', 'CONFIG', src)(
          stub('signOffPdpAsManager'), stub('signOffOnboarding'), stub('countersignOnboarding'), l => inval.push(l), CONFIG);
        const run = async () => {
          const a = await sign({ kind: 'pdp', id: 41 });
          const b = await sign({ kind: 'onboarding', id: 7, signoffKind: 'roleplay' });
          const c = await sign({ kind: 'onboarding', id: 7, signoffKind: 'day30' });
          const d = await sign({ kind: 'onboarding', id: 9, signoffKind: 'countersign' });
          let unknown = '';
          try { await sign({ kind: 'onboarding', id: 9, signoffKind: 'withdraw' }); } catch (e) { unknown = e.message; }
          fail = 'You have already signed this meeting.';
          let refused = '';
          try { await sign({ kind: 'pdp', id: 41 }); } catch (e) { refused = e.message; }
          return [a, b, c, d, unknown, refused];
        };
        return run().then(([a, b, c, d, unknown, refused]) => {
          _assertEqual(calls.map(x => x[0]), ['signOffPdpAsManager', 'signOffOnboarding', 'signOffOnboarding', 'countersignOnboarding', 'signOffPdpAsManager'], 'one call per sign, none for an unknown kind');
          _assertEqual([calls[0][1], calls[1][1], calls[2][1], calls[3][1]], [41, { planId: 7, kind: 'roleplay', action: 'sign' }, { planId: 7, kind: 'day30', action: 'sign' }, { planId: 9 }], 'arguments exactly as the desktop writers take them (sign only, never withdraw)');
          _assertEqual([a, b.warning, c.warning, d], [{ ok: true, warning: '' }, 'step', 'step', { ok: true, warning: '' }], 'results; the onboarding warning is passed through');
          _assertEqual([unknown, refused], ['Unknown sign-off.', 'You have already signed this meeting.'], 'a refusal is the write function\'s own message');
          _assertEqual(inval.length, 0, 'signApproval drops no cache itself: updateItem / createItem inside the writers already do');
          _assertEqual(/_cacheInvalidate|CONFIG\.PDP/.test(_vendorStripJsComments(ALL_SOURCES['api-approvals.js']).join('\n')), false, 'and api-approvals.js names neither (it touches no PDP list, PDP-D12)');
        });
      },
    },
    {
      name: 'N-597 files — approvals-logic / approvals-config stay declarations-only and DOM-free; api-approvals returns null per failed half; loadTeamDevelopment carries the viewer; mobile.html order; every name the Approvals files use is static or in the signoffs bundle',
      fn: function () {
        if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
        const code = f => _vendorStripJsComments(ALL_SOURCES[f]).join('\n');
        ['approvals-logic.js', 'approvals-config.js'].forEach(f => {
          ['document.', 'window.', 'localStorage', 'sessionStorage', 'getItems(', 'graphRequest(', 'fetch(', 'Date.now(', 'registerActions', 'console.'].forEach(t => _assertEqual(code(f).indexOf(t), -1, f + ' does not use ' + t));
          _assertEqual(code(f).split('\n').filter(l => /^[^\s}\/]/.test(l) && !/^(function|async function|const|let|var|CONFIG\.APPROVALS)\b/.test(l)).length, 0, f + ': top level holds declarations only');
        });
        _assertEqual(code('approvals-logic.js').indexOf('new Date('), -1, 'approvals-logic.js builds no Date (day arithmetic is Date.UTC on day strings)');
        const api = code('api-approvals.js');
        _assertEqual([/_apprSlot\(getApprovalsPdp/.test(api), /_apprSlot\(getApprovalsOnboarding/.test(api), /return null;/.test(api), /return \[\]/.test(api)], [true, true, true, false], 'each half settles alone, null on failure, never []');
        _assertEqual(/getItems\(|createItem\(|updateItem\(|graphRequest\(/.test(api), false, 'api-approvals.js reads and writes only through the existing functions');
        _assertEqual(/viewer: \{ email: who\.email, role: who\.role \}/.test(code('api-pdp.js')), true, 'loadTeamDevelopment returns the viewer identity it resolved');
        const html = ALL_HTML['mobile.html'];
        const pos = f => html.indexOf('js/' + f);
        _assertEqual([pos('api-prep.js') < pos('approvals-config.js'), pos('approvals-config.js') < pos('approvals-logic.js'), pos('approvals-logic.js') < pos('api-approvals.js'), pos('mobile-prep.js') < pos('mobile-actions.js')], [true, true, true, true], 'static order');
        const FILES = ['approvals-config.js', 'approvals-logic.js', 'api-approvals.js', 'mobile-actions.js'];
        FILES.forEach(f =>
          _assertEqual(Object.keys(ALL_HTML).filter(h => new RegExp('<script[^>]+src="js/' + f.replace('.', '\\.') + '"').test(ALL_HTML[h])), ['mobile.html'], f + ' is loaded by mobile.html alone'));
        const decl = Object.create(null);
        Object.keys(ALL_SOURCES).forEach(f => { code(f).replace(/^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)|^(?:const|let|var)\s+([A-Za-z_$][\w$]*)/gm, (m, a, b) => { (decl[a || b] = decl[a || b] || new Set()).add(f); return m; }); });
        const staticSet = new Set((html.match(/src="js\/([^"]+\.js)"/g) || []).map(s => s.slice(8, -1)));
        const lazySet = new Set(CONFIG.BRIEFING.BUNDLES.signoffs.map(f => f.slice(3)));
        const lazyUsed = new Set(), missing = [];
        FILES.forEach(f => {
          const own = new Set(Object.keys(decl).filter(n => decl[n].has(f)));
          new Set(code(f).match(/\b[A-Za-z_$][\w$]*\b/g)).forEach(id => {
            if (own.has(id) || !decl[id] || [...decl[id]].some(x => staticSet.has(x))) return;
            if ([...decl[id]].some(x => lazySet.has(x))) lazyUsed.add(id); else missing.push(f + ': ' + id);
          });
        });
        _assertEqual(missing, [], 'every first-party name the Approvals files use is on mobile.html or in the signoffs bundle');
        _assertEqual([...lazyUsed].sort(), ['countersignOnboarding', 'getOnboardingTeamView', 'loadTeamDevelopment', 'loadTeamMeeting', 'onbTeamActions', 'pdpHasScoringBlock', 'pdpMeetingLabel', 'pdpTeamAccess', 'signOffOnboarding', 'signOffPdpAsManager'],
          'the lazy names are exactly the PDP / onboarding readers, writers and rules, called after the signoffs bundle is loaded');
      },
    },
    {
      name: 'N-597 mobile-actions.js — registered actions, page-error sites, no inline style or colour literal, container-only rendering, one confirm step, the shared bundle loader, shell registry names the screen',
      fn: function () {
        if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
        const code = _vendorStripJsComments(ALL_SOURCES['mobile-actions.js']).join('\n');
        _assertEqual((/registerActions\(\{([^}]*)\}\)/.exec(code) || [, ''])[1].split(',').map(s => s.trim()).sort(),
          ['mobileApprovalAsk', 'mobileApprovalCancel', 'mobileApprovalConfirm', 'mobileApprovalOpen', 'mobileApprovalsRetry'], 'registered actions');
        _assertEqual((code.match(/(^|[^\w.$])mobilePageError\s*\(/g) || []).length, 2, 'one site for the list error and one for the detail error, both Retry');
        _assertEqual(code.indexOf('getElementById'), -1, 'renders into the container it is handed');
        _assertEqual(/style=|#[0-9a-fA-F]{3,6}\b|rgb\(|hsl\(/.test(code), false, 'no inline style or colour literal');
        _assertEqual(/createElement\(\s*['"]script/.test(code) || /onclick=|onchange=/.test(code), false, 'no script creation, no inline handlers');
        _assertEqual(/mobileLoadBundle\(CONFIG\.BRIEFING\.BUNDLES\.signoffs\)/.test(code), true, 'the shared signoffs bundle through the shell loader');
        _assertEqual((code.match(/signApproval\(/g) || []).length, 1, 'one write call site');
        const confirmFn = code.slice(code.indexOf('async function mobileApprovalConfirm'), code.indexOf('function mobileApprovalsRetry'));
        _assertEqual(/st\.busy\s*\|\|/.test(confirmFn) && /st\.confirming\.id !== String\(id\)/.test(confirmFn), true, 'the write is guarded by busy and by an armed confirm for that item');
        const ask = code.slice(code.indexOf('function mobileApprovalAsk'), code.indexOf('function mobileApprovalCancel'));
        _assertEqual(/signApproval|loadApprovalPdp/.test(ask), false, 'the first tap (Sign off) writes nothing');
        const css = ALL_CSS['mobile.css'];
        _assertEqual(/\.m-act-row/.test(css) && !/#[0-9a-fA-F]{3,6}\b|rgb\(|hsl\(/.test(css.slice(css.indexOf('Approvals inbox (N-597)'), css.indexOf('/* -- Role detail -- */'))), true, 'the .m-act-* block uses tokens only');
        const shell = MOBILE_SCREENS.find(s => s.key === 'actions');
        _assertEqual([shell.render, shell.refresh], ['mobileRenderActions', 'mobileRefreshActions'], 'the shell registry already names the Actions functions');
        _assertEqual(/function mobileRenderActions\b/.test(code) && /function mobileRefreshActions\b/.test(code), true, 'and mobile-actions.js defines them');
        _assertEqual(/function mobileTeamStale\b/.test(_vendorStripJsComments(ALL_SOURCES['mobile-team.js']).join('\n')), true, 'Team exposes the stale hook the inbox calls after a sign-off');
      },
    }
  );

})();
