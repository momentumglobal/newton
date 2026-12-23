#!/usr/bin/env node
// tests/future-dates.js - N-625: run the whole suite on dates that have not happened yet, so a
// test that depends on today's date fails now instead of on the day.
//
//   node tests/future-dates.js                 the rolling window below
//   node tests/future-dates.js 2027-01-01 ...  the named dates, in all three zones
//
// The window is worked out from the real today: the 1st of each of the next 12 months (quarter
// starts also the 2nd and 3rd), the next 31 December and 1 January, and the next two London
// clock changes with the day after each. Every date runs in Europe/London; quarter starts and
// the year end also run in UTC and America/New_York. Exit 1 if any run fails. Warns only: the
// future-dates job in static.yml is not part of the deploy chain.
'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ZONES = ['Europe/London', 'UTC', 'America/New_York'];
const RUN_TIMEOUT_MS = 10 * 60 * 1000;

const day = (y, m, d) => new Date(Date.UTC(y, m, d));   // m is 0-based; overflow rolls over
const iso = d => d.toISOString().slice(0, 10);
const lastSunday = (y, m) => { const end = day(y, m + 1, 0); return day(y, m, end.getUTCDate() - end.getUTCDay()); };

// -> [[date, zone]], in date order. Only dates after `today`.
function plan(today) {
  const y = today.getUTCFullYear(), m = today.getUTCMonth();
  const wanted = new Map();
  const add = (d, zones) => {
    if (iso(d) <= iso(today)) return;
    const set = wanted.get(iso(d)) || new Set();
    zones.forEach(z => set.add(z));
    wanted.set(iso(d), set);
  };
  const london = ZONES.slice(0, 1);
  for (let i = 1; i <= 12; i++) {
    const first = day(y, m + i, 1);
    const quarterStart = first.getUTCMonth() % 3 === 0;
    add(first, quarterStart ? ZONES : london);
    if (quarterStart) [2, 3].forEach(n => add(day(y, m + i, n), london));
  }
  const nextYearEnd = iso(day(y, 11, 31)) > iso(today) ? y : y + 1;
  add(day(nextYearEnd, 11, 31), ZONES);
  add(day(nextYearEnd + 1, 0, 1), ZONES);
  [y, y + 1].flatMap(year => [lastSunday(year, 2), lastSunday(year, 9)])
    .filter(d => iso(d) > iso(today))
    .slice(0, 2)
    .forEach(d => { add(d, london); add(day(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1), london); });
  return [...wanted.keys()].sort().flatMap(date => ZONES.filter(z => wanted.get(date).has(z)).map(zone => [date, zone]));
}

// The child writes to a file, not a pipe: run.js ends a failing run with process.exit(), which
// drops whatever a pipe has not taken yet, so the failures themselves could be lost.
function runOne([date, zone], dir) {
  const file = path.join(dir, `${date}-${zone.replace('/', '-')}.log`);
  const out = fs.openSync(file, 'w');
  return new Promise(resolve => {
    const child = spawn(process.execPath, ['-r', path.join(__dirname, 'fake-clock.js'), path.join(__dirname, 'run.js')], {
      env: Object.assign({}, process.env, { NEWTON_NOW: date, NEWTON_TZ: zone }),
      stdio: ['ignore', out, out],
      timeout: RUN_TIMEOUT_MS,
    });
    const done = (code, why) => {
      fs.closeSync(out);
      const lines = fs.readFileSync(file, 'utf8').split('\n');
      const summary = lines.filter(l => /^\d+\/\d+ passed/.test(l)).pop();
      // each FAIL line and the message under it
      const failures = lines.flatMap((l, i) => (l.startsWith('FAIL') ? [l, lines[i + 1] || ''] : []));
      const ok = code === 0 && !!summary;
      console.log(`${ok ? 'ok  ' : 'FAIL'}  ${date}  ${zone}  ${summary || 'no result (' + why + ')'}`);
      failures.forEach(l => console.log('      ' + l.trim()));
      if (!ok && !failures.length) console.log(lines.slice(-15).map(l => '      ' + l).join('\n'));
      resolve(ok);
    };
    child.on('error', e => done(1, e.message));
    child.on('close', (code, signal) => done(code, signal ? 'killed: ' + signal : 'exit ' + code));
  });
}

async function main(args) {
  const bad = args.filter(a => !/^\d{4}-\d{2}-\d{2}$/.test(a));
  if (bad.length) throw new Error('Not a YYYY-MM-DD date: ' + bad.join(', '));
  const queue = args.length ? args.flatMap(date => ZONES.map(zone => [date, zone])) : plan(new Date());
  const total = queue.length;
  const workers = os.availableParallelism ? os.availableParallelism() : os.cpus().length;
  console.log(`${total} runs, ${workers} at a time`);
  let failed = 0;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'newton-dates-'));
  await Promise.all(Array.from({ length: workers }, async () => {
    while (queue.length) if (!(await runOne(queue.shift(), dir))) failed++;
  }));
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `${failed} of ${total} runs failed` : `all ${total} runs passed`);
  process.exitCode = failed ? 1 : 0;
}

main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1; });
