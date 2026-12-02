/* Keep email callbacks explicit so failures survive SDK initialization and auth events. */
function accountAuthMessage(error) {
  const code = error?.code || error?.error_code || error?.details?.code;
  if (code === 'otp_expired' || /expired|invalid.*link|link.*invalid/i.test(error?.message || '')) {
    return 'This email link has expired or was replaced by a newer one. Request a new confirmation below and open only the newest email.';
  }
  if (code === 'email_not_confirmed') return 'Confirm your email before signing in. Use Resend confirmation below to get a new link.';
  if (code === 'invalid_credentials' || code === 'invalid_login_credentials') return 'Email or Mana Ledger password is incorrect. Use the password you created here, or choose Forgot password.';
  if (error?.status === 429 || /rate.limit|too many|security purposes/i.test(error?.message || '')) {
    return 'Too many email requests. Wait before requesting another email, then open only the newest one. The personal email service allows two messages per hour.';
  }
  return error?.message || 'Could not connect. Please try again.';
}

async function finishAccountCallback(client, href, cleanURL) {
  const url = new URL(href);
  const hash = new URLSearchParams(url.hash.slice(1));
  const get = key => hash.get(key) || url.searchParams.get(key);
  const type = get('type');
  const callbackError = get('error');
  const errorCode = get('error_code');
  const errorText = get('error_description');
  const access = get('access_token');
  const refresh = get('refresh_token');
  const code = get('code');
  const tokenHash = get('token_hash');
  const hasCallback = Boolean(errorCode || errorText || callbackError || access || refresh || code || tokenHash);
  if (!hasCallback) return {handled: false, recovery: false, error: null};
  // Remove credentials from browser history before any network request.
  for (const key of ['code', 'token_hash', 'type', 'error', 'error_code', 'error_description', 'access_token', 'refresh_token', 'provider_token', 'provider_refresh_token', 'expires_at', 'expires_in', 'token_type']) url.searchParams.delete(key);
  url.hash = '';
  cleanURL(url.href);
  if (errorCode || errorText || callbackError) return {
    handled: true, recovery: false,
    error: {code: errorCode, message: errorText || 'This email link could not be verified. Request a new one.'}
  };
  try {
    let result;
    if (access && refresh) result = await client.auth.setSession({access_token: access, refresh_token: refresh});
    else if (tokenHash && ['email', 'signup', 'magiclink', 'recovery', 'invite'].includes(type)) {
      result = await client.auth.verifyOtp({token_hash: tokenHash, type});
    } else if (code) result = await client.auth.exchangeCodeForSession(code);
    else return {handled: true, recovery: false, error: {message: 'This email link is incomplete. Request a new confirmation below.'}};
    const error = result.error || (!result.data?.session ? {message: 'The email link did not create a session. Request a new confirmation below.'} : null);
    return {handled: true, recovery: type === 'recovery' && !error, error};
  } catch (error) {
    return {handled: true, recovery: false, error};
  }
}
