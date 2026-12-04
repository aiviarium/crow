// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest';
import { act } from 'react';
import {
  clampGridItem,
  compactGrid,
  fitGrid,
  type GridItem,
  gridOverlaps,
  gridReading,
  moveGridItem,
  normalizeGrid,
  placeInGrid,
  resizeGridItem,
  stepGridItem,
  WidgetGrid,
  root,
  cell as store,
  useCell,
} from '../src/index.js';
import { mount, tick } from './widget-util.js';

let cleanup: Array<() => void> = [];
afterEach(() => {
  for (const c of cleanup) c();
  cleanup = [];
  document.body.innerHTML = '';
});

const key = (el: Element, k: string, init: KeyboardEventInit = {}) =>
  act(() => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));
  });
const one = (sel: string) => document.querySelector<HTMLElement>(sel)!;
const cells = (items: GridItem[]) => Object.fromEntries(items.map((i) => [i.id, `${i.x},${i.y},${i.w},${i.h}`]));
const noOverlap = (items: GridItem[]) => items.every((a) => items.every((b) => !gridOverlaps(a, b)));

describe('grid maths', () => {
  test('clamps an item to its limits and the grid', () => {
    expect(clampGridItem({ id: 'a', x: 11, y: -2, w: 4, h: 0, maxW: 3 })).toEqual({
      id: 'a',
      x: 9,
      y: 0,
      w: 3,
      h: 1,
      maxW: 3,
    });
  });

  test('moving pushes what is in the way down and closes the gaps', () => {
    const items: GridItem[] = [
      { id: 'a', x: 0, y: 0, w: 6, h: 2 },
      { id: 'b', x: 6, y: 0, w: 6, h: 2 },
      { id: 'c', x: 0, y: 2, w: 12, h: 1 },
    ];
    const moved = moveGridItem(items, 'a', 6, 0);
    expect(cells(moved)).toEqual({ a: '6,0,6,2', b: '6,2,6,2', c: '0,4,12,1' });
    expect(noOverlap(moved)).toBe(true);
    // Order of the result is the caller's.
    expect(moved.map((i) => i.id)).toEqual(['a', 'b', 'c']);
  });

  test('resizing stays in limits and makes room', () => {
    const items: GridItem[] = [
      { id: 'a', x: 0, y: 0, w: 4, h: 2, maxW: 6 },
      { id: 'b', x: 4, y: 0, w: 4, h: 2 },
    ];
    const r = resizeGridItem(items, 'a', 9, 2);
    expect(cells(r)).toEqual({ a: '0,0,6,2', b: '4,2,4,2' });
  });

  test('compacts up and keeps reading order', () => {
    const c = compactGrid([
      { id: 'a', x: 0, y: 3, w: 4, h: 1 },
      { id: 'b', x: 0, y: 6, w: 4, h: 1 },
    ]);
    expect(cells(c)).toEqual({ a: '0,0,4,1', b: '0,1,4,1' });
  });

  test('places a new item in the first free spot, else below', () => {
    const items: GridItem[] = [{ id: 'a', x: 0, y: 0, w: 8, h: 2 }];
    expect(placeInGrid(items, { w: 4, h: 2 })).toEqual({ x: 8, y: 0 });
    expect(placeInGrid(items, { w: 6, h: 1 })).toEqual({ x: 0, y: 2 });
  });

  test('normalises an overlapping stored layout', () => {
    const n = normalizeGrid([
      { id: 'a', x: 0, y: 0, w: 6, h: 2 },
      { id: 'b', x: 2, y: 1, w: 6, h: 2 },
      { id: 'c', x: 20, y: 9, w: 30, h: 1 },
    ]);
    expect(noOverlap(n)).toBe(true);
    expect(cells(n)).toEqual({ a: '0,0,6,2', b: '2,2,6,2', c: '0,4,12,1' });
  });

  test('steps an item through reading order, the order a phone stacks in', () => {
    const items: GridItem[] = [
      { id: 'a', x: 0, y: 0, w: 4, h: 2 },
      { id: 'b', x: 4, y: 0, w: 8, h: 2 },
      { id: 'c', x: 0, y: 2, w: 6, h: 1 },
    ];
    const ids = (l: GridItem[]) => gridReading(l).map((i) => i.id);
    expect(ids(stepGridItem(items, 'b', -1))).toEqual(['b', 'a', 'c']);
    expect(ids(stepGridItem(items, 'a', 1))).toEqual(['b', 'a', 'c']);
    expect(ids(stepGridItem(items, 'c', -1))).toEqual(['a', 'c', 'b']);
    expect(noOverlap(stepGridItem(items, 'c', -1))).toBe(true);
    // Nothing before the first.
    expect(stepGridItem(items, 'a', -1)).toEqual(items);
    // A row of three: stepping only swaps neighbours, whatever their sizes, and nothing overlaps.
    const row: GridItem[] = [
      { id: 'a', x: 0, y: 0, w: 4, h: 2 },
      { id: 'b', x: 4, y: 0, w: 4, h: 2 },
      { id: 'c', x: 8, y: 0, w: 4, h: 2 },
      { id: 'd', x: 0, y: 2, w: 6, h: 2 },
    ];
    expect(ids(stepGridItem(row, 'a', 1))).toEqual(['b', 'a', 'c', 'd']);
    expect(ids(stepGridItem(row, 'c', 1))).toEqual(['a', 'b', 'd', 'c']);
    const odd: GridItem[] = [
      { id: 'a', x: 0, y: 0, w: 3, h: 1 },
      { id: 'b', x: 3, y: 0, w: 9, h: 3 },
      { id: 'c', x: 0, y: 1, w: 3, h: 1 },
      { id: 'd', x: 0, y: 3, w: 12, h: 1 },
    ];
    for (const id of ['a', 'b', 'c', 'd'])
      for (const by of [-1, 1] as const) {
        const before = ids(odd);
        const n = before.indexOf(id);
        const after = ids(stepGridItem(odd, id, by));
        if (before[n + by]) [before[n], before[n + by]] = [before[n + by]!, before[n]!];
        expect(after).toEqual(before);
        expect(noOverlap(stepGridItem(odd, id, by))).toBe(true);
      }
  });

  test('fits the layout to content, hides empties and widens into what they left', () => {
    const items: GridItem[] = [
      { id: 'a', x: 0, y: 0, w: 6, h: 2 },
      { id: 'b', x: 6, y: 0, w: 6, h: 2 },
      { id: 'c', x: 0, y: 2, w: 6, h: 2 },
    ];
    const { boxes, height } = fitGrid(items, {
      row: 80,
      gap: 12,
      hidden: new Set(['b']),
      natural: (id) => (id === 'a' ? 50 : undefined),
    });
    expect(boxes.has('b')).toBe(false);
    expect(boxes.get('a')).toEqual({ x: 0, w: 12, top: 0, height: 50 });
    expect(boxes.get('c')).toEqual({ x: 0, w: 6, top: 62, height: 172 });
    expect(height).toBe(234);
    // Stacked, every item is full width in reading order.
    const stacked = fitGrid(items, { row: 80, gap: 12, stacked: true });
    expect([...stacked.boxes.values()].map((b) => [b.x, b.w, b.top])).toEqual([
      [0, 12, 0],
      [0, 12, 184],
      [0, 12, 368],
    ]);
  });
});

const start: GridItem[] = [
  { id: 'a', x: 0, y: 0, w: 3, h: 2 },
  { id: 'b', x: 3, y: 0, w: 3, h: 2, maxW: 4 },
];

function grid(editing: boolean, stacked?: boolean) {
  const items = store<GridItem[]>(start);
  const changes: GridItem[][] = [];
  const m = mount(() => (
    <WidgetGrid
      label="Widgets"
      items={useCell(items)}
      editing={editing}
      stacked={stacked}
      onChange={(next) => {
        changes.push(next);
        items.set(next);
      }}
    >
      {(item) => <span data-testid={`content-${item.id}`}>{item.id}</span>}
    </WidgetGrid>
  ));
  cleanup.push(m.dispose);
  return { changes, items: () => items.peek() };
}

const cell = (id: string) => one(`[data-widget-id=${id}]`).getAttribute('data-grid');

describe('sparrow.widget-grid@1', () => {
  test('is registered, lays items out by cell and is not arrangeable unless editing', async () => {
    expect(root.parts.list().some((l) => l.name === 'sparrow.widget-grid@1')).toBe(true);
    grid(false);
    await tick();
    expect(one('[data-part=widget-grid]').getAttribute('role')).toBe('list');
    expect(cell('a')).toBe('0,0,3,2');
    expect(cell('b')).toBe('3,0,3,2');
    expect(one('[data-part=widget-grid]').hasAttribute('data-editing')).toBe(false);
    expect(document.querySelectorAll('[data-part=widget-grid-resize]')).toHaveLength(0);
    expect(one('[data-widget-id=a]').getAttribute('tabindex')).toBeNull();
  });

  test('arrow keys move an item, Shift resizes it within its limits, and the content stays mounted', async () => {
    const { changes } = grid(true, false);
    await tick();
    const a = one('[data-widget-id=a]');
    const content = one('[data-testid=content-a]');
    expect(document.querySelectorAll('[data-part=widget-grid-resize]')).toHaveLength(2);
    // Moving down finds nothing under it, so it closes up again: no gaps.
    key(a, 'ArrowDown');
    await tick();
    expect(cell('a')).toBe('0,0,3,2');
    // One column right it lands on b, which is pushed below it.
    key(a, 'ArrowRight');
    await tick();
    expect(cell('a')).toBe('1,0,3,2');
    expect(cell('b')).toBe('3,2,3,2');
    expect(one('[data-testid=content-a]')).toBe(content);
    key(one('[data-widget-id=b]'), 'ArrowRight', { shiftKey: true });
    key(one('[data-widget-id=b]'), 'ArrowRight', { shiftKey: true });
    await tick();
    expect(cell('b')?.split(',')[2]).toBe('4');
    expect(changes).toHaveLength(4);
    // Keys that bubble up from inside an item do nothing.
    key(content, 'ArrowLeft');
    expect(changes).toHaveLength(4);
  });

  test('stacked, editing reorders with up and down or the Move buttons, and never resizes', async () => {
    const { changes, items } = grid(true, true);
    await tick();
    expect(one('[data-part=widget-grid]').hasAttribute('data-stacked')).toBe(true);
    expect(document.querySelectorAll('[data-part=widget-grid-resize]')).toHaveLength(0);
    const order = () => gridReading(items()).map((i) => i.id);
    key(one('[data-widget-id=b]'), 'ArrowUp');
    await tick();
    expect(order()).toEqual(['b', 'a']);
    // Sideways and Shift do nothing stacked.
    key(one('[data-widget-id=b]'), 'ArrowRight', { shiftKey: true });
    expect(changes).toHaveLength(1);
    act(() => one("[aria-label='Move b later']").click());
    await tick();
    expect(order()).toEqual(['a', 'b']);
    expect(changes).toHaveLength(2);
  });

  test('an empty item takes no space outside editing, keeps its cell while editing, and the layout is not changed', async () => {
    const editing = store(false);
    const empty = store<string[]>(['a']);
    const changes: GridItem[][] = [];
    const items: GridItem[] = [
      { id: 'a', x: 0, y: 0, w: 6, h: 2 },
      { id: 'b', x: 0, y: 2, w: 6, h: 2 },
    ];
    const m = mount(() => (
      <WidgetGrid label="Widgets" items={items} empty={useCell(empty)} editing={useCell(editing)} stacked={false} onChange={(n) => changes.push(n)}>
        {(item) => <span>{item.id}</span>}
      </WidgetGrid>
    ));
    cleanup.push(m.dispose);
    await tick();
    const g = one('[data-part=widget-grid]');
    expect(g.hasAttribute('data-fit')).toBe(true);
    expect(one('[data-widget-id=a]').hasAttribute('data-hidden')).toBe(true);
    // b is drawn at the top, where a was; its stored cell is unchanged.
    expect(one('[data-widget-id=b]').style.getPropertyValue('--sp-wg-top')).toBe('0px');
    expect(cell('b')).toBe('0,2,6,2');
    act(() => editing.set(true));
    await tick();
    expect(g.hasAttribute('data-fit')).toBe(false);
    expect(one('[data-widget-id=a]').hasAttribute('data-hidden')).toBe(false);
    act(() => editing.set(false));
    act(() => empty.set([]));
    await tick();
    expect(one('[data-widget-id=a]').hasAttribute('data-hidden')).toBe(false);
    expect(one('[data-widget-id=b]').style.getPropertyValue('--sp-wg-top')).toBe(`${2 * 80 + 12 + 12}px`);
    expect(changes).toHaveLength(0);
  });
});
