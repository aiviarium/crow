// @vitest-environment happy-dom
// The console as a Solid component (console.tsx), mounted by mountWorkspace: screens, places, the head, the hubs in
// Settings and the pill.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush } from 'solid-js';
import { mountSwitcher, mountWorkspace, root } from '../src/hub-ui.js';
import { FAKE_CONTEXT, registerFakeHub } from '../src/playground/fake-hub.js';

const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach((c) => c());
  document.body.innerHTML = '';
});

const tick = async () => {
  flush();
  await new Promise((r) => setTimeout(r, 0));
  flush();
};
const row = (el: ParentNode, label: string) =>
  [...el.querySelectorAll<HTMLElement>('.sp-side__label')].find((s) => s.textContent?.trim() === label)?.closest('button') ?? undefined;
const title = (el: HTMLElement) => el.querySelector('.sp-main__head h1')?.textContent;

function mounted() {
  const el = document.createElement('div');
  document.body.append(el);
  const ws = mountWorkspace(el, FAKE_CONTEXT, { onImmersive: vi.fn() });
  cleanups.push(() => ws.dispose());
  return { el, ws };
}

describe('console', () => {
  it('lists the screens and the places, and opens them', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    const side = el.querySelector('[data-part="nav-sidebar"]')!;
    expect(row(side, 'Overview')).toBeDefined();
    expect(row(side, 'Nodes & peers')).toBeDefined();
    row(side, 'Nodes & peers')!.click();
    await tick();
    expect(title(el)).toBe('Nodes & peers');
    expect(row(side, 'Nodes & peers')!.getAttribute('aria-current')).toBe('page');
    const place = root.contributions.places.list().find((p) => !p.extends && p.section !== 'manage')!;
    row(side, place.label)!.click();
    await tick();
    expect(title(el)).toBe(place.label);
    expect(el.querySelector('.sp-area')).not.toBeNull();
    expect(row(side, 'Nodes & peers')!.getAttribute('aria-current')).toBeNull();
  });

  it('draws the history and the trail in its head and lists a root’s views in the sidebar', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    const side = el.querySelector('[data-part="nav-sidebar"]')!;
    const head = el.querySelector('.sp-main__head')!;
    const crumbs = () => Array.from(head.querySelectorAll('.sp-trail__crumb')).map((c) => c.textContent?.trim());
    const entries = () =>
      Array.from(row(side, 'People')?.closest('li')?.querySelectorAll('.sp-side__rows[data-depth="1"] .sp-side__row') ?? []).map((r) => [(r as Element).textContent?.trim(), (r as Element).hasAttribute('data-current')]);
    row(side, 'Machines')!.click();
    await tick();
    expect(crumbs()).toEqual(['Machines']);
    // The place's view draws no back button, trail or commands menu of its own.
    expect(el.querySelector('.sp-area .sp-trail, .sp-area [aria-label="Back"], .sp-area [aria-label="Commands"]')).toBeNull();
    // The head: history, trail, Search and Immersive; no lens switch, stepper, refresh or hub switch.
    expect(head.querySelector('[data-part="lens-switch"], [data-part="stepper"], [aria-label="Refresh"]')).toBeNull();
    expect(head.textContent).not.toContain('Switch hub');
    expect(Array.from(head.querySelectorAll('.sp-main__end button')).map((b) => b.getAttribute('aria-label'))).toEqual(['Search', 'Immersive']);

    // People's root has three views, listed under its row; Ctrl+2 puts the second on, and it is remembered.
    row(side, 'People')!.click();
    await tick();
    expect(entries()).toEqual([['People', true], ['Groups', false], ['Grants', false]]);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '2', ctrlKey: true, cancelable: true }));
    await tick();
    expect(entries()).toEqual([['People', false], ['Groups', true], ['Grants', false]]);
    expect(crumbs()).toEqual(['PeopleGroups']);
    expect(title(el)).toBe('People: Groups');
    row(side, 'Grants')!.click();
    await tick();
    expect(title(el)).toBe('People: Grants');
    row(side, 'Groups')!.click();
    await tick();

    // A group drills in under the view: the trail grows, back returns to Groups, forward to the group.
    root.nav.open({ kind: 'group', id: 'ops', label: 'Operations' });
    await tick();
    expect(crumbs()).toEqual(['PeopleGroups', 'Operations']);
    expect(head.querySelector('.sp-trail__switch')).toBeNull();
    expect(el.querySelectorAll('.sp-area__tabs [role="tab"]').length).toBe(2);
    (head.querySelector('[aria-label="Back"]') as HTMLButtonElement).click();
    await tick();
    expect(crumbs()).toEqual(['PeopleGroups']);
    (head.querySelector('[aria-label="Forward"]') as HTMLButtonElement).click();
    await tick();
    expect(crumbs()).toEqual(['PeopleGroups', 'Operations']);

    // Leaving and coming back opens the view last chosen.
    row(side, 'Machines')!.click();
    await tick();
    row(side, 'People')!.click();
    await tick();
    expect(entries()).toEqual([['People', false], ['Groups', true], ['Grants', false]]);
    root.nav.setLens('people.people');
    await tick();
  });

  it('lists only the scope in the sidebar, with its views under their lenses', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    root.nav.go('hosts');
    root.nav.open({ kind: 'host', id: 'h1', label: 'atelier' });
    await tick();
    const side = el.querySelector('[data-part="nav-sidebar"]')!;
    expect(side.querySelector('.sp-side__name')?.textContent).toBe('atelier');
    expect(Array.from(side.querySelectorAll('.sp-side__heading')).map((h) => h.textContent?.trim())).toEqual(['Use', 'Run', 'Set up']);
    // Sparrow's screens and the other places are a step up, not beside the scope.
    expect(row(side, 'Nodes & peers')).toBeUndefined();
    row(side, 'Logs')!.click();
    await tick();
    expect(root.nav.lenses().find((l) => l.current)?.id).toBe('host.lens.run');
    expect(el.querySelector('.sp-main__head [data-part="lens-switch"]')).toBeNull();
    root.nav.setLens('host.lens.use');
    (side.querySelector('.sp-side__up') as HTMLButtonElement).click();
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
    window.dispatchEvent(ev);
    await tick();
    expect(ev.defaultPrevented).toBe(false);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    row(el.querySelector('[data-part="nav-sidebar"]')!, 'Settings')!.click();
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
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, cancelable: true }));
    await tick();
    const input = document.querySelector<HTMLInputElement>('.sp-palette__input')!;
    expect(input).not.toBeNull();
    input.value = 'nodes';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    (document.querySelector('.sp-palette__item') as HTMLElement).click();
    await tick();
    expect(title(el)).toBe('Nodes & peers');
    expect(document.querySelector('.sp-palette__input')).toBeNull();
  });

  it('opens a panel from Ctrl+Shift+P beside the place, about the thing shown', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    row(el.querySelector('[data-part="nav-sidebar"]')!, 'Machines')!.click();
    await tick();
    root.nav.open({ kind: 'machine', id: 'm1', label: 'build-01' });
    await tick();
    const ev = new KeyboardEvent('keydown', { key: 'P', ctrlKey: true, shiftKey: true, cancelable: true });
    window.dispatchEvent(ev);
    await tick();
    expect(ev.defaultPrevented).toBe(true);
    const input = document.querySelector<HTMLInputElement>('.sp-palette__input')!;
    expect(input).not.toBeNull();
    input.value = '>Notes';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    [...document.querySelectorAll<HTMLElement>('.sp-palette__item')].find((i) => i.textContent?.includes('Notes'))!.click();
    await tick();
    expect(el.querySelector('.sp-area__side')?.textContent).toContain('About build-01');
    root.nav.closePanel();
    root.nav.go(root.contributions.places.list()[0]!.id);
    await tick();
  });

  it('shows the pill, and Sparrow over the app with Ctrl+.', async () => {
    const stop = mountSwitcher(FAKE_CONTEXT, { name: 'Notes' });
    cleanups.push(stop);
    await tick();
    const pill = document.querySelector<HTMLButtonElement>('.sp-fab')!;
    expect(pill.textContent).toContain('Sparrow');
    pill.click();
    await tick();
    expect(pill.hidden).toBe(true);
    expect(document.querySelector('.sp-tabout .sp-imm')).not.toBeNull();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '.', ctrlKey: true }));
    await tick();
    expect(pill.hidden).toBe(false);
  });
});
