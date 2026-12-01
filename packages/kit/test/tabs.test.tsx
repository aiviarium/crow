// @vitest-environment happy-dom
// sparrow.tabs@1 (kit/tabs.tsx): panels and the strip alone, controlled and uncontrolled, the keys, closable tabs,
// and the pure decisions behind overflow. Scrolling and the overflow menu are in e2e/ui/tests/tabs.spec.ts.
import { afterEach, describe, expect, it } from 'vitest';
import { createSignal, flush } from 'solid-js';
import { render, type JSX } from '@solidjs/web';
import { PlaceArea, Tabs, root, scrollToReveal, shownTab, tabsOutOfView, type TabItem } from '../src/index.js';

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((c) => c()));

function mount(view: () => JSX.Element): HTMLElement {
  const el = document.createElement('div');
  el.className = 'sp-ui';
  document.body.appendChild(el);
  const dispose = render(view, el);
  cleanups.push(() => {
    dispose();
    el.remove();
  });
  flush();
  return el;
}

const tabs = (el: Element) => Array.from(el.querySelectorAll<HTMLElement>('[role="tab"]'));
const selected = (el: Element) => el.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim();
const panel = (el: Element) => el.querySelector('[role="tabpanel"]:not([hidden])')?.textContent?.trim();
const key = (target: Element, k: string) => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  flush();
};

const ITEMS: TabItem[] = [
  { id: 'a', label: 'Alpha', render: () => 'alpha panel' },
  { id: 'b', label: 'Beta', count: 3, render: () => 'beta panel' },
  { id: 'c', label: 'Gamma', count: 0, disabled: true, render: () => 'gamma panel' },
  { id: 'd', label: 'Delta', render: () => 'delta panel' },
];

describe('sparrow.tabs@1', () => {
  it('draws a named tab list and the first tab’s panel, and a press chooses another tab', () => {
    const el = mount(() => <Tabs label="Machine" tabs={ITEMS} />);
    expect(el.querySelector('[data-part="tabs"] [role="tablist"]')?.getAttribute('aria-label')).toBe('Machine');
    expect(tabs(el).map((t) => t.textContent?.trim())).toEqual(['Alpha', 'Beta3', 'Gamma', 'Delta']);
    expect(selected(el)).toBe('Alpha');
    expect(panel(el)).toBe('alpha panel');
    tabs(el)[1]!.click();
    flush();
    expect(selected(el)).toBe('Beta3');
    expect(panel(el)).toBe('beta panel');
  });

  it('shows a count only above zero', () => {
    const el = mount(() => <Tabs label="Machine" tabs={ITEMS} />);
    expect(Array.from(el.querySelectorAll('[data-part="count"]')).map((c) => c.textContent)).toEqual(['3']);
  });

  it('moves with the arrow keys, Home and End, and never chooses a disabled tab', () => {
    const changes: string[] = [];
    const el = mount(() => <Tabs label="Machine" tabs={ITEMS} onChange={(id) => changes.push(id)} />);
    tabs(el)[0]!.focus();
    key(tabs(el)[0]!, 'ArrowRight');
    expect(selected(el)).toBe('Beta3');
    key(tabs(el)[1]!, 'ArrowRight');
    expect(document.activeElement?.textContent?.trim()).toBe('Gamma');
    expect(selected(el)).toBe('Beta3');
    tabs(el)[2]!.click();
    flush();
    expect(selected(el)).toBe('Beta3');
    key(tabs(el)[2]!, 'End');
    expect(selected(el)).toBe('Delta');
    key(tabs(el)[3]!, 'Home');
    expect(selected(el)).toBe('Alpha');
    expect(changes).toEqual(['b', 'd', 'a']);
  });

  it('is controlled by value, falls back to the first enabled tab, and leaves the choice to the caller', () => {
    const [v, setV] = createSignal('d');
    const asked: string[] = [];
    const el = mount(() => <Tabs label="Activity" value={v()} onChange={(id) => asked.push(id)} tabs={ITEMS} />);
    expect(selected(el)).toBe('Delta');
    tabs(el)[0]!.click();
    flush();
    expect(asked).toEqual(['a']);
    expect(selected(el)).toBe('Delta');
    setV('nope');
    flush();
    expect(selected(el)).toBe('Alpha');
    setV('c');
    flush();
    expect(selected(el)).toBe('Alpha');
  });

  it('takes a default value when uncontrolled', () => {
    const el = mount(() => <Tabs label="Machine" defaultValue="d" tabs={ITEMS} />);
    expect(selected(el)).toBe('Delta');
    expect(panel(el)).toBe('delta panel');
  });

  it('draws only the strip when no tab has a panel', () => {
    const el = mount(() => <Tabs label="Activity" tabs={[{ id: 'jobs', label: 'Jobs' }, { id: 'audit', label: 'Audit' }]} />);
    expect(tabs(el)).toHaveLength(2);
    expect(el.querySelector('[role="tabpanel"]')).toBeNull();
  });

  it('draws one tab’s panel without a strip', () => {
    const el = mount(() => <Tabs label="People" tabs={[{ id: 'p', label: 'People', render: () => 'people' }]} />);
    expect(el.querySelector('[role="tablist"]')).toBeNull();
    expect(el.textContent).toBe('people');
  });

  it('follows the tabs as they come and go, as Rookery’s hidden tabs do', () => {
    const [shown, setShown] = createSignal(ITEMS);
    const el = mount(() => <Tabs label="Machine" defaultValue="d" tabs={shown()} />);
    expect(selected(el)).toBe('Delta');
    setShown(ITEMS.filter((t) => t.id !== 'd'));
    flush();
    expect(selected(el)).toBe('Alpha');
    expect(panel(el)).toBe('alpha panel');
  });

  it('closes a tab from its button, Delete and a middle click', () => {
    const closed: string[] = [];
    const el = mount(() => <Tabs label="Files" onClose={(id) => closed.push(id)} tabs={ITEMS.slice(0, 2)} />);
    const close = Array.from(el.querySelectorAll<HTMLButtonElement>('button[aria-label^="Close"]'));
    expect(close.map((b) => b.getAttribute('aria-label'))).toEqual(['Close Alpha', 'Close Beta']);
    expect(close[0]!.tabIndex).toBe(-1);
    close[1]!.click();
    key(tabs(el)[0]!, 'Delete');
    tabs(el)[1]!.dispatchEvent(new MouseEvent('auxclick', { button: 1, bubbles: true, cancelable: true }));
    expect(closed).toEqual(['b', 'a', 'b']);
  });

  it('decides which tab shows and what is out of view', () => {
    expect(shownTab(ITEMS, 'b')).toBe('b');
    expect(shownTab(ITEMS, 'c')).toBe('a');
    expect(shownTab(ITEMS, undefined)).toBe('a');
    expect(shownTab([{ id: 'x', label: 'X', disabled: true }], 'x')).toBeUndefined();
    const view = { left: 100, right: 300 };
    expect(
      tabsOutOfView(view, [
        { id: 'before', left: 40, right: 110 },
        { id: 'in', left: 110, right: 200 },
        { id: 'edge', left: 200, right: 300.5 },
        { id: 'after', left: 290, right: 360 },
      ]),
    ).toEqual(['before', 'after']);
    expect(scrollToReveal(view, { left: 150, right: 200 })).toBe(0);
    expect(scrollToReveal(view, { left: 290, right: 350 })).toBe(58);
    expect(scrollToReveal(view, { left: 50, right: 90 })).toBe(-58);
  });

  it('draws the place area’s views as tabs that switch the view', () => {
    const c = root.contributions;
    const ref = { kind: 'tabs-test.host', id: 'h1', label: 'h1' };
    cleanups.push(
      c.places.add({ id: 'tabs-test.hosts', label: 'Hosts', view: () => 'hosts' }),
      c.views.add({ id: 'tabs-test.overview', for: 'tabs-test.host', label: 'Overview', order: 1, render: () => 'overview view' }),
      c.views.add({ id: 'tabs-test.logs', for: 'tabs-test.host', label: 'Logs', order: 2, render: () => 'logs view' }),
    );
    root.nav.go('tabs-test.hosts');
    root.nav.open(ref);
    const el = mount(() => <PlaceArea />);
    expect(el.querySelector('[role="tablist"]')?.getAttribute('aria-label')).toBe('Views');
    expect(selected(el)).toBe('Overview');
    tabs(el)[1]!.click();
    flush();
    expect(root.nav.viewFor(root.nav.current())?.id).toBe('tabs-test.logs');
    expect(selected(el)).toBe('Logs');
  });
});
