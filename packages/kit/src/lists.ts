/// <reference lib="dom" />
// Sorting, selection, keys and column widths for lists and tables, and `rowKeys`, the controller they share.

import type { FocusEvent as ReactFocusEvent, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react';
import { flushSync } from 'react-dom';
import { StoreHub, cell } from './cell.js';
import type { Column, Sort } from './types.js';

// ---------- sorting ----------

/**
 * Two cell values in order: numbers and dates by value, booleans false first, text by locale with numbers in it read
 * as numbers ("web-9" before "web-10"). Empty values (undefined, null, "") go after the rest.
 */
export function compareValues(a: unknown, b: unknown): number {
  const empty = (v: unknown) => v === undefined || v === null || v === '';
  if (a === b) return 0;
  if (empty(a)) return empty(b) ? 0 : 1;
  if (empty(b)) return -1;
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'bigint' && typeof b === 'bigint') return a < b ? -1 : a > b ? 1 : 0;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

/** A column's value in a row: `value(row)`, else `row[key]`. */
export const cellValue = <R>(col: Column<R>, row: R): unknown => (col.value ? col.value(row) : (row as Record<string, unknown> | undefined)?.[col.key]);

/** What a column sorts by: its `sortValue`, else its value. */
export const sortValueOf = <R>(col: Column<R>, row: R): unknown => (col.sortValue ? col.sortValue(row) : cellValue(col, row));

/**
 * Whether a column can be sorted. `sortable` decides when it is set; otherwise a column sorts when it says what by
 * (`compare`, `sortValue`, `value` or `spec`) or draws its plain value (no `render`).
 */
export const canSort = <R>(col: Column<R>): boolean =>
  col.sortable ?? !!(col.compare || col.sortValue || col.value || col.spec || !col.render);

/**
 * The rows sorted by a column, stably (rows that compare equal keep their order). The column's `compare` decides when
 * it has one; otherwise `compareValues` on its sort value, with empty values last in both directions. A sort on an
 * unknown column returns the rows as they are.
 */
export function sortRows<R>(rows: readonly R[], columns: readonly Column<R>[], sort: Sort | undefined | null): readonly R[] {
  if (!sort) return rows;
  const col = columns.find((c) => c.key === sort.key);
  if (!col) return rows;
  const sign = sort.dir === 'desc' ? -1 : 1;
  const keyed = rows.map((row, i) => ({ row, i, v: col.compare ? undefined : sortValueOf(col, row) }));
  const isEmpty = (v: unknown) => v === undefined || v === null || v === '';
  keyed.sort((x, y) => {
    if (col.compare) return col.compare(x.row, y.row) * sign || x.i - y.i;
    if (isEmpty(x.v) || isEmpty(y.v)) return compareValues(x.v, y.v) || x.i - y.i;
    return compareValues(x.v, y.v) * sign || x.i - y.i;
  });
  return keyed.map((k) => k.row);
}

/** The sort after a press on column `key`: ascending, then descending, then none (the rows' own order). */
export function nextSort(cur: Sort | undefined | null, key: string): Sort | undefined {
  if (cur?.key !== key) return { key, dir: 'asc' };
  return cur.dir === 'asc' ? { key, dir: 'desc' } : undefined;
}

// ---------- selection ----------

export type SelectGesture = 'only' | 'toggle' | 'range' | 'all' | 'none';

export interface SelectionState {
  selected: string[];
  /** Where the next range starts: the row last clicked or toggled on its own. */
  anchor: string | null;
}

/** The gesture a click with these keys held makes: Shift a range, Cmd or Ctrl a toggle, none the row alone. */
export function gestureOf(e: { shiftKey?: boolean; metaKey?: boolean; ctrlKey?: boolean }): SelectGesture {
  if (e.shiftKey) return 'range';
  if (e.metaKey || e.ctrlKey) return 'toggle';
  return 'only';
}

/**
 * The selection after `gesture` at row `at`. `keys` are every row's key in the list's order; keys no longer in it
 * drop out. A range takes the rows from the anchor to `at` (from `at` alone when there is no anchor). The result
 * is in the list's order.
 */
export function selectRows(keys: readonly string[], state: SelectionState, gesture: SelectGesture, at?: string): SelectionState {
  const present = new Set(keys);
  const kept = state.selected.filter((k) => present.has(k));
  switch (gesture) {
    case 'none':
      return { selected: [], anchor: null };
    case 'all':
      return { selected: [...keys], anchor: state.anchor };
    case 'only':
      return at === undefined || !present.has(at) ? { selected: kept, anchor: state.anchor } : { selected: [at], anchor: at };
    case 'toggle': {
      if (at === undefined || !present.has(at)) return { selected: kept, anchor: state.anchor };
      const on = new Set(kept);
      if (on.has(at)) on.delete(at);
      else on.add(at);
      return { selected: keys.filter((k) => on.has(k)), anchor: at };
    }
    case 'range': {
      if (at === undefined || !present.has(at)) return { selected: kept, anchor: state.anchor };
      const anchor = state.anchor !== null && present.has(state.anchor) ? state.anchor : at;
      const a = keys.indexOf(anchor);
      const b = keys.indexOf(at);
      return { selected: keys.slice(Math.min(a, b), Math.max(a, b) + 1), anchor };
    }
  }
}

/** The header checkbox's state: all, some ("mixed") or none of the rows selected. */
export function allState(keys: readonly string[], selected: readonly string[]): boolean | 'mixed' {
  if (!keys.length || !selected.length) return false;
  const on = new Set(selected);
  const n = keys.reduce((c, k) => c + (on.has(k) ? 1 : 0), 0);
  return n === 0 ? false : n === keys.length ? true : 'mixed';
}

// ---------- keys ----------

/**
 * Where focus goes from row `at` of `count` on a key: the arrows one row, Page Up and Down `page` rows, Home and End
 * the ends. Undefined for any other key, and for an arrow at the end it points past (the key is left to the page,
 * which may move out of the list).
 */
export function moveIndex(key: string, at: number, count: number, page: number): number | undefined {
  if (count <= 0) return undefined;
  switch (key) {
    case 'ArrowDown':
      return at + 1 < count ? at + 1 : undefined;
    case 'ArrowUp':
      return at > 0 ? at - 1 : undefined;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    case 'PageDown':
      return Math.min(count - 1, at + Math.max(1, page));
    case 'PageUp':
      return Math.max(0, at - Math.max(1, page));
    default:
      return undefined;
  }
}

/**
 * Typeahead: the first row after `from` (wrapping round) whose text starts with `query`, ignoring case. When the
 * query is one letter typed again ("aaa"), it steps through the rows starting with it. -1 when none does.
 */
export function typeahead(count: number, textOf: (i: number) => string, from: number, query: string): number {
  const q = query.toLocaleLowerCase();
  if (!q || count <= 0) return -1;
  const same = q.length > 1 && [...q].every((c) => c === q[0]);
  const needle = same ? q[0]! : q;
  // A longer query keeps to the current row while it still matches; a new letter moves on.
  const base = from < 0 ? 0 : from + (needle.length > 1 ? 0 : 1);
  for (let k = 0; k < count; k++) {
    const i = (base + k) % count;
    if (textOf(i).toLocaleLowerCase().startsWith(needle)) return i;
  }
  return -1;
}

// ---------- column widths ----------

/** The narrowest a column can be dragged to, in pixels. */
/** The room a table needs per column before it draws as a list instead: a side bar, a panel, a narrow editor group. */
export const COLUMN_ROOM = 140;

/** Whether a table of `columns` columns is too narrow at `width` pixels for its columns, and draws as a list. */
export function tooNarrow(width: number, columns: number): boolean {
  return width > 0 && width < Math.max(360, COLUMN_ROOM * columns);
}

export const MIN_COLUMN = 48;

/** What the last column keeps when kept widths are fitted to a narrower box. */
export const LAST_ROOM = 120;

/**
 * Column widths that leave the last column at least `LAST_ROOM` in `room` px, with `extra` px taken by the fixed
 * columns (a grip, a check, a menu): kept widths from a wider window shrink in proportion, never below `min`.
 */
export function fitWidths(widths: Readonly<Record<string, number>>, room: number, extra: number, min = MIN_COLUMN): Record<string, number> {
  const keys = Object.keys(widths);
  const sum = keys.reduce((n, k) => n + widths[k]!, 0);
  const left = room - extra - LAST_ROOM;
  if (!room || !keys.length || sum <= left) return { ...widths };
  const f = Math.max(0, left) / sum;
  return Object.fromEntries(keys.map((k) => [k, Math.max(min, Math.floor(widths[k]! * f))]));
}

/** A column's width after dragging its edge by `dx` from `start` (right to left the edge moves the other way). */
export function resizeWidth(start: number, dx: number, opts: { min?: number; max?: number; rtl?: boolean } = {}): number {
  const w = Math.round(start + (opts.rtl ? -dx : dx));
  return Math.max(opts.min ?? MIN_COLUMN, Math.min(opts.max ?? 2000, w));
}

/** How the list layout (a table on a phone) shows each column: the title, meta under it, the end, or a leading mark. */
export type ListSlot = 'title' | 'meta' | 'end' | 'lead' | 'hide';

/**
 * The slot of each column in the list layout. A column's `list` decides; otherwise the first column is the title,
 * an end-aligned last column sits at the end, and the rest are meta.
 */
export function listSlots<R>(columns: readonly Column<R>[]): ListSlot[] {
  const n = columns.length;
  const out = columns.map((c, i): ListSlot => c.list ?? (i === 0 ? 'title' : i === n - 1 && n > 1 && c.align === 'end' ? 'end' : 'meta'));
  if (!out.includes('title')) {
    const i = out.findIndex((s) => s === 'meta');
    if (i >= 0) out[i] = 'title';
  }
  return out;
}

// ---------- the controller ----------

export interface RowKeysOptions {
  /** Every row's key, in the list's order (group headings left out). */
  keys: () => readonly string[];
  /** A row's text, for typeahead. */
  text?: (key: string) => string;
  /** Whether the list selects. Default: it does when it has `onSelect`. */
  selectable?: () => boolean;
  /** The selected keys. */
  selected?: () => readonly string[] | undefined;
  onSelect?: (keys: string[]) => void;
  /** Opens a row (Enter, a click); false when the row opens nothing. */
  open?: (key: string) => boolean;
  /** Whether a row opens something, so a plain click opens it rather than selecting it. */
  opens?: (key: string) => boolean;
  /** Makes the row drawn and in view (a virtual list scrolls to it); called before it is focused. */
  reveal?: (key: string) => void;
  /** The drawn row of a key, if it is drawn. */
  rowEl: (key: string) => HTMLElement | null | undefined;
  /** The list's element, which takes focus while the focused row is scrolled out of the drawn window. */
  container: () => HTMLElement | undefined;
  /** How many rows Page Up and Down move. */
  page?: () => number;
}

export interface RowKeys {
  /** The row Tab lands on: the focused one, else the first selected, else the first. */
  stop: () => string | undefined;
  tabIndex: (key: string) => 0 | -1;
  isSelected: (key: string) => boolean;
  selected: () => readonly string[];
  /** The header checkbox's state. */
  all: () => boolean | 'mixed';
  toggleAll: () => void;
  /** A row's checkbox. */
  toggle: (key: string) => void;
  /** A click on a row: true when the list took it (a selection gesture), so the row doesn't open. */
  press: (key: string, e: MouseEvent | ReactMouseEvent) => boolean;
  /** Focuses a row, revealing it first. */
  focus: (key: string) => void;
  onKeyDown: (e: KeyboardEvent | ReactKeyboardEvent) => void;
  onFocusIn: (e: FocusEvent | ReactFocusEvent) => void;
  /** Call when the drawn window changes: focus that was on a row scrolled away moves to the list. */
  keepFocus: () => void;
  subscribe: (listener: () => void) => () => void;
  version: () => number;
}

const rowOf = (t: EventTarget | null): HTMLElement | null => (t instanceof Element ? t.closest<HTMLElement>('[data-row-key]') : null);

/**
 * Focus, keys and selection of a list or table. Rows are one tab stop; the arrows, Home, End, Page
 * Up and Down move; typing jumps to a row by its text; Enter opens. With selection: Space toggles, Shift and an arrow
 * extends, Cmd or Ctrl+A takes all, Escape clears; Cmd or Ctrl and a click toggles, Shift and a click selects the
 * range. Rows carry `data-row-key`.
 */
export function rowKeys(o: RowKeysOptions): RowKeys {
  const hub = new StoreHub();
  const focused = cell<string | undefined>(undefined, hub.notify);
  const anchor = cell<string | null>(null, hub.notify);
  let had = false;
  let buffer = '';
  let bufferAt = 0;
  const selectedList = () => o.selected?.() ?? [];
  let prevSelected: readonly string[] | undefined;
  let prevSelectedSet = new Set<string>();
  const selectedSet = () => {
    const cur = selectedList();
    if (cur !== prevSelected) {
      prevSelected = cur;
      prevSelectedSet = new Set(cur);
    }
    return prevSelectedSet;
  };
  const selecting = () => (o.selectable ? o.selectable() : !!o.onSelect);
  let prevKeys: readonly string[] | undefined;
  let prevKeyIndex = new Map<string, number>();
  const keyIndex = () => {
    const cur = o.keys();
    if (cur !== prevKeys) {
      prevKeys = cur;
      const m = new Map<string, number>();
      cur.forEach((k, i) => m.set(k, i));
      prevKeyIndex = m;
    }
    return prevKeyIndex;
  };
  const stop = () => {
    const f = focused.get();
    if (f !== undefined && keyIndex().has(f)) return f;
    const sel = selectedList().find((k) => keyIndex().has(k));
    return sel ?? o.keys()[0];
  };
  const apply = (gesture: SelectGesture, at?: string, from?: string | null) => {
    if (!o.onSelect || !selecting()) return;
    const next = selectRows(o.keys(), { selected: [...selectedList()], anchor: from === undefined ? anchor.peek() : from }, gesture, at);
    anchor.set(next.anchor);
    const before = selectedList();
    if (next.selected.length === before.length && next.selected.every((k, i) => k === before[i])) return;
    o.onSelect(next.selected);
  };
  const focus = (key: string) => {
    focused.set(key);
    // The reveal may move a virtual window: draw it now, so the row is there to focus.
    flushSync(() => o.reveal?.(key));
    const el = o.rowEl(key);
    if (!el) return;
    el.focus({ preventScroll: true });
    el.scrollIntoView?.({ block: 'nearest' });
  };
  const at = () => {
    const k = focused.peek() ?? stop();
    return k === undefined ? -1 : (keyIndex().get(k) ?? -1);
  };
  return {
    stop,
    tabIndex: (key) => (stop() === key ? 0 : -1),
    isSelected: (key) => selectedSet().has(key),
    selected: selectedList,
    all: () => allState(o.keys(), selectedList()),
    toggleAll: () => apply(allState(o.keys(), selectedList()) === true ? 'none' : 'all'),
    toggle: (key) => apply('toggle', key),
    press(key, e) {
      focused.set(key);
      if (!selecting()) return false;
      const g = gestureOf(e);
      if (g === 'only' && o.opens?.(key)) {
        anchor.set(key);
        return false;
      }
      apply(g, key);
      return true;
    },
    focus,
    onFocusIn(e) {
      had = true;
      const target = e.target as EventTarget | null;
      const row = rowOf(target);
      const key = row?.dataset.rowKey;
      if (key !== undefined && row === target) focused.set(key);
    },
    keepFocus() {
      const box = o.container();
      if (!had || !box) return;
      const active = document.activeElement;
      if (active && active !== document.body && box.contains(active)) return;
      if (active && active !== document.body) {
        had = false;
        return;
      }
      box.focus({ preventScroll: true });
    },
    onKeyDown(e) {
      const composing = 'nativeEvent' in e ? e.nativeEvent.isComposing : e.isComposing;
      if (e.defaultPrevented || composing || e.altKey) return;
      const box = o.container();
      // Keys on a row or on the list itself; a control inside a row (a checkbox, the menu button) keeps its own.
      const target = e.target as EventTarget | null;
      const row = rowOf(target);
      if (!(row === target || target === box)) return;
      const keys = o.keys();
      if (!keys.length) return;
      const mod = e.metaKey || e.ctrlKey;
      const i = at();
      const cur = i >= 0 ? keys[i] : undefined;
      const page = o.page?.() ?? 10;
      const to = mod ? undefined : moveIndex(e.key, Math.max(0, i), keys.length, page);
      if (to !== undefined) {
        e.preventDefault();
        // From the list itself (the focused row scrolled away), an arrow first brings that row back.
        const targetIdx = target === box && cur !== undefined && (e.key === 'ArrowDown' || e.key === 'ArrowUp') ? i : to;
        const key = keys[targetIdx]!;
        if (e.shiftKey && selecting() && cur !== undefined) {
          const from = anchor.peek() !== null && keyIndex().has(anchor.peek()!) ? anchor.peek() : cur;
          apply('range', key, from);
        }
        focus(key);
        return;
      }
      if (e.key === 'Enter' && !mod && !e.shiftKey && cur !== undefined) {
        if (o.open?.(cur)) e.preventDefault();
        return;
      }
      if (selecting() && e.key === ' ' && !mod && cur !== undefined && !buffer) {
        e.preventDefault();
        apply(e.shiftKey ? 'range' : 'toggle', cur);
        return;
      }
      if (selecting() && mod && !e.shiftKey && (e.key === 'a' || e.key === 'A')) {
        e.preventDefault();
        apply('all');
        return;
      }
      if (selecting() && e.key === 'Escape' && selectedList().length) {
        e.preventDefault();
        apply('none');
        return;
      }
      if (o.text && !mod && e.key.length === 1 && (e.key !== ' ' || buffer)) {
        const now = Date.now();
        buffer = now - bufferAt > 700 ? e.key : buffer + e.key;
        bufferAt = now;
        const found = typeahead(keys.length, (j) => o.text!(keys[j]!), i, buffer);
        if (found >= 0) {
          e.preventDefault();
          focus(keys[found]!);
        }
        setTimeout(() => {
          if (Date.now() - bufferAt >= 700) buffer = '';
        }, 750);
      }
    },
    subscribe: hub.subscribe,
    version: hub.version,
  };
}
