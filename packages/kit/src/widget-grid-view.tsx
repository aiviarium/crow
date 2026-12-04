/// <reference lib="dom" />
// sparrow.widget-grid@1: widgets on a 12-column grid. Below 640px it stacks them in reading order.

import { cx } from './common.js';
import { def } from './def.js';
import { IconButton, Menu } from './kit.js';
import { itemMenu } from './menus.js';
import type { WidgetGridProps, WidgetGridState } from './types.js';
import {
  type ComponentType,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { fitGrid, GRID_COLUMNS, type GridItem, gridCellDelta, gridReading, gridRows, moveGridItem, resizeGridItem, stepGridItem } from './widget-grid.js';

/** Below this width of its own the grid stacks its items in reading order, one to a row. */
export const WIDGET_GRID_STACK_BELOW = 640;
/** The gap between cells in px; the stylesheet draws the same. */
export const WIDGET_GRID_GAP = 12;

interface Drag<T extends GridItem> {
  id: string;
  mode: 'move' | 'resize';
  px: number;
  py: number;
  start: T[];
  from: T;
  cell: number;
  /** A row's drawn height, which grows by half an item's tools while they show. */
  row: number;
}

/** What a press on never drags: controls, and the menus and popovers an item opens. */
const NO_DRAG = 'button, a, input, select, textarea, [data-no-drag], [role=menu], [role=menuitem], [role=dialog], [role=listbox], [role=option]';

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

function WidgetGridImpl(props: WidgetGridProps<GridItem>): ReactNode {
  const { items, editing, rowHeight, empty, fit, stacked: stackedProp, label, itemLabel, menu, onChange, children, className, ...rest } = props;

  const [draft, setDraft] = useState<GridItem[] | null>(null);
  const [drag, setDrag] = useState<{ id: string; mode: 'move' | 'resize' } | null>(null);
  const [narrow, setNarrow] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef<Drag<GridItem> | null>(null);
  const draftRef = useRef<GridItem[] | null>(null);
  draftRef.current = draft;
  // The context menu reads these when it opens, after the render that registered it.
  const live = useRef({ items, editing, menu });
  live.current = { items, editing, menu };

  const gap = WIDGET_GRID_GAP;
  const shown = draft ?? items;
  const byId = useMemo(() => new Map(shown.map((i) => [i.id, i])), [shown]);
  const order = useMemo(() => new Map(gridReading(shown).map((i, n) => [i.id, n])), [shown]);
  const ids = useMemo(() => items.map((i) => i.id), [items]);
  const row = rowHeight ?? 80;
  const stacked = stackedProp ?? narrow;
  /** Dragged and resized on the grid. */
  const editable = !!editing && !stacked;
  /** Stacked while editing: reordered by keys and buttons. */
  const reordering = !!editing && stacked;

  // Outside editing: the stored layout drawn compacted, each item as tall as its content.
  const hiddenIds = useMemo(() => new Set(editing ? [] : (empty ?? [])), [editing, empty]);
  const [natural, setNatural] = useState<Record<string, number>>({});
  const naturalRef = useRef(natural);
  naturalRef.current = natural;

  const layout = useMemo(
    () =>
      editable
        ? null
        : fitGrid(shown, {
            row,
            gap,
            hidden: hiddenIds,
            natural: fit === false && !reordering ? undefined : (id) => natural[id],
            grow: reordering,
            stacked,
          }),
    [editable, shown, row, hiddenIds, fit, reordering, natural, stacked],
  );

  const measureRef = useRef<(els: Iterable<HTMLElement>) => void>(() => {});
  measureRef.current = (els: Iterable<HTMLElement>) => {
    if ((fit === false && !reordering) || editable) return;
    const list = [...els].filter((el) => el.isConnected && !el.hasAttribute('data-hidden'));
    if (!list.length) return;
    for (const el of list) el.setAttribute('data-measure', '');
    const read = list.map((el) => [el.dataset.widgetId!, el.offsetHeight] as const);
    for (const el of list) el.removeAttribute('data-measure');
    const prev = naturalRef.current;
    if (read.some(([id, h]) => prev[id] !== h)) setNatural({ ...prev, ...Object.fromEntries(read) });
  };

  const itemEls = useCallback(() => (rootRef.current ? Array.from(rootRef.current.querySelectorAll<HTMLElement>(':scope > [data-part=widget-grid-item]')) : []), []);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const stops: Array<() => void> = [];
    const sense = () => setNarrow(el.clientWidth > 0 && el.clientWidth < WIDGET_GRID_STACK_BELOW);
    if (typeof ResizeObserver !== 'undefined') {
      let width = el.clientWidth;
      const watch = new ResizeObserver(() => {
        sense();
        // Text wraps differently at another width.
        if (el.clientWidth !== width) {
          width = el.clientWidth;
          measureRef.current(itemEls());
        }
      });
      watch.observe(el);
      stops.push(() => watch.disconnect());
    }
    sense();
    // Content that changes (rows arriving, a list emptying) is measured again before it is painted.
    if (typeof MutationObserver !== 'undefined') {
      const changes = new MutationObserver((records) => {
        const dirty = new Set<HTMLElement>();
        for (const r of records) {
          // The grid's own writes (an item's place, measuring, hiding) are not content changes.
          if (r.type === 'attributes' && (r.target === el || (r.target as Element).parentElement === el)) continue;
          const node = r.target.nodeType === 1 ? (r.target as Element) : r.target.parentElement;
          const item = node?.closest<HTMLElement>('[data-part=widget-grid-item]');
          if (item && item.parentElement === el) dirty.add(item);
        }
        measureRef.current(dirty);
      });
      changes.observe(el, { childList: true, characterData: true, attributes: true, subtree: true });
      stops.push(() => changes.disconnect());
    }
    document.fonts?.ready.then(() => measureRef.current(itemEls())).catch(() => {});
    return () => {
      for (const stop of stops) stop();
    };
  }, [itemEls]);

  // Leaving edit mode, items mounting or being revealed, a size changed: measure what is drawn now.
  // biome-ignore lint/correctness/useExhaustiveDependencies: shown, hiddenIds and stacked are what change the drawn items; the effect reads them from the DOM, so they are its triggers rather than its inputs
  useLayoutEffect(() => {
    if (editable || (fit === false && !reordering)) return;
    const els = itemEls();
    queueMicrotask(() => measureRef.current(els));
  }, [editable, fit, reordering, shown, hiddenIds, stacked, itemEls]);

  const begin = (e: ReactPointerEvent<HTMLElement>, id: string, mode: 'move' | 'resize') => {
    const root = rootRef.current;
    if (!editable || e.button !== 0 || !root) return;
    // An item's menus and popovers may draw inside it (top layer) or in a portal React still bubbles events from.
    if (!(e.currentTarget as Node).contains(e.target as Node)) return;
    if (mode === 'move' && (e.target as Element).closest(NO_DRAG)) return;
    const from = byId.get(id);
    if (!from) return;
    activeRef.current = {
      id,
      mode,
      px: e.clientX,
      py: e.clientY,
      start: items,
      from,
      cell: (root.clientWidth - gap * (GRID_COLUMNS - 1)) / GRID_COLUMNS,
      row: Number.parseFloat(getComputedStyle(root).gridAutoRows) || row,
    };
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    setDrag({ id, mode });
    e.preventDefault();
    e.stopPropagation();
  };

  const track = (e: ReactPointerEvent<HTMLElement>) => {
    const d = activeRef.current;
    if (!d) return;
    const dx = gridCellDelta(e.clientX - d.px, d.cell, gap);
    const dy = gridCellDelta(e.clientY - d.py, d.row, gap);
    const next = d.mode === 'move' ? moveGridItem(d.start, d.id, d.from.x + dx, d.from.y + dy) : resizeGridItem(d.start, d.id, d.from.w + dx, d.from.h + dy);
    const prev = draftRef.current ?? d.start;
    if (next.some((n, i) => n.x !== prev[i]!.x || n.y !== prev[i]!.y || n.w !== prev[i]!.w || n.h !== prev[i]!.h)) setDraft(next);
  };

  const finish = (e: ReactPointerEvent<HTMLElement>, commit: boolean) => {
    const d = activeRef.current;
    if (!d) return;
    activeRef.current = null;
    const result = draftRef.current;
    setDraft(null);
    setDrag(null);
    (e.currentTarget as Element).releasePointerCapture?.(e.pointerId);
    if (commit && result) onChange?.(result);
  };

  const step = (id: string, by: -1 | 1) => {
    const next = stepGridItem(items, id, by);
    if (next.some((n, i) => n.x !== items[i]!.x || n.y !== items[i]!.y)) onChange?.(next);
  };

  const key = (e: ReactKeyboardEvent<HTMLElement>, id: string) => {
    if (!editing || e.target !== e.currentTarget) return;
    const arrow = ARROWS[e.key];
    const item = byId.get(id);
    if (!arrow || !item) return;
    if (reordering) {
      // Stacked, only the order shows: up and down step through it.
      if (arrow[1] === 0) return;
      e.preventDefault();
      step(id, arrow[1] as -1 | 1);
      return;
    }
    e.preventDefault();
    const next = e.shiftKey ? resizeGridItem(items, id, item.w + arrow[0], item.h + arrow[1]) : moveGridItem(items, id, item.x + arrow[0], item.y + arrow[1]);
    onChange?.(next);
  };

  return (
    <div
      ref={rootRef}
      data-part="widget-grid"
      data-editing={editing ? '' : undefined}
      data-stacked={stacked ? '' : undefined}
      data-tools={editable && menu ? '' : undefined}
      data-fit={layout ? '' : undefined}
      role="list"
      aria-label={label}
      className={cx('sp-wgrid', className)}
      style={
        {
          '--sp-wg-cols': GRID_COLUMNS,
          '--sp-wg-row': `${row}px`,
          '--sp-wg-rows': gridRows(shown),
          '--sp-wg-height': layout ? `${layout.height}px` : undefined,
        } as CSSProperties
      }
      {...rest}
    >
      {ids.map((id) => {
        const item = byId.get(id)!;
        const state: WidgetGridState = drag?.id === id ? (drag.mode === 'move' ? 'moving' : 'resizing') : 'idle';
        const box = layout?.boxes.get(id);
        const name = itemLabel?.(item) ?? id;
        const at = order.get(id) ?? 0;
        const tools = reordering || (!!editing && !!menu);
        return (
          <div
            key={id}
            role="listitem"
            data-part="widget-grid-item"
            data-widget-id={id}
            data-grid={`${item.x},${item.y},${item.w},${item.h}`}
            data-state={state}
            data-hidden={layout && !box ? '' : undefined}
            data-tools={tools ? '' : undefined}
            ref={itemMenu(
              () => {
                const l = live.current;
                const it = l.editing && l.menu ? l.items.find((i) => i.id === id) : undefined;
                return it ? l.menu!(it) : [];
              },
              { label: () => `${itemLabel?.(live.current.items.find((i) => i.id === id) ?? item) ?? id} actions` },
            )}
            tabIndex={editing ? 0 : undefined}
            aria-label={editing ? name : undefined}
            className="sp-wgrid__item"
            style={
              {
                '--sp-wg-x': item.x,
                '--sp-wg-y': item.y,
                '--sp-wg-w': item.w,
                '--sp-wg-h': item.h,
                '--sp-wg-fx': box?.x,
                '--sp-wg-fw': box?.w,
                '--sp-wg-top': box ? `${box.top}px` : undefined,
                '--sp-wg-fit-h': box ? `${box.height}px` : undefined,
              } as CSSProperties
            }
            onPointerDown={(e) => begin(e, id, 'move')}
            onPointerMove={track}
            onPointerUp={(e) => finish(e, true)}
            onPointerCancel={(e) => finish(e, false)}
            onKeyDown={(e) => key(e, id)}
          >
            {children(item, state)}
            {editing ? <div className="sp-wgrid__veil" aria-hidden="true" /> : null}
            {editable ? (
              <div className="sp-wgrid__resize" data-part="widget-grid-resize" aria-hidden="true" onPointerDown={(e) => begin(e, id, 'resize')} />
            ) : null}
            {tools ? (
              <div className="sp-wgrid__tools" data-part="widget-grid-tools" data-no-drag="">
                {reordering ? (
                  <>
                    <IconButton icon="arrow-up" label={`Move ${name} earlier`} size="sm" disabled={at === 0} onClick={() => step(id, -1)} />
                    <IconButton icon="arrow-down" label={`Move ${name} later`} size="sm" disabled={at === items.length - 1} onClick={() => step(id, 1)} />
                  </>
                ) : null}
                {menu ? <Menu label={`${name} actions`} items={menu(item)} /> : null}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/**
 * A page of widgets on a grid: items placed by cell, dragged to arrange and resized by their corner. The layout is
 * laid out by CSS from each item's cell, so content never remounts as it moves; moving an item pushes the ones in
 * its way down and closes the gaps (grid.ts). Outside editing the grid draws the layout compacted (`fitGrid`).
 */
export const WidgetGrid = def('sparrow.widget-grid@1', WidgetGridImpl as ComponentType<WidgetGridProps>) as unknown as <T extends GridItem>(props: WidgetGridProps<T>) => ReactNode;
