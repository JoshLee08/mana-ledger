const accountElement = id => document.getElementById(id);
let accountClient;
let accountMode = 'login';
let accountBusy = false;
let accountSession = null;
const accountStatus = message => { accountElement('account-status').textContent = message; };
const modes = {
  login: ['Sign in', 'Sign in', 'Use your Mana Ledger password, not your email account’s password.'],
  register: ['Create account', 'Create account', 'Use a password with at least 12 characters. Confirm your email before signing in.'],
  link: ['Email sign-in link', 'Send sign-in link', 'Open only the newest email link. Requesting another email replaces the previous link.'],
  resend: ['Confirm your email', 'Resend confirmation', 'Request a new confirmation, then open only the newest email.'],
  reset: ['Reset password', 'Send password reset', 'We’ll send a link so you can choose a new Mana Ledger password.'],
  recovery: ['Choose a new password', 'Save new password', 'Use at least 12 characters. Your cards and wildcard log stay saved.']
};

function setAccountMode(mode) {
  accountMode = mode;
  const recovery = mode === 'recovery';
  const needsPassword = ['login', 'register', 'recovery'].includes(mode);
  accountElement('email-form').hidden = false;
  accountElement('signed-in').hidden = true;
  accountElement('account-modes').hidden = recovery;
  accountElement('account-title').textContent = modes[mode][0];
  accountElement('email-field').hidden = recovery;
  accountElement('email').required = !recovery;
  accountElement('password-field').hidden = !needsPassword;
  accountElement('password').required = needsPassword;
  accountElement('password').minLength = mode === 'login' ? 1 : 12;
  accountElement('password').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
  accountElement('password-confirm-field').hidden = !recovery;
  accountElement('password-confirm').required = recovery;
  accountElement('account-submit').textContent = modes[mode][1];
  accountElement('toggle-registration').textContent = mode === 'login' ? 'Create an account' : 'Already have an account? Sign in';
  accountStatus(modes[mode][2]);
}

function showAccount(session) {
  accountSession = session;
  if (accountMode === 'recovery' && session) return;
  if (!session?.user) return setAccountMode('login');
  accountElement('email-form').hidden = true;
  accountElement('account-modes').hidden = true;
  accountElement('signed-in').hidden = false;
  accountElement('account-title').textContent = 'Your account';
  accountElement('account-email').textContent = 'Signed in as ' + session.user.email;
  accountStatus('You’re signed in. Open your main goal to continue.');
}

accountElement('toggle-registration').addEventListener('click', () => setAccountMode(accountMode === 'login' ? 'register' : 'login'));
for (const [id, mode] of [['email-link', 'link'], ['resend-confirmation', 'resend'], ['forgot-password', 'reset']]) {
  accountElement(id).addEventListener('click', () => setAccountMode(mode));
}

accountElement('email-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (accountBusy) return;
  const mode = accountMode;
  const password = accountElement('password').value;
  if (mode === 'recovery' && password !== accountElement('password-confirm').value) {
    return accountStatus('The new passwords do not match.');
  }
  accountBusy = true;
  accountElement('account-submit').disabled = true;
  accountStatus('Connecting…');
  const email = accountElement('email').value.trim();
  const callback = new URL('account.html', window.location.href).href;
  try {
    let result;
    if (mode === 'register') result = await accountClient.auth.signUp({email, password, options: {emailRedirectTo: callback}});
    else if (mode === 'link') result = await accountClient.auth.signInWithOtp({email, options: {emailRedirectTo: callback, shouldCreateUser: false}});
    else if (mode === 'resend') result = await accountClient.auth.resend({type: 'signup', email, options: {emailRedirectTo: callback}});
    else if (mode === 'reset') result = await accountClient.auth.resetPasswordForEmail(email, {redirectTo: callback});
    else if (mode === 'recovery') {
      if (!accountSession?.user) throw new Error('Open a new password reset email before choosing a password.');
      result = await accountClient.auth.updateUser({password});
    } else result = await accountClient.auth.signInWithPassword({email, password});
    if (result.error) throw result.error;
    accountElement('password').value = '';
    accountElement('password-confirm').value = '';
    if (mode === 'recovery' || result.data?.session) window.location.replace(new URL('./', window.location.href).href);
    else if (mode === 'register' || mode === 'resend') {
      setAccountMode('resend');
      accountStatus('Confirmation email requested. Open only the newest confirmation email, including checking spam, then return to your main goal.');
    } else accountStatus('Check your email, including spam. Open only the newest email link.');
  } catch (error) {
    if (error.code === 'email_not_confirmed') setAccountMode('resend');
    accountStatus(accountAuthMessage(error));
  } finally {
    accountBusy = false;
    accountElement('account-submit').disabled = false;
  }
});

accountElement('sign-out').addEventListener('click', async () => {
  accountElement('sign-out').disabled = true;
  try {
    const {error} = await accountClient.auth.signOut({scope: 'local'});
    if (error) throw error;
    window.location.replace(new URL('./', window.location.href).href);
  } catch (error) {
    accountStatus(accountAuthMessage(error));
    accountElement('sign-out').disabled = false;
  }
});

(async () => {
  try {
    accountClient = await window.ManaAccount.client();
    const {data, error} = await accountClient.auth.getSession();
    if (error) throw error;
    showAccount(data.session);
    const params = new URLSearchParams(window.location.search);
    if ((window.ManaAccount.callback.recovery || params.get('recovery') === '1') && data.session) setAccountMode('recovery');
    const failure = window.ManaAccount.callback.error || (params.has('auth_error') ? {code: params.get('auth_error'), message: 'The email link could not be verified. Request a new confirmation below.'} : null);
    if (failure && !data.session) {
      setAccountMode('resend');
      accountStatus(accountAuthMessage(failure));
    }
    accountClient.auth.onAuthStateChange((event, session) => {
      // INITIAL_SESSION and token refresh must not erase a callback error or a typed password.
      if (accountBusy || event === 'INITIAL_SESSION' || event === 'TOKEN_REFRESHED') return;
      if (event === 'PASSWORD_RECOVERY') {
        accountSession = session;
        setAccountMode('recovery');
      } else if (event === 'SIGNED_OUT' || session?.user.id !== accountSession?.user.id) showAccount(session);
    });
  } catch (error) {
    accountStatus(accountAuthMessage(error));
  }
})();
