import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { AuthDiscovery, OIDCTokens } from './types';

export const ERR_SIGN_IN_CANCELLED = 'sign-in cancelled';
export const ERR_SIGN_IN_TIMED_OUT = 'sign-in timed out';
export const RENEW_MARGIN_MS = 180_000;

// The sign-in is over: a person has to sign in again. Anything else that goes wrong with a token (the provider
// or the network being down) leaves the sign-in as it was, to be retried.
export class SignedOutError extends Error {
  readonly signedOut = true;
}

// The provider's refusal of a token request. permanent means that no retry changes it: an OAuth error other than
// the two RFC 6749 and 6750 mark as the provider failing or busy, or a bare 400 or 401. The Go client
// (TokenError.Permanent, StatusError.Permanent) draws the same line.
export class OIDCTokenError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
  }

  get permanent(): boolean {
    if (this.code) return this.code !== 'server_error' && this.code !== 'temporarily_unavailable';
    return this.status === 400 || this.status === 401;
  }
}

function oauthErrorCode(body: string): string {
  try {
    const e = (JSON.parse(body) as { error?: unknown }).error;
    return typeof e === 'string' ? e : '';
  } catch {
    return '';
  }
}

export interface OIDCProviderMeta {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  end_session_endpoint?: string;
}

export interface OIDCLoginOptions {
  issuer: string;
  clientId: string;
  scopes?: string[];
  callbackPort?: number;
  mode?: string;
  openURL?: (url: string) => void;
  localDoneURL?: string;
  onComplete?: (tokens: OIDCTokens | null, err: Error | null) => void;
  fetch?: typeof globalThis.fetch;
  prompt?: string;
}

export interface OIDCAuthSession {
  authUrl: string;
  redirectUri: string;
  mode: string;
  wait(timeoutMs?: number): Promise<OIDCTokens>;
  cancel(): void;
}

// crowIconSVG is brand/icons/crow-icon.svg from aiviarium/.github, inlined for the callback page.
const crowIconSVG = `<svg width="48" height="48" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><path fill="#8F8FFA" fill-rule="evenodd" d="M2 33C5 25 5 17 12 11C19 4 28 6 34 13Q44 16 47 23Q39 22 32 25Q30 32 24 36L25 33Q19 43 12 41Q6 39 2 33Z"/><path fill="#C0C0FF" fill-rule="evenodd" d="M11 17Q18 4 29 11L34 15Q29 13 25 13Q28 13 29 15Q21 12 16 18Q18 14 20 13Q15 14 11 17Z"/><path fill="#353564" fill-rule="evenodd" d="M30 16Q41 16 46 22Q37 20 32 23Q33 20 30 16Z"/><path fill="#C0C0FF" fill-rule="evenodd" d="M19 17.8C21 15 24.8 13.5 28.2 14.4C26.7 17.9 22.7 19.7 19 17.8Z"/><ellipse cx="24.4" cy="16.4" rx="1.95" ry="1.35" transform="rotate(-15 24.4 16.4)" fill="#353564"/></svg>`;

function b64url(bytes: Buffer): string {
  return bytes.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function generatePKCE(): { verifier: string; challenge: string } {
  const verifier = b64url(crypto.randomBytes(32));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

function randomState(): string {
  return b64url(crypto.randomBytes(16));
}

function escapeHTML(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveFetch(fetchFn?: typeof globalThis.fetch): typeof globalThis.fetch {
  return fetchFn ?? globalThis.fetch.bind(globalThis);
}

// discoverHubAuth queries GET <baseURL>/sparrow/auth to discover supported auth modes.
export async function discoverHubAuth(
  baseURL: string,
  fetchFn?: typeof globalThis.fetch,
): Promise<AuthDiscovery> {
  const trimmed = baseURL.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('oidc: hub baseURL is required');
  }
  const f = resolveFetch(fetchFn);
  const res = await f(`${trimmed}/sparrow/auth`, {
    method: 'GET',
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 404 || res.status === 405) {
    return { modes: ['bearer'] };
  }
  if (!res.ok) {
    throw new Error(`hub auth discovery failed: HTTP ${res.status}`);
  }
  const disc = (await res.json()) as AuthDiscovery;
  if (!Array.isArray(disc.modes) || disc.modes.length === 0) {
    disc.modes = ['bearer'];
  }
  const moved = res.redirected ? movedBase(trimmed, res.url) : undefined;
  if (moved) disc.url = moved;
  return disc;
}

// movedBase is the hub's address after a redirect of its discovery, when it stayed on HTTPS and the same host (Rookery's
// edge sends the hub's name on to the hub's own port). The page can't follow such a redirect across origins itself, so
// it signs in and connects there; a redirect to another host is not taken.
export function movedBase(asked: string, landed: string): string | undefined {
  let from: URL;
  let to: URL;
  try {
    from = new URL(asked);
    to = new URL(landed);
  } catch {
    return undefined;
  }
  if (to.protocol !== 'https:' || to.hostname !== from.hostname || !to.pathname.endsWith('/sparrow/auth')) return undefined;
  const base = `${to.origin}${to.pathname.slice(0, -'/sparrow/auth'.length)}`.replace(/\/+$/, '');
  return base === asked ? undefined : base;
}

// discoverOIDCProvider fetches <issuer>/.well-known/openid-configuration.
export async function discoverOIDCProvider(
  issuer: string,
  fetchFn?: typeof globalThis.fetch,
): Promise<OIDCProviderMeta> {
  const trimmed = issuer.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('oidc: issuer is required');
  }
  const f = resolveFetch(fetchFn);
  const res = await f(`${trimmed}/.well-known/openid-configuration`, {
    method: 'GET',
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(`oidc discovery failed: HTTP ${res.status}`);
  }
  const meta = (await res.json()) as OIDCProviderMeta;
  if (!meta.authorization_endpoint || !meta.token_endpoint) {
    throw new Error('oidc discovery missing authorization_endpoint or token_endpoint');
  }
  return meta;
}

async function postTokenForm(
  fetchFn: typeof globalThis.fetch,
  tokenEndpoint: string,
  issuer: string,
  clientId: string,
  form: URLSearchParams,
  fallbackRefresh = '',
): Promise<OIDCTokens> {
  const res = await fetchFn(tokenEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.text();
  if (!res.ok) {
    throw new OIDCTokenError(`oidc token endpoint HTTP ${res.status}: ${body.trim()}`, res.status, oauthErrorCode(body));
  }
  const wire = JSON.parse(body) as {
    access_token?: string;
    refresh_token?: string;
    id_token?: string;
    expires_in?: number;
  };
  if (!wire.access_token) {
    throw new Error('oidc token response missing access_token');
  }
  const expSec = wire.expires_in && wire.expires_in > 0 ? wire.expires_in : 3600;
  const expiresAt = new Date(Math.floor((Date.now() + expSec * 1000) / 1000) * 1000).toISOString();
  const out: OIDCTokens = {
    accessToken: wire.access_token,
    expiresAt,
    issuer: issuer.replace(/\/+$/, ''),
    clientId,
  };
  const rt = wire.refresh_token || fallbackRefresh;
  if (rt) out.refreshToken = rt;
  if (wire.id_token) out.idToken = wire.id_token;
  return out;
}

export async function refreshOIDCToken(
  issuer: string,
  clientId: string,
  refreshToken: string,
  fetchFn?: typeof globalThis.fetch,
): Promise<OIDCTokens> {
  const f = resolveFetch(fetchFn);
  const meta = await discoverOIDCProvider(issuer, f);
  const form = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: clientId,
    refresh_token: refreshToken,
  });
  return postTokenForm(f, meta.token_endpoint, issuer, clientId, form, refreshToken);
}

function writeOIDCCallbackPage(
  res: http.ServerResponse,
  ok: boolean,
  message: string,
  localDoneURL: string,
  mode: string,
): void {
  if (ok && mode === 'local' && (localDoneURL.startsWith('http://') || localDoneURL.startsWith('https://'))) {
    res.writeHead(302, { Location: localDoneURL, 'Cache-Control': 'no-store' });
    res.end();
    return;
  }
  const heading = ok ? 'Signed in to Crow' : 'Sign-in failed';
  // A failed sign-in in the app's own window has no page to go back to by itself: link to the app, which stays where it was.
  const back =
    !ok && mode === 'local' && (localDoneURL.startsWith('http://') || localDoneURL.startsWith('https://'))
      ? `<a href="${escapeHTML(localDoneURL)}">Back to Crow</a>`
      : '';
  const autoClose = ok
    ? `<script>try{window.opener&&window.opener.postMessage({type:'sparrow-oidc-done'},'*');}catch(e){} setTimeout(function(){window.close();},400);</script>`
    : '';
  const body = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="color-scheme" content="dark"><title>Crow sign-in</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0c0c0c;color:#ededed;font:400 14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;}
.card{display:flex;flex-direction:column;align-items:center;gap:12px;max-width:420px;padding:28px 32px;border:1px solid rgba(255,255,255,.08);border-radius:12px;background:#111;text-align:center;}
h1{margin:0;font-size:17px;font-weight:600;}p{margin:0;color:#a8a8a8;}.failed h1{color:#ff6369;}a{color:#ededed;}</style></head>
<body><div class="card${ok ? '' : ' failed'}">${crowIconSVG}<h1>${heading}</h1><p>${escapeHTML(message)}</p>${back}</div>${autoClose}</body></html>`;
  res.writeHead(ok ? 200 : 400, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

// startOIDCLogin starts an RFC 8252 loopback HTTP callback server on 127.0.0.1
// and returns an OIDCAuthSession with the S256 PKCE authorization URL.
export async function startOIDCLogin(opts: OIDCLoginOptions): Promise<OIDCAuthSession> {
  const issuer = opts.issuer.trim();
  const clientId = opts.clientId.trim();
  if (!issuer || !clientId) {
    throw new Error('oidc: issuer and clientId are required');
  }
  const mode = (opts.mode ?? '').trim() || 'system';
  if (mode !== 'system' && mode !== 'local') {
    throw new Error(`oidc: unsupported login mode ${JSON.stringify(mode)}`);
  }
  const f = resolveFetch(opts.fetch);
  const scopes = opts.scopes?.length ? opts.scopes : ['openid', 'profile', 'email', 'offline_access'];

  const meta = await discoverOIDCProvider(issuer, f);
  const { verifier, challenge } = generatePKCE();
  const state = randomState();
  const localDoneURL = opts.localDoneURL ?? '';

  let settled = false;
  let resolveWait!: (tokens: OIDCTokens) => void;
  let rejectWait!: (err: Error) => void;
  const resultPromise = new Promise<OIDCTokens>((resolve, reject) => {
    resolveWait = resolve;
    rejectWait = reject;
  });
  // Prevent unhandled rejection if caller cancels before awaiting wait().
  resultPromise.catch(() => {});

  let srv!: http.Server;

  const finish = (tokens: OIDCTokens | null, err: Error | null) => {
    if (settled) return;
    settled = true;
    if (err || !tokens) {
      rejectWait(err ?? new Error(ERR_SIGN_IN_CANCELLED));
    } else {
      resolveWait(tokens);
    }
    setTimeout(() => {
      try {
        srv.close();
        srv.closeAllConnections?.();
      } catch {}
    }, 150).unref();
  };

  srv = http.createServer(async (req, res) => {
    const reqURL = new URL(req.url || '/', 'http://127.0.0.1');
    if (reqURL.pathname !== '/callback') {
      res.writeHead(404);
      res.end();
      return;
    }
    const q = reqURL.searchParams;
    const errCode = q.get('error');
    if (errCode) {
      const desc = q.get('error_description');
      const msg = desc ? `${errCode}: ${desc}` : errCode;
      writeOIDCCallbackPage(res, false, msg, localDoneURL, mode);
      finish(null, new Error(`oidc authorization error: ${msg}`));
      return;
    }
    if (q.get('state') !== state) {
      writeOIDCCallbackPage(res, false, 'state mismatch', localDoneURL, mode);
      finish(null, new Error('oidc: callback state mismatch'));
      return;
    }
    const code = q.get('code');
    if (!code) {
      writeOIDCCallbackPage(res, false, 'missing authorization code', localDoneURL, mode);
      finish(null, new Error('oidc: missing authorization code'));
      return;
    }
    try {
      const form = new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        code,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      });
      const toks = await postTokenForm(f, meta.token_endpoint, issuer, clientId, form);
      opts.onComplete?.(toks, null);
      writeOIDCCallbackPage(res, true, 'Signed in to Crow. You may close this window.', localDoneURL, mode);
      finish(toks, null);
    } catch (e) {
      const err = e instanceof Error ? e : new Error(String(e));
      opts.onComplete?.(null, err);
      writeOIDCCallbackPage(res, false, err.message, localDoneURL, mode);
      finish(null, err);
    }
  });

  await new Promise<void>((resolve, reject) => {
    srv.once('error', reject);
    srv.listen(opts.callbackPort ?? 0, '127.0.0.1', () => {
      srv.removeListener('error', reject);
      resolve();
    });
  });

  const addr = srv.address() as AddressInfo;
  const redirectUri = `http://127.0.0.1:${addr.port}/callback`;

  const au = new URL(meta.authorization_endpoint);
  au.searchParams.set('response_type', 'code');
  au.searchParams.set('client_id', clientId);
  au.searchParams.set('redirect_uri', redirectUri);
  au.searchParams.set('scope', scopes.join(' '));
  au.searchParams.set('state', state);
  au.searchParams.set('code_challenge', challenge);
  au.searchParams.set('code_challenge_method', 'S256');
  if (opts.prompt) {
    au.searchParams.set('prompt', opts.prompt);
  }
  const authUrl = au.toString();

  if (mode === 'system' && opts.openURL) {
    opts.openURL(authUrl);
  }

  const cancel = () => {
    if (settled) return;
    settled = true;
    rejectWait(new Error(ERR_SIGN_IN_CANCELLED));
    try {
      srv.close();
      srv.closeAllConnections?.();
    } catch {}
  };

  const wait = (timeoutMs = 5 * 60 * 1000): Promise<OIDCTokens> => {
    if (timeoutMs <= 0) return resultPromise;
    return new Promise<OIDCTokens>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            srv.close();
            srv.closeAllConnections?.();
          } catch {}
          reject(new Error(ERR_SIGN_IN_TIMED_OUT));
        }
      }, timeoutMs);
      timer.unref?.();
      resultPromise.then(
        (toks) => {
          clearTimeout(timer);
          resolve(toks);
        },
        (err) => {
          clearTimeout(timer);
          reject(err);
        },
      );
    });
  };

  return { authUrl, redirectUri, mode, wait, cancel };
}
