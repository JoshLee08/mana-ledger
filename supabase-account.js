/* GitHub Pages accounts: Supabase owns authentication and private progress. */
window.ManaAccount = (() => {
  let clientPromise;
  let callback = {handled: false, recovery: false, error: null};
  const config = window.MANA_LEDGER_ACCOUNT_CONFIG || {};
  const configured = Boolean(config.url && config.publishableKey);
  async function client() {
    if (!configured) throw new Error('Account service is not configured.');
    if (!clientPromise) {
      clientPromise = import('https://esm.sh/@supabase/supabase-js@2.49.8').then(async ({createClient}) => {
        const instance = createClient(config.url, config.publishableKey, {
          auth: {storageKey: 'mana-ledger-auth-v1', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false},
          global: {fetch: (url, options = {}) => fetch(url, {
            ...options,
            signal: options.signal || AbortSignal.timeout(12000),
            keepalive: Boolean(options.body && new TextEncoder().encode(options.body).length < 60000)
          })}
        });
        callback = await finishAccountCallback(instance, window.location.href, href =>
          window.history.replaceState(window.history.state, '', href));
        return instance;
      }).catch(error => { clientPromise = null; throw error; });
    }
    return clientPromise;
  }
  return {client, configured, project: config.url, get callback() { return callback; }};
})();

class SupabaseProgress extends AccountProgress {
  async request(options) {
    const client = await window.ManaAccount.client();
    const {data, error} = await client.auth.getSession();
    if (error) throw error;
    const user = data.session?.user;
    const response = (status, body) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
    if (!user) return response(401, {error: 'Sign in to save your progress.'});
    const account = {id: window.ManaAccount.project + ':' + user.id, name: user.email};
    if (!this.watchingAuth) {
      this.watchingAuth = true;
      const originalUser = user.id;
      client.auth.onAuthStateChange((_event, session) => {
        if (session?.user.id !== originalUser) setTimeout(() => window.location.reload(), 0);
      });
    }
    const load = async () => {
      const {data: row, error} = await client.from('mana_ledger_progress')
        .select('revision,progress').eq('user_id', user.id).maybeSingle();
      if (error) throw error;
      return {account, revision: row?.revision ?? 0, progress: row?.progress ?? null};
    };
    if (options?.method !== 'PUT') return response(200, await load());
    const body = JSON.parse(options.body);
    if (body.accountId !== account.id) return response(403, {error: 'The signed-in account changed.'});
    const {data: revision, error: saveError} = await client.rpc('save_mana_ledger_progress', {
      expected_revision: body.revision, new_progress: body.progress
    });
    if (saveError) {
      if (saveError.code === '22023') return response(400, {error: 'Invalid progress.'});
      if (saveError.code === '42501' || saveError.code === 'PGRST301') return response(401, {error: 'Sign in again.'});
      throw saveError;
    }
    if (revision === null) return response(409, await load());
    return response(200, {revision});
  }
}
