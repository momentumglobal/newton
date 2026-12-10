// js/digest-logic.js — N-600 (MOB-10, epic N-590 "Director Mobile"): the morning digest's own rules and rendering.
// Pure: no DOM, no Graph, no storage, declarations only. The worker (tools/digest-worker.js) is the only caller.
//
// NO SECOND IMPLEMENTATION. Every briefing line is decided by buildBriefing (briefing-logic.js, N-593); this file only decides which
// days the digest is sent on, which day it looks back to, and how an already-built briefing is worded for an email and for Teams. It
// holds no SLA, flag, goals, joiner, offer or sign-off rule. N-613: the risk rows are riskModel's (risk-logic.js, the Risk screen's own
// rows); this file only compares them with the last send, caps and words them.
// Needs, at call time: config.js, digest-config.js, briefing-config.js, email-brand.js (emailBrandHtml / Card / Text / ButtonRow), utils.js,
// sla-targets.js (slaFormatTarget), headcount.js (headcountRoleLabel).
//
// Days are 'YYYY-MM-DD' strings and all day maths is string maths (utcDateOnly / addDaysISO), so the result is the same in any timezone.
// The one instant-to-day conversion is digestLondonDay, through Intl with an explicit timeZone, never the runner's TZ.

function _digestText(tpl, vars) {
  return String(tpl == null ? '' : tpl).replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] != null ? String(vars[k]) : ''));
}

// 'YYYY-MM-DD' of an instant (ms) in London, and 'HHMM' of it. Fixed parts, not a formatted string, so ICU differences cannot matter.
function _digestLondonParts(ms) {
  const p = {};
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(ms)).forEach(x => { p[x.type] = x.value; });
  return p;
}
function digestLondonDay(ms) {
  const p = _digestLondonParts(ms);
  return `${p.year}-${p.month}-${p.day}`;
}
function digestLondonHHMM(ms) {
  const p = _digestLondonParts(ms);
  return `${p.hour}${p.minute}`;
}

// Monday to Friday.
function digestIsWorkday(day) {
  const d = utcDateOnly(day);
  if (!d) return false;
  const w = d.getUTCDay();
  return w >= 1 && w <= 5;
}

function digestIsSkipped(day, cfg) {
  return (cfg || CONFIG.DIGEST).SKIP_DAYS.includes(day);
}

// Why a scheduled run sends nothing on `day`: 'weekend', 'excluded' (CONFIG.DIGEST.SKIP_DAYS) or '' (it sends).
function digestSkipReason(day, cfg) {
  if (!digestIsWorkday(day)) return 'weekend';
  return digestIsSkipped(day, cfg) ? 'excluded' : '';
}

// The most recent send day before `today`: stepping back a day at a time past weekends and skipped days, so a skipped run never swallows
// the weekend or the days before it (Mon 4 Jan 2027 looks back to Thu 24 Dec 2026). No send day inside MAX_LOOKBACK_DAYS = yesterday.
function digestBaselineDay(today, cfg) {
  const c = cfg || CONFIG.DIGEST;
  for (let n = 1; n <= c.BASELINE.MAX_LOOKBACK_DAYS; n++) {
    const d = addDaysISO(today, -n);
    if (d && digestIsWorkday(d) && !digestIsSkipped(d, c)) return d;
  }
  return addDaysISO(today, -1);
}

// The DigestQueue TriggerKey: dg:<day>, plus :<HHMM> for a deliberate resend.
function digestKey(day, extra, cfg) {
  const c = cfg || CONFIG.DIGEST;
  return `${c.KEY_PREFIX}:${day}` + (extra ? ':' + extra : '');
}

// 'Thu 10 Dec' for a day string ('' for anything that is not one).
function digestDayLabel(day, cfg) {
  const c = cfg || CONFIG.DIGEST;
  const d = utcDateOnly(day);
  if (!d) return '';
  return `${c.DAYS_SHORT[d.getUTCDay()]} ${d.getUTCDate()} ${c.MONTHS[d.getUTCMonth()]}`;
}

// One line of the email or the Teams message: the severity word (an ok line has none) and the text, plus the caption in brackets.
function _digestLineText(line, cfg) {
  if (line.state === 'unavailable') return _digestText(cfg.TEXT.unavailable, { label: line.label });
  const marker = line.state === 'ok' ? ((cfg.TEXT.markers || {})[line.severity] || '') : '';
  return (marker ? marker + ' · ' : '') + line.text;
}

// A card's captions (N-613.1): the briefing lines' own captions, distinct and in line order. The email shows them once, as the card's grey
// note, instead of in brackets at the end of each line.
function _digestCaptions(lines) {
  const out = [];
  (lines || []).forEach(l => { const c = l && l.caption ? String(l.caption).trim() : ''; if (c && !out.includes(c)) out.push(c); });
  return out;
}

// ── Risk detail (N-613) ─────────────────────────────────────────────────
// `model` is riskModel's result (risk-logic.js). The state kept between sends holds ids, fixed metric keys and numbers only, never a
// name: a cleared item is named from the day's own reads.

// Whole days past the target of an ongoing days-metric breach; null for a weekly metric or a value that was not measured.
function digestSlaDaysPast(row) {
  if (!row || row.weekly || !Number.isFinite(row.value) || !Number.isFinite(row.target)) return null;
  return Math.max(0, Math.floor(row.value - row.target));
}

// -> { v: 1, sla: { <rowKey>: { p, r, m, d } }, flag: { <roleId>: { p, s, c, o } } }, or null when the risk reads are not here.
//   p project id, r role id, m metric key, d days past target (null: weekly), s / c = stalled / low conversion (0 or 1), o days over budget.
function digestRiskState(model) {
  if (!model || !model.sla || !model.flagged || model.sla.state !== 'ok' || model.flagged.state !== 'ok') return null;
  const st = { v: 1, sla: {}, flag: {} };
  model.sla.rows.forEach(r => { st.sla[r.key] = { p: String(r.projectId), r: String(r.roleId), m: String(r.metric), d: digestSlaDaysPast(r) }; });
  model.flagged.rows.forEach(r => {
    st.flag[r.roleId] = { p: r.projectId === null || r.projectId === undefined ? null : String(r.projectId), s: r.stuck ? 1 : 0, c: r.conversion ? 1 : 0, o: r.overBudget || 0 };
  });
  return st;
}

function digestRiskStateText(state) {
  return state ? JSON.stringify(state) : '';
}

// The state in a RiskState column, or null for blank, not JSON, another version or a wrong shape.
function digestRiskStateParse(text) {
  let o;
  try { o = JSON.parse(String(text || '')); } catch (e) { return null; }
  const plain = x => x && typeof x === 'object' && !Array.isArray(x);
  if (!plain(o) || o.v !== 1 || !plain(o.sla) || !plain(o.flag)) return null;
  const str = x => typeof x === 'string' && x !== '';
  const bit = x => x === 0 || x === 1;
  const slaOk = Object.keys(o.sla).every(k => { const e = o.sla[k]; return plain(e) && str(e.p) && str(e.r) && str(e.m) && (e.d === null || Number.isFinite(e.d)); });
  const flagOk = Object.keys(o.flag).every(k => { const e = o.flag[k]; return plain(e) && (e.p === null || str(e.p)) && bit(e.s) && bit(e.c) && Number.isFinite(e.o); });
  return slaOk && flagOk ? o : null;
}

// Today's rows against the last send's state. -> { comparable, sla: [{ row, change }], flagged: [{ row, change }],
// cleared: [{ kind, projectId, roleId, metric }], counts: { new, worse, cleared } }; change is 'new', 'worse' or ''.
// prev null = nothing to compare with: nothing is tagged and nothing is cleared (a first digest never claims "new").
// Worse = a new reason, or a step-up of a whole STEP_DAYS band in days past target / days over budget (the day count alone grows daily).
function digestRiskDiff(model, prev, cfg) {
  const c = cfg || CONFIG.DIGEST, step = c.RISK.STEP_DAYS;
  const ready = !!(model && model.sla && model.flagged && model.sla.state === 'ok' && model.flagged.state === 'ok');
  const out = { comparable: ready && !!prev, sla: [], flagged: [], cleared: [], counts: { new: 0, worse: 0, cleared: 0 } };
  if (!ready) return out;
  const band = n => Math.floor(n / step);
  const before = out.comparable ? prev : null;
  model.sla.rows.forEach(row => {
    let change = '';
    if (before) {
      const was = before.sla[row.key], d = digestSlaDaysPast(row);
      if (!was) change = 'new';
      else if (d !== null && was.d !== null && band(d) > band(was.d)) change = 'worse';
    }
    out.sla.push({ row, change });
  });
  model.flagged.rows.forEach(row => {
    let change = '';
    if (before) {
      const was = before.flag[row.roleId];
      if (!was) change = 'new';
      else if ((row.stuck ? 1 : 0) > was.s || (row.conversion ? 1 : 0) > was.c || band(row.overBudget || 0) > band(was.o)) change = 'worse';
    }
    out.flagged.push({ row, change });
  });
  if (before) {
    const nowSla = new Set(model.sla.rows.map(r => r.key)), nowFlag = new Set(model.flagged.rows.map(r => r.roleId));
    Object.keys(before.sla).filter(k => !nowSla.has(k)).forEach(k => {
      const e = before.sla[k];
      out.cleared.push({ kind: 'sla', projectId: e.p, roleId: e.r, metric: e.m });
    });
    Object.keys(before.flag).filter(k => !nowFlag.has(k)).forEach(k => {
      out.cleared.push({ kind: 'flag', projectId: before.flag[k].p, roleId: k, metric: '' });
    });
  }
  const all = out.sla.concat(out.flagged);
  out.counts = { new: all.filter(x => x.change === 'new').length, worse: all.filter(x => x.change === 'worse').length, cleared: out.cleared.length };
  return out;
}

// New first, then worse, then unchanged; each band keeps riskModel's own worst-first order.
function digestRiskOrder(items) {
  const rank = { new: 0, worse: 1, '': 2 };
  return items.map((x, i) => ({ x, i })).sort((a, b) => (rank[a.x.change] - rank[b.x.change]) || (a.i - b.i)).map(o => o.x);
}

function _digestTag(change, T) {
  return change === 'new' ? T.riskNew + ' · ' : (change === 'worse' ? T.riskWorse + ' · ' : '');
}

// One SLA breach row as text, the customer left out (its group names it): role [· hire] · what and how late. A weekly metric (or one
// with no measured value) keeps the Risk screen's own status sentence. withHire = the hire label is needed to tell two rows of one role apart.
function digestSlaRowText(item, cfg, withHire) {
  const T = cfg.TEXT, r = item.row, d = digestSlaDaysPast(r);
  const why = d === null ? r.status : _digestText(T.riskSlaDays, { metric: r.metricLabel, days: d, target: slaFormatTarget(r.target, { unit: 'days' }) });
  const role = r.roleLabel === undefined ? r.title : r.roleLabel + (withHire && r.hireLabel ? ' · ' + r.hireLabel : '');
  return _digestTag(item.change, T) + [role, why].join(' · ');
}

// One flagged role as text, the customer left out: role · reasons (the Risk screen's own, which carry the days in stage and the budget).
function digestFlagRowText(item, cfg) {
  const r = item.row;
  return _digestTag(item.change, cfg.TEXT) + [r.title, (r.reasons || []).join(', ')].join(' · ');
}

// The customer key of a risk row: its project, else (no project) its label.
function _digestCustKey(row) {
  return row.projectId === null || row.projectId === undefined ? 'other:' + row.project : String(row.projectId);
}

// Group one section's shown rows by customer (N-613.1). `shown` = the capped, ordered items; `all` = the section's full ordered list.
// -> [{ customer, count, rows: [text] }]: customers in the order of their first shown row, rows in order inside each; count = how many
// of `all` belong to the customer. A hire label is added only where the same role has two or more rows for that customer in `all`.
function digestRiskGroups(shown, all, wording, cfg) {
  const roleRows = new Map(), custRows = new Map();
  all.forEach(it => {
    const c = _digestCustKey(it.row), k = c + '|' + it.row.roleId;
    roleRows.set(k, (roleRows.get(k) || 0) + 1);
    custRows.set(c, (custRows.get(c) || 0) + 1);
  });
  const groups = [], byCust = new Map();
  shown.forEach(it => {
    const c = _digestCustKey(it.row);
    if (!byCust.has(c)) { const g = { customer: it.row.project, count: custRows.get(c) || 0, rows: [] }; byCust.set(c, g); groups.push(g); }
    byCust.get(c).rows.push(wording(it, cfg, roleRows.get(c + '|' + it.row.roleId) > 1));
  });
  return groups;
}

// The cleared items, named from today's reads (model.projects cards, roles, CONFIG.SLA.METRICS), never from the stored state.
function digestClearedTexts(diff, model, roles, cfg) {
  const T = cfg.TEXT;
  const proj = new Map(((model && model.projects && model.projects.rows) || []).map(p => [String(p.projectId), p.name]));
  const role = new Map((roles || []).filter(Boolean).map(r => [String(r.id), headcountRoleLabel(r)]));
  const metric = new Map(((CONFIG.SLA && CONFIG.SLA.METRICS) || []).map(m => [m.key, m.label]));
  return diff.cleared.map(c => {
    const p = c.projectId === null ? null : (proj.get(String(c.projectId)) || null);
    const r = role.get(String(c.roleId)) || null;
    if (!p && !r) return T.riskGone;
    return [p || T.riskGone, r || T.riskGone].concat(c.kind === 'sla' && metric.has(c.metric) ? [metric.get(c.metric)] : []).join(' · ');
  });
}

// The risk detail as plain text items [{ kind, text }], kind = note | sub | group | row | more | cleared (N-613.1): the card's note (its
// captions, then the comparison caption), then per section its sub-heading, one group per customer with its rows, and its "+N more", then
// the cleared line. [] when there is nothing to say. Pure wording; the email escapes each text, Teams prints it as is.
function digestRiskItems(diff, model, roles, prevDay, cfg, captions) {
  const T = cfg.TEXT, max = cfg.RISK.MAX_ROWS, out = [];
  const rows = diff.sla.length + diff.flagged.length;
  const note = (captions || []).slice();
  if (rows && !diff.comparable) note.push(T.riskNoCompare);
  else if (rows && diff.comparable && prevDay) note.push(_digestText(T.riskCompared, { day: digestDayLabel(prevDay, cfg) }));
  if (note.length) out.push({ kind: 'note', text: note.join(T.riskNoteJoin) });
  [[diff.sla, digestSlaRowText, T.subSla], [diff.flagged, digestFlagRowText, T.subFlagged]].forEach(([list, wording, sub]) => {
    if (!list.length) return;
    const ordered = digestRiskOrder(list);
    out.push({ kind: 'sub', text: sub });
    digestRiskGroups(ordered.slice(0, max), ordered, wording, cfg).forEach(g => {
      out.push({ kind: 'group', text: _digestText(T.riskGroup, { customer: g.customer, n: g.count }) });
      g.rows.forEach(t => out.push({ kind: 'row', text: t }));
    });
    if (ordered.length > max) out.push({ kind: 'more', text: _digestText(T.riskMore, { n: ordered.length - max }) });
  });
  const cleared = digestClearedTexts(diff, model, roles, cfg);
  if (cleared.length) out.push({ kind: 'cleared', text: _digestText(T.riskCleared, { day: digestDayLabel(prevDay, cfg), items: cleared.join('; ') }) });
  return out;
}

// -> { subject, emailHtml, teamsText, clear, counts }. `briefing` is buildBriefing's result. clear = no line at all (a failed read
// is still a line, so a half-failed morning is never called "all clear"). counts = numbers only, the one thing a public log may carry.
// The email is built through the email-brand kit only; every interpolated string, names and customers included, goes through escHtml.
// `risk` (N-613, optional) = { model: riskModel's result, prev: the parsed last-send state or null, prevDay: its day, roles: core.roles }.
function digestRender(briefing, { day, baselineDay, cfg, risk } = {}) {
  const c = cfg || CONFIG.DIGEST, T = c.TEXT, B = CONFIG.EMAIL_BRAND;
  const dayLabel = digestDayLabel(day, c), sinceLabel = digestDayLabel(baselineDay, c);
  const groups = (briefing && briefing.groups) || [];
  const lines = groups.reduce((a, g) => a.concat(g.lines), []);
  const clear = lines.length === 0;
  const diff = digestRiskDiff(risk ? risk.model : null, risk ? risk.prev : null, c);
  // The risk group's detail: the card's note (captions + comparison) and the rest of the items. The loose card has no briefing lines, so no captions.
  const itemsFor = (caps) => (risk ? digestRiskItems(diff, risk.model, risk.roles, risk.prevDay, c, caps) : []);
  const split = (items, caps) => {
    const n = items.find(x => x.kind === 'note') || (caps.length ? { kind: 'note', text: caps.join(T.riskNoteJoin) } : null);
    return { note: n, rest: items.filter(x => x.kind !== 'note') };
  };
  const cardOf = g => {
    const caps = _digestCaptions(g.lines);
    return g.key === 'risk' ? split(itemsFor(caps), caps) : split([], caps);
  };
  const looseCard = split(itemsFor([]), []);
  const counts = Object.assign({}, (briefing && briefing.counts) || { needsYou: 0, risk: 0, movement: 0 },
    { unavailable: lines.filter(l => l.state === 'unavailable').length }, diff.counts);
  const subject = _digestText(clear ? T.subjectClear : T.subject, { day: dayLabel });
  const links = c.LINKS.map(l => ({ key: l.key, label: T[l.text], href: B.LOGO_BASE + l.path }));
  const btn = emailBrandButtonRow(links);
  const riskLabel = (CONFIG.BRIEFING.GROUPS.find(g => g.key === 'risk') || {}).label || '';
  const kinds = { note: 'note', sub: 'sub', group: 'group', row: 'row', more: 'row', cleared: 'foot' };
  const part = x => emailBrandText(escHtml(x.text), kinds[x.kind] || 'item');
  const sections = [];
  if (sinceLabel) sections.push(emailBrandText(escHtml(_digestText(T.baselineCaption, { day: sinceLabel })), 'p'));
  if (clear) {
    sections.push(emailBrandCard(emailBrandText(escHtml(T.clearBody), 'item')));
  } else {
    groups.forEach(g => {
      const k = cardOf(g);
      sections.push(emailBrandCard(emailBrandText(escHtml(g.label), 'cardTitle') + (k.note ? part(k.note) : '')
        + g.lines.map(l => emailBrandText(escHtml(_digestLineText(l, c)), 'item')).join('') + k.rest.map(part).join('')));
    });
    const quiet = (briefing.clear || []).filter(Boolean);
    if (quiet.length) sections.push(emailBrandText(escHtml(CONFIG.BRIEFING.TEXT.clearHead + ': ' + quiet.join(', ')), 'p'));
  }
  // Risk detail with no risk group to sit in (nothing at risk today, but something cleared): its own card.
  const loose = !groups.some(g => g.key === 'risk') && (looseCard.note || looseCard.rest.length);
  if (loose) sections.push(emailBrandCard(emailBrandText(escHtml(riskLabel), 'cardTitle') + (looseCard.note ? part(looseCard.note) : '') + looseCard.rest.map(part).join('')));
  sections.push(btn);
  const emailHtml = emailBrandHtml({ eyebrow: T.eyebrow, headline: _digestText(T.headline, { day: dayLabel }), sections, footer: T.footer, maxWidth: c.EMAIL_MAX_WIDTH });
  const teams = [_digestText(T.teamsHead, { day: dayLabel })];
  if (sinceLabel) teams.push(_digestText(T.baselineCaption, { day: sinceLabel }));
  // Teams: one line per item; a blank line before each sub-heading and customer; rows are bullets. No indent (Teams collapses it).
  const teamsOf = items => items.reduce((a, x) => a.concat(x.kind === 'sub' || x.kind === 'group' ? ['', x.text] : [x.kind === 'row' ? '• ' + x.text : x.text]), []);
  const teamsCard = k => (k.note ? [k.note.text] : []);
  if (clear) {
    teams.push('', T.teamsClear);
    if (loose) teams.push('', ...teamsCard(looseCard), ...teamsOf(looseCard.rest));
  } else {
    teams.push('');
    groups.forEach(g => {
      const k = cardOf(g);
      teams.push(...teamsCard(k));
      g.lines.forEach(l => teams.push('• ' + _digestLineText(l, c)));
      teams.push(...teamsOf(k.rest));
    });
    if (loose) teams.push('', ...teamsCard(looseCard), ...teamsOf(looseCard.rest));
    const quiet = (briefing.clear || []).filter(Boolean);
    if (quiet.length) teams.push('', CONFIG.BRIEFING.TEXT.clearHead + ': ' + quiet.join(', '));
  }
  teams.push('', ...c.LINKS.map(l => _digestText(T[l.teamsText], { url: B.LOGO_BASE + l.path })));
  return { subject, emailHtml, teamsText: teams.join('\n'), clear, counts };
}
