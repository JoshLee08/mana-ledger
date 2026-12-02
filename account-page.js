const accountElement = id => document.getElementById(id);
let accountClient;
let accountMode = 'login';
const accountStatus = message => { accountElement('account-status').textContent = message; };

function showAccount(session) {
  const signedIn = Boolean(session?.user);
  accountElement('email-form').hidden = signedIn;
  accountElement('account-modes').hidden = signedIn;
  accountElement('signed-in').hidden = !signedIn;
  accountElement('account-title').textContent = signedIn ? 'Your account' : 'Sign in';
  accountElement('account-email').textContent = signedIn ? 'Signed in as ' + session.user.email : '';
  accountElement('password').value = '';
  accountStatus(signedIn ? 'Your account is ready.' : 'Sign in or create an account with your email.');
}

function setAccountMode(mode) {
  accountMode = mode;
  accountElement('account-title').textContent = mode === 'register' ? 'Create account' : mode === 'link' ? 'Email sign-in link' : 'Sign in';
  accountElement('password-field').hidden = mode === 'link';
  accountElement('password').required = mode !== 'link';
  accountElement('password').minLength = mode === 'register' ? 12 : 1;
  accountElement('password').autocomplete = mode === 'register' ? 'new-password' : 'current-password';
  accountElement('account-submit').textContent = mode === 'register' ? 'Create account' : mode === 'link' ? 'Send sign-in link' : 'Sign in';
  accountElement('toggle-registration').textContent = mode === 'login' ? 'Create an account' : 'Already have an account? Sign in';
  accountStatus(mode === 'register' ? 'Use a password with at least 12 characters.' : mode === 'link' ? 'We’ll email you a link to sign in. No password needed.' : 'Sign in with your email and password.');
}
accountElement('toggle-registration').addEventListener('click', () => setAccountMode(accountMode === 'login' ? 'register' : 'login'));
accountElement('email-link').addEventListener('click', () => setAccountMode('link'));

accountElement('email-form').addEventListener('submit', async event => {
  event.preventDefault();
  const submit = accountElement('account-submit');
  submit.disabled = true;
  accountStatus('Connecting…');
  const email = accountElement('email').value.trim();
  const password = accountElement('password').value;
  const callback = new URL('account.html', window.location.href).href;
  try {
    let result;
    if (accountMode === 'register') {
      result = await accountClient.auth.signUp({email, password, options: {emailRedirectTo: callback}});
    } else if (accountMode === 'link') {
      result = await accountClient.auth.signInWithOtp({email, options: {emailRedirectTo: callback, shouldCreateUser: false}});
    } else {
      result = await accountClient.auth.signInWithPassword({email, password});
    }
    if (result.error) throw result.error;
    accountElement('password').value = '';
    if (result.data?.session) window.location.replace(new URL('./', window.location.href).href);
    else accountStatus('Check your email, including spam, for your confirmation or sign-in link.');
  } catch (error) {
    accountStatus(error.message || 'Could not connect. Please try again.');
  } finally {
    submit.disabled = false;
  }
});

accountElement('sign-out').addEventListener('click', async () => {
  accountElement('sign-out').disabled = true;
  try {
    const {error} = await accountClient.auth.signOut({scope: 'local'});
    if (error) throw error;
    window.location.replace(new URL('./', window.location.href).href);
  } catch (error) {
    accountStatus(error.message || 'Could not sign out. Try again.');
    accountElement('sign-out').disabled = false;
  }
});

(async () => {
  try {
    accountClient = await window.ManaAccount.client();
    const {data, error} = await accountClient.auth.getSession();
    if (error) throw error;
    showAccount(data.session);
    accountClient.auth.onAuthStateChange((_event, session) => showAccount(session));
    const params = new URLSearchParams(window.location.hash.slice(1));
    const failure = params.get('error_description') || new URLSearchParams(window.location.search).get('error_description');
    if (failure) accountStatus(failure);
  } catch {
    accountStatus('Couldn’t reach the account service. Your saved progress is safe. Reload this page to try again.');
  }
})();
