// The board's decisions as pure functions, tested without a pointer: where a dragged card lands, where the keyboard
// moves a grabbed card or the focus, which moves a card's menu offers, and the card list a lane draws while a card is
// dragged. Positions are indices into a lane's cards with the moving card taken out, so `to` is the index the card
// has afterwards, in the same lane or another.

/** A lane as the decisions see it: its id and its cards' ids, top to bottom. */
export interface BoardLaneCards {
  id: string
  cards: readonly { id: string }[]
}

/** Where a card is: its lane and its index there. */
export interface BoardPos {
  lane: string
  index: number
}

/** A card moved: from where it was to the index it has afterwards in its new lane (with it taken out of the old). */
export interface BoardMove {
  card: string
  from: BoardPos
  to: BoardPos
}

/** Where card `id` is, or null. */
export function findBoardCard(lanes: readonly BoardLaneCards[], id: string): BoardPos | null {
  for (const lane of lanes) {
    const index = lane.cards.findIndex((c) => c.id === id)
    if (index >= 0) return { lane: lane.id, index }
  }
  return null
}

/**
 * The lanes with a card moved, as new arrays (the lanes and cards that did not change are the same objects). The card
 * is found by id; a move whose card is missing, or whose target lane is, changes nothing.
 */
export function moveBoardCard<C extends { id: string }, L extends { id: string; cards: readonly C[] }>(
  lanes: readonly L[],
  move: Pick<BoardMove, "card" | "to">,
): L[] {
  const from = findBoardCard(lanes, move.card)
  if (!from || !lanes.some((l) => l.id === move.to.lane)) return lanes.slice()
  if (from.lane === move.to.lane && from.index === move.to.index) return lanes.slice()
  const card = lanes.find((l) => l.id === from.lane)?.cards[from.index] as C
  return lanes.map((lane) => {
    if (lane.id !== from.lane && lane.id !== move.to.lane) return lane
    const cards = lane.cards.slice()
    if (lane.id === from.lane) cards.splice(from.index, 1)
    if (lane.id === move.to.lane) cards.splice(Math.max(0, Math.min(cards.length, move.to.index)), 0, card)
    return { ...lane, cards }
  })
}

/** Whether a move puts the card back where it was. */
export function isBoardNoop(m: { from: BoardPos; to: BoardPos }): boolean {
  return m.from.lane === m.to.lane && m.from.index === m.to.index
}

/** A mouse press moves this far (px) before it lifts the card; less is a click. */
export const BOARD_DRAG_THRESHOLD = 4

/** Whether a press that moved (dx, dy) since it went down is a drag rather than a click. */
export function boardPastThreshold(dx: number, dy: number, threshold = BOARD_DRAG_THRESHOLD): boolean {
  return Math.hypot(dx, dy) > threshold
}

/**
 * The gap a pointer at `y` points at among cards whose vertical midpoints are `mids` (top to bottom, the moving card
 * left out): 0 is before the first, `mids.length` after the last. It is the moving card's index afterwards.
 */
export function boardDropIndex(mids: readonly number[], y: number): number {
  let i = 0
  while (i < mids.length && (mids[i] as number) < y) i++
  return i
}

/** A lane's box on screen. */
export interface BoardLaneBox {
  id: string
  left: number
  right: number
  top: number
  bottom: number
}

/**
 * The lane a pointer at (x, y) is over: the one whose box holds it, else the nearest. Works for lanes side by side
 * and for lanes stacked as lists.
 */
export function boardLaneAt(boxes: readonly BoardLaneBox[], x: number, y: number): string | null {
  let best: string | null = null
  let bestD = Number.POSITIVE_INFINITY
  for (const b of boxes) {
    const dx = x < b.left ? b.left - x : x > b.right ? x - b.right : 0
    const dy = y < b.top ? b.top - y : y > b.bottom ? y - b.bottom : 0
    const d = Math.hypot(dx, dy)
    if (d < bestD) {
      bestD = d
      best = b.id
    }
  }
  return best
}

/** Within this distance of a scroller's edge a drag scrolls it (px). */
export const BOARD_AUTOSCROLL_EDGE = 48
/** The fastest auto-scroll, at the very edge (px per frame). */
export const BOARD_AUTOSCROLL_MAX = 18

/**
 * How far a scroller moves this frame while a card is dragged at `p` along one axis, between its edges `start` and
 * `end`: negative near the start, positive near the end, faster the closer, 0 in between.
 */
export function boardAutoScroll(p: number, start: number, end: number, edge = BOARD_AUTOSCROLL_EDGE): number {
  const zone = Math.min(edge, (end - start) / 4)
  if (zone <= 0) return 0
  if (p < start + zone) return -Math.round(BOARD_AUTOSCROLL_MAX * Math.min(1, (start + zone - p) / zone))
  if (p > end - zone) return Math.round(BOARD_AUTOSCROLL_MAX * Math.min(1, (p - (end - zone)) / zone))
  return 0
}

/**
 * Whether a press on `target` inside a card may start dragging it: not on a field, a control of the card's own (its
 * menu, a link, a checkbox) or anything marked `data-no-drag`.
 */
export function startsCardDrag(target: Element | null, card: Element): boolean {
  if (!target) return false
  if (target.closest("input, textarea, select, [contenteditable=true], [contenteditable=''], [data-no-drag]")) return false
  const control = target.closest("button, a[href], label, [role=button], [role=checkbox], [role=switch]")
  return !control || control === card || !card.contains(control)
}

/** A lane's id and how many cards it holds, for the keyboard's and the menu's decisions. */
export interface BoardLaneCount {
  id: string
  count: number
}

/**
 * Where an arrow key moves a grabbed card that came from `from` and is now shown at `at`: up and down within the
 * lane, left and right to the lane beside it (at the same index, or its end), Home and End to the lane's ends. Null
 * for any other key. Indices are with the card taken out of its old lane.
 */
export function boardKeyMove(lanes: readonly BoardLaneCount[], from: BoardPos, at: BoardPos, key: string): BoardPos | null {
  const li = lanes.findIndex((l) => l.id === at.lane)
  if (li < 0) return null
  const room = (i: number) => {
    const l = lanes[i] as BoardLaneCount
    return l.count - (l.id === from.lane ? 1 : 0)
  }
  const clamp = (i: number, n: number) => Math.max(0, Math.min(n, i))
  switch (key) {
    case "ArrowUp":
      return { lane: at.lane, index: clamp(at.index - 1, room(li)) }
    case "ArrowDown":
      return { lane: at.lane, index: clamp(at.index + 1, room(li)) }
    case "Home":
      return { lane: at.lane, index: 0 }
    case "End":
      return { lane: at.lane, index: room(li) }
    case "ArrowLeft":
    case "ArrowRight": {
      const ni = li + (key === "ArrowLeft" ? -1 : 1)
      if (ni < 0 || ni >= lanes.length) return at
      return { lane: (lanes[ni] as BoardLaneCount).id, index: clamp(at.index, room(ni)) }
    }
    default:
      return null
  }
}

/**
 * Where an arrow key moves the focus from the card at `at`: up and down within the lane, left and right to the
 * nearest lane that holds cards (at the same index, or its last card), Home and End to the lane's ends. Null for any
 * other key or when there is nowhere to go.
 */
export function boardFocusMove(lanes: readonly BoardLaneCount[], at: BoardPos, key: string): BoardPos | null {
  const li = lanes.findIndex((l) => l.id === at.lane)
  if (li < 0) return null
  const n = (lanes[li] as BoardLaneCount).count
  switch (key) {
    case "ArrowUp":
      return at.index > 0 ? { lane: at.lane, index: at.index - 1 } : null
    case "ArrowDown":
      return at.index < n - 1 ? { lane: at.lane, index: at.index + 1 } : null
    case "Home":
      return n ? { lane: at.lane, index: 0 } : null
    case "End":
      return n ? { lane: at.lane, index: n - 1 } : null
    case "ArrowLeft":
    case "ArrowRight": {
      const step = key === "ArrowLeft" ? -1 : 1
      for (let i = li + step; i >= 0 && i < lanes.length; i += step) {
        const l = lanes[i] as BoardLaneCount
        if (l.count) return { lane: l.id, index: Math.min(at.index, l.count - 1) }
      }
      return null
    }
    default:
      return null
  }
}

/** A move a card's menu offers. */
export interface BoardMoveChoice {
  /** "up", "down" or "lane". */
  kind: "up" | "down" | "lane"
  label: string
  to: BoardPos
}

/**
 * The moves a card's menu offers, the way a phone moves a card: up and down while it is not at that end of its lane,
 * then to the end of every other lane. `names` gives each lane's name.
 */
export function boardMoveChoices(lanes: readonly (BoardLaneCount & { name: string })[], at: BoardPos): BoardMoveChoice[] {
  const lane = lanes.find((l) => l.id === at.lane)
  if (!lane) return []
  const out: BoardMoveChoice[] = []
  if (at.index > 0) out.push({ kind: "up", label: "Move up", to: { lane: at.lane, index: at.index - 1 } })
  if (at.index < lane.count - 1) out.push({ kind: "down", label: "Move down", to: { lane: at.lane, index: at.index + 1 } })
  for (const l of lanes) {
    if (l.id !== at.lane) out.push({ kind: "lane", label: `Move to ${l.name}`, to: { lane: l.id, index: l.count } })
  }
  return out
}

/** The placeholder a lane draws where a dragged card would land. */
export const BOARD_DROP = Object.freeze({ drop: true as const })

/**
 * What lane `lane` draws while a card is dragged from `from` to `to`: its cards, with the drop placeholder at the
 * target. The dragged card stays in its own lane (hidden by the caller) so the pointer keeps its element.
 */
export function boardEntries<C extends { id: string }>(
  lane: string,
  cards: readonly C[],
  drag: { from: BoardPos; to: BoardPos } | null,
): Array<C | typeof BOARD_DROP> {
  if (!drag || drag.to.lane !== lane) return cards.slice()
  const out: Array<C | typeof BOARD_DROP> = cards.slice()
  // `to.index` counts without the dragged card; in its own lane the card is still in the list.
  const at = lane === drag.from.lane && drag.to.index >= drag.from.index ? drag.to.index + 1 : drag.to.index
  out.splice(Math.max(0, Math.min(out.length, at)), 0, BOARD_DROP)
  return out
}

/** "position 2 of 5", for announcements. */
export function boardPosition(index: number, count: number): string {
  return `position ${index + 1} of ${count}`
}
