// @vitest-environment happy-dom
// The sign-in flow: its steps without drawing (createSignInFlow), and the view that draws them.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { run, tick, until } from './react.js';
import type { Connections, HubContext } from '../src/hub-ui.js';
import { createSignInFlow, openSignIn, type Step } from '../src/sign-in.js';
import { formatFingerprint, keyIdOf } from '../src/trust.js';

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
    expect(conn.addUserLink).toHaveBeenCalledWith({ name: 'hub.example.com', url: 'https://hub.example.com', token: 'tok', rootKey: '' });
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
    expect(conn.addUserLink).toHaveBeenCalledWith({ name: 'hub.example.com', url: 'https://hub.example.com:7443', token: 'tok', rootKey: '', replaces: 'https://hub.example.com' });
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

describe('trust on link', () => {
  const KEY = 'ab'.repeat(32);
  const OTHER = 'cd'.repeat(32);
  const publisher = (keys = [KEY]) => vi.fn(async () => ({ modes: ['bearer'], modules: { publisher: 'Acme', keys } }));

  it('asks once, with the publisher and fingerprint, and links with the key', async () => {
    const conn = connections({ discoverAuth: publisher() });
    const steps: Step['kind'][] = [];
    const flow = createSignInFlow(conn, { route: 'local' }, { onStep: (s) => steps.push(s.kind), onClose: () => {} });
    flow.begin('hub.example.com');
    await vi.waitFor(() => expect(flow.current().kind).toBe('trust'));
    const t = flow.current() as Extract<Step, { kind: 'trust' }>;
    expect(t.publisher).toBe('Acme');
    expect(t.keys).toEqual([KEY]);
    expect(t.fingerprint).toBe(formatFingerprint(await keyIdOf(KEY)));
    expect(t.fingerprint).toMatch(/^([0-9a-f]{4} ){7}[0-9a-f]{4}$/);
    flow.trust(t, true);
    await settle();
    expect(flow.current().kind).toBe('key');
    flow.useKey((flow.current() as Extract<Step, { kind: 'key' }>).target, 'tok');
    await settle();
    expect(conn.addUserLink).toHaveBeenCalledWith({ name: 'hub.example.com', url: 'https://hub.example.com', token: 'tok', rootKey: KEY });
    expect(steps.filter((k) => k === 'trust')).toHaveLength(1);
  });

  it('skips the question for a hub that already trusts the key, and goes on without the key when declined', async () => {
    const trusted = connections({ discoverAuth: publisher(), profiles: [{ id: 'd', name: 'x', kind: 'direct', baseUrl: 'https://hub.example.com', rootKeys: [KEY] }] });
    const flow = createSignInFlow(trusted, {}, { onStep: () => {}, onClose: () => {} });
    flow.begin('hub.example.com');
    await vi.waitFor(() => expect(flow.current().kind).toBe('key'));

    const conn = connections({ discoverAuth: publisher() });
    const f2 = createSignInFlow(conn, { route: 'direct' }, { onStep: () => {}, onClose: () => {} });
    f2.begin('hub.example.com');
    await vi.waitFor(() => expect(f2.current().kind).toBe('trust'));
    f2.trust(f2.current() as Extract<Step, { kind: 'trust' }>, false);
    await settle();
    f2.useKey((f2.current() as Extract<Step, { kind: 'key' }>).target, 'tok');
    await settle();
    expect(conn.connectRemote).toHaveBeenCalledWith(expect.objectContaining({ rootKey: '' }));
  });

  it('pre-fills the key from a connect link and refuses one the hub does not advertise', async () => {
    const link = (rk: string) => vi.fn(async () => ({ kind: 'connect' as const, url: 'https://hub.example.com', token: 'tok', rootKeys: [rk] }));
    // No publisher advertised: the link's key is what the person is asked about.
    const conn = connections({ parse: link(KEY), discoverAuth: vi.fn(async () => ({ modes: ['bearer'] })) });
    const flow = createSignInFlow(conn, { route: 'direct' }, { onStep: () => {}, onClose: () => {} });
    flow.begin('sparrow://connect?x');
    await vi.waitFor(() => expect(flow.current().kind).toBe('trust'));
    expect((flow.current() as Extract<Step, { kind: 'trust' }>).keys).toEqual([KEY]);
    flow.trust(flow.current() as Extract<Step, { kind: 'trust' }>, true);
    await settle();
    expect(conn.connectRemote).toHaveBeenCalledWith(expect.objectContaining({ token: 'tok', rootKey: KEY }));

    const bad = connections({ parse: link(OTHER), discoverAuth: publisher() });
    const f2 = createSignInFlow(bad, { route: 'direct' }, { onStep: () => {}, onClose: () => {} });
    f2.begin('sparrow://connect?x');
    await vi.waitFor(() => expect(f2.current().kind).toBe('error'));
    expect(f2.current()).toMatchObject({ error: { title: 'This hub’s publisher doesn’t match the invite' } });
    expect(bad.connectRemote).not.toHaveBeenCalled();
    expect(bad.addUserLink).not.toHaveBeenCalled();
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
