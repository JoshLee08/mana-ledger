const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const storage = new Map();
const rows = new Map();
let user = {id: 'owner', email: 'owner@example.com'};
let failure = null;
const client = {
  auth: {
    getSession: async () => ({data: {session: user ? {user} : null}}),
    onAuthStateChange: () => {}
  },
  from: table => {
    assert.equal(table, 'mana_ledger_progress');
    const query = {
      select: () => query,
      eq: (field, id) => { assert.equal(field, 'user_id'); assert.equal(id, user.id); return query; },
      maybeSingle: async () => ({data: rows.get(user.id) || null})
    };
    return query;
  },
  rpc: async (name, {expected_revision, new_progress}) => {
    assert.equal(name, 'save_mana_ledger_progress');
    if (failure) return {error: {code: failure}};
    const row = rows.get(user.id);
    if ((row?.revision || 0) !== expected_revision) return {data: null};
    const next = {revision: expected_revision + 1, progress: structuredClone(new_progress)};
    rows.set(user.id, next);
    return {data: next.revision};
  }
};
const context = vm.createContext({
  window: {MANA_LEDGER_ACCOUNT_CONFIG: {url: 'https://example.supabase.co', publishableKey: 'public-test-key'}},
  Response, AbortSignal, TextEncoder, structuredClone,
  localStorage: {getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value)},
  setTimeout: () => 1, clearTimeout: () => {}
});
vm.runInContext(fs.readFileSync(require.resolve('../account-sync.js'), 'utf8') + '\n' +
  fs.readFileSync(require.resolve('../supabase-account.js'), 'utf8') + '\nglobalThis.Sync = SupabaseProgress;', context);
context.window.ManaAccount.client = async () => client;

(async () => {
  const sync = new context.Sync(() => {}, () => {});
  await sync.start(null);
  assert.equal(sync.account.name, 'owner@example.com');
  const progress = {deck: 'avengers', collection: {'arcane signet': 1}, wallet: {rare: 7}, walletHistory: []};
  sync.queue(progress);
  await sync.sync();
  assert.equal(rows.get('owner').progress.wallet.rare, 7);
  assert.equal(sync.pending, false);
  const reload = new context.Sync(() => {}, () => {});
  assert.equal((await reload.start(null)).collection['arcane signet'], 1);

  sync.queue({...progress, wallet: {rare: 8}});
  rows.set('owner', {...rows.get('owner'), revision: 2});
  await sync.sync();
  assert.ok(sync.conflict);
  sync.resolve(false);
  sync.queue(progress);
  failure = '22023';
  await sync.sync();
  assert.equal(sync.stopped, true);
  assert.equal(sync.pending, true);
  failure = null;

  // An identity switch never sends the former user's state to the new user.
  user = {id: 'other', email: 'other@example.com'};
  await sync.sync();
  assert.equal(sync.stopped, true);
  assert.equal(rows.has('other'), false);
  const other = new context.Sync(() => {}, () => {});
  assert.equal(await other.start(null), null);
  assert.equal(other.revision, 0);
  user = null;
  const guest = new context.Sync(() => {}, () => {});
  assert.equal((await guest.start({deck: 'avengers'})).deck, 'avengers');
  assert.equal(guest.account, null);
  console.log('Supabase sync: saves, reloads, conflicts, invalid requests, account switching, and guests passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
