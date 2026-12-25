// Google sign-in by redirect. The access allows reading and editing spreadsheets,
// lasts about an hour and stays in this tab only (sessionStorage).
const Login = {
  SCOPE: 'https://www.googleapis.com/auth/spreadsheets',

  token() {
    const t = JSON.parse(sessionStorage.getItem('editToken') || 'null');
    return t && t.expires > Date.now() ? t.value : null;
  },

  // silent: uses the Google session that is already open, without showing any screen.
  signIn(silent) {
    const state = crypto.randomUUID();
    sessionStorage.setItem('state', state);
    const p = new URLSearchParams({
      client_id: CONFIG.clientId,
      redirect_uri: location.origin + location.pathname,
      response_type: 'token',
      scope: Login.SCOPE,
      state: state,
    });
    if (silent) p.set('prompt', 'none');
    location.replace('https://accounts.google.com/o/oauth2/v2/auth?' + p);
  },

  // Reads Google's answer from the address. Returns 'ok', 'error' or null (there was no answer).
  receive() {
    const p = new URLSearchParams(location.hash.slice(1));
    if (!p.has('state')) return null;
    history.replaceState(null, '', location.pathname);
    const expected = sessionStorage.getItem('state');
    sessionStorage.removeItem('state');
    if (!expected || p.get('state') !== expected || !p.get('access_token')) return 'error';
    const expires = Date.now() + (Number(p.get('expires_in')) - 60) * 1000;
    sessionStorage.setItem('editToken', JSON.stringify({ value: p.get('access_token'), expires }));
    localStorage.setItem('signedInBefore', '1');
    return 'ok';
  },

  forget() { sessionStorage.removeItem('editToken'); },
  signedInBefore() { return localStorage.getItem('signedInBefore') === '1'; },
};
