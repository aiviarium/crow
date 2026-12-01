/// <reference lib="dom" />
// Data (spec/ui.md section 3): the table, lists of rows, property lists, the filter and selection bars and the tree.
// Lists and tables are one system (spec/ui.md 3.5): the same rows model, list layout, keys, selection, virtual
// window and states, from kit/lists.ts and kit/virtual.ts. The table sorts on any column (saved per view), resizes
// its columns, holds its head at the top, and lays itself out as the list on a phone.

import { For, Show, createEffect, createMemo, createSignal, untrack } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { Toolbar, ToolbarButton } from '@ui-sdk/solid/toolbar';
import { Tree as TreeRoot, TreeGroup, TreeItem, TreeItemIndicator, TreeItemLabel, visibleTreeRows } from '@ui-sdk/solid/tree';
import { cell } from './cell.js';
import { Checkbox, SearchField } from './controls.js';
import { def } from './def.js';
import { Button, Callout, DOT, Icon, IconButton, Menu, Value, ordered, textOf } from './kit.js';
import { MIN_COLUMN, canSort, cellValue, listSlots, nextSort, resizeWidth, rowKeys, sortRows, type RowKeys } from './lists.js';
import type { MenuItem } from './nav.js';
import { itemMenu } from './menus.js';
import { Popover } from './overlays.js';
import { phone } from './phone.js';
import { Avatar, Count, Skeleton } from './primitives.js';
import { root } from './root.js';
import type { Column, ListError, RowItem, Sort, TreeNode } from './types.js';
import { windowed, type Windowed } from './virtual.js';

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
  items: () => Item<R>[];
  key: (row: R) => string;
  text?: (row: R) => string;
  virtual: () => boolean;
  selectable: () => boolean;
  selected: () => readonly string[] | undefined;
  onSelect: (keys: string[]) => void;
  open: (row: R) => boolean;
  opens: (row: R) => boolean;
  /** The height of a sticky head over the rows. */
  pad?: () => number;
}

interface Engine<R> {
  rows: () => R[];
  virtual: () => boolean;
  /** A row's entry by key: the row, its place among the rows from 1, and its index among the drawn items. */
  entry: (key: string) => { row: R; pos: number; at: number } | undefined;
  count: () => number;
  win: Windowed;
  shown: () => { it: Item<R>; i: number }[];
  keys: RowKeys;
  itemKey: (x: { it: Item<R>; i: number }) => string;
  /** The element the rows are drawn in (the tbody, the list), and the list's own element for keys and focus. */
  setAnchor: (el: HTMLElement) => void;
  setContainer: (el: HTMLElement) => void;
  /** A scrolling box of its own, for a list or table with a height. */
  setBox: (el: HTMLElement) => void;
}

function listEngine<R>(o: EngineOptions<R>): Engine<R> {
  const rows = createMemo(() => {
    const out: R[] = [];
    for (const it of o.items()) if (it.row !== undefined) out.push(it.row);
    return out;
  });
  const keys = createMemo(() => rows().map(o.key));
  const entries = createMemo(() => {
    const m = new Map<string, { row: R; pos: number; at: number }>();
    let pos = 0;
    o.items().forEach((it, at) => {
      if (it.row !== undefined) m.set(o.key(it.row), { row: it.row, pos: ++pos, at });
    });
    return m;
  });
  const win = windowed(() => o.items().length, { on: o.virtual, isGroup: (i) => o.items()[i]?.row === undefined });
  const [anchor, setAnchor] = createSignal<HTMLElement | undefined>(undefined);
  const [box, setBox] = createSignal<HTMLElement | undefined>(undefined);
  let container: HTMLElement | undefined;
  const entry = (k: string) => entries().get(k);
  const ctl = rowKeys({
    keys,
    text: o.text ? (k) => (entry(k) ? o.text!(entry(k)!.row) : '') : undefined,
    selectable: o.selectable,
    selected: o.selected,
    onSelect: (ks) => o.onSelect(ks),
    open: (k) => (entry(k) ? o.open(entry(k)!.row) : false),
    opens: (k) => (entry(k) ? o.opens(entry(k)!.row) : false),
    reveal: (k) => {
      const e = entry(k);
      if (e && o.virtual()) win.reveal(e.at, o.pad?.() ?? 0);
    },
    rowEl: (k) => container?.querySelector<HTMLElement>(`[data-row-key="${CSS.escape(k)}"]`),
    container: () => container,
    page: () => win.page(),
  });
  const shown = createMemo(() => {
    const r = win.range();
    const its = o.items();
    const out: { it: Item<R>; i: number }[] = [];
    for (let i = r.start; i < r.end && i < its.length; i++) out.push({ it: its[i]!, i });
    return out;
  });
  createEffect(
    () => [anchor(), o.virtual(), box()] as const,
    ([a, on, b]) => {
      if (!a || !on) return;
      const off = win.attach(b, a);
      queueMicrotask(() => {
        win.measure(a.querySelector('[data-row-key]'));
        win.measure(a.querySelector('[data-group]'), true);
      });
      return off;
    },
  );
  createEffect(
    () => win.range(),
    () => ctl.keepFocus(),
  );
  return {
    rows,
    virtual: o.virtual,
    entry,
    count: () => keys().length,
    win,
    shown,
    keys: ctl,
    itemKey: (x) => (x.it.row !== undefined ? `r:${o.key(x.it.row)}` : `g:${x.i}:${x.it.group}`),
    setAnchor: (el) => setAnchor(el),
    setContainer: (el) => (container = el),
    setBox: (el) => setBox(el),
  };
}

// ---------- states: loading, failed, empty ----------

const SKELETON_ROWS = [0, 1, 2, 3, 4];

function ListFailed(q: { error: ListError }): JSX.Element {
  return (
    <div class="sp-list-state" data-state="error">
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

function ListLoading(q: { plain?: boolean }): JSX.Element {
  return (
    <div class={['sp-list sp-list-state', { 'sp-list--plain': !!q.plain }]} data-state="loading" aria-busy="true" aria-label="Loading">
      <For each={SKELETON_ROWS}>
        {() => (
          <div class="sp-list__row sp-list__row--skeleton" aria-hidden="true">
            <span class="sp-list__lead">
              <Skeleton shape="circle" width="20px" height="20px" />
            </span>
            <div class="sp-list__text">
              <Skeleton lines={2} />
            </div>
          </div>
        )}
      </For>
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
  draw: (row: () => R, key: string) => JSX.Element;
}

/** The kit's one list layout: Rows draws it, and so does a table on a phone (spec/ui.md 3.5). */
function ListLayout<R>(q: ListLayoutProps<R>): JSX.Element {
  const range = () => q.eng.win.range();
  const list = (
    <div
      class={['sp-list', { 'sp-list--plain': !!q.plain }]}
      data-part={q.part}
      data-layout="list"
      data-virtual={q.eng.virtual() ? '' : undefined}
      role="list"
      aria-label={q.label}
      tabindex="-1"
      ref={(el: HTMLElement) => {
        q.eng.setContainer(el);
        q.eng.setAnchor(el);
      }}
      onKeyDown={(e) => q.eng.keys.onKeyDown(e)}
      onFocusIn={(e) => q.eng.keys.onFocusIn(e)}
    >
      <Show when={range().before > 0}>
        <div class="sp-list__spacer" aria-hidden="true" style={{ height: `${range().before}px` }} />
      </Show>
      <For each={q.eng.shown()} keyed={q.eng.itemKey}>
        {(x) => (
          <Show
            when={x().it.row !== undefined}
            fallback={
              <div class="sp-list__group" data-group="" role="presentation">
                {x().it.group}
              </div>
            }
          >
            {q.draw(() => x().it.row!, untrack(() => q.eng.itemKey(x()).slice(2)))}
          </Show>
        )}
      </For>
      <Show when={range().after > 0}>
        <div class="sp-list__spacer" aria-hidden="true" style={{ height: `${range().after}px` }} />
      </Show>
    </div>
  );
  return (
    <Show when={q.height} fallback={list}>
      <div class="sp-table-scroll" data-layout="list" style={{ height: q.height }} ref={(el: HTMLElement) => q.eng.setBox(el)}>
        {list}
      </div>
    </Show>
  );
}

// ---------- table ----------

export const Table = def('sparrow.table@1', (p) => {
  const saved = untrack(() => (p.persist ? root.nav.listPrefs(p.persist) : {}));
  const ownSort = cell<Sort | undefined>(saved.sort ?? undefined);
  const widths = cell<Readonly<Record<string, number>>>(saved.widths ?? {});
  const sort = () => p.sort ?? ownSort.get();
  const sortable = (col: Column<any>) => p.head !== false && (col.sortable ?? (p.sortable !== false && canSort(col)));
  const rows = createMemo(() => (p.onSort ? p.rows : sortRows(p.rows, p.columns, sort())));
  const items = createMemo(() => itemsOf(rows(), p.group));
  const slots = createMemo(() => listSlots(p.columns));
  const titleCol = () => p.columns[slots().indexOf('title')] ?? p.columns[0];
  const asList = () => phone() && p.phone !== 'table';
  const virtual = () => p.virtual ?? items().length > VIRTUAL_FROM;
  let head: HTMLTableSectionElement | undefined;
  const eng = listEngine<any>({
    items,
    key: (r) => p.key(r),
    text: (r) => (titleCol() ? textOf(cellValue(titleCol()!, r)) : ''),
    virtual,
    selectable: () => !!p.onSelect,
    selected: () => p.selected,
    onSelect: (ks) => p.onSelect?.(ks),
    open: (r) => {
      if (!p.onOpen) return false;
      p.onOpen(r);
      return true;
    },
    opens: () => !!p.onOpen,
    pad: () => (asList() || p.head === false ? 0 : (head?.getBoundingClientRect().height ?? 0)),
  });
  const save = (prefs: { sort?: Sort | null; widths?: Record<string, number> }) => {
    if (p.persist) root.nav.setListPrefs(p.persist, prefs);
  };
  const sortBy = (key: string) => {
    const next = nextSort(sort(), key);
    save({ sort: next ?? null });
    if (p.onSort) p.onSort(next);
    else ownSort.set(next);
  };

  // Reordering: a handle per row while no sort or group is active. The drop target is read in the drop handler, so
  // it lives in a cell (reads are immediate) rather than a signal.
  const reorderable = () => !!p.onReorder && !sort() && !p.group;
  const dragging = cell<string | undefined>(undefined);
  const dropAt = cell<{ key: string; after: boolean } | undefined>(undefined);
  let body: HTMLTableSectionElement | undefined;
  const keys = () => p.rows.map((r) => p.key(r));
  const moveTo = (key: string, target: string, after: boolean) => {
    const next = moveKey(keys(), key, target, after);
    if (next.some((k, i) => k !== keys()[i])) p.onReorder?.(next);
  };
  const endDrag = () => {
    dragging.set(undefined);
    dropAt.set(undefined);
  };
  const onHandleKey = (ev: KeyboardEvent, key: string) => {
    if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
    ev.preventDefault();
    const ks = keys();
    const i = ks.indexOf(key);
    const j = ev.key === 'ArrowUp' ? i - 1 : i + 1;
    if (j < 0 || j >= ks.length) return;
    moveTo(key, ks[j]!, ev.key === 'ArrowDown');
    // The row's node moves, which can drop focus; put it back on the handle once it has.
    setTimeout(() => body?.querySelector<HTMLElement>(`tr[data-key="${CSS.escape(key)}"] .sp-table__grip`)?.focus(), 0);
  };

  // Column widths: dragged (or moved with the arrow keys) on the edge of a column's title. The first resize fixes
  // every column at its drawn width, so the others stay put; the last column takes up the rest.
  const lastKey = () => p.columns[p.columns.length - 1]?.key;
  const resizable = (col: Column<any>) => p.resizable !== false && p.head !== false && col.resizable !== false && col.key !== lastKey() && !phone();
  const fixed = () => Object.keys(widths.get()).length > 0;
  const widthOf = (col: Column<any>): string | undefined => {
    const w = widths.get()[col.key];
    if (fixed() && col.key === lastKey()) return undefined;
    return w ? `${w}px` : col.width;
  };
  const frozen = (table: HTMLElement): Record<string, number> => {
    const ws = { ...widths.peek() };
    if (Object.keys(ws).length) return ws;
    table.querySelectorAll<HTMLElement>('thead th[data-col]').forEach((th) => {
      const k = th.dataset.col!;
      const w = Math.round(th.getBoundingClientRect().width);
      if (k !== lastKey() && w > 0) ws[k] = w;
    });
    return ws;
  };
  const spare = (table: HTMLElement): number => {
    const last = table.querySelector<HTMLElement>(`thead th[data-col="${CSS.escape(lastKey() ?? '')}"]`);
    return last ? Math.max(0, last.getBoundingClientRect().width - MIN_COLUMN) : 0;
  };
  // In a box of its own the table may grow wider and scroll; on the page a column grows only into the last one's room.
  const maxWidth = (table: HTMLElement, start: number): number | undefined => (table.closest('.sp-table-scroll') ? undefined : Math.max(start, start + spare(table)));
  const startResize = (ev: PointerEvent, col: Column<any>) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    const handle = ev.currentTarget as HTMLElement;
    const th = handle.closest('th')!;
    const table = th.closest('table')!;
    const base = frozen(table);
    const start = th.getBoundingClientRect().width;
    const max = maxWidth(table, start);
    const x0 = ev.clientX;
    const rtl = getComputedStyle(table).direction === 'rtl';
    handle.setPointerCapture?.(ev.pointerId);
    handle.dataset.dragging = '';
    const move = (e: PointerEvent) => widths.set({ ...base, [col.key]: resizeWidth(start, e.clientX - x0, { min: col.minWidth, max, rtl }) });
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      delete handle.dataset.dragging;
      save({ widths: { ...widths.peek() } });
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  };
  const resizeKey = (ev: KeyboardEvent, col: Column<any>) => {
    const th = (ev.currentTarget as HTMLElement).closest('th')!;
    const table = th.closest('table')!;
    let step = 0;
    if (ev.key === 'ArrowLeft') step = -1;
    else if (ev.key === 'ArrowRight') step = 1;
    if (getComputedStyle(table).direction === 'rtl') step = -step;
    if (step) {
      ev.preventDefault();
      const base = frozen(table);
      const start = th.getBoundingClientRect().width;
      const next = resizeWidth(start, step * (ev.shiftKey ? 64 : 16), { min: col.minWidth, max: maxWidth(table, start) });
      widths.set({ ...base, [col.key]: next });
      save({ widths: { ...widths.peek() } });
    } else if (ev.key === 'Enter' || ev.key === 'Delete' || ev.key === 'Backspace') {
      ev.preventDefault();
      resetWidths();
    }
  };
  // The columns' own widths again, all of them: one width alone is only half of a snapshot.
  const resetWidths = () => {
    widths.set({});
    save({ widths: {} });
  };

  const chrome = () => !!(p.search || p.tools || p.note);
  const extra = () => (reorderable() ? 1 : 0) + (p.onSelect ? 1 : 0);
  const span = () => p.columns.length + extra() + (p.menu ? 1 : 0);
  const rowIndexBase = () => (p.head === false ? 1 : 2);

  const cellContent = (col: Column<any>, row: any): JSX.Element => (
    <Show when={col.render} fallback={<Show when={col.spec} fallback={textOf(cellValue(col, row))}>{(spec) => <Value spec={spec()} value={cellValue(col, row)} />}</Show>}>
      {(render) => <>{render()(row)}</>}
    </Show>
  );

  const colgroup = () => (
    <colgroup>
      <Show when={reorderable()}>
        <col class="sp-table__col-drag" />
      </Show>
      <Show when={p.onSelect}>
        <col class="sp-table__col-check" />
      </Show>
      <For each={p.columns}>{(col) => <col data-col={col.key} style={widthOf(col) ? { width: widthOf(col) } : undefined} />}</For>
      <Show when={p.menu}>
        <col class="sp-table__col-menu" />
      </Show>
    </colgroup>
  );

  const thead = () => (
    <thead hidden={p.head === false} ref={head}>
      <tr aria-rowindex={1}>
        <Show when={reorderable()}>
          <th class="sp-table__drag" aria-label="Order" />
        </Show>
        <Show when={p.onSelect}>
          <th class="sp-table__check">
            <Checkbox ariaLabel="Select all" checked={eng.keys.all()} onChange={() => eng.keys.toggleAll()} />
          </th>
        </Show>
        <For each={p.columns}>
          {(col) => (
            <th
              data-col={col.key}
              class={{ 'sp-table__end': col.align === 'end' }}
              aria-sort={sort()?.key === col.key ? (sort()!.dir === 'asc' ? 'ascending' : 'descending') : undefined}
            >
              <Show when={sortable(col)} fallback={<span class="sp-table__title">{col.title}</span>}>
                <button type="button" class="sp-table__sort" onClick={() => sortBy(col.key)}>
                  <span class="sp-table__title">{col.title}</span>
                  <Show when={sort()?.key === col.key}>
                    <Icon name={sort()!.dir === 'asc' ? 'arrow-up' : 'arrow-down'} size="sm" />
                  </Show>
                </button>
              </Show>
              <Show when={resizable(col)}>
                <span
                  class="sp-table__resize"
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={`Resize ${col.title}`}
                  aria-valuenow={widths.get()[col.key]}
                  aria-valuemin={col.minWidth ?? MIN_COLUMN}
                  tabindex="0"
                  title="Drag to resize; double-click to put the widths back"
                  onPointerDown={(ev) => startResize(ev, col)}
                  onKeyDown={(ev) => resizeKey(ev, col)}
                  onDblClick={(ev) => {
                    ev.stopPropagation();
                    resetWidths();
                  }}
                  onClick={(ev) => ev.stopPropagation()}
                />
              </Show>
            </th>
          )}
        </For>
        <Show when={p.menu}>
          <th class="sp-actions" aria-label="Actions" />
        </Show>
      </tr>
    </thead>
  );

  const rowEl = (row: () => any, at: () => number): JSX.Element => {
    const key = () => p.key(row());
    const selected = () => eng.keys.isSelected(key());
    return (
      <tr
        data-key={key()}
        data-row-key={key()}
        aria-rowindex={at() + rowIndexBase()}
        aria-selected={p.onSelect ? (selected() ? 'true' : 'false') : undefined}
        tabindex={eng.keys.tabIndex(key())}
        data-selected={selected() ? '' : undefined}
        data-dim={p.dim?.(row()) ? '' : undefined}
        data-dragging={dragging.get() === key() ? '' : undefined}
        class={{
          'sp-table__row--open': !!p.onOpen,
          'sp-table__row--selected': selected(),
          'sp-table__row--dragging': dragging.get() === key(),
          'sp-table__row--drop-before': dropAt.get()?.key === key() && !dropAt.get()!.after,
          'sp-table__row--drop-after': dropAt.get()?.key === key() && dropAt.get()!.after,
        }}
        onClick={(ev) => {
          if (eng.keys.press(key(), ev)) return;
          p.onOpen?.(row());
        }}
        ref={itemMenu(() => p.menu?.(row()) ?? [], { label: 'Row actions' })}
        onDragOver={(ev) => {
          const from = dragging.peek();
          if (!from) return;
          ev.preventDefault();
          const box = ev.currentTarget.getBoundingClientRect();
          const at_ = { key: key(), after: ev.clientY > box.top + box.height / 2 };
          const cur = dropAt.peek();
          if (cur?.key !== at_.key || cur.after !== at_.after) dropAt.set(at_);
        }}
        onDrop={(ev) => {
          ev.preventDefault();
          const from = dragging.peek();
          const to = dropAt.peek();
          endDrag();
          if (from && to) moveTo(from, to.key, to.after);
        }}
      >
        <Show when={reorderable()}>
          <td class="sp-table__drag" onClick={(ev) => ev.stopPropagation()}>
            <button
              type="button"
              class="sp-table__grip"
              draggable="true"
              aria-label="Move row (arrow keys)"
              title="Drag to reorder"
              onKeyDown={(ev) => onHandleKey(ev, key())}
              onDragStart={(ev) => {
                dragging.set(key());
                if (ev.dataTransfer) {
                  ev.dataTransfer.effectAllowed = 'move';
                  ev.dataTransfer.setData('text/plain', key());
                  const tr = ev.currentTarget.closest('tr');
                  if (tr) ev.dataTransfer.setDragImage(tr, 16, 16);
                }
              }}
              onDragEnd={endDrag}
            >
              <Icon name="grip" size="sm" />
            </button>
          </td>
        </Show>
        <Show when={p.onSelect}>
          <td class="sp-table__check" onClick={(ev) => ev.stopPropagation()}>
            <Checkbox ariaLabel="Select row" checked={selected()} onChange={() => eng.keys.toggle(key())} />
          </td>
        </Show>
        <For each={p.columns}>{(col) => <td class={{ 'sp-table__end': col.align === 'end' }}>{cellContent(col, row())}</td>}</For>
        <Show when={p.menu}>
          {(menu) => (
            <td class="sp-actions" onClick={(ev) => ev.stopPropagation()}>
              <Menu items={menu()(row())} label="Row actions" />
            </td>
          )}
        </Show>
      </tr>
    );
  };

  const skeletonRows = () => (
    <For each={SKELETON_ROWS}>
      {() => (
        <tr class="sp-table__skeleton" aria-hidden="true">
          <td colspan={span()}>
            <Skeleton />
          </td>
        </tr>
      )}
    </For>
  );

  const table = () => (
    <table
      class="sp-table"
      data-part="table"
      data-virtual={virtual() ? '' : undefined}
      data-fixed={fixed() ? '' : undefined}
      aria-label={chrome() ? undefined : p.label}
      aria-rowcount={p.loading ? undefined : items().length + rowIndexBase() - 1}
      aria-busy={p.loading ? 'true' : undefined}
      tabindex="-1"
      ref={(el: HTMLElement) => eng.setContainer(el)}
      onKeyDown={(e) => eng.keys.onKeyDown(e)}
      onFocusIn={(e) => eng.keys.onFocusIn(e)}
    >
      {colgroup()}
      {thead()}
      <tbody
        ref={(el: HTMLTableSectionElement) => {
          body = el;
          eng.setAnchor(el);
        }}
      >
        <Show when={!p.loading} fallback={skeletonRows()}>
          <Show when={eng.win.range().before > 0}>
            <tr class="sp-table__spacer" aria-hidden="true">
              <td colspan={span()} style={{ height: `${eng.win.range().before}px` }} />
            </tr>
          </Show>
          <For each={eng.shown()} keyed={eng.itemKey}>
            {(x) => (
              <Show
                when={x().it.row !== undefined}
                fallback={
                  <tr class="sp-table__group" data-group="" aria-rowindex={x().i + rowIndexBase()}>
                    <th colspan={span()} scope="colgroup">
                      {x().it.group}
                    </th>
                  </tr>
                }
              >
                {rowEl(
                  () => x().it.row,
                  () => x().i,
                )}
              </Show>
            )}
          </For>
          <Show when={eng.win.range().after > 0}>
            <tr class="sp-table__spacer" aria-hidden="true">
              <td colspan={span()} style={{ height: `${eng.win.range().after}px` }} />
            </tr>
          </Show>
        </Show>
      </tbody>
    </table>
  );

  // The list layout has no column titles: its sort is a menu over it, the same choices as pressing a title.
  const sortItems = (): MenuItem[] =>
    p.columns
      .filter((c) => sortable(c) && c.title)
      .map((c) => ({
        label: c.title,
        icon: sort()?.key === c.key ? (sort()!.dir === 'asc' ? 'arrow-up' : 'arrow-down') : undefined,
        run: () => sortBy(c.key),
      }));
  const sortLabel = () => {
    const s = sort();
    const col = s && p.columns.find((c) => c.key === s.key);
    return col ? `${col.title}, ${s!.dir === 'asc' ? 'ascending' : 'descending'}` : 'Own order';
  };

  // On a phone: the kit's list layout, with each column in its slot (Column.list): the title, meta under it, the
  // end, or the leading mark.
  const colsIn = (slot: string) => p.columns.filter((_, i) => slots()[i] === slot);
  const listRow = (row: () => any, key: string): JSX.Element => {
    const title = () => colsIn('title')[0];
    const lead = () => colsIn('lead')[0];
    const end = () => colsIn('end')[0];
    const metas = () => colsIn('meta');
    return (
      <ListRow
        id={key}
        label={title() ? cellContent(title()!, row()) : ''}
        sub={
          metas().length ? (
            <span class="sp-table-list__sub">
              <For each={metas()}>
                {(c) => (
                  <span class="sp-table-list__cell" data-key={c.key}>
                    {cellContent(c, row())}
                  </span>
                )}
              </For>
            </span>
          ) : undefined
        }
        lead={lead() ? cellContent(lead()!, row()) : undefined}
        end={end() ? cellContent(end()!, row()) : undefined}
        menu={p.menu?.(row())}
        dim={!!p.dim?.(row())}
        selectable={!!p.onSelect}
        selected={eng.keys.isSelected(key)}
        onSelectChange={() => eng.keys.toggle(key)}
        onOpen={p.onOpen ? () => p.onOpen!(row()) : undefined}
        pos={eng.entry(key)?.pos}
        setsize={eng.count()}
        tabIndex={eng.keys.tabIndex(key)}
        onPress={(e) => eng.keys.press(key, e)}
      />
    );
  };

  const rowsView = () => (
    <Show when={asList()} fallback={<Show when={p.height} fallback={table()}>
      <div class="sp-table-scroll" style={{ height: p.height }} ref={(el: HTMLElement) => eng.setBox(el)}>
        {table()}
      </div>
    </Show>}>
      <Show when={!p.loading} fallback={<ListLoading />}>
        <Show when={sortItems().length && p.rows.length > 1}>
          <div class="sp-list-sort" data-slot="sort">
            <Menu icon="arrow-down-up" label="Sort" items={sortItems()} />
            <span class="sp-list-sort__label">{sortLabel()}</span>
          </div>
        </Show>
        <ListLayout eng={eng} part="table" label={chrome() ? undefined : p.label} height={p.height} draw={listRow} />
      </Show>
    </Show>
  );

  const body_ = () => (
    <Show when={!p.error} fallback={<ListFailed error={p.error!} />}>
      <Show when={p.loading || p.rows.length > 0} fallback={<Show when={chrome()} fallback={p.empty}><div class="sp-table-box__empty">{p.empty}</div></Show>}>
        {rowsView()}
      </Show>
    </Show>
  );

  return (
    <Show when={chrome()} fallback={body_()}>
      <section class="sp-table-box" data-part="data-table" aria-label={p.label}>
        <div class="sp-table-box__head">
          <Show when={p.search}>
            {(s) => <SearchField value={s().value} onChange={s().onChange} label={s().placeholder ?? 'Search'} placeholder={s().placeholder} />}
          </Show>
          <Show when={p.tools}>
            <div class="sp-table-box__tools">{p.tools}</div>
          </Show>
        </div>
        <Show when={p.note}>
          <div class="sp-table-box__note">{p.note}</div>
        </Show>
        {body_()}
      </section>
    </Show>
  );
});

/** The kit's table under the name other kits give it. */
export const DataTable = Table;

// ---------- lists of rows ----------

export const ListRow = def('sparrow.list-row@1', (p) => {
  const name = () => (typeof p.label === 'string' ? p.label : (p.text ?? p.id));
  const opens = () => !!p.onOpen && !p.disabled;
  const hasLead = () => !!(p.lead || p.avatar || p.icon);
  return (
    <div
      class={['sp-list__row', { 'sp-list__row--open': opens() }]}
      data-part="list-row"
      role="listitem"
      data-key={p.id}
      data-row-key={p.id}
      aria-posinset={p.pos}
      aria-setsize={p.setsize}
      aria-disabled={p.disabled ? 'true' : undefined}
      tabindex={p.tabIndex ?? (opens() ? 0 : undefined)}
      data-selected={p.selected ? '' : undefined}
      data-disabled={p.disabled ? '' : undefined}
      data-dim={p.dim ? '' : undefined}
      ref={itemMenu(() => (p.disabled ? [] : (p.menu ?? [])), { label: `Actions for ${name()}` })}
      onClick={(ev) => {
        if (p.onPress?.(ev)) return;
        if (opens()) p.onOpen!();
      }}
      onKeyDown={(ev) => {
        // A row in a list leaves its keys to the list; a row alone opens on Enter.
        if (p.pos !== undefined || ev.target !== ev.currentTarget || ev.key !== 'Enter' || !opens()) return;
        ev.preventDefault();
        p.onOpen!();
      }}
    >
      <Show when={p.selectable}>
        <span class="sp-list__check" onClick={(ev) => ev.stopPropagation()}>
          <Checkbox ariaLabel={`Select ${name()}`} checked={!!p.selected} disabled={p.disabled} onChange={(on) => p.onSelectChange?.(!!on)} />
        </span>
      </Show>
      <Show when={hasLead()}>
        <span class="sp-list__lead">
          <Show when={p.lead} fallback={<Show when={p.avatar} fallback={<Icon name={p.icon!} />}>{(a) => <Avatar name={a().name} src={a().src} size="sm" decorative />}</Show>}>
            {p.lead}
          </Show>
        </span>
      </Show>
      <Show when={p.tone}>{(t) => <span class={['sp-dot', DOT[t()]]} />}</Show>
      <div class="sp-list__text">
        <div class="sp-list__name">{p.label}</div>
        <Show when={p.sub}>
          <div class="sp-list__sub">{p.sub}</div>
        </Show>
      </div>
      <Show when={p.end || p.menu?.length}>
        <div class="sp-list__actions" onClick={(ev) => ev.stopPropagation()}>
          {p.end}
          <Show when={p.menu?.length}>
            <Menu items={p.menu!} label={`Actions for ${name()}`} />
          </Show>
        </div>
      </Show>
    </div>
  );
});

export const Rows = def('sparrow.rows@1', (p) => {
  const items = createMemo(() => itemsOf<RowItem>(p.items, (r) => r.group ?? ''));
  const eng = listEngine<RowItem>({
    items,
    key: (r) => r.id,
    text: (r) => (typeof r.label === 'string' ? r.label : (r.text ?? '')),
    virtual: () => p.virtual ?? p.items.length > VIRTUAL_FROM,
    selectable: () => !!p.onSelect,
    selected: () => p.selected,
    onSelect: (ks) => p.onSelect?.(ks),
    open: (r) => {
      if (!r.onOpen || r.disabled) return false;
      r.onOpen();
      return true;
    },
    opens: (r) => !!r.onOpen && !r.disabled,
  });
  const draw = (row: () => RowItem, key: string): JSX.Element => (
    <ListRow
      {...row()}
      selectable={!!p.onSelect}
      selected={eng.keys.isSelected(key)}
      onSelectChange={() => eng.keys.toggle(key)}
      pos={eng.entry(key)?.pos}
      setsize={eng.count()}
      tabIndex={eng.keys.tabIndex(key)}
      onPress={(e) => eng.keys.press(key, e)}
    />
  );
  return (
    <Show when={!p.error} fallback={<ListFailed error={p.error!} />}>
      <Show when={!p.loading} fallback={<ListLoading plain={p.plain} />}>
        <Show when={p.items.length > 0} fallback={p.empty}>
          <ListLayout eng={eng} part="rows" label={p.label} plain={p.plain} height={p.height} draw={draw} />
        </Show>
      </Show>
    </Show>
  );
});

/** The kit's rows under the name other kits give them. */
export const RowList = Rows;

// ---------- property list ----------

export const Props = def('sparrow.props@1', (p) => (
  <dl class={['sp-props', { 'sp-props--stacked': !!p.stacked }]} data-part="props" aria-label={p.label}>
    <For each={p.items}>
      {(item) => (
        <div class="sp-props__item">
          <dt>{item.label}</dt>
          <dd class={{ 'sp-props__plain': !item.mono }}>
            <span class="sp-props__value">{item.value}</span>
            <Show when={item.copy !== undefined}>
              <IconButton icon="copy" size="sm" label={`Copy ${typeof item.label === 'string' ? item.label : ''}`.trim()} onClick={() => void copyText(item.copy!)} />
            </Show>
            <Show when={item.help}>
              <span class="sp-props__help">{item.help}</span>
            </Show>
          </dd>
        </div>
      )}
    </For>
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
  const active = () => p.filters.filter((f) => chosen(f.key).length > 0);
  return (
    <div class="sp-filter-bar" data-part="filter-bar">
      <div class="sp-filter-bar__row">
        <Show when={p.search}>{(s) => <SearchField value={s().value} onChange={s().onChange} label={s().placeholder ?? 'Search'} placeholder={s().placeholder} />}</Show>
        <For each={p.filters}>
          {(f) => (
            <Popover
              title={f.label}
              trigger={(t) => (
                <button {...t} type="button" class="sp-btn sp-btn--sm sp-filter-bar__pick" data-on={chosen(f.key).length ? '' : undefined}>
                  <Icon name="filter" size="sm" />
                  {f.label}
                  <Show when={chosen(f.key).length}>
                    <Count value={chosen(f.key).length} />
                  </Show>
                </button>
              )}
            >
              <div class="sp-filter-bar__options" role="group" aria-label={f.label}>
                <For each={f.options}>
                  {(o) => <Checkbox label={o.label ?? o.value} checked={chosen(f.key).includes(o.value)} disabled={o.disabled} onChange={() => flip(f, o.value)} />}
                </For>
              </div>
            </Popover>
          )}
        </For>
        <Show when={p.end}>
          <div class="sp-filter-bar__end">{p.end}</div>
        </Show>
      </div>
      <Show when={active().length}>
        <div class="sp-filter-bar__chips" aria-label="Filters on">
          <For each={active()}>
            {(f) => (
              <For each={chosen(f.key)}>
                {(v) => (
                  <span class="sp-chip sp-filter-bar__chip">
                    <span class="sp-filter-bar__key">{f.label}:</span> {labelOf(f, v)}
                    <button type="button" class="sp-chip__remove" aria-label={`Remove ${f.label}: ${labelOf(f, v)}`} onClick={() => flip(f, v)}>
                      <Icon name="x" size="sm" />
                    </button>
                  </span>
                )}
              </For>
            )}
          </For>
          <Button size="sm" variant="ghost" onClick={() => p.onChange({})}>
            Clear all
          </Button>
        </div>
      </Show>
    </div>
  );
});

// ---------- selection bar ----------

export const SelectionBar = def('sparrow.selection-bar@1', (p) => (
  <Show when={p.count > 0}>
    <div class="sp-selection-bar" data-part="selection-bar">
      <Toolbar class="sp-selection-bar__inner" aria-label="Selection">
        <span class="sp-selection-bar__count" aria-live="polite">
          {p.count} {p.noun ? `${p.noun(p.count)} selected` : 'selected'}
        </span>
        <For each={ordered(p.actions)}>
          {(a) => (
            <ToolbarButton
              class={['sp-btn sp-btn--sm', { 'sp-btn--danger': !!a.danger }]}
              disabled={a.disabled}
              onClick={() => a.run()}
            >
              <Show when={a.icon}>{(n) => <Icon name={n()} size="sm" />}</Show>
              {a.label}
            </ToolbarButton>
          )}
        </For>
        <ToolbarButton class="sp-icon-btn sp-icon-btn--sm sp-selection-bar__clear" aria-label="Clear the selection" onClick={() => p.onClear()}>
          <Icon name="x" size="sm" />
        </ToolbarButton>
      </Toolbar>
    </div>
  </Show>
));

// ---------- tree ----------

type TreeData = { value: string; label: string; disabled?: boolean; children?: TreeData[] };

export const Tree = def('sparrow.tree@1', (p) => {
  const byId = createMemo(() => {
    const m = new Map<string, TreeNode>();
    const walk = (ns: TreeNode[]) => ns.forEach((n) => (m.set(n.id, n), n.children && walk(n.children)));
    walk(p.items);
    return m;
  });
  // A node's actions are the tree's context menu where the node is (spec/ui.md 3.4).
  const nodeMenu = (target: Element): MenuItem[] => {
    const id = target.closest<HTMLElement>('[data-slot="tree-item"]')?.dataset.value;
    const node = id ? byId().get(id) : undefined;
    return node && p.menu ? p.menu(node) : [];
  };
  const rowContent = (n: TreeNode): JSX.Element => (
    <TreeItemLabel class="sp-tree__row">
      <Show when={n.children !== undefined} fallback={<span class="sp-tree__spacer" />}>
        <TreeItemIndicator class="sp-tree__indicator">
          <Icon name="chevron-right" size="sm" />
        </TreeItemIndicator>
      </Show>
      <Show when={n.icon}>{(i) => <Icon name={i()} size="sm" />}</Show>
      <Show when={n.tone}>{(t) => <span class={['sp-dot', DOT[t()]]} />}</Show>
      <span class="sp-tree__label">{n.label}</span>
      <Show when={n.meta}>
        <span class="sp-tree__meta">{n.meta}</span>
      </Show>
    </TreeItemLabel>
  );
  function Nodes(q: { nodes: TreeNode[] }): JSX.Element {
    return (
      <For each={q.nodes}>
        {(n) => (
          <TreeItem class="sp-tree__item" value={n.id} label={n.label} disabled={n.disabled} branch={n.children !== undefined} data-value={n.id}>
            {rowContent(n)}
            <Show when={n.children?.length}>
              <TreeGroup class="sp-tree__group">
                <Nodes nodes={n.children!} />
              </TreeGroup>
            </Show>
          </TreeItem>
        )}
      </For>
    );
  }
  const data = createMemo(() => {
    const conv = (ns: TreeNode[]): TreeData[] => ns.map((n) => ({ value: n.id, label: n.label, disabled: n.disabled, children: n.children && conv(n.children) }));
    return conv(p.items);
  });

  // A long tree draws only the open nodes in view, flat, each placed at its row (spec/ui.md 3.5). The tree needs
  // to know which branches are open to list them, so it keeps them itself while the caller does not.
  const ownOpen = cell<string[]>(untrack(() => p.expanded ?? []));
  const expanded = () => p.expanded ?? ownOpen.get();
  const flat = createMemo(() => visibleTreeRows(data() as never, expanded()));
  const virtual = () => p.virtual ?? flat().length > VIRTUAL_FROM;
  const win = windowed(() => flat().length, { size: 32, on: virtual });
  const [anchor, setAnchor] = createSignal<HTMLElement | undefined>(undefined);
  const [box, setBox] = createSignal<HTMLElement | undefined>(undefined);
  createEffect(
    () => [anchor(), virtual(), box()] as const,
    ([a, on, b]) => {
      if (!a || !on) return;
      const off = win.attach(b, a);
      queueMicrotask(() => win.measure(a.querySelector('.sp-tree__row')));
      return off;
    },
  );
  const shown = createMemo(() => {
    const r = win.range();
    return flat().slice(r.start, r.end);
  });

  const tree = () => (
    <TreeRoot
      class="sp-tree"
      data-part="tree"
      data-virtual={virtual() ? '' : undefined}
      aria-label={p.label}
      items={data() as never}
      value={p.selected === undefined ? undefined : p.selected}
      onValueChange={(v: string | null) => p.onSelect?.(v)}
      expanded={virtual() ? expanded() : p.expanded}
      onExpandedChange={(ids: string[]) => {
        ownOpen.set(ids);
        p.onExpandedChange?.(ids);
      }}
      current={p.current}
      onAction={p.onOpen ? (id: string) => p.onOpen!(id) : undefined}
      loadChildren={p.onLoad ? (id: string) => p.onLoad!(id) : undefined}
      onHighlight={(_v: string, d: { index: number }) => {
        if (virtual()) win.reveal(d.index);
      }}
      style={virtual() ? { height: `${win.offsets()[flat().length] ?? 0}px` } : undefined}
      ref={(el: HTMLElement) => {
        itemMenu(nodeMenu)(el);
        setAnchor(el);
      }}
    >
      <Show when={virtual()} fallback={<Nodes nodes={p.items} />}>
        <For each={shown()} keyed={(r: { item: { value: string } }) => r.item.value}>
          {(r) => {
            const node = () => byId().get(r().item.value);
            return (
              <Show when={node()}>
                {(n) => (
                  <TreeItem
                    class="sp-tree__item"
                    value={n().id}
                    label={n().label}
                    disabled={n().disabled}
                    branch={n().children !== undefined}
                    data-value={n().id}
                    style={{ top: `${win.offsets()[r().index] ?? 0}px` }}
                  >
                    {rowContent(n())}
                  </TreeItem>
                )}
              </Show>
            );
          }}
        </For>
      </Show>
    </TreeRoot>
  );
  return (
    <Show when={p.height && virtual()} fallback={tree()}>
      <div class="sp-table-scroll sp-tree-scroll" style={{ height: p.height }} ref={(el: HTMLElement) => setBox(el)}>
        {tree()}
      </div>
    </Show>
  );
});
