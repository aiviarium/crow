// @vitest-environment happy-dom
// Home: a widget area of what modules contribute, edited in place, and kept on the hub when it keeps it.
import { afterEach, describe, expect, it } from 'vitest';
import { run, tick, until } from './react.js';
import { forcePhone, mountShell, root, type HubContext, type HubPrefs } from '../src/hub-ui.js';
import { FAKE_CONTEXT, registerFakeHub } from '../src/playground/fake-hub.js';
import { resetEditors } from '../src/editor-area.js';
import { homeBoard } from '../src/home.js';

const cleanups: (() => void)[] = [];
afterEach(() => {
  run(() => {
    root.nav.home();
    cleanups.splice(0).forEach((c) => c());
    forcePhone(null);
    resetEditors();
  });
  document.body.innerHTML = '';
  try {
    localStorage.clear();
  } catch {}
});

function mounted(ctx: HubContext = FAKE_CONTEXT) {
  registerFakeHub();
  const el = document.createElement('div');
  document.body.append(el);
  run(() => forcePhone(false));
  const ws = run(() => mountShell(el, ctx, { layout: 'workbench' }));
  cleanups.push(() => ws.dispose());
  return { el };
}

const widgets = (el: ParentNode) => Array.from(el.querySelectorAll('[data-part="home"] [data-part="widget-item"]')).map((w) => w.getAttribute('aria-label'));
const menuItem = (label: string) => Array.from(document.querySelectorAll<HTMLElement>('[role="menu"]:not([data-ending-style]) [role="menuitem"]')).filter((i) => i.textContent?.trim() === label).at(-1);

describe('Home', () => {
  it('starts from every widget, is edited in place from its page action, and its Add brings a removed one back', async () => {
    const { el } = mounted();
    await tick();
    expect(widgets(el)).toEqual(['Hosts online', 'Machines']);
    const edit = Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.getAttribute('aria-label') === 'Edit widgets' || b.textContent === 'Edit widgets')!;
    run(() => edit.click());
    await tick();
    expect(homeBoard.peek()!.editing()).toBe(true);
    expect(el.querySelector('[data-part="widget-edit-bar"]')).not.toBeNull();
    run(() => el.querySelector<HTMLElement>('[data-widget-id="machines.running"] [data-part="menu"], [aria-label="Machines widget"]')!.click());
    await tick();
    run(() => menuItem('Remove')!.click());
    await tick();
    expect(widgets(el)).toEqual(['Hosts online']);
    run(() => el.querySelector<HTMLElement>('[aria-label="Add to Home"]')!.click());
    await tick();
    run(() => menuItem('Machines')!.click());
    await tick();
    expect(widgets(el)).toEqual(['Hosts online', 'Machines']);
    run(() => Array.from(el.querySelectorAll<HTMLButtonElement>('[data-part="widget-edit-bar"] button')).find((b) => b.textContent === 'Done')!.click());
    await tick();
    expect(el.querySelector('[data-part="widget-edit-bar"]')).toBeNull();
  });

  it('keeps its layout on the hub when it keeps one', async () => {
    const kept = new Map<string, unknown>([['home', [{ id: 'machines.running', zone: 'grid' }]]]);
    const prefs: HubPrefs = { has: (k) => k === 'home', get: async (k) => kept.get(k), set: async (k, v) => void kept.set(k, v) };
    const { el } = mounted({ ...FAKE_CONTEXT, prefs });
    await until(() => expect(widgets(el)).toEqual(['Machines']));
    run(() => homeBoard.peek()!.add('hosts.online', 'grid'));
    await tick();
    expect(kept.get('home')).toEqual([
      { id: 'machines.running', zone: 'grid' },
      { id: 'hosts.online', type: 'hosts.online', zone: 'grid' },
    ]);
  });
});
