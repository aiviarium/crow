/// <reference lib="dom" />
// The rows of a long list that are in view, for a list that draws only those (docs/ui.md 3.5): tables, the list
// layout, trees, logs and the immersive rows. The maths is pure (`offsetsOf`, `windowAt`, `revealDelta`); `windowed`
// ties it to a scrolling element, and `useWindowed` subscribes a React component to it.

import { useRef, useSyncExternalStore } from 'react';
import { StoreHub } from './cell.js';

export interface Window {
  /** The first row to draw and the one after the last. */
  start: number;
  end: number;
  /** The space above and below the drawn rows, in pixels. */
  before: number;
  after: number;
}

/** Where each row starts, from 0, and the total height at the end: `count + 1` numbers. */
export function offsetsOf(count: number, sizeOf: (i: number) => number): Float64Array {
  const out = new Float64Array(count + 1);
  for (let i = 0; i < count; i++) out[i + 1] = out[i]! + sizeOf(i);
  return out;
}

/** The row at height `y`: the last row that starts at or above it, within 0 and count - 1. */
export function indexAt(offsets: Float64Array, y: number): number {
  const n = offsets.length - 1;
  if (n <= 0) return 0;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (offsets[mid]! <= y) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * The rows to draw for a view from `top` that is `height` tall, in the list's own coordinates (0 is its first
 * row's top; a view above the list has a negative top), with `overscan` rows more on each side.
 */
export function windowAt(offsets: Float64Array, top: number, height: number, overscan = 8): Window {
  const n = offsets.length - 1;
  if (n <= 0) return { start: 0, end: 0, before: 0, after: 0 };
  const total = offsets[n]!;
  const from = Math.min(Math.max(0, top), total);
  const to = Math.min(Math.max(from, top + height), total);
  const start = Math.max(0, indexAt(offsets, from) - overscan);
  const end = Math.min(n, Math.max(start, indexAt(offsets, to) + 1 + overscan));
  return { start, end, before: offsets[start]!, after: total - offsets[end]! };
}

/**
 * How far to scroll so the row from `rowTop` to `rowBottom` is wholly in a view from `top`, `height` tall, whose
 * first `pad` pixels are covered (a sticky head). Negative scrolls up; 0 when it is in view already.
 */
export function revealDelta(o: { rowTop: number; rowBottom: number; top: number; height: number; pad?: number }): number {
  const pad = o.pad ?? 0;
  if (o.rowTop < o.top + pad) return o.rowTop - (o.top + pad);
  if (o.rowBottom > o.top + o.height) return Math.min(o.rowBottom - (o.top + o.height), o.rowTop - (o.top + pad));
  return 0;
}

/**
 * The nearest element that scrolls vertically, or undefined for the page. An element that may scroll but has grown
 * to hold all of its content (no height of its own) is passed over: the page scrolls it.
 */
export function scrollParent(el: Element): HTMLElement | undefined {
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (p === document.body || p === document.documentElement) return undefined;
    const y = getComputedStyle(p).overflowY;
    if ((y === 'auto' || y === 'scroll' || y === 'overlay') && p.scrollHeight > p.clientHeight) return p;
  }
  return undefined;
}

export interface Windowed {
  range: () => Window;
  /** Every row's top, from 0, and the total height. */
  offsets: () => Float64Array;
  /**
   * Gives it the scrolling element and the element the rows are drawn in. Without an `anchor`, the rows start at the
   * top of `scroller`'s content. Without a `scroller`, the nearest scrolling ancestor of `anchor` (or the page) is
   * found. Call it once the elements are in the document. Returns the disposer.
   */
  attach: (scroller: HTMLElement | undefined, anchor?: HTMLElement) => () => void;
  /** Give it a drawn row, so its height becomes the row size (a group heading's with `group`). */
  measure: (row: Element | null | undefined, group?: boolean) => void;
  /** Reads where the view is now; the scroll and resize listeners call it. */
  update: () => void;
  /** @deprecated The name `update` had before; still works. */
  onScroll: () => void;
  /** How many rows a page of the view holds, less one: what Page Up and Page Down move. */
  page: () => number;
  /** Scrolls the least that shows row `i` whole, below `pad` pixels of sticky head, and updates the range at once. */
  reveal: (i: number, pad?: number) => void;
  subscribe: (listener: () => void) => () => void;
  version: () => number;
}

export interface WindowedOptions {
  /** A row's height until one is measured. Default 36. */
  size?: number;
  /** Which rows are group headings, measured apart. */
  isGroup?: (i: number) => boolean;
  /** A group heading's height until one is measured. Default the row size. */
  groupSize?: number;
  overscan?: number;
  /** Whether to window at all; off, every row is drawn. */
  on?: () => boolean;
}

export function windowed(count: () => number, opts: WindowedOptions = {}): Windowed {
  const hub = new StoreHub();
  let top = 0;
  let height = 600;
  let size = opts.size ?? 36;
  let gsize = opts.groupSize;
  const over = opts.overscan ?? 8;
  let scroller: HTMLElement | undefined;
  let anchor: HTMLElement | undefined;
  let detach: (() => void) | undefined;

  let cachedN = -1;
  let cachedS = -1;
  let cachedG: number | undefined = -1;
  let cachedOffsets: Float64Array = new Float64Array(1);

  const offsets = () => {
    const n = count();
    const s = size;
    const g = gsize ?? s;
    if (n !== cachedN || s !== cachedS || g !== cachedG || opts.isGroup) {
      cachedN = n;
      cachedS = s;
      cachedG = g;
      const isGroup = opts.isGroup;
      cachedOffsets = offsetsOf(n, isGroup ? (i) => (isGroup(i) ? g : s) : () => s);
    }
    return cachedOffsets;
  };

  const range = (): Window => {
    const n = count();
    if (opts.on && !opts.on()) return { start: 0, end: n, before: 0, after: 0 };
    return windowAt(offsets(), top, height, over);
  };

  const update = () => {
    let changed = false;
    if (!anchor) {
      if (!scroller) return;
      if (scroller.scrollTop !== top) {
        top = scroller.scrollTop;
        changed = true;
      }
      if (scroller.clientHeight && scroller.clientHeight !== height) {
        height = scroller.clientHeight;
        changed = true;
      }
    } else {
      // What shows is where the scroller and the window overlap.
      const box = scroller?.getBoundingClientRect();
      const viewTop = Math.max(box ? box.top : 0, 0);
      const viewBottom = Math.min(box && scroller ? box.top + scroller.clientHeight : window.innerHeight, window.innerHeight);
      const nextTop = viewTop - anchor.getBoundingClientRect().top;
      if (nextTop !== top) {
        top = nextTop;
        changed = true;
      }
      if (viewBottom > viewTop) {
        const nextHeight = viewBottom - viewTop;
        if (nextHeight !== height) {
          height = nextHeight;
          changed = true;
        }
      }
    }
    if (changed) hub.notify();
  };

  return {
    range,
    offsets,
    attach(s, a) {
      detach?.();
      anchor = a;
      scroller = s ?? (a ? scrollParent(a) : undefined);
      const target: EventTarget = scroller ?? window;
      const onScroll = () => update();
      target.addEventListener('scroll', onScroll, { passive: true });
      // The page may scroll the scroller itself.
      if (scroller && a) window.addEventListener('scroll', onScroll, { passive: true });
      let ro: ResizeObserver | undefined;
      if (typeof ResizeObserver !== 'undefined') {
        ro = new ResizeObserver(onScroll);
        if (scroller) ro.observe(scroller);
        if (a) ro.observe(a);
      }
      if (!scroller) window.addEventListener('resize', onScroll);
      update();
      detach = () => {
        target.removeEventListener('scroll', onScroll);
        if (scroller && a) window.removeEventListener('scroll', onScroll);
        if (!scroller) window.removeEventListener('resize', onScroll);
        ro?.disconnect();
        detach = undefined;
      };
      return () => detach?.();
    },
    measure(row, group) {
      const h = row?.getBoundingClientRect().height;
      if (!h) return;
      if (group) {
        if (Math.abs(h - (gsize ?? 0)) > 0.5) {
          gsize = h;
          hub.notify();
        }
      } else if (Math.abs(h - size) > 0.5) {
        size = h;
        hub.notify();
      }
    },
    update,
    onScroll: update,
    page: () => Math.max(1, Math.floor(height / size) - 1),
    reveal(i, pad = 0) {
      const offs = offsets();
      if (i < 0 || i >= offs.length - 1) return;
      const el = scroller ?? document.scrollingElement;
      if (!el) return;
      const delta = revealDelta({ rowTop: offs[i]!, rowBottom: offs[i + 1]!, top, height, pad });
      if (delta) {
        if (scroller) scroller.scrollTop += delta;
        else window.scrollBy(0, delta);
      }
      update();
    },
    subscribe: hub.subscribe,
    version: hub.version,
  };
}

/** Creates and subscribes to a `Windowed` controller in a React component. */
export function useWindowed(count: number | (() => number), opts: WindowedOptions = {}): Windowed {
  const countRef = useRef(count);
  countRef.current = count;
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const winRef = useRef<Windowed | undefined>(undefined);
  if (!winRef.current) {
    winRef.current = windowed(
      () => (typeof countRef.current === 'function' ? countRef.current() : countRef.current),
      {
        size: opts.size,
        groupSize: opts.groupSize,
        overscan: opts.overscan,
        isGroup: opts.isGroup ? (i) => optsRef.current.isGroup!(i) : undefined,
        on: opts.on ? () => optsRef.current.on!() : undefined,
      },
    );
  }
  const win = winRef.current;
  useSyncExternalStore(win.subscribe, win.version, win.version);
  return win;
}
