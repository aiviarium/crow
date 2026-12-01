// @vitest-environment happy-dom
// The phone shell: the immersive renderer at phone size, with its drawer, full-screen search, panels as sheets and
// pushed screens.
import { afterEach, describe, expect, it } from 'vitest';
import { flush } from 'solid-js';
import { forcePhone, mountShell, root } from '../src/hub-ui.js';
import { FAKE_CONTEXT, registerFakeHub } from '../src/playground/fake-hub.js';

const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach((c) => c());
  forcePhone(null);
  document.body.innerHTML = '';
});
const tick = async () => {
  flush();
  await new Promise((r) => setTimeout(r, 0));
  flush();
};
const byText = (sel: string, text: string) => [...document.querySelectorAll<HTMLElement>(sel)].find((e) => e.textContent?.trim() === text);

async function phoneShell(): Promise<HTMLElement> {
  registerFakeHub();
  root.nav.home();
  forcePhone(true);
  const el = document.createElement('div');
  document.body.append(el);
  const shell = mountShell(el, FAKE_CONTEXT, { mode: 'console' });
  cleanups.push(() => shell.dispose());
  await tick();
  return el;
}

describe('phone shell', () => {
  it('is the immersive renderer with no bottom bar, even when the console was chosen', async () => {
    const el = await phoneShell();
    expect(el.querySelector('.sp-imm--phone')).not.toBeNull();
    expect(el.querySelector('.sp-imm-tabbar')).toBeNull();
    expect(el.querySelector('.sp-imm__top [aria-label="Search"]')).not.toBeNull();
  });

  it('opens the sidebar as a drawer from the menu button, and closes it on a pick', async () => {
    const el = await phoneShell();
    el.querySelector<HTMLButtonElement>('.sp-imm__icon[aria-label="Menu"]')!.click();
    await tick();
    const drawer = document.querySelector('[data-part="sheet"][data-side="left"]')!;
    expect(drawer).not.toBeNull();
    expect(drawer.textContent).toContain('Nodes & peers');
    const machines = [...drawer.querySelectorAll<HTMLElement>('.sp-side__label')].find((s) => s.textContent === 'Machines')!.closest('button')!;
    machines.click();
    await tick();
    expect(root.nav.current()?.node).toBe('machines');
    expect(el.querySelector('[aria-label="Back"]')).not.toBeNull();
  });

  it('searches in a screen of its own', async () => {
    const el = await phoneShell();
    el.querySelector<HTMLButtonElement>('.sp-imm__top [aria-label="Search"]')!.click();
    await tick();
    expect(document.querySelector('[data-part="command-palette"][data-full]')).not.toBeNull();
    expect(byText('.sp-palette__cancel', 'Cancel')).toBeDefined();
    void el;
  });

  it('opens a panel from the palette as a sheet from the bottom, about the thing shown', async () => {
    const el = await phoneShell();
    root.nav.go('machines');
    root.nav.open({ kind: 'machine', id: 'm1', label: 'build-01' });
    await tick();
    // No panel buttons in the bar: panels open from actions and the palette.
    expect(el.querySelector('.sp-imm__top [aria-label="Notes"]')).toBeNull();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'P', ctrlKey: true, shiftKey: true, cancelable: true }));
    await tick();
    const input = document.querySelector<HTMLInputElement>('.sp-palette__input')!;
    expect(input).not.toBeNull();
    input.value = '>Notes';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    byText('.sp-palette__label', 'Notes')!.closest<HTMLElement>('.sp-palette__item')!.click();
    await tick();
    const sheet = document.querySelector('[data-part="sheet"][data-side="bottom"]');
    expect(sheet?.textContent).toContain('About build-01');
    root.nav.closePanel();
  });

  it('has no way to switch or add hubs but Settings', async () => {
    const el = await phoneShell();
    // Back leads home, where the menu is.
    for (let i = 0; i < 4 && !el.querySelector('.sp-imm__icon[aria-label="Menu"]'); i++) {
      el.querySelector<HTMLButtonElement>('.sp-imm__back')?.click();
      await tick();
    }
    expect(el.textContent).not.toContain('Connect a hub');
    expect(el.querySelector('.sp-imm-chips')?.textContent ?? '').not.toContain('cloud');
    el.querySelector<HTMLButtonElement>('.sp-imm__icon[aria-label="Menu"]')!.click();
    await tick();
    expect(document.querySelector('[data-part="sheet"][data-side="left"]')!.textContent).not.toContain('cloud');
  });
});
