const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const helper = fs.readFileSync(require.resolve('../account-auth.js'), 'utf8');
const context = vm.createContext({URL, URLSearchParams});
vm.runInContext(helper, context);
const base = 'https://example.com/mana-ledger/account.html';
const session = {user: {id: 'test', email: 'test@example.invalid'}};

async function callback(suffix, expectedMethod, recovery = false) {
  const events = [];
  let supplied;
  const auth = Object.fromEntries(['setSession', 'verifyOtp', 'exchangeCodeForSession'].map(name => [name, async args => {
    assert.equal(name, expectedMethod);
    supplied = args;
    events.push('request');
    return {data: {session}, error: null};
  }]));
  const result = await context.finishAccountCallback({auth}, base + suffix, cleaned => {
    assert.ok(!/access_token|refresh_token|token_hash|[?&]code=/.test(cleaned));
    events.push('clean');
  });
  assert.equal(result.error, null);
  assert.equal(result.recovery, recovery);
  assert.deepEqual(events, ['clean', 'request']);
  return supplied;
}

async function page(callbackResult, existingSession = null) {
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, {value: '', hidden: false, disabled: false, listeners: {},
      addEventListener(event, handler) { this.listeners[event] = handler; }});
    return elements.get(id);
  };
  let authListener;
  const calls = [];
  const auth = {
    getSession: async () => ({data: {session: existingSession}}),
    onAuthStateChange: handler => { authListener = handler; },
    signInWithPassword: async () => ({error: {code: 'email_not_confirmed'}}),
    resend: async args => { calls.push(['resend', args]); return {data: {}}; },
    resetPasswordForEmail: async (...args) => { calls.push(['reset', ...args]); return {data: {}}; },
    updateUser: async args => { calls.push(['update', args]); return {data: {user: session.user}}; }
  };
  const location = {href: base, search: '', replace: url => calls.push(['redirect', url])};
  const ctx = vm.createContext({URL, URLSearchParams, document: {getElementById: element},
    window: {location, ManaAccount: {client: async () => ({auth}), callback: callbackResult}}});
  vm.runInContext(helper, ctx);
  await vm.runInContext(fs.readFileSync(require.resolve('../account-page.js'), 'utf8'), ctx);
  const click = id => element(id).listeners.click();
  const submit = () => element('email-form').listeners.submit({preventDefault() {}});
  return {element, click, submit, calls, emit: (...args) => authListener(...args)};
}

(async () => {
  const tokens = await callback('#access_token=test-only&refresh_token=test-refresh&type=signup', 'setSession');
  assert.equal(tokens.access_token, 'test-only');
  await callback('?code=test-only', 'exchangeCodeForSession');
  const hashed = await callback('?token_hash=test-only&type=signup', 'verifyOtp');
  assert.equal(hashed.type, 'signup');
  await callback('#access_token=test-only&refresh_token=test-refresh&type=recovery', 'setSession', true);
  let cleaned = false;
  const expired = await context.finishAccountCallback({auth: {}}, base + '#error=access_denied&error_code=otp_expired&error_description=Expired', () => { cleaned = true; });
  assert.ok(cleaned);
  assert.equal(expired.error.code, 'otp_expired');
  assert.match(context.accountAuthMessage(expired.error), /newest email/);
  const incomplete = await context.finishAccountCallback({auth: {}}, base + '#access_token=test-only', () => {});
  assert.match(incomplete.error.message, /incomplete/);
  const ordinary = await context.finishAccountCallback({auth: {}}, base, () => { throw Error('Unexpected rewrite'); });
  assert.equal(ordinary.handled, false);

  // Reproduce the original race: the SDK emits INITIAL_SESSION after the error renders.
  const failedPage = await page(expired);
  const message = failedPage.element('account-status').textContent;
  failedPage.emit('INITIAL_SESSION', null);
  assert.equal(failedPage.element('account-status').textContent, message);
  assert.equal(failedPage.element('account-submit').textContent, 'Resend confirmation');
  failedPage.element('email').value = 'test@example.invalid';
  await failedPage.submit();
  assert.equal(failedPage.calls[0][0], 'resend');
  assert.equal(failedPage.calls[0][1].type, 'signup');
  assert.equal(failedPage.calls[0][1].options.emailRedirectTo, base);

  const login = await page({handled: false, recovery: false, error: null});
  login.element('password').value = 'typed-but-not-sent';
  login.emit('TOKEN_REFRESHED', session);
  assert.equal(login.element('password').value, 'typed-but-not-sent');
  await login.submit();
  assert.equal(login.element('account-submit').textContent, 'Resend confirmation');
  assert.match(login.element('account-status').textContent, /Confirm your email/);
  login.click('forgot-password');
  await login.submit();
  assert.equal(login.calls.at(-1)[0], 'reset');

  const reset = await page({handled: true, recovery: true, error: null}, session);
  assert.equal(reset.element('account-submit').textContent, 'Save new password');
  reset.emit('INITIAL_SESSION', session);
  reset.element('password').value = 'example-new-password';
  reset.element('password-confirm').value = 'different';
  await reset.submit();
  assert.equal(reset.calls.length, 0);
  reset.element('password-confirm').value = 'example-new-password';
  await reset.submit();
  assert.equal(reset.calls[0][0], 'update');
  assert.equal(reset.calls[1][0], 'redirect');
  console.log('Email auth: callback formats, expired links, initial-session race, confirmation resend, and password recovery passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
