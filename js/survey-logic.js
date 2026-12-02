// js/survey-logic.js — N-580 (R4-6c / S-1): the idempotency key for SurveyCompletions and the pure rules
// around it. Pure: no DOM, no Graph, no network. One completion row per survey run + respondent is
// enforced by SharePoint on CompletionKey (Enforce unique values). createSurveyCompletion
// (api-engagement.js) sets the key; survey-app.js _submit refuses a second completion and, after a
// partial failure, writes only the answers that did not save. Loads on survey.html and admin.html.
// Declarations only, so tests/run.js can load it ahead of api-engagement.js.

// The key is "<runId>|<email>": a run id is a plain integer string and an email never holds a pipe.
const SURVEY_KEY_SEP = '|';

// runId: the run's item id (number or string). email: any case, any surrounding spaces.
// Either part blank -> null (a blank value never clashes in SharePoint, so a caller must not send one).
function surveyCompletionKey(runId, email) {
  const run = String(runId == null ? '' : runId).trim();
  const mail = String(email == null ? '' : email).trim().toLowerCase();
  if (!run || !mail) return null;
  return run + SURVEY_KEY_SEP + mail;
}

// The same key for a stored row (read names RunID / RespondentEmail). Used by the one-off audit.
function surveyCompletionKeyForRow(row) {
  return surveyCompletionKey(row && row.RunID, row && row.RespondentEmail);
}

const SURVEY_ALREADY_DONE_MESSAGE = 'You have already completed this survey.';

// What createSurveyCompletion throws when SharePoint refuses a second completion. The respondent
// sees the normal thank-you screen; nothing is retried (noRetry).
function surveyAlreadyCompletedError() {
  const err = new Error(SURVEY_ALREADY_DONE_MESSAGE);
  err.alreadyCompleted = true;
  err.noRetry = true;
  return err;
}

// questions: [{ id, ... }]; savedIds: a Set of question ids whose answer is already written.
// -> the questions still to write, in their original order.
function surveyPendingQuestions(questions, savedIds) {
  const saved = savedIds instanceof Set ? savedIds : new Set();
  return (Array.isArray(questions) ? questions : []).filter(q => !saved.has(q.id));
}
