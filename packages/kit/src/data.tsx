/// <reference lib="dom" />
// The table, lists of rows, property lists, the filter and selection bars and the tree. Lists and tables share one
// rows model, list layout, keys and selection (lists.ts, virtual.ts).

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { Toolbar } from '@base-ui/react/toolbar';
import { cx } from './common.js';
import { Checkbox, SearchField } from './controls.js';
import { def } from './def.js';
import { Button, Callout, DOT, Icon, IconButton, Menu, Value, ordered, textOf } from './kit.js';
import { MIN_COLUMN, canSort, fitWidths, tooNarrow, cellValue, listSlots, nextSort, resizeWidth, rowKeys, sortRows, type RowKeys } from './lists.js';
import type { MenuItem } from './nav.js';
import { itemMenu } from './menus.js';
import { Popover } from './overlays.js';
import { usePhone } from './phone.js';
import { Avatar, Count, Skeleton } from './primitives.js';
import { root } from './root.js';
import type { Column, ListError, RowItem, Sort, TreeDrop, TreeNode } from './types.js';
import { useWindowed, type Windowed } from './virtual.js';

// ---------- helpers ----------

/** `keys` with `key` moved next to `target`: before it, or after it with `after`. */
export function moveKey(keys: readonly string[], key: string, target: string, after: boolean): string[] {
  if (key === target) return [...keys];
  const out = keys.filter((k) => k !== key);
  const i = out.indexOf(target);
  if (i < 0) return [...keys];
  out.splice(after ? i + 1 : i, 0, key);
  return out;
}

/** The runs of rows with the same group, in their order. */
export function groupRuns<R>(rows: readonly R[], group?: (row: R) => string): { group: string; rows: R[] }[] {
  const out: { group: string; rows: R[] }[] = [];
  for (const r of rows) {
    const g = group?.(r) ?? '';
    const last = out[out.length - 1];
    if (last && last.group === g) last.rows.push(r);
    else out.push({ group: g, rows: [r] });
  }
  return out;
}

/** Puts text on the clipboard and says so in a toast; when the browser won't, the toast shows the text. */
export async function copyText(text: string, what = 'Copied'): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    root.overlays.toast({ title: what, tone: 'ok', duration: 2000 });
  } catch {
    root.overlays.toast({ title: 'Copy it by hand', description: text, tone: 'warn' });
  }
}

/** A list, table or tree past this many rows draws only those in view, unless told otherwise. */
export const VIRTUAL_FROM = 100;

/** A row or a group heading, in the order they are drawn. */
type Item<R> = { group: string; row?: undefined } | { group?: undefined; row: R };

function itemsOf<R>(rows: readonly R[], group?: (row: R) => string): Item<R>[] {
  if (!group) return rows.map((row) => ({ row }));
  const out: Item<R>[] = [];
  for (const run of groupRuns(rows, group)) {
    if (run.group) out.push({ group: run.group });
    for (const row of run.rows) out.push({ row });
  }
  return out;
}

// ---------- the rows model every list layout and table shares ----------

interface EngineOptions<R> {
  items: Item<R>[];
  key: (row: R) => string;
  text?: (row: R) => string;
  virtual: boolean;
  selectable: boolean;
  selected: readonly string[] | undefined;
  onSelect: (keys: string[]) => void;
  open: (row: R) => boolean;
  opens: (row: R) => boolean;
  /** The height of a sticky head over the rows. */
  pad?: () => number;
}

interface Engine<R> {
  rows: R[];
  virtual: boolean;
  /** A row's entry by key: the row, its place among the rows from 1, and its index among the drawn items. */
  entry: (key: string) => { row: R; pos: number; at: number } | undefined;
  count: number;
  win: Windowed;
  shown: { it: Item<R>; i: number }[];
  keys: RowKeys;
  itemKey: (x: { it: Item<R>; i: number }) => string;
  /** The element the rows are drawn in (the tbody, the list), and the list's own element for keys and focus. */
  setAnchor: (el: HTMLElement | null) => void;
  setContainer: (el: HTMLElement | null) => void;
  /** A scrolling box of its own, for a list or table with a height. */
  setBox: (el: HTMLElement | null) => void;
}

function useListEngine<R>(o: EngineOptions<R>): Engine<R> {
  const optRef = useRef(o);
  optRef.current = o;

  const rows = useMemo(() => {
    const out: R[] = [];
    for (const it of o.items) if (it.row !== undefined) out.push(it.row);
    return out;
  }, [o.items]);

  const { keys, entries } = useMemo(() => {
    const ks: string[] = [];
    const m = new Map<string, { row: R; pos: number; at: number }>();
    let pos = 0;
    o.items.forEach((it, at) => {
      if (it.row !== undefined) {
        const k = optRef.current.key(it.row);
        ks.push(k);
        m.set(k, { row: it.row, pos: ++pos, at });
      }
    });
    return { keys: ks, entries: m };
  }, [o.items]);

  const keysRef = useRef(keys);
  keysRef.current = keys;
  const entriesRef = useRef(entries);
  entriesRef.current = entries;

  const win = useWindowed(() => optRef.current.items.length, {
    on: () => optRef.current.virtual,
    isGroup: (i) => optRef.current.items[i]?.row === undefined,
  });

  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const [boxEl, setBoxEl] = useState<HTMLElement | null>(null);
  const containerRef = useRef<HTMLElement | undefined>(undefined);

  const ctlRef = useRef<RowKeys | undefined>(undefined);
  if (!ctlRef.current) {
    ctlRef.current = rowKeys({
      keys: () => keysRef.current,
      text: o.text
        ? (k) => {
            const e = entriesRef.current.get(k);
            return e ? optRef.current.text!(e.row) : '';
          }
        : undefined,
      selectable: () => optRef.current.selectable,
      selected: () => optRef.current.selected,
      onSelect: (ks) => optRef.current.onSelect(ks),
      open: (k) => {
        const e = entriesRef.current.get(k);
        return e ? optRef.current.open(e.row) : false;
      },
      opens: (k) => {
        const e = entriesRef.current.get(k);
        return e ? optRef.current.opens(e.row) : false;
      },
      reveal: (k) => {
        const e = entriesRef.current.get(k);
        if (e && optRef.current.virtual) win.reveal(e.at, optRef.current.pad?.() ?? 0);
      },
      rowEl: (k) => containerRef.current?.querySelector<HTMLElement>(`[data-row-key="${CSS.escape(k)}"]`),
      container: () => containerRef.current,
      page: () => win.page(),
    });
  }
  const ctl = ctlRef.current;
  useSyncExternalStore(ctl.subscribe, ctl.version, ctl.version);

  const range = win.range();
  const shown = useMemo(() => {
    const out: { it: Item<R>; i: number }[] = [];
    for (let i = range.start; i < range.end && i < o.items.length; i++) out.push({ it: o.items[i]!, i });
    return out;
  }, [range.start, range.end, o.items]);

  useEffect(() => {
    if (!anchorEl || !o.virtual) return;
    const off = win.attach(boxEl ?? undefined, anchorEl);
    queueMicrotask(() => {
      win.measure(anchorEl.querySelector('[data-row-key]'));
      win.measure(anchorEl.querySelector('[data-group]'), true);
    });
    return off;
  }, [anchorEl, o.virtual, boxEl, win]);

  useEffect(() => {
    ctl.keepFocus();
  }, [range.start, range.end, ctl]);

  const setContainer = useCallback((el: HTMLElement | null) => {
    containerRef.current = el ?? undefined;
  }, []);

  return {
    rows,
    virtual: o.virtual,
    entry: (k) => entries.get(k),
    count: keys.length,
    win,
    shown,
    keys: ctl,
    itemKey: (x) => (x.it.row !== undefined ? `r:${optRef.current.key(x.it.row)}` : `g:${x.i}:${x.it.group}`),
    setAnchor: setAnchorEl,
    setContainer,
    setBox: setBoxEl,
  };
}

// ---------- states: loading, failed, empty ----------

const SKELETON_ROWS = [0, 1, 2, 3, 4];

function ListFailed(q: { error: ListError }): ReactNode {
  return (
    <div className="sp-list-state" data-state="error">
      <Callout
        tone="danger"
        title={q.error.title}
        actions={
          q.error.retry ? (
            <Button size="sm" icon="refresh" onClick={() => q.error.retry?.()}>
              Retry
            </Button>
          ) : undefined
        }
      >
        {q.error.detail}
      </Callout>
    </div>
  );
}

function ListLoading(q: { plain?: boolean }): ReactNode {
  return (
    <div className={cx('sp-list sp-list-state', { 'sp-list--plain': !!q.plain })} data-state="loading" aria-busy="true" aria-label="Loading">
      {SKELETON_ROWS.map((k) => (
        <div key={k} className="sp-list__row sp-list__row--skeleton" aria-hidden="true">
          <span className="sp-list__lead">
            <Skeleton shape="circle" width="20px" height="20px" />
          </span>
          <div className="sp-list__text">
            <Skeleton lines={2} />
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------- the list layout ----------

interface ListLayoutProps<R> {
  eng: Engine<R>;
  part: string;
  label?: string;
  plain?: boolean;
  height?: string;
  draw: (row: R, key: string) => ReactNode;
}

/** The kit's list layout: Rows draws it, and so does a table on a phone. */
function ListLayout<R>(q: ListLayoutProps<R>): ReactNode {
  const range = q.eng.win.range();
  const listRef = useCallback(
    (el: HTMLDivElement | null) => {
      q.eng.setContainer(el);
      q.eng.setAnchor(el);
    },
    [q.eng.setContainer, q.eng.setAnchor],
  );
  const list = (
    <div
      className={cx('sp-list', { 'sp-list--plain': !!q.plain })}
      data-part={q.part}
      data-layout="list"
      data-virtual={q.eng.virtual ? '' : undefined}
      role="list"
      aria-label={q.label}
      tabIndex={-1}
      ref={listRef}
      onKeyDown={(e) => q.eng.keys.onKeyDown(e)}
      onFocus={(e) => q.eng.keys.onFocusIn(e)}
    >
      {range.before > 0 && <div className="sp-list__spacer" aria-hidden="true" style={{ height: `${range.before}px` }} />}
      {q.eng.shown.map((x) => {
        const k = q.eng.itemKey(x);
        if (x.it.row === undefined) {
          return (
            <div key={k} className="sp-list__group" data-group="" role="presentation">
              {x.it.group}
            </div>
          );
        }
        return q.draw(x.it.row, k.slice(2));
      })}
      {range.after > 0 && <div className="sp-list__spacer" aria-hidden="true" style={{ height: `${range.after}px` }} />}
    </div>
  );
  if (q.height) {
    return (
      <div className="sp-table-scroll" data-layout="list" style={{ height: q.height }} ref={q.eng.setBox}>
        {list}
      </div>
    );
  }
  return list;
}

// ---------- table ----------

/**
 * Whether the box a table is drawn in is too narrow for its columns, read from a probe drawn in it (the table's own
 * element changes between the table and the list, its box does not).
 */
function useNarrow(columns: number): [boolean, ReactNode, { width: number; scrolls: boolean }] {
  const [width, setWidth] = useState(0);
  const [scrolls, setScrolls] = useState(false);
  const ref = useCallback((el: HTMLSpanElement | null) => {
    const box = el?.parentElement;
    if (!box || typeof ResizeObserver === 'undefined') return;
    setScrolls(!!box.closest('.sp-table-scroll'));
    const ro = new ResizeObserver(() => setWidth(Math.round(box.getBoundingClientRect().width)));
    ro.observe(box);
    setWidth(Math.round(box.getBoundingClientRect().width));
    return () => ro.disconnect();
  }, []);
  return [tooNarrow(width, columns), <span key="probe" className="sp-table__probe" hidden ref={ref} />, { width, scrolls }];
}

export const Table = def('sparrow.table@1', (p) => {
  const rowKey = p.rowKey ?? ((r: any) => String(r?.id ?? ''));
  const [ownSort, setOwnSort] = useState<Sort | undefined>(() => (p.persist ? (root.nav.listPrefs(p.persist).sort ?? undefined) : undefined));
  const [widths, setWidths] = useState<Readonly<Record<string, number>>>(() => (p.persist ? (root.nav.listPrefs(p.persist).widths ?? {}) : {}));
  const widthsRef = useRef(widths);
  widthsRef.current = widths;

  const sort = p.sort ?? ownSort;
  const sortable = (col: Column<any>) => p.head !== false && (col.sortable ?? (p.sortable !== false && canSort(col)));
  const rows = useMemo(() => (p.onSort ? p.rows : sortRows(p.rows, p.columns, sort)), [p.onSort, p.rows, p.columns, sort]);
  const items = useMemo(() => itemsOf(rows, p.group), [rows, p.group]);
  const slots = useMemo(() => listSlots(p.columns), [p.columns]);
  const titleCol = p.columns[slots.indexOf('title')] ?? p.columns[0];
  const onPhone = usePhone();
  // A box too narrow for the columns (a side bar, a panel, a narrow editor group) draws the list too, flush with it.
  const [narrow, probe, box] = useNarrow(p.columns.length);
  const asList = (onPhone || narrow) && p.phone !== 'table';
  const virtual = p.virtual ?? items.length > VIRTUAL_FROM;

  const headRef = useRef<HTMLTableSectionElement>(null);
  const bodyRef = useRef<HTMLTableSectionElement | null>(null);

  const eng = useListEngine<any>({
    items,
    key: (r) => rowKey(r),
    text: (r) => (titleCol ? textOf(cellValue(titleCol, r)) : ''),
    virtual,
    selectable: !!p.onSelect,
    selected: p.selected,
    onSelect: (ks) => p.onSelect?.(ks),
    open: (r) => {
      if (!p.onOpen) return false;
      p.onOpen(r);
      return true;
    },
    opens: () => !!p.onOpen,
    pad: () => (asList || p.head === false ? 0 : (headRef.current?.getBoundingClientRect().height ?? 0)),
  });

  const save = (prefs: { sort?: Sort | null; widths?: Record<string, number> }) => {
    if (p.persist) root.nav.setListPrefs(p.persist, prefs);
  };
  const sortBy = (key: string) => {
    const next = nextSort(sort, key);
    save({ sort: next ?? null });
    if (p.onSort) p.onSort(next);
    else setOwnSort(next);
  };

  // Reordering: a handle per row while no sort or group is active.
  const reorderable = !!p.onReorder && !sort && !p.group;
  const [dragging, setDragging] = useState<string | undefined>(undefined);
  const draggingRef = useRef<string | undefined>(undefined);
  const [dropAt, setDropAt] = useState<{ key: string; after: boolean } | undefined>(undefined);
  const dropAtRef = useRef<{ key: string; after: boolean } | undefined>(undefined);

  const keys = p.rows.map((r) => rowKey(r));
  const moveTo = (key: string, target: string, after: boolean) => {
    const next = moveKey(keys, key, target, after);
    if (next.some((k, i) => k !== keys[i])) p.onReorder?.(next);
  };
  const endDrag = () => {
    draggingRef.current = undefined;
    dropAtRef.current = undefined;
    setDragging(undefined);
    setDropAt(undefined);
  };
  const onHandleKey = (ev: ReactKeyboardEvent<HTMLButtonElement>, key: string) => {
    if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
    ev.preventDefault();
    const i = keys.indexOf(key);
    const j = ev.key === 'ArrowUp' ? i - 1 : i + 1;
    if (j < 0 || j >= keys.length) return;
    moveTo(key, keys[j]!, ev.key === 'ArrowDown');
    // The row's node moves, which can drop focus; put it back on the handle once it has.
    setTimeout(() => bodyRef.current?.querySelector<HTMLElement>(`tr[data-key="${CSS.escape(key)}"] .sp-table__grip`)?.focus(), 0);
  };

  // Column widths: dragged (or moved with the arrow keys) on the edge of a column's title. The first resize fixes
  // every column at its drawn width, so the others stay put; the last column takes up the rest.
  const lastKey = p.columns[p.columns.length - 1]?.key;
  const resizable = (col: Column<any>) => p.resizable !== false && p.head !== false && col.resizable !== false && col.key !== lastKey && !onPhone;
  const fixed = Object.keys(widths).length > 0;
  // Widths kept from a wider window shrink so the last column keeps room; in a box of its own the table scrolls instead.
  const fixedCols = (reorderable ? 30 : 0) + (p.onSelect ? 40 : 0) + (p.menu ? 44 : 0);
  const shown = fixed && !box.scrolls ? fitWidths(widths, box.width, fixedCols) : widths;
  const widthOf = (col: Column<any>): string | undefined => {
    const w = shown[col.key];
    if (fixed && col.key === lastKey) return undefined;
    return w ? `${w}px` : col.width;
  };
  const frozen = (table: HTMLElement): Record<string, number> => {
    const kept = widthsRef.current;
    const ws = Object.keys(kept).length && !box.scrolls ? fitWidths(kept, box.width, fixedCols) : { ...kept };
    if (Object.keys(ws).length) return ws;
    table.querySelectorAll<HTMLElement>('thead th[data-col]').forEach((th) => {
      const k = th.dataset.col!;
      const w = Math.round(th.getBoundingClientRect().width);
      if (k !== lastKey && w > 0) ws[k] = w;
    });
    return ws;
  };
  const spare = (table: HTMLElement): number => {
    const last = table.querySelector<HTMLElement>(`thead th[data-col="${CSS.escape(lastKey ?? '')}"]`);
    return last ? Math.max(0, last.getBoundingClientRect().width - MIN_COLUMN) : 0;
  };
  // In a box of its own the table may grow wider and scroll; on the page a column grows only into the last one's room.
  const maxWidth = (table: HTMLElement, start: number): number | undefined => (table.closest('.sp-table-scroll') ? undefined : Math.max(start, start + spare(table)));
  const resetWidths = () => {
    widthsRef.current = {};
    setWidths({});
    save({ widths: {} });
  };
  // A column's edge is grabbed from either side: its handle ends the column's title, and the next title starts with
  // the other half (`th`), so a pointer coming from the right finds it too.
  const startResize = (ev: ReactPointerEvent<HTMLSpanElement>, col: Column<any>, th: HTMLElement = ev.currentTarget.closest('th')!) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    const handle = ev.currentTarget;
    const table = th.closest('table')!;
    const base = frozen(table);
    const start = th.getBoundingClientRect().width;
    const max = maxWidth(table, start);
    const x0 = ev.clientX;
    const rtl = getComputedStyle(table).direction === 'rtl';
    handle.setPointerCapture?.(ev.pointerId);
    handle.dataset.dragging = '';
    const move = (e: PointerEvent) => {
      const next = { ...base, [col.key]: resizeWidth(start, e.clientX - x0, { min: col.minWidth, max, rtl }) };
      widthsRef.current = next;
      setWidths(next);
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      delete handle.dataset.dragging;
      save({ widths: { ...widthsRef.current } });
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  };
  const resizeKey = (ev: ReactKeyboardEvent<HTMLSpanElement>, col: Column<any>) => {
    const th = ev.currentTarget.closest('th')!;
    const table = th.closest('table')!;
    let step = 0;
    if (ev.key === 'ArrowLeft') step = -1;
    else if (ev.key === 'ArrowRight') step = 1;
    if (getComputedStyle(table).direction === 'rtl') step = -step;
    if (step) {
      ev.preventDefault();
      const base = frozen(table);
      const start = th.getBoundingClientRect().width;
      const nextWidth = resizeWidth(start, step * (ev.shiftKey ? 64 : 16), { min: col.minWidth, max: maxWidth(table, start) });
      const next = { ...base, [col.key]: nextWidth };
      widthsRef.current = next;
      setWidths(next);
      save({ widths: { ...next } });
    } else if (ev.key === 'Enter' || ev.key === 'Delete' || ev.key === 'Backspace') {
      ev.preventDefault();
      resetWidths();
    }
  };

  const chrome = !!(p.search || p.tools || p.note);
  const extra = (reorderable ? 1 : 0) + (p.onSelect ? 1 : 0);
  const span = p.columns.length + extra + (p.menu ? 1 : 0);
  const rowIndexBase = p.head === false ? 1 : 2;

  const cellContent = (col: Column<any>, row: any): ReactNode => {
    if (col.render) return <>{col.render(row)}</>;
    if (col.spec) return <Value spec={col.spec} value={cellValue(col, row)} />;
    return textOf(cellValue(col, row));
  };

  const renderRow = (row: any, at: number): ReactNode => {
    const key = rowKey(row);
    const selected = eng.keys.isSelected(key);
    return (
      <tr
        key={`r:${key}`}
        data-key={key}
        data-row-key={key}
        aria-rowindex={at + rowIndexBase}
        aria-selected={p.onSelect ? (selected ? 'true' : 'false') : undefined}
        aria-current={p.current === key ? 'true' : undefined}
        tabIndex={eng.keys.tabIndex(key)}
        data-selected={selected ? '' : undefined}
        data-dim={p.dim?.(row) ? '' : undefined}
        data-dragging={dragging === key ? '' : undefined}
        className={cx({
          'sp-table__row--open': !!p.onOpen,
          'sp-table__row--selected': selected,
          'sp-table__row--current': p.current === key,
          'sp-table__row--dragging': dragging === key,
          'sp-table__row--drop-before': dropAt?.key === key && !dropAt.after,
          'sp-table__row--drop-after': dropAt?.key === key && dropAt.after,
        })}
        onClick={(ev) => {
          if (eng.keys.press(key, ev)) return;
          p.onOpen?.(row);
        }}
        ref={(el) => {
          if (el) itemMenu(() => p.menu?.(row) ?? [], { label: 'Row actions' })(el);
        }}
        onDragOver={(ev: ReactDragEvent<HTMLTableRowElement>) => {
          const from = draggingRef.current;
          if (!from) return;
          ev.preventDefault();
          const box = ev.currentTarget.getBoundingClientRect();
          const nextDrop = { key, after: ev.clientY > box.top + box.height / 2 };
          const cur = dropAtRef.current;
          if (cur?.key !== nextDrop.key || cur.after !== nextDrop.after) {
            dropAtRef.current = nextDrop;
            setDropAt(nextDrop);
          }
        }}
        onDrop={(ev: ReactDragEvent<HTMLTableRowElement>) => {
          ev.preventDefault();
          const from = draggingRef.current;
          const to = dropAtRef.current;
          endDrag();
          if (from && to) moveTo(from, to.key, to.after);
        }}
      >
        {reorderable && (
          <td className="sp-table__drag" onClick={(ev) => ev.stopPropagation()}>
            <button
              type="button"
              className="sp-table__grip"
              draggable
              aria-label="Move row (arrow keys)"
              data-tip="Drag to reorder"
              onKeyDown={(ev) => onHandleKey(ev, key)}
              onDragStart={(ev) => {
                draggingRef.current = key;
                setDragging(key);
                if (ev.dataTransfer) {
                  ev.dataTransfer.effectAllowed = 'move';
                  ev.dataTransfer.setData('text/plain', key);
                  const tr = ev.currentTarget.closest('tr');
                  if (tr) ev.dataTransfer.setDragImage(tr, 16, 16);
                }
              }}
              onDragEnd={endDrag}
            >
              <Icon name="grip" size="sm" />
            </button>
          </td>
        )}
        {p.onSelect && (
          <td className="sp-table__check" onClick={(ev) => ev.stopPropagation()}>
            <Checkbox ariaLabel="Select row" checked={selected} onChange={() => eng.keys.toggle(key)} />
          </td>
        )}
        {p.columns.map((col) => (
          <td key={col.key} className={cx({ 'sp-table__end': col.align === 'end' })}>
            {cellContent(col, row)}
          </td>
        ))}
        {p.menu && (
          <td className="sp-actions" onClick={(ev) => ev.stopPropagation()}>
            <Menu items={p.menu(row)} label="Row actions" />
          </td>
        )}
      </tr>
    );
  };

  const setBodyRef = useCallback(
    (el: HTMLTableSectionElement | null) => {
      bodyRef.current = el;
      eng.setAnchor(el);
    },
    [eng.setAnchor],
  );

  const range = eng.win.range();

  const tableEl = (
    <table
      className="sp-table"
      data-part="table"
      data-virtual={virtual ? '' : undefined}
      data-fixed={fixed ? '' : undefined}
      aria-label={chrome ? undefined : p.label}
      aria-rowcount={p.loading ? undefined : items.length + rowIndexBase - 1}
      aria-busy={p.loading ? 'true' : undefined}
      tabIndex={-1}
      ref={eng.setContainer}
      onKeyDown={(e) => eng.keys.onKeyDown(e)}
      onFocus={(e) => eng.keys.onFocusIn(e)}
    >
      <colgroup>
        {reorderable && <col className="sp-table__col-drag" />}
        {p.onSelect && <col className="sp-table__col-check" />}
        {p.columns.map((col) => {
          const w = widthOf(col);
          return <col key={col.key} data-col={col.key} style={w ? { width: w } : undefined} />;
        })}
        {p.menu && <col className="sp-table__col-menu" />}
      </colgroup>
      <thead hidden={p.head === false} ref={headRef}>
        <tr aria-rowindex={1}>
          {reorderable && <th className="sp-table__drag" aria-label="Order" />}
          {p.onSelect && (
            <th className="sp-table__check">
              <Checkbox ariaLabel="Select all" checked={eng.keys.all()} onChange={() => eng.keys.toggleAll()} />
            </th>
          )}
          {p.columns.map((col, i) => {
            const before = i > 0 ? p.columns[i - 1] : undefined;
            return (
            <th
              key={col.key}
              data-col={col.key}
              className={cx({ 'sp-table__end': col.align === 'end' })}
              aria-sort={sort?.key === col.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
            >
              {before && resizable(before) && (
                <span
                  className="sp-table__resize sp-table__resize--start"
                  aria-hidden="true"
                  data-no-tip=""
                  onPointerDown={(ev) => startResize(ev, before, ev.currentTarget.closest('th')?.previousElementSibling as HTMLElement)}
                  onDoubleClick={(ev) => {
                    ev.stopPropagation();
                    resetWidths();
                  }}
                  onClick={(ev) => ev.stopPropagation()}
                />
              )}
              {sortable(col) ? (
                <button type="button" className="sp-table__sort" onClick={() => sortBy(col.key)}>
                  <span className="sp-table__title">{col.title}</span>
                  {sort?.key === col.key && <Icon name={sort.dir === 'asc' ? 'arrow-up' : 'arrow-down'} size="sm" />}
                </button>
              ) : (
                <span className="sp-table__title">{col.title}</span>
              )}
              {resizable(col) && (
                <span
                  className="sp-table__resize"
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={`Resize ${col.title}`}
                  aria-valuenow={widths[col.key]}
                  aria-valuemin={col.minWidth ?? MIN_COLUMN}
                  tabIndex={0}
                  data-tip="Drag to resize, double-click to reset"
                  onPointerDown={(ev) => startResize(ev, col)}
                  onKeyDown={(ev) => resizeKey(ev, col)}
                  onDoubleClick={(ev) => {
                    ev.stopPropagation();
                    resetWidths();
                  }}
                  onClick={(ev) => ev.stopPropagation()}
                />
              )}
            </th>
            );
          })}
          {p.menu && <th className="sp-actions" aria-label="Actions" />}
        </tr>
      </thead>
      <tbody ref={setBodyRef}>
        {p.loading ? (
          SKELETON_ROWS.map((k) => (
            <tr key={k} className="sp-table__skeleton" aria-hidden="true">
              <td colSpan={span}>
                <Skeleton />
              </td>
            </tr>
          ))
        ) : (
          <>
            {range.before > 0 && (
              <tr className="sp-table__spacer" aria-hidden="true">
                <td colSpan={span} style={{ height: `${range.before}px` }} />
              </tr>
            )}
            {eng.shown.map((x) => {
              if (x.it.row === undefined) {
                return (
                  <tr key={eng.itemKey(x)} className="sp-table__group" data-group="" aria-rowindex={x.i + rowIndexBase}>
                    <th colSpan={span} scope="colgroup">
                      {x.it.group}
                    </th>
                  </tr>
                );
              }
              return renderRow(x.it.row, x.i);
            })}
            {range.after > 0 && (
              <tr className="sp-table__spacer" aria-hidden="true">
                <td colSpan={span} style={{ height: `${range.after}px` }} />
              </tr>
            )}
          </>
        )}
      </tbody>
    </table>
  );

  // The list layout has no column titles: its sort is a menu over it, the same choices as pressing a title.
  const sortItems: MenuItem[] = p.columns
    .filter((c) => sortable(c) && c.title)
    .map((c) => ({
      label: c.title,
      icon: sort?.key === c.key ? (sort.dir === 'asc' ? 'arrow-up' : 'arrow-down') : undefined,
      run: () => sortBy(c.key),
    }));
  const sortCol = sort && p.columns.find((c) => c.key === sort.key);
  const sortLabel = sortCol ? `${sortCol.title}, ${sort!.dir === 'asc' ? 'ascending' : 'descending'}` : 'Own order';

  // On a phone: the kit's list layout, with each column in its slot (Column.list): the title, meta under it, the
  // end, or the leading mark.
  const colsIn = (slot: string) => p.columns.filter((_, i) => slots[i] === slot);
  const listRow = (row: any, key: string): ReactNode => {
    const title = colsIn('title')[0];
    const lead = colsIn('lead')[0];
    const end = colsIn('end')[0];
    const metas = colsIn('meta');
    return (
      <ListRow
        key={key}
        id={key}
        label={title ? cellContent(title, row) : ''}
        sub={
          metas.length > 0 ? (
            <span className="sp-table-list__sub">
              {metas.map((c) => (
                <span key={c.key} className="sp-table-list__cell" data-key={c.key}>
                  {cellContent(c, row)}
                </span>
              ))}
            </span>
          ) : undefined
        }
        lead={lead ? cellContent(lead, row) : undefined}
        end={end ? cellContent(end, row) : undefined}
        menu={p.menu?.(row)}
        dim={!!p.dim?.(row)}
        selectable={!!p.onSelect}
        selected={eng.keys.isSelected(key)}
        onSelectChange={() => eng.keys.toggle(key)}
        onOpen={p.onOpen ? () => p.onOpen!(row) : undefined}
        pos={eng.entry(key)?.pos}
        setsize={eng.count}
        tabIndex={eng.keys.tabIndex(key)}
        onPress={(e) => eng.keys.press(key, e)}
      />
    );
  };

  const rowsView = asList ? (
    p.loading ? (
      <ListLoading />
    ) : (
      <>
        {/* In a narrow box (a side bar) the sort is the pane's view options, not a line of the list's own. */}
        {sortItems.length > 0 && p.rows.length > 1 && !(narrow && !onPhone) && (
          <div className="sp-list-sort" data-slot="sort">
            <Menu icon="arrow-down-up" label="Sort" items={sortItems} />
            <span className="sp-list-sort__label">{sortLabel}</span>
          </div>
        )}
        <ListLayout eng={eng} part="table" label={chrome ? undefined : p.label} height={p.height} plain={narrow && !onPhone} draw={listRow} />
      </>
    )
  ) : p.height ? (
    <div className="sp-table-scroll" style={{ height: p.height }} ref={eng.setBox}>
      {tableEl}
    </div>
  ) : (
    tableEl
  );

  const body = p.error ? (
    <ListFailed error={p.error} />
  ) : p.loading || p.rows.length > 0 ? (
    rowsView
  ) : chrome ? (
    <div className="sp-table-box__empty">{p.empty}</div>
  ) : (
    p.empty
  );

  if (!chrome) {
    return (
      <>
        {probe}
        {body}
      </>
    );
  }
  return (
    <section className="sp-table-box" data-part="data-table" aria-label={p.label}>
      {probe}
      <div className="sp-table-box__head">
        {p.search && <SearchField value={p.search.value} onChange={p.search.onChange} label={p.search.placeholder ?? 'Search'} placeholder={p.search.placeholder} />}
        {p.tools && <div className="sp-table-box__tools">{p.tools}</div>}
      </div>
      {p.note && <div className="sp-table-box__note">{p.note}</div>}
      {body}
    </section>
  );
});

/** The kit's table under the name other kits give it. */
export const DataTable = Table;

// ---------- lists of rows ----------

export const ListRow = def('sparrow.list-row@1', (p) => {
  const name = typeof p.label === 'string' ? p.label : (p.text ?? p.id);
  const opens = !!p.onOpen && !p.disabled;
  const hasLead = !!(p.lead || p.avatar || p.icon);
  const menuRef = useRef(p.menu);
  menuRef.current = p.menu;
  const disabledRef = useRef(p.disabled);
  disabledRef.current = p.disabled;
  const nameRef = useRef(name);
  nameRef.current = name;

  const attachMenu = useCallback((el: HTMLDivElement | null) => {
    if (el) {
      itemMenu(() => (disabledRef.current ? [] : (menuRef.current ?? [])), { label: () => `Actions for ${nameRef.current}` })(el);
    }
  }, []);

  return (
    <div
      className={cx('sp-list__row', { 'sp-list__row--open': opens })}
      data-part="list-row"
      role="listitem"
      data-key={p.id}
      data-row-key={p.id}
      aria-posinset={p.pos}
      aria-setsize={p.setsize}
      aria-disabled={p.disabled ? 'true' : undefined}
      tabIndex={p.tabIndex ?? (opens ? 0 : undefined)}
      data-selected={p.selected ? '' : undefined}
      data-disabled={p.disabled ? '' : undefined}
      data-dim={p.dim ? '' : undefined}
      ref={attachMenu}
      onClick={(ev) => {
        if (p.onPress?.(ev)) return;
        if (opens) p.onOpen!();
      }}
      onKeyDown={(ev) => {
        // A row in a list leaves its keys to the list; a row alone opens on Enter.
        if (p.pos !== undefined || ev.target !== ev.currentTarget || ev.key !== 'Enter' || !opens) return;
        ev.preventDefault();
        p.onOpen!();
      }}
    >
      {p.selectable && (
        <span className="sp-list__check" onClick={(ev) => ev.stopPropagation()}>
          <Checkbox ariaLabel={`Select ${name}`} checked={!!p.selected} disabled={p.disabled} onChange={(on) => p.onSelectChange?.(!!on)} />
        </span>
      )}
      {hasLead && (
        <span className="sp-list__lead">
          {p.lead ? p.lead : p.avatar ? <Avatar name={p.avatar.name} src={p.avatar.src} size="sm" decorative /> : <Icon name={p.icon!} />}
        </span>
      )}
      {p.tone && <span className={cx('sp-dot', DOT[p.tone])} />}
      <div className="sp-list__text">
        <div className="sp-list__name">{p.label}</div>
        {p.sub && <div className="sp-list__sub">{p.sub}</div>}
      </div>
      {(p.end || (p.menu && p.menu.length > 0)) && (
        <div className="sp-list__actions" onClick={(ev) => ev.stopPropagation()}>
          {p.end}
          {p.menu && p.menu.length > 0 && <Menu items={p.menu} label={`Actions for ${name}`} />}
        </div>
      )}
    </div>
  );
});

export const Rows = def('sparrow.rows@1', (p) => {
  const items = useMemo(() => itemsOf<RowItem>(p.items, (r) => r.group ?? ''), [p.items]);
  const eng = useListEngine<RowItem>({
    items,
    key: (r) => r.id,
    text: (r) => (typeof r.label === 'string' ? r.label : (r.text ?? '')),
    virtual: p.virtual ?? p.items.length > VIRTUAL_FROM,
    selectable: !!p.onSelect,
    selected: p.selected,
    onSelect: (ks) => p.onSelect?.(ks),
    open: (r) => {
      if (!r.onOpen || r.disabled) return false;
      r.onOpen();
      return true;
    },
    opens: (r) => !!r.onOpen && !r.disabled,
  });
  const draw = (row: RowItem, key: string): ReactNode => (
    <ListRow
      key={key}
      {...row}
      selectable={!!p.onSelect}
      selected={eng.keys.isSelected(key)}
      onSelectChange={() => eng.keys.toggle(key)}
      pos={eng.entry(key)?.pos}
      setsize={eng.count}
      tabIndex={eng.keys.tabIndex(key)}
      onPress={(e) => eng.keys.press(key, e)}
    />
  );
  if (p.error) return <ListFailed error={p.error} />;
  if (p.loading) return <ListLoading plain={p.plain} />;
  if (p.items.length === 0) return p.empty ?? null;
  return <ListLayout eng={eng} part="rows" label={p.label} plain={p.plain} height={p.height} draw={draw} />;
});

/** The kit's rows under the name other kits give them. */
export const RowList = Rows;

// ---------- property list ----------

export const Props = def('sparrow.props@1', (p) => (
  <dl className={cx('sp-props', { 'sp-props--stacked': !!p.stacked })} data-part="props" aria-label={p.label}>
    {p.items.map((item, i) => (
      <div key={i} className="sp-props__item">
        <dt>{item.label}</dt>
        <dd className={cx({ 'sp-props__plain': !item.mono })}>
          <span className="sp-props__value">{item.value}</span>
          {item.copy !== undefined && (
            <IconButton icon="copy" size="sm" label={`Copy ${typeof item.label === 'string' ? item.label : ''}`.trim()} onClick={() => void copyText(item.copy!)} />
          )}
          {item.help && <span className="sp-props__help">{item.help}</span>}
        </dd>
      </div>
    ))}
  </dl>
));

/** The kit's property list under the name other kits give it. */
export const PropertyList = Props;

// ---------- filter bar ----------

export const FilterBar = def('sparrow.filter-bar@1', (p) => {
  const chosen = (key: string) => p.value[key] ?? [];
  const set = (key: string, values: string[]) => p.onChange({ ...p.value, [key]: values });
  const flip = (f: { key: string; single?: boolean }, v: string) => {
    const cur = chosen(f.key);
    if (f.single) set(f.key, cur[0] === v ? [] : [v]);
    else set(f.key, cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]);
  };
  const labelOf = (f: (typeof p.filters)[number], v: string) => f.options.find((o) => o.value === v)?.label ?? v;
  const active = p.filters.filter((f) => chosen(f.key).length > 0);
  const options = (f: (typeof p.filters)[number]) => (
    <div className="sp-filter-bar__options" role="group" aria-label={f.label}>
      {f.options.map((o) => (
        <Checkbox key={o.value} label={o.label ?? o.value} checked={chosen(f.key).includes(o.value)} disabled={o.disabled} onChange={() => flip(f, o.value)} />
      ))}
    </div>
  );
  const on = active.reduce((n, f) => n + chosen(f.key).length, 0);
  return (
    <div className={cx('sp-filter-bar', { 'sp-filter-bar--compact': !!p.compact })} data-part="filter-bar">
      <div className="sp-filter-bar__row">
        {p.search && <SearchField value={p.search.value} onChange={p.search.onChange} label={p.search.placeholder ?? 'Search'} placeholder={p.search.placeholder} />}
        {p.compact && p.filters.length > 0 && (
          // One button for every filter: its popover has a section per filter, and the chips below say what is on.
          <Popover
            title="Filters"
            trigger={(t) => (
              <button
                {...(t as ButtonHTMLAttributes<HTMLButtonElement>)}
                type="button"
                className="sp-icon-btn sp-icon-btn--sm sp-filter-bar__all"
                data-variant={on ? 'default' : 'ghost'}
                data-on={on ? '' : undefined}
                aria-label={on ? `Filters, ${on} on` : 'Filters'}
                data-tip="Filters"
              >
                <Icon name="list-filter" size="sm" />
                {on > 0 && <Count value={on} />}
              </button>
            )}
          >
            <div className="sp-filter-bar__sections">
              {p.filters.map((f) => (
                <section key={f.key} className="sp-filter-bar__section">
                  <div className="sp-filter-bar__heading">{f.label}</div>
                  {options(f)}
                </section>
              ))}
              {on > 0 && (
                <Button size="sm" variant="ghost" onClick={() => p.onChange({})}>
                  Clear all
                </Button>
              )}
            </div>
          </Popover>
        )}
        {!p.compact && p.filters.map((f) => (
          <Popover
            key={f.key}
            title={f.label}
            trigger={(t) => (
              <button
                {...(t as ButtonHTMLAttributes<HTMLButtonElement>)}
                type="button"
                className="sp-btn sp-btn--sm sp-filter-bar__pick"
                data-on={chosen(f.key).length ? '' : undefined}
              >
                <Icon name="filter" size="sm" />
                {f.label}
                {chosen(f.key).length > 0 && <Count value={chosen(f.key).length} />}
              </button>
            )}
          >
            {options(f)}
          </Popover>
        ))}
        {p.end && <div className="sp-filter-bar__end">{p.end}</div>}
      </div>
      {active.length > 0 && (
        <div className="sp-filter-bar__chips" aria-label="Filters on">
          {active.flatMap((f) =>
            chosen(f.key).map((v) => (
              <span key={`${f.key}:${v}`} className="sp-chip sp-filter-bar__chip">
                <span className="sp-filter-bar__key">{f.label}:</span> {labelOf(f, v)}
                <button type="button" className="sp-chip__remove" aria-label={`Remove ${f.label}: ${labelOf(f, v)}`} onClick={() => flip(f, v)}>
                  <Icon name="x" size="sm" />
                </button>
              </span>
            )),
          )}
          <Button size="sm" variant="ghost" onClick={() => p.onChange({})}>
            Clear all
          </Button>
        </div>
      )}
    </div>
  );
});

// ---------- selection bar ----------

export const SelectionBar = def('sparrow.selection-bar@1', (p) => {
  if (p.count <= 0) return null;
  return (
    <div className="sp-selection-bar" data-part="selection-bar">
      <Toolbar.Root className="sp-selection-bar__inner" aria-label="Selection">
        <span className="sp-selection-bar__count" aria-live="polite">
          {p.count} {p.noun ? `${p.noun(p.count)} selected` : 'selected'}
        </span>
        {ordered(p.actions).map((a) => (
          <Toolbar.Button
            key={a.label}
            type="button"
            data-slot="toolbar-button"
            className={cx('sp-btn sp-btn--sm', { 'sp-btn--danger': !!a.danger })}
            disabled={a.disabled}
            onClick={() => a.run()}
          >
            {a.icon && <Icon name={a.icon} size="sm" />}
            {a.label}
          </Toolbar.Button>
        ))}
        <Toolbar.Button
          type="button"
          data-slot="toolbar-button"
          className="sp-icon-btn sp-icon-btn--sm sp-selection-bar__clear"
          aria-label="Clear the selection"
          onClick={() => p.onClear()}
        >
          <Icon name="x" size="sm" />
        </Toolbar.Button>
      </Toolbar.Root>
    </div>
  );
});

// ---------- tree ----------

export interface TreeItemData {
  value: string;
  label: string;
  disabled?: boolean;
  children?: TreeItemData[];
}

export interface TreeLike {
  id?: string;
  value?: unknown;
  disabled?: boolean;
  children?: readonly TreeLike[];
}

function treeIdOf(item: TreeLike): string {
  if (typeof item.id === 'string') return item.id;
  if (typeof item.value === 'string') return item.value;
  return '';
}

export interface VisibleTreeRow<T extends TreeLike = TreeItemData> {
  item: T;
  index: number;
  level: number;
  posinset: number;
  setsize: number;
  parentValue: string | null;
  hasChildren: boolean;
  expanded: boolean;
}

/** Visible tree rows in pre-order given the currently expanded node ids. */
export function visibleTreeRows<T extends TreeLike>(
  items: readonly T[],
  expanded: readonly string[],
): VisibleTreeRow<T>[] {
  const open = new Set(expanded);
  const out: VisibleTreeRow<T>[] = [];
  const walk = (list: readonly T[], level: number, parentValue: string | null) => {
    list.forEach((item, idx) => {
      const id = treeIdOf(item);
      const hasChildren = item.children !== undefined;
      const isExpanded = hasChildren && open.has(id);
      const index = out.length;
      out.push({
        item,
        index,
        level,
        posinset: idx + 1,
        setsize: list.length,
        parentValue,
        hasChildren,
        expanded: isExpanded,
      });
      if (isExpanded && item.children?.length) {
        walk(item.children as readonly T[], level + 1, id);
      }
    });
  };
  walk(items, 1, null);
  return out;
}

function ancestorsOf<T extends TreeLike>(items: readonly T[], targetId: string): string[] {
  const path: string[] = [];
  const find = (list: readonly T[]): boolean => {
    for (const n of list) {
      const id = treeIdOf(n);
      if (id === targetId) return true;
      if (n.children && find(n.children as readonly T[])) {
        path.push(id);
        return true;
      }
    }
    return false;
  };
  find(items);
  return path;
}

export interface UseTreeControlOptions<T extends TreeLike> {
  items: readonly T[];
  expanded?: readonly string[];
  defaultExpanded?: readonly string[];
  selected?: string | null;
  current?: string;
  onExpandedChange?: (ids: string[]) => void;
  onSelect?: (id: string | null) => void;
  onOpen?: (id: string) => void;
  onLoad?: (id: string) => Promise<unknown>;
  onHighlight?: (id: string, index: number) => void;
}

/** Shared WAI-ARIA tree state and keyboard navigation for `Tree` and `JsonView`. */
export function useTreeControl<T extends TreeLike>(o: UseTreeControlOptions<T>) {
  const [ownExpanded, setOwnExpanded] = useState<string[]>(() => {
    if (o.defaultExpanded) return [...o.defaultExpanded];
    if (o.current) return ancestorsOf(o.items, o.current);
    return [];
  });
  const expanded = o.expanded ?? ownExpanded;
  const expandedSet = useMemo(() => new Set(expanded), [expanded]);
  const flat = useMemo(() => visibleTreeRows(o.items, expanded), [o.items, expanded]);

  const idOf = treeIdOf;

  const [activeId, setActiveId] = useState<string | undefined>(() => {
    const first = flat[0];
    return o.selected ?? o.current ?? (first ? idOf(first.item) : undefined);
  });

  useEffect(() => {
    if (!o.current || o.expanded !== undefined) return;
    const anc = ancestorsOf(o.items, o.current);
    if (anc.length === 0) return;
    setOwnExpanded((prev) => {
      const next = new Set(prev);
      let changed = false;
      for (const a of anc) {
        if (!next.has(a)) {
          next.add(a);
          changed = true;
        }
      }
      return changed ? [...next] : prev;
    });
  }, [o.current, o.items, o.expanded]);

  const [loadingIds, setLoadingIds] = useState<ReadonlySet<string>>(() => new Set());
  const loadedRef = useRef<Set<string>>(new Set());
  const treeRef = useRef<HTMLDivElement | null>(null);

  const toggleExpand = useCallback(
    (id: string, hasChildren: boolean, childrenLen: number, force?: boolean) => {
      if (!hasChildren) return;
      const isOpen = expandedSet.has(id);
      const nextOpen = force ?? !isOpen;
      if (nextOpen === isOpen) return;
      const next = nextOpen ? [...expanded, id] : expanded.filter((x) => x !== id);
      if (o.expanded === undefined) setOwnExpanded(next);
      o.onExpandedChange?.(next);
      if (nextOpen && childrenLen === 0 && o.onLoad && !loadedRef.current.has(id)) {
        loadedRef.current.add(id);
        setLoadingIds((prev) => new Set([...prev, id]));
        void o.onLoad(id).finally(() => {
          setLoadingIds((prev) => {
            const s = new Set(prev);
            s.delete(id);
            return s;
          });
        });
      }
    },
    [expanded, expandedSet, o.expanded, o.onExpandedChange, o.onLoad],
  );

  const focusRow = useCallback(
    (id: string, index: number) => {
      setActiveId(id);
      o.onHighlight?.(id, index);
      const focusEl = () => treeRef.current?.querySelector<HTMLElement>(`[data-slot="tree-item"][data-value="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
      focusEl();
      requestAnimationFrame(focusEl);
    },
    [o.onHighlight],
  );

  const onKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLElement>) => {
      if (e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey) return;
      if (flat.length === 0) return;
      const targetEl = (e.target as Element | null)?.closest<HTMLElement>('[data-slot="tree-item"]');
      const curId = targetEl?.dataset.value ?? activeId;
      let idx = flat.findIndex((r) => idOf(r.item) === curId);
      if (idx < 0) idx = 0;
      const cur = flat[idx]!;
      const curItemId = idOf(cur.item);

      switch (e.key) {
        case 'ArrowDown':
          if (idx + 1 < flat.length) {
            e.preventDefault();
            focusRow(idOf(flat[idx + 1]!.item), idx + 1);
          }
          break;
        case 'ArrowUp':
          if (idx > 0) {
            e.preventDefault();
            focusRow(idOf(flat[idx - 1]!.item), idx - 1);
          }
          break;
        case 'Home':
          e.preventDefault();
          focusRow(idOf(flat[0]!.item), 0);
          break;
        case 'End':
          e.preventDefault();
          focusRow(idOf(flat[flat.length - 1]!.item), flat.length - 1);
          break;
        case 'ArrowRight':
          if (cur.hasChildren && !cur.item.disabled) {
            e.preventDefault();
            if (!cur.expanded) toggleExpand(curItemId, true, cur.item.children?.length ?? 0, true);
            else if (cur.item.children?.length && idx + 1 < flat.length) focusRow(idOf(flat[idx + 1]!.item), idx + 1);
          }
          break;
        case 'ArrowLeft':
          if (cur.hasChildren && cur.expanded) {
            e.preventDefault();
            toggleExpand(curItemId, true, cur.item.children?.length ?? 0, false);
          } else if (cur.parentValue !== null) {
            const pIdx = flat.findIndex((r) => idOf(r.item) === cur.parentValue);
            if (pIdx >= 0) {
              e.preventDefault();
              focusRow(cur.parentValue, pIdx);
            }
          }
          break;
        case 'Enter':
          if (!cur.item.disabled) {
            e.preventDefault();
            if (o.onOpen) o.onOpen(curItemId);
            else if (cur.hasChildren) toggleExpand(curItemId, true, cur.item.children?.length ?? 0);
          }
          break;
        case ' ':
          if (!cur.item.disabled) {
            e.preventDefault();
            o.onSelect?.(curItemId);
          }
          break;
      }
    },
    [flat, activeId, focusRow, toggleExpand, o.onOpen, o.onSelect],
  );

  const effectiveActive = flat.some((r) => idOf(r.item) === activeId) ? activeId : flat[0] ? idOf(flat[0].item) : undefined;

  return {
    expanded,
    expandedSet,
    flat,
    activeId: effectiveActive,
    setActiveId,
    loadingIds,
    treeRef,
    toggleExpand,
    onKeyDown,
  };
}

// ---------- moving nodes in a tree ----------

/** Where a node goes next to another in a tree: before it, after it, or into it (last of its children). */
export type TreePlace = 'before' | 'after' | 'into';

/** A tree's parents and children by id, to work out where a moved node goes. */
export interface TreeIndex {
  parentOf: Map<string, string | null>;
  childrenOf: Map<string | null, string[]>;
}

export function treeIndex(items: readonly TreeNode[]): TreeIndex {
  const parentOf = new Map<string, string | null>();
  const childrenOf = new Map<string | null, string[]>();
  const walk = (ns: readonly TreeNode[], parent: string | null) => {
    childrenOf.set(parent, ns.map((n) => n.id));
    for (const n of ns) {
      parentOf.set(n.id, parent);
      if (n.children) walk(n.children, n.id);
    }
  };
  walk(items, null);
  return { parentOf, childrenOf };
}

/** Whether `id` is `of` or one of its descendants. */
function within(ix: TreeIndex, id: string, of: string): boolean {
  for (let at: string | null | undefined = id, n = 0; at != null && n < 10_000; at = ix.parentOf.get(at), n++) if (at === of) return true;
  return false;
}

/**
 * Where node `id` goes when it is put next to `target`, as its new parent and neighbours; undefined where it can't
 * (into itself or under itself) or where it already is.
 */
export function treeDropAt(ix: TreeIndex, id: string, target: string, place: TreePlace): TreeDrop | undefined {
  if (!ix.parentOf.has(id) || !ix.parentOf.has(target) || within(ix, target, id)) return undefined;
  const parent = place === 'into' ? target : ix.parentOf.get(target)!;
  const before = ix.childrenOf.get(parent) ?? [];
  const rest = before.filter((k) => k !== id);
  const at = place === 'into' ? rest.length : rest.indexOf(target) + (place === 'after' ? 1 : 0);
  const now = [...rest.slice(0, at), id, ...rest.slice(at)];
  if (ix.parentOf.get(id) === parent && now.length === before.length && now.every((k, i) => k === before[i])) return undefined;
  const after = rest[at - 1];
  const next = rest[at];
  return { parent, ...(after !== undefined ? { after } : {}), ...(next !== undefined ? { before: next } : {}) };
}

/** Where Alt and an arrow move a node: up or down among its siblings, in under the one above it, or out after its parent. */
export function treeNudge(ix: TreeIndex, id: string, dir: 'up' | 'down' | 'in' | 'out'): TreeDrop | undefined {
  const parent = ix.parentOf.get(id);
  if (parent === undefined) return undefined;
  const sibs = ix.childrenOf.get(parent) ?? [];
  const i = sibs.indexOf(id);
  if (dir === 'out') return parent === null ? undefined : treeDropAt(ix, id, parent, 'after');
  if (dir === 'down') return i + 1 < sibs.length ? treeDropAt(ix, id, sibs[i + 1]!, 'after') : undefined;
  return i > 0 ? treeDropAt(ix, id, sibs[i - 1]!, dir === 'up' ? 'before' : 'into') : undefined;
}

/** How far a pointer moves before a press on a node becomes a drag, in px. */
const TREE_DRAG_SLOP = 4;

export const Tree = def('sparrow.tree@1', (p) => {
  const byId = useMemo(() => {
    const m = new Map<string, TreeNode>();
    const walk = (ns: TreeNode[]) =>
      ns.forEach((n) => {
        m.set(n.id, n);
        if (n.children) walk(n.children);
      });
    walk(p.items);
    return m;
  }, [p.items]);

  const byIdRef = useRef(byId);
  byIdRef.current = byId;
  const menuFnRef = useRef(p.menu);
  menuFnRef.current = p.menu;

  // A node's actions are the tree's context menu where the node is.
  const nodeMenu = useCallback((target: Element): MenuItem[] => {
    const id = target.closest<HTMLElement>('[data-slot="tree-item"]')?.dataset.value;
    const node = id ? byIdRef.current.get(id) : undefined;
    return node && menuFnRef.current ? menuFnRef.current(node) : [];
  }, []);

  const winRef = useRef<Windowed | undefined>(undefined);

  const ctl = useTreeControl({
    items: p.items,
    expanded: p.expanded,
    selected: p.selected,
    current: p.current,
    onExpandedChange: p.onExpandedChange,
    onSelect: p.onSelect,
    onOpen: p.onOpen,
    onLoad: p.onLoad,
    onHighlight: (_id, index) => {
      if (virtual) winRef.current?.reveal(index);
    },
  });

  const virtual = p.virtual ?? ctl.flat.length > VIRTUAL_FROM;
  const win = useWindowed(() => ctl.flat.length, { size: 32, on: () => virtual });
  winRef.current = win;

  const [anchorEl, setAnchorEl] = useState<HTMLDivElement | null>(null);
  const [boxEl, setBoxEl] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!anchorEl || !virtual) return;
    const off = win.attach(boxEl ?? undefined, anchorEl);
    queueMicrotask(() => win.measure(anchorEl.querySelector('.sp-tree__row')));
    return off;
  }, [anchorEl, virtual, boxEl, win]);

  const range = win.range();
  const shown = useMemo(() => ctl.flat.slice(range.start, range.end), [ctl.flat, range.start, range.end]);

  const attachTreeRef = useCallback(
    (el: HTMLDivElement | null) => {
      ctl.treeRef.current = el;
      setAnchorEl(el);
      if (el) itemMenu(nodeMenu)(el);
    },
    [ctl.treeRef, nodeMenu],
  );

  // Arranging: a node moves with a drag (a finger by its grip) or with Alt and the arrows.
  const movable = !!p.arranging && !!p.onMove;
  const ix = useMemo(() => treeIndex(p.items), [p.items]);
  const ixRef = useRef(ix);
  ixRef.current = ix;
  const moveFns = useRef({ onMove: p.onMove, canMove: p.canMove });
  moveFns.current = { onMove: p.onMove, canMove: p.canMove };
  const refocus = useRef<string | undefined>(undefined);
  const dragOff = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => dragOff.current?.(), []);

  /** True where a node may go there, else why not ('' with no reason). */
  const verdict = (id: string, to: TreeDrop): true | string => {
    const v = moveFns.current.canMove?.(id, to);
    return v === undefined || v === true ? true : typeof v === 'string' ? v : '';
  };

  const moveNode = (id: string, to: TreeDrop) => {
    refocus.current = id;
    // What it went into opens, so it stays in view.
    if (to.parent !== null && !ctl.expandedSet.has(to.parent)) ctl.toggleExpand(to.parent, true, ixRef.current.childrenOf.get(to.parent)?.length ?? 0, true);
    moveFns.current.onMove?.(id, to);
  };

  // A moved node is drawn anew under its new parent: focus follows it there.
  useEffect(() => {
    const id = refocus.current;
    if (!id) return;
    const el = ctl.treeRef.current?.querySelector<HTMLElement>(`[data-slot="tree-item"][data-value="${CSS.escape(id)}"]`);
    if (!el) return;
    refocus.current = undefined;
    ctl.setActiveId(id);
    if (ctl.treeRef.current?.contains(document.activeElement) || document.activeElement === document.body) el.focus({ preventScroll: true });
  }, [p.items, ctl]);

  /** Where a drop at a point would go: before or after a row by the quarter it is over, else into it. */
  const dropAt = (x: number, y: number): { mark: HTMLElement; target: string; place: TreePlace } | undefined => {
    const tree = ctl.treeRef.current;
    const row = document.elementFromPoint(x, y)?.closest<HTMLElement>('.sp-tree__row');
    if (!tree || !row || !tree.contains(row)) return undefined;
    const item = row.closest<HTMLElement>('[data-slot="tree-item"]');
    const target = item?.dataset.value;
    if (!item || !target) return undefined;
    const r = row.getBoundingClientRect();
    const f = r.height ? (y - r.top) / r.height : 0.5;
    if (f < 0.25) return { mark: row, target, place: 'before' };
    if (f <= 0.75) return { mark: row, target, place: 'into' };
    // Below an open branch's row is above its first child.
    const first = item.hasAttribute('data-expanded') ? ixRef.current.childrenOf.get(target)?.[0] : undefined;
    const firstRow = first ? tree.querySelector<HTMLElement>(`[data-slot="tree-item"][data-value="${CSS.escape(first)}"] > .sp-tree__row`) : null;
    return first && firstRow ? { mark: firstRow, target: first, place: 'before' } : { mark: row, target, place: 'after' };
  };

  const startDrag = (id: string, el: HTMLElement, x0: number, y0: number) => {
    const tree = ctl.treeRef.current;
    if (!tree) return;
    let moving = false;
    let ghost: HTMLElement | undefined;
    let to: TreeDrop | undefined;
    const label = byIdRef.current.get(id)?.label ?? id;
    const clearMarks = () => {
      for (const m of Array.from(tree.querySelectorAll<HTMLElement>('[data-drop], [data-drop-refused]'))) {
        delete m.dataset.drop;
        delete m.dataset.dropRefused;
      }
    };
    const move = (e: PointerEvent) => {
      if (!moving) {
        if (Math.hypot(e.clientX - x0, e.clientY - y0) < TREE_DRAG_SLOP) return;
        moving = true;
        el.dataset.dragging = '';
        tree.dataset.dragging = '';
        ghost = document.createElement('div');
        ghost.className = 'sp-ui sp-arrange-ghost';
        ghost.setAttribute('aria-hidden', 'true');
        document.body.append(ghost);
      }
      e.preventDefault();
      clearMarks();
      const over = dropAt(e.clientX, e.clientY);
      const drop = over ? treeDropAt(ixRef.current, id, over.target, over.place) : undefined;
      const v = drop ? verdict(id, drop) : '';
      to = v === true ? drop : undefined;
      if (over && (drop || over.target !== id)) {
        over.mark.dataset.drop = over.place;
        if (v !== true) over.mark.dataset.dropRefused = '';
      }
      ghost!.style.transform = `translate(${e.clientX + 12}px, ${e.clientY + 12}px)`;
      ghost!.toggleAttribute('data-refused', !!over && v !== true);
      ghost!.textContent = typeof v === 'string' && v ? v : label;
    };
    const swallow = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
    };
    const end = (dropIt: boolean) => {
      dragOff.current = undefined;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', esc, true);
      ghost?.remove();
      clearMarks();
      delete el.dataset.dragging;
      delete tree.dataset.dragging;
      if (!moving) return;
      // The click that ends a drag is not a press on the node.
      window.addEventListener('click', swallow, { capture: true, once: true });
      window.addEventListener('pointerdown', () => window.removeEventListener('click', swallow, { capture: true }), { capture: true, once: true });
      if (dropIt && to) moveNode(id, to);
    };
    const up = () => end(true);
    const cancel = () => end(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !moving) return;
      e.preventDefault();
      e.stopPropagation();
      end(false);
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', esc, true);
    dragOff.current = () => end(false);
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!movable || e.button !== 0 || dragOff.current) return;
    const t = e.target as Element;
    const item = t.closest<HTMLElement>('[data-slot="tree-item"]');
    const id = item?.dataset.value;
    if (!item || !id || byIdRef.current.get(id)?.disabled) return;
    // A finger scrolls the tree unless it starts on a grip.
    if (e.pointerType === 'touch' && !t.closest('.sp-tree__grip')) return;
    startDrag(id, item, e.clientX, e.clientY);
  };

  const NUDGE: Record<string, 'up' | 'down' | 'in' | 'out'> = { ArrowUp: 'up', ArrowDown: 'down', ArrowRight: 'in', ArrowLeft: 'out' };
  const onKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    const dir = NUDGE[e.key];
    if (movable && dir && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      e.preventDefault();
      const id = (e.target as Element | null)?.closest<HTMLElement>('[data-slot="tree-item"]')?.dataset.value ?? ctl.activeId;
      const to = id ? treeNudge(ix, id, dir) : undefined;
      if (id && to && verdict(id, to) === true) moveNode(id, to);
      return;
    }
    ctl.onKeyDown(e);
  };

  const rowContent = (n: TreeNode, hasChildren: boolean): ReactNode => (
    <div
      className="sp-tree__row"
      onClick={(e) => {
        if (n.disabled) return;
        ctl.setActiveId(n.id);
        e.currentTarget.closest<HTMLElement>('[data-slot="tree-item"]')?.focus({ preventScroll: true });
        p.onSelect?.(n.id);
        const isCaret = !!(e.target as Element).closest('.sp-tree__caret');
        if (hasChildren) {
          if (isCaret || !p.onOpen) ctl.toggleExpand(n.id, true, n.children?.length ?? 0);
          else p.onOpen(n.id);
        } else if (!isCaret) {
          p.onOpen?.(n.id);
        }
      }}
    >
      {hasChildren ? (
        <span className="sp-tree__indicator sp-tree__caret" aria-hidden="true">
          <Icon name="chevron-right" size="sm" />
        </span>
      ) : (
        <span className="sp-tree__spacer" aria-hidden="true" />
      )}
      {movable && !n.disabled && (
        <span className="sp-tree__grip" aria-hidden="true">
          <Icon name="grip" size="sm" />
        </span>
      )}
      {n.icon && <Icon name={n.icon} size="sm" />}
      {n.tone && <span className={cx('sp-dot', DOT[n.tone])} />}
      <span className="sp-tree__label">{n.label}</span>
      {n.meta && <span className="sp-tree__meta">{n.meta}</span>}
    </div>
  );

  const renderNodes = (nodes: TreeNode[], level: number): ReactNode =>
    nodes.map((n, idx) => {
      const hasChildren = n.children !== undefined;
      const isExpanded = hasChildren && ctl.expandedSet.has(n.id);
      const isSelected = p.selected === n.id;
      const isHighlighted = ctl.activeId === n.id;
      return (
        <div
          key={n.id}
          className="sp-tree__item"
          role="treeitem"
          data-slot="tree-item"
          data-value={n.id}
          aria-level={level}
          aria-posinset={idx + 1}
          aria-setsize={nodes.length}
          aria-expanded={hasChildren ? (isExpanded ? 'true' : 'false') : undefined}
          aria-selected={isSelected ? 'true' : 'false'}
          aria-disabled={n.disabled ? 'true' : undefined}
          data-selected={isSelected ? '' : undefined}
          data-highlighted={isHighlighted ? '' : undefined}
          data-expanded={isExpanded ? '' : undefined}
          data-current={p.current === n.id ? '' : undefined}
          data-disabled={n.disabled ? '' : undefined}
          data-loading={ctl.loadingIds.has(n.id) ? '' : undefined}
          tabIndex={isHighlighted ? 0 : -1}
          style={{ '--tree-level': level } as CSSProperties}
        >
          {rowContent(n, hasChildren)}
          {n.children && n.children.length > 0 && isExpanded && (
            <div className="sp-tree__group" role="group">
              {renderNodes(n.children, level + 1)}
            </div>
          )}
        </div>
      );
    });

  const treeEl = (
    <div
      ref={attachTreeRef}
      className="sp-tree"
      role="tree"
      data-part="tree"
      data-virtual={virtual ? '' : undefined}
      data-arranging={movable ? '' : undefined}
      aria-label={p.label}
      aria-description={movable ? 'Alt with the arrow keys moves the focused item' : undefined}
      tabIndex={ctl.flat.length === 0 ? 0 : -1}
      style={virtual ? { height: `${win.offsets()[ctl.flat.length] ?? 0}px` } : undefined}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
    >
      {virtual
        ? shown.map((r) => {
            const n = r.item;
            const isSelected = p.selected === n.id;
            const isHighlighted = ctl.activeId === n.id;
            return (
              <div
                key={n.id}
                className="sp-tree__item"
                role="treeitem"
                data-slot="tree-item"
                data-value={n.id}
                aria-level={r.level}
                aria-posinset={r.posinset}
                aria-setsize={r.setsize}
                aria-expanded={r.hasChildren ? (r.expanded ? 'true' : 'false') : undefined}
                aria-selected={isSelected ? 'true' : 'false'}
                aria-disabled={n.disabled ? 'true' : undefined}
                data-selected={isSelected ? '' : undefined}
                data-highlighted={isHighlighted ? '' : undefined}
                data-expanded={r.expanded ? '' : undefined}
                data-current={p.current === n.id ? '' : undefined}
                data-disabled={n.disabled ? '' : undefined}
                data-loading={ctl.loadingIds.has(n.id) ? '' : undefined}
                tabIndex={isHighlighted ? 0 : -1}
                style={{ '--tree-level': r.level, top: `${win.offsets()[r.index] ?? 0}px` } as CSSProperties}
              >
                {rowContent(n, r.hasChildren)}
              </div>
            );
          })
        : renderNodes(p.items, 1)}
    </div>
  );

  if (p.height && virtual) {
    return (
      <div className="sp-table-scroll sp-tree-scroll" style={{ height: p.height }} ref={setBoxEl}>
        {treeEl}
      </div>
    );
  }
  return treeEl;
});
