// @vitest-environment happy-dom
// One frame, two layouts: Ctrl+B and the settings switch the arrangement in place, and the workbench's own parts
// (activity bar, open places as tabs, app bar).
import { afterEach, describe, expect, it } from 'vitest';
import { run, tick } from './react.js';
import { forcePhone, mountShell, root } from '../src/hub-ui.js';
import { layoutOf, nextLayout } from '../src/layouts.js';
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

async function shell(layout: string) {
  registerFakeHub();
  run(() => forcePhone(false));
  const el = document.createElement('div');
  document.body.append(el);
  const s = run(() => mountShell(el, FAKE_CONTEXT, { layout }));
  cleanups.push(() => s.dispose());
  await tick();
  await tick();
  return { el, s };
}

const ctrlB = () => run(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true, cancelable: true })));

describe('layouts', () => {
  it('reads saved names, the workbench’s old one too, and cycles', () => {
    expect(layoutOf('console')).toBe('workbench');
    expect(layoutOf('immersive')).toBe('immersive');
    expect(layoutOf('nope')).toBeUndefined();
    expect(nextLayout('immersive')).toBe('workbench');
    expect(nextLayout('workbench')).toBe('immersive');
  });

  it('switches with Ctrl+B in the same frame, keeping the place', async () => {
    const { el, s } = await shell('immersive');
    run(() => root.nav.go('settings'));
    await tick();
    const frame = el.querySelector('.sp-shell');
    expect(frame?.getAttribute('data-layout')).toBe('immersive');
    ctrlB();
    await tick();
    expect(s.layout()).toBe('workbench');
    expect(el.querySelector('.sp-shell')).toBe(frame);
    expect(frame?.getAttribute('data-layout')).toBe('workbench');
    expect(el.querySelector('.sp-bench')).not.toBeNull();
    expect(root.nav.location().stack[0]?.node).toBe('settings');
    expect(root.renderer.peek()).toBe('console');
    ctrlB();
    await tick();
    expect(el.querySelector('.sp-imm')).not.toBeNull();
    expect(root.renderer.peek()).toBe('immersive');
  });

  it('offers the layouts to Appearance settings, and picking one there switches', async () => {
    const { el, s } = await shell('immersive');
    const choice = root.layout.peek()!;
    expect(choice.current).toBe('immersive');
    expect(choice.choices.map((c) => c.id)).toEqual(['immersive', 'workbench']);
    run(() => choice.choose('workbench'));
    await tick();
    expect(s.layout()).toBe('workbench');
    expect(el.querySelector('.sp-bench')).not.toBeNull();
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
    run(() => root.nav.go('nodes'));
    await tick();
    expect(names()).not.toContain('Machines');
    run(() => root.nav.go('machines'));
    await tick();
    run(() => tabs(el).find((t) => t.textContent?.trim() === 'Machines')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
    run(() => root.nav.go('nodes'));
    await tick();
    expect(names()).toEqual(expect.arrayContaining(['Machines', 'Nodes & peers']));
    expect(tabs(el).find((t) => t.getAttribute('aria-selected') === 'true')?.textContent?.trim()).toBe('Nodes & peers');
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
    const act = (label: string) => el.querySelector<HTMLButtonElement>(`.sp-bench__activity [aria-label="${label}"], .sp-appbar__mark[aria-label="${label}"]`)!;
    expect(act('Hub').getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelector('.sp-sidebar')?.getAttribute('aria-label')).toBe('Hub');
    run(() => act('Hub').click());
    await tick();
    expect(el.querySelector('.sp-sidebar')).toBeNull();
    expect(el.querySelector('.sp-main')).not.toBeNull();
    run(() => act('Hub').click());
    await tick();
    expect(el.querySelector('.sp-sidebar')?.getAttribute('aria-label')).toBe('Hub');
  });

  it('draws the next layout in the app bar, and the connection only while it is not up', async () => {
    const { el, s } = await shell('workbench');
    const bar = el.querySelector('.sp-bench [data-part="app-bar"]')!;
    expect(bar.textContent).not.toContain(FAKE_CONTEXT.status);
    run(() => bar.querySelector<HTMLButtonElement>('[aria-label="Immersive layout"]')!.click());
    await tick();
    expect(s.layout()).toBe('immersive');
  });
});
