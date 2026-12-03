// tests/schema-write-only-check.js - N-587 (ADM-5): Node-side checks of Schema Check's known write-only columns
// (CONFIG.ADMIN_OS.SCHEMA_KNOWN_WRITE_ONLY, getSchemaDiffs in api-admin.js, the Data Health render in os-admin.js).
// Run by tests/run.js after tests/role-headcount-delete-check.js, in the same totals and exit code.
// Each check builds a fresh vm context holding the REAL config.js / admin-os-config.js / api-admin.js behind a stubbed
// getListColumns. Nothing touches a network.
//
// run() resolves [{ name, ok, message }].
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const JS = path.join(__dirname, '..', 'js');

function eq(a, b, msg) {
  const ja = JSON.stringify(a), jb = JSON.stringify(b);
  if (ja !== jb) throw new Error(`${msg}: expected ${jb}, got ${ja}`);
}

// aliases: { List: {} } registered lists; columns: { List: [column names present in SharePoint] }
function makeCtx(aliases, columns) {
  const sb = { console: { log() {}, warn() {}, error() {}, debug() {}, info() {} }, setTimeout, clearTimeout };
  vm.createContext(sb);
  const load = f => vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), sb, { filename: f });
  ['config.js', 'admin-os-config.js', 'api-admin.js'].forEach(load);
  sb.CONFIG = vm.runInContext('CONFIG', sb);
  Object.assign(sb, {
    FIELD_ALIASES: aliases,
    schemaBaseColumnName: n => String(n).replace(/LookupId$/, ''),
    getListColumns: async list => (columns[list] || []).map(name => ({ name, hidden: false })),
  });
  return sb;
}

// Every projected column of a list as SharePoint holds it, plus extras.
function present(sb, list, extras) {
  const base = sb.CONFIG.LIST_FIELDS[list].map(n => sb.schemaBaseColumnName(n));
  return base.concat(extras || []);
}

async function run() {
  const results = [];
  async function check(name, fn) {
    try { await fn(); results.push({ name: 'N-587 ' + name, ok: true }); }
    catch (e) { results.push({ name: 'N-587 ' + name, ok: false, message: e.message }); }
  }
  const WO = { Notifications: ['RoleTitle', 'CustomerName', 'TalentPartnerName', 'DeliveryManagerName', 'SamePerson'], WeeklyActivity: ['Source', 'ActivityKey'] };
  const find = (r, l) => r.find(x => x.list === l);

  await check('AC6 config holds exactly the decided columns; every key is a registered list; none overlaps a projection', async () => {
    const sb = makeCtx({ Notifications: {}, WeeklyActivity: {} }, {});
    eq(sb.CONFIG.ADMIN_OS.SCHEMA_KNOWN_WRITE_ONLY, WO, 'config');
    const reg = fs.readFileSync(path.join(JS, 'graph-client.js'), 'utf8');
    Object.keys(WO).forEach(l => {
      eq(new RegExp('\\n\\s{2}' + l + '\\s*:').test(reg), true, l + ' registered in FIELD_ALIASES');
      const proj = sb.CONFIG.LIST_FIELDS[l].map(n => sb.schemaBaseColumnName(n));
      WO[l].forEach(c => eq(proj.includes(c), false, l + '.' + c + ' not also projected'));
    });
  });

  await check('AC1 present write-only columns are neither Unexpected nor Missing', async () => {
    const aliases = { Notifications: {}, WeeklyActivity: {} };
    const sb0 = makeCtx(aliases, {});
    const cols = { Notifications: present(sb0, 'Notifications', WO.Notifications), WeeklyActivity: present(sb0, 'WeeklyActivity', WO.WeeklyActivity) };
    const r = await makeCtx(aliases, cols).getSchemaDiffs();
    ['Notifications', 'WeeklyActivity'].forEach(l => eq([find(r, l).missing, find(r, l).unexpected], [[], []], l));
  });

  await check('AC2 a deleted write-only column is Missing', async () => {
    const aliases = { Notifications: {}, WeeklyActivity: {} };
    const sb0 = makeCtx(aliases, {});
    const cols = { Notifications: present(sb0, 'Notifications', WO.Notifications.filter(c => c !== 'SamePerson')), WeeklyActivity: present(sb0, 'WeeklyActivity', ['Source']) };
    const r = await makeCtx(aliases, cols).getSchemaDiffs();
    eq(find(r, 'Notifications').missing, ['SamePerson'], 'Notifications');
    eq(find(r, 'WeeklyActivity').missing, ['ActivityKey'], 'WeeklyActivity');
  });

  await check('AC3 legacy and unknown columns are still Unexpected (legacy columns are deleted, not ignored)', async () => {
    const aliases = { Notifications: {}, WeeklyActivity: {} };
    const sb0 = makeCtx(aliases, {});
    const legacy = ['Month', 'Year', 'Joiners', 'Leavers', 'BonusData'];
    const cols = { Notifications: present(sb0, 'Notifications', WO.Notifications.concat(legacy, ['Mystery'])), WeeklyActivity: present(sb0, 'WeeklyActivity', WO.WeeklyActivity) };
    const r = await makeCtx(aliases, cols).getSchemaDiffs();
    eq(find(r, 'Notifications').unexpected, legacy.concat(['Mystery']), 'unexpected');
    eq(find(r, 'Notifications').missing, [], 'nothing missing');
  });

  await check('AC4/AC5 a list with no config entry is unchanged; writeOnlyCount is set everywhere', async () => {
    const aliases = { Snapshots: {}, Notifications: {}, Empty: {} };
    const sb0 = makeCtx(aliases, {});
    const cols = { Snapshots: present(sb0, 'Snapshots', ['Extra']), Notifications: present(sb0, 'Notifications', WO.Notifications) };
    const r = await makeCtx(aliases, cols).getSchemaDiffs();
    eq([find(r, 'Snapshots').unexpected, find(r, 'Snapshots').missing, find(r, 'Snapshots').writeOnlyCount], [['Extra'], [], 0], 'Snapshots');
    eq(find(r, 'Notifications').writeOnlyCount, 5, 'Notifications count');
    eq([find(r, 'Empty').checked, find(r, 'Empty').writeOnlyCount], [false, 0], 'unchecked list');
  });

  await check('AC5 the Data Health Checked columns cell adds the write-only count', async () => {
    const src = fs.readFileSync(path.join(JS, 'os-admin.js'), 'utf8');
    eq(src.includes('(r.expectedCount + (r.writeOnlyCount || 0)).toLocaleString'), true, 'cell');
  });

  await check('AC7 legacy columns are in neither the config nor the ignore list', async () => {
    const sb = makeCtx({}, {});
    const legacy = ['HandoverWeeks', 'ProjectID0', 'LastLogin', 'Month', 'Year', 'Joiners', 'Leavers', 'BonusData'];
    const all = [].concat(...Object.values(sb.CONFIG.ADMIN_OS.SCHEMA_KNOWN_WRITE_ONLY), sb.CONFIG.SCHEMA_CHECK_IGNORE_COLUMNS);
    legacy.forEach(c => eq(all.includes(c), false, c));
  });

  return results;
}

module.exports = { run };
