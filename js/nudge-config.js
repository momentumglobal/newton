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
CONFIG.NUDGE = {
  LIST: 'NudgeTemplates',
  LIMITS: { NAME: 60, BODY: 600 },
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
  },
};
