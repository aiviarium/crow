import type { ConnectTarget } from './types';

const HEX64 = /^[0-9a-fA-F]{64}$/;

export function isHex64(s: string): boolean {
  return HEX64.test(s);
}

export function appendUnique(xs: string[], v: string): string[] {
  return xs.includes(v) ? xs : [...xs, v];
}

// parseKeys reads one hex Ed25519 key or several separated by commas, spaces, or newlines.
export function parseKeys(s: string): string[] {
  let out: string[] = [];
  for (const part of s.toLowerCase().split(/[,\s]+/)) {
    if (!part) continue;
    if (!isHex64(part)) {
      throw new Error(`publisher key ${JSON.stringify(part)} is not 64 hex characters`);
    }
    out = appendUnique(out, part);
  }
  return out;
}

// parseConnectURI parses and validates a sparrow://connect URI.
export function parseConnectURI(raw: string): ConnectTarget {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('sparrow://')) {
    throw new Error('connection string must start with sparrow://');
  }
  let u: URL;
  try {
    u = new URL(trimmed);
  } catch (err) {
    throw new Error(`invalid sparrow:// URI: ${err instanceof Error ? err.message : String(err)}`);
  }
  const kind = u.hostname || u.pathname.replace(/^\/+/, '');
  const q = u.searchParams;

  const rootKeys: string[] = [];
  for (const rkRaw of q.getAll('rk')) {
    const rk = rkRaw.trim().toLowerCase();
    if (!rk) continue;
    if (!isHex64(rk)) {
      throw new Error(`invalid root key (expected 64 hex chars): ${rk}`);
    }
    rootKeys.push(rk);
  }

  switch (kind) {
    case 'connect': {
      const hubURL = (q.get('url') ?? '').trim().replace(/\/+$/, '');
      if (!hubURL || (!hubURL.startsWith('http://') && !hubURL.startsWith('https://'))) {
        throw new Error('sparrow://connect requires an http:// or https:// url parameter');
      }
      const authParam = (q.get('auth') ?? '').trim();
      if (authParam && authParam !== 'oidc' && authParam !== 'bearer') {
        throw new Error(`unsupported auth mode: ${authParam}`);
      }
      const name = (q.get('name') ?? '').trim();
      const token = (q.get('tok') ?? '').trim();
      const target: ConnectTarget = {
        kind: 'connect',
        url: hubURL,
      };
      if (name) target.name = name;
      if (rootKeys.length > 0) target.rootKeys = rootKeys;
      if (authParam) target.auth = authParam;
      if (token) target.token = token;
      return target;
    }
    case 'peer':
      throw new Error('sparrow://peer links are no longer used: open the hub by its address and choose "Through this computer"');
    default:
      throw new Error(`unknown sparrow:// target: ${kind}`);
  }
}

// formatConnectURI formats a validated ConnectTarget into a sparrow:// connection string.
export function formatConnectURI(t: ConnectTarget): string {
  const q = new URLSearchParams();
  for (const rkRaw of t.rootKeys ?? []) {
    const rk = rkRaw.trim().toLowerCase();
    if (!rk) continue;
    if (!isHex64(rk)) {
      throw new Error(`invalid root key (expected 64 hex chars): ${rk}`);
    }
    q.append('rk', rk);
  }

  switch (t.kind) {
    case 'connect': {
      const hubURL = t.url.trim().replace(/\/+$/, '');
      if (!hubURL || (!hubURL.startsWith('http://') && !hubURL.startsWith('https://'))) {
        throw new Error('sparrow://connect requires an http:// or https:// url');
      }
      q.set('url', hubURL);
      const name = (t.name ?? '').trim();
      if (name) q.set('name', name);
      const auth = (t.auth ?? '').trim();
      if (auth) {
        if (auth !== 'oidc' && auth !== 'bearer') {
          throw new Error(`unsupported auth mode: ${auth}`);
        }
        q.set('auth', auth);
      }
      const tok = (t.token ?? '').trim();
      if (tok) q.set('tok', tok);
      return `sparrow://connect?${q.toString()}`;
    }
    default:
      throw new Error(`unknown sparrow:// target: ${t.kind}`);
  }
}
