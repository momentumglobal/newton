// tests/assert-cc-status.js — N-581 (R4-6d / S-1): CCStatus unique Title. saveCCStatus (home-banner.js) is
// run against stubs: home-banner.js loads on index.html only, so its source text is evaluated here.
// Loads AFTER tests/assertions.js and pushes into ASSERTIONS. Skips when ALL_SOURCES is undefined (tests/index.html).

function _n581Build(stubs) {
  const src = ALL_SOURCES['home-banner.js'];
  const m = /async function saveCCStatus\([\s\S]*?\n\}\r?\n/.exec(src);
  if (!m) throw new Error('saveCCStatus not found in home-banner.js');
  return new Function('createItem', 'updateItem', 'getItems', 'graphIsUniqueClash', '_cacheInvalidate',
    m[0] + '\nreturn saveCCStatus;')(stubs.createItem, stubs.updateItem, stubs.getItems, stubs.graphIsUniqueClash, stubs._cacheInvalidate);
}

function _n581Run(existing, opts) {
  opts = opts || {};
  const calls = [];
  const clash = Object.assign(new Error('One or more fields with unique constraints already has the provided value.'), { status: 400, graphCode: 'invalidRequest' });
  const stubs = {
    createItem: async (list, f) => { calls.push(['create', list, f]); if (opts.createError) throw opts.createError; return { id: '99' }; },
    updateItem: async (list, id, f) => { calls.push(['update', list, id, f]); return null; },
    getItems: async (list) => { calls.push(['get', list]); return opts.reread || []; },
    graphIsUniqueClash: e => !!e && e.status === 400 && e.graphCode === 'invalidRequest' && /unique constraints/i.test(String(e.message || '')),
    _cacheInvalidate: list => calls.push(['invalidate', list]),
  };
  const run = _n581Build(stubs)(existing, 'health', 'red');
  return { calls, clash, run };
}

ASSERTIONS.push(
  {
    name: 'N-581 AC1-2 saveCCStatus: a matching Title -> one update, no create; no match -> one create, no update',
    fn: async function () {
      if (typeof ALL_SOURCES === 'undefined') return;
      let r = _n581Run([{ id: '7', Title: 'health', RAG: 'green' }]);
      await r.run;
      _assertEqual(r.calls, [['update', 'CCStatus', '7', { RAG: 'red' }]], 'update only');
      r = _n581Run([{ id: '8', Title: 'people', RAG: 'green' }]);
      await r.run;
      _assertEqual(r.calls, [['create', 'CCStatus', { Title: 'health', RAG: 'red' }]], 'create only');
    },
  },
  {
    name: 'N-581 AC3-5 saveCCStatus: a unique clash invalidates, re-reads and updates the winner; no row / other errors rethrow',
    fn: async function () {
      if (typeof ALL_SOURCES === 'undefined') return;
      const clash = Object.assign(new Error('One or more fields with unique constraints already has the provided value.'), { status: 400, graphCode: 'invalidRequest' });
      let r = _n581Run([], { createError: clash, reread: [{ id: '5', Title: 'health', RAG: 'amber' }] });
      await r.run;
      _assertEqual(r.calls.map(c => c[0]), ['create', 'invalidate', 'get', 'update'], 'create, invalidate, re-read, update');
      _assertEqual(r.calls[3], ['update', 'CCStatus', '5', { RAG: 'red' }], 'the winner row is updated');
      r = _n581Run([], { createError: clash, reread: [] });
      let thrown = null; try { await r.run; } catch (e) { thrown = e; }
      _assertEqual(thrown === clash, true, 'clash with no row on re-read rethrows the original error');
      _assertEqual(r.calls.some(c => c[0] === 'update'), false, 'and updates nothing');
      const other = Object.assign(new Error('Forbidden'), { status: 403, graphCode: 'accessDenied' });
      r = _n581Run([], { createError: other });
      thrown = null; try { await r.run; } catch (e) { thrown = e; }
      _assertEqual(thrown === other, true, 'other errors rethrow');
      _assertEqual(r.calls.map(c => c[0]), ['create'], 'no re-read, no update');
    },
  },
  {
    name: 'N-581 AC6-7 refreshCCBanner loop uses saveCCStatus once; skip + notification block intact; INDEX_TARGETS lists CCStatus.Title',
    fn: function () {
      if (typeof ALL_SOURCES === 'undefined') return;
      const banner = ALL_SOURCES['home-banner.js'];
      _assertEqual(banner.split('await saveCCStatus(existing, s.title, s.rag)').length - 1, 1, 'one call in the loop');
      _assertEqual(/createItem\('CCStatus'/.test(banner.replace(/async function saveCCStatus[\s\S]*?\n\}\r?\n/, '')), false, 'no raw CCStatus create outside saveCCStatus');
      _assertEqual(banner.indexOf('if (s.skip) continue;') !== -1, true, 'the skip is still honoured');
      _assertEqual(CONFIG.INDEX_TARGETS.some(t => t.list === 'CCStatus' && t.column === 'Title'), true, 'INDEX_TARGETS has CCStatus.Title');
    },
  }
);
