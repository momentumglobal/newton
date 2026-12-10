// js/mobile-prep.js — Director Mobile Prep tab (N-596 / MOB-6)
// The DOM side of Prep. The rules are prep-logic.js (prepSections, prepOneToOne), the read api-prep.js (getPrepGoals), the copy and caps
// CONFIG.PREP. The people, scorecard, PDP and onboarding data are Team's: this file shares Team's loaded state (_mTeamEnsure,
// _mTeamEnsureHalves in mobile-team.js, which loads first) and draws its blocks with Team's own section helpers, so there is one
// implementation of each. mobile-shell-logic.js already names mobileRenderPrep / mobileRefreshPrep; each fills the container it is handed.
// Every render appends its own wrapper node and every late paint targets that node: a paint that arrives after the container was handed
// to another screen finds its wrapper detached (or replaced) and does nothing. Nothing is written. The 1:1 (N-596) and Project (N-609)
// one-pagers live here, and so does the Board one-pager (N-610: portfolio from Risk's loaded state, goals and overdue from getPrepBoard).
// The Project one-pager shares Risk's loaded state (_mRiskEnsure, mobile-risk.js, which loads first) and draws Risk's own metric and row helpers.

// { listEl, detailEl, detailId, goals: Map(personId -> rows | null), expanded: Set,
//   risk: undefined (pending) | null (failed) | Risk state, projEl, projId, assignments: Map(projectId -> rows | null),
//   boardEl, boardRs (Risk state the Board paints from), board: undefined (pending) | getPrepBoard() result }
let _mPrepState = null;

function _mPrep() {
  if (!_mPrepState) _mPrepState = { listEl: null, detailEl: null, detailId: '', goals: new Map(), expanded: new Set(), risk: undefined, projEl: null, projId: '', assignments: new Map(), boardEl: null, boardRs: null, board: undefined };
  return _mPrepState;
}

function _mPrepReset() {
  _mPrepState = null;
}

// Empties the container and appends this render's wrapper node.
function _mPrepWrap(container, cls) {
  const wrap = document.createElement('div');
  wrap.className = cls;
  container.innerHTML = '';
  container.appendChild(wrap);
  return wrap;
}

// === Markup ===

function _mPrepRowHtml(r) {
  const chips = [_mTeamPdpChip(r.pdp), _mTeamOnbChip(r.onboarding)].join('');
  return `<button class="m-team-row"${act('mobilePrepOpen', 'oneToOne', r.personId)}><span class="m-team-main">` +
    `<span class="m-team-title">${escHtml(r.name)}<span class="m-team-level">${escHtml(r.level)}</span></span>` +
    `<span class="m-team-meta">${escHtml(_mTeamRolesText(r.roles))}</span>` +
    (chips ? `<span class="m-team-chips">${chips}</span>` : '') + `</span>${_MTEAM_CHEV}</button>`;
}

function _mPrepSoonHtml(s) {
  const T = CONFIG.PREP.TEXT;
  return `<div class="m-team-card"><span class="m-team-main"><span class="m-team-title">${escHtml(T.soonTitle[s.key] || s.label)}</span>` +
    `<span class="m-team-meta">${escHtml(T.soon.replace('{task}', s.task))}</span></span></div>`;
}

function _mPrepProjectRowHtml(r) {
  const T = CONFIG.PREP.TEXT;
  const rag = _mRiskRagHtml(r.healthRag, T.projectRag.health) + ' · ' + _mRiskRagHtml(r.slaRag, T.projectRag.sla);
  return `<button class="m-risk-row"${act('mobilePrepOpen', 'project', r.projectId)}><span class="m-risk-main"><span class="m-risk-title">${escHtml(r.name)}</span>` +
    `<span class="m-risk-meta">${escHtml(T.projectCounts.replace('{open}', r.open).replace('{flagged}', r.flagged))}</span>` +
    `<span class="m-risk-meta">${rag}</span></span>${_MRISK_CHEV}</button>`;
}

// The Project section: Risk's loaded state is the source, so it can still be loading (or have failed) while the 1:1 section is painted.
function _mPrepProjectSectionHtml(s) {
  const T = CONFIG.PREP.TEXT;
  const risk = _mPrep().risk;
  const p = prepProjectRows(risk === undefined ? undefined : (risk ? risk.model : null));
  const head = `<div class="m-section-header">${escHtml(s.label)}</div>`;
  if (p.state === 'pending') return head + _mTeamQuiet(T.projectPending);
  if (p.state === 'unavailable') return head + _mTeamQuiet(T.projectsUnavailable);
  return head + (p.rows.length ? p.rows.map(_mPrepProjectRowHtml).join('') : _mTeamQuiet(T.projectEmpty));
}

// The Board section is one tappable card: the page needs nothing loaded to be offered.
function _mPrepBoardSectionHtml(s) {
  const T = CONFIG.PREP.TEXT.boardRow;
  return `<div class="m-section-header">${escHtml(s.label)}</div>` +
    `<button class="m-risk-row"${act('mobilePrepOpen', 'board', 'board')}><span class="m-risk-main"><span class="m-risk-title">${escHtml(T.title)}</span>` +
    `<span class="m-risk-meta">${escHtml(T.meta)}</span></span>${_MRISK_CHEV}</button>`;
}

function _mPrepSectionHtml(s) {
  if (s.key === 'project' && s.ready) return _mPrepProjectSectionHtml(s);
  if (s.key === 'board' && s.ready) return _mPrepBoardSectionHtml(s);
  let html = `<div class="m-section-header">${escHtml(s.label)}</div>`;
  if (!s.ready) return html + _mPrepSoonHtml(s);
  if (!s.rows.length) return html + _mTeamQuiet(CONFIG.PREP.TEXT.oneToOneEmpty);
  let group = '';
  s.rows.forEach(r => {
    if (r.groupKey !== group) { group = r.groupKey; html += `<div class="m-prep-group">${escHtml(r.groupLabel)}</div>`; }
    html += _mPrepRowHtml(r);
  });
  return html;
}

function _mPrepListHtml(st) {
  return prepSections(st.model).map(_mPrepSectionHtml).join('');
}

// The rows of a capped list: all of them once expanded, else the first `cap`, then a Show all button.
function _mPrepCapped(key, rows, cap, rowFn) {
  const shown = _mPrep().expanded.has(key) ? rows : rows.slice(0, cap);
  const more = rows.length > shown.length
    ? `<button class="m-btn-secondary m-team-more"${act('mobilePrepMore', key)}>${escHtml(CONFIG.PREP.TEXT.showAll.replace('{n}', String(rows.length)))}</button>` : '';
  return shown.map(rowFn).join('') + more;
}

function _mPrepCard(title, meta) {
  return `<div class="m-team-card"><span class="m-team-main"><span class="m-team-title">${escHtml(title)}</span>` +
    (meta ? `<span class="m-team-meta">${escHtml(meta)}</span>` : '') + '</span></div>';
}

function _mPrepGoalRow(g) {
  const T = CONFIG.PREP.TEXT;
  const meta = g.target ? T.goalMeta.replace('{category}', g.category).replace('{date}', g.target) : T.goalMetaNoDate.replace('{category}', g.category);
  return _mPrepCard(g.title, g.category || g.target ? meta : '');
}

function _mPrepGoalsSection(b) {
  const T = CONFIG.PREP.TEXT;
  if (b.state === 'pending') return _mTeamQuiet(T.pending);
  if (b.state === 'unavailable') return _mTeamQuiet(T.goalsUnavailable);
  const head = b.next ? _mTeamFact(T.pdpNext.replace('{label}', b.next.label).replace('{due}', b.next.due || '—')) : '';
  return head + (b.rows.length ? _mPrepCapped('goals', b.rows, CONFIG.PREP.CAPS.GOALS, _mPrepGoalRow) : _mTeamQuiet(T.noGoals));
}

function _mPrepRolesSection(r) {
  const T = CONFIG.PREP.TEXT;
  if (r.health === null) return _mTeamQuiet(T.rolesUnavailable);
  if (!r.rows.length) return _mTeamQuiet(T.noRoles);
  return _mTeamFact(T.rolesCounts.replace('{open}', r.health.total).replace('{flagged}', r.health.flagged)) +
    _mPrepCapped('roles', r.rows, CONFIG.PREP.CAPS.ROLES, _mTeamRoleRow);
}

function _mPrepWeekRow(w) {
  const T = CONFIG.PREP.TEXT;
  const title = (w.current ? T.weekNow : T.weekLabel).replace('{day}', w.weekEnding);
  const meta = !w.logged ? T.weekNone : (w.counts.length ? w.counts.map(c => c.label + ' ' + c.value).join(' · ') : T.weekZero);
  return _mPrepCard(title, meta);
}

function _mPrepMoveRow(m) {
  const T = CONFIG.PREP.TEXT;
  const line = m.from ? T.moveLine.replace('{role}', m.roleLabel).replace('{from}', m.from).replace('{to}', m.to) : T.moveStart.replace('{role}', m.roleLabel).replace('{to}', m.to);
  return _mPrepCard(line, T.moveDay.replace('{day}', m.day));
}

function _mPrepRecentSection(rc) {
  const T = CONFIG.PREP.TEXT;
  let html = '';
  if (rc.weeks.state === 'na') html += _mTeamQuiet(T.recentNa);
  else if (rc.weeks.state === 'unavailable') html += _mTeamQuiet(T.recentUnavailable);
  else html += rc.weeks.weeks.map(_mPrepWeekRow).join('');
  html += `<div class="m-prep-group">${escHtml(T.sections.moves)}</div>`;
  if (rc.moves.state === 'unavailable') return html + _mTeamQuiet(T.movesUnavailable);
  if (!rc.moves.moves.length) return html + _mTeamQuiet(T.movesNone.replace('{weeks}', String(CONFIG.PREP.ACTIVITY_WEEKS)));
  return html + _mPrepCapped('moves', rc.moves.moves, CONFIG.PREP.CAPS.STAGE_MOVES, _mPrepMoveRow);
}

function _mPrepDetailHtml(st) {
  const T = CONFIG.PREP.TEXT;
  const ps = _mPrep();
  const data = st.core && st.core.data;
  const o = prepOneToOne({
    detail: teamPersonDetail(st.model, st.core, ps.detailId, st.today), goals: ps.goals.get(ps.detailId),
    activity: data ? data.activity : null, stageHistory: data ? data.stageHistory : null, today: st.today,
  });
  if (!o) return _mTeamQuiet(T.notFound);
  const h = o.header, b = o.blocks;
  const g = CONFIG.TEAM.GROUPS.find(x => x.key === h.group);
  let html = `<div class="m-team-head"><div class="m-team-head-name">${escHtml(h.name)}</div>` +
    `<div class="m-team-meta">${escHtml(h.level + (g ? ' · ' + g.label : ''))}</div>` +
    (h.lmName ? `<div class="m-team-meta">${escHtml(T.managerLine.replace('{name}', h.lmName))}</div>` : '') +
    (h.startDate ? `<div class="m-team-meta">${escHtml(T.startedLine.replace('{date}', h.startDate))}</div>` : '') + '</div>';
  html += _mTeamSub(T.sections.scorecard) + _mTeamScorecardSection({ scorecard: b.scorecard });
  if (b.goals.state !== 'hidden') html += _mTeamSub(T.sections.goals) + _mPrepGoalsSection(b.goals);
  if (b.onboarding.state !== 'none') html += _mTeamSub(T.sections.onboarding) + _mTeamOnbSection({ onboarding: b.onboarding });
  html += _mTeamSub(T.sections.roles) + _mPrepRolesSection(b.roles);
  html += _mTeamSub(T.sections.recent) + _mPrepRecentSection(b.recent);
  return html;
}

// === Project one-pager (N-609) ===

function _mPrepPipelineSection(p) {
  const T = CONFIG.PREP.TEXT;
  if (!p.open) return _mTeamQuiet(T.noOpenRoles);
  return _mTeamFact(T.pipelineCounts.replace('{open}', p.open).replace('{flagged}', p.flagged).replace('{behind}', p.behind)) +
    p.stages.map(x => _mPrepCard(T.stageLine.replace('{stage}', x.stage).replace('{n}', x.n), '')).join('');
}

function _mPrepSlaSection(b) {
  const T = CONFIG.PREP.TEXT;
  let html = b.hasTargets ? b.metrics.map(_mRiskMetricHtml).join('') : _mTeamQuiet(T.slaNoTargets);
  if (b.gapNotes && b.gapNotes.length) html += b.gapNotes.map(n => _mTeamQuiet(n)).join('');
  return html;
}

function _mPrepRisksSection(b) {
  const T = CONFIG.PREP.TEXT, C = CONFIG.PREP.CAPS;
  return `<div class="m-prep-group">${escHtml(T.breachesTitle)}</div>` +
    (b.breaches.length ? _mPrepCapped('p:breaches', b.breaches, C.BREACHES, r => _mRiskRowHtml(r.title, [escHtml(r.metricLabel), escHtml(r.status)], null)) : _mTeamQuiet(T.noBreaches)) +
    `<div class="m-prep-group">${escHtml(T.flaggedTitle)}</div>` +
    (b.flagged.length ? _mPrepCapped('p:flagged', b.flagged, C.FLAGGED, r => _mRiskRowHtml(r.title, [escHtml(r.reasons.join(' · '))], null)) : _mTeamQuiet(T.noFlagged));
}

function _mPrepMemberRow(m) {
  const T = CONFIG.PREP.TEXT;
  const meta = [m.level, m.leadDm ? T.leadDm : '', m.startsOn ? T.startsOn.replace('{date}', m.startsOn) : ''].filter(Boolean).join(' · ');
  return _mPrepCard(m.name, meta);
}

function _mPrepTeamSection(b) {
  const T = CONFIG.PREP.TEXT;
  if (b.state === 'pending') return _mTeamQuiet(T.pending);
  if (b.state === 'unavailable') return _mTeamQuiet(T.teamUnavailable);
  return b.rows.length ? _mPrepCapped('p:team', b.rows, CONFIG.PREP.CAPS.TEAM, _mPrepMemberRow) : _mTeamQuiet(T.noTeam);
}

function _mPrepProjectHtml(rs) {
  const T = CONFIG.PREP.TEXT;
  const ps = _mPrep();
  const o = prepProject({ model: rs.model, core: rs.core, projectId: ps.projId, today: rs.model.asOf,
    assignments: ps.assignments.has(ps.projId) ? ps.assignments.get(ps.projId) : undefined });
  if (!o) return _mTeamQuiet(T.projectNotFound);
  const S = T.projectSections;
  const head = `<div class="m-risk-head"><div class="m-risk-head-name">${escHtml(o.header.name)}</div>` +
    `<div class="m-risk-meta">${_mRiskRagHtml(o.header.healthRag, T.projectRag.health)} · ${_mRiskRagHtml(o.header.slaRag, T.projectRag.sla)}</div></div>`;
  return head + _mTeamSub(S.pipeline) + _mPrepPipelineSection(o.blocks.pipeline) + _mTeamSub(S.sla) + _mPrepSlaSection(o.blocks.sla) +
    _mTeamSub(S.risks) + _mPrepRisksSection(o.blocks.risks) + _mTeamSub(S.team) + _mPrepTeamSection(o.blocks.team);
}

function _mPrepPaintProject(rs, wrap) {
  const ps = _mPrep();
  if (!ps.projEl || ps.projEl !== wrap || !wrap.isConnected) return;
  wrap.innerHTML = _mPrepProjectHtml(rs);
}

// === Board one-pager (N-610) ===

// A template with {name} placeholders filled from `vals` (split / join: a value is never read as a pattern).
function _mPrepFill(tpl, vals) {
  return Object.keys(vals).reduce((s, k) => s.split('{' + k + '}').join(String(vals[k])), tpl);
}

function _mPrepPortfolioSection(p) {
  const T = CONFIG.PREP.TEXT, t = p.totals;
  if (p.state !== 'ok') return _mTeamQuiet(T.portfolioUnavailable);
  if (!p.rows.length) return _mTeamQuiet(T.noPortfolio);
  return _mTeamFact(_mPrepFill(T.portfolioCounts, { n: t.projects, open: t.open, flagged: t.flagged, breaches: t.breaches })) +
    _mTeamFact(_mPrepFill(T.portfolioHealth, t.health)) + _mTeamFact(_mPrepFill(T.portfolioSla, t.sla)) +
    _mPrepCapped('b:portfolio', p.rows, CONFIG.PREP.CAPS.BOARD_PROJECTS, _mPrepProjectRowHtml);
}

function _mPrepBoardGoalRow(g) {
  const T = CONFIG.PREP.TEXT;
  const meta = g.target ? _mPrepFill(T.goalMetaBoard, { owner: g.owner, date: g.target }) : _mPrepFill(T.goalMetaBoardNoDate, { owner: g.owner });
  const lines = [_mRiskRagHtml(g.rag ? g.rag.toLowerCase() : 'grey', '') + (g.pastTarget ? ' · ' + escHtml(T.goalOverdueTag) : ''), escHtml(meta)];
  if (g.latest) lines.push(escHtml(_mPrepFill(T.latestUpdate, { day: g.latest.day, text: g.latest.text })));
  return _mRiskRowHtml(g.title, lines, null);
}

// A block that could not be read: pending, denied (the Goals lists answered 403) or unavailable.
function _mPrepBoardNotOk(b, unavailableText) {
  const T = CONFIG.PREP.TEXT;
  if (b.state === 'pending') return _mTeamQuiet(T.pending);
  return _mTeamQuiet(b.state === 'denied' ? T.goalsDenied : unavailableText);
}

function _mPrepBoardGoalsSection(b) {
  const T = CONFIG.PREP.TEXT;
  if (b.state !== 'ok') return _mPrepBoardNotOk(b, T.boardGoalsUnavailable);
  if (!b.rows.length) return _mTeamQuiet(_mPrepFill(T.noGoalsYear, { year: b.year }));
  return _mTeamFact(_mPrepFill(T.goalsCounts, Object.assign({ year: b.year }, b.counts))) +
    _mPrepCapped('b:goals', b.rows, CONFIG.PREP.CAPS.BOARD_GOALS, _mPrepBoardGoalRow) +
    (b.updatesState === 'unavailable' ? _mTeamQuiet(T.updatesUnavailable) : '');
}

function _mPrepOverdueRow(r) {
  const T = CONFIG.PREP.TEXT;
  const days = r.days === 1 ? T.overdueDaysOne : _mPrepFill(T.overdueDays, { n: r.days });
  return _mRiskRowHtml(r.title, [escHtml(_mPrepFill(T.overdueMeta, { kind: T.overdueKind[r.kind], context: r.context, owner: r.owner })), escHtml(days)], null);
}

function _mPrepOverdueSection(b) {
  const T = CONFIG.PREP.TEXT;
  if (b.state !== 'ok') return _mPrepBoardNotOk(b, T.boardGoalsUnavailable);
  if (!b.rows.length) return _mTeamQuiet(T.overdueNone);
  return _mTeamFact(_mPrepFill(T.overdueCounts, b.counts)) + _mPrepCapped('b:overdue', b.rows, CONFIG.PREP.CAPS.BOARD_OVERDUE, _mPrepOverdueRow);
}

function _mPrepBoardHtml(rs, board) {
  const T = CONFIG.PREP.TEXT, S = T.boardSections;
  const o = prepBoard({ riskModel: rs && rs.model ? rs.model : null, goalsData: board });
  const head = `<div class="m-risk-head"><div class="m-risk-head-name">${escHtml(T.boardTitle)}</div>` +
    `<div class="m-risk-meta">${escHtml(_mPrepFill(T.boardAsOf, { day: o.header.asOf }))}</div></div>`;
  return head + _mTeamSub(S.portfolio) + _mPrepPortfolioSection(o.blocks.portfolio) + _mTeamSub(S.goals) + _mPrepBoardGoalsSection(o.blocks.goals) +
    _mTeamSub(S.overdue) + _mPrepOverdueSection(o.blocks.overdue);
}

function _mPrepPaintBoard(wrap) {
  const ps = _mPrep();
  if (!ps.boardEl || ps.boardEl !== wrap || !wrap.isConnected) return;
  wrap.innerHTML = _mPrepBoardHtml(ps.boardRs, ps.board);
}

// === Painting (always from the state; a detached or replaced wrapper is skipped) ===

function _mPrepPaintList(st) {
  const ps = _mPrep();
  if (!ps.listEl || !ps.listEl.isConnected) return;
  ps.listEl.innerHTML = _mPrepListHtml(st);
}

function _mPrepPaintDetail(st, wrap) {
  const ps = _mPrep();
  if (!ps.detailEl || ps.detailEl !== wrap || !wrap.isConnected) return;
  wrap.innerHTML = _mPrepDetailHtml(st);
}

// The person's goals, read once per loaded state and only for a person with PDP meetings. A failed read is kept as null (unavailable).
async function _mPrepLoadGoals(st, personId) {
  const ps = _mPrep();
  const d = teamPersonDetail(st.model, st.core, personId, st.today);
  if (!d || d.pdp.state !== 'ok' || ps.goals.has(String(personId))) return;
  ps.goals.set(String(personId), await getPrepGoals(personId, st.pdp && st.pdp.year));
}

// === Screens ===

async function mobileRenderPrep(container) {
  const wrap = _mPrepWrap(container, 'm-prep-list');
  if (!_mTeamFresh()) wrap.innerHTML = mobileSkeletonBlock();
  const st = await _mTeamEnsure();
  if (!wrap.isConnected) return;
  if (st.model.state !== 'ok') { wrap.innerHTML = mobilePageError(CONFIG.PREP.TEXT.loadError, ['mobilePrepRetry']); return; }
  _mPrep().listEl = wrap;
  _mPrepPaintList(st);
  if (!st.halves) _mTeamEnsureHalves(st).then(() => _mPrepPaintList(st));
  _mRiskEnsure().then(rs => { _mPrep().risk = rs.model ? rs : null; _mPrepPaintList(st); });
}

// Pull-to-refresh: drop the read cache and both loaded states, read again.
async function mobileRefreshPrep(container) {
  dropTodayCaches();
  _mTeamReset();
  _mRiskReset();
  _mPrepReset();
  return mobileRenderPrep(container);
}

// The 1:1 one-pager (the renderer handed to mobileOpenDetail): fills the container it is given, in the single column or the detail pane.
// The core blocks paint at once; PDP goals and onboarding fill when Team's PDP / onboarding halves and the goals read arrive.
async function mobilePrepOneToOne(container, personId) {
  const wrap = _mPrepWrap(container, 'm-prep-detail');
  wrap.innerHTML = mobileSkeletonBlock();
  const st = await _mTeamEnsure();
  if (!wrap.isConnected) return;
  if (st.model.state !== 'ok') { wrap.innerHTML = mobilePageError(CONFIG.PREP.TEXT.loadError, ['mobilePrepRetry']); return; }
  const ps = _mPrep();
  if (ps.detailId !== String(personId)) ps.expanded = new Set();   // Show all is per person
  ps.detailEl = wrap;
  ps.detailId = String(personId);
  _mPrepPaintDetail(st, wrap);
  _mTeamEnsureHalves(st).then(async () => {
    _mPrepPaintDetail(st, wrap);
    await _mPrepLoadGoals(st, personId);
    _mPrepPaintDetail(st, wrap);
  });
}

// The Project one-pager (renderer handed to mobileOpenDetail): the Risk-derived blocks paint at once, the project team when its read arrives.
async function mobilePrepProject(container, projectId) {
  const wrap = _mPrepWrap(container, 'm-prep-detail');
  wrap.innerHTML = mobileSkeletonBlock();
  const rs = await _mRiskEnsure();
  if (!wrap.isConnected) return;
  if (!rs.model) { wrap.innerHTML = mobilePageError(CONFIG.PREP.TEXT.loadError, ['mobilePrepRetry']); return; }
  const ps = _mPrep();
  const id = String(projectId);
  if (ps.projId !== id) [...ps.expanded].filter(k => k.indexOf('p:') === 0).forEach(k => ps.expanded.delete(k));   // Show all is per project
  ps.projEl = wrap;
  ps.projId = id;
  _mPrepPaintProject(rs, wrap);
  if (!ps.assignments.has(id)) ps.assignments.set(id, await getPrepAssignments(id));
  _mPrepPaintProject(rs, wrap);
}

// The Board one-pager (renderer handed to mobileOpenDetail). The goals read starts at once, beside Risk's; Portfolio paints when Risk's
// state is in, Goals and Overdue when the read is. A failed Risk read blanks Portfolio only: the page never becomes one error.
async function mobilePrepBoard(container) {
  const wrap = _mPrepWrap(container, 'm-prep-detail');
  wrap.innerHTML = mobileSkeletonBlock();
  const ps = _mPrep();
  ps.boardEl = wrap;
  const read = ps.board === undefined ? getPrepBoard().then(b => { ps.board = b; }) : null;
  ps.boardRs = await _mRiskEnsure();
  if (!wrap.isConnected) return;
  _mPrepPaintBoard(wrap);
  if (read) { await read; _mPrepPaintBoard(wrap); }
}

// === Actions ===

// Opens a one-pager ('oneToOne', 'project' or 'board'); called from the Prep list, the Team person detail and the Risk project detail.
function mobilePrepOpen(kind, id) {
  if (kind === 'board') {
    const ps = _mPrep();
    ps.expanded = new Set([...ps.expanded].filter(k => k.indexOf('b:') !== 0));   // Show all starts closed on each open
    mobileOpenDetail(CONFIG.PREP.TEXT.boardTitle, mobilePrepBoard);
    return;
  }
  if (kind === 'project') {
    const rs = _mRiskState;
    const card = rs && rs.model ? rs.model.projects.rows.find(c => c.projectId === String(id)) : null;
    mobileOpenDetail(card ? card.name : CONFIG.PREP.TEXT.projectTitle, mobilePrepProject, String(id));
    return;
  }
  if (kind !== 'oneToOne') return;
  const st = _mTeamState;
  let name = '';
  if (st && st.model) st.model.groups.forEach(g => g.rows.forEach(r => { if (r.personId === String(id)) name = r.name; }));
  mobileOpenDetail(name || CONFIG.PREP.TEXT.personTitle, mobilePrepOneToOne, String(id));
}

// Show all on a capped block; repaints the open one-pager in place so the scroll position stays.
function mobilePrepMore(key) {
  const ps = _mPrep();
  ps.expanded.add(String(key));
  if (String(key).indexOf('b:') === 0) { _mPrepPaintBoard(ps.boardEl); return; }
  if (String(key).indexOf('p:') === 0) { if (_mRiskState && _mRiskState.model) _mPrepPaintProject(_mRiskState, ps.projEl); return; }
  if (_mTeamState) _mPrepPaintDetail(_mTeamState, ps.detailEl);
}

function mobilePrepRetry() {
  _mTeamReset();
  _mRiskReset();
  _mPrepReset();
  mobileRenderShell();
}

registerActions({ mobilePrepOpen, mobilePrepMore, mobilePrepRetry });
