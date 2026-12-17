// js/briefing-logic.js — Director Mobile Today briefing: the rules (N-593 / MOB-3)
// Pure: no DOM, no Graph, no storage, declarations only. The screen (mobile-today.js) and the N-600 digest worker both call
// buildBriefing(), so every rule lives here once. Nothing in this file is a metric, filter or row rule of its own: each line
// calls the function that already owns it (sla-engine.js, analytics.js, headcount.js, bizgoals-track.js, people-logic.js,
// utils.js) and only counts, dates and words the result. Copy, orders and thresholds are CONFIG.BRIEFING (briefing-config.js).
// Needs, at call time: config.js, briefing-config.js, utils.js, headcount.js, analytics.js, sla-targets.js, sla-engine.js,
// bizgoals-config.js, bizgoals-data.js, bizgoals-track.js, people-logic.js.
//
// Input slots (buildBriefing). undefined = not loaded yet (a pending line), null = the read failed (an unavailable line):
// a failed read is never drawn as zero (N-138).
//   today      'YYYY-MM-DD' (passed in: the worker passes the London day)
//   baseline   { instant, day, kind } from briefingNextVisit()
//   core       { projects, roles, activity, placements, headcount, slaRows, stageRows, rejectedOffers } (getSlaRollupInputs)
//              rejectedOffers null = that one read failed: offers still show, rejections read "unavailable"
//   people     People rows        goals, actions   BusinessGoals / BusinessActions rows
//   signoffs   { pdp: [{ personName }], onboarding: [{ personName }] }, each half null when its read failed
//   topN       names listed on a line before "+N more" (optional; default CONFIG.BRIEFING.TOP_N; the N-613 digest passes its own)
//   health     false = not offered | undefined = not run | { state: 'running' } | { state: 'failed' } | { state: 'done', flags }
// A line with nothing to report is not drawn: its label goes into `clear`.

function _briefingText(tpl, vars) {
  return String(tpl == null ? '' : tpl).replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] != null ? String(vars[k]) : ''));
}

function _briefingDef(key) {
  return CONFIG.BRIEFING.LINES.find(l => l.key === key);
}

// A Date at noon UTC for a 'YYYY-MM-DD' day: the legacy engines take a Date, and noon keeps localDayISO on the same day in any timezone.
function briefingDateOf(day) {
  const d = utcDateOnly(day);
  if (!d) return null;
  d.setUTCHours(12);
  return d;
}

// The local calendar day of an instant (ms). The one place a Date is built from a number.
function briefingDayOf(ms) {
  return localDayISO(new Date(ms));
}

// Up to TOP_N names (or `topN` when the caller passes one: the N-613 digest lists more than the phone), then " +N more".
function briefingNames(names, topN) {
  const cfg = CONFIG.BRIEFING;
  const max = Number.isInteger(topN) && topN > 0 ? topN : cfg.TOP_N;
  const list = (names || []).filter(n => n);
  const shown = list.slice(0, max).join(', ');
  return list.length > max ? shown + _briefingText(cfg.NAMES_MORE, { n: list.length - max }) : shown;
}

function _briefingBase(key, extra) {
  const def = _briefingDef(key);
  return Object.assign({
    key, group: def.group, tab: def.tab, label: def.label, severity: def.severity,
    state: 'ok', text: '', count: 0, newCount: 0, caption: def.caption || '', focus: def.focus || '', detail: { kind: def.detail.kind, ids: [] },
  }, extra || {});
}

// A line whose slot has not arrived (undefined) or failed (null); anything else is the caller's data.
function _briefingNotReady(key, slot) {
  if (slot === undefined) return _briefingBase(key, { state: 'pending', text: _briefingDef(key).label });
  if (slot === null) return _briefingBase(key, { state: 'unavailable', text: _briefingDef(key).label + ' ' + CONFIG.BRIEFING.TEXT.unavailable });
  return null;
}

function _briefingCounted(key, count, newCount, vars, names, ids, severity, topN) {
  const def = _briefingDef(key);
  const v = Object.assign({ n: count, new: newCount }, vars || {});
  let text = _briefingText(count === 1 ? def.one : def.many, v);
  if (count === 0 && newCount > 0) text = _briefingText(newCount === 1 ? def.zeroNewOne : def.zeroNew, v);
  else if (newCount > 0 && def.newTail) text += _briefingText(def.newTail, v);
  if (def.names && names && names.length) text += ': ' + briefingNames(names, topN);
  const line = _briefingBase(key, { text, count, newCount });
  line.detail.ids = ids || [];
  if (severity) line.severity = severity;
  return line;
}

// ── The visit rule (baseline) ───────────────────────────────────────────
// stored = { baselineAt, baselineKind, seenAt, renderedAt } (ISO instants) or anything unusable. A visit starts on the first
// Today render after VISIT_GAP_MINUTES without one. The baseline of a new visit is the previous visit's start (seenAt) when it
// is usable and within MAX_DAYS, else FALLBACK_HOURS ago; inside a visit it is held, so a fold, a pull-to-refresh or a reload
// never moves it. -> { baseline: { instant, day, kind: 'visit' | 'fallback' }, next, newVisit }; `next` is what to store.
function briefingNextVisit({ stored, nowMs, cfg } = {}) {
  const c = cfg || CONFIG.BRIEFING.BASELINE;
  const ms = s => { const t = Date.parse(s); return Number.isFinite(t) ? t : null; };
  const st = stored && typeof stored === 'object' ? stored : {};
  const seen = ms(st.seenAt), rendered = ms(st.renderedAt), held = ms(st.baselineAt);
  const inVisit = rendered !== null && seen !== null && held !== null && rendered <= nowMs && nowMs - rendered < c.VISIT_GAP_MINUTES * 60000;
  const iso = t => new Date(t).toISOString();
  if (inVisit) {
    const kind = st.baselineKind === 'visit' ? 'visit' : 'fallback';
    return { baseline: { instant: iso(held), day: briefingDayOf(held), kind }, newVisit: false,
      next: { baselineAt: iso(held), baselineKind: kind, seenAt: iso(seen), renderedAt: iso(nowMs) } };
  }
  const usable = seen !== null && seen <= nowMs && nowMs - seen <= c.MAX_DAYS * 86400000;
  const baselineAt = usable ? seen : nowMs - c.FALLBACK_HOURS * 3600000;
  const kind = usable ? 'visit' : 'fallback';
  return { baseline: { instant: iso(baselineAt), day: briefingDayOf(baselineAt), kind }, newVisit: true,
    next: { baselineAt: iso(baselineAt), baselineKind: kind, seenAt: iso(nowMs), renderedAt: iso(nowMs) } };
}

// ── Lines ───────────────────────────────────────────────────────────────

// Sign-offs awaiting the viewer. Both halves are the per-person rows the PDP team and onboarding team models already decide
// (pdpTeamRows toSign; onbTeamModel canSign): a plan with two open sign-offs is one row there, so it counts once here.
// signoffs: false = not offered (N-600: the morning digest has no sign-offs line); the line is neither drawn nor listed as clear.
function briefingSignoffs({ signoffs, topN }) {
  if (signoffs === false) return null;
  const nr = _briefingNotReady('signoffs', signoffs);
  if (nr) return nr;
  if (signoffs.pdp === null || signoffs.onboarding === null) return _briefingNotReady('signoffs', null);
  const rows = (signoffs.pdp || []).concat(signoffs.onboarding || []);
  if (!rows.length) return null;
  return _briefingCounted('signoffs', rows.length, 0, null, rows.map(r => r.personName), rows.map(r => String(r.id == null ? '' : r.id)).filter(Boolean), undefined, topN);
}

// Open goals past TargetDate (the tracker's own count, current year) and open actions past DueDate (bizgoalsOverdueActions,
// the Command Centre tile's rule, any year). New = its due / target day is on or after the baseline day.
function briefingGoals({ goals, actions, today, baselineDay }) {
  // Either list failed -> unavailable; either not here yet -> pending (a failed read is never a zero, N-138).
  const nr = _briefingNotReady('actionsOverdue', goals === null || actions === null ? null : (goals === undefined || actions === undefined ? undefined : []));
  if (nr) return nr;
  const model = bizgoalsTrackerModel({ goals, actions: [], updates: [], candidates: [], year: Number(String(today).slice(0, 4)), today });
  const overdueGoals = [];
  const walk = nodes => (nodes || []).forEach(n => { if (n.overdue) overdueGoals.push(n.goal); walk(n.children); });
  walk(model.tree.concat(model.orphans));
  const overdueActions = bizgoalsOverdueActions(goals, actions, today);
  const days = overdueGoals.map(g => spDateIn(g.TargetDate)).concat(overdueActions.map(a => a.due));
  if (!days.length) return null;
  const fresh = days.filter(d => d && d >= baselineDay).length;
  return _briefingCounted('actionsOverdue', days.length, fresh, null, null,
    overdueGoals.map(g => 'g' + g.id).concat(overdueActions.map(a => 'a' + a.id)));
}

// Ongoing SLA breaches, and breaches that began since the baseline (inclusive: a same-day breach is never missed).
function briefingSla({ core, today, baselineDay, topN }) {
  const nr = _briefingNotReady('slaBreaches', core);
  if (nr) return nr;
  const results = slaProjectResults({ projects: core.projects, slaRows: core.slaRows, roles: core.roles, headcount: core.headcount,
    placements: core.placements, stageRows: core.stageRows, activity: core.activity, rejectedOffers: core.rejectedOffers,
    today: briefingDateOf(today) });
  let ongoing = 0, fresh = 0;
  const per = [];
  (core.projects || []).forEach(p => {
    const res = results[String(p.id)];
    if (!res) return;
    const bs = res.breaches || [];
    const on = bs.filter(b => b.ongoing).length;
    ongoing += on;
    fresh += bs.filter(b => b.breachDay && b.breachDay >= baselineDay).length;
    if (on) per.push({ id: String(p.id), name: p.CustomerName || ('Project ' + p.id), on });
  });
  if (!ongoing && !fresh) return null;
  per.sort((a, b) => (b.on - a.on) || a.name.localeCompare(b.name));
  return _briefingCounted('slaBreaches', ongoing, fresh, null, per.map(x => x.name), per.map(x => x.id), ongoing ? undefined : 'warn', topN);
}

// Open roles flagged now (stalled in stage, low conversion). A flag is a computed state, not an event, so there is no "new".
function briefingFlags({ core, today }) {
  const nr = _briefingNotReady('flaggedRoles', core);
  if (nr) return nr;
  const open = (core.roles || []).filter(r => isOpenPipelineStage(r.Stage));
  const openSince = oldestOpenHeadcountIndex(core.headcount || [], core.placements || []);
  const t = tallyRoleFlags(open, core.activity || [], groupStageHistoryByRole(core.stageRows || []), briefingDateOf(today), { openSince });
  if (!t.flagged) return null;
  return _briefingCounted('flaggedRoles', t.flagged, 0, { stuck: t.stuck, conversion: t.conversion });
}

// Offers accepted and offers rejected since the baseline day (blank dates are not counted). The whole line is "new".
function briefingMovement({ core, baselineDay }) {
  const nr = _briefingNotReady('offersRejections', core);
  if (nr) return nr;
  const since = rows => (rows || []).filter(r => r && r.__d && r.__d >= baselineDay).length;
  const offers = since((core.placements || []).map(p => ({ __d: spDateIn(p && p.OfferAcceptedDate) })));
  const rej = core.rejectedOffers === null ? null : since((core.rejectedOffers || []).map(r => ({ __d: r && r.RejectionDate ? spDateIn(r.RejectionDate) : null })));
  const P = CONFIG.BRIEFING.PARTS;
  const parts = [];
  if (offers) parts.push(_briefingText(offers === 1 ? P.offers.one : P.offers.many, { n: offers }));
  if (rej) parts.push(_briefingText(rej === 1 ? P.rejections.one : P.rejections.many, { n: rej }));
  if (rej === null) parts.push(P.rejections.unavailable);
  if (!parts.length) return null;
  return _briefingBase('offersRejections', { text: parts.join(' · '), count: offers + (rej || 0), newCount: offers + (rej || 0) });
}

// People starting in the calendar week of `today` (WEEK_STARTS_ON). The filter is peopleStartingBetween (people-logic.js).
function briefingWeek(today) {
  const back = (utcDateOnly(today).getUTCDay() - CONFIG.BRIEFING.WEEK_STARTS_ON + 7) % 7;
  const from = addDaysISO(today, -back);
  return { from, to: addDaysISO(from, 6) };
}

function briefingJoiners({ people, today, topN }) {
  const nr = _briefingNotReady('joiners', people);
  if (nr) return nr;
  const w = briefingWeek(today);
  const rows = peopleStartingBetween(people, w.from, w.to);
  if (!rows.length) return null;
  const dayName = r => CONFIG.BRIEFING.DAYS_SHORT[utcDateOnly(spDateIn(r.StartDate)).getUTCDay()];
  return _briefingCounted('joiners', rows.length, 0, null, rows.map(r => (r.EmployeeName || 'Unnamed') + ' (' + dayName(r) + ')'),
    rows.map(r => String(r.id)), undefined, topN);
}

// The Data Health line. Never part of "nothing to report": it is idle until the viewer asks.
function briefingHealth({ health }) {
  const T = CONFIG.BRIEFING.TEXT;
  if (health === false) return null;   // the caller does not offer the check (no bundle configured)
  if (!health) return _briefingBase('dataHealth', { state: 'idle', text: T.healthIdle });
  if (health.state === 'running') return _briefingBase('dataHealth', { state: 'running', text: T.healthRunning });
  if (health.state === 'failed') return _briefingBase('dataHealth', { state: 'failed', text: T.healthFailed, severity: 'danger' });
  const flags = health.flags || [];
  const by = s => flags.filter(f => f.severity === s).length;
  const red = by('red'), amber = by('amber'), info = by('info');
  const cap = health.caption ? { caption: health.caption } : {};   // the caller words the time ("Checked at 14:32"); no clock here
  if (!red && !amber && !info) return _briefingBase('dataHealth', Object.assign({ state: 'done', text: T.healthClear, severity: 'ok' }, cap));
  return _briefingBase('dataHealth', Object.assign({ state: 'done', count: red + amber + info,
    text: _briefingText(T.healthFlags, { red, amber, info }), severity: red ? 'danger' : (amber ? 'warn' : 'info') }, cap));
}

// ── The briefing ────────────────────────────────────────────────────────
// -> { asOf, baseline, groups: [{ key, label, lines }], clear: [label], counts: { needsYou, risk, movement } }
// counts carries numbers only, so the worker can log it on a public run; `lines` carries names and never goes to a log.
function buildBriefing(input) {
  const i = input || {};
  const today = i.today || localDayISO();
  const baselineDay = i.baseline && i.baseline.day ? i.baseline.day : today;
  const by = {
    signoffs:         () => briefingSignoffs({ signoffs: i.signoffs, topN: i.topN }),
    actionsOverdue:   () => briefingGoals({ goals: i.goals, actions: i.actions, today, baselineDay }),
    slaBreaches:      () => briefingSla({ core: i.core, today, baselineDay, topN: i.topN }),
    flaggedRoles:     () => briefingFlags({ core: i.core, today }),
    offersRejections: () => briefingMovement({ core: i.core, baselineDay }),
    joiners:          () => briefingJoiners({ people: i.people, today, topN: i.topN }),
    dataHealth:       () => briefingHealth({ health: i.health }),
  };
  const clear = [];
  const lines = CONFIG.BRIEFING.LINES.map(def => {
    const line = by[def.key]();
    if (!line && def.key !== 'dataHealth' && !(def.key === 'signoffs' && i.signoffs === false)) clear.push(def.label);
    return line;
  }).filter(Boolean);
  const groups = CONFIG.BRIEFING.GROUPS.map(g => ({ key: g.key, label: g.label, lines: lines.filter(l => l.group === g.key) }))
    .filter(g => g.lines.length);
  const total = key => lines.filter(l => l.group === key && l.state === 'ok').reduce((n, l) => n + l.count, 0);
  return { asOf: today, baseline: i.baseline || null, groups, clear,
    counts: { needsYou: total('needsYou'), risk: total('risk'), movement: total('movement') } };
}
