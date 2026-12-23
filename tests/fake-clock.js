// tests/fake-clock.js - N-625: run the suite as if it were another day.
//
//   NEWTON_NOW=2027-01-01 node -r ./tests/fake-clock.js tests/run.js
//
// A preload (-r), so run.js is unchanged and still sets TZ on its first line. It OFFSETS the
// clock (time still advances) in this process and in every vm context, which each have their
// own Date. new Date(args), Date.parse, Date.UTC and instanceof behave as before; timers are
// untouched. Does nothing when NEWTON_NOW is unset. NEWTON_NOW is YYYY-MM-DD (10:00 UTC) or
// a full ISO instant. Test-only; Node only.
'use strict';

const vm = require('vm');

// Self-contained: its source text is also run inside each vm context.
function installOffset(g, offset) {
  const Real = g.Date;
  const now = () => Real.now() + offset;
  g.Date = new Proxy(Real, {
    construct: (target, args, newTarget) => Reflect.construct(target, args.length ? args : [now()], newTarget),
    apply: () => new Real(now()).toString(),
    get: (target, prop, receiver) => (prop === 'now' ? now : Reflect.get(target, prop, receiver)),
  });
}

const wanted = process.env.NEWTON_NOW;
if (wanted) {
  const at = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(wanted) ? wanted + 'T10:00:00Z' : wanted);
  if (Number.isNaN(at)) throw new Error('NEWTON_NOW is not a date: ' + wanted);
  const offset = at - Date.now();
  installOffset(globalThis, offset);

  const createContext = vm.createContext;
  vm.createContext = function (sandbox, ...rest) {
    // A sandbox that is handed a Date got this process's offset one: leave it, or it moves twice.
    const hasDate = !!(sandbox && sandbox.Date);
    const context = createContext.call(vm, sandbox, ...rest);
    if (!hasDate) vm.runInContext(`(${installOffset})(globalThis, ${offset})`, context);
    return context;
  };
}
