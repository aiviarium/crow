// @vitest-environment happy-dom
// The settings editors: the nodes table, access rules and secrets, and this
// app's settings, over a fake sparrow.hub.admin.
import { describe, expect, it, vi } from 'vitest';
import { cbor } from '@aiviarium/sparrow';
import { run, settled, type, until } from './react.js';
import { renderAccess, renderAppSettings, renderNodes, type Connections, type HubContext, type HubSession } from '../src/hub-ui.js';
import { unmountScreen } from '../src/hub-screens.js';
import type { AdminConfig } from '../src/settings.js';

function admin(config: AdminConfig, secrets: string[]) {
  let revision = 1;
  const commits: AdminConfig[] = [];
  const call = vi.fn(async (_f: string | number, method: string | number, input?: unknown) => {
    switch (method) {
      case 'get':
        return { revision, config, state: 'active' };
      case 'listSecrets':
        return [...secrets];
      case 'validate':
        return [];
      case 'commit':
        commits.push((input as { config: AdminConfig }).config);
        config = (input as { config: AdminConfig }).config;
        return ++revision;
      default:
        return null;
    }
  });
  const sess: HubSession = { peerFacet: (f) => (f === 'sparrow.hub.admin' ? {} : undefined), call };
  return { sess, call, commits };
}

const ctx = (sess: HubSession | null, connections?: Partial<Connections>): HubContext => ({
  session: sess,
  status: 'connected',
  transport: 'WT',
  hub: { name: 'Hub', remote: true },
  ...(connections ? { connections: { profiles: [], peers: [], ...connections } as unknown as Connections } : {}),
});

const button = (scope: Element, label: string) => [...scope.querySelectorAll('button')].find((b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label);
const mounted = () => {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return el;
};

describe('settings screens', () => {
  const cfg = (): AdminConfig => ({
    nodes: {
      'acme.charts': { link: { variant: 'credential', value: 'charts-link' }, peer: true },
      'acme.db': { link: { variant: 'credential', value: 'db-link' }, enabled: false },
    },
    extensions: { 'ref.policy': cbor.encode([['user:ada', '*', 'manage']]) },
  });

  it('lists nodes and disables one through a commit', async () => {
    const { sess, commits } = admin(cfg(), ['charts-link', 'db-link']);
    const el = mounted();
    await settled(() => renderNodes(el, ctx(sess)));
    const rows = [...el.querySelectorAll('tbody tr')];
    expect(rows.map((r) => r.querySelector('.sp-mono')?.textContent)).toEqual(['acme.charts', 'acme.db']);
    expect(rows[1]!.textContent).toContain('disabled');
    run(() => button(rows[0]!, 'Disable')!.click());
    await until(() => expect(commits.length).toBe(1));
    expect(commits[0]!.nodes['acme.charts']!.enabled).toBe(false);
    run(() => unmountScreen(el));
    el.remove();
  });

  it('edits access rules, checks them and saves them as a whole', async () => {
    const { sess, commits } = admin(cfg(), ['charts-link', 'spare']);
    const el = mounted();
    await settled(() => renderAccess(el, ctx(sess)));
    expect(el.querySelector('[data-screen="access"]')).not.toBeNull();
    // The text fields only: each level's select keeps a hidden input of its own.
    const inputs = () => [...el.querySelectorAll<HTMLInputElement>('table[aria-label="Access rules"] input, [aria-label="Access rules"] input')].filter((i) => i.getAttribute('aria-hidden') !== 'true');
    expect(inputs()[0]!.value).toBe('user:ada');
    expect(button(el, 'Save changes')).toBeUndefined();
    run(() => button(el, 'Add rule')!.click());
    const who = inputs()[2]!;
    type(who, 'nobody');
    // Typing does not draw the row again, which would take the focus away.
    expect(who.isConnected).toBe(true);
    run(() => button(el, 'Save changes')!.click());
    expect(el.textContent).toContain('Who is user:<id>');
    expect(commits.length).toBe(0);
    type(who, 'group:ops');
    run(() => button(el, 'Save changes')!.click());
    await until(() => expect(commits.length).toBe(1));
    expect(cbor.decode(commits[0]!.extensions!['ref.policy']!)).toEqual([
      ['user:ada', '*', 'manage'],
      ['group:ops', '*', 'use'],
    ]);
    // A secret a node uses has no delete action.
    expect(button(el, 'Delete charts-link')).toBeFalsy();
    expect(button(el, 'Delete spare')!.disabled).toBe(false);
    run(() => unmountScreen(el));
    el.remove();
  });

  it('saves this app’s settings from the save bar', async () => {
    const updateSettings = vi.fn(async () => {});
    const el = mounted();
    await settled(() => renderAppSettings(el, ctx(null, { updateSettings, oidcBrowser: 'system', oidcCallbackPort: 0, rootKeys: [], profiles: [{ id: 'a', name: 'cloud', kind: 'direct', baseUrl: 'https://c' }] as never })));
    expect(el.textContent).toContain('Show performance');
    expect(el.textContent).toContain('cloud');
    expect(button(el, 'Save')).toBeUndefined();
    const port = el.querySelector<HTMLInputElement>('#sp-callback-port')!;
    type(port, '80');
    run(() => button(el, 'Save')!.click());
    expect(el.textContent).toContain('between 1024 and 65535');
    type(port, '8123');
    run(() => button(el, 'Save')!.click());
    await until(() => expect(updateSettings).toHaveBeenCalledWith({ oidcBrowser: 'system', oidcCallbackPort: 8123, rootKeys: [] }));
    run(() => unmountScreen(el));
    el.remove();
  });

  it('offers spelling settings in the desktop app only', async () => {
    const el = mounted();
    await settled(() => renderAppSettings(el, ctx(null, { updateSettings: vi.fn(async () => {}), oidcBrowser: 'system', oidcCallbackPort: 0, rootKeys: [], profiles: [] as never })));
    expect(el.textContent).not.toContain('Spelling');
    run(() => unmountScreen(el));
    el.remove();

    let state = { enabled: true, languages: ['en-US'], custom: false, system: ['en-US'], available: ['en-US', 'de', 'fr'] };
    const set = vi.fn(async (patch: { enabled?: boolean; languages?: string[] }) => {
      state = { ...state, ...patch, custom: patch.languages ? patch.languages.length > 0 : state.custom };
      return state;
    });
    (window as { sparrowElectron?: object }).sparrowElectron = { spelling: { misspelled: () => false, suggest: () => [], add: async () => true, state: async () => state, set } };
    try {
      const desk = mounted();
      await settled(() => renderAppSettings(desk, ctx(null, { updateSettings: vi.fn(async () => {}), oidcBrowser: 'system', oidcCallbackPort: 0, rootKeys: [], profiles: [] as never })));
      await until(() => expect(desk.textContent).toContain('Spelling'));
      expect(desk.textContent).toContain('Following the system');
      const toggle = desk.querySelector<HTMLElement>('#sp-spell-toggle')!;
      run(() => toggle.click());
      await until(() => expect(set).toHaveBeenCalledWith({ enabled: false }));
      await until(() => expect(desk.querySelector<HTMLInputElement>('#sp-spell-languages')?.disabled || desk.querySelector('#sp-spell-languages')?.closest('[data-disabled]')).toBeTruthy());
      run(() => unmountScreen(desk));
      desk.remove();
    } finally {
      delete (window as { sparrowElectron?: object }).sparrowElectron;
    }
  });
});
