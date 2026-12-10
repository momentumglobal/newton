// js/digest-config.js — N-600 (MOB-10, epic N-590 "Director Mobile"): CONFIG.DIGEST, the morning digest's configuration.
//
// Declarations only (plus the load-time check at the foot). Extends CONFIG, so it loads after config.js; read by digest-logic.js and
// api-digest.js only, which is why it is not in config.js (pattern: activity-reminder-config.js, briefing-config.js). Loaded by
// tools/digest-worker.js from the repo checkout, never by a page.
//
//   LIST / KEY_PREFIX / STATUS_QUEUED   the Admin-only DigestQueue list the worker writes one row a day to; TriggerKey =
//                       <KEY_PREFIX>:<London day> (a deliberate resend adds :<HHMM>); the worker writes Status 'queued' only.
//   SKIP_DAYS           London days the scheduled run sends nothing on (bank holidays and days off). Sorted, unique, valid days; one
//                       entry per day, edited each year. A manual run bypasses it. Seed (Chris, 10 Dec 2026): Fri 25 Dec and the whole
//                       week of 28 Dec to Fri 1 Jan, so the first digest after the break is Mon 4 Jan 2027.
//   BASELINE            MAX_LOOKBACK_DAYS: how far back the previous send day is searched. It must reach back over the longest
//                       skipped run plus its weekends (Mon 4 Jan 2027 looks back to Thu 24 Dec 2026, 11 days).
//   NAMES_MAX           names listed on a briefing line before "+N more" (N-613: the email lists more than the phone's CONFIG.BRIEFING.TOP_N).
//   LINKS               the email's buttons, in order (N-613): each on CONFIG.EMAIL_BRAND.LOGO_BASE + path. desktop = the Command Centre (SLA
//                       roll-up and project health, the same data as the digest's risk rows); phone = mobile.html (opens Today). `text` /
//                       `teamsText` name the CONFIG.DIGEST.TEXT keys for the button label and the Teams line.
//   EMAIL_MAX_WIDTH     the digest email's maximum width in px (N-613.1): fluid below it, centred, with an Outlook-only fixed-width wrapper.
//   RISK                the risk detail rows (N-613): MAX_ROWS per section before "+N more"; STEP_DAYS = the whole-week step that makes a row
//                       "worse" (days past target, days over a stage budget); PREV_TRIES = how many earlier send days are searched for a
//                       stored RiskState to compare with.
//   DAYS_SHORT / MONTHS fixed English names, not toLocaleDateString: the GitHub runner's ICU must give the identical text.
//   TEXT                all copy. {day} = 'Thu 10 Dec'; {label} = the briefing line's own label. markers = the word that carries severity
//                       in the email (colour never does). unavailable replaces the app's "Pull down to retry" wording, which means nothing in an email.
//                       The "Nothing to report" wording is CONFIG.BRIEFING.TEXT.clearHead, not repeated here.
CONFIG.DIGEST = {
  LIST: 'DigestQueue',
  KEY_PREFIX: 'dg',
  STATUS_QUEUED: 'queued',
  SKIP_DAYS: ['2026-12-25', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01'],
  BASELINE: { MAX_LOOKBACK_DAYS: 14 },
  NAMES_MAX: 8,
  LINKS: [
    { key: 'desktop', path: 'command-centre.html', text: 'buttonDesktop', teamsText: 'teamsDesktop' },
    { key: 'phone',   path: 'mobile.html',         text: 'buttonPhone',   teamsText: 'teamsPhone' },
  ],
  RISK: { MAX_ROWS: 10, STEP_DAYS: 7, PREV_TRIES: 5 },
  EMAIL_MAX_WIDTH: 720,   // N-613.1: the digest email is fluid up to this many px (the other kit emails stay at EMAIL_BRAND.WIDTH)
  DAYS_SHORT: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  MONTHS: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  TEXT: {
    subject:         'Newton · Morning briefing · {day}',
    subjectClear:    'Newton · Morning briefing · {day} · all clear',
    eyebrow:         'Morning briefing',
    headline:        '{day}',
    baselineCaption: 'Since {day}',
    clearBody:       'Nothing needs you this morning.',
    buttonDesktop:   'Open on desktop',
    buttonPhone:     'Open on phone',
    teamsDesktop:    'Desktop: {url}',
    teamsPhone:      'Phone: {url}',
    riskNew:         'New',
    riskWorse:       'Worse',
    riskSlaDays:     '{metric}: {days} days past target ({target})',
    riskMore:        '+{n} more, open Newton',
    riskCleared:     'Cleared since {day}: {items}',
    riskCompared:    'Change since {day}',
    riskNoCompare:   'No earlier digest to compare with',
    riskGone:        'a role no longer on the list',
    subSla:          'SLA breaches',
    subFlagged:      'Flagged roles',
    riskGroup:       '{customer} ({n})',
    riskNoteJoin:    ' · ',
    footer:          'Newton · Momentum Global · Sent to you only',
    teamsHead:       'Newton morning briefing · {day}',
    teamsClear:      'Nothing needs you this morning.',
    unavailable:     '{label} could not be read this morning',
    markers:         { danger: 'Alert', warn: 'Watch', info: '', ok: '' },
  },
};

// Throws on a broken block: a skip day that is not a real day (or is unsorted or repeated), copy without its placeholder, a missing
// name table, a bad look-back. Run at load, like activityReminderConfigCheck, so it calls addDaysISO (utils.js), which the worker
// loads first. Returns true.
function digestConfigCheck(cfg = CONFIG.DIGEST) {
  if (!cfg) throw new Error('DIGEST missing');
  if (!cfg.LIST || !cfg.KEY_PREFIX || !cfg.STATUS_QUEUED) throw new Error('DIGEST: LIST, KEY_PREFIX and STATUS_QUEUED are required');
  if (!Number.isInteger(cfg.NAMES_MAX) || cfg.NAMES_MAX < 3 || cfg.NAMES_MAX > 20) throw new Error('DIGEST.NAMES_MAX must be an integer from 3 to 20');
  const R = cfg.RISK;
  if (!R || !Number.isInteger(R.MAX_ROWS) || R.MAX_ROWS < 1 || R.MAX_ROWS > 50) throw new Error('DIGEST.RISK.MAX_ROWS must be an integer from 1 to 50');
  if (!Number.isInteger(R.STEP_DAYS) || R.STEP_DAYS < 1 || R.STEP_DAYS > 31) throw new Error('DIGEST.RISK.STEP_DAYS must be an integer from 1 to 31');
  if (!Number.isInteger(R.PREV_TRIES) || R.PREV_TRIES < 1 || R.PREV_TRIES > 10) throw new Error('DIGEST.RISK.PREV_TRIES must be an integer from 1 to 10');
  if (!Number.isInteger(cfg.EMAIL_MAX_WIDTH) || cfg.EMAIL_MAX_WIDTH < 560 || cfg.EMAIL_MAX_WIDTH > 900) throw new Error('DIGEST.EMAIL_MAX_WIDTH must be an integer from 560 to 900');
  const links = cfg.LINKS;
  if (!Array.isArray(links) || links.length !== 2 || links[0].key !== 'desktop' || links[1].key !== 'phone' ||
      !links.every(l => typeof l.path === 'string' && /\.html$/.test(l.path) && l.text && l.teamsText)) {
    throw new Error('DIGEST.LINKS must be desktop then phone, each with an .html path and its TEXT keys');
  }
  const skip = cfg.SKIP_DAYS;
  if (!Array.isArray(skip) || !skip.every((d, i) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && addDaysISO(d, 0) === d &&
      (i === 0 || skip[i - 1] < d))) {
    throw new Error('DIGEST.SKIP_DAYS must be a sorted list of unique days (YYYY-MM-DD)');
  }
  const L = cfg.BASELINE && cfg.BASELINE.MAX_LOOKBACK_DAYS;
  if (!Number.isInteger(L) || L < 7 || L > 31) throw new Error('DIGEST.BASELINE.MAX_LOOKBACK_DAYS must be an integer from 7 to 31');
  const T = cfg.TEXT;
  if (!T) throw new Error('DIGEST.TEXT missing');
  ['subject', 'subjectClear', 'headline', 'teamsHead'].forEach(k => {
    if (typeof T[k] !== 'string' || !T[k].includes('{day}')) throw new Error('DIGEST.TEXT.' + k + ' needs {day}');
  });
  if (typeof T.baselineCaption !== 'string' || !T.baselineCaption.includes('{day}')) throw new Error('DIGEST.TEXT.baselineCaption needs {day}');
  if (typeof T.unavailable !== 'string' || !T.unavailable.includes('{label}')) throw new Error('DIGEST.TEXT.unavailable needs {label}');
  ['eyebrow', 'clearBody', 'footer', 'teamsClear', 'riskNew', 'riskWorse', 'riskGone', 'riskNoCompare', 'subSla', 'subFlagged', 'riskNoteJoin'].forEach(k => {
    if (typeof T[k] !== 'string' || !T[k]) throw new Error('DIGEST.TEXT.' + k + ' is required');
  });
  links.forEach(l => {
    if (typeof T[l.text] !== 'string' || !T[l.text]) throw new Error('DIGEST.TEXT.' + l.text + ' is required');
    if (typeof T[l.teamsText] !== 'string' || !T[l.teamsText].includes('{url}')) throw new Error('DIGEST.TEXT.' + l.teamsText + ' needs {url}');
  });
  const need = { riskSlaDays: ['{metric}', '{days}', '{target}'], riskMore: ['{n}'], riskCleared: ['{day}', '{items}'], riskCompared: ['{day}'], riskGroup: ['{customer}', '{n}'] };
  Object.keys(need).forEach(k => {
    if (typeof T[k] !== 'string' || !need[k].every(ph => T[k].includes(ph))) throw new Error('DIGEST.TEXT.' + k + ' needs ' + need[k].join(' '));
  });
  if (!T.markers || typeof T.markers !== 'object') throw new Error('DIGEST.TEXT.markers is required');
  if (!Array.isArray(cfg.DAYS_SHORT) || cfg.DAYS_SHORT.length !== 7 || !cfg.DAYS_SHORT.every(s => typeof s === 'string' && s)) throw new Error('DIGEST.DAYS_SHORT must be 7 names');
  if (!Array.isArray(cfg.MONTHS) || cfg.MONTHS.length !== 12 || !cfg.MONTHS.every(s => typeof s === 'string' && s)) throw new Error('DIGEST.MONTHS must be 12 names');
  return true;
}
digestConfigCheck();
