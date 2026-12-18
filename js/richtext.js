// js/richtext.js — shared rich-text table editor and paste sanitiser (N-346a).
// Loaded after ui-kit.js, and only by the shells that host a `.rb-richtext`
// editor: reporting.html, market-reporting.html, sales.html. Uses toast()
// from ui-kit.js at runtime.

// ── Shared rich-text editor helpers (N-211) ──────────────────────────
// Used by every `.rb-richtext` editor in Newton: Report Builder text blocks,
// Market Report observations, LCI Report observations, briefing pack sections.
// Kept here so there is exactly one table implementation to fix.

// Toggles a rich-text toolbar's button .active states to match the current
// selection. Shared by every `.rb-richtext` editor (Report Builder, Market
// Report, LCI Report, Briefing Pack) so the four can't drift out of sync
// again (N-228) — each caller passes its own toolbar element (found however
// that module scopes it: closest() for multi-instance editors, a fixed id
// for single-instance ones). Buttons are found by their data-rt="<command>"
// (bold, italic, underline, insertUnorderedList, insertOrderedList) and
// data-rt-block="H3"|"P" attributes (N-302a) — each editor's template puts
// those beside its act() call, so nothing here depends on handler text.
// N-359: `doc` is the document to read selection state from (default: the page's
// own). Tests pass a stub — a browser ignores `globalThis.document = …`.
function rtUpdateToolbarState(toolbarEl, doc = document) {
  if (!toolbarEl) return;
  ['bold', 'italic', 'underline'].forEach(cmd => {
    const btn = toolbarEl.querySelector(`button[data-rt="${cmd}"]`);
    if (btn) btn.classList.toggle('active', doc.queryCommandState(cmd));
  });
  const ulBtn = toolbarEl.querySelector('button[data-rt="insertUnorderedList"]');
  const olBtn = toolbarEl.querySelector('button[data-rt="insertOrderedList"]');
  if (ulBtn) ulBtn.classList.toggle('active', doc.queryCommandState('insertUnorderedList'));
  if (olBtn) olBtn.classList.toggle('active', doc.queryCommandState('insertOrderedList'));
  const blockTag = doc.queryCommandValue('formatBlock').toUpperCase();
  const hBtn = toolbarEl.querySelector('button[data-rt-block="H3"]');
  const pBtn = toolbarEl.querySelector('button[data-rt-block="P"]');
  if (hBtn) hBtn.classList.toggle('active', blockTag === 'H3');
  if (pBtn) pBtn.classList.toggle('active', blockTag === 'P' || blockTag === 'DIV' || blockTag === '');
}

// Returns the canonical toolbar button markup. The mousedown preventDefault
// (noop.prevent) is load-bearing: a plain button steals focus on mousedown and
// collapses the selection, and insertHTML — unlike bold/italic — cannot
// recover from that.
function rtTableToolbarButtonHtml() {
  return '<button type="button" title="Insert table"'
       + actOn('mousedown', 'noop.prevent')
       + act('rtInsertTable') + '>&#8862; Table</button>';
}

// Insert a bordered table at the caret. Returns false and toasts if the caret
// is not inside a rich-text editor. Dispatches an `input` event on the host
// editor so each caller's existing oninput persistence path runs unchanged —
// no caller needs its own save handling for tables.
function rtInsertTable(rows, cols) {
  const cfg = (typeof CONFIG !== 'undefined' && CONFIG.BRIEFING_PACK) || {};
  const r = Math.max(2, rows || cfg.TABLE_DEFAULT_ROWS || 3);
  const c = Math.max(1, cols || cfg.TABLE_DEFAULT_COLS || 3);

  const editor = _rtEditorFromSelection();
  if (!editor) {
    toast('Click inside the text area first, then insert a table.', { type: 'error' });
    return false;
  }

  const headCells = Array.from({ length: c }, () => '<th>&nbsp;</th>').join('');
  const bodyRow   = '<tr>' + Array.from({ length: c }, () => '<td>&nbsp;</td>').join('') + '</tr>';
  const html = '<table class="rt-table"><thead><tr>' + headCells + '</tr></thead><tbody>'
             + Array.from({ length: r - 1 }, () => bodyRow).join('')
             + '</tbody></table><p><br></p>';

  document.execCommand('insertHTML', false, html);
  editor.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

// ── Table controls (add/remove rows & columns, delete table) — N-216 ──
// Shared across the same four `.rb-richtext` editors as rtInsertTable above
// (Report Builder, Market Report, LCI Report, briefing pack). One floating
// controls bar, positioned over whichever `.rt-table` currently has
// focus/caret, rather than a per-editor toolbar — kept here for the same
// "exactly one implementation" reason as rtInsertTable above.
let _rtCurrentTable = null;
let _rtCurrentEditor = null;

// Lazily creates (once) and returns the shared floating controls bar.
function _rtTableControlsEl() {
  let el = document.getElementById('rt-table-controls');
  if (!el) {
    el = document.createElement('div');
    el.id = 'rt-table-controls';
    el.className = 'rt-table-controls';
    el.style.display = 'none';
    const tableBtn = (action, label) =>
      '<button type="button"' + actOn('mousedown', 'noop.prevent') + act(action) + '>' + label + '</button>';
    el.innerHTML =
        tableBtn('rtTableAddRow', '+ Row')
      + tableBtn('rtTableRemoveRow', '&minus; Row')
      + tableBtn('rtTableAddCol', '+ Column')
      + tableBtn('rtTableRemoveCol', '&minus; Column')
      + tableBtn('rtTableDeleteTable', '&times; Delete table');
    document.body.appendChild(el);
  }
  return el;
}

// Repositions the controls bar over the currently tracked table. Self-heals
// by hiding if the table has been removed from the document by something
// other than rtTableDeleteTable — e.g. the owning page re-rendered the
// editor out from under an open bar.
function _rtRepositionTableControls() {
  if (!_rtCurrentTable || !document.contains(_rtCurrentTable)) {
    _rtHideTableControls();
    return;
  }
  const el = _rtTableControlsEl();
  el.style.display = 'flex'; // show before measuring — offsetWidth/offsetHeight read 0 while display:none
  const rect = _rtCurrentTable.getBoundingClientRect();
  el.style.top = Math.max(4, rect.top - el.offsetHeight - 4) + 'px';
  const idealLeft = rect.right - el.offsetWidth;
  const maxLeft = window.innerWidth - el.offsetWidth - 4;
  el.style.left = Math.max(4, Math.min(idealLeft, maxLeft)) + 'px';
}

function _rtShowTableControls(table) {
  _rtCurrentTable = table;
  _rtCurrentEditor = table.closest('.rb-richtext');
  _rtRepositionTableControls();
}

function _rtHideTableControls() {
  _rtCurrentTable = null;
  _rtCurrentEditor = null;
  const el = document.getElementById('rt-table-controls');
  if (el) el.style.display = 'none';
}

// Delegated click/keyup handler — same "one document-level listener, check
// with closest()/contains()" pattern as the nav-dropdown outside-click
// handlers in nav.js/mr-nav.js/people-nav.js/sales-nav.js.
function _rtHandleTableFocusEvent(e) {
  if (e.target.closest && e.target.closest('#rt-table-controls')) return;

  // Resolve the actual caret position via the selection, not e.target — for
  // a keyup inside contenteditable, e.target is always the .rb-richtext
  // host itself (the only focusable node), never the descendant the caret
  // is actually in, so e.target.closest() can never find a nested table.
  // Same technique rtInsertTable/rtWrapCallout already use above.
  const sel = window.getSelection();
  const node = sel && sel.rangeCount ? sel.getRangeAt(0).commonAncestorContainer : null;
  const host = node && (node.nodeType === 1 ? node : node.parentElement);
  const table = host && host.closest ? host.closest('table.rt-table') : null;
  const wellFormed = table
    && host.closest('.rb-richtext')
    && table.querySelector('thead')
    && table.querySelector('tbody');

  if (wellFormed) {
    _rtShowTableControls(table);
  } else {
    _rtHideTableControls();
  }
}

// N-262: shared paste sanitizer for every .rb-richtext editor (Report
// Builder, Market Report, LCI Report, briefing pack). Browser default
// paste carries the source's inline font-family/size/colour straight into
// the DOM — the toolbar's execCommand buttons can't undo styling they
// never set, and it round-trips into the PDF/PPTX exports. Strip all
// styling on the way in; keep only the structure the toolbar itself can
// already produce.
const RT_PASTE_ALLOWED_TAGS = new Set(['P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'UL', 'OL', 'LI']);
// Block-level wrappers normalised rather than unwrapped, so separate
// Word/Google-Docs paragraphs (often <div>-wrapped) and pasted headings
// (any level) survive as a break instead of merging into one run of text.
const RT_PASTE_BLOCK_NORMALIZE = { DIV: 'P', H1: 'H3', H2: 'H3', H3: 'H3', H4: 'H3', H5: 'H3', H6: 'H3' };
// N-622: source tags that count as "a block" when deciding whether a whitespace-only
// text node (the newlines between blocks in ChatGPT / Word clipboard HTML) is layout
// noise. Left in, Chrome carries those nodes into the heading shells it creates on paste.
const RT_PASTE_BLOCK_TAGS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'TABLE', 'BLOCKQUOTE', 'PRE', 'HR']);
const RT_PASTE_BLANK = /^[ \t\r\n]*$/; // not \s: a lone &nbsp; is content (Word's blank-paragraph marker), dropped later

// Recursively cleans a parsed clipboard fragment in place. Children are
// resolved before their parent so nested disallowed wrappers (e.g. Google
// Docs' <span style=...><span style=...>text</span></span>) fully
// collapse instead of leaving one level behind.
function _rtCleanPasteNode(node) {
  Array.from(node.childNodes).forEach(child => {
    if (child.nodeType === 1) {
      const tag = child.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE') {
        child.remove();
        return;
      }
      _rtCleanPasteNode(child);
      const normalizeTo = RT_PASTE_BLOCK_NORMALIZE[tag];
      if (normalizeTo) {
        const el = document.createElement(normalizeTo);
        el.append(...child.childNodes);
        child.replaceWith(el);
      } else if (RT_PASTE_ALLOWED_TAGS.has(tag)) {
        Array.from(child.attributes).forEach(attr => child.removeAttribute(attr.name));
      } else {
        child.replaceWith(...child.childNodes);
      }
    } else if (child.nodeType === 8) {
      child.remove();
    } else if (child.nodeType === 3) {
      _rtCleanPasteText(node, child);
    }
  });
}

// N-622: drops whitespace-only text between blocks and turns the newline-plus-indent
// runs in clipboard HTML into a single space.
function _rtCleanPasteText(parent, textNode) {
  const prev = textNode.previousElementSibling || textNode.previousSibling;
  const next = textNode.nextElementSibling || textNode.nextSibling;
  const isBlock = n => !!n && n.nodeType === 1 && RT_PASTE_BLOCK_TAGS.has(n.tagName);
  const container = parent.tagName === 'BODY' || parent.tagName === 'UL' || parent.tagName === 'OL';
  if (RT_PASTE_BLANK.test(textNode.nodeValue) && (container || isBlock(prev) || isBlock(next))) {
    textNode.remove();
    return;
  }
  textNode.nodeValue = textNode.nodeValue.replace(/[ \t\r\n]*\n[ \t\r\n]*/g, ' ');
}

// N-622: runs once on the cleaned fragment. ChatGPT wraps list text in <p> inside <li>
// (one level of block nesting too many for the toolbar's own markup); Word emits blank
// &nbsp; paragraphs for spacing, which our paragraph margins already provide.
function _rtTidyPasteFragment(root) {
  root.querySelectorAll('li').forEach(li => {
    const only = li.children.length === 1 && li.children[0].tagName === 'P' ? li.children[0] : null;
    if (only) only.replaceWith(...only.childNodes);
  });
  root.querySelectorAll('p, h3').forEach(el => {
    if (_rtIsEmptyBlock(el)) el.remove();
  });
}

function _rtPlainTextToHtml(text) {
  const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return esc.split(/\r\n|\r|\n/).map(line => `<p>${line || '<br>'}</p>`).join('');
}

// Delegated paste handler — same document-level pattern as
// _rtHandleTableFocusEvent above.
function _rtHandlePaste(e) {
  const editor = e.target.closest ? e.target.closest('.rb-richtext') : null;
  if (!editor) return;
  e.preventDefault();

  const cd = e.clipboardData || window.clipboardData;
  const html = cd && cd.getData('text/html');
  let cleanHtml;
  if (html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    _rtCleanPasteNode(doc.body);
    _rtTidyPasteFragment(doc.body);
    cleanHtml = doc.body.innerHTML;
  } else {
    cleanHtml = _rtPlainTextToHtml((cd && cd.getData('text/plain')) || '');
  }
  document.execCommand('insertHTML', false, cleanHtml);
  // N-622: Chrome restructures the DOM during insertHTML (pasting inside an <h3> wraps
  // the pasted blocks in clones of it), so the sanitiser alone can't prevent that.
  // Repair afterwards, then re-fire `input` so every caller saves the repaired HTML
  // (the input execCommand fired carries the un-repaired one).
  rtNormalizeEditor(editor);
  editor.dispatchEvent(new Event('input', { bubbles: true }));
}

// ── N-622: post-paste repair and "Clear" formatting ──────────────────
// Tags the editors' own toolbars can produce. Everything else is unwrapped.
const RT_KEEP_TAGS = new Set(['H3', 'P', 'DIV', 'UL', 'OL', 'LI', 'B', 'STRONG', 'I', 'EM', 'U', 'BR']);
const RT_TABLE_TAGS = new Set(['TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD']);
const RT_BLOCK_TAGS_AFTER_WHICH_BR_IS_STRAY = new Set(['P', 'H3', 'UL', 'OL', 'DIV', 'TABLE']);

// An H3/P with no text and nothing that renders (<br>, image, table). A lone &nbsp;
// counts as no text. <p><br></p> is NOT empty: rtInsertTable leaves one after a table.
function _rtIsEmptyBlock(el) {
  return !el.textContent.replace(/\u00a0/g, '').trim() && !el.querySelector('br, img, table');
}

// Unwraps any tag the toolbars can't produce, and strips attributes from the ones they can
// (a <div> keeps its class). Table tags are left exactly as they are.
function _rtStripFormatting(editor) {
  editor.querySelectorAll('*').forEach(el => {
    const tag = el.tagName;
    if (RT_TABLE_TAGS.has(tag)) return;
    if (!RT_KEEP_TAGS.has(tag)) {
      el.replaceWith(...el.childNodes);
      return;
    }
    // A <div> only ever carries a class an editor gave it (the briefing pack's callout):
    // pasted <div>s are turned into <p> by the sanitiser, so no foreign class can arrive on one.
    const divClass = tag === 'DIV' ? el.getAttribute('class') : null;
    Array.from(el.attributes).forEach(a => el.removeAttribute(a.name));
    if (divClass) el.setAttribute('class', divClass);
  });
}

// Chrome's insertHTML into an <h3> leaves <h3><p>…</p></h3> shells: unwrap every
// H3/P that directly contains a block, until none is left.
function _rtUnwrapNestedBlocks(editor) {
  const nested = 'h3:has(> p, > h3, > ul, > ol), p:has(> p, > h3, > ul, > ol)';
  let el = editor.querySelector(nested);
  while (el) {
    el.replaceWith(...el.childNodes);
    el = editor.querySelector(nested);
  }
}

// Whitespace-only text directly under the editor or a list, empty H3/P (outside
// table cells) and a <br> stranded straight after a block.
function _rtDropEmptyAndStray(editor) {
  const blank = n => n.nodeType === 3 && RT_PASTE_BLANK.test(n.nodeValue);
  [editor, ...editor.querySelectorAll('ul, ol')].forEach(box => {
    Array.from(box.childNodes).forEach(n => { if (blank(n) && box.childNodes.length > 1) n.remove(); });
  });
  editor.querySelectorAll('h3, p').forEach(el => {
    if (el.closest('td, th')) return;
    const noText = !el.textContent.replace(/\u00a0/g, '').trim();
    if (el.tagName === 'H3' ? noText : _rtIsEmptyBlock(el)) el.remove();
  });
  Array.from(editor.children).forEach(el => {
    const prev = el.previousElementSibling;
    if (el.tagName === 'BR' && prev && RT_BLOCK_TAGS_AFTER_WHICH_BR_IS_STRAY.has(prev.tagName)) el.remove();
  });
}

// The selection as plain node/offset pairs, or null when it is outside `editor`.
function _rtSaveSelection(editor) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return null;
  const r = sel.getRangeAt(0);
  if (!editor.contains(r.startContainer) || !editor.contains(r.endContainer)) return null;
  return { sc: r.startContainer, so: r.startOffset, ec: r.endContainer, eo: r.endOffset };
}

// Restores a saved selection if both ends survived; otherwise parks the caret at the
// end of the editor so typing never lands outside it.
function _rtRestoreSelection(editor, saved) {
  const size = n => (n.nodeType === 3 ? n.nodeValue.length : n.childNodes.length);
  const r = document.createRange();
  if (saved && saved.sc.isConnected && saved.ec.isConnected) {
    r.setStart(saved.sc, Math.min(saved.so, size(saved.sc)));
    r.setEnd(saved.ec, Math.min(saved.eo, size(saved.ec)));
  } else {
    r.selectNodeContents(editor);
    r.collapse(false);
  }
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
}

// Repairs the structure of a whole `.rb-richtext` editor in place: no heading/paragraph
// shells around blocks, no empty headings or paragraphs, no styling the toolbar didn't
// add. Keeps bold/italic/underline, lists, headings, tables and callouts. Never calls
// editor.normalize(): merging text nodes would invalidate the saved caret.
function rtNormalizeEditor(editor) {
  const saved = _rtSaveSelection(editor);
  _rtStripFormatting(editor);
  _rtUnwrapNestedBlocks(editor);
  _rtDropEmptyAndStray(editor);
  if (saved || document.activeElement === editor) _rtRestoreSelection(editor, saved);
}

// The `.rb-richtext` editor holding the caret, or null.
function _rtEditorFromSelection() {
  const sel = window.getSelection();
  const node = sel && sel.rangeCount ? sel.getRangeAt(0).commonAncestorContainer : null;
  const host = node && (node.nodeType === 1 ? node : node.parentElement);
  return host && host.closest ? host.closest('.rb-richtext') : null;
}

// Toolbar "Clear" button. Same mousedown preventDefault as the Table button, for the
// same reason: a plain button would steal focus and collapse the selection.
function rtClearToolbarButtonHtml() {
  return '<button type="button" title="Clear formatting"'
       + actOn('mousedown', 'noop.prevent')
       + act('rtClearFormatting') + '>Clear</button>';
}

// ── N-622 addendum: Clear on a highlighted selection ─────────────────
const RT_INLINE_FORMAT = 'b, strong, i, em, u';

// Moves a block's contents into a new <p>, dropping bold/italic/underline.
function _rtToPlainParagraph(el) {
  el.querySelectorAll(RT_INLINE_FORMAT).forEach(f => f.replaceWith(...f.childNodes));
  const p = document.createElement('p');
  p.append(...el.childNodes);
  return p;
}

// Replaces the highlighted items of a list with plain paragraphs; items before and after
// stay in lists of the same kind. Returns the new paragraphs.
function _rtPlainListItems(list, hit) {
  const items = Array.from(list.children).filter(li => li.tagName === 'LI');
  const first = items.findIndex(li => hit.has(li));
  if (first < 0) return [];
  const last = items.length - 1 - items.slice().reverse().findIndex(li => hit.has(li));
  const part = arr => {
    if (!arr.length) return [];
    const l = list.cloneNode(false);
    l.append(...arr);
    return [l];
  };
  const paras = items.slice(first, last + 1).map(_rtToPlainParagraph);
  list.replaceWith(...part(items.slice(0, first)), ...paras, ...part(items.slice(last + 1)));
  return paras;
}

// Resets every block the range touches to a plain body paragraph. Tables and callouts
// (a <div> with a class) are left alone. The touched nodes are collected BEFORE anything
// moves, because live ranges collapse as soon as their nodes are detached.
function _rtResetSelection(editor, range) {
  const hit = new Set();
  editor.querySelectorAll(':scope > *, :scope > ul > li, :scope > ol > li').forEach(n => {
    if (range.intersectsNode(n)) hit.add(n);
  });
  const made = [];
  Array.from(editor.children).forEach(el => {
    if (!hit.has(el)) return;
    const tag = el.tagName;
    if (tag === 'UL' || tag === 'OL') {
      made.push(..._rtPlainListItems(el, hit));
    } else if (tag === 'H3' || tag === 'P' || (tag === 'DIV' && !el.className)) {
      const p = _rtToPlainParagraph(el);
      el.replaceWith(p);
      made.push(p);
    }
  });
  if (!made.length) return;
  const r = document.createRange();
  r.setStartBefore(made[0]);
  r.setEndAfter(made[made.length - 1]);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
}

// Toolbar "Clear". With text highlighted: the highlighted lines become plain body text
// (no heading, bold, italic, underline or list). With nothing highlighted: repairs the
// whole box (nested headings, empty lines, stray styling) and leaves real formatting alone.
// Dispatches `input` so each caller's save path runs unchanged.
function rtClearFormatting() {
  const editor = _rtEditorFromSelection();
  if (!editor) {
    toast('Click inside the text area first, then clear formatting.', { type: 'error' });
    return false;
  }
  const range = window.getSelection().getRangeAt(0);
  if (!range.collapsed) _rtResetSelection(editor, range);
  rtNormalizeEditor(editor);
  editor.dispatchEvent(new Event('input', { bubbles: true }));
  toast('Formatting cleared.');
  return true;
}

// N-216 fix: richtext.js is also loaded standalone into a bare Node `vm`
// context with no DOM by tests/run.js (see that file's header comment) —
// top-level document/window calls must not execute there. Same guard
// pattern as graph-client.js's _ssPurgeStaleBuilds() checking for sessionStorage.
if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  document.addEventListener('click', _rtHandleTableFocusEvent);
  document.addEventListener('keyup', _rtHandleTableFocusEvent);
  document.addEventListener('paste', _rtHandlePaste);
  window.addEventListener('scroll', () => { if (_rtCurrentTable) _rtRepositionTableControls(); }, true);
  window.addEventListener('resize', () => { if (_rtCurrentTable) _rtRepositionTableControls(); });
}

// Adds one row of empty cells, one per existing column. Column count is
// always read from thead — the one row guaranteed to exist and to already
// be correct even right after rtTableAddCol runs.
function rtTableAddRow() {
  if (!_rtCurrentTable || !_rtCurrentEditor) return;
  const headRow = _rtCurrentTable.querySelector('thead tr');
  const tbody = _rtCurrentTable.querySelector('tbody');
  if (!headRow || !tbody) return;
  const cols = headRow.children.length;
  const cells = Array.from({ length: cols }, () => '<td>&nbsp;</td>').join('');
  tbody.insertAdjacentHTML('beforeend', '<tr>' + cells + '</tr>');
  _rtCurrentEditor.dispatchEvent(new Event('input', { bubbles: true }));
  _rtRepositionTableControls();
}

// Adds one empty cell to every existing row: a <th> on the header row, a
// <td> on every body row.
function rtTableAddCol() {
  if (!_rtCurrentTable || !_rtCurrentEditor) return;
  const headRow = _rtCurrentTable.querySelector('thead tr');
  if (!headRow) return;
  headRow.insertAdjacentHTML('beforeend', '<th>&nbsp;</th>');
  _rtCurrentTable.querySelectorAll('tbody tr').forEach(row => {
    row.insertAdjacentHTML('beforeend', '<td>&nbsp;</td>');
  });
  _rtCurrentEditor.dispatchEvent(new Event('input', { bubbles: true }));
  _rtRepositionTableControls();
}

// Removes the last row, mirroring rtTableAddRow. A no-op if the table has
// no body rows left to remove.
function rtTableRemoveRow() {
  if (!_rtCurrentTable || !_rtCurrentEditor) return;
  const tbody = _rtCurrentTable.querySelector('tbody');
  if (!tbody || !tbody.lastElementChild) return;
  tbody.lastElementChild.remove();
  _rtCurrentEditor.dispatchEvent(new Event('input', { bubbles: true }));
  _rtRepositionTableControls();
}

// Removes the last column from every row, mirroring rtTableAddCol. Never
// removes the last remaining column — a table needs at least one.
function rtTableRemoveCol() {
  if (!_rtCurrentTable || !_rtCurrentEditor) return;
  const headRow = _rtCurrentTable.querySelector('thead tr');
  if (!headRow || headRow.children.length <= 1) return;
  headRow.lastElementChild.remove();
  _rtCurrentTable.querySelectorAll('tbody tr').forEach(row => {
    if (row.lastElementChild) row.lastElementChild.remove();
  });
  _rtCurrentEditor.dispatchEvent(new Event('input', { bubbles: true }));
  _rtRepositionTableControls();
}

// Removes the table entirely. The trailing <p><br></p> rtInsertTable always
// inserts after the table is left in place — contentEditable still has a
// block to land the caret in, nothing further to clean up.
function rtTableDeleteTable() {
  if (!_rtCurrentTable || !_rtCurrentEditor) return;
  const editor = _rtCurrentEditor;
  _rtCurrentTable.remove();
  _rtHideTableControls();
  editor.dispatchEvent(new Event('input', { bubbles: true }));
}

// N-302a: delegated actions owned by this file (js/actions.js).
registerActions({
  rtInsertTable,
  rtClearFormatting,
  rtTableAddRow,
  rtTableRemoveRow,
  rtTableAddCol,
  rtTableRemoveCol,
  rtTableDeleteTable,
});