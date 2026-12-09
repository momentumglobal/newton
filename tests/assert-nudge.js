// tests/assert-nudge.js — N-598: Director Mobile nudge templates (js/nudge-config.js, js/nudge-logic.js, js/api-nudge.js, js/mobile-nudge.js).
// Hand-built Team rows in the shape teamModel returns, run through the real activityReminderPlan and activityReminderWeekLabel. Loads AFTER
// tests/assert-approvals.js and pushes this domain's entries into ASSERTIONS. The source scans need filesystem access (node tests/run.js only).

(function () {
  const FULL = { firstName: 'Tom', senderFirstName: 'Chris', missingRoleCount: '2', weekNumber: '50', weekEnding: '13 Dec', openRoleCount: '6', flaggedRoleCount: '2', pdpStatus: 'PDP due', onboardingProgress: '5 of 12 steps' };
  const ALL_TOKENS = Object.keys(FULL).map(k => '{' + k + '}').join(' ');
  const TP_ROW = () => ({ name: 'Tom TP', email: 'Tom@x.com', group: 'tp', roles: { state: 'ok', health: { total: 6, flagged: 2 } }, pdp: { state: 'ok', attention: 'due' }, onboarding: { state: 'ok', done: 5, total: 12 } });
  const roles = [{ id: 1, Stage: 'Sourcing', TalentPartner: 'tom@x.com' }, { id: 2, Stage: 'Final Interview', TalentPartner: 'tom@x.com' }, { id: 3, Stage: 'Offered', TalentPartner: 'tom@x.com' }];
  const plan = week => activityReminderPlan({ roles, weekRows: [], week });
  const src = f => (typeof ALL_SOURCES === 'undefined' ? null : ALL_SOURCES[f]);
  const code = f => _vendorStripJsComments(src(f)).join('\n');

  ASSERTIONS.push(
    {
      name: 'N-598 AC1/AC2 config — the list is restricted, projected, aliased and Admin-only; nine placeholders, each with a label and a sample, no repeats',
      fn: function () {
        _assertEqual(CONFIG.RESTRICTED_LISTS.includes('NudgeTemplates'), true, 'NudgeTemplates is in RESTRICTED_LISTS');
        _assertEqual(CONFIG.LIST_FIELDS.NudgeTemplates, ['Title', 'Body', 'IsActive'], 'projection');
        _assertEqual(CONFIG.ROLE_CAPABILITIES.nudgeTemplatesEdit, ['admin'], 'Admin only');
        _assertEqual(roleCan('admin', 'nudgeTemplatesEdit') && !roleCan('leadership', 'nudgeTemplatesEdit') && !roleCan('delivery_manager', 'nudgeTemplatesEdit'), true, 'roleCan agrees');
        _assertEqual(CONFIG.NUDGE.LIST, 'NudgeTemplates', 'list name is config');
        _assertEqual(CONFIG.NUDGE.PLACEHOLDERS.map(p => p.key), Object.keys(FULL), 'the nine tokens, in order');
        _assertEqual(CONFIG.NUDGE.PLACEHOLDERS.every(p => p.label && p.sample), true, 'label and sample on each');
        if (src('graph-client.js')) _assertEqual(/NudgeTemplates:\s*\{\}/.test(src('graph-client.js')), true, 'FIELD_ALIASES registers the list as {}');
      },
    },
    {
      name: 'N-598 AC3 nudgeTokens / nudgeValidate — tokens in order, unknown tokens named, limits, trimming, no tokens is fine',
      fn: function () {
        _assertEqual(nudgeTokens('Hi {firstName}, {firstName} {weekNumber} {} {1} { x } {Bad}'), ['firstName', 'firstName', 'weekNumber', 'Bad'], 'letters only, repeats kept');
        const ok = nudgeValidate({ name: '  Thanks  ', body: ALL_TOKENS });
        _assertEqual([ok.ok, ok.clean.name], [true, 'Thanks'], 'all nine accepted, name trimmed');
        _assertEqual(nudgeValidate({ name: 'A', body: 'No tokens at all.' }).ok, true, 'a body without tokens is valid');
        _assertEqual(Object.keys(nudgeValidate({ name: '', body: 'x' }).errors), ['name'], 'empty name');
        _assertEqual(Object.keys(nudgeValidate({ name: 'x', body: '   ' }).errors), ['body'], 'empty body');
        _assertEqual(Object.keys(nudgeValidate({ name: 'n'.repeat(61), body: 'x' }).errors), ['name'], 'name over 60');
        _assertEqual(nudgeValidate({ name: 'n'.repeat(60), body: 'b'.repeat(600) }).ok, true, 'exactly at the limits is fine');
        _assertEqual(Object.keys(nudgeValidate({ name: 'x', body: 'b'.repeat(601) }).errors), ['body'], 'body over 600');
        const bad = nudgeValidate({ name: 'x', body: 'Hi {firstname} and {Nope}' });
        _assertEqual([bad.ok, /\{firstname\}/.test(bad.errors.body), /\{Nope\}/.test(bad.errors.body)], [false, true, true], 'unknown tokens are named, case-sensitive');
      },
    },
    {
      name: 'N-598 AC4 nudgeFill — fills every token (repeats too); a token with no value blocks the whole message under its own name',
      fn: function () {
        const r = nudgeFill(ALL_TOKENS + ' {firstName}', FULL);
        _assertEqual([r.text, r.blocked], ['Tom Chris 2 50 13 Dec 6 2 PDP due 5 of 12 steps Tom', []], 'complete context, exact text');
        const partial = Object.assign({}, FULL); delete partial.onboardingProgress; partial.pdpStatus = '';
        const b = nudgeFill('{pdpStatus} {onboardingProgress} {pdpStatus}', partial);
        _assertEqual([b.text, b.blocked], ['', ['pdpStatus', 'onboardingProgress']], 'missing and empty values block, once each, in order of first appearance');
        _assertEqual(nudgeFill('{missingRoleCount}', { missingRoleCount: '0' }).text, '0', 'a zero is a value');
        const u = nudgeFill('Hi {Nope}', FULL);
        _assertEqual([u.text, u.blocked], ['', ['Nope']], 'an unknown literal token is blocked under its own name');
        _assertEqual(nudgeFill('', FULL).text, '', 'empty body');
        _assertEqual(nudgeFill(ALL_TOKENS, nudgeSampleContext()).blocked, [], 'the sample context fills every placeholder');
      },
    },
    {
      name: 'N-598 AC5 nudgeWeek — Fri to Sun is this week, Mon to Thu is last week, across a year end',
      fn: function () {
        const cases = [['2026-12-07', '2026-12-06'], ['2026-12-08', '2026-12-06'], ['2026-12-09', '2026-12-06'], ['2026-12-10', '2026-12-06'],
          ['2026-12-11', '2026-12-13'], ['2026-12-12', '2026-12-13'], ['2026-12-13', '2026-12-13'], ['2026-12-14', '2026-12-13'],
          ['2026-12-31', '2026-12-27'], ['2027-01-01', '2027-01-03']];
        cases.forEach(([today, week]) => _assertEqual(nudgeWeek(today), week, today));
        _assertEqual([nudgeWeek('nonsense'), nudgeWeek('')], [null, null], 'a bad day is null');
      },
    },
    {
      name: 'N-598 AC6/AC7 nudgeContext — TP gets all nine; DM, no plan, no PDP row and an unread plan each block only their own tokens; 0 is a value; inputs untouched',
      fn: function () {
        const today = '2026-12-11';   // a Friday: week ending 2026-12-13, ISO week 50
        const args = { row: TP_ROW(), sender: { name: 'Chris Friend' }, missing: plan('2026-12-13'), today };
        const before = JSON.stringify(args);
        _assertEqual(nudgeContext(args), FULL, 'TP row: all nine values (two roles in an active stage, one Offered ignored)');
        _assertEqual(JSON.stringify(args), before, 'inputs are not mutated');
        _assertEqual(nudgeContext(Object.assign({}, args, { today: '2026-12-09' })).weekEnding, '6 Dec', 'Wednesday refers to the week before');
        const dm = nudgeContext(Object.assign({}, args, { row: Object.assign(TP_ROW(), { group: 'dm', name: 'Dana DM' }) }));
        _assertEqual(['missingRoleCount' in dm, dm.firstName, dm.openRoleCount], [false, 'Dana', '6'], 'a DM has no missing-activity count');
        _assertEqual('onboardingProgress' in nudgeContext(Object.assign({}, args, { row: Object.assign(TP_ROW(), { onboarding: { state: 'none' } }) })), false, 'no onboarding plan');
        _assertEqual('pdpStatus' in nudgeContext(Object.assign({}, args, { row: Object.assign(TP_ROW(), { pdp: { state: 'none' } }) })), false, 'PDP slot none');
        _assertEqual('openRoleCount' in nudgeContext(Object.assign({}, args, { row: Object.assign(TP_ROW(), { roles: { state: 'unavailable' } }) })), false, 'roles unavailable');
        _assertEqual('missingRoleCount' in nudgeContext(Object.assign({}, args, { missing: null })), false, 'activity could not be read: blocked, not zero');
        const none = nudgeContext(Object.assign({}, args, { missing: activityReminderPlan({ roles: [], weekRows: [], week: '2026-12-13' }) }));
        _assertEqual(none.missingRoleCount, '0', 'no missing roles is a value, 0');
        const blocked = nudgeFill('{missingRoleCount}', nudgeContext(Object.assign({}, args, { row: Object.assign(TP_ROW(), { group: 'dm' }) })));
        _assertEqual(blocked.blocked, ['missingRoleCount'], 'and nudgeFill blocks the template for that person');
        if (src('nudge-logic.js')) _assertEqual(/getItems|fetch\(|graphRequest|await /.test(code('nudge-logic.js')), false, 'nudge-logic.js makes no call');
      },
    },
    {
      name: 'N-598 nudgeOrder — by name, locale compare; activeFirst lists the active ones first; input untouched',
      fn: function () {
        const t = [{ id: '3', name: 'b', active: true }, { id: '1', name: 'a', active: false }, { id: '2', name: 'C', active: true }];
        _assertEqual(nudgeOrder(t).map(x => x.id), ['1', '3', '2'], 'by name');
        _assertEqual(nudgeOrder(t, { activeFirst: true }).map(x => x.id), ['3', '2', '1'], 'active first, then by name');
        _assertEqual(t.map(x => x.id), ['3', '1', '2'], 'not mutated');
      },
    },
    {
      name: 'N-598 AC8/AC9 api-nudge — reads sorted with strict booleans and an Admin 403 throws; saves are Admin only (ghost included), write IsActive, and write nothing when invalid',
      fn: function () {
        if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
        const log = { get: [], create: [], update: [], inval: [] };
        let rows = [], denied = false, role = 'admin', email = 'chris@x.com';
        const stubs = {
          getItems: async (l, f, s) => { log.get.push([l, f, s]); return rows; },
          wasListDenied: () => denied,
          createItem: async (l, f) => { log.create.push([l, f]); return { id: 77 }; },
          updateItem: async (l, i, f) => { log.update.push([l, i, f]); },
          _cacheInvalidate: l => log.inval.push(l),
          _ensureGhostGate: async () => {},
          getCurrentUser: () => ({ email }),
          getEffectiveRole: async () => role,
        };
        const names = Object.keys(stubs);
        const api = new Function(...names, 'roleCan', 'nudgeOrder', 'nudgeValidate', 'CONFIG', src('api-nudge.js') + '\nreturn { getNudgeTemplates, saveNudgeTemplate };')(
          ...names.map(n => stubs[n]), roleCan, nudgeOrder, nudgeValidate, CONFIG);
        const run = async () => {
          rows = [{ id: 2, Title: 'b', Body: 'x', IsActive: true }, { id: 1, Title: 'A', Body: 'y', IsActive: false }, { id: 3, Title: 'c', Body: 'z' }];
          const list = await api.getNudgeTemplates();
          denied = true;
          let denial = '';
          try { await api.getNudgeTemplates(); } catch (e) { denial = e.message; }
          denied = false;
          const made = await api.saveNudgeTemplate({ name: ' New ', body: 'Hi {firstName}', active: true });
          const upd = await api.saveNudgeTemplate({ id: 5, name: 'Edit', body: 'Hi', active: false });
          const undef = await api.saveNudgeTemplate({ id: 6, name: 'Edit', body: 'Hi' });
          const writes = log.create.length + log.update.length;
          const refusals = [];
          for (const bad of [{ name: '', body: 'x' }, { name: 'x', body: 'Hi {Nope}' }]) { try { await api.saveNudgeTemplate(bad); } catch (e) { refusals.push(e.message); } }
          role = 'leadership';
          let notAdmin = '';
          try { await api.saveNudgeTemplate({ name: 'x', body: 'y', active: true }); } catch (e) { notAdmin = e.message; }
          role = 'admin'; email = '';
          let signedOut = '';
          try { await api.saveNudgeTemplate({ name: 'x', body: 'y', active: true }); } catch (e) { signedOut = e.message; }
          return { list, denial, made, upd, undef, writes, refusals, notAdmin, signedOut };
        };
        return run().then(r => {
          _assertEqual(r.list.map(t => [t.id, t.name, t.active]), [['1', 'A', false], ['2', 'b', true], ['3', 'c', false]], 'sorted by name, inactive kept, a missing IsActive is false (never on)');
          _assertEqual(log.get[0], ['NudgeTemplates', '', 'Id,Title,Body,IsActive'], 'one read of the projected columns');
          _assertEqual(r.denial, CONFIG.NUDGE.TEXT.denied, 'an Admin 403 is an error, not an empty list');
          _assertEqual(log.create[0], ['NudgeTemplates', { Title: 'New', Body: 'Hi {firstName}', IsActive: true }], 'create writes the trimmed name and IsActive');
          _assertEqual([log.update[0], log.update[1][2].IsActive], [['NudgeTemplates', 5, { Title: 'Edit', Body: 'Hi', IsActive: false }], false], 'update writes all three columns; a missing active is written as false');
          _assertEqual([r.made.id, r.made.active, r.upd.id], ['77', true, '5'], 'returns the saved row');
          _assertEqual(log.inval.length, 3, 'every successful write drops the list cache');
          _assertEqual(r.refusals.length, 2, 'an invalid template is refused');
          _assertEqual(log.create.length + log.update.length, r.writes + 0, 'and the refusals, the non-admin and the signed-out call wrote nothing');
          _assertEqual([r.notAdmin, r.signedOut], [CONFIG.NUDGE.TEXT.notAllowed, CONFIG.NUDGE.TEXT.signIn], 'non-Admin (the ghost role decides) and signed-out are refused before any write');
          const c = code('api-nudge.js');
          _assertEqual(/deleteItem/.test(c), false, 'no delete path');
          _assertEqual(/_ensureGhostGate\(\)/.test(c) && /getEffectiveRole\(email\)/.test(c) && /roleCan\(role, 'nudgeTemplatesEdit'\)/.test(c), true, 'role resolved under Ghost Mode, then roleCan');
        });
      },
    },
    {
      name: 'N-598 AC10-AC15 screen source — section after Approvals with its own read, no delete or Graph call in the DOM file, no hex or inline limits, actions registered, no send path',
      fn: function () {
        if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
        const ui = code('mobile-nudge.js'), act = code('mobile-actions.js');
        _assertEqual(/createItem|updateItem|deleteItem|getItems|graphRequest/.test(ui), false, 'the screen reaches Graph only through api-nudge.js');
        _assertEqual(/#[0-9a-fA-F]{3,8}\b/.test(ui + code('nudge-logic.js') + code('api-nudge.js')), false, 'no hex colour');
        _assertEqual(/(^|[^\w.])(60|600)(?![\w])/.test(ui + code('nudge-logic.js') + code('api-nudge.js')), false, 'the limits are CONFIG.NUDGE.LIMITS only');
        _assertEqual(/Delete|delete/.test(ui.replace(/mobileNudge[A-Za-z]*/g, '')), false, 'no delete control');
        _assertEqual(/Teams|sendChat|ChatMessage|Chat\.Create/.test(ui + code('api-nudge.js') + code('nudge-logic.js')), false, 'no send path (N-599)');
        _assertEqual(act.indexOf("key: 'approvals'") < act.indexOf("key: 'nudgeTemplates'") && act.indexOf("key: 'nudgeTemplates'") > 0, true, 'the section follows Approvals');
        _assertEqual(/_mActListFail\(wrap\)/.test(act) && /mobileNudgeKick\(\)/.test(act), true, 'an Approvals failure still draws the templates section and starts its read');
        const m = ui.match(/registerActions\(\{([^}]*)\}\)/);
        const names = m ? m[1].split(',').map(s => s.trim()).filter(Boolean) : [];
        _assertEqual(names.length, 11, 'eleven registered actions');
        names.forEach(n => _assertEqual(new RegExp('function ' + n + '\\(').test(ui), true, n + ' is declared'));
      },
    }
  );
})();
