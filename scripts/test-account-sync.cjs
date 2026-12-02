const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const storage = new Map();
let remote = {account: {id: '1', name: 'owner@example.com'}, revision: 0, progress: null};
let offline = false;
let interruptResponse = false;
let delays = [];
const context = vm.createContext({
  structuredClone, TextEncoder, AbortSignal,
  localStorage: {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value)
  },
  setTimeout: (_callback, delay) => { delays.push(delay); return 1; },
  clearTimeout: () => {},
  fetch: async (_url, options) => {
    if (offline) throw new Error('Offline');
    if (options.method === 'PUT') {
      const body = JSON.parse(options.body);
      if (body.revision !== remote.revision) return {status: 409, json: async () => structuredClone(remote)};
      // Flask serializes dictionary keys alphabetically, recursively.
      const sorted = value => JSON.parse(JSON.stringify(value, (_key, entry) =>
        entry && typeof entry === 'object' && !Array.isArray(entry)
          ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : entry));
      remote = {...remote, progress: sorted(body.progress), revision: remote.revision + 1};
      if (interruptResponse) throw new Error('Navigation interrupted response');
      return {status: 200, ok: true, json: async () => ({revision: remote.revision})};
    }
    return {status: 200, ok: true, json: async () => structuredClone(remote)};
  }
});
vm.runInContext(fs.readFileSync(require.resolve('../account-sync.js'), 'utf8') + '\nglobalThis.AccountProgress = AccountProgress;', context);
const create = () => new context.AccountProgress(() => {}, () => {});
const progress = count => ({deck: 'avengers', collection: {'arcane signet': 1}, wallet: {rare: count}, walletHistory: []});

(async () => {
  let sync = create();
  await sync.start(null);
  sync.queue(progress(3));
  // Exit before the debounce runs: the next page recovers the unsent edit.
  sync = create();
  assert.equal((await sync.start(null)).wallet.rare, 3);
  await sync.sync();
  assert.equal(remote.progress.wallet.rare, 3);
  assert.equal(sync.pending, false);

  // The server commits, but navigation loses its response and newer edits exist.
  sync.queue(progress(4));
  interruptResponse = true;
  await sync.sync();
  sync.queue(progress(7));
  interruptResponse = false;
  sync = create();
  assert.equal((await sync.start(null)).wallet.rare, 7);
  assert.equal(sync.conflict, null);
  await sync.sync();
  assert.equal(remote.progress.wallet.rare, 7);

  // Recover a lost response without reloading as well.
  sync.queue(progress(8));
  interruptResponse = true;
  await sync.sync();
  sync.queue(progress(9));
  interruptResponse = false;
  await sync.sync();
  assert.equal(sync.conflict, null);
  await sync.sync();
  assert.equal(remote.progress.wallet.rare, 9);

  offline = true;
  sync.queue(progress(10));
  await sync.sync();
  assert.equal(sync.pending, true);
  assert.equal(delays.at(-1), 15000);
  offline = false;
  await sync.sync();
  assert.equal(remote.progress.wallet.rare, 10);

  // Genuine edits from another device still need an explicit conflict choice.
  sync.queue(progress(11));
  remote = {...remote, revision: remote.revision + 1, progress: progress(12)};
  await sync.sync();
  assert.ok(sync.conflict);
  assert.equal(sync.progress.wallet.rare, 11);
  sync.resolve(false);
  assert.equal(sync.progress.wallet.rare, 12);
  console.log('Account sync: reload, interrupted responses, offline retry, and conflicts passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
