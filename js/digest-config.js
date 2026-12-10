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
//   LINK_PATH           the "Open Newton" link: CONFIG.EMAIL_BRAND.LOGO_BASE + this (mobile.html opens Today).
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
  LINK_PATH: 'mobile.html',
  DAYS_SHORT: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  MONTHS: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  TEXT: {
    subject:         'Newton · Morning briefing · {day}',
    subjectClear:    'Newton · Morning briefing · {day} · all clear',
    eyebrow:         'Morning briefing',
    headline:        '{day}',
    baselineCaption: 'Since {day}',
    clearBody:       'Nothing needs you this morning.',
    button:          'Open Newton',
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
  if (!cfg.LIST || !cfg.KEY_PREFIX || !cfg.STATUS_QUEUED || !cfg.LINK_PATH) throw new Error('DIGEST: LIST, KEY_PREFIX, STATUS_QUEUED and LINK_PATH are required');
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
  ['eyebrow', 'clearBody', 'button', 'footer', 'teamsClear'].forEach(k => {
    if (typeof T[k] !== 'string' || !T[k]) throw new Error('DIGEST.TEXT.' + k + ' is required');
  });
  if (!T.markers || typeof T.markers !== 'object') throw new Error('DIGEST.TEXT.markers is required');
  if (!Array.isArray(cfg.DAYS_SHORT) || cfg.DAYS_SHORT.length !== 7 || !cfg.DAYS_SHORT.every(s => typeof s === 'string' && s)) throw new Error('DIGEST.DAYS_SHORT must be 7 names');
  if (!Array.isArray(cfg.MONTHS) || cfg.MONTHS.length !== 12 || !cfg.MONTHS.every(s => typeof s === 'string' && s)) throw new Error('DIGEST.MONTHS must be 12 names');
  return true;
}
digestConfigCheck();
