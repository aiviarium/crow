// @vitest-environment happy-dom
// The sign-in flow: its steps without drawing (createSignInFlow), and the view that draws them.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { run, tick, until } from './react.js';
import type { Connections, HubContext } from '../src/hub-ui.js';
import { createSignInFlow, openSignIn, type Step } from '../src/sign-in.js';

function connections(over: Partial<Connections> = {}): Connections {
  return {
    profiles: [{ id: 'cloud', name: 'cloud', kind: 'direct', baseUrl: 'https://hub.cloud.example' }],
    peers: [],
    parse: vi.fn(),
    discoverAuth: vi.fn(async () => ({ modes: ['oidc', 'bearer'], oidc: { issuer: 'https://id.example.com' } })),
    signIn: vi.fn(async () => 'tok'),
    connectRemote: vi.fn(async () => {}),
    addUserLink: vi.fn(async () => {}),
    removePeer: vi.fn(),
    selectProfile: vi.fn(async () => {}),
    deleteProfile: vi.fn(),
    useLocal: vi.fn(),
    connectionString: vi.fn(),
    ...over,
  } as unknown as Connections;
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('sign-in steps', () => {
  it('starts on the address with the problem that kept the hub in use from connecting', () => {
    const problem = { title: 'Can’t connect.', text: 'The hub needs host API 3.4.0, and Crow 0.4.0 has 3.3.0. Update Crow.' };
    const flow = createSignInFlow(connections(), { problem }, { onStep: () => {}, onClose: () => {} });
    expect(flow.current()).toEqual({ kind: 'address', error: problem });
    flow.start();
    expect(flow.current()).toEqual({ kind: 'address', error: problem });
  });

  it('goes from an address through the sign-in to linking the hub', async () => {
    const conn = connections();
    const steps: Step['kind'][] = [];
    const onClose = vi.fn();
    const flow = createSignInFlow(conn, {}, { onStep: (s) => steps.push(s.kind), onClose });
    flow.start();
    flow.begin('hub.example.com');
    await settle();
    const signin = flow.current();
    expect(signin).toMatchObject({ kind: 'signin', issuer: 'https://id.example.com', keyAllowed: true, target: { url: 'https://hub.example.com', host: 'hub.example.com' } });
    flow.signIn((signin as Extract<Step, { kind: 'signin' }>).target, 'system');
    await settle();
    expect(flow.current().kind).toBe('route');
    flow.link((flow.current() as Extract<Step, { kind: 'route' }>).target);
    await settle();
    expect(conn.addUserLink).toHaveBeenCalledWith({ name: 'hub.example.com', url: 'https://hub.example.com', token: 'tok' });
    expect(steps).toEqual(['address', 'busy', 'busy', 'signin', 'waiting', 'route', 'busy', 'done']);
    flow.back();
    expect(flow.current()).toEqual({ kind: 'address', value: undefined });
  });

  it('signs in where the hub’s address sends it on to', async () => {
    const conn = connections({ discoverAuth: vi.fn(async () => ({ modes: ['oidc'], oidc: { issuer: 'https://id.example.com' }, url: 'https://hub.example.com:7443' })) });
    const flow = createSignInFlow(conn, {}, { onStep: () => {}, onClose: () => {} });
    flow.begin('hub.example.com');
    await settle();
    const signin = flow.current() as Extract<Step, { kind: 'signin' }>;
    expect(signin.target).toMatchObject({ url: 'https://hub.example.com:7443', host: 'hub.example.com' });
    flow.signIn(signin.target, 'system');
    await settle();
    expect(conn.signIn).toHaveBeenCalledWith('https://hub.example.com:7443', 'system', expect.anything());
    // Linking it replaces the link saved at the address asked first, so the hub is not linked twice.
    flow.link((flow.current() as Extract<Step, { kind: 'route' }>).target);
    await settle();
    expect(conn.addUserLink).toHaveBeenCalledWith({ name: 'hub.example.com', url: 'https://hub.example.com:7443', token: 'tok', replaces: 'https://hub.example.com' });
  });

  it('says what to do when the address is wrong, and asks for a key that failed again', async () => {
    const conn = connections({
      discoverAuth: vi.fn(async () => ({ modes: ['bearer'] })),
      connectRemote: vi.fn(async () => Promise.reject(Object.assign(new Error('unauthenticated'), { status: 401 }))),
    });
    const flow = createSignInFlow(conn, { route: 'direct' }, { onStep: () => {}, onClose: () => {} });
    flow.begin('nohost');
    await settle();
    expect(flow.current()).toMatchObject({ kind: 'address', value: 'nohost', error: { title: 'That doesn’t look like a hub address' } });
    flow.begin('hub.example.com');
    await settle();
    const key = flow.current() as Extract<Step, { kind: 'key' }>;
    expect(key.kind).toBe('key');
    flow.useKey(key.target, '');
    expect(flow.current()).toMatchObject({ kind: 'key', error: 'Enter the key you were given.' });
    flow.useKey(key.target, 'bad-key');
    await settle();
    expect(flow.current()).toMatchObject({ kind: 'key', error: 'That key didn’t work. Check it and try again.' });
  });
});

describe('sign-in view', () => {
  const closers: (() => void)[] = [];
  afterEach(() => run(() => closers.splice(0).forEach((c) => c())));
  const ctx = (conn: Connections): HubContext => ({ session: null, status: 'connected', transport: 'WT', connections: conn });

  it('draws the address step with recent hubs, and closes on Escape', async () => {
    closers.push(run(() => openSignIn(ctx(connections()))));
    await tick();
    const flowEl = document.querySelector('[data-part="flow"]') as HTMLElement;
    expect(flowEl.textContent).toContain('Connect to your workspace');
    expect(flowEl.textContent).toContain('cloud');
    expect(flowEl.querySelector('[data-step="address"]')).not.toBeNull();
    run(() => flowEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    await tick();
    await until(() => expect(document.querySelector('[data-part="flow"]')).toBeNull());
  });

  it('has no way out when required', async () => {
    closers.push(run(() => openSignIn(ctx(connections()), { required: true })));
    await tick();
    const flowEl = document.querySelector('[data-part="flow"]') as HTMLElement;
    expect([...flowEl.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Close' || b.textContent?.trim() === 'Skip for now')).toBe(false);
    run(() => flowEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    await tick();
    expect(document.querySelector('[data-part="flow"]')).not.toBeNull();
  });
});
