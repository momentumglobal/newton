// js/nudge-config.js — Director Mobile nudge templates: configuration (N-598 / MOB-8)
// Extends CONFIG (config.js); declarations only, nothing here is read at load time. Loaded by mobile.html only. Three modules read it
// (nudge-logic.js rules, api-nudge.js reads and writes, mobile-nudge.js screen) and N-599 (send) reads it too, all mobile-only, so it
// stays out of config.js (lint-shared-files ratchets that file's top-level keys), the team-config.js pattern.
//
//   LIST          the SharePoint list (Newton Admins only; CONFIG.RESTRICTED_LISTS; columns in CONFIG.LIST_FIELDS).
//   LIMITS        the longest template name and message (characters).
//   PLACEHOLDERS  the one list of {tokens} a message may contain, in the order the editor shows them. `label` is what the chip says,
//                 `sample` the value the editor's preview uses (a made-up person, never real data). Where each value comes from is
//                 nudgeContext() in nudge-logic.js.
//   TEXT          every sentence the editor and the section show. {n} {max} {list} {done} {total} are filled by the caller.
// N-599 (MOB-9, send): the same object also holds the send side. Read by nudge-logic.js, api-nudge.js, nudge-auth.js, nudge-return.js
// and mobile-nudge-send.js (nudge-return.html loads this file too, so the sign-in return page needs no other Newton config).
//   LOG_LIST        the SharePoint send log (Newton Admins only; CONFIG.RESTRICTED_LISTS; columns in CONFIG.LIST_FIELDS).
//   STATUS          the log row states. GUARD_STATUSES are the ones that stop the same nudge going twice in a UK day: a row still
//                   'sending' (page closed mid-send) or 'unknown' (no answer from Teams) may have been delivered, so they count.
//   SEND            the Teams send. CLIENT_ID is the separate "Newton Nudge Sender" Entra app (a blank value makes Send say it is not
//                   set up and do nothing). SCOPES are the only two delegated permissions it holds; Newton's own
//                   loginRequest never carries them. RETURN_URI is that app's redirect page (nudge-return.html), RETURN_PAGE where it
//                   sends the browser afterwards. GRAPH is the base URL of the two chat calls. INTENT_* is the person + template ids
//                   kept in sessionStorage across the one consent redirect (never an email or message text).
CONFIG.NUDGE = {
  LIST: 'NudgeTemplates',
  LOG_LIST: 'NudgeLog',
  STATUS: { SENDING: 'sending', SENT: 'sent', FAILED: 'failed', UNKNOWN: 'unknown' },
  GUARD_STATUSES: ['sending', 'sent', 'unknown'],
  SEND: {
    CLIENT_ID: '93189f28-4f88-4f65-ad46-7e03fc3dbddd',
    SCOPES: ['Chat.Create', 'ChatMessage.Send'],
    RETURN_URI: 'https://momentumglobal.github.io/newton/nudge-return.html',
    RETURN_PAGE: 'mobile.html',
    GRAPH: 'https://graph.microsoft.com/v1.0',
    INTENT_KEY: 'newton_nudge_intent',
    INTENT_MAX_MINUTES: 10,
  },
  LIMITS: { NAME: 60, BODY: 600, MESSAGE: 1500 },
  PLACEHOLDERS: [
    { key: 'firstName',          label: 'First name',           sample: 'Tom' },
    { key: 'senderFirstName',    label: 'My first name',        sample: 'Chris' },
    { key: 'missingRoleCount',   label: 'Roles missing activity', sample: '2' },
    { key: 'weekNumber',         label: 'Week number',          sample: '50' },
    { key: 'weekEnding',         label: 'Week ending',          sample: '13 Dec' },
    { key: 'openRoleCount',      label: 'Open roles',           sample: '6' },
    { key: 'flaggedRoleCount',   label: 'Flagged roles',        sample: '2' },
    { key: 'pdpStatus',          label: 'PDP status',           sample: 'PDP due' },
    { key: 'onboardingProgress', label: 'Onboarding progress',  sample: '5 of 12 steps' },
  ],
  TEXT: {
    sectionTitle:   'Nudge templates',
    newButton:      'New template',
    empty:          'No templates yet. Add one.',
    loadError:      'Could not load nudge templates.',
    prepareError:   'Could not get this message ready.',
    denied:         'No access to nudge templates. Check the list permissions in SharePoint.',
    pending:        'Loading templates...',
    activeChip:     'Active',
    offChip:        'Off',
    newTitle:       'New template',
    nameLabel:      'Name',
    bodyLabel:      'Message',
    chipsLabel:     'Tap to insert',
    previewLabel:   'Preview (sample person)',
    activeLabel:    'Active (shown when sending a nudge)',
    counter:        '{n} / {max}',
    save:           'Save',
    saving:         'Saving...',
    cancel:         'Cancel',
    discardAsk:     'Discard your changes?',
    discard:        'Discard',
    keep:           'Keep editing',
    saved:          'Template saved',
    saveFailed:     'Could not save the template.',
    notFound:       'This template no longer exists.',
    notAllowed:     'Only an Admin can change nudge templates.',
    signIn:         'Sign in to change nudge templates.',
    nameRequired:   'Give the template a name.',
    nameLong:       'The name is too long (max {max}).',
    bodyRequired:   'Write the message.',
    bodyLong:       'The message is too long (max {max}).',
    unknownToken:   'Unknown placeholder: {list}.',
    progress:       '{done} of {total} steps',
    retry:          'Retry',
    // N-599: send
    sendTitle:      'Send a nudge',
    sendIntro:      'Pick a person and a template, check the message, then send it on Teams.',
    sendStart:      'Send a nudge',
    openFromTeam:   'Nudge',
    pickPersonTitle:   'Choose a person',
    pickTemplateTitle: 'Choose a template',
    previewTitle:   'Preview',
    peopleError:    'Could not load people.',
    noPeople:       'No people to nudge.',
    noActive:       'No active templates. Switch one on under Nudge templates.',
    cantFill:       "Can't fill: {list}",
    toLine:         'To: {name}',
    guardLine:      'Already sent today at {time}.',
    sendButton:     'Send',
    sending:        'Sending...',
    connectTitle:   'Connect Teams to send',
    connectBody:    'Nudges go out from your own Teams account through a separate sign-in. You go to Microsoft once and come straight back here. Nothing is sent until you tap Send.',
    connectButton:  'Connect Teams',
    notSetUp:       'Teams sending is not set up yet.',
    sentLine:       'Sent to {name} at {time}.',
    sentLogWarn:    'The log could not be updated, but the message was sent.',
    unknownLine:    'No answer from Teams. It may have been sent: check Teams before trying again.',
    tryAgain:       'Try again',
    done:           'Done',
    notFound:       'This person or template is no longer available.',
    changed:        'The message changed since you opened it. Go back and open it again.',
    ghost:          'Switch off Ghost Mode to send a nudge.',
    sendNotAllowed: 'Only an Admin can send nudges.',
    blockedFill:    "This template can't be filled for {name}.",
    logDenied:      "Can't check the send log, so nothing was sent.",
    recordFail:     'Could not record the send, so nothing was sent.',
    failNoConnect:  "Teams sending isn't connected. Connect and try again.",
    failRefused:    'Teams refused this (permissions or a Teams policy).',
    failNoUser:     "Teams couldn't find {name}. Check their work email in People.",
    failBusy:       'Teams is busy. Try again in a minute.',
    failTimeout:    'No answer from Teams. Nothing was sent. Try again.',
    failMismatch:   'The Teams sign-in is for a different account. Sign out and connect again.',
    failGeneric:    'The nudge could not be sent.',
    returning:      'Returning to Newton...',
  },
};
