// js/digest-logic.js — N-600 (MOB-10, epic N-590 "Director Mobile"): the morning digest's own rules and rendering.
// Pure: no DOM, no Graph, no storage, declarations only. The worker (tools/digest-worker.js) is the only caller.
//
// NO SECOND IMPLEMENTATION. Every briefing line is decided by buildBriefing (briefing-logic.js, N-593); this file only decides which
// days the digest is sent on, which day it looks back to, and how an already-built briefing is worded for an email and for Teams. It
// holds no SLA, flag, goals, joiner, offer or sign-off rule.
// Needs, at call time: config.js, digest-config.js, briefing-config.js, email-brand.js (emailBrandHtml / Card / Text / Button), utils.js.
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
  return (marker ? marker + ' · ' : '') + line.text + (line.caption ? ' (' + String(line.caption).toLowerCase() + ')' : '');
}

// -> { subject, emailHtml, teamsText, clear, counts }. `briefing` is buildBriefing's result. clear = no line at all (a failed read
// is still a line, so a half-failed morning is never called "all clear"). counts = numbers only, the one thing a public log may carry.
// The email is built through the email-brand kit only; every interpolated string, names and customers included, goes through escHtml.
function digestRender(briefing, { day, baselineDay, cfg } = {}) {
  const c = cfg || CONFIG.DIGEST, T = c.TEXT, B = CONFIG.EMAIL_BRAND;
  const dayLabel = digestDayLabel(day, c), sinceLabel = digestDayLabel(baselineDay, c);
  const groups = (briefing && briefing.groups) || [];
  const lines = groups.reduce((a, g) => a.concat(g.lines), []);
  const clear = lines.length === 0;
  const counts = Object.assign({}, (briefing && briefing.counts) || { needsYou: 0, risk: 0, movement: 0 },
    { unavailable: lines.filter(l => l.state === 'unavailable').length });
  const subject = _digestText(clear ? T.subjectClear : T.subject, { day: dayLabel });
  const btn = emailBrandButton(T.button, B.LOGO_BASE + c.LINK_PATH);
  const sections = [];
  if (sinceLabel) sections.push(emailBrandText(escHtml(_digestText(T.baselineCaption, { day: sinceLabel })), 'p'));
  if (clear) {
    sections.push(emailBrandCard(emailBrandText(escHtml(T.clearBody), 'item')));
  } else {
    groups.forEach(g => {
      sections.push(emailBrandCard(emailBrandText(escHtml(g.label), 'cardTitle') + g.lines.map(l => emailBrandText(escHtml(_digestLineText(l, c)), 'item')).join('')));
    });
    const quiet = (briefing.clear || []).filter(Boolean);
    if (quiet.length) sections.push(emailBrandText(escHtml(CONFIG.BRIEFING.TEXT.clearHead + ': ' + quiet.join(', ')), 'p'));
  }
  sections.push(btn);
  const emailHtml = emailBrandHtml({ eyebrow: T.eyebrow, headline: _digestText(T.headline, { day: dayLabel }), sections, footer: T.footer });
  const teams = [_digestText(T.teamsHead, { day: dayLabel })];
  if (sinceLabel) teams.push(_digestText(T.baselineCaption, { day: sinceLabel }));
  if (clear) {
    teams.push('', T.teamsClear);
  } else {
    teams.push('');
    lines.forEach(l => teams.push('• ' + _digestLineText(l, c)));
    const quiet = (briefing.clear || []).filter(Boolean);
    if (quiet.length) teams.push('', CONFIG.BRIEFING.TEXT.clearHead + ': ' + quiet.join(', '));
  }
  return { subject, emailHtml, teamsText: teams.join('\n'), clear, counts };
}
