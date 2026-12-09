// js/api-nudge.js — Director Mobile nudge templates: the reads and the one write (N-598 / MOB-8)
// Graph calls and the Admin gate only; every rule is pure in nudge-logic.js. The list (CONFIG.NUDGE.LIST) is locked by SharePoint to
// Newton Admins (Edit) and nobody else; it is in CONFIG.RESTRICTED_LISTS, so a 403 reads as no rows and is turned into an error here
// (for an Admin it is a misconfiguration, never an empty list). No delete exists: a template is switched off with IsActive. Nothing is
// cached beyond getItems' own 30 s cache, which every write drops. Loaded on mobile.html only, after nudge-logic.js; depends at run time
// on getItems / createItem / updateItem / wasListDenied / _cacheInvalidate (graph-client.js), _ensureGhostGate and getEffectiveRole
// (api-access.js), roleCan (permissions.js) and getCurrentUser (auth.js).

function _nudgeRow(r) {
  return { id: String(r.id), name: String(r.Title || ''), body: String(r.Body || ''), active: r.IsActive === true };
}

// Every template, active or not, by name. Throws when the list cannot be read (the section shows its error state).
async function getNudgeTemplates() {
  const list = CONFIG.NUDGE.LIST;
  const rows = await getItems(list, '', ['Id', ...CONFIG.LIST_FIELDS[list]].join(','));
  if (wasListDenied(list)) throw new Error(CONFIG.NUDGE.TEXT.denied);
  return nudgeOrder((rows || []).map(_nudgeRow));
}

// Create (no id) or update (id) one template. Admin only, re-checked here whatever the screen did; under Ghost Mode the ghost's role
// decides. IsActive is always written. Throws a plain sentence on a refusal; an invalid template performs no write.
// -> { id, name, body, active }
async function saveNudgeTemplate({ id, name, body, active } = {}) {
  const T = CONFIG.NUDGE.TEXT;
  await _ensureGhostGate();
  const user = getCurrentUser();
  const email = String(user && user.email || '').toLowerCase();
  if (!email) throw new Error(T.signIn);
  const role = await getEffectiveRole(email);
  if (!roleCan(role, 'nudgeTemplatesEdit')) throw new Error(T.notAllowed);
  const v = nudgeValidate({ name, body });
  if (!v.ok) throw new Error(v.errors.name || v.errors.body);
  const fields = { Title: v.clean.name, Body: v.clean.body, IsActive: active === true };
  const list = CONFIG.NUDGE.LIST;
  let saved;
  if (id === undefined || id === null || id === '') {
    const made = await createItem(list, fields);
    saved = { id: String(made.id), ...fields };
  } else {
    await updateItem(list, id, fields);
    saved = { id: String(id), ...fields };
  }
  _cacheInvalidate(list);
  return { id: saved.id, name: saved.Title, body: saved.Body, active: saved.IsActive };
}
