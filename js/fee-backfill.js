// js/fee-backfill.js — N-623 (REV-1) one-off: Exec Search / MG AI fee backfill.
// Until N-623 the retainer and placement fee sat on the Project Team (Assignments) row. Revenue now
// reads them from each RoleHeadcount row (headcountFeeEvents, revenue-logic.js), so this tool copies
// the existing assignment fees onto headcount. Admin > Data Health > People & access data, inside the
// Project Team report panel (os-admin.js appends feeBackfillSectionHtml()). admin.html is Admin only.
// Preview first: nothing is written until Apply. Each row's headcount is picked from that project's
// headcount with no fees yet (pre-picked when there is exactly one); a headcount fee already set is
// never overwritten, each headcount is used at most once per run, and it is safe to run again.
// Retired by N-624 once it has run in production: delete this file, its assertions, its admin.html /
// tests entries and the Readme / guide text.
// Loads on admin.html only, after os-admin.js. planHeadcountFeeBackfill / feeBackfillWrites /
// feeBackfillCsvRows are pure (tests/assert-revenue.js). Reads and writes go through getAssignments
// (api-people.js), getAllRoles / getProjects (api.js), getAllHeadcount / updateHeadcount
// (api-headcount.js). Nothing runs at load except registerActions.

const FEE_BACKFILL_SKIP = '-';   // the picker's "— Skip —" value
const FEE_BACKFILL_CSV_COLUMNS = [
  { key: 'person',    label: 'Person' },
  { key: 'project',   label: 'Project' },
  { key: 'start',     label: 'Assignment start' },
  { key: 'end',       label: 'Assignment end' },
  { key: 'retainer',  label: 'Retainer' },
  { key: 'placement', label: 'Placement fee' },
  { key: 'headcount', label: 'Headcount' },
  { key: 'outcome',   label: 'Outcome' },
];

// A fee to copy: a positive number to the penny, else null.
function _fbFee(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

// A headcount fee counts as unset when it is blank (null / undefined / '').
function _fbUnset(v) {
  return v === null || v === undefined || String(v).trim() === '';
}

// One plan row per non-forecast split-fee assignment carrying a fee. Candidates are the assignment's
// project headcount with BOTH fees unset. state: 'ready' (has candidates) | 'no-headcount' (no
// ProjectID or no candidate: listed in the CSV only). defaultPick: the only candidate, else null — and
// only for the first such row when two rows share that one candidate (two people on one search: the
// fees go on the headcount once, never twice).
function planHeadcountFeeBackfill(assignments, headcount, roles, projects) {
  const projById = new Map((projects || []).filter(Boolean).map(p => [String(p.id), p]));
  const roleById = new Map((roles || []).filter(Boolean).map(r => [String(r.id), r]));
  const rows = [];
  (assignments || []).forEach(a => {
    if (!a || isForecastAssignment(a) || !isSplitFeeAssignment(a)) return;
    const retainer = _fbFee(a.RetainerFee), placement = _fbFee(a.PlacementFee);
    if (retainer === null && placement === null) return;
    const pid = positiveLookupId(a.ProjectID);
    const project = pid ? projById.get(String(pid)) : null;
    const candidates = !pid ? [] : (headcount || [])
      .filter(hc => hc && String(hc.ProjectID) === String(pid) && _fbUnset(hc.RetainerFee) && _fbUnset(hc.PlacementFee))
      .map(hc => {
        const role = roleById.get(String(hc.RoleID));
        const roleLabel = role ? headcountRoleLabel(role) : 'Role ' + hc.RoleID;
        return {
          id:     String(hc.id),
          roleId: Number(hc.RoleID),
          seq:    Number(hc.Sequence) || 0,
          label:  `${roleLabel} — ${hc.Title || headcountLabel(hc.Sequence)} (${spDateIn(hc.OpenDate) || 'no Open Date'})`,
          roleLabel,
        };
      })
      .sort((x, y) => x.roleLabel.localeCompare(y.roleLabel) || x.seq - y.seq);
    rows.push({
      id:          String(a.id),
      person:      a.EmployeeName || '',
      project:     project ? (project.CustomerName || '') : (a.Customer || ''),
      projectId:   pid ? String(pid) : '',
      start:       spDateIn(a.StartDate) || '',
      end:         spDateIn(a.EndDate) || '',
      retainer,
      placement,
      candidates,
      defaultPick: null,
      state:       candidates.length ? 'ready' : 'no-headcount',
    });
  });
  rows.sort((x, y) => x.project.localeCompare(y.project) || x.person.localeCompare(y.person) || x.id.localeCompare(y.id));
  const defaulted = new Set();
  rows.forEach(r => {
    if (r.candidates.length !== 1 || defaulted.has(r.candidates[0].id)) return;
    r.defaultPick = r.candidates[0].id;
    defaulted.add(r.defaultPick);
  });
  return {
    rows,
    summary: {
      total:       rows.length,
      ready:       rows.filter(r => r.state === 'ready').length,
      prePicked:   rows.filter(r => r.defaultPick).length,
      noHeadcount: rows.filter(r => r.state === 'no-headcount').length,
    },
  };
}

// The headcount a row will use: the admin's pick, else the default. null = none, SKIP = skipped.
function feeBackfillPickFor(row, picks) {
  const p = picks && Object.prototype.hasOwnProperty.call(picks, row.id) ? picks[row.id] : undefined;
  return p === undefined || p === '' ? row.defaultPick : p;
}

// The writes for a plan + picks against the headcount as it stands NOW (read fresh at Apply). Fill
// blanks only; each headcount once. Returns { writes: [{ rowId, headcountId, roleId, fields }],
// outcomes: { rowId: text } } — an outcome for every plan row.
function feeBackfillWrites(plan, picks, headcountNow) {
  const hcById = new Map((headcountNow || []).filter(Boolean).map(hc => [String(hc.id), hc]));
  const used = new Set();
  const writes = [];
  const outcomes = {};
  (plan && plan.rows || []).forEach(row => {
    if (row.state !== 'ready') { outcomes[row.id] = 'Skip — no headcount'; return; }
    const pick = feeBackfillPickFor(row, picks);
    if (pick === FEE_BACKFILL_SKIP) { outcomes[row.id] = 'Skipped'; return; }
    if (!pick) { outcomes[row.id] = 'Not chosen'; return; }
    if (!row.candidates.some(c => c.id === String(pick))) { outcomes[row.id] = 'Not chosen'; return; }
    if (used.has(String(pick))) { outcomes[row.id] = 'Headcount already used in this run'; return; }
    const hc = hcById.get(String(pick));
    if (!hc || String(hc.ProjectID) !== row.projectId) { outcomes[row.id] = 'Headcount no longer on this project'; return; }
    const fields = {};
    if (row.retainer !== null && _fbUnset(hc.RetainerFee)) fields.RetainerFee = row.retainer;
    if (row.placement !== null && _fbUnset(hc.PlacementFee)) fields.PlacementFee = row.placement;
    used.add(String(pick));
    if (!Object.keys(fields).length) { outcomes[row.id] = 'Headcount already has fees — nothing written'; return; }
    writes.push({ rowId: row.id, headcountId: String(pick), roleId: Number(hc.RoleID), fields });
    outcomes[row.id] = 'To write';
  });
  return { writes, outcomes };
}

// Every plan row with its outcome, for the CSV. picks decide the Headcount column.
function feeBackfillCsvRows(plan, picks, outcomes) {
  return (plan && plan.rows || []).map(row => {
    const pick = feeBackfillPickFor(row, picks);
    const c = row.candidates.find(x => x.id === String(pick));
    return {
      person: row.person, project: row.project, start: row.start, end: row.end,
      retainer: row.retainer === null ? '' : row.retainer, placement: row.placement === null ? '' : row.placement,
      headcount: c ? c.label : '',
      outcome: (outcomes && outcomes[row.id]) || (row.state === 'ready' ? 'Not applied' : 'Skip — no headcount'),
    };
  });
}

// ── Panel (Admin > Data Health) ─────────────────────────────────────
let _fb = { plan: null, picks: {}, outcomes: null, result: null };

function feeBackfillSectionHtml() {
  return `
    <h4>Exec Search / MG AI fee backfill (N-623)</h4>
    <p class="dh-note">
      One-off. Revenue for Exec Search and MG AI now comes from the retainer and placement fee on each headcount
      (Role page), not from Project Team rows. This copies the fees still on Project Team rows onto a headcount
      on the same project. Preview first: nothing is written until Apply. Only headcount with no fees yet are
      offered, a fee already on a headcount is never overwritten, each headcount is used once, and it is safe to run again.
    </p>
    <p><button class="btn-secondary"${act('runFeeBackfillPreview')}>Preview fee backfill</button></p>
    ${_fbResultHtml()}${_fbPreviewHtml()}`;
}

function _fbResultHtml() {
  const r = _fb.result;
  if (!r) return '';
  const failed = r.failed ? ` <span class="dh-badge dh-badge-danger">${r.failed.toLocaleString('en-GB')} failed</span>` : '';
  return `<p>Last apply: ${r.written.toLocaleString('en-GB')} headcount written.${failed}
    <button class="btn-secondary"${act('downloadFeeBackfillCsv')}>Download CSV</button></p>`;
}

function _fbMoney(v) {
  return v === null ? '—' : '£' + v.toLocaleString('en-GB', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
}

function _fbPreviewHtml() {
  const plan = _fb.plan;
  if (!plan) return '';
  const s = plan.summary;
  const ready = plan.rows.filter(r => r.state === 'ready');
  const taken = _fbTakenBy();
  const body = ready.map(r => {
    const pick = feeBackfillPickFor(r, _fb.picks);
    const options = r.candidates.map(c => {
      const other = taken.get(c.id);
      const disabled = other && other !== r.id ? ' disabled' : '';
      return `<option value="${escAttr(c.id)}"${c.id === pick ? ' selected' : ''}${disabled}>${escHtml(c.label)}</option>`;
    }).join('');
    return `
        <tr>
          <td>${escHtml(r.person)}</td>
          <td>${escHtml(r.project)}</td>
          <td>${escHtml(r.start || '—')} – ${escHtml(r.end || '—')}</td>
          <td>${escHtml(_fbMoney(r.retainer))}</td>
          <td>${escHtml(_fbMoney(r.placement))}</td>
          <td>
            <select data-fb-row="${escAttr(r.id)}"${actOn('change', 'setFeeBackfillPick', r.id, ACT_VALUE)}>
              <option value="">— Choose —</option><option value="${FEE_BACKFILL_SKIP}"${pick === FEE_BACKFILL_SKIP ? ' selected' : ''}>— Skip —</option>${options}
            </select>
          </td>
        </tr>`;
  }).join('');
  const line = (label, n) => `
        <tr><td>${label}</td><td>${n.toLocaleString('en-GB')}</td></tr>`;
  return `
    <h5>Preview</h5>
    <div class="table-scroll">
    <table class="data-table dh-table">
      <thead><tr><th>Check</th><th>Project Team rows</th></tr></thead>
      <tbody>${line('Split-fee rows with a fee', s.total)}${line('Headcount picked for you (one candidate)', s.prePicked)}${line('Need your pick (below)', s.ready - s.prePicked)}${line('No headcount to take the fees (CSV only)', s.noHeadcount)}
      </tbody>
    </table>
    </div>
    ${ready.length ? `
    <p class="dh-note">Choose the headcount each row's fees belong to. A headcount picked on one row is not offered on another. Rows left on "— Choose —" are not written and are listed again next time.</p>
    <div class="table-scroll">
    <table class="data-table dh-table-tight">
      <thead><tr><th>Person</th><th>Project</th><th>Assignment dates</th><th>Retainer</th><th>Placement fee</th><th>Headcount</th></tr></thead>
      <tbody>${body}
      </tbody>
    </table>
    </div>` : ''}
    <p>
      ${ready.length ? `<button class="btn-primary"${act('applyFeeBackfill')}>Apply</button>` : '<span class="dh-muted">Nothing to write.</span>'}
      <button class="btn-secondary"${act('downloadFeeBackfillCsv')}>Download CSV</button>
    </p>`;
}

// headcount id -> the plan row that currently holds it (picks and defaults).
function _fbTakenBy() {
  const taken = new Map();
  if (!_fb.plan) return taken;
  _fb.plan.rows.forEach(r => {
    if (r.state !== 'ready') return;
    const pick = feeBackfillPickFor(r, _fb.picks);
    if (pick && pick !== FEE_BACKFILL_SKIP && !taken.has(String(pick))) taken.set(String(pick), r.id);
  });
  return taken;
}

async function _fbReadInputs() {
  ['Assignments', 'RoleHeadcount', 'Roles', 'Projects'].forEach(l => _cacheInvalidate(l));
  const [assignments, headcount, roles, projects] = await Promise.all([
    getAssignments({}), getAllHeadcount(), getAllRoles(), getProjects(false)]);
  return { assignments, headcount, roles, projects };
}

async function runFeeBackfillPreview() {
  const btn = event?.target;   // N-106: capture synchronously
  setButtonLoading(btn);
  try {
    const i = await _fbReadInputs();
    _fb = { plan: planHeadcountFeeBackfill(i.assignments, i.headcount, i.roles, i.projects), picks: {}, outcomes: null, result: null };
    await renderOsAdminPage('datahealth');
  } catch (e) {
    clearButtonLoading(btn);
    toast('Error reading the fee backfill data: ' + e.message, { type: 'error' });
  }
}

// Stores the choice, then disables that headcount in every other row's picker (no re-render).
function setFeeBackfillPick(rowId, value) {
  _fb.picks[rowId] = value;
  const taken = _fbTakenBy();
  document.querySelectorAll('select[data-fb-row]').forEach(sel => {
    const row = sel.getAttribute('data-fb-row');
    sel.querySelectorAll('option').forEach(o => {
      if (!o.value || o.value === FEE_BACKFILL_SKIP) return;
      const holder = taken.get(o.value);
      o.disabled = !!holder && holder !== row;
    });
  });
}

async function applyFeeBackfill() {
  const btn = event?.target;
  if (!_fb.plan) { toast('Run Preview first.', { type: 'error' }); return; }
  let planned;
  setButtonLoading(btn);
  try {
    _cacheInvalidate('RoleHeadcount');
    planned = feeBackfillWrites(_fb.plan, _fb.picks, await getAllHeadcount());   // fresh: fill blanks only
  } catch (e) {
    clearButtonLoading(btn);
    toast('Error reading headcount: ' + e.message, { type: 'error' });
    return;
  }
  clearButtonLoading(btn);
  if (!planned.writes.length) {
    _fb.outcomes = planned.outcomes;
    toast('Nothing to write.');
    return;
  }
  if (!(await confirmModal({
    title:        'Write headcount fees',
    message:      `Write fees to ${planned.writes.length} headcount. A fee already on a headcount is never overwritten.`,
    confirmLabel: 'Write',
  }))) return;
  setButtonLoading(btn);
  const outcomes = Object.assign({}, planned.outcomes);
  let written = 0, failed = 0;
  for (const w of planned.writes) {
    try {
      await updateHeadcount(Number(w.headcountId), w.roleId, w.fields);
      outcomes[w.rowId] = 'Written';
      written++;
    } catch (e) {
      console.warn('N-623: fee backfill write failed for headcount ' + w.headcountId, e);
      outcomes[w.rowId] = 'Failed: ' + (e && e.message ? e.message : 'error');
      failed++;
    }
  }
  _fb.outcomes = outcomes;
  _fb.result = { written, failed, csvRows: feeBackfillCsvRows(_fb.plan, _fb.picks, outcomes) };
  _fb.plan = null;
  _fb.picks = {};
  toast(failed ? `Wrote ${written} headcount; ${failed} failed — see the CSV.` : `Wrote ${written} headcount.`,
    { type: failed ? 'error' : 'success' });
  await renderOsAdminPage('datahealth');
}

function downloadFeeBackfillCsv() {
  const rows = _fb.plan ? feeBackfillCsvRows(_fb.plan, _fb.picks, _fb.outcomes) : (_fb.result ? _fb.result.csvRows : null);
  if (!rows) { toast('Run Preview first.', { type: 'error' }); return; }
  const blob = new Blob(['\uFEFF' + ptToCsv(FEE_BACKFILL_CSV_COLUMNS, rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `newton-fee-backfill-${localDayISO()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

registerActions({
  runFeeBackfillPreview,
  setFeeBackfillPick,
  applyFeeBackfill,
  downloadFeeBackfillCsv,
});
