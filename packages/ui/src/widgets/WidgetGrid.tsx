// crow.widget-grid@1: a page of widgets on a grid of 12 columns. While editing an item is dragged to move it and by
// its corner to resize it, or moved with the arrow keys (Shift resizes). Below 640px the grid stacks its items in
// reading order, one to a row; editing it there reorders them with the arrow keys or each item's Move buttons, never a
// precise drag.

import { IconButton } from "@aiviarium/sparrow-client/ui"
import type { JSX } from "@solidjs/web"
import { type Accessor, createEffect, createMemo, createSignal, For, omit, onSettled, Show } from "solid-js"
import { part } from "../part"
import { ensureCrowStyles } from "../styles"
import {
  fitGrid,
  GRID_COLUMNS,
  type GridItem,
  gridCellDelta,
  gridReading,
  gridRows,
  moveGridItem,
  resizeGridItem,
  stepGridItem,
} from "./grid"

export type WidgetGridState = "idle" | "moving" | "resizing"

export interface WidgetGridProps<T extends GridItem = GridItem>
  extends Omit<JSX.HTMLAttributes<HTMLDivElement>, "children" | "onChange"> {
  /** The layout. Items have a position and a size in cells (12 columns), and may name limits. */
  items: T[]
  /** Items can be arranged: dragged, resized by their corner, or moved with the arrow keys (Shift resizes). */
  editing?: boolean
  /** Height of a row in px. Default 80. */
  rowHeight?: number
  /** Names the grid for assistive technology. */
  label: string
  /** Names an item while editing. Default its id. */
  itemLabel?: (item: T) => string
  /**
   * Items with nothing to show. Outside editing they take no space and the items below move up; while editing they
   * keep their cell, so they can be moved and removed. The stored layout never changes for it.
   */
  empty?: readonly string[]
  /**
   * Outside editing each item is as tall as its content, never taller than its size, and the rest moves up. Default
   * true. Off, every item keeps its size (charts that should keep the height the person gave them).
   */
  fit?: boolean
  /** Stacks the items at any width, as a phone does. Default: below 640px of the grid's own width. */
  stacked?: boolean
  /** The layout after a move or a resize ended. Dragging shows the result without calling this. */
  onChange?: (items: T[]) => void
  /** An item's content. The item is an accessor: the content stays mounted while the item moves. */
  children: (item: Accessor<T>, state: Accessor<WidgetGridState>) => JSX.Element
}

/** Below this width of its own the grid stacks its items in reading order, one to a row. */
export const WIDGET_GRID_STACK_BELOW = 640
/** The gap between cells in px; widgets.css draws the same. */
export const WIDGET_GRID_GAP = 12

interface Drag<T extends GridItem> {
  id: string
  mode: "move" | "resize"
  px: number
  py: number
  start: T[]
  from: T
  cell: number
}

/** What a press on never drags: controls, and the menus and popovers an item opens. */
const NO_DRAG =
  "button, a, input, select, textarea, [data-no-drag], [role=menu], [role=menuitem], [role=dialog], [role=listbox], [role=option]"

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

function WidgetGridImpl(props: WidgetGridProps<GridItem>): JSX.Element {
  ensureCrowStyles()
  const rest = omit(
    props,
    "items",
    "editing",
    "rowHeight",
    "empty",
    "fit",
    "stacked",
    "label",
    "itemLabel",
    "onChange",
    "children",
    "class",
  )
  const [draft, setDraft] = createSignal<GridItem[] | null>(null)
  const [drag, setDrag] = createSignal<{ id: string; mode: "move" | "resize" } | null>(null)
  const [narrow, setNarrow] = createSignal(false)
  let root: HTMLDivElement | undefined
  let active: Drag<GridItem> | null = null

  const gap = WIDGET_GRID_GAP
  const shown = () => draft() ?? props.items
  const byId = createMemo(() => new Map(shown().map((i) => [i.id, i])))
  const order = createMemo(() => new Map(gridReading(shown()).map((i, n) => [i.id, n])))
  const ids = createMemo(() => props.items.map((i) => i.id))
  const row = () => props.rowHeight ?? 80
  const stacked = () => props.stacked ?? narrow()
  /** Dragged and resized on the grid. */
  const editable = () => !!props.editing && !stacked()
  /** Stacked while editing: reordered by keys and buttons. */
  const reordering = () => !!props.editing && stacked()

  // Outside editing: the stored layout drawn compacted, each item as tall as its content.
  const hiddenIds = createMemo(() => new Set(props.editing ? [] : (props.empty ?? [])))
  const [natural, setNatural] = createSignal<Record<string, number>>({})
  const layout = createMemo(() =>
    editable()
      ? null
      : fitGrid(shown(), {
          row: row(),
          gap,
          hidden: hiddenIds(),
          natural: props.fit === false && !reordering() ? undefined : (id) => natural()[id],
          grow: reordering(),
          stacked: stacked(),
        }),
  )
  /** Reads the content height of items: each takes its natural height for one layout, before the next paint. */
  const measure = (els: Iterable<HTMLElement>) => {
    if ((props.fit === false && !reordering()) || editable()) return
    const list = [...els].filter((el) => el.isConnected && !el.hasAttribute("data-hidden"))
    if (!list.length) return
    for (const el of list) el.setAttribute("data-measure", "")
    const read = list.map((el) => [el.dataset.widgetId!, el.offsetHeight] as const)
    for (const el of list) el.removeAttribute("data-measure")
    const prev = natural()
    if (read.some(([id, h]) => prev[id] !== h)) setNatural({ ...prev, ...Object.fromEntries(read) })
  }
  const itemEls = () => (root ? [...root.querySelectorAll<HTMLElement>(":scope > [data-part=widget-grid-item]")] : [])

  onSettled(() => {
    if (!root) return
    const el = root
    const stops: Array<() => void> = []
    const sense = () => setNarrow(el.clientWidth > 0 && el.clientWidth < WIDGET_GRID_STACK_BELOW)
    if (typeof ResizeObserver !== "undefined") {
      let width = el.clientWidth
      const watch = new ResizeObserver(() => {
        sense()
        // Text wraps differently at another width.
        if (el.clientWidth !== width) {
          width = el.clientWidth
          measure(itemEls())
        }
      })
      watch.observe(el)
      stops.push(() => watch.disconnect())
    }
    sense()
    // Content that changes (rows arriving, a list emptying) is measured again before it is painted.
    if (typeof MutationObserver !== "undefined") {
      const changes = new MutationObserver((records) => {
        const dirty = new Set<HTMLElement>()
        for (const r of records) {
          // The grid's own writes (an item's place, measuring, hiding) are not content changes.
          if (r.type === "attributes" && (r.target === el || (r.target as Element).parentElement === el)) continue
          const node = r.target.nodeType === 1 ? (r.target as Element) : r.target.parentElement
          const item = node?.closest<HTMLElement>("[data-part=widget-grid-item]")
          if (item && item.parentElement === el) dirty.add(item)
        }
        measure(dirty)
      })
      changes.observe(el, { childList: true, characterData: true, attributes: true, subtree: true })
      stops.push(() => changes.disconnect())
    }
    document.fonts?.ready.then(() => measure(itemEls())).catch(() => {})
    return () => {
      for (const stop of stops) stop()
    }
  })
  // Leaving edit mode, items mounting or being revealed, a size changed: measure what is drawn now.
  createEffect(
    () => {
      shown()
      hiddenIds()
      stacked()
      return { editable: editable(), fit: reordering() ? true : props.fit, list: itemEls() }
    },
    ({ editable, fit, list }) => {
      if (editable || fit === false) return
      queueMicrotask(() => measure(list))
    },
  )

  const begin = (e: PointerEvent, id: string, mode: "move" | "resize") => {
    if (!editable() || e.button !== 0 || !root) return
    // An item's menus and popovers may draw inside it (top layer) or in a portal Solid still delivers events from.
    if (!(e.currentTarget as Node).contains(e.target as Node)) return
    if (mode === "move" && (e.target as Element).closest(NO_DRAG)) return
    const from = byId().get(id)
    if (!from) return
    active = {
      id,
      mode,
      px: e.clientX,
      py: e.clientY,
      start: props.items,
      from,
      cell: (root.clientWidth - gap * (GRID_COLUMNS - 1)) / GRID_COLUMNS,
    }
    ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
    setDrag({ id, mode })
    e.preventDefault()
    e.stopPropagation()
  }

  const track = (e: PointerEvent) => {
    const d = active
    if (!d) return
    const dx = gridCellDelta(e.clientX - d.px, d.cell, gap)
    const dy = gridCellDelta(e.clientY - d.py, row(), gap)
    const next =
      d.mode === "move"
        ? moveGridItem(d.start, d.id, d.from.x + dx, d.from.y + dy)
        : resizeGridItem(d.start, d.id, d.from.w + dx, d.from.h + dy)
    const prev = draft() ?? d.start
    if (next.some((n, i) => n.x !== prev[i]!.x || n.y !== prev[i]!.y || n.w !== prev[i]!.w || n.h !== prev[i]!.h))
      setDraft(() => next)
  }

  const finish = (e: PointerEvent, commit: boolean) => {
    const d = active
    if (!d) return
    active = null
    const result = draft()
    setDraft(null)
    setDrag(null)
    ;(e.currentTarget as Element).releasePointerCapture?.(e.pointerId)
    if (commit && result) props.onChange?.(result)
  }

  const step = (id: string, by: -1 | 1) => {
    const next = stepGridItem(props.items, id, by)
    if (next.some((n, i) => n.x !== props.items[i]!.x || n.y !== props.items[i]!.y)) props.onChange?.(next)
  }

  const key = (e: KeyboardEvent, id: string) => {
    if (!props.editing || e.target !== e.currentTarget) return
    const arrow = ARROWS[e.key]
    const item = byId().get(id)
    if (!arrow || !item) return
    if (reordering()) {
      // Stacked, only the order shows: up and down step through it.
      if (arrow[1] === 0) return
      e.preventDefault()
      step(id, arrow[1] as -1 | 1)
      return
    }
    e.preventDefault()
    const next = e.shiftKey
      ? resizeGridItem(props.items, id, item.w + arrow[0], item.h + arrow[1])
      : moveGridItem(props.items, id, item.x + arrow[0], item.y + arrow[1])
    props.onChange?.(next)
  }

  return (
    <div
      ref={(el) => {
        root = el
      }}
      data-part="widget-grid"
      data-editing={props.editing ? "" : undefined}
      data-stacked={stacked() ? "" : undefined}
      data-fit={layout() ? "" : undefined}
      role="list"
      aria-label={props.label}
      class={["cr-wgrid", props.class]}
      style={{
        "--cr-wg-cols": GRID_COLUMNS,
        "--cr-wg-row": `${row()}px`,
        "--cr-wg-rows": gridRows(shown()),
        "--cr-wg-height": layout() ? `${layout()!.height}px` : undefined,
      }}
      {...rest}
    >
      <For each={ids()}>
        {(id) => {
          const item = () => byId().get(id)!
          const state = (): WidgetGridState => (drag()?.id === id ? (drag()!.mode === "move" ? "moving" : "resizing") : "idle")
          const box = () => layout()?.boxes.get(id)
          const name = () => props.itemLabel?.(item()) ?? id
          const at = () => order().get(id) ?? 0
          return (
            <div
              role="listitem"
              data-part="widget-grid-item"
              data-widget-id={id}
              data-grid={`${item().x},${item().y},${item().w},${item().h}`}
              data-state={state()}
              data-hidden={layout() && !box() ? "" : undefined}
              tabindex={props.editing ? 0 : undefined}
              aria-label={props.editing ? name() : undefined}
              class="cr-wgrid__item"
              style={{
                "--cr-wg-x": item().x,
                "--cr-wg-y": item().y,
                "--cr-wg-w": item().w,
                "--cr-wg-h": item().h,
                "--cr-wg-fx": box()?.x,
                "--cr-wg-fw": box()?.w,
                "--cr-wg-top": box() ? `${box()!.top}px` : undefined,
                "--cr-wg-fit-h": box() ? `${box()!.height}px` : undefined,
              }}
              onPointerDown={(e) => begin(e, id, "move")}
              onPointerMove={track}
              onPointerUp={(e) => finish(e, true)}
              onPointerCancel={(e) => finish(e, false)}
              onKeyDown={(e) => key(e, id)}
            >
              {props.children(item, state)}
              <Show when={props.editing}>
                <div class="cr-wgrid__veil" aria-hidden="true" />
              </Show>
              <Show when={editable()}>
                <div
                  class="cr-wgrid__resize"
                  data-part="widget-grid-resize"
                  aria-hidden="true"
                  onPointerDown={(e) => begin(e, id, "resize")}
                />
              </Show>
              <Show when={reordering()}>
                <div class="cr-wgrid__order" data-no-drag>
                  <IconButton
                    icon="arrow-up"
                    label={`Move ${name()} earlier`}
                    size="sm"
                    disabled={at() === 0}
                    onClick={() => step(id, -1)}
                  />
                  <IconButton
                    icon="arrow-down"
                    label={`Move ${name()} later`}
                    size="sm"
                    disabled={at() === props.items.length - 1}
                    onClick={() => step(id, 1)}
                  />
                </div>
              </Show>
            </div>
          )
        }}
      </For>
    </div>
  )
}

/**
 * A page of widgets on a grid: items placed by cell, dragged to arrange and resized by their corner. The layout is
 * laid out by CSS from each item's cell, so content never remounts as it moves; moving an item pushes the ones in
 * its way down and closes the gaps (grid.ts). Outside editing the grid draws the layout compacted (`fitGrid`).
 */
export const WidgetGrid = part<WidgetGridProps<GridItem>>("crow.widget-grid@1", WidgetGridImpl) as <T extends GridItem>(
  props: WidgetGridProps<T>,
) => JSX.Element
