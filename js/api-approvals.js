// js/api-approvals.js — Director Mobile Approvals inbox: the reads and the one write dispatcher (N-597 / MOB-7)
// Composition only: no rule lives here (rules: approvals-logic.js) and no write is new. The three sign-off functions it calls
// (signOffPdpAsManager, signOffOnboarding, countersignOnboarding) are the desktop ones, unchanged: each re-reads fresh and re-checks every
// access and state rule at write time. Each reader never rejects: a failure is `null` (the group says "unavailable"), never an empty list
// (N-138). Needs, at call time, the `signoffs` bundle of CONFIG.BRIEFING.BUNDLES (api-pdp.js, api-onboarding-team.js and what they use),
// which mobile-actions.js and mobile-today.js load before any call.

// The PDP half: the current cycle's rows for the viewer's default view (as Today). { state: 'none' } when the gate is off or the viewer has
// no scope; otherwise { state: 'ok', rows, viewer, readOnly } (readOnly = preview or Ghost Mode: nothing can be signed).
async function getApprovalsPdp() {
  const r = await loadTeamDevelopment();
  if (r.none || r.noScope) return { state: 'none' };
  return { state: 'ok', rows: r.rows || [], viewer: r.viewer || null, readOnly: !!r.readOnly };
}

// The onboarding half: the plans the viewer looks after. { state: 'none' } when there are none; otherwise { state: 'ok', rows, readOnly }.
async function getApprovalsOnboarding() {
  const r = await getOnboardingTeamView();
  if (r.none) return { state: 'none' };
  return { state: 'ok', rows: r.rows || [], readOnly: !!r.readOnly };
}

function _apprSlot(fn, what) {
  return fn().catch(e => { console.warn('Approvals: ' + what + ' read failed', e && e.message); return null; });
}

// Both halves, each its own slot. -> { pdp, onboarding }.
async function getApprovalsInputs() {
  const [pdp, onboarding] = await Promise.all([_apprSlot(getApprovalsPdp, 'PDP'), _apprSlot(getApprovalsOnboarding, 'onboarding')]);
  return { pdp, onboarding };
}

// One meeting's run-meeting view (goals and actions recorded, template, canSign), read fresh on open.
function loadApprovalPdp(meetingId) {
  return loadTeamMeeting(meetingId);
}

// Sign one item through the desktop write path. kind 'pdp': id = meetingId. kind 'onboarding': id = planId, signoffKind 'roleplay' |
// 'day30' | 'countersign'. Throws the write function's own message when it refuses. No cache handling here: each writer drops the lists it
// reads and writes (a refusal has already dropped them), so the re-read that follows cannot show a stale item.
// -> { ok: true, warning: '' | 'step' }
async function signApproval({ kind, id, signoffKind } = {}) {
  if (kind === 'pdp') {
    await signOffPdpAsManager(id);
    return { ok: true, warning: '' };
  }
  if (kind === 'onboarding' && (signoffKind === 'roleplay' || signoffKind === 'day30')) {
    const r = await signOffOnboarding({ planId: id, kind: signoffKind, action: 'sign' });
    return { ok: true, warning: (r && r.warning) || '' };
  }
  if (kind === 'onboarding' && signoffKind === 'countersign') {
    await countersignOnboarding({ planId: id });
    return { ok: true, warning: '' };
  }
  throw new Error('Unknown sign-off.');
}
