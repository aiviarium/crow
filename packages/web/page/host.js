// The page's host in a plain browser: window.sparrowHost. The Electron desktop app
// serves its own host.js, which calls the main process through Electron IPC.
// Served by a hub at /, there is no desktop host: this module stands in for it, with the hub that
// served the page as the only hub, a static token or OIDC sign-in kept in
// localStorage, and OIDC through the browser (authorization code with PKCE,
// redirecting back to this page).
import { createOidcClient, discoverHubAuth, formatConnectURI, parseConnectURI } from '@aiviarium/sparrow-client';

// A page that already has a host (a development server's stub, say) keeps it.
if (!window.sparrowHost) {
  const origin = window.location.origin;
  const host = window.location.host;
  const KEY = 'sparrow.web.signin';
  const PENDING = 'sparrow.web.oidcPending';

  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
  const store = (v) => (v ? localStorage.setItem(KEY, JSON.stringify(v)) : localStorage.removeItem(KEY));

  let authInfo = null;
  const discover = async () => (authInfo ??= await discoverHubAuth(origin).catch(() => ({ modes: ['bearer'] })));
  const oidcFor = async () => {
    const info = await discover();
    if (!info.oidc?.issuer) throw new Error('This hub does not offer OIDC sign-in.');
    return createOidcClient({ issuer: info.oidc.issuer, clientId: info.oidc.clientId, scopes: info.oidc.scopes, redirectUri: origin + '/' });
  };

  const config = () => {
    const s = load();
    const token = s?.accessToken || '';
    const profile = { id: 'this-hub', name: host, kind: 'direct', baseUrl: origin, token };
    return {
      browser: true,
      local: { baseUrl: origin, token: '', principal: 'anonymous' },
      remote: { baseUrl: origin, name: host, token, auth: s?.principal || (token ? 'signed in' : '') },
      savedProfiles: [profile],
      activeProfileId: profile.id,
      peers: [],
      rootKeys: [],
      routes: ['direct'],
      oidcBrowser: 'in-window',
      configPath: '(this browser)',
    };
  };

  const api = {
    desktop: false,
    on: () => () => {},
    HubConfig: async () => config(),
    DiscoverAuth: async () => discover(),
    ParseConnectURI: async (raw) => parseConnectURI(raw),
    BuildConnectURI: async () => formatConnectURI({ kind: 'connect', url: origin }),
    PendingConnectURI: async () => '',
    SaveRemote: async (_name, _url, token) => {
      store(token ? { accessToken: token } : null);
      return config();
    },
    AccessToken: async () => {
      const s = load();
      if (!s?.accessToken) return '';
      if (!s.refreshToken) return s.accessToken;
      const c = await oidcFor();
      c.setTokens({ accessToken: s.accessToken, refreshToken: s.refreshToken, idToken: s.idToken, expiresAtMs: s.expiresAtMs || 0 });
      const tok = await c.getAccessToken();
      const t = c.getTokens();
      store({ ...s, accessToken: t.accessToken, refreshToken: t.refreshToken, idToken: t.idToken, expiresAtMs: t.expiresAtMs });
      return tok;
    },
    StartOIDCLogin: async () => {
      const c = await oidcFor();
      const { url, state, verifier } = await c.beginLogin();
      sessionStorage.setItem(PENDING, JSON.stringify({ state, verifier }));
      return { mode: 'local', pending: true, authUrl: url };
    },
    ConsumeOIDCToken: async () => {
      const q = new URLSearchParams(window.location.search);
      const pending = JSON.parse(sessionStorage.getItem(PENDING) || 'null');
      sessionStorage.removeItem(PENDING);
      history.replaceState(null, '', '/');
      if (!pending || !q.get('code') || q.get('state') !== pending.state) return null;
      const c = await oidcFor();
      const t = await c.exchangeCode(q.get('code'), pending.verifier);
      store({ accessToken: t.accessToken, refreshToken: t.refreshToken, idToken: t.idToken, expiresAtMs: t.expiresAtMs });
      return { accessToken: t.accessToken };
    },
    CancelOIDCLogin: async () => {},
    ReopenOIDCLogin: async () => {},
    SignOut: async () => { store(null); return config(); },
    ClearRemote: async () => config(),
    SelectProfile: async () => config(),
    DeleteProfile: async () => { store(null); return config(); },
    RenameProfile: async () => config(),
    UpdateSettings: async () => config(),
    AddUserLink: async () => { throw new Error('Reaching a hub through this computer needs the desktop app.'); },
    RemovePeer: async () => config(),
    EnterRecovery: () => window.location.reload(),
    LeaveRecovery: () => window.location.reload(),
  };
  window.sparrowHost = api;
  const text = document.querySelector('.sp-boot__text');
  if (text) text.textContent = 'Connecting to the hub…';
}
