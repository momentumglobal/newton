// tests/assert-admin-os.js — N-583 (ADM-1): Admin OS restructure. Pure checks: CONFIG.ADMIN_OS shape, routing,
// the panel wrapper, the per-sub-tab fetch split and the CSS move. Source scans skip in the browser runner.
// Loads AFTER tests/assertions.js and pushes into ASSERTIONS.

function _n583Src() {
  if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
  return ALL_SOURCES['os-admin.js'];
}
// N-608: the Data Health reads (the _dhFetch* layer) live in health-reads.js.
function _n583HrSrc() {
  if (typeof ALL_SOURCES === 'undefined') _skip('Source scan needs filesystem access — runs under node tests/run.js, not in the browser runner.');
  return ALL_SOURCES['health-reads.js'];
}
function _n583Fn(src, start, end) {
  const i = src.indexOf(start);
  const j = src.indexOf(end, i);
  _assertEqual(i > -1 && j > i, true, 'anchors found: ' + start);
  return src.slice(i, j);
}

ASSERTIONS.push(
  {
    name: 'N-583 AC1/AC2 CONFIG.ADMIN_OS — four pages (N-584 Overview first); Access ×3, Homepage ×1, Data Health ×4 in ADM-D2 order',
    fn: function () {
      const P = CONFIG.ADMIN_OS.PAGES;
      _assertEqual(P.map(p => p.key), ['overview', 'access', 'homepage', 'datahealth'], 'sidebar pages');
      _assertEqual([P[0].subTabs.length, CONFIG.ADMIN_OS.DEFAULT_PAGE], [1, 'overview'], 'Overview: no strip, the landing page (N-584)');
      _assertEqual(P[1].subTabs.map(t => t.label), ['User Assignments', 'Leadership Access', 'Ghost Mode'], 'Access sub-tabs');
      _assertEqual(P[2].subTabs.length, 1, 'Homepage has no strip');
      _assertEqual(P[3].subTabs.map(t => t.label), ['Lists & capacity', 'Data quality', 'People & access data', 'System health'], 'Data Health sub-tabs');
      _assertEqual(P[3].subTabs.map(t => t.key), ['dh-lists', 'dh-quality', 'dh-people', 'dh-system'], 'Data Health keys (hashes)');
    },
  },
  {
    name: 'N-583 AC3 every Data Health panel is on exactly one sub-tab, in ADM-D2 order; each has a purpose line',
    fn: function () {
      const dh = CONFIG.ADMIN_OS.PAGES.find(p => p.key === 'datahealth').subTabs;
      _assertEqual(dh.map(t => t.panels), [
        ['rowCounts', 'listGrowth', 'indexStatus', 'schemaCheck'],
        ['dataIntegrity', 'headcountIntegrity', 'projectTeamIntegrity', 'weeklyAnomalies', 'slaTargets', 'onboardingPlans'],
        ['pdpIdentity', 'pdpAccess', 'projectTeamReport'],
        ['graphHealth', 'errorTelemetry', 'diagRetention'],
      ], 'ADM-D2 panels');
      const all = dh.flatMap(t => t.panels);
      _assertEqual(all.length, new Set(all).size, 'no panel on two sub-tabs');
      _assertEqual(all.length, 16, 'all 16 panels present');
      all.forEach(k => _assertEqual(typeof CONFIG.ADMIN_OS.PANEL_PURPOSE[k] === 'string' && CONFIG.ADMIN_OS.PANEL_PURPOSE[k].length > 20, true, 'purpose line for ' + k));
      _assertEqual(Object.keys(CONFIG.ADMIN_OS.PANEL_PURPOSE).sort(), all.slice().sort(), 'no orphan purpose lines');
    },
  },
  {
    name: 'N-583 AC4 every sub-tab has a guide card: a purpose and at least one routine line',
    fn: function () {
      CONFIG.ADMIN_OS.PAGES.flatMap(p => p.subTabs).forEach(t => {
        const g = CONFIG.ADMIN_OS.GUIDE[t.key];
        _assertEqual(!!g && g.purpose.length > 20 && g.routine.length >= 1 && g.routine.every(r => r.cadence && r.text), true, 'guide for ' + t.key);
      });
    },
  },
  {
    name: 'N-583 AC8 routing — every old and new hash resolves to the right page and sub-tab; unknown opens the default',
    fn: function () {
      const src = _n583Src();
      const fn = _n583Fn(src, 'function adminResolveTab', '// N-583 (ADM-D3): the guide card');
      const resolve = new Function('CONFIG', '_adminSub', fn + '\nreturn adminResolveTab;')(CONFIG, { access: 'assignments', datahealth: 'dh-lists' });
      const at = k => { const r = resolve(k); return r.page.key + '/' + r.sub; };
      _assertEqual(['assignments', 'leadership', 'ghost', 'homepage', 'datahealth', 'dh-lists', 'dh-quality', 'dh-people', 'dh-system', 'access', 'overview', 'nope'].map(at), [
        'access/assignments', 'access/leadership', 'access/ghost', 'homepage/homepage', 'datahealth/dh-lists',
        'datahealth/dh-lists', 'datahealth/dh-quality', 'datahealth/dh-people', 'datahealth/dh-system', 'access/assignments', 'overview/overview', 'overview/overview'], 'resolved (N-584: unknown opens Overview)');
      const mem = { access: 'ghost', datahealth: 'dh-system' };
      const r2 = new Function('CONFIG', '_adminSub', fn + '\nreturn adminResolveTab;')(CONFIG, mem);
      _assertEqual([r2('access').sub, r2('datahealth').sub], ['ghost', 'dh-system'], 'a page key reopens its last sub-tab (actions re-render the same sub-tab)');
      _assertEqual(['assignments', 'leadership', 'ghost', 'homepage', 'datahealth', 'dh-lists', 'dh-quality', 'dh-people', 'dh-system'].every(k => src.indexOf('ADMIN_TABS') > -1 && CONFIG.ADMIN_OS.PAGES.flatMap(p => [p.key, ...p.subTabs.map(t => t.key)]).includes(k)), true, 'ADMIN_TABS covers every hash');
    },
  },
  {
    name: 'N-583 AC1/AC9 shell — sidebar has four links (N-584), config loads straight after config.js, no pill row, no inline style in the page render',
    fn: function () {
      if (typeof ALL_HTML === 'undefined') _skip('Needs filesystem access.');
      const h = ALL_HTML['admin.html'];
      _assertEqual((h.match(/class="admin-nav-link" id="tab-/g) || []).length, 4, 'four sidebar links');
      _assertEqual(h.indexOf('id="tab-overview"') > -1 && h.indexOf('id="tab-overview"') < h.indexOf('id="tab-access"'), true, 'Overview first');
      _assertEqual(['tab-access', 'tab-homepage', 'tab-datahealth'].every(id => h.indexOf('id="' + id + '"') > -1), true, 'Access, Homepage, Data Health');
      _assertEqual(h.indexOf('src="js/admin-os-config.js"') > h.indexOf('src="js/config.js"') && h.indexOf('src="js/admin-os-config.js"') < h.indexOf('src="js/os-admin.js"'), true, 'load order');
      const src = _n583Src();
      const render = _n583Fn(src, 'async function renderOsAdminPage', '// N-583: sub-tab click');
      _assertEqual([/btn-filter/.test(render), /style=/.test(render), /filter-group/.test(render)], [false, false, false], 'no pill row, no inline style');
      _assertEqual(/class="admin-page-body"/.test(render) && /eng-tab-strip/.test(render), true, 'body class and sub-tab strip');
    },
  },
  {
    name: 'N-583 AC5 _dhPanel — card with title (task suffix dropped), purpose line, original note folded into a collapsed details',
    fn: function () {
      const src = _n583Src();
      const fn = _n583Fn(src, 'function _dhPanel', '// N-583 (ADM-D2 / ADM-D4)');
      const panel = new Function('CONFIG', 'escHtml', 'escAttr', fn + '\nreturn _dhPanel;')(CONFIG, s => String(s), s => String(s));
      const out = panel('pdpIdentity', '    <h3>Identity (PDP) (N-433)</h3>\n    <p class="dh-note">Long note.</p>\n    <table>BODY</table>');
      _assertEqual(/<div class="dash-panel"/.test(out) && /<h3 class="panel-title">Identity \(PDP\)<\/h3>/.test(out), true, 'card + title without (N-433)');
      _assertEqual(out.indexOf('admin-panel-purpose') > -1 && out.indexOf(CONFIG.ADMIN_OS.PANEL_PURPOSE.pdpIdentity) > -1, true, 'purpose line');
      _assertEqual(/<details class="dh-detail"><summary>How this check works<\/summary><p class="dh-note">Long note\.<\/p><\/details>/.test(out) && !/<details[^>]* open/.test(out), true, 'note folded, collapsed');
      _assertEqual(out.indexOf('<table>BODY</table>') > out.indexOf('</details>'), true, 'body after the note');
      const bare = panel('diagRetention', '<h3>Diagnostics retention</h3><div>BODY</div>');
      _assertEqual(bare.indexOf('<details') === -1 && bare.indexOf('<div>BODY</div>') > -1, true, 'no note, no details');
    },
  },
  {
    name: 'N-583 AC3/AC6 buildDataHealthSubTab — each branch calls only its fetcher and renders exactly its config panels',
    fn: function () {
      const src = _n583Src();
      const body = _n583Fn(src, 'async function buildDataHealthSubTab', '// ── Data Health Tab — render: List Growth');
      const branches = { 'dh-quality': '_dhFetchQuality', 'dh-people': '_dhFetchPeople', 'dh-system': '_dhFetchSystem' };
      const text = {};
      const iq = body.indexOf("key === 'dh-quality'"), ip = body.indexOf("key === 'dh-people'"), is = body.indexOf("key === 'dh-system'"), il = body.indexOf('const data = await _dhFetchLists()');
      _assertEqual(iq > -1 && ip > iq && is > ip && il > is, true, 'branch order');
      text['dh-quality'] = body.slice(iq, ip); text['dh-people'] = body.slice(ip, is); text['dh-system'] = body.slice(is, il); text['dh-lists'] = body.slice(il);
      const fetchers = Object.assign({ 'dh-lists': '_dhFetchLists' }, branches);
      CONFIG.ADMIN_OS.PAGES.find(p => p.key === 'datahealth').subTabs.forEach(t => {
        const calls = (text[t.key].match(/_dhFetch(Lists|Quality|People|System)\(/g) || []);
        _assertEqual(calls, [fetchers[t.key] + '('], t.key + ' calls only its own fetcher');
        _assertEqual((text[t.key].match(/_dhPanel\('(\w+)'/g) || []).map(m => m.slice(10, -1)), t.panels, t.key + ' panels in order');
      });
    },
  },
  {
    name: 'N-583 AC6 fetch split — list growth is recorded only by the Lists fetch; nothing else reads another group; old monolith gone',
    fn: function () {
      const src = _n583HrSrc();
      _assertEqual(src.indexOf('_dhFetchSectionData') + _n583Src().indexOf('_dhFetchSectionData'), -2, '_dhFetchSectionData removed');
      const grab = n => _n583Fn(src, 'async function ' + n + '(', '\n}\n');
      const lists = grab('_dhFetchLists'), quality = grab('_dhFetchQuality'), people = grab('_dhFetchPeople'), system = grab('_dhFetchSystem');
      _assertEqual([/_dhFetchListGrowth\(/.test(lists), /_dhFetchListGrowth\(/.test(quality + people + system)], [true, false], 'growth snapshot only on Lists & capacity');
      _assertEqual([/getSchemaDiffs/.test(lists), /getColumnIndexStatus/.test(lists), /getDiagnostics\(/.test(system), /getGraphMetricRows/.test(system)], [true, true, true, true], 'groups hold their reads');
      _assertEqual([/getDiagnostics|getSchemaDiffs|getListItemCount/.test(quality + people)], [false], 'no cross-group reads');
      _assertEqual(/_dhFetchAnomalies\(\)/.test(quality) && /getPdpIdentityInputs/.test(people) && /getOnboardingPlanInputs/.test(quality), true, 'anomalies and onboarding on Data quality, identity on People');
      _assertEqual(/return \{ ptColumns, pdpIdentity \}/.test(people) && /return \{ diagList, graphMetrics \}/.test(system), true, 'return shapes');
    },
  },
  {
    name: 'N-583 AC7 actions re-render the current sub-tab: renderOsAdminPage("datahealth") resolves through the remembered sub-tab',
    fn: function () {
      const src = _n583Src();
      const render = _n583Fn(src, 'async function renderOsAdminPage', '// N-583: sub-tab click');
      _assertEqual(/_adminSub\[page\.key\] = sub/.test(render) && /_osAdminTab = sub/.test(render), true, 'sub-tab remembered per page');
      _assertEqual(/registerActions\(\{[\s\S]*osaSubTab,/.test(src), true, 'osaSubTab registered');
      _assertEqual(['dhPurgeDiagnostics', 'acknowledgeFunnelFlag', 'seedSlaDefaults', 'applyPdpWorkEmail'].every(n => src.indexOf('function ' + n) > -1), true, 'handlers present');
    },
  },
  {
    name: 'N-583 AC9/AC10 CSS — .eng-tab* defined once, in style.css; admin classes in admin.css',
    fn: function () {
      if (typeof ALL_CSS === 'undefined') _skip('Needs filesystem access.');
      const count = (f, re) => (ALL_CSS[f].match(re) || []).length;
      _assertEqual([count('style.css', /^\.eng-tab-strip \{/gm), count('engagement.css', /^\.eng-tab(-strip|--active)?[ :{]/gm)], [1, 0], 'moved, not copied');
      _assertEqual(count('style.css', /^\.eng-tab:hover/gm) + count('style.css', /^\.eng-tab--active/gm), 2, 'active + hover in style.css');
      ['.admin-page-body', '.admin-guide', '.admin-panel-purpose'].forEach(c => _assertEqual(ALL_CSS['admin.css'].indexOf(c) > -1, true, c + ' in admin.css'));
      _assertEqual(ALL_CSS['style.css'].indexOf('.dh-detail') > -1, true, '.dh-detail in style.css with the other dh- rules');
    },
  },
  {
    name: 'N-585 AC1-AC5 Command Bar admin entries — Admin Dashboard, Access, Homepage, Data Health only; admin-only; all routable',
    fn: function () {
      const adm = CONFIG.COMMAND_BAR_PAGES.filter(p => p.module === 'admin');
      _assertEqual(adm.map(p => p.key + '|' + p.label + '|' + p.href), [
        'overview|Admin Dashboard|admin.html#overview', 'access|Access|admin.html#access',
        'homepage|Homepage|admin.html#homepage', 'datahealth|Data Health|admin.html#datahealth',
      ], 'four entries, labels, hrefs');
      _assertEqual(adm.every(p => p.roles.length === 1 && p.roles[0] === 'admin'), true, 'admin-only gating unchanged');
      _assertEqual(CONFIG.COMMAND_BAR_PAGES.filter(p => p.module === 'admin' && (['assignments', 'leadership', 'ghost'].includes(p.key) || /^dh-/.test(p.key))).length, 0, 'no sub-page entries');
      _assertEqual(adm.every(p => CONFIG.ADMIN_OS.PAGES.some(pg => pg.key === p.key)), true, 'every entry key is a CONFIG.ADMIN_OS page (routable via ADMIN_TABS)');
    },
  }
);
