// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { renderNodes, type Connections, type HubContext } from '../src/hub-ui.js';

function context(remote: boolean, conn: Partial<Connections>): HubContext {
  return {
    session: null,
    status: 'connected',
    transport: 'WT',
    hub: { name: remote ? 'cloud' : 'Local hub', remote },
    connections: { profiles: [], peers: [], removePeer: vi.fn(), deleteProfile: vi.fn(), selectProfile: vi.fn(), useLocal: vi.fn(), ...conn } as unknown as Connections,
  };
}

describe('linked hubs', () => {
  it('lists the hubs linked into this computer, as the person and by invite, with what can be done to each', async () => {
    const signOut = vi.fn(async () => {});
    const removePeer = vi.fn(async () => {});
    const el = document.createElement('div');
    document.body.appendChild(el);
    await renderNodes(
      el,
      context(false, {
        profiles: [
          { id: 'u1', name: 'cloud', kind: 'user-link', baseUrl: 'https://hub.cloud.example', signedIn: true },
          { id: 'u2', name: 'lab', kind: 'user-link', baseUrl: 'https://lab.example', signedIn: false },
          { id: 'd1', name: 'direct', kind: 'direct', baseUrl: 'https://d.example' },
        ],
        peers: [{ id: 'p1', url: 'https://p1.example:4433' }],
        signOut,
        removePeer,
        addPeer: vi.fn(),
      }),
    );
    const text = el.textContent ?? '';
    expect(text).toContain('Linked hubs');
    expect(text).toContain('cloud');
    expect(text).toContain('As you');
    expect(text).toContain('signed out');
    expect(text).toContain('Peer invite');
    expect(text).not.toContain('direct');
    const button = (scope: Element, label: string) => [...scope.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);
    const row = (name: string) => [...el.querySelectorAll('tr')].find((r) => r.querySelector('b')?.textContent === name)!;
    expect(button(el, 'Link a hub')).toBeDefined();
    expect(button(el, 'With a peer invite')).toBeDefined();
    expect(button(row('lab'), 'Sign in')).toBeDefined();
    expect(button(row('lab'), 'Sign out')).toBeUndefined();
    button(row('cloud'), 'Sign out')!.click();
    await vi.waitFor(() => expect(signOut).toHaveBeenCalledWith('u1'));
    el.remove();
  });

  it('is not offered while a remote hub is in use', async () => {
    const el = document.createElement('div');
    await renderNodes(el, context(true, { peers: [{ id: 'p1', url: 'https://p1.example' }] }));
    expect(el.textContent).not.toContain('Linked hubs');
    expect(el.textContent).toContain('No access');
  });
});

describe('hubProfiles', () => {
  it('leaves out hubs linked through this computer', async () => {
    const { hubProfiles } = await import('../src/hub-ui.js');
    const list = hubProfiles([
      { id: 'a', name: 'direct', kind: 'direct', baseUrl: 'https://a' },
      { id: 'b', name: 'linked', kind: 'user-link', baseUrl: 'https://b' },
    ] as never);
    expect(list.map((p) => p.id)).toEqual(['a']);
  });
});

describe('linkState', () => {
  it('says how a connected link reaches its hub, and why one is offline', async () => {
    const { linkState } = await import('../src/hub-ui.js');
    const base = { id: 'u', name: 'cloud', kind: 'user-link', signedIn: true };
    expect(linkState({ ...base, link: { state: 'connected', transport: 'WebTransport' } })).toContain('linked over WebTransport');
    expect(linkState({ ...base, link: { state: 'offline', error: 'HTTP 405' } })).toContain('title="HTTP 405"');
    expect(linkState({ ...base, signedIn: false })).toContain('signed out');
  });
});
