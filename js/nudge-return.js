// js/nudge-return.js — N-599 (MOB-9). Runs only on nudge-return.html: finishes the one Microsoft redirect that connects the "Newton
// Nudge Sender" app (nudge-auth.js), then sends the browser back to the mobile app. Kept out of the page so it has no inline script (CSP).
// Whatever happens, the browser goes back: a failed connect shows the Connect card again on the next Send, never a loop.
(async function () {
  try {
    await nudgeAuthReturn();
  } catch (e) {
    console.warn('Nudge Sender sign-in:', e && (e.errorCode || e.message));
  }
  window.location.replace(CONFIG.NUDGE.SEND.RETURN_PAGE);
})();
