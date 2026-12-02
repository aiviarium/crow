// @vitest-environment happy-dom
// The connect dialog as a component (connect-dialog.tsx): a connection string, the manual form and saved hubs.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { run, tick, type, until } from './react.js';
import { openConnectDialog, type Connections, type HubContext } from '../src/hub-ui.js';

const closers: (() => void)[] = [];
afterEach(() => run(() => closers.splice(0).forEach((c) => c())));

function context(over: Partial<Connections> = {}): { ctx: HubContext; conn: Connections } {
  const conn = {
    profiles: [{ id: 'cloud', name: 'cloud', kind: 'direct', baseUrl: 'https://hub.cloud.example' }],
    peers: [],
    parse: vi.fn(async (raw: string) => {
      if (!raw.startsWith('sparrow://')) throw new Error('not a sparrow:// string');
      return { kind: 'connect', url: 'https://hub.example.com', name: 'Prod', token: 't0k' };
    }),
    discoverAuth: vi.fn(async () => ({ modes: ['token'] })),
    signIn: vi.fn(),
    connectRemote: vi.fn(async () => {}),
    removePeer: vi.fn(),
    selectProfile: vi.fn(async () => {}),
    deleteProfile: vi.fn(),
    useLocal: vi.fn(async () => {}),
    connectionString: vi.fn(),
    ...over,
  } as unknown as Connections;
  return { conn, ctx: { session: null, status: 'connected', transport: 'WT', hub: { name: 'Local', remote: false }, connections: conn } };
}

const dialog = () => document.querySelector('[role="dialog"]') as HTMLElement | null;
const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);

describe('connect dialog', () => {
  it('reads a connection string, shows it and connects', async () => {
    const { ctx, conn } = context();
    closers.push(run(() => openConnectDialog(ctx)));
    await tick();
    expect(dialog()?.textContent).toContain('Connect a hub');
    const area = document.querySelector<HTMLTextAreaElement>('#sp-connect-uri')!;
    type(area, 'nonsense');
    await tick();
    expect(dialog()!.textContent).toContain('not a sparrow:// string');
    expect(button('Connect')!.disabled).toBe(true);
    type(area, 'sparrow://connect?url=https://hub.example.com&name=Prod');
    await tick();
    expect(dialog()!.textContent).toContain('https://hub.example.com');
    run(() => button('Connect')!.click());
    await until(() => expect(conn.connectRemote).toHaveBeenCalledWith({ name: 'Prod', url: 'https://hub.example.com', token: 't0k', rootKey: '' }));
    await until(() => expect(dialog()).toBeNull());
  });

  it('connects to a saved hub, and keeps a failure in the dialog', async () => {
    const { ctx, conn } = context({ selectProfile: vi.fn(async () => Promise.reject(new Error('hub is down'))) });
    closers.push(run(() => openConnectDialog(ctx, { tab: 'saved' })));
    await tick();
    expect(dialog()!.textContent).toContain('cloud');
    run(() => button('Connect')!.click());
    await until(() => expect(dialog()!.textContent).toContain('hub is down'));
    expect(conn.selectProfile).toHaveBeenCalledWith('cloud');
  });

  it('opens one dialog at a time', async () => {
    const { ctx } = context();
    closers.push(run(() => openConnectDialog(ctx)));
    closers.push(run(() => openConnectDialog(ctx, { tab: 'manual' })));
    await tick();
    await until(() => expect(document.querySelectorAll('[role="dialog"]').length).toBe(1));
    expect(document.querySelector('#sp-hub-url')).not.toBeNull();
  });
});
