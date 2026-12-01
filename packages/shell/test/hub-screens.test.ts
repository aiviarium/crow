// @vitest-environment happy-dom
// The hub's own screens as components (hub-screens.tsx), through the mountScreen entry points older callers use.
import { describe, expect, it, vi } from 'vitest';
import { flush } from 'solid-js';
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
  it('draws the overview, and loads again in place when drawn again', async () => {
    const el = document.createElement('div');
    const c = ctx(session([]));
    await renderOverview(el, c);
    expect(el.querySelector('[data-screen="overview"]')).not.toBeNull();
    expect(el.textContent).toContain('sparrow.web');
    expect(el.textContent).toContain('user:ada');
    expect(el.textContent).toContain('1 rejected');
    const first = el.firstElementChild;
    await renderOverview(el, c);
    expect(el.firstElementChild).toBe(first);
    unmountScreen(el);
    expect(el.textContent).toBe('');
  });

  it('lists secrets and sets one', async () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const sess = session(['peer-eu']);
    await renderSecrets(el, ctx(sess));
    expect([...el.querySelectorAll('tbody .sp-mono')].map((n) => n.textContent)).toEqual(['peer-eu']);
    const [name, value] = [...el.querySelectorAll('input')] as HTMLInputElement[];
    name!.value = 'peer-us';
    name!.dispatchEvent(new Event('input', { bubbles: true }));
    value!.value = 's3cret';
    value!.dispatchEvent(new Event('input', { bubbles: true }));
    flush();
    el.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect([...el.querySelectorAll('tbody .sp-mono')].map((n) => n.textContent)).toEqual(['peer-eu', 'peer-us']));
    expect(sess.call).toHaveBeenCalledWith('sparrow.hub.admin', 'setSecret', { name: 'peer-us', value: new TextEncoder().encode('s3cret') });
    unmountScreen(el);
    el.remove();
  });
});
