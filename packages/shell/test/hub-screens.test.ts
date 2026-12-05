// @vitest-environment happy-dom
// The hub's own screens, through the mountScreen entry points.
import { describe, expect, it, vi } from 'vitest';
import { run, settled, type, until } from './react.js';
import { renderOverview, renderSecrets, type HubContext, type HubSession } from '../src/hub-ui.js';
import { unmountScreen } from '../src/hub-screens.js';

function session(secrets: string[]): HubSession & { call: ReturnType<typeof vi.fn> } {
  const call = vi.fn(async (_f: string | number, method: string | number, input?: unknown) => {
    if (method === 'listSecrets') return [...secrets];
    if (method === 'setSecret') secrets.push((input as { name: string }).name);
    return null;
  });
  return { peerSchema: { facets: [{ name: 'sparrow.web', version: '1.0.0' }] }, peerFacet: () => ({}), call };
}

const ctx = (sess: HubSession | null): HubContext => ({
  session: sess,
  status: 'connected',
  transport: 'WT',
  hub: { name: 'Local hub', remote: false, principal: 'user:ada' },
  modules: { loaded: [], errors: [{ id: 'acme.bad', version: '1.0.0', reason: 'bad signature' }] },
});

describe('hub screens', () => {
  it("lists every module the page runs, the hub's and this app's, with what each mounts on", async () => {
    const el = document.createElement('div');
    const sess: HubSession = {
      ...session([]),
      peerSchema: {
      facets: [
        { name: 'sparrow.web', version: '1.0.0' },
        { name: 'acme.notes', version: '1.0.0', implements: Uint8Array.of(0x0a, 0x0b) },
      ],
        annotations: { 'sparrow.interfaces': new Map([[Uint8Array.of(0x0a, 0x0b), ['acme.notes', '1.2.0']]]) },
      } as HubSession['peerSchema'],
    };
    const none = new Uint8Array();
    const c: HubContext = {
      ...ctx(sess),
      modules: {
        loaded: [
          { id: 'acme.notes.ui', version: '1.2.0', facet: 'acme.notes', hash: Uint8Array.of(1), load: 'eager', source: 'hub' },
          { id: 'rookery.console.web', version: '0.4.0', facet: 'rookery.console', hash: none, load: 'eager', source: 'local' },
          { id: 'parrot.agents.web', version: '0.4.0', facet: 'parrot.agents', hash: none, load: 'eager', source: 'local', mounts: 'parrot.agents ^1.7.0' },
        ],
        errors: [],
      },
    };
    await settled(() => renderOverview(el, c));
    const rows = [...el.querySelectorAll('[data-screen="overview"] table')].at(-1)!.querySelectorAll('tbody tr');
    const cells = [...rows].map((r) => [...r.querySelectorAll('td')].map((td) => td.textContent?.trim()));
    expect(cells).toEqual([
      ['acme.notes.ui', '1.2.0', 'Hub', 'acme.notes@1.2.0 (acme.notes)', 'loaded'],
      ['rookery.console.web', '0.4.0', 'This app', 'rookery.console', 'loaded'],
      ['parrot.agents.web', '0.4.0', 'This app', 'parrot.agents ^1.7.0', 'loaded'],
    ]);
    expect(el.textContent).not.toContain('No web modules');
    run(() => unmountScreen(el));
  });

  it('draws the overview, and loads again in place when drawn again', async () => {
    const el = document.createElement('div');
    const c = ctx(session([]));
    await settled(() => renderOverview(el, c));
    expect(el.querySelector('[data-screen="overview"]')).not.toBeNull();
    expect(el.textContent).toContain('sparrow.web');
    expect(el.textContent).toContain('user:ada');
    expect(el.textContent).toContain('1 rejected');
    const first = el.firstElementChild;
    await settled(() => renderOverview(el, c));
    expect(el.firstElementChild).toBe(first);
    run(() => unmountScreen(el));
    expect(el.textContent).toBe('');
  });

  it('lists secrets and sets one', async () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const sess = session(['peer-eu']);
    await settled(() => renderSecrets(el, ctx(sess)));
    expect([...el.querySelectorAll('tbody .sp-mono')].map((n) => n.textContent)).toEqual(['peer-eu']);
    const [name, value] = [...el.querySelectorAll('input')] as HTMLInputElement[];
    type(name!, 'peer-us');
    type(value!, 's3cret');
    run(() => el.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    await until(() => expect([...el.querySelectorAll('tbody .sp-mono')].map((n) => n.textContent)).toEqual(['peer-eu', 'peer-us']));
    expect(sess.call).toHaveBeenCalledWith('sparrow.hub.admin', 'setSecret', { name: 'peer-us', value: new TextEncoder().encode('s3cret') });
    run(() => unmountScreen(el));
    el.remove();
  });
});
