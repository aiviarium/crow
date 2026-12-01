// @vitest-environment happy-dom
// The phone switch (kit/phone.ts), the phone scale against tokens.css, and the gesture decisions (kit/gestures.ts).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  EDGE_WIDTH,
  LONG_PRESS_MS,
  PHONE_SCALE,
  edgeFollow,
  edgeSwipe,
  forcePhone,
  lockDirection,
  longPress,
  phone,
  rowSwipe,
  sheetOr,
  swipeBack,
} from '../src/index.js';

const TOKENS = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'tokens.css'), 'utf8');

afterEach(() => {
  forcePhone(null);
  vi.useRealTimers();
});

describe('phone switch', () => {
  it('sets data-phone on the document element and turns overlays into sheets', () => {
    forcePhone(true);
    expect(phone()).toBe(true);
    expect(document.documentElement.hasAttribute('data-phone')).toBe(true);
    expect(sheetOr('popover')).toBe('sheet');
    expect(sheetOr('dialog')).toBe('sheet');
    forcePhone(false);
    expect(phone()).toBe(false);
    expect(document.documentElement.hasAttribute('data-phone')).toBe(false);
    expect(sheetOr('popover')).toBe('popover');
  });

  it('keeps PHONE_SCALE and the --sp-phone-* tokens the same', () => {
    const tok = (name: string) => Number(TOKENS.match(new RegExp(`--sp-phone-${name}:\\s*(\\d+)px`))?.[1]);
    expect(tok('bar')).toBe(PHONE_SCALE.bar);
    expect(tok('tabbar')).toBe(PHONE_SCALE.tabBar);
    expect(tok('hit')).toBe(PHONE_SCALE.hit);
    expect(tok('control')).toBe(PHONE_SCALE.control);
    expect(tok('row')).toBe(PHONE_SCALE.row);
    expect(tok('row-2')).toBe(PHONE_SCALE.rowTwoLine);
    expect(tok('gutter')).toBe(PHONE_SCALE.gutter);
    expect(tok('fs-large-title')).toBe(PHONE_SCALE.type.largeTitle[0]);
    expect(tok('fs-body')).toBe(PHONE_SCALE.type.body[0]);
    expect(tok('fs-input')).toBe(PHONE_SCALE.type.input[0]);
  });
});

describe('gesture decisions', () => {
  it('locks a direction only after the drag has moved far enough', () => {
    expect(lockDirection(3, 4)).toBeNull();
    expect(lockDirection(12, 3)).toBe('x');
    expect(lockDirection(-4, 15)).toBe('y');
  });

  it('goes back past 35% of the width or on a fast flick, and a flick left cancels', () => {
    expect(swipeBack({ dx: 140, vx: 0, width: 375 })).toBe('back');
    expect(swipeBack({ dx: 100, vx: 0.1, width: 375 })).toBe('cancel');
    expect(swipeBack({ dx: 40, vx: 0.9, width: 375 })).toBe('back');
    expect(swipeBack({ dx: 10, vx: 0.9, width: 375 })).toBe('cancel');
    expect(swipeBack({ dx: 300, vx: -0.6, width: 375 })).toBe('cancel');
  });

  it('opens, runs or closes a row swipe by distance and speed', () => {
    const row = { width: 375, leading: 80, trailing: 160 };
    expect(rowSwipe({ ...row, dx: -50, vx: 0 })).toBe('close');
    expect(rowSwipe({ ...row, dx: -90, vx: 0 })).toBe('trailing');
    expect(rowSwipe({ ...row, dx: -240, vx: 0 })).toBe('full-trailing');
    expect(rowSwipe({ ...row, dx: -170, vx: -1 })).toBe('full-trailing');
    expect(rowSwipe({ ...row, dx: 45, vx: 0 })).toBe('leading');
    expect(rowSwipe({ dx: 200, vx: 0, width: 375, leading: 0, trailing: 160 })).toBe('close');
  });

  it('follows the finger up to the width, then gives less', () => {
    expect(edgeFollow(-10, 375)).toBe(0);
    expect(edgeFollow(120, 375)).toBe(120);
    const past = edgeFollow(475, 375);
    expect(past).toBeGreaterThan(375);
    expect(past).toBeLessThan(475);
  });
});

const pointer = (type: string, x: number, y: number, pointerType = 'touch') =>
  new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, pointerType });

describe('pointer helpers', () => {
  it('long-presses with a finger that rests, not with a mouse or a finger that moves', () => {
    vi.useFakeTimers();
    const el = document.createElement('div');
    document.body.append(el);
    const pressed: { x: number; y: number }[] = [];
    const off = longPress(el, (at) => pressed.push(at));

    el.dispatchEvent(pointer('pointerdown', 10, 20));
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(pressed).toEqual([{ x: 10, y: 20 }]);
    // The click that ends the press does not also activate.
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    el.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);

    el.dispatchEvent(pointer('pointerdown', 10, 20, 'mouse'));
    vi.advanceTimersByTime(LONG_PRESS_MS);
    el.dispatchEvent(pointer('pointerdown', 10, 20));
    el.dispatchEvent(pointer('pointermove', 30, 20));
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(pressed).toHaveLength(1);
    off();
    el.remove();
  });

  it('goes back on a swipe from the left edge, and only from the edge', () => {
    const el = document.createElement('div');
    Object.defineProperty(el, 'clientWidth', { value: 375 });
    document.body.append(el);
    let back = 0;
    const progress: number[] = [];
    const off = edgeSwipe(el, { enabled: () => true, onProgress: (dx) => progress.push(dx), onBack: () => back++ });

    el.dispatchEvent(pointer('pointerdown', EDGE_WIDTH + 30, 100));
    el.dispatchEvent(pointer('pointermove', EDGE_WIDTH + 200, 100));
    el.dispatchEvent(pointer('pointerup', EDGE_WIDTH + 200, 100));
    expect(back).toBe(0);
    expect(progress).toEqual([]);

    el.dispatchEvent(pointer('pointerdown', 5, 100));
    el.dispatchEvent(pointer('pointermove', 60, 102));
    el.dispatchEvent(pointer('pointermove', 200, 104));
    el.dispatchEvent(pointer('pointerup', 200, 104));
    expect(progress.slice(0, 2)).toEqual([55, 195]);
    expect(progress.at(-1)).toBe(0);
    expect(back).toBe(1);
    off();
    el.remove();
  });
});
