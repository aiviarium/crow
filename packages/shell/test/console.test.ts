// @vitest-environment happy-dom
// The console as a React component (console.tsx), mounted by mountWorkspace: screens, the navigation, the head, the hubs in
// Settings and the pill.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { run, tick, type, until } from './react.js';
import { mountSwitcher, mountWorkspace, root } from '../src/hub-ui.js';
import { FAKE_CONTEXT, registerFakeHub } from '../src/playground/fake-hub.js';

const cleanups: (() => void)[] = [];
afterEach(() => {
  run(() => {
    root.nav.home();
    cleanups.splice(0).forEach((c) => c());
  });
  document.body.innerHTML = '';
});

const row = (el: ParentNode, label: string) =>
  [...el.querySelectorAll<HTMLElement>('.sp-side__label')].find((s) => s.textContent?.trim() === label)?.closest('button') ?? undefined;
const title = (el: HTMLElement) => el.querySelector('.sp-main__head h1')?.textContent;

function mounted() {
  const el = document.createElement('div');
  document.body.append(el);
  const ws = run(() => mountWorkspace(el, FAKE_CONTEXT, { onImmersive: vi.fn() }));
  cleanups.push(() => ws.dispose());
  return { el, ws };
}

describe('console', () => {
  it('starts on the first destination, and going home stays home, the root in the sidebar and the main view', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    expect(root.nav.location().stack.length).toBeGreaterThan(0);
    run(() => root.nav.home());
    await tick();
    await tick();
    expect(root.nav.location().stack).toEqual([]);
    const home = el.querySelector('.sp-main [data-part="nav-level"][data-form="home"]');
    expect(home).not.toBeNull();
    expect(home!.textContent).toContain('Nodes & peers');
    expect(row(el.querySelector('.sp-sidebar')!, 'Nodes & peers')).toBeDefined();
  });

  it('lists the screens and the destinations, and opens them', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    const side = el.querySelector('[data-part="nav-level"]')!;
    expect(row(side, 'Overview')).toBeDefined();
    expect(row(side, 'Nodes & peers')).toBeDefined();
    run(() => row(side, 'Nodes & peers')!.click());
    await tick();
    // A subject with one page shows it, and the sidebar stays where it was with its entry marked.
    expect(title(el)).toBe('Nodes & peers');
    expect(row(side, 'Nodes & peers')!.getAttribute('aria-current')).toBe('page');
    run(() => row(side, 'Machines')!.click());
    await tick();
    expect(title(el)).toBe('Machines');
    expect(el.querySelector('[data-part="collection"]')).not.toBeNull();
    expect(row(side, 'Nodes & peers')!.getAttribute('aria-current')).toBeNull();
  });

  it('draws the history and the trail in its head and lists destinations by group', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    const side = el.querySelector('[data-part="nav-level"]')!;
    const head = el.querySelector('.sp-main__head')!;
    const crumbs = () => Array.from(head.querySelectorAll('.sp-trail__crumb')).map((c) => c.textContent?.trim());
    run(() => row(side, 'Machines')!.click());
    await tick();
    expect(crumbs()).toEqual(['Machines']);
    // The view draws no back button, trail or commands menu of its own.
    expect(el.querySelector('.sp-area .sp-trail, .sp-area [aria-label="Back"], .sp-area [aria-label="Commands"]')).toBeNull();
    // The head: history, trail, what can be done here, Search and Immersive; no stepper, refresh or hub switch.
    expect(head.querySelector('[data-part="stepper"], [aria-label="Refresh"]')).toBeNull();
    expect(head.textContent).not.toContain('Switch hub');
    const end = Array.from(head.querySelectorAll('.sp-main__end > button')).map((b) => b.getAttribute('aria-label'));
    expect(end.slice(-2)).toEqual(['Search', 'Immersive']);

    // People, Groups and Grants are under their group's heading.
    expect(Array.from(side.querySelectorAll('.sp-side__heading')).map((h) => h.textContent?.trim())).toContain('Team');
    run(() => row(side, 'Groups')!.click());
    await tick();
    expect(crumbs()).toEqual(['Groups']);
    expect(title(el)).toBe('Groups');

    // A group drills in: the trail grows, back returns to Groups, forward to the group.
    run(() => root.nav.open({ kind: 'group', id: 'ops', label: 'Operations' }));
    await tick();
    expect(crumbs().slice(0, 2)).toEqual(['Groups', 'Operations']);
    run(() => (head.querySelector('[aria-label="Back"]') as HTMLButtonElement).click());
    await tick();
    expect(crumbs()).toEqual(['Groups']);
    run(() => (head.querySelector('[aria-label="Forward"]') as HTMLButtonElement).click());
    await tick();
    expect(crumbs().slice(0, 2)).toEqual(['Groups', 'Operations']);
  });

  it('enters a screen with several pages and lists them, with no tabs', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    const side = el.querySelector('[data-part="nav-level"]')!;
    expect(row(side, 'Storage')).toBeUndefined();
    run(() => row(side, 'Settings')!.click());
    await tick();
    expect(side.querySelector('.sp-side__name')?.textContent).toBe('Settings');
    expect(row(side, 'This app')!.getAttribute('aria-current')).toBe('page');
    expect(row(side, 'Storage')).toBeDefined();
    expect(el.querySelector('[role="tab"]')).toBeNull();
    run(() => row(side, 'Storage')!.click());
    await tick();
    expect(title(el)).toBe('Storage');
    expect(row(side, 'Storage')!.getAttribute('aria-current')).toBe('page');
    expect(row(side, 'This app')!.getAttribute('aria-current')).toBeNull();
    run(() => (side.querySelector('.sp-side__up') as HTMLButtonElement).click());
    await tick();
    expect(row(side, 'Nodes & peers')).toBeDefined();
  });

  it('lists only the scope in the sidebar, with its pages by group', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    run(() => root.nav.go('hosts'));
    run(() => root.nav.open({ kind: 'host', id: 'h1', label: 'atelier' }));
    await tick();
    const side = el.querySelector('[data-part="nav-level"]')!;
    expect(side.querySelector('.sp-side__name')?.textContent).toBe('atelier');
    expect(Array.from(side.querySelectorAll('.sp-side__heading')).map((h) => h.textContent?.trim())).toEqual(expect.arrayContaining(['Use', 'Run', 'Set up']));
    // The hub's screens and the other destinations are a step up, not beside the scope.
    expect(row(side, 'Nodes & peers')).toBeUndefined();
    run(() => row(side, 'Logs')!.click());
    await tick();
    expect(root.nav.current()?.page).toBe('host.logs');
    run(() => (side.querySelector('.sp-side__up') as HTMLButtonElement).click());
    await tick();
    expect(row(side, 'Nodes & peers')).toBeDefined();
  });

  it('shows the hub and its status, and switches hubs only in Settings', async () => {
    const { el } = mounted();
    await tick();
    expect(el.querySelector('.sp-sidebar__hub-name')?.textContent).toBe('Playground');
    expect(el.querySelector('.sp-sidebar__hub .sp-dot--live')).not.toBeNull();
    expect(el.querySelector('nav[aria-label="Hubs"]')).toBeNull();
    expect(el.textContent).not.toContain('Connect a hub');
    // Ctrl+Shift+K no longer switches hubs.
    const ev = new KeyboardEvent('keydown', { key: 'K', ctrlKey: true, shiftKey: true, cancelable: true });
    run(() => window.dispatchEvent(ev));
    await tick();
    expect(ev.defaultPrevented).toBe(false);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    run(() => row(el.querySelector('[data-part="nav-level"]')!, 'Settings')!.click());
    await tick();
    await tick();
    const hubs = el.querySelector('[data-screen="settings"]')!;
    expect(hubs.textContent).toContain('cloud');
    expect(el.textContent).toContain('Add a hub');
  });

  it('opens the palette with Ctrl+K and goes where it is told', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    run(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, cancelable: true })));
    await tick();
    const input = document.querySelector<HTMLInputElement>('.sp-palette__input')!;
    expect(input).not.toBeNull();
    type(input, 'nodes');
    await tick();
    run(() => (document.querySelector('.sp-palette__item') as HTMLElement).click());
    await tick();
    expect(title(el)).toBe('Nodes & peers');
    expect(document.querySelector('.sp-palette__input')).toBeNull();
  });

  it('opens a panel from Ctrl+Shift+P beside the place, about the thing shown', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    run(() => row(el.querySelector('[data-part="nav-level"]')!, 'Machines')!.click());
    await tick();
    run(() => root.nav.open({ kind: 'machine', id: 'm1', label: 'build-01' }));
    await tick();
    const ev = new KeyboardEvent('keydown', { key: 'P', ctrlKey: true, shiftKey: true, cancelable: true });
    run(() => window.dispatchEvent(ev));
    await tick();
    expect(ev.defaultPrevented).toBe(true);
    const input = document.querySelector<HTMLInputElement>('.sp-palette__input')!;
    expect(input).not.toBeNull();
    type(input, '>Notes');
    await tick();
    run(() => [...document.querySelectorAll<HTMLElement>('.sp-palette__item')].find((i) => i.textContent?.includes('Notes'))!.click());
    await tick();
    expect(el.querySelector('.sp-area__side')?.textContent).toContain('About build-01');
    run(() => root.nav.closePanel());
    run(() => root.nav.go('overview'));
    await tick();
  });

  it('shows the pill, and the shell over the app with Ctrl+.', async () => {
    const stop = run(() => mountSwitcher(FAKE_CONTEXT, { name: 'Notes' }));
    cleanups.push(stop);
    await tick();
    const pill = document.querySelector<HTMLButtonElement>('.sp-fab')!;
    expect(pill.textContent).toContain('Crow');
    run(() => pill.click());
    await tick();
    expect(pill.hidden).toBe(true);
    expect(document.querySelector('.sp-tabout .sp-imm')).not.toBeNull();
    run(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: '.', ctrlKey: true })));
    await tick();
    expect(pill.hidden).toBe(false);
  });
});
