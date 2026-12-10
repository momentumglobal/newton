// tests/assert-nudge.js — N-598 / N-599: Director Mobile nudge templates and the Teams send (js/nudge-config.js, js/nudge-logic.js, js/nudge-auth.js,
// js/api-nudge.js, js/mobile-nudge.js, js/mobile-nudge-send.js). The N-599 send is tested with a stubbed Graph, fetch and token.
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
        _assertEqual(/Teams|sendChat|ChatMessage|Chat\.Create/.test(ui), false, 'the template screen has no send path (sending is mobile-nudge-send.js, N-599)');
        _assertEqual(act.indexOf("key: 'approvals'") < act.indexOf("key: 'nudgeTemplates'") && act.indexOf("key: 'nudgeTemplates'") > 0, true, 'the section follows Approvals');
        _assertEqual(/_mActListFail\(wrap\)/.test(act) && /mobileNudgeKick\(\)/.test(act), true, 'an Approvals failure still draws the templates section and starts its read');
        const m = ui.match(/registerActions\(\{([^}]*)\}\)/);
        const names = m ? m[1].split(',').map(s => s.trim()).filter(Boolean) : [];
        _assertEqual(names.length, 11, 'eleven registered actions');
        names.forEach(n => _assertEqual(new RegExp('function ' + n + '\\(').test(ui), true, n + ' is declared'));
      },
    },
    {
      name: 'N-599 AC1/AC2 config — NudgeLog restricted, projected, aliased; nudgeSend Admin only; exactly the two chat scopes, and only nudge-config.js names them; Newton loginRequest unchanged',
      fn: function () {
        _assertEqual(CONFIG.RESTRICTED_LISTS.includes('NudgeLog') && CONFIG.RESTRICTED_LISTS.length, 19, 'NudgeLog is restricted (nineteen lists)');
        _assertEqual(CONFIG.LIST_FIELDS.NudgeLog, ['Title', 'RecipientEmail', 'TemplateId', 'TemplateName', 'SentDay', 'SentAt', 'SentBy', 'Message', 'Status', 'Detail'], 'the ten columns');
        _assertEqual(CONFIG.ROLE_CAPABILITIES.nudgeSend, ['admin'], 'Admin only');
        _assertEqual(roleCan('admin', 'nudgeSend') && !roleCan('leadership', 'nudgeSend') && !roleCan('delivery_manager', 'nudgeSend'), true, 'roleCan agrees');
        _assertEqual([CONFIG.NUDGE.LOG_LIST, CONFIG.NUDGE.SEND.SCOPES], ['NudgeLog', ['Chat.Create', 'ChatMessage.Send']], 'list name and scopes are config');
        _assertEqual(CONFIG.NUDGE.GUARD_STATUSES, ['sending', 'sent', 'unknown'], 'sending and unknown count for the guard, failed does not');
        if (typeof ALL_SOURCES === 'undefined') return;
        _assertEqual(/NudgeLog:\s*\{\}/.test(src('graph-client.js')), true, 'FIELD_ALIASES registers the list as {}');
        const names = Object.keys(ALL_SOURCES).filter(f => /Chat\.Create|ChatMessage\.Send|Chat\.ReadWrite/.test(ALL_SOURCES[f]));
        _assertEqual(names, ['nudge-config.js'], 'no other js file names a chat scope');
        _assertEqual(/scopes:\s*\['User\.Read', 'Sites\.Selected', 'Files\.ReadWrite'\]/.test(src('auth.js')) && !/Chat/.test(src('auth.js')), true, 'auth.js loginRequest is unchanged and has no chat scope');
        _assertEqual(CONFIG.NUDGE.SEND.CLIENT_ID, '93189f28-4f88-4f65-ad46-7e03fc3dbddd', 'the Nudge Sender client ID is the Newton Nudge Sender app (a public identifier, not a secret)');
      },
    },
    {
      name: 'N-599 AC3 nudgeHtml — escapes everything, lets only the exact <br> tags and newlines through as line breaks',
      fn: function () {
        _assertEqual(nudgeHtml('Hi A<br><br>B <BR/> C<br />D\nE'), 'Hi A<br><br>B <br> C<br>D<br>E', '<br> in any of its three forms and a newline are line breaks');
        _assertEqual(nudgeHtml('<script>x</script> & "q" \'s\''), '&lt;script&gt;x&lt;/script&gt; &amp; &quot;q&quot; &#39;s&#39;', 'script and punctuation are escaped');
        _assertEqual(nudgeHtml('A<b>bold</b> <br class="x"> <img src=x onerror=y>'), 'A&lt;b&gt;bold&lt;/b&gt; &lt;br class=&quot;x&quot;&gt; &lt;img src=x onerror=y&gt;', 'a name like A<b>, a br with attributes and an img stay text');
        _assertEqual(nudgeHtml(''), '', 'empty');
      },
    },
    {
      name: 'N-599 AC4 nudgeGuard — same person + template + day with a sending / sent / unknown row blocks and names the latest time; failed, another template, person or day, and a blank email do not',
      fn: function () {
        const day = '2026-12-10', row = (o) => Object.assign({ email: 'tom@x.com', templateId: '5', day, at: '2026-12-10T09:12:00.000Z', status: 'sent' }, o);
        const g = (log, o) => nudgeGuard(Object.assign({ log, email: 'Tom@X.com', templateId: '5', today: day }, o));
        _assertEqual(g([row()]), { blocked: true, at: '2026-12-10T09:12:00.000Z' }, 'sent blocks, case-insensitive email');
        _assertEqual(g([row({ status: 'sending' })]).blocked && g([row({ status: 'unknown' })]).blocked, true, 'sending and unknown block');
        _assertEqual(g([row({ status: 'failed' })]).blocked, false, 'failed allows an immediate retry');
        _assertEqual(g([row({ templateId: '6' })]).blocked || g([row({ email: 'sue@x.com' })]).blocked || g([row({ day: '2026-12-09' })]).blocked, false, 'another template, person or day');
        _assertEqual(g([row({ at: '2026-12-10T08:00:00.000Z' }), row()]).at, '2026-12-10T09:12:00.000Z', 'the latest blocking time');
        _assertEqual([g([row()], { email: '' }).blocked, nudgeGuard().blocked], [false, false], 'a blank email or no input never blocks');
      },
    },
    {
      name: 'N-599 AC5/AC6 nudgePickList + payloads + log row — active templates filled or blocked with labels; the two Graph bodies; the log row columns and truncation',
      fn: function () {
        const templates = [{ id: '1', name: 'B weekly', body: 'Hi {firstName} {missingRoleCount}', active: true }, { id: '2', name: 'A thanks', body: 'Thanks {firstName}', active: true }, { id: '3', name: 'Off', body: 'x', active: false }];
        const dm = nudgeContext({ row: Object.assign(TP_ROW(), { group: 'dm', name: 'Dana DM' }), sender: { name: 'Chris Friend' }, missing: plan('2026-12-13'), today: '2026-12-11' });
        const list = nudgePickList({ templates, ctx: dm });
        _assertEqual(list.map(t => t.id), ['2', '1'], 'active only, by name');
        _assertEqual([list[0].text, list[0].blocked, list[1].text, list[1].blocked, list[1].blockedLabels], ['Thanks Dana', [], '', ['missingRoleCount'], ['Roles missing activity']], 'a DM cannot be sent the weekly-activity template, and the reason uses the chip label');
        _assertEqual(JSON.stringify(templates).includes('Thanks Dana'), false, 'inputs are not mutated');
        const chat = nudgeChatBody('chris@x.com', "o'neil@x.com");
        _assertEqual(chat.chatType, 'oneOnOne', 'one-to-one');
        _assertEqual(chat.members.map(m => [m['@odata.type'], m.roles, m['user@odata.bind']]), [
          ['#microsoft.graph.aadUserConversationMember', ['owner'], "https://graph.microsoft.com/v1.0/users('chris@x.com')"],
          ['#microsoft.graph.aadUserConversationMember', ['owner'], "https://graph.microsoft.com/v1.0/users('o''neil@x.com')"]], 'both members owner, UPN bind, a quote doubled');
        _assertEqual(nudgeMessageBody('<b>x</b>'), { body: { contentType: 'html', content: '<b>x</b>' } }, 'html message body');
        const f = nudgeLogFields({ email: ' Tom@X.com ', templateId: 5, templateName: 'T', day: '2026-12-10', at: 'AT', by: 'Chris@x.com', text: 'm'.repeat(1600), status: 'sending' });
        _assertEqual([f.Title, f.RecipientEmail, f.TemplateId, f.SentDay, f.SentBy, f.Status, f.Detail, f.Message.length, f.Message.slice(-1)], ['tom@x.com', 'tom@x.com', '5', '2026-12-10', 'chris@x.com', 'sending', '', CONFIG.NUDGE.LIMITS.MESSAGE, '…'], 'columns, lower-cased emails, the message cut with an ellipsis');
        _assertEqual(Object.keys(f).sort(), CONFIG.LIST_FIELDS.NudgeLog.slice().sort(), 'exactly the NudgeLog columns');
        _assertEqual(nudgeClock('2026-12-10T09:12:00.000Z'), '09:12', 'UK clock');
        _assertEqual(nudgeClock('2026-07-10T09:12:00.000Z'), '10:12', 'BST');
        _assertEqual(nudgeClock('nonsense'), '', 'bad instant');
      },
    },
    {
      name: 'N-599 AC8/AC9 nudgeFailure + nudgeIntentValid — status mapping, only a message that may have been delivered is unknown, no names in detail; the intent is fresh, known and Active only',
      fn: function () {
        const T = CONFIG.NUDGE.TEXT, F = (e, n) => nudgeFailure(e, n);
        _assertEqual(F({ stage: 'message', timedOut: true }), { status: 'unknown', text: T.unknownLine, detail: 'timeout' }, 'message timeout is unknown');
        _assertEqual(F({ stage: 'message', networkError: true }).status, 'unknown', 'message connection lost is unknown');
        _assertEqual([F({ stage: 'chat', timedOut: true }).status, F({ stage: 'chat', networkError: true }).status], ['failed', 'failed'], 'a chat call that got no answer sent nothing');
        _assertEqual(F({ stage: 'chat', status: 404, code: 'NotFound' }, 'Tom'), { status: 'failed', text: T.failNoUser.replace('{name}', 'Tom'), detail: '404 NotFound' }, 'chat 404 names the person in the sentence only');
        _assertEqual(F({ stage: 'chat', status: 400, code: 'BadRequest' }, 'Tom').text.includes('Tom'), true, 'chat 400 too');
        _assertEqual([F({ stage: 'message', status: 404 }).text, F({ stage: 'message', status: 403 }).text, F({ stage: 'message', status: 401 }).text, F({ stage: 'message', status: 429 }).text, F({ stage: 'chat', status: 503 }).text, F({ stage: 'chat', status: 418 }).text],
          [T.failGeneric, T.failRefused, T.failNoConnect, T.failBusy, T.failBusy, T.failGeneric], '404 on a message, 403, 401, 429, 5xx, other');
        _assertEqual(/Tom/.test(F({ stage: 'chat', status: 404, code: 'x' }, 'Tom').detail), false, 'detail never holds a name');
        const now = 1000000000000, ok = { personId: '7', templateId: '3', at: now - 60000 };
        const roster = [{ personId: '7' }], tpls = [{ id: '3', active: true }];
        _assertEqual(nudgeIntentValid(ok, roster, tpls, now), true, 'fresh, known, Active');
        _assertEqual([nudgeIntentValid(Object.assign({}, ok, { at: now - 11 * 60000 }), roster, tpls, now), nudgeIntentValid(Object.assign({}, ok, { at: now + 5000 }), roster, tpls, now),
          nudgeIntentValid(ok, [{ personId: '8' }], tpls, now), nudgeIntentValid(ok, roster, [{ id: '3', active: false }], now), nudgeIntentValid(ok, roster, [{ id: '4', active: true }], now),
          nudgeIntentValid(null, roster, tpls, now), nudgeIntentValid({ personId: 7, templateId: '3', at: now }, roster, tpls, now)], [false, false, false, false, false, false, false],
          'stale, from the future, unknown person, inactive or unknown template, no intent, wrong types');
        _assertEqual(nudgeIntentValid(Object.assign({}, ok, { at: now - 10 * 60000 }), roster, tpls, now), true, 'exactly ten minutes old is still fine');
      },
    },
    {
      name: 'N-599 AC7/AC8 api-nudge.js source — no delete path, no retry loop, one fetch call site, the token header only in the chat helper, nothing sensitive logged, gates in order (the behaviour is in tests/nudge-send-check.js)',
      fn: function () {
        if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
        const c = code('api-nudge.js');
        _assertEqual(/deleteItem/.test(c), false, 'no delete path');
        const post = c.slice(c.indexOf('async function _nudgeGraphPost'), c.indexOf('function _nudgeRefused')).replace(/GRAPH_RETRY\.timeoutMs/g, 'TIMEOUT');
        _assertEqual(/retry|attempt|\bwhile\s*\(|\bfor\s*\(/i.test(post), false, 'the chat calls have no retry loop (only the timeout setting is read from GRAPH_RETRY)');
        _assertEqual(/retry|attempt/i.test(c.slice(c.indexOf('async function sendNudge'))), false, 'sendNudge has no retry either');
        _assertEqual((c.match(/\bfetch\(/g) || []).length, 1, 'one fetch call site, in _nudgeGraphPost');
        _assertEqual(c.indexOf('Bearer') > c.indexOf('async function _nudgeGraphPost'), true, 'the token header is only built in the chat helper');
        _assertEqual(/console\.(log|warn|error)\([^)]*(token|Token|body)/.test(c), false, 'a token or a message body is never logged');
        _assertEqual(c.indexOf('_ensureGhostGate()') < c.indexOf("roleCan(role, 'nudgeSend')") && /getGhostUser\(\)/.test(c), true, 'Ghost Mode is refused before the role gate');
        const sn = c.slice(c.indexOf('async function sendNudge'));
        _assertEqual(sn.indexOf('getNudgeLog(') < sn.indexOf('createItem(') && sn.indexOf('createItem(') < sn.indexOf('nudgeAuthToken(') && sn.indexOf('nudgeAuthToken(') < sn.indexOf('_nudgeGraphPost('), true, 'in sendNudge: log read, then the sending row, then the token, then Graph');
      },
    },
    {
      name: 'N-599 AC10 nudge-auth source — only auth.js and nudge-auth.js build an MSAL instance or handle a redirect; sign-out clears sessionStorage; no localStorage (the behaviour is in tests/nudge-send-check.js)',
      fn: function () {
        if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
        const all = Object.keys(ALL_SOURCES);
        _assertEqual(all.filter(f => /new msal\.PublicClientApplication/.test(ALL_SOURCES[f])).sort(), ['auth.js', 'nudge-auth.js'], 'only auth.js and nudge-auth.js build an MSAL instance');
        _assertEqual(all.filter(f => /handleRedirectPromise/.test(code(f))).sort(), ['auth.js', 'nudge-auth.js'], 'handleRedirectPromise only in those two (nudge-return.js calls nudgeAuthReturn)');
        _assertEqual(/sessionStorage\.clear\(\)/.test(code('auth.js')) && /sessionStorage\.clear\(\)/.test(code('mobile-app.js')), true, 'both sign-out paths clear sessionStorage, where the Nudge Sender cache and the intent live');
        _assertEqual(/localStorage/.test(code('nudge-auth.js') + code('mobile-nudge-send.js')), false, 'nothing here uses localStorage');
        _assertEqual(/acquireTokenRedirect/.test(code('nudge-auth.js').slice(0, code('nudge-auth.js').indexOf('async function nudgeAuthConnect'))), false, 'no redirect is started before nudgeAuthConnect');
      },
    },
    {
      name: 'N-599 AC9-AC15 screen + wiring source — Send a nudge above templates, Nudge button on Team, resume hook, intent holds ids only, actions registered, no Graph in the DOM file, no hex, page and script order',
      fn: function () {
        if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
        const ui = code('mobile-nudge-send.js'), act = code('mobile-actions.js');
        _assertEqual(/createItem|updateItem|deleteItem|getItems|graphRequest|\bfetch\(|Bearer|getToken/.test(ui), false, 'the screen reaches Teams and SharePoint only through api-nudge.js and nudge-auth.js');
        _assertEqual(/#[0-9a-fA-F]{3,8}\b/.test(ui + code('nudge-auth.js')), false, 'no hex colour');
        const m = ui.match(/registerActions\(\{([^}]*)\}\)/);
        const names = m ? m[1].split(',').map(x => x.trim()).filter(Boolean) : [];
        _assertEqual(names.length, 7, 'seven registered actions');
        names.forEach(n => _assertEqual(new RegExp('function ' + n + '\\(').test(ui), true, n + ' is declared'));
        const other = ((code('mobile-nudge.js').match(/registerActions\(\{([^}]*)\}\)/) || [])[1] || '').split(',').map(x => x.trim());
        _assertEqual(names.filter(n => other.includes(n)), [], 'no action name is registered by both nudge files');
        _assertEqual(act.indexOf("key: 'approvals'") < act.indexOf("key: 'nudgeSend'") && act.indexOf("key: 'nudgeSend'") < act.indexOf("key: 'nudgeTemplates'"), true, 'Approvals, then Send a nudge, then Nudge templates');
        _assertEqual(/_mActListError\(\) \+ mobileNudgeSendSectionHtml\(\) \+ mobileNudgeSectionHtml\(\)/.test(act), true, 'an Approvals failure still shows both nudge sections');
        _assertEqual(/act\('mobileNudgeStart', d\.personId\)/.test(code('mobile-team.js')), true, 'the Nudge button on a Team person');
        _assertEqual(/typeof mobileNudgeResume === 'function'\) mobileNudgeResume\(\)/.test(code('mobile-app.js')), true, 'the resume hook after sign-in');
        _assertEqual(/JSON\.stringify\(\{ personId: v\.personId, templateId: v\.templateId, at: Date\.now\(\) \}\)/.test(ui), true, 'the saved intent is person id, template id and a time only');
        _assertEqual(/mobileNav\('actions'\);\s*mobileOpenDetail/.test(ui) && !/sendNudge\(/.test(ui.slice(ui.indexOf('async function mobileNudgeResume'))), true, 'resume opens the preview and never sends');
        _assertEqual((ui.match(/sendNudge\(/g) || []).length, 1, 'one send call site');
        _assertEqual(/nudgeHtml\(t\.text\)/.test(ui) && /expectText: v\.text/.test(ui), true, 'the preview shows nudgeHtml of the text that sendNudge is then asked to match');
        _assertEqual(/nudgeHtml\(/.test(code('mobile-nudge.js')), true, 'the editor preview shows the message as Teams will');
        const shell = ALL_HTML['mobile.html'];
        _assertEqual(typeof shell, 'string', 'mobile.html is read (this check must not pass by skipping)');
        const order = [...shell.matchAll(/<script src="js\/([\w.-]+)"/g)].map(x => x[1]);
        const at = f => order.indexOf(f);
        _assertEqual([at('nudge-logic.js') < at('nudge-auth.js'), at('nudge-auth.js') < at('api-nudge.js'), at('mobile-team.js') < at('mobile-nudge-send.js'), at('mobile-nudge.js') < at('mobile-nudge-send.js'), at('mobile-nudge-send.js') < at('mobile-actions.js')], [true, true, true, true, true], 'mobile.html script order');
        _assertEqual([at('config.js') < at('activity-reminder-config.js'), at('activity-reminder-config.js') < at('activity-reminder.js'), at('activity-reminder.js') < at('nudge-config.js'), at('activity-reminder.js') > -1], [true, true, true, true], 'the Activity Reminder rules the nudge reuses load on mobile.html, before the nudge files');
        const ret = ALL_HTML['nudge-return.html'];
        _assertEqual(typeof ret, 'string', 'nudge-return.html is read');
        _assertEqual([...ret.matchAll(/<script src="js\/([\w./-]+)"/g)].map(x => x[1]), ['diag-buffer.js', 'frame-guard.js', 'vendor/msal-browser-5.24.0.min.js', 'config.js', 'nudge-config.js', 'nudge-auth.js', 'nudge-return.js'], 'nudge-return.html loads only the sign-in files');
        _assertEqual(/<script(?![^>]*\bsrc=)/.test(ret), false, 'nudge-return.html has no inline script');
      },
    },
    {
      name: 'N-599 fix: every function the nudge files call from another js file is loaded on mobile.html (a script missing from the shell is invisible to the one-sandbox suite)',
      fn: function () {
        if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
        const NUDGE_FILES = ['nudge-logic.js', 'api-nudge.js', 'nudge-auth.js', 'mobile-nudge.js', 'mobile-nudge-send.js'];
        const defs = {};   // top-level function name -> the js files that declare it
        Object.keys(ALL_SOURCES).forEach(f => {
          for (const m of code(f).matchAll(/^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/gm)) (defs[m[1]] = defs[m[1]] || []).push(f);
        });
        const unloaded = (html) => {
          const loaded = new Set([...html.matchAll(/<script src="js\/([\w.-]+)"/g)].map(m => m[1]));
          const out = [];
          NUDGE_FILES.forEach(f => {
            const called = new Set([...code(f).matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)\s*\(/g)].map(m => m[1]));
            called.forEach(n => {
              const where = (defs[n] || []).filter(d => d !== f);
              if (where.length && !(defs[n] || []).includes(f) && !where.some(d => loaded.has(d))) out.push(f + ' calls ' + n + ' (' + where[0] + ')');
            });
          });
          return out.sort();
        };
        _assertEqual(unloaded(ALL_HTML['mobile.html']), [], 'every cross-file function the nudge files call is defined in a file mobile.html loads');
        const noAr = ALL_HTML['mobile.html'].replace(/\s*<script src="js\/activity-reminder(-config)?\.js"[^>]*><\/script>/g, '');
        _assertEqual(noAr === ALL_HTML['mobile.html'], false, 'control: the mutation changed mobile.html');
        const hit = unloaded(noAr);
        _assertEqual(hit.some(x => /activityReminderPlan/.test(x)) && hit.some(x => /activityReminderWeekLabel/.test(x)), true, 'control: without the Activity Reminder scripts the scan names activityReminderPlan and activityReminderWeekLabel');
      },
    }
  );
})();
