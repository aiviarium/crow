// @vitest-environment happy-dom
// Customising the navigation in place in the workbench: the way in, the arrangement in the side bar with its keys,
// menus and Adds, the way out, and keeping the arrangement on the hub.
import { afterEach, describe, expect, it } from 'vitest';
import { run, tick, until } from './react.js';
import { forcePhone, mountShell, root, type HubContext, type HubPrefs } from '../src/hub-ui.js';
import { FAKE_CONTEXT, registerFakeHub } from '../src/playground/fake-hub.js';
import { resetEditors } from '../src/editor-area.js';

const cleanups: (() => void)[] = [];
afterEach(() => {
  run(() => {
    root.nav.home();
    cleanups.splice(0).forEach((c) => c());
    forcePhone(null);
    resetEditors();
    root.nav.setCustomising(false);
    root.nav.setCustom({});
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
  return { el, ws };
}

const acts = (el: ParentNode) => Array.from(el.querySelectorAll('.sp-bench__activity:not(.sp-bench__activity--right) .sp-bench__act')).map((b) => b.getAttribute('aria-label'));
const side = (el: ParentNode) => el.querySelector<HTMLElement>('.sp-bench__side')!;
/** A group of the arrangement in the side bar, by its key, and the labels of its entries. */
const group = (el: ParentNode, key: string) => side(el).querySelector<HTMLElement>(`.sp-arrange__section[data-drop-into="${key}"]`)!;
const labels = (g: HTMLElement) => Array.from(g.querySelectorAll(':scope > .sp-arrange__list > .sp-arrange__item [data-arrange-label]')).map((l) => l.textContent);
const menuItem = (label: string) =>
  Array.from(document.querySelectorAll<HTMLElement>('[role="menu"]:not([data-ending-style]) [role="menuitem"], [role="menu"]:not([data-ending-style]) [role="menuitemradio"], [role="menu"]:not([data-ending-style]) [role="menuitemcheckbox"]'))
    .filter((i) => i.textContent?.trim() === label)
    .at(-1);
const rightClick = (target: Element) => run(() => target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 })));
const altKey = (target: Element, key: string) => run(() => target.dispatchEvent(new KeyboardEvent('keydown', { key, altKey: true, bubbles: true, cancelable: true })));
async function pick(button: HTMLElement, ...path: string[]) {
  run(() => button.click());
  await tick();
  for (const label of path) {
    run(() => menuItem(label)!.click());
    await tick();
  }
}

describe('customising the navigation in place', () => {
  it('draws nothing to arrange in normal use, and starts from an entry’s context menu', async () => {
    const { el } = mounted();
    await tick();
    expect(el.querySelector('.sp-arrange, .sp-arrange__grip, [data-part="arrange-bar"]')).toBeNull();
    run(() => el.querySelector<HTMLButtonElement>('.sp-bench__act[aria-label="Team"]')!.click());
    await tick();
    const people = [...side(el).querySelectorAll<HTMLElement>('.sp-side__row')].find((r) => r.textContent?.includes('People'))!;
    rightClick(people);
    await tick();
    run(() => menuItem('Customise navigation')!.click());
    await tick();
    expect(root.nav.customising()).toBe(true);
    expect(document.querySelector('[data-part="arrange-bar"]')).not.toBeNull();
    // The side bar is the whole arrangement: every group, in the order of the activity bar.
    expect(Array.from(side(el).querySelectorAll('.sp-arrange__section > .sp-arrange__head [data-arrange-label]')).map((l) => l.textContent)).toEqual(['Pinned', 'Hub', 'Apps', 'Mesh', 'Team']);
    // Escape leaves it.
    run(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    await tick();
    expect(root.nav.customising()).toBe(false);
    expect(el.querySelector('.sp-arrange')).toBeNull();
  });

  it('moves entries with Alt and the arrows, across groups too, and groups among groups', async () => {
    const { el } = mounted();
    await tick();
    run(() => root.nav.setCustomising(true));
    await tick();
    expect(labels(group(el, 'apps#group:Team'))).toEqual(['People', 'Groups', 'Grants']);
    altKey(group(el, 'apps#group:Team').querySelector('[aria-label="Move Grants"]')!, 'ArrowUp');
    await tick();
    expect(labels(group(el, 'apps#group:Team'))).toEqual(['People', 'Grants', 'Groups']);
    // Up from the top of Team, People goes over the edge into the group before it, Mesh.
    altKey(group(el, 'apps#group:Team').querySelector('[aria-label="Move People"]')!, 'ArrowUp');
    await tick();
    expect(labels(group(el, 'apps#group:Team'))).toEqual(['Grants', 'Groups']);
    expect(labels(group(el, 'nodes'))).toEqual(['Peers', 'Machines', 'Hosts', 'People']);
    // A group moves past its neighbour, and the activity bar follows.
    altKey(side(el).querySelector('[aria-label="Move Team"]')!, 'ArrowUp');
    await tick();
    expect(acts(el)).toEqual(['Home', 'Projects', 'Chats', 'Team', 'Mesh', 'Settings']);
  });

  it('sets how an entry opens, removes it and adds it back from its group’s Add, and resets', async () => {
    const { el } = mounted();
    await tick();
    run(() => root.nav.setCustomising(true));
    await tick();
    const team = () => group(el, 'apps#group:Team');
    await pick(team().querySelector<HTMLElement>('[aria-label="Arrange People"]')!, 'Opens', 'In a new tab');
    expect(root.nav.node('people')?.opens).toBe('keep');
    await pick(team().querySelector<HTMLElement>('[aria-label="Arrange Grants"]')!, 'Remove');
    expect(labels(team())).toEqual(['People', 'Groups']);
    // Team's Add offers what Team takes and doesn't hold: Grants back, and the entries of the other groups.
    run(() => team().querySelector<HTMLElement>('[aria-label="Add to Team"]')!.click());
    await tick();
    expect(menuItem('Grants')).toBeDefined();
    expect(menuItem('Peers')).toBeDefined();
    expect(menuItem('Settings')).toBeUndefined();
    run(() => menuItem('Grants')!.click());
    await tick();
    expect(labels(team())).toEqual(['People', 'Groups', 'Grants']);
    // Reset all asks, then everything is as the modules have it.
    const reset = [...document.querySelectorAll<HTMLButtonElement>('[data-part="arrange-bar"] button')].find((b) => b.textContent?.trim() === 'Reset all')!;
    run(() => reset.click());
    await tick();
    run(() => [...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].find((b) => b.textContent?.trim() === 'Reset')!.click());
    await tick();
    expect(root.nav.custom()).toEqual({});
    run(() => [...document.querySelectorAll<HTMLButtonElement>('[data-part="arrange-bar"] button')].find((b) => b.textContent?.trim() === 'Done')!.click());
    await tick();
    expect(root.nav.customising()).toBe(false);
  });

  it('keeps the arrangement on the hub when it keeps it', async () => {
    const kept = new Map<string, unknown>([['navigation', { hidden: ['chats'] }]]);
    const prefs: HubPrefs = { has: (k) => k === 'navigation', get: async (k) => kept.get(k), set: async (k, v) => void kept.set(k, v) };
    const { el } = mounted({ ...FAKE_CONTEXT, prefs });
    await until(() => expect(acts(el)).not.toContain('Chats'));
    run(() => root.nav.pin('people', true));
    await tick();
    expect(kept.get('navigation')).toEqual({ hidden: ['chats'], pinned: ['people'] });
    expect(acts(el)).toEqual(['Home', 'People', 'Projects', 'Mesh', 'Team', 'Settings']);
  });
});
