// js/mobile-nudge.js — Director Mobile Actions tab: the Nudge templates section and the template editor (N-598 / MOB-8)
// The DOM side. The rules are nudge-logic.js, the reads and the one write api-nudge.js, the copy and limits CONFIG.NUDGE. Loaded on
// mobile.html only, before mobile-actions.js, which lists this section after Approvals (_MACT_SECTIONS) and calls mobileNudgeKick()
// once it has painted. The section keeps its own read and error state, so a failed Approvals read never hides templates and the
// reverse. Every late paint targets a node found at paint time and does nothing when it is gone. There is no send here (N-599) and no
// delete: a template is switched off with Active.

let _mNudState = null;   // { phase: 'loading' | 'ok' | 'error', templates, error }
let _mNudLoad = null;    // the read in flight
let _mNudEdit = null;    // the open editor: { id, name, body, active, dirty, busy, confirming, wrap }

function _mNudT(key, vals) {
  const s = CONFIG.NUDGE.TEXT[key];
  return vals ? String(s).replace(/\{(\w+)\}/g, (m, k) => (vals[k] !== undefined ? vals[k] : m)) : s;
}

const _MNUD_CHEV = '<svg class="m-act-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';

// === The section in the Actions list ===

function _mNudRowHtml(t) {
  const first = String(t.body).split('\n')[0];
  return `<button class="m-act-row${t.active ? '' : ' m-nudge-off'}"${act('mobileNudgeOpen', t.id)}><span class="m-act-main">` +
    `<span class="m-act-name">${escHtml(t.name)}</span>` +
    `<span class="m-act-meta m-nudge-first">${escHtml(first)}</span>` +
    `<span class="m-act-chips"><span class="m-act-chip"><span class="m-an-dot m-an-dot--${t.active ? 'green' : 'grey'}" aria-hidden="true"></span>${escHtml(_mNudT(t.active ? 'activeChip' : 'offChip'))}</span></span>` +
    `</span>${_MNUD_CHEV}</button>`;
}

// The inside of the section, from the state alone.
function _mNudInnerHtml() {
  const st = _mNudState;
  const head = `<div class="m-section-header">${escHtml(_mNudT('sectionTitle'))}${st && st.phase === 'ok' ? ` (${st.templates.length})` : ''}</div>`;
  if (!st || st.phase === 'loading') return head + `<p class="m-act-empty">${escHtml(_mNudT('pending'))}</p>`;
  if (st.phase === 'error') return head + mobilePageError(st.error || _mNudT('loadError'), ['mobileNudgeRetry']);
  const rows = nudgeOrder(st.templates, { activeFirst: true });
  return head + `<button class="m-btn-secondary m-nudge-new"${act('mobileNudgeNew')}>${escHtml(_mNudT('newButton'))}</button>` +
    (rows.length ? rows.map(_mNudRowHtml).join('') : `<p class="m-act-empty">${escHtml(_mNudT('empty'))}</p>`);
}

// The whole section, drawn by mobile-actions.js from its ordered list.
function mobileNudgeSectionHtml() {
  return `<div class="m-nudge-section">${_mNudInnerHtml()}</div>`;
}

function _mNudRepaint() {
  document.querySelectorAll('.m-nudge-section').forEach(el => { el.innerHTML = _mNudInnerHtml(); });
}

// Read the templates once per visit to the tab (a fresh read after every save and on Retry / pull-to-refresh).
function _mNudRead() {
  if (_mNudLoad) return _mNudLoad;
  _mNudState = { phase: 'loading', templates: [], error: '' };
  const load = getNudgeTemplates().then(templates => {
    if (_mNudLoad === load) { _mNudState = { phase: 'ok', templates, error: '' }; _mNudLoad = null; }
  }, e => {
    console.warn('Nudge templates: could not load', e && e.message);
    if (_mNudLoad === load) { _mNudState = { phase: 'error', templates: [], error: (e && e.message) || '' }; _mNudLoad = null; }
  }).then(_mNudRepaint);
  _mNudLoad = load;
  return load;
}

// Called by mobile-actions.js after it paints the list: starts the read the first time (or after a reset).
function mobileNudgeKick() {
  if (_mNudState || _mNudLoad) return;
  _mNudRead();
  _mNudRepaint();
}

// Pull-to-refresh on the tab: forget the templates so the next kick reads again.
function mobileNudgeReset() {
  _mNudState = null;
  _mNudLoad = null;
}

// === The editor ===

function _mNudFind(id) {
  const st = _mNudState;
  return st && st.templates ? st.templates.find(t => t.id === String(id)) || null : null;
}

function _mNudCounter() {
  return _mNudT('counter', { n: String(_mNudEdit.body.length), max: CONFIG.NUDGE.LIMITS.BODY });
}

// The preview is the message as Teams will show it (N-599: nudgeHtml turns a typed <br> and a newline into a line break, escapes the rest).
function _mNudPreviewHtml() {
  const r = nudgeFill(_mNudEdit.body, nudgeSampleContext());
  // A token the sample does not know (a typo): show the message as typed so it is visible, Save will name it.
  return nudgeHtml(r.blocked.length ? String(_mNudEdit.body) : r.text);
}

function _mNudChipsHtml() {
  return CONFIG.NUDGE.PLACEHOLDERS.map(p => `<button type="button" class="m-nudge-chip"${act('mobileNudgeInsert', p.key)}>${escHtml(p.label)}</button>`).join('');
}

function _mNudActionsHtml() {
  const e = _mNudEdit;
  if (e.confirming) {
    return `<p class="m-act-note">${escHtml(_mNudT('discardAsk'))}</p>` +
      `<button class="m-btn-primary"${act('mobileNudgeDiscard')}>${escHtml(_mNudT('discard'))}</button>` +
      `<button class="m-btn-secondary m-act-cancel"${act('mobileNudgeKeep')}>${escHtml(_mNudT('keep'))}</button>`;
  }
  return `<button class="m-btn-primary"${act('mobileNudgeSave')}${e.busy ? ' disabled' : ''}>${escHtml(_mNudT(e.busy ? 'saving' : 'save'))}</button>` +
    `<button class="m-btn-secondary m-act-cancel"${act('mobileNudgeCancel')}${e.busy ? ' disabled' : ''}>${escHtml(_mNudT('cancel'))}</button>`;
}

function _mNudEditorHtml() {
  const e = _mNudEdit;
  return `<div class="m-act-head"><div class="m-act-head-name">${escHtml(e.id ? e.name || '' : _mNudT('newTitle'))}</div></div>` +
    `<div class="m-form-group"><label class="m-label">${escHtml(_mNudT('nameLabel'))}</label>` +
    `<input class="m-input m-nudge-name" type="text" maxlength="${escHtml(String(CONFIG.NUDGE.LIMITS.NAME))}" value="${escHtml(e.name)}"${actOn('input', 'mobileNudgeName', ACT_VALUE)}></div>` +
    `<div class="m-form-group"><label class="m-label">${escHtml(_mNudT('bodyLabel'))}</label>` +
    `<textarea class="m-input m-nudge-body" rows="6"${actOn('input', 'mobileNudgeBody', ACT_VALUE)}>${escHtml(e.body)}</textarea>` +
    `<div class="m-form-hint m-nudge-counter">${escHtml(_mNudCounter())}</div>` +
    `<div class="m-nudge-chips-label">${escHtml(_mNudT('chipsLabel'))}</div><div class="m-nudge-chips">${_mNudChipsHtml()}</div></div>` +
    `<div class="m-form-group"><div class="m-label">${escHtml(_mNudT('previewLabel'))}</div><div class="m-act-card m-nudge-preview">${_mNudPreviewHtml()}</div></div>` +
    `<div class="m-form-group"><label class="m-nudge-toggle"><input type="checkbox" class="m-nudge-active"${e.active ? ' checked' : ''}${actOn('change', 'mobileNudgeActive', ACT_CHECKED)}> ${escHtml(_mNudT('activeLabel'))}</label></div>` +
    `<div class="m-form-error m-nudge-error" hidden></div>` +
    `<div class="m-nudge-actions">${_mNudActionsHtml()}</div>`;
}

// The renderer handed to mobileOpenDetail: fills the container it is given (the single column or the detail pane). id '' = a new one.
async function mobileNudgeEditor(container, id) {
  const wrap = document.createElement('div');
  wrap.className = 'm-nudge-editor';
  container.innerHTML = '';
  container.appendChild(wrap);
  const t = id ? _mNudFind(id) : null;
  if (id && !t) { wrap.innerHTML = `<p class="m-act-empty">${escHtml(_mNudT('notFound'))}</p>`; _mNudEdit = null; return; }
  // A fold / unfold repaints the same editor: keep what was typed.
  if (!_mNudEdit || _mNudEdit.id !== (id ? String(id) : '')) {
    _mNudEdit = { id: id ? String(id) : '', name: t ? t.name : '', body: t ? t.body : '', active: t ? t.active : true, dirty: false, busy: false, confirming: false, wrap };
  }
  _mNudEdit.wrap = wrap;
  wrap.innerHTML = _mNudEditorHtml();
}

function _mNudNode(sel) {
  const e = _mNudEdit;
  return e && e.wrap && e.wrap.isConnected ? e.wrap.querySelector(sel) : null;
}

function _mNudPaintLive() {
  const c = _mNudNode('.m-nudge-counter');
  if (c) c.textContent = _mNudCounter();
  const p = _mNudNode('.m-nudge-preview');
  if (p) p.innerHTML = _mNudPreviewHtml();
  const err = _mNudNode('.m-nudge-error');
  if (err) err.hidden = true;
}

function _mNudPaintActions() {
  const a = _mNudNode('.m-nudge-actions');
  if (a) a.innerHTML = _mNudActionsHtml();
}

// === Actions ===

function mobileNudgeOpen(id) {
  const t = _mNudFind(id);
  _mNudEdit = null;
  mobileOpenDetail(t ? t.name : _mNudT('newTitle'), mobileNudgeEditor, String(id));
}

function mobileNudgeNew() {
  _mNudEdit = null;
  mobileOpenDetail(_mNudT('newTitle'), mobileNudgeEditor, '');
}

function mobileNudgeName(v) {
  if (!_mNudEdit) return;
  _mNudEdit.name = String(v);
  _mNudEdit.dirty = true;
}

function mobileNudgeBody(v) {
  if (!_mNudEdit) return;
  _mNudEdit.body = String(v);
  _mNudEdit.dirty = true;
  _mNudPaintLive();
}

function mobileNudgeActive(checked) {
  if (!_mNudEdit) return;
  _mNudEdit.active = !!checked;
  _mNudEdit.dirty = true;
}

// Insert a placeholder token at the cursor (or the end).
function mobileNudgeInsert(key) {
  const ta = _mNudNode('.m-nudge-body');
  if (!_mNudEdit || !ta || !nudgeKnownKeys().includes(key)) return;
  const token = '{' + key + '}';
  const s = typeof ta.selectionStart === 'number' ? ta.selectionStart : ta.value.length;
  const e = typeof ta.selectionEnd === 'number' ? ta.selectionEnd : s;
  ta.value = ta.value.slice(0, s) + token + ta.value.slice(e);
  if (ta.setSelectionRange) ta.setSelectionRange(s + token.length, s + token.length);
  ta.focus();
  mobileNudgeBody(ta.value);
}

async function mobileNudgeSave() {
  const e = _mNudEdit;
  if (!e || e.busy) return;
  const v = nudgeValidate({ name: e.name, body: e.body });
  if (!v.ok) {
    const err = _mNudNode('.m-nudge-error');
    if (err) { err.textContent = v.errors.name || v.errors.body; err.hidden = false; }
    return;
  }
  e.busy = true;
  _mNudPaintActions();
  try {
    await saveNudgeTemplate({ id: e.id, name: e.name, body: e.body, active: e.active });
  } catch (x) {
    console.warn('Nudge templates: save failed', x && x.message);
    e.busy = false;
    _mNudPaintActions();
    mobileToast((x && x.message) || _mNudT('saveFailed'), { type: 'error' });
    return;
  }
  mobileToast(_mNudT('saved'));
  _mNudEdit = null;
  mobileNudgeReset();
  mobileBack();
}

// Cancel: leaves at once when nothing changed, asks once when something did.
function mobileNudgeCancel() {
  const e = _mNudEdit;
  if (!e || e.busy) return;
  if (e.dirty) { e.confirming = true; _mNudPaintActions(); return; }
  _mNudEdit = null;
  mobileBack();
}

function mobileNudgeDiscard() {
  _mNudEdit = null;
  mobileBack();
}

function mobileNudgeKeep() {
  if (!_mNudEdit) return;
  _mNudEdit.confirming = false;
  _mNudPaintActions();
}

function mobileNudgeRetry() {
  mobileNudgeReset();
  mobileRenderShell();
}

registerActions({ mobileNudgeOpen, mobileNudgeNew, mobileNudgeName, mobileNudgeBody, mobileNudgeActive, mobileNudgeInsert, mobileNudgeSave, mobileNudgeCancel, mobileNudgeDiscard, mobileNudgeKeep, mobileNudgeRetry });
