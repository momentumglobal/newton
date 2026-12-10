// tests/lint-load-lists.js - R3-1 (N-470) load-list parity guard.
//
// Every file split touches up to six lists: each shell's <script> tags, tests/run.js
// SOURCE_FILES, tests/index.html, the Readme File Structure / Script Load Order
// (lint-readme-files.js) and CONFIG.MCP.scripts. Only the Readme list was linted, so a split
// file forgotten in a shell, a test list or the MCP list failed silently. Four checks:
//
//   1 sync          the js/ files in run.js SOURCE_FILES and the ../js/ tags in tests/index.html
//                   are the same set (LOAD_LISTS_INDEX_ONLY names the one exemption).
//   2 listed-loaded every file in either test list is loaded by at least one shell.
//   3 exists        every first-party script a shell loads, and every CONFIG.MCP.scripts entry,
//                   exists on disk.
//   4 shell-only    the shell-loaded first-party scripts that are in NEITHER test list (page and
//                   DOM code that is not unit-loaded) must EQUAL LOAD_LISTS_SHELL_ONLY. A new
//                   file therefore forces a decision: add it to run.js + tests/index.html, or add
//                   it to the baseline (say why in the spec). Same ratchet shape as
//                   lint-inline-styles.js: a baseline entry that is now tested, no longer loaded
//                   by a shell, or gone from disk fails too.
//
// "Shell" = every root *.html (pages, Readme, guides, redirect). js/vendor/ is ignored.
//
//   5 pdp-config   (N-475) a shell that loads a first-party script reading CONFIG.PDP must also load
//                   js/pdp-config.js, before the first such script; a shell that loads pdp-config.js but no
//                   reader is flagged too. LOAD_LISTS_PDP_EXEMPT names the files that read CONFIG.PDP but
//                   are loaded on a shell without it because the read is never reached there; a stale
//                   exemption fails (lintPdpConfigLoad below).
//
//   lintLoadLists(data, config)
//     data    { html: ALL_HTML, runFiles: TEST_RUN_FILES, indexHtml: TEST_INDEX_HTML,
//               mcpScripts: CONFIG.MCP.scripts, files: ROOT_FILE_SET, sources: ALL_SOURCES }
//     config  optional { shellOnly: [...], indexOnly: { 'js/x.js': 'reason' }, pdpExempt: { 'js/x.js': 'reason' } }
//     sources is optional: without it check 5 is skipped.
//
// Pure function over data. tests/run.js supplies it; the assertions skip when undefined
// (the browser harness has no filesystem). Reuses _vendorStripHtmlComments from lint-vendor.js
// (loads earlier).

// In tests/index.html but not in run.js SOURCE_FILES, with the reason.
var LOAD_LISTS_INDEX_ONLY = {
  'js/theme-init.js': 'the browser harness applies the theme before it renders; the Node runner has no DOM',
};

// In both test lists but loaded by NO shell, because a Node worker loads them (N-600: the morning digest's scripts, which tools/digest-worker.js
// reads from the checkout), with the reason. Not a way to park dead code: an entry is flagged when a shell now loads the file, when it left a
// test list, and a file missing from disk is left to check 3. So the baseline cannot rot silently.
var LOAD_LISTS_WORKER_ONLY = {
  'js/digest-config.js': 'N-600: CONFIG.DIGEST, loaded by tools/digest-worker.js (never a page)',
  'js/digest-logic.js': 'N-600: digest rules and rendering, loaded by tools/digest-worker.js (never a page)',
  'js/api-digest.js': 'N-600: the digest writer, loaded by tools/digest-worker.js (never a page)',
};

// Shell-loaded first-party scripts that neither test list loads (R3-1 baseline, 18 Nov 2026).
var LOAD_LISTS_SHELL_ONLY = [
  'js/admin-overview.js',   // N-584: page renderer (DOM); its logic is unit-loaded as admin-overview-logic.js
  'js/admin-page.js',
  'js/admin.js',
  'js/api-approvals.js',    // N-597: the Approvals reads and sign-off dispatcher (Graph calls run only when a function is called); the rules are unit-loaded as approvals-logic.js
  'js/api-briefing.js',
  'js/api-checklists.js',
  'js/api-coe.js',
  'js/api-home.js',
  'js/api-market-report.js',
  'js/api-misc.js',
  'js/api-nudge.js',        // N-598: the nudge template reads and the one write (Graph calls run only when a function is called); the rules are unit-loaded as nudge-logic.js
  'js/api-onboarding.js',
  'js/api-orgchart.js',
  'js/api-people-forms.js',
  'js/api-starter-folders.js',
  'js/api-prep.js',         // N-596: the Prep read (a Graph call runs only when the function is called); the rules are unit-loaded as prep-logic.js
  'js/api-risk.js',         // N-594: the Risk reads (Graph calls run only when a function is called); the rules are unit-loaded as risk-logic.js
  'js/api-team.js',         // N-595: the Team reads (Graph calls run only when a function is called); the rules are unit-loaded as team-logic.js
  'js/api-today.js',        // N-593: the Today reads (Graph calls run only when a function is called); the briefing rules are unit-loaded as briefing-logic.js
  'js/app.js',
  'js/auth.js',
  'js/briefing-pack.js',
  'js/bulk-activity.js',
  'js/cc-app.js',
  'js/cc-claude.js',
  'js/cc-nav.js',
  'js/cc-pages.js',
  'js/cc-router.js',
  'js/checklist-admin.js',
  'js/checklists.js',
  'js/claude-app.js',
  'js/claude-nav.js',
  'js/claude-router.js',
  'js/command-bar.js',
  'js/dashboard-company.js',
  'js/dashboard-project-panels.js',
  'js/diag-buffer.js',
  'js/diagnostics.js',
  'js/engagement-forms.js',
  'js/engagement-pages.js',
  'js/forms-placement.js',
  'js/forms-role.js',
  'js/forms-weekly.js',
  'js/forms.js',
  'js/frame-guard.js',
  'js/guide-search.js',
  'js/home-banner.js',
  'js/home.js',
  'js/lci-editor.js',
  'js/lci-excel.js',
  'js/lci-import.js',
  'js/lci-leadmagnet.js',
  'js/lci-link.js',
  'js/lci-pages.js',
  'js/lci-pptx.js',
  'js/lci-report.js',
  'js/lci-sections.js',
  'js/lci-summary.js',
  'js/mobile-actions.js',   // N-597: the Actions tab, Approvals inbox (DOM); its rules are unit-loaded as approvals-logic.js
  'js/mobile-app.js',
  'js/mobile-flag.js',
  'js/mobile-nudge.js',     // N-598: the Nudge templates section and editor (DOM); its rules are unit-loaded as nudge-logic.js
  'js/mobile-nudge-send.js',   // N-599: the Send a nudge section and flow (DOM); its rules are unit-loaded as nudge-logic.js
  'js/mobile-prep.js',      // N-596: the Prep tab (DOM); its rules are unit-loaded as prep-logic.js
  'js/mobile-risk.js',      // N-594: the Risk screen (DOM); its rules are unit-loaded as risk-logic.js
  'js/mobile-team.js',      // N-595: the Team screen (DOM); its rules are unit-loaded as team-logic.js
  'js/mobile-today.js',     // N-593: the Today screen (DOM); its rules are unit-loaded as briefing-logic.js
  'js/mr-app.js',
  'js/mr-nav.js',
  'js/mr-router.js',
  'js/my-momentum-app.js',
  'js/my-momentum-nav.js',
  'js/my-momentum-scorecard.js',
  'js/nav-core.js',
  'js/nav.js',
  'js/notifications.js',
  'js/nudge-return.js',     // N-599: nudge-return.html only (runs at load, finishing the Teams consent redirect); its logic is nudge-auth.js, unit-loaded
  'js/onboarding-admin.js',
  'js/org-chart.js',
  'js/os-admin.js',
  'js/pages.js',
  'js/pdp-admin.js',
  'js/pdp-cycle-admin.js',
  'js/pdp-setup.js',
  'js/pdp-template-editor.js',
  'js/people-app.js',
  'js/people-dashboard.js',
  'js/people-forms.js',
  'js/people-gantt.js',
  'js/people-invoices.js',
  'js/people-nav.js',
  'js/people-payroll.js',
  'js/people-router.js',
  'js/people-tracker.js',
  'js/project-page.js',
  'js/readme-page.js',
  'js/redirect-bridge.js',
  'js/report-builder.js',
  'js/revenue-chart.js',
  'js/role-page.js',
  'js/router.js',
  'js/sales-app.js',
  'js/sales-nav.js',
  'js/sales-pages.js',
  'js/sales-router.js',
  'js/seasonal-fx.js',
  'js/sla-admin.js',
  'js/starter-folders.js',
  'js/survey-app.js',
  'js/survey-router.js',
  'js/survey-widget.js',
  'js/sw-register.js',
];

function _llScriptSrcs(html, prefixRe) {
  var text = _vendorStripHtmlComments(html);
  var re = /<script\b[^>]*?\bsrc\s*=\s*(["'])(.*?)\1/gi;
  var out = [];
  var m;
  while ((m = re.exec(text)) !== null) {
    var src = m[2].replace(prefixRe || /^$/, '');
    if (/^js\//.test(src) && src.indexOf('js/vendor/') !== 0) out.push(src);
  }
  return out;
}

function lintLoadLists(data, config) {
  var cfg = config || {};
  var indexOnly = cfg.indexOnly || LOAD_LISTS_INDEX_ONLY;
  var shellOnlyBase = cfg.shellOnly || LOAD_LISTS_SHELL_ONLY;
  var workerOnly = cfg.workerOnly || LOAD_LISTS_WORKER_ONLY;
  var out = [];
  var files = {};
  (data.files || []).forEach(function (f) { files[f] = true; });

  var loaded = {};   // 'js/x.js' -> [shell names]
  Object.keys(data.html).sort().forEach(function (page) {
    _llScriptSrcs(data.html[page]).forEach(function (src) { (loaded[src] = loaded[src] || []).push(page); });
  });

  var run = {};
  (data.runFiles || []).forEach(function (f) { if (f.indexOf('js/') === 0) run[f] = true; });
  var idx = {};
  _llScriptSrcs(data.indexHtml || '', /^\.\.\//).forEach(function (f) { idx[f] = true; });

  Object.keys(run).sort().forEach(function (f) {
    if (!idx[f]) out.push('tests/run.js SOURCE_FILES lists ' + f + ' but tests/index.html does not load it');
  });
  Object.keys(idx).sort().forEach(function (f) {
    if (!run[f] && !indexOnly[f]) out.push('tests/index.html loads ' + f + ' but tests/run.js SOURCE_FILES does not list it');
  });
  Object.keys(indexOnly).forEach(function (f) {
    if (!idx[f] || run[f]) out.push('LOAD_LISTS_INDEX_ONLY names ' + f + ', which is no longer index.html-only - delete the entry');
  });

  var listed = {};
  Object.keys(run).concat(Object.keys(idx)).forEach(function (f) { listed[f] = true; });
  Object.keys(listed).sort().forEach(function (f) {
    if (!loaded[f] && !workerOnly[f]) out.push(f + ' is in a test list but no shell loads it');
  });
  Object.keys(workerOnly).sort().forEach(function (f) {
    if (!files[f]) return;
    if (loaded[f]) out.push('LOAD_LISTS_WORKER_ONLY names ' + f + ', which is now loaded by ' + loaded[f][0] + ' - delete the entry');
    else if (!run[f] && !idx[f]) out.push('LOAD_LISTS_WORKER_ONLY names ' + f + ', which is in no test list - delete the entry or list it');
  });

  Object.keys(loaded).sort().forEach(function (f) {
    if (!files[f]) out.push(loaded[f][0] + ' loads ' + f + ', which does not exist');
  });
  (data.mcpScripts || []).forEach(function (f) {
    if (!files[f]) out.push('CONFIG.MCP.scripts names ' + f + ', which does not exist');
  });

  var baseSet = {};
  shellOnlyBase.forEach(function (f) { baseSet[f] = true; });
  var current = {};
  Object.keys(loaded).sort().forEach(function (f) {
    if (run[f] || idx[f]) return;
    current[f] = true;
    if (!baseSet[f]) out.push(f + ' is loaded by ' + loaded[f][0] + ' but is in neither test list and not in LOAD_LISTS_SHELL_ONLY - add it to tests/run.js SOURCE_FILES + tests/index.html, or add it to the baseline and say why in the spec');
  });
  shellOnlyBase.forEach(function (f) {
    if (current[f]) return;
    var why = !files[f] ? 'is gone from disk' : (run[f] || idx[f]) ? 'is now in a test list' : 'is no longer loaded by any shell';
    out.push('LOAD_LISTS_SHELL_ONLY names ' + f + ', which ' + why + ' - delete the entry');
  });
  return out.concat(lintPdpConfigLoad(data, cfg.pdpExempt));
}

// Files that read CONFIG.PDP (outside comments) but load on a shell without js/pdp-config.js, with the reason.
var LOAD_LISTS_PDP_EXEMPT = {
  'js/my-momentum-logic.js': 'reads CONFIG.PDP only inside mmScorecardScope, which index.html never calls (N-475)',
};

var LOAD_LISTS_PDP_CONFIG = 'js/pdp-config.js';

function _llReadsPdpConfig(sources, src) {
  var name = src.replace(/^js\//, '');
  if (name === 'pdp-config.js' || typeof sources[name] !== 'string') return false;
  return /\bCONFIG\.PDP\b/.test(_vendorStripJsComments(sources[name]).join('\n'));
}

// Check 5. data { html, sources }; exempt optional (replaces LOAD_LISTS_PDP_EXEMPT). Returns problem strings.
function lintPdpConfigLoad(data, exempt) {
  if (!data.sources) return [];
  var ex = exempt || LOAD_LISTS_PDP_EXEMPT;
  var out = [];
  var loadedWithout = {};   // exempt file -> true when a shell loads it without pdp-config.js
  Object.keys(data.html).sort().forEach(function (page) {
    var srcs = _llScriptSrcs(data.html[page]);
    var cfgAt = srcs.indexOf(LOAD_LISTS_PDP_CONFIG);
    var firstAt = -1;
    var anyReader = false;
    srcs.forEach(function (src, i) {
      if (!_llReadsPdpConfig(data.sources, src)) return;
      anyReader = true;
      if (ex[src]) {
        if (cfgAt < 0) loadedWithout[src] = true;
        return;
      }
      if (firstAt < 0) firstAt = i;
    });
    if (firstAt >= 0 && cfgAt < 0) {
      out.push(page + ' loads ' + srcs[firstAt] + ' (reads CONFIG.PDP) but not ' + LOAD_LISTS_PDP_CONFIG + ' - add the script tag before it');
    } else if (firstAt >= 0 && cfgAt > firstAt) {
      out.push(page + ' loads ' + LOAD_LISTS_PDP_CONFIG + ' after ' + srcs[firstAt] + ', which reads CONFIG.PDP - move it before the first PDP script');
    } else if (cfgAt >= 0 && !anyReader) {
      out.push(page + ' loads ' + LOAD_LISTS_PDP_CONFIG + ' but no script that reads CONFIG.PDP - remove the tag');
    }
  });
  Object.keys(ex).sort().forEach(function (f) {
    if (!_llReadsPdpConfig(data.sources, f)) {
      out.push('LOAD_LISTS_PDP_EXEMPT names ' + f + ', which no longer reads CONFIG.PDP - delete the entry');
    } else if (!loadedWithout[f]) {
      out.push('LOAD_LISTS_PDP_EXEMPT names ' + f + ', which every shell now loads with ' + LOAD_LISTS_PDP_CONFIG + ' - delete the entry');
    }
  });
  return out;
}