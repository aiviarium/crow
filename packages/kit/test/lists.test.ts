// Also covers virtual.ts's window maths and where Nav keeps a list's prefs.
import { describe, expect, it } from 'vitest';
import {
  allState,
  canSort,
  compareValues,
  gestureOf,
  listSlots,
  moveIndex,
  nextSort,
  fitWidths,
  resizeWidth,
  selectRows,
  tooNarrow,
  sortRows,
  typeahead,
  MIN_COLUMN,
} from '../src/lists.js';
import { indexAt, offsetsOf, revealDelta, windowAt } from '../src/virtual.js';
import { Contributions, Nav, type NavStore } from '../src/nav.js';
import type { Column } from '../src/types.js';

type R = { id: string; name: string; n?: number; at?: number };
const ROWS: R[] = [
  { id: 'a', name: 'web-10', n: 3, at: 30 },
  { id: 'b', name: 'web-9', n: undefined, at: 10 },
  { id: 'c', name: 'Db', n: 1, at: 20 },
  { id: 'd', name: 'cache', n: 3, at: 40 },
];
const ids = (rows: readonly R[]) => rows.map((r) => r.id);

describe('sorting', () => {
  it('compares numbers, dates, booleans and text with numbers in it, empty values last', () => {
    expect(compareValues(2, 10)).toBeLessThan(0);
    expect(compareValues('web-9', 'web-10')).toBeLessThan(0);
    expect(compareValues('a', 'B')).toBeLessThan(0);
    expect(compareValues(new Date(1), new Date(2))).toBeLessThan(0);
    expect(compareValues(false, true)).toBeLessThan(0);
    expect(compareValues(undefined, 1)).toBeGreaterThan(0);
    expect(compareValues('', 'x')).toBeGreaterThan(0);
    expect(compareValues(null, undefined)).toBe(0);
  });

  it('sorts stably by a column, with empty values last in both directions', () => {
    const cols: Column<R>[] = [{ key: 'name', title: 'Name' }, { key: 'n', title: 'N' }];
    expect(ids(sortRows(ROWS, cols, { key: 'name', dir: 'asc' }))).toEqual(['d', 'c', 'b', 'a']);
    expect(ids(sortRows(ROWS, cols, { key: 'name', dir: 'desc' }))).toEqual(['a', 'b', 'c', 'd']);
    // a and d tie on 3 and keep their order; b has no value and goes last either way.
    expect(ids(sortRows(ROWS, cols, { key: 'n', dir: 'asc' }))).toEqual(['c', 'a', 'd', 'b']);
    expect(ids(sortRows(ROWS, cols, { key: 'n', dir: 'desc' }))).toEqual(['a', 'd', 'c', 'b']);
    expect(sortRows(ROWS, cols, undefined)).toBe(ROWS);
    expect(sortRows(ROWS, cols, { key: 'nope', dir: 'asc' })).toBe(ROWS);
  });

  it('sorts by a declared sort value or comparator', () => {
    const cols: Column<R>[] = [
      { key: 'when', title: 'When', render: () => 'ago', sortValue: (r) => r.at },
      { key: 'len', title: 'Length', compare: (x, y) => x.name.length - y.name.length },
    ];
    expect(ids(sortRows(ROWS, cols, { key: 'when', dir: 'asc' }))).toEqual(['b', 'c', 'a', 'd']);
    expect(ids(sortRows(ROWS, cols, { key: 'len', dir: 'desc' }))).toEqual(['a', 'b', 'd', 'c']);
  });

  it('cycles ascending, descending, none, and knows which columns sort', () => {
    expect(nextSort(undefined, 'a')).toEqual({ key: 'a', dir: 'asc' });
    expect(nextSort({ key: 'a', dir: 'asc' }, 'a')).toEqual({ key: 'a', dir: 'desc' });
    expect(nextSort({ key: 'a', dir: 'desc' }, 'a')).toBeUndefined();
    expect(nextSort({ key: 'a', dir: 'desc' }, 'b')).toEqual({ key: 'b', dir: 'asc' });
    expect(canSort({ key: 'a', title: 'A' })).toBe(true);
    expect(canSort({ key: 'a', title: 'A', render: () => '' })).toBe(false);
    expect(canSort({ key: 'a', title: 'A', render: () => '', sortValue: () => 1 })).toBe(true);
    expect(canSort({ key: 'a', title: 'A', sortable: false })).toBe(false);
  });
});

describe('selection', () => {
  const keys = ['a', 'b', 'c', 'd', 'e'];
  it('takes a row alone, toggles one, and selects a range from the anchor', () => {
    let s = selectRows(keys, { selected: [], anchor: null }, 'only', 'b');
    expect(s).toEqual({ selected: ['b'], anchor: 'b' });
    s = selectRows(keys, s, 'range', 'd');
    expect(s).toEqual({ selected: ['b', 'c', 'd'], anchor: 'b' });
    s = selectRows(keys, s, 'range', 'a');
    expect(s.selected).toEqual(['a', 'b']);
    s = selectRows(keys, s, 'toggle', 'e');
    expect(s).toEqual({ selected: ['a', 'b', 'e'], anchor: 'e' });
    s = selectRows(keys, s, 'toggle', 'a');
    expect(s.selected).toEqual(['b', 'e']);
    expect(selectRows(keys, s, 'all').selected).toEqual(keys);
    expect(selectRows(keys, s, 'none')).toEqual({ selected: [], anchor: null });
  });

  it('drops keys that left the list and reads gestures off the click', () => {
    expect(selectRows(['a', 'c'], { selected: ['a', 'b'], anchor: 'b' }, 'range', 'c').selected).toEqual(['c']);
    expect(gestureOf({ shiftKey: true })).toBe('range');
    expect(gestureOf({ metaKey: true })).toBe('toggle');
    expect(gestureOf({ ctrlKey: true })).toBe('toggle');
    expect(gestureOf({})).toBe('only');
    expect(allState(keys, [])).toBe(false);
    expect(allState(keys, ['a'])).toBe('mixed');
    expect(allState(keys, keys)).toBe(true);
    expect(allState([], ['a'])).toBe(false);
  });
});

describe('keys', () => {
  it('moves by row, page and end, and leaves an arrow at the edge alone', () => {
    expect(moveIndex('ArrowDown', 0, 5, 3)).toBe(1);
    expect(moveIndex('ArrowDown', 4, 5, 3)).toBeUndefined();
    expect(moveIndex('ArrowUp', 0, 5, 3)).toBeUndefined();
    expect(moveIndex('ArrowUp', 3, 5, 3)).toBe(2);
    expect(moveIndex('Home', 3, 5, 3)).toBe(0);
    expect(moveIndex('End', 0, 5, 3)).toBe(4);
    expect(moveIndex('PageDown', 1, 10_000, 20)).toBe(21);
    expect(moveIndex('PageDown', 9_990, 10_000, 20)).toBe(9_999);
    expect(moveIndex('PageUp', 5, 10, 20)).toBe(0);
    expect(moveIndex('x', 0, 5, 3)).toBeUndefined();
    expect(moveIndex('ArrowDown', 0, 0, 3)).toBeUndefined();
  });

  it('jumps to a row by its first letters, and steps through rows on the same letter', () => {
    const names = ['alpha', 'beta', 'bravo', 'charlie', 'Bob'];
    const at = (i: number) => names[i]!;
    expect(typeahead(5, at, 0, 'b')).toBe(1);
    expect(typeahead(5, at, 1, 'b')).toBe(2);
    expect(typeahead(5, at, 2, 'bb')).toBe(4);
    expect(typeahead(5, at, 4, 'b')).toBe(1);
    expect(typeahead(5, at, 1, 'br')).toBe(2);
    expect(typeahead(5, at, 2, 'br')).toBe(2);
    expect(typeahead(5, at, -1, 'ch')).toBe(3);
    expect(typeahead(5, at, 0, 'z')).toBe(-1);
  });
});

describe('columns', () => {
  it('drags a width within its bounds, the other way right to left', () => {
    expect(resizeWidth(100, 30)).toBe(130);
    expect(resizeWidth(100, -90)).toBe(MIN_COLUMN);
    expect(resizeWidth(100, 30, { rtl: true })).toBe(70);
    expect(resizeWidth(100, 500, { max: 300 })).toBe(300);
    expect(resizeWidth(100, -40, { min: 80 })).toBe(80);
  });

  it('shrinks kept widths that leave the last column no room, in proportion', () => {
    expect(fitWidths({ a: 200, b: 100 }, 800, 44)).toEqual({ a: 200, b: 100 });
    // 535 px with a 44 px menu: 371 px for the kept columns, so the last keeps its 120.
    expect(fitWidths({ a: 481 }, 535, 44)).toEqual({ a: 371 });
    expect(fitWidths({ a: 300, b: 300 }, 400, 0)).toEqual({ a: 140, b: 140 });
    expect(fitWidths({ a: 300 }, 0, 0)).toEqual({ a: 300 });
  });

  it('puts each column in a slot of the list layout', () => {
    const c = (key: string, more: Partial<Column<R>> = {}): Column<R> => ({ key, title: key, ...more });
    expect(listSlots([c('name'), c('state'), c('size', { align: 'end' })])).toEqual(['title', 'meta', 'end']);
    expect(listSlots([c('name'), c('size', { align: 'end' }), c('state')])).toEqual(['title', 'meta', 'meta']);
    expect(listSlots([c('icon', { list: 'lead' }), c('name'), c('id', { list: 'hide' })])).toEqual(['lead', 'title', 'hide']);
    expect(listSlots([c('only', { align: 'end' })])).toEqual(['title']);
  });
});

describe('virtual window', () => {
  it('finds the rows in view, with overscan, for rows of one height', () => {
    const offs = offsetsOf(10_000, () => 30);
    expect(offs[10_000]).toBe(300_000);
    expect(indexAt(offs, 0)).toBe(0);
    expect(indexAt(offs, 29)).toBe(0);
    expect(indexAt(offs, 30)).toBe(1);
    expect(indexAt(offs, 1e9)).toBe(9_999);
    expect(windowAt(offs, 0, 300, 5)).toEqual({ start: 0, end: 16, before: 0, after: (10_000 - 16) * 30 });
    const mid = windowAt(offs, 150_000, 300, 5);
    expect(mid.start).toBe(4_995);
    expect(mid.end).toBe(5_016);
    expect(mid.before + (mid.end - mid.start) * 30 + mid.after).toBe(300_000);
    const end = windowAt(offs, 299_700, 300, 5);
    expect(end.end).toBe(10_000);
    expect(end.after).toBe(0);
  });

  it('handles group headings of their own height, a view above the list and an empty list', () => {
    const offs = offsetsOf(6, (i) => (i % 3 === 0 ? 20 : 40));
    expect(Array.from(offs)).toEqual([0, 20, 60, 100, 120, 160, 200]);
    expect(windowAt(offs, 100, 30, 0)).toEqual({ start: 3, end: 5, before: 100, after: 40 });
    // The list starts 500px below the view's top: its first rows are drawn, none skipped.
    expect(windowAt(offs, -500, 600, 0).start).toBe(0);
    expect(windowAt(offsetsOf(0, () => 30), 0, 300)).toEqual({ start: 0, end: 0, before: 0, after: 0 });
  });

  it('scrolls the least that shows a row, below a sticky head', () => {
    expect(revealDelta({ rowTop: 300, rowBottom: 330, top: 0, height: 400 })).toBe(0);
    expect(revealDelta({ rowTop: 500, rowBottom: 530, top: 0, height: 400 })).toBe(130);
    expect(revealDelta({ rowTop: 100, rowBottom: 130, top: 200, height: 400 })).toBe(-100);
    expect(revealDelta({ rowTop: 210, rowBottom: 240, top: 200, height: 400, pad: 30 })).toBe(-20);
  });
});

describe('list prefs', () => {
  it('keeps a list’s sort and widths in the nav store, by its id', () => {
    const data = new Map<string, string>();
    const store: NavStore = { get: (k) => data.get(k) ?? null, set: (k, v) => void data.set(k, v) };
    const nav = new Nav(new Contributions(), store);
    expect(nav.listPrefs('rookery.machines')).toEqual({});
    nav.setListPrefs('rookery.machines', { sort: { key: 'name', dir: 'desc' } });
    nav.setListPrefs('rookery.machines', { widths: { name: 180 } });
    expect(JSON.parse(data.get('sparrow.ui.list.rookery.machines')!)).toEqual({ sort: { key: 'name', dir: 'desc' }, widths: { name: 180 } });
    // A new page reads them back; junk is dropped.
    data.set('sparrow.ui.list.other', JSON.stringify({ sort: { key: 1 }, widths: { a: 'x', b: 90 } }));
    const again = new Nav(new Contributions(), store);
    expect(again.listPrefs('rookery.machines')).toEqual({ sort: { key: 'name', dir: 'desc' }, widths: { name: 180 } });
    expect(again.listPrefs('other')).toEqual({ widths: { b: 90 } });
    again.setListPrefs('rookery.machines', { sort: null });
    expect(again.listPrefs('rookery.machines').sort).toBeNull();
  });
});

describe('tooNarrow', () => {
  it('draws a table as a list in a box with less than its columns need, and not before it is measured', () => {
    // A side bar of 300px holds no three-column table; an editor of 900px does.
    expect(tooNarrow(300, 3)).toBe(true);
    expect(tooNarrow(900, 3)).toBe(false);
    // Room grows with the columns, with a floor for a table of one or two.
    expect(tooNarrow(500, 4)).toBe(true);
    expect(tooNarrow(340, 1)).toBe(true);
    expect(tooNarrow(400, 2)).toBe(false);
    expect(tooNarrow(0, 3)).toBe(false);
  });
});
