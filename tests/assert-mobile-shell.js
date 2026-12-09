// tests/assert-mobile-shell.js — N-592 (MOB-2): the Director Mobile shell. Pure rules in
// js/mobile-shell-logic.js (nav registry, layout breakpoint, drill-down stack) plus source
// scans of the DOM side (js/mobile-app.js) and mobile.html. Loads AFTER tests/assertions.js and
// pushes its entries into ASSERTIONS. The scans skip in the browser runner (no filesystem).

ASSERTIONS.push(
  {
    name: 'N-592 nav registry: Today, Risk, Team, Prep, Actions in order, each with its screen task, icon and render/refresh names (control: a bad name is caught)',
    fn: function () {
      _assertEqual(MOBILE_SCREENS.map(s => s.key), ['today', 'risk', 'team', 'prep', 'actions'], 'keys in nav order');
      _assertEqual(MOBILE_SCREENS.map(s => s.label), ['Today', 'Risk', 'Team', 'Prep', 'Actions'], 'labels');
      _assertEqual(MOBILE_SCREENS.map(s => s.task), ['N-593', 'N-594', 'N-595', 'N-596', 'N-597'], 'screen tasks');
      const okName = (n, kind) => new RegExp('^mobile' + kind + '[A-Z]\\w*$').test(n);
      MOBILE_SCREENS.forEach(s => {
        _assertEqual(okName(s.render, 'Render') && okName(s.refresh, 'Refresh'), true, s.key + ' render/refresh names');
        _assertEqual(/<(path|circle)/.test(s.icon) && !/#|rgb|hsl/i.test(s.icon), true, s.key + ' icon is inline SVG with no colour');
      });
      _assertEqual(okName('renderToday', 'Render'), false, 'control: a name without the mobile prefix is rejected');
      _assertEqual(mobileScreenFor('team').label, 'Team', 'mobileScreenFor finds a tab');
      _assertEqual(mobileScreenFor('nope'), null, 'mobileScreenFor returns null for an unknown key');
    },
  },
  {
    name: 'N-592 layout: single below 700px, two-pane at 700px and above (control: the boundary is exact)',
    fn: function () {
      _assertEqual(MOBILE_TWO_PANE_MIN_PX, 700, 'breakpoint');
      _assertEqual([0, 390, 699].map(mobileLayoutFor), ['single', 'single', 'single'], 'below the breakpoint');
      _assertEqual([700, 900, 1200].map(mobileLayoutFor), ['two-pane', 'two-pane', 'two-pane'], 'at and above the breakpoint');
      _assertEqual(mobileLayoutFor(699) !== mobileLayoutFor(700), true, 'control: 699 and 700 differ');
    },
  },
  {
    name: 'N-592 drill-down stack: push and pop return new arrays and never change the input; pop on empty is empty',
    fn: function () {
      const a = [];
      const b = mobileDetailPush(a, { title: 'P' });
      const c = mobileDetailPush(b, { title: 'Q' });
      _assertEqual([a.length, b.length, c.length], [0, 1, 2], 'push does not mutate');
      _assertEqual(mobileDetailPop(c).map(e => e.title), ['P'], 'pop drops the top entry');
      _assertEqual(c.length, 2, 'pop does not mutate');
      _assertEqual(mobileDetailPop([]), [], 'pop on empty');
    },
  },
  {
    name: 'N-592 placeholder text names the screen and its task',
    fn: function () {
      _assertEqual(mobileComingSoonText(mobileScreenFor('risk')), 'Risk is built in N-594. Use Newton on desktop for now.', 'Risk');
      _assertEqual(mobileComingSoonText({ label: 'X', task: 'N-1' }), 'X is built in N-1. Use Newton on desktop for now.', 'control: built from the row, not hard-coded');
    },
  },
  {
    name: 'N-592 mobile-shell-logic.js is declarations only and loads on mobile.html alone, straight before mobile-app.js',
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined' || typeof ALL_HTML === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
      const code = _vendorStripJsComments(ALL_SOURCES['mobile-shell-logic.js']).join('\n');
      _assertEqual(/\b(document|window|localStorage|sessionStorage|fetch|registerActions)\b/.test(code), false, 'no DOM, storage, network or action registration');
      _assertEqual(/\bdocument\b/.test('const x = document.body;'), true, 'control: the pattern catches a DOM use');
      const loaders = Object.keys(ALL_HTML).filter(f => /<script[^>]+src="js\/mobile-shell-logic\.js"/.test(ALL_HTML[f]));
      _assertEqual(loaders, ['mobile.html'], 'only mobile.html loads it (script tags; the Readme only documents it)');
      const html = ALL_HTML['mobile.html'];
      const logic = html.indexOf('js/mobile-shell-logic.js'), app = html.indexOf('js/mobile-app.js');
      _assertEqual(logic > -1 && app > logic && html.slice(logic, app).split('<script').length === 2, true, 'loaded straight before mobile-app.js');
    },
  },
  {
    name: 'N-592 shell wiring (mobile-app.js, mobile.html): one resize listener, one loader helper, no retired state, panes present',
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined' || typeof ALL_HTML === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
      const app = _vendorStripJsComments(ALL_SOURCES['mobile-app.js']).join('\n');
      const count = (re, text) => (text.match(re) || []).length;
      _assertEqual(count(/addEventListener\(\s*'resize'/g, app), 1, 'one resize listener');
      _assertEqual(/_mLayoutWatchAttached/.test(app), true, 'and it is guarded so a second sign-in cannot stack another');
      const all = Object.keys(ALL_SOURCES).filter(f => /^mobile-/.test(f)).map(f => _vendorStripJsComments(ALL_SOURCES[f]).join('\n')).join('\n');
      _assertEqual(count(/\bskeletonList\(/g, all), 1, 'skeletonList is called once, by mobileSkeletonBlock');
      ['MOBILE_PULL_REFRESH', '_mobileView', '_mobileHistory', 'mobileRenderPlaceholder', 'mobileRenderView', 'mobileSyncChrome'].forEach(n =>
        _assertEqual(new RegExp('\\b' + n + '\\b').test(all), false, n + ' is gone'));
      _assertEqual(/getElementById\('m-main'\)/.test(app), true, 'control: the container lookup pattern matches (the shell itself uses it)');
      const html = ALL_HTML['mobile.html'];
      ['id="m-body"', 'id="m-rail"', 'id="m-main"', 'id="m-detail"', 'id="m-bottom-nav"'].forEach(id => _assertEqual(html.indexOf(id) > -1, true, id + ' in mobile.html'));
      _assertEqual(/id="m-bottom-nav"[^>]*style=/.test(html), false, 'the bottom nav carries no inline style');
    },
  },
  {
    name: 'N-592 the 700px breakpoint is not repeated in CSS or the controller (the class is set from mobileLayoutFor)',
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined' || typeof ALL_CSS === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
      _assertEqual(/min-width:\s*700px|max-width:\s*699px/.test(ALL_CSS['mobile.css']), false, 'no 700px media query in mobile.css');
      _assertEqual(/\b700\b/.test(_vendorStripJsComments(ALL_SOURCES['mobile-app.js']).join('\n')), false, 'no 700 in mobile-app.js');
      _assertEqual(/\.m-two-pane\b/.test(ALL_CSS['mobile.css']), true, 'the layout class is styled');
      _assertEqual(/min-width:\s*700px/.test('@media (min-width: 700px) {'), true, 'control: the pattern catches a media query');
    },
  }
);
