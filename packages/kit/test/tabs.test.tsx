// @vitest-environment happy-dom
// sparrow.tabs@1 (kit/tabs.tsx): panels and the strip alone, controlled and uncontrolled, the keys, closable tabs,
// and the pure decisions behind overflow. Scrolling and the overflow menu are in e2e/ui/tests/tabs.spec.ts.
import { afterEach, describe, expect, it } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Tabs, cell, scrollToReveal, shownTab, tabsOutOfView, useCell, type TabItem } from '../src/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((c) => c()));

function mount(view: () => ReactNode): HTMLElement {
  const el = document.createElement('div');
  el.className = 'sp-ui';
  document.body.appendChild(el);
  const root = createRoot(el);
  const Host = () => view();
  act(() => {
    root.render(<Host />);
  });
  cleanups.push(() => {
    act(() => {
      root.unmount();
    });
    el.remove();
  });
  return el;
}

const tick = async () => {
  await act(async () => {
    await new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  });
};

const tabs = (el: Element) => Array.from(el.querySelectorAll<HTMLElement>('[role="tab"]'));
const selected = (el: Element) => el.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim();
const panel = (el: Element) => el.querySelector('[role="tabpanel"]:not([hidden])')?.textContent?.trim();
const key = async (target: Element, k: string) => {
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  });
  await tick();
};
const click = async (target: HTMLElement) => {
  act(() => {
    target.click();
  });
  await tick();
};

const ITEMS: TabItem[] = [
  { id: 'a', label: 'Alpha', render: () => 'alpha panel' },
  { id: 'b', label: 'Beta', count: 3, render: () => 'beta panel' },
  { id: 'c', label: 'Gamma', count: 0, disabled: true, render: () => 'gamma panel' },
  { id: 'd', label: 'Delta', render: () => 'delta panel' },
];

describe('sparrow.tabs@1', () => {
  it('draws a named tab list and the first tab’s panel, and a press chooses another tab', async () => {
    const el = mount(() => <Tabs label="Machine" tabs={ITEMS} />);
    await tick();
    expect(el.querySelector('[data-part="tabs"] [role="tablist"]')?.getAttribute('aria-label')).toBe('Machine');
    expect(tabs(el).map((t) => t.textContent?.trim())).toEqual(['Alpha', 'Beta3', 'Gamma', 'Delta']);
    expect(selected(el)).toBe('Alpha');
    expect(panel(el)).toBe('alpha panel');
    await click(tabs(el)[1]!);
    expect(selected(el)).toBe('Beta3');
    expect(panel(el)).toBe('beta panel');
  });

  it('shows a count only above zero', () => {
    const el = mount(() => <Tabs label="Machine" tabs={ITEMS} />);
    expect(Array.from(el.querySelectorAll('[data-part="count"]')).map((c) => c.textContent)).toEqual(['3']);
  });

  it('moves with the arrow keys, Home and End, and never chooses a disabled tab', async () => {
    const changes: string[] = [];
    const el = mount(() => <Tabs label="Machine" tabs={ITEMS} onChange={(id) => changes.push(id)} />);
    await tick();
    act(() => {
      tabs(el)[0]!.focus();
    });
    await tick();
    await key(tabs(el)[0]!, 'ArrowRight');
    expect(selected(el)).toBe('Beta3');
    await key(tabs(el)[1]!, 'ArrowRight');
    expect(document.activeElement?.textContent?.trim()).toBe('Gamma');
    expect(selected(el)).toBe('Beta3');
    await click(tabs(el)[2]!);
    expect(selected(el)).toBe('Beta3');
    await key(tabs(el)[2]!, 'End');
    expect(selected(el)).toBe('Delta');
    await key(tabs(el)[3]!, 'Home');
    expect(selected(el)).toBe('Alpha');
    expect(changes).toEqual(['b', 'd', 'a']);
  });

  it('is controlled by value, falls back to the first enabled tab, and leaves the choice to the caller', async () => {
    const v = cell('d');
    const asked: string[] = [];
    const el = mount(() => <Tabs label="Activity" value={useCell(v)} onChange={(id) => asked.push(id)} tabs={ITEMS} />);
    expect(selected(el)).toBe('Delta');
    await click(tabs(el)[0]!);
    expect(asked).toEqual(['a']);
    expect(selected(el)).toBe('Delta');
    act(() => {
      v.set('nope');
    });
    expect(selected(el)).toBe('Alpha');
    act(() => {
      v.set('c');
    });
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
    const shown = cell(ITEMS);
    const el = mount(() => <Tabs label="Machine" defaultValue="d" tabs={useCell(shown)} />);
    expect(selected(el)).toBe('Delta');
    act(() => {
      shown.set(ITEMS.filter((t) => t.id !== 'd'));
    });
    expect(selected(el)).toBe('Alpha');
    expect(panel(el)).toBe('alpha panel');
  });

  it('closes a tab from its button, Delete and a middle click', async () => {
    const closed: string[] = [];
    const el = mount(() => <Tabs label="Files" onClose={(id) => closed.push(id)} tabs={ITEMS.slice(0, 2)} />);
    const close = Array.from(el.querySelectorAll<HTMLButtonElement>('button[aria-label^="Close"]'));
    expect(close.map((b) => b.getAttribute('aria-label'))).toEqual(['Close Alpha', 'Close Beta']);
    expect(close[0]!.tabIndex).toBe(-1);
    await click(close[1]!);
    await key(tabs(el)[0]!, 'Delete');
    act(() => {
      tabs(el)[1]!.dispatchEvent(new MouseEvent('auxclick', { button: 1, bubbles: true, cancelable: true }));
    });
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
});
