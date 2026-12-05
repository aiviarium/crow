import { describe, expect, it } from 'vitest';
import { cbor } from '@aiviarium/sparrow';
import * as client from '@aiviarium/sparrow-client';
import { BRAND, STYLESHEET, annotationText, esc, friendlyError, hasAdminAccess, type AdminSnapshot, type HubSession } from '../src/hub-ui.js';

function session(facets: string[], get: () => Promise<unknown>): HubSession {
  return {
    peerSchema: { facets: facets.map((name) => ({ name })) },
    peerFacet: (f) => (facets.includes(String(f)) ? { name: f } : undefined),
    call: (_facet, method) => (method === 'get' ? get() : Promise.reject(new Error('unexpected'))),
  };
}

describe('hub UI', () => {
  it('is not part of the main entry', () => {
    expect(Object.keys(client)).not.toContain('renderOverview');
    expect(Object.keys(client)).not.toContain('mountWorkspace');
  });

  it('escapes text for content and attributes', () => {
    expect(esc('<a href="x">&</a>')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
    expect(esc(undefined)).toBe('');
  });

  it('shows annotations as text', () => {
    expect(annotationText('plain')).toBe('plain');
    expect(annotationText(cbor.encode('from cbor'))).toBe('from cbor');
    expect(annotationText({ level: 'manage' })).toBe('{"level":"manage"}');
    expect(annotationText(new Uint8Array([0xff]))).toBe('ff');
  });

  it('detects admin access through sparrow.hub.admin get', async () => {
    expect(await hasAdminAccess(null)).toBe(false);
    expect(await hasAdminAccess(session(['sparrow.web'], async () => ({})))).toBe(false);
    expect(await hasAdminAccess(session(['sparrow.hub.admin'], async () => ({ revision: 1 })))).toBe(true);
    expect(await hasAdminAccess(session(['sparrow.hub.admin'], async () => { throw new Error('permission_denied'); }))).toBe(false);
  });

  it('resolves its stylesheet and marks next to the module', () => {
    expect(STYLESHEET).toBe(new URL('../../kit/src/sparrow-ui.css', import.meta.url).href);
    expect(BRAND.icon).toBe(new URL('../../kit/src/brand/crow-icon.svg', import.meta.url).href);
  });

  it('turns sign-in errors into plain words', () => {
    const status = (n: number) => Object.assign(new Error('web: HTTP ' + n), { status: n });
    expect(friendlyError(new Error('sign-in timed out')).title).toBe('Sign-in took too long');
    expect(friendlyError(status(401)).title).toBe('This account can’t use this hub');
    expect(friendlyError(status(403)).title).toBe('This account can’t use this hub');
    expect(friendlyError(new Error('dial tcp: lookup x: no such host')).title).toBe('Can’t reach this hub');
    expect(friendlyError(new Error('not a sparrow:// connection string')).title).toBe('That doesn’t look like a hub address');
    const other = friendlyError(new Error('boom'));
    expect(other.title).toBe('Something went wrong');
    expect(other.detail).toBe('boom');
  });
});

describe('hub settings', () => {
  const snap: AdminSnapshot = { revision: 3, state: 'confirmed', config: { nodes: {}, grants: [{ principal: 'user:alice', target: '*', level: 'use' }] } };

  it('reads and replaces the grants', async () => {
    const { readGrants, withGrants } = await import('../src/hub-ui.js');
    expect(readGrants(snap.config)).toEqual([['user:alice', '*', 'use']]);
    const next = withGrants(snap.config, [['group:ops', 'acme.*', 'manage']]);
    expect(readGrants(next)).toEqual([['group:ops', 'acme.*', 'manage']]);
    expect(readGrants(snap.config)).toEqual([['user:alice', '*', 'use']]);
    expect(readGrants({ nodes: {} })).toEqual([]);
    expect(withGrants(snap.config, []).grants).toBeNull();
  });

  it('validates, commits and confirms', async () => {
    const { commitConfig, ConfigProblems } = await import('../src/hub-ui.js');
    const calls: string[] = [];
    let problems: unknown[] = [];
    const sess: HubSession = {
      peerFacet: () => ({}),
      call: async (_f, m, input) => {
        calls.push(String(m));
        if (m === 'validate') return problems;
        if (m === 'commit') {
          expect((input as { confirmWithinMs: number }).confirmWithinMs).toBeGreaterThan(0);
          return 4;
        }
        if (m === 'confirm') expect(input).toBe(4);
        return snap;
      },
    };
    await commitConfig(sess, snap, snap.config);
    expect(calls).toEqual(['validate', 'commit', 'get', 'confirm']);
    problems = [{ path: ['nodes', 'x'], message: 'bad' }];
    await expect(commitConfig(sess, snap, snap.config)).rejects.toBeInstanceOf(ConfigProblems);
  });
});
