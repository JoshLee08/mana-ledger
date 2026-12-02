const legacyClaimKey = 'mana-ledger-browser-claimed-v1';

function browserRead(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

function browserWrite(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

class AccountProgress {
  constructor(status, apply) {
    this.status = status;
    this.apply = apply;
    this.revision = 0;
    this.progress = null;
    this.pending = false;
    this.conflict = null;
    this.account = null;
    this.migrating = false;
    this.busy = false;
    this.timer = null;
  }

  request(options) {
    return fetch('/api/account', {...options, cache: 'no-store', signal: AbortSignal.timeout(12000)});
  }

  async start(browserProgress) {
    const response = await this.request();
    if (response.status === 401) return browserProgress;
    if (!response.ok) throw new Error('Account could not load');
    const remote = await response.json();
    this.account = remote.account;
    this.key = 'mana-ledger-account-v1:' + this.account.id;
    const cached = browserRead(this.key);
    const importLegacy = Boolean(!cached && browserProgress);
    this.migrating = Boolean(cached?.migrating || importLegacy);
    this.revision = cached?.pending ? cached.revision : remote.revision;
    this.progress = cached?.pending ? cached.progress : importLegacy ? browserProgress : remote.progress;
    this.pending = Boolean(cached?.pending || importLegacy);
    if (this.pending && JSON.stringify(this.progress) === JSON.stringify(remote.progress)) {
      this.accept(remote);
    } else if ((cached?.pending && cached.revision !== remote.revision) || (importLegacy && remote.revision > 0)) {
      this.conflict = remote;
      this.persist();
    }
    return this.progress;
  }

  persist() {
    return browserWrite(this.key, {
      revision: this.revision, progress: this.progress, pending: this.pending, migrating: this.migrating
    });
  }

  claimBrowser() {
    if (this.migrating) browserWrite(legacyClaimKey, this.account.id);
    this.migrating = false;
  }

  accept(remote) {
    this.revision = remote.revision;
    this.progress = remote.progress;
    this.pending = false;
    this.conflict = null;
    this.claimBrowser();
    this.persist();
  }

  queue(progress) {
    this.progress = structuredClone(progress);
    this.pending = true;
    const localCopy = this.persist();
    if (this.conflict) this.status('conflict');
    else {
      this.status(localCopy ? 'pending' : 'memory');
      this.schedule(450);
    }
  }

  schedule(delay) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.sync(), delay);
  }

  async sync(pull = false) {
    if (!this.account || this.busy || this.conflict || (!this.pending && !pull)) return;
    clearTimeout(this.timer);
    this.busy = true;
    const progress = this.progress;
    const writing = this.pending;
    let retryLatest = false;
    this.status('saving');
    try {
      const response = await this.request(writing ? {
        method: 'PUT',
        headers: {'Content-Type': 'application/json', 'X-Mana-Ledger-Sync': '1'},
        body: JSON.stringify({accountId: this.account.id, revision: this.revision, progress})
      } : undefined);
      if (response.status === 401 || response.status === 403 || response.redirected) {
        this.status('reauthenticate');
        return;
      }
      if (response.status === 400) {
        this.status(this.persist() ? 'invalid' : 'memory');
        return;
      }
      if (response.status !== 409 && !response.ok) throw new Error('Sync failed');
      const remote = await response.json();

      if (response.status === 409) {
        if (JSON.stringify(progress) !== JSON.stringify(remote.progress)) {
          this.conflict = remote;
          this.status('conflict');
          return;
        }
      } else if (!writing) {
        if (remote.account.id !== this.account.id) {
          this.status('reauthenticate');
          return;
        }
        if (this.pending && remote.revision !== this.revision) {
          this.conflict = remote;
          this.status('conflict');
          return;
        }
        if (!this.pending) {
          const changed = remote.revision !== this.revision;
          this.accept(remote);
          if (changed) this.apply(remote.progress);
        }
      }

      if (writing) {
        this.revision = remote.revision;
        this.pending = this.progress !== progress;
        this.claimBrowser();
        this.persist();
      }
      retryLatest = this.pending;
      this.status(retryLatest ? 'pending' : this.revision ? 'saved' : 'ready');
    } catch {
      this.status(this.pending ? this.persist() ? 'offline' : 'memory' : 'failed');
    } finally {
      this.busy = false;
      if (retryLatest) this.schedule(0);
    }
  }

  resolve(useBrowser) {
    if (!this.conflict) return;
    const remote = this.conflict;
    if (useBrowser) {
      this.revision = remote.revision;
      this.conflict = null;
      this.persist();
      this.sync();
    } else {
      this.accept(remote);
      this.apply(remote.progress);
      this.status(this.revision ? 'saved' : 'ready');
    }
  }
}
