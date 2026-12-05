// @vitest-environment happy-dom
// The shells' keys next to text fields and editors: a field keeps the keys it uses, a handler that
// took a key keeps it, and Ctrl+Shift+P opens the palette from anywhere.
import { afterEach, describe, expect, it } from 'vitest';
import { run, tick } from './react.js';
import { forcePhone, mountShell, mountSwitcher } from '../src/hub-ui.js';
import { FAKE_CONTEXT, registerFakeHub } from '../src/playground/fake-hub.js';
import { root } from '@crow/kit/root.js';
import { APPEARANCE_DEFAULTS, applyAppearance } from '@crow/kit/appearance.js';

const cleanups: (() => void)[] = [];
afterEach(() => {
  run(() => {
    cleanups.splice(0).forEach((c) => c());
    forcePhone(null);
  });
  document.body.innerHTML = '';
});

async function shell(mode: 'console' | 'immersive'): Promise<HTMLElement> {
  registerFakeHub();
  forcePhone(false);
  run(() => root.nav.home());
  const el = document.createElement('div');
  document.body.append(el);
  const s = mountShell(el, FAKE_CONTEXT, { layout: mode });
  cleanups.push(() => s.dispose());
  await tick();
  return el;
}

/** A contenteditable editor and a text input inside the shell, the way a module's view would draw them. */
function fields(host: Element) {
  const editor = document.createElement('div');
  editor.contentEditable = 'true';
  editor.tabIndex = 0;
  const input = document.createElement('input');
  host.append(editor, input);
  return { editor, input };
}

/** Sends a key from an element, focused first, and returns the event. */
function press(el: HTMLElement, init: KeyboardEventInit): KeyboardEvent {
  el.focus();
  const ev = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  run(() => el.dispatchEvent(ev));
  return ev;
}

const palette = () => document.querySelector('.sp-palette__input');

/** An open menu, the way the kit's menus draw one over the page, and the item focus would be on. */
function openMenuEl(): { menu: HTMLElement; item: HTMLElement } {
  const menu = document.createElement('div');
  menu.setAttribute('role', 'menu');
  menu.setAttribute('data-open', '');
  const item = document.createElement('div');
  item.setAttribute('role', 'menuitem');
  item.tabIndex = -1;
  menu.append(item);
  document.body.append(menu);
  return { menu, item };
}

describe('console keys', () => {
  it('leaves Ctrl+K and Ctrl+Shift+K in an editor or a text field to it', async () => {
    const el = await shell('console');
    const { editor, input } = fields(el.querySelector('.sp-main__inner')!);
    for (const target of [editor, input]) {
      expect(press(target, { key: 'k', ctrlKey: true }).defaultPrevented).toBe(false);
      expect(press(target, { key: 'K', ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(false);
      await tick();
      expect(palette()).toBeNull();
      expect(document.querySelector('[role="dialog"]')).toBeNull();
    }
  });

  it('opens the palette with Ctrl+Shift+P, in a field too', async () => {
    const el = await shell('console');
    const { editor } = fields(el.querySelector('.sp-main__inner')!);
    expect(press(editor, { key: 'P', metaKey: true, shiftKey: true }).defaultPrevented).toBe(true);
    await tick();
    expect(palette()).not.toBeNull();
  });

  it('leaves a key that an editor took with preventDefault', async () => {
    const el = await shell('console');
    const { editor } = fields(el.querySelector('.sp-main__inner')!);
    editor.contentEditable = 'false';
    editor.addEventListener('keydown', (e) => e.preventDefault());
    press(editor, { key: 'k', ctrlKey: true });
    press(editor, { key: 'P', ctrlKey: true, shiftKey: true });
    await tick();
    expect(palette()).toBeNull();
  });

  it('opens the palette from its Search button and from Ctrl+K outside fields', async () => {
    const el = await shell('console');
    run(() => el.querySelector<HTMLButtonElement>('.sp-appbar__search')!.click());
    await tick();
    expect(palette()).not.toBeNull();
    run(() => (palette() as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    await tick();
    expect(press(document.body, { key: 'k', ctrlKey: true }).defaultPrevented).toBe(true);
    await tick();
    expect(palette()).not.toBeNull();
  });

  it('leaves Ctrl+B in an editor to it, and shows or hides the side bar outside one', async () => {
    const el = await shell('console');
    const side = () => el.querySelector('.sp-bench__side');
    const shown = !!side();
    const { editor } = fields(el.querySelector('.sp-main__inner')!);
    expect(press(editor, { key: 'b', ctrlKey: true }).defaultPrevented).toBe(false);
    await tick();
    expect(!!side()).toBe(shown);
    editor.blur();
    expect(press(document.body, { key: 'b', ctrlKey: true }).defaultPrevented).toBe(true);
    await tick();
    expect(!!side()).toBe(!shown);
    expect(el.querySelector('.sp-imm')).toBeNull();
    press(document.body, { key: 'b', ctrlKey: true });
    await tick();
    expect(!!side()).toBe(shown);
  });
});

describe('keys a menu or dialog has', () => {
  it('leaves Ctrl+B in the console to an open menu, from inside it or not', async () => {
    const el = await shell('console');
    const { menu, item } = openMenuEl();
    expect(press(item, { key: 'b', ctrlKey: true }).defaultPrevented).toBe(false);
    item.blur();
    expect(press(document.body, { key: 'b', ctrlKey: true }).defaultPrevented).toBe(false);
    await tick();
    await tick();
    expect(el.querySelector('.sp-bench')).not.toBeNull();
    menu.remove();
    expect(press(document.body, { key: 'b', ctrlKey: true }).defaultPrevented).toBe(true);
  });

  it('leaves Ctrl+K and Ctrl+[ to a modal dialog', async () => {
    const el = await shell('console');
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    const btn = document.createElement('button');
    dialog.append(btn);
    el.append(dialog);
    expect(press(btn, { key: 'k', ctrlKey: true }).defaultPrevented).toBe(false);
    expect(press(btn, { key: '[', ctrlKey: true }).defaultPrevented).toBe(false);
    await tick();
    expect(palette()).toBeNull();
  });
});

describe('immersive keys', () => {
  it('does not go back on an Escape that a menu took, though focus is back in the view', async () => {
    const el = await shell('immersive');
    const tile = [...el.querySelectorAll<HTMLElement>('.sp-imm-tile')].find((t) => t.textContent?.trim() === 'Machines')!;
    run(() => tile.click());
    await tick();
    await tick();
    const row = el.querySelector<HTMLElement>('.sp-imm-col .sp-imm-tile');
    expect(row).not.toBeNull();
    const at = () => root.nav.location().stack.length > 0;
    expect(at()).toBe(true);
    // Base UI's menu marks Escape handled before the shell sees it, and has put focus back on the row already.
    row!.tabIndex = 0;
    row!.addEventListener('keydown', (e) => e.key === 'Escape' && e.preventDefault(), { once: true });
    press(row!, { key: 'Escape' });
    await tick();
    expect(at()).toBe(true);
    // A menu still open (focus left in the view) keeps Escape too.
    const { menu } = openMenuEl();
    press(row!, { key: 'Escape' });
    await tick();
    expect(at()).toBe(true);
    menu.remove();
    // With nothing over it, Escape goes up.
    press(row!, { key: 'Escape' });
    await tick();
    await tick();
    expect(at()).toBe(false);
  });

  it('shows a thing’s pages on a rail: one click or a number each, groups in boxes that fold, the thing and its switcher in the trail', async () => {
    const el = await shell('immersive');
    run(() => root.nav.go('hosts'));
    run(() => root.nav.open({ kind: 'host', id: 'h1', label: 'atelier' }));
    await tick();
    await tick();
    const rail = el.querySelector('nav.sp-imm-rail--start[aria-label="Pages"]')!;
    expect(rail).not.toBeNull();
    const tabs = () => Array.from(rail.querySelectorAll<HTMLElement>('.sp-imm-tab'));
    expect(tabs().map((t) => t.getAttribute('aria-label'))).toEqual(['Overview', 'Remote desktop', 'Sessions', 'Logs', 'Units', 'Settings']);
    expect(tabs()[0]!.getAttribute('aria-current')).toBe('true');
    expect(Array.from(rail.querySelectorAll('[role="group"]')).map((x) => x.getAttribute('aria-label'))).toEqual(['Use', 'Run', 'Set up']);
    // A group folds into one tile and opens again from it.
    run(() => (rail.querySelector('[aria-label="Fold Run"]') as HTMLElement).click());
    await tick();
    expect(tabs().map((t) => t.getAttribute('aria-label'))).toEqual(['Overview', 'Remote desktop', 'Sessions', 'Run', 'Settings']);
    run(() => (rail.querySelector('.sp-imm-tab--folder[aria-label="Run"]') as HTMLElement).click());
    await tick();
    expect(tabs().map((t) => t.getAttribute('aria-label'))).toEqual(['Overview', 'Remote desktop', 'Sessions', 'Logs', 'Units', 'Settings']);
    // The title names the page and opens nothing; the thing, with its switcher, is the trail's last step.
    const title = () => el.querySelector('.sp-imm__title')!;
    expect(title().querySelector('button')).toBeNull();
    expect(el.querySelector('.sp-imm__crumbs [aria-label="Switch host"]')).not.toBeNull();
    expect(title().textContent).toContain('Overview');
    run(() => tabs()[3]!.click());
    await tick();
    expect(tabs()[3]!.getAttribute('aria-current')).toBe('true');
    expect(title().textContent).toContain('Logs');
    press(el.querySelector<HTMLElement>('.sp-imm')!, { key: '2' });
    await tick();
    expect(tabs()[1]!.getAttribute('aria-current')).toBe('true');
    expect(title().textContent).toContain('Remote desktop');
  });

  it('shows the pages of a screen as tiles on the start rail, with no tabs', async () => {
    const el = await shell('immersive');
    run(() => root.nav.go('settings'));
    await tick();
    await tick();
    const rail = () => el.querySelector('nav.sp-imm-rail--start[aria-label="Pages"]')!;
    const tiles = () => Array.from(rail().querySelectorAll<HTMLElement>('.sp-imm-tab'));
    const tile = (label: string) => tiles().find((t) => t.getAttribute('aria-label') === label)!;
    // The hub's access rules are a page of Settings, for an admin.
    expect(tiles().map((t) => t.getAttribute('aria-label'))).toEqual(['Appearance', 'Hubs', 'Sign-in', 'Storage', 'Hub access', 'Health', 'About', 'Developer']);
    expect(tile('Appearance').getAttribute('aria-current')).toBe('true');
    expect(el.querySelector('.sp-imm [role="tablist"]')).toBeNull();
    run(() => tile('Storage').click());
    await tick();
    await tick();
    expect(tile('Storage').getAttribute('aria-current')).toBe('true');
    expect(el.querySelector('.sp-imm__crumbs')?.textContent).toContain('Settings');
  });

  it('puts names under the rail tiles with Icon labels on', () => {
    applyAppearance({ ...APPEARANCE_DEFAULTS, labels: true });
    expect(document.documentElement.hasAttribute('data-icon-labels')).toBe(true);
    applyAppearance({ ...APPEARANCE_DEFAULTS });
    expect(document.documentElement.hasAttribute('data-icon-labels')).toBe(false);
  });

  it('leaves Ctrl+B and Ctrl+K that a handler took, outside fields too', async () => {
    const el = await shell('immersive');
    const view = document.createElement('div');
    view.tabIndex = 0;
    view.addEventListener('keydown', (e) => e.preventDefault());
    el.querySelector('.sp-imm')!.append(view);
    press(view, { key: 'b', ctrlKey: true });
    press(view, { key: 'k', ctrlKey: true });
    await tick();
    await tick();
    expect(el.querySelector('.sp-imm')).not.toBeNull();
    expect(document.activeElement).toBe(view);
  });

  it('leaves Ctrl+B and Ctrl+K in an editor to it', async () => {
    const el = await shell('immersive');
    const { editor } = fields(el.querySelector('.sp-imm')!);
    expect(press(editor, { key: 'b', ctrlKey: true }).defaultPrevented).toBe(false);
    expect(press(editor, { key: 'k', ctrlKey: true }).defaultPrevented).toBe(false);
    await tick();
    expect(el.querySelector('.sp-imm')).not.toBeNull();
    expect(document.activeElement).toBe(editor);
  });

  it('opens the palette with Ctrl+Shift+P, in a field too', async () => {
    const el = await shell('immersive');
    const { input } = fields(el.querySelector('.sp-imm')!);
    expect(press(input, { key: 'P', ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(true);
    await tick();
    expect(palette()).not.toBeNull();
  });
});

describe('the app switcher (Ctrl+.)', () => {
  async function switcher() {
    registerFakeHub();
    const app = document.createElement('div');
    document.body.append(app);
    const off = run(() => {
      forcePhone(false);
      return mountSwitcher(FAKE_CONTEXT, { app, name: 'Rookery' });
    });
    cleanups.push(off);
    run(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: '.', ctrlKey: true, cancelable: true })));
    await tick();
    const over = () => document.querySelector('.sp-tabout:not(.sp-tabout--leaving)');
    // Over the app it is the workbench.
    expect(over()?.querySelector('.sp-bench')).not.toBeNull();
    return over;
  }

  it('keeps the console open on Escape in a text field or an editor, and on Ctrl+B in one', async () => {
    const over = await switcher();
    const { editor, input } = fields(over()!.querySelector('.sp-main__inner')!);
    for (const target of [editor, input]) {
      press(target, { key: 'Escape' });
      press(target, { key: 'b', ctrlKey: true });
      await tick();
      await tick();
      expect(over()).not.toBeNull();
      expect(over()!.querySelector('.sp-imm')).toBeNull();
    }
  });

  it('keeps the console open on an Escape a menu or editor took, or while a menu is open', async () => {
    const over = await switcher();
    const view = document.createElement('div');
    view.tabIndex = 0;
    over()!.querySelector('.sp-main__inner')!.append(view);
    view.addEventListener('keydown', (e) => e.preventDefault(), { once: true });
    press(view, { key: 'Escape' });
    await tick();
    expect(over()).not.toBeNull();
    const { menu } = openMenuEl();
    press(view, { key: 'Escape' });
    press(view, { key: 'b', ctrlKey: true });
    await tick();
    await tick();
    expect(over()).not.toBeNull();
    expect(over()!.querySelector('.sp-imm')).toBeNull();
    menu.remove();
    press(view, { key: 'Escape' });
    await tick();
    expect(over()).toBeNull();
  });
});
