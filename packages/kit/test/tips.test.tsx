// @vitest-environment happy-dom
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { IconButton, closeTip, openTip, placeTip, tip, tipGroup } from '../src/index.js';

const view = { width: 800, height: 600 };
const at = (top: number, left: number, w = 40, h = 20) => ({ top, left, right: left + w, bottom: top + h, width: w, height: h });

describe('placeTip', () => {
  it('opens on its side, centred on the trigger', () => {
    expect(placeTip(at(100, 100), { width: 60, height: 20 }, 'top', view)).toEqual({ x: 90, y: 74, side: 'top' });
    expect(placeTip(at(100, 100), { width: 60, height: 20 }, 'right', view)).toEqual({ x: 146, y: 100, side: 'right' });
  });

  it('flips when only the other side has room, and stays in the window', () => {
    expect(placeTip(at(2, 100), { width: 60, height: 20 }, 'top', view).side).toBe('bottom');
    expect(placeTip(at(100, 760), { width: 100, height: 20 }, 'right', view).side).toBe('left');
    expect(placeTip(at(100, 0, 10), { width: 200, height: 20 }, 'top', view).x).toBe(8);
  });

  it('goes across only when neither side has room', () => {
    expect(placeTip(at(100, 300, 240), { width: 320, height: 60 }, 'right', { width: 795, height: 600 }).side).toBe('bottom');
    expect(placeTip(at(100, 300, 240), { width: 320, height: 60 }, 'right', { width: 1100, height: 600 }).side).toBe('right');
  });
});

const cleanups: (() => void)[] = [];

function trigger(attrs: Record<string, string> = {}): HTMLButtonElement {
  const b = document.createElement('button');
  for (const [k, v] of Object.entries(attrs)) b.setAttribute(k, v);
  document.body.appendChild(b);
  cleanups.push(() => b.remove());
  return b;
}

const over = (el: Element) => el.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
const down = (el: Element) => el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }));
const shownText = () => document.querySelector('[data-part="tooltip"]')?.textContent ?? null;

describe('tips', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    tip('')(document.createElement('span')); // starts the page's listeners
    closeTip();
  });
  afterEach(() => {
    act(() => closeTip());
    tipGroup.pressed = undefined;
    cleanups.splice(0).forEach((c) => c());
    vi.useRealTimers();
  });

  it('opens the first tip after a rest and the next at once, until a press', () => {
    const a = trigger({ 'data-tip': 'Refresh' });
    const b = trigger({ 'data-tip': 'Share' });
    act(() => over(a));
    expect(openTip()).toBeNull();
    act(() => vi.advanceTimersByTime(tipGroup.rest));
    expect(openTip()?.el).toBe(a);
    expect(shownText()).toBe('Refresh');
    act(() => over(b));
    expect(openTip()?.el).toBe(b);
    act(() => down(b));
    expect(openTip()).toBeNull();
    // A press ends the group: the pressed trigger stays shut, and the next one waits again.
    act(() => vi.advanceTimersByTime(tipGroup.rest));
    expect(openTip()).toBeNull();
    act(() => over(a));
    expect(openTip()).toBeNull();
    act(() => vi.advanceTimersByTime(tipGroup.rest));
    expect(openTip()?.el).toBe(a);
  });

  it('places each tip of a run beside its own trigger, also where the last one was', () => {
    const rect = (top: number) => () => new DOMRect(100, top, 200, 30);
    const a = trigger({ 'data-tip': 'One', 'data-tip-side': 'right' });
    const b = trigger({ 'data-tip': 'Two', 'data-tip-side': 'right' });
    const c = trigger({ 'data-tip': 'Three', 'data-tip-side': 'right' });
    a.getBoundingClientRect = rect(100);
    b.getBoundingClientRect = rect(100);
    c.getBoundingClientRect = rect(140);
    const box = () => document.querySelector<HTMLElement>('[data-part="tooltip"]')!;
    act(() => over(a));
    act(() => vi.advanceTimersByTime(tipGroup.rest));
    expect([box().style.left, box().style.top, box().dataset.side]).toEqual(['306px', '115px', 'right']);
    act(() => over(b));
    expect([box().textContent, box().style.left, box().style.top]).toEqual(['Two', '306px', '115px']);
    act(() => over(c));
    expect([box().style.left, box().style.top]).toEqual(['306px', '155px']);
  });

  it('reads a function when it opens, and stays shut when it gives nothing', () => {
    const el = trigger();
    let words: string | null = null;
    const ref = tip((t) => (words ? `${words} on ${t.tagName.toLowerCase()}` : null));
    ref(el);
    act(() => over(el));
    act(() => vi.advanceTimersByTime(tipGroup.rest));
    expect(openTip()).toBeNull();
    words = 'Hello';
    act(() => over(document.body));
    act(() => over(el));
    act(() => vi.advanceTimersByTime(tipGroup.rest));
    expect(shownText()).toBe('Hello on button');
  });

  it('describes its trigger unless it only repeats its name', () => {
    const named = trigger({ 'data-tip': 'Close', 'aria-label': 'Close' });
    const other = trigger({ 'data-tip': 'Needed by mesh' });
    act(() => over(named));
    act(() => vi.advanceTimersByTime(tipGroup.rest));
    expect(named.hasAttribute('aria-describedby')).toBe(false);
    act(() => over(other));
    expect(other.getAttribute('aria-describedby')).toBe(document.querySelector('[role="tooltip"]')!.id);
    act(() => closeTip());
    expect(other.hasAttribute('aria-describedby')).toBe(false);
  });

  it('gives a control named only by aria-label its name as a tip, on the side its container asks for', () => {
    const bar = document.createElement('div');
    bar.setAttribute('data-tip-side', 'right');
    document.body.appendChild(bar);
    cleanups.push(() => bar.remove());
    const icon = document.createElement('button');
    icon.setAttribute('aria-label', 'Show password');
    bar.appendChild(icon);
    act(() => over(icon));
    act(() => vi.advanceTimersByTime(tipGroup.rest));
    expect(shownText()).toBe('Show password');
    expect(document.querySelector<HTMLElement>('[data-part="tooltip"]')?.dataset.side).toBe('right');
    expect(icon.hasAttribute('aria-describedby')).toBe(false);
  });

  it('leaves a control whose text shows alone, and one that opts out', () => {
    const text = trigger();
    text.textContent = 'Save';
    const out = trigger({ 'aria-label': 'Grip', 'data-no-tip': '' });
    const keys = trigger({ 'aria-keyshortcuts': 'mod+s' });
    keys.textContent = 'Save';
    act(() => over(text));
    act(() => vi.advanceTimersByTime(tipGroup.rest));
    expect(openTip()).toBeNull();
    act(() => over(out));
    act(() => vi.advanceTimersByTime(tipGroup.rest));
    expect(openTip()).toBeNull();
    act(() => over(keys));
    act(() => vi.advanceTimersByTime(tipGroup.rest));
    expect(shownText()).toMatch(/^Save/);
  });

  it('gives an icon button its label and shortcut as its tip', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const r = createRoot(host);
    act(() => r.render(createElement(IconButton, { icon: 'refresh', label: 'Refresh', shortcut: 'mod+r' })));
    cleanups.push(() => {
      act(() => r.unmount());
      host.remove();
    });
    const btn = host.querySelector('button')!;
    expect(btn.getAttribute('aria-keyshortcuts')).toBe('mod+r');
    act(() => over(btn));
    act(() => vi.advanceTimersByTime(tipGroup.rest));
    expect(shownText()).toMatch(/^Refresh/);
    expect(document.querySelector('.sp-tooltip__keys')?.textContent).toMatch(/R$/);
  });
});
