// Login do Google por redirecionamento. O acesso permite ler e editar planilhas,
// dura cerca de uma hora e fica apenas nesta aba (sessionStorage).
const Login = {
  ESCOPO: 'https://www.googleapis.com/auth/spreadsheets',

  token() {
    const t = JSON.parse(sessionStorage.getItem('tokenEdicao') || 'null');
    return t && t.expira > Date.now() ? t.valor : null;
  },

  // silencioso: usa a sessão do Google já aberta, sem mostrar nenhuma tela.
  entrar(silencioso) {
    const estado = crypto.randomUUID();
    sessionStorage.setItem('estado', estado);
    const p = new URLSearchParams({
      client_id: CONFIG.cliente,
      redirect_uri: location.origin + location.pathname,
      response_type: 'token',
      scope: Login.ESCOPO,
      state: estado,
    });
    if (silencioso) p.set('prompt', 'none');
    location.replace('https://accounts.google.com/o/oauth2/v2/auth?' + p);
  },

  // Lê a resposta do Google no endereço. Devolve 'ok', 'erro' ou null (não houve resposta).
  receber() {
    const p = new URLSearchParams(location.hash.slice(1));
    if (!p.has('state')) return null;
    history.replaceState(null, '', location.pathname);
    const esperado = sessionStorage.getItem('estado');
    sessionStorage.removeItem('estado');
    if (!esperado || p.get('state') !== esperado || !p.get('access_token')) return 'erro';
    const expira = Date.now() + (Number(p.get('expires_in')) - 60) * 1000;
    sessionStorage.setItem('tokenEdicao', JSON.stringify({ valor: p.get('access_token'), expira }));
    localStorage.setItem('jaEntrouEdicao', '1');
    return 'ok';
  },

  esquecer() { sessionStorage.removeItem('tokenEdicao'); },
  jaEntrou() { return localStorage.getItem('jaEntrouEdicao') === '1'; },
};
