// @vitest-environment happy-dom
// The frame draws the workbench, or immersive where a mount asks for it, and the workbench's own parts: open places
// as tabs, the activity bar, the app bar and the app's menu behind its mark.
import { afterEach, describe, expect, it } from 'vitest';
import { run, tick } from './react.js';
import { forcePhone, mountShell, root } from '../src/hub-ui.js';
import { layoutOf } from '../src/layouts.js';
import { FAKE_CONTEXT, registerFakeHub } from '../src/playground/fake-hub.js';
import { editors } from '../src/editor-area.js';
import { emptyEditors } from '../src/editors.js';

const cleanups: (() => void)[] = [];
afterEach(() => {
  run(() => {
    root.nav.home();
    cleanups.splice(0).forEach((c) => c());
    forcePhone(null);
    editors.set(emptyEditors());
  });
  document.body.innerHTML = '';
});

async function shell(layout?: string) {
  registerFakeHub();
  run(() => forcePhone(false));
  const el = document.createElement('div');
  document.body.append(el);
  const s = run(() => mountShell(el, FAKE_CONTEXT, layout ? { layout } : {}));
  cleanups.push(() => s.dispose());
  await tick();
  await tick();
  return { el, s };
}

/** The items of the menu open now, by their names. */
const menuItems = () => Array.from(document.querySelectorAll<HTMLElement>('[role="menu"]:not([data-ending-style]) [role="menuitem"] > span')).map((m) => m.textContent?.trim() ?? '');

describe('layouts', () => {
  it('reads asked-for names, the workbench’s old one too', () => {
    expect(layoutOf('console')).toBe('workbench');
    expect(layoutOf('immersive')).toBe('immersive');
    expect(layoutOf('nope')).toBeUndefined();
  });

  it('draws the workbench unless immersive is asked for, and offers no switch between them', async () => {
    const { el, s } = await shell();
    expect(s.layout()).toBe('workbench');
    expect(el.querySelector('.sp-shell')?.getAttribute('data-layout')).toBe('workbench');
    expect(root.renderer.peek()).toBe('console');
    expect(el.querySelector('[aria-label="Immersive layout"]')).toBeNull();
    run(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true, cancelable: true })));
    await tick();
    expect(el.querySelector('.sp-imm')).toBeNull();
    const imm = await shell('immersive');
    expect(imm.s.layout()).toBe('immersive');
    expect(root.renderer.peek()).toBe('immersive');
  });
});

describe('workbench', () => {
  const tabs = (el: HTMLElement) => Array.from(el.querySelectorAll<HTMLElement>('.sp-egroup__tabs [role="tab"]'));

  it('keeps each place opened as a tab, goes back to it, and closes to the neighbour', async () => {
    const { el } = await shell('workbench');
    const names = () => tabs(el).map((t) => t.textContent?.trim());
    run(() => root.nav.go('machines'));
    await tick();
    // Opened by navigating, a place is a preview: the next one replaces it, until it is kept.
    run(() => root.nav.go('hub.nodes'));
    await tick();
    expect(names()).not.toContain('Machines');
    run(() => root.nav.go('machines'));
    await tick();
    run(() => tabs(el).find((t) => t.textContent?.trim() === 'Machines')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
    run(() => root.nav.go('hub.nodes'));
    await tick();
    expect(names()).toEqual(expect.arrayContaining(['Machines', 'Peers']));
    expect(tabs(el).find((t) => t.getAttribute('aria-selected') === 'true')?.textContent?.trim()).toBe('Peers');
    run(() => tabs(el).find((t) => t.textContent?.trim() === 'Machines')!.click());
    await tick();
    expect(root.nav.location().stack[0]?.node).toBe('machines');
    run(() => el.querySelector<HTMLButtonElement>('[aria-label="Close Machines"]')!.click());
    await tick();
    expect(names()).not.toContain('Machines');
    expect(root.nav.location().stack[0]?.node).not.toBe('machines');
  });

  it('shows the view picked on the activity bar, and hides the side bar when it is picked again', async () => {
    const { el } = await shell('workbench');
    const act = (label: string) => el.querySelector<HTMLButtonElement>(`.sp-bench__activity [aria-label="${label}"]`)!;
    // Another view first: the view shown may be kept from before.
    run(() => act('Team').click());
    await tick();
    run(() => act('Mesh').click());
    await tick();
    expect(act('Mesh').getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelector('.sp-sidebar')?.getAttribute('aria-label')).toBe('Mesh');
    run(() => act('Mesh').click());
    await tick();
    expect(el.querySelector('.sp-sidebar')).toBeNull();
    expect(el.querySelector('.sp-main')).not.toBeNull();
    run(() => act('Mesh').click());
    await tick();
    expect(el.querySelector('.sp-sidebar')?.getAttribute('aria-label')).toBe('Mesh');
  });

  it('draws the connection in the app bar only while it is not up', async () => {
    const { el } = await shell('workbench');
    const bar = el.querySelector('.sp-bench [data-part="app-bar"]')!;
    expect(bar.textContent).not.toContain(FAKE_CONTEXT.status);
  });

  it('opens the app’s menu from its mark, with what to open, where to go, the view and the app’s own places', async () => {
    const { el } = await shell('workbench');
    const mark = el.querySelector<HTMLButtonElement>('.sp-appbar__start button[aria-label="Crow menu"]')!;
    expect(mark).not.toBeNull();
    run(() => {
      mark.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      mark.click();
    });
    await tick();
    expect(menuItems()).toEqual(expect.arrayContaining(['Open', 'Go', 'View', 'Search', 'Commands', 'Settings', 'Refresh']));
    const search = Array.from(document.querySelectorAll('[role="menuitem"]')).find((m) => m.textContent?.startsWith('Search'))!;
    expect(search.getAttribute('aria-keyshortcuts')).toBe('mod+k');
    run(() => (Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((m) => m.textContent?.trim() === 'Settings') as HTMLElement).click());
    await tick();
    await tick();
    expect(document.querySelector('.sp-settings-win')).not.toBeNull();
  });
});

describe('a page’s head in immersive', () => {
  it('puts the search and what wants width on the line under the title, and the rest at the bar’s end', async () => {
    const { el } = await shell('immersive');
    run(() => root.nav.go('people'));
    await tick();
    const line = el.querySelector<HTMLElement>('.sp-imm__query')!;
    expect(line.querySelector('input[type="search"]')!.getAttribute('placeholder')).toBe('Find a person');
    expect(line.querySelector('[data-tool="role"]')?.textContent).toContain('Admins');
    const end = el.querySelector<HTMLElement>('.sp-appbar__end')!;
    expect(end.querySelector('[data-tool="role"], input[type="search"]')).toBeNull();
    expect(end.querySelector('[aria-label="Invite someone"]')).not.toBeNull();
    expect(el.querySelector('.sp-imm__stage [data-part="page-head"]')).toBeNull();
  });

  it('on a phone, puts them on a row over the page and the page’s actions in the bar’s menu', async () => {
    const { el } = await shell('immersive');
    run(() => forcePhone(true));
    run(() => root.nav.go('people'));
    await tick();
    const row = el.querySelector<HTMLElement>('.sp-imm__row')!;
    expect(row.querySelector('input[type="search"]')).not.toBeNull();
    expect(row.querySelector('[data-tool="role"]')).not.toBeNull();
    expect(el.querySelector('.sp-appbar [aria-label="Invite someone"], .sp-imm__query')).toBeNull();
    run(() => el.querySelector<HTMLButtonElement>('.sp-appbar [aria-label="People actions"]')!.click());
    await tick();
    expect([...document.querySelectorAll('[role="menuitem"]')].map((m) => m.textContent?.trim())).toContain('Invite someone');
  });
});
