// crow.board@1: a kanban board. Lanes sit side by side, each BOARD_LANE_WIDTH wide, and scroll sideways inside the
// board when they don't fit (never squeezed). Narrower than BOARD_STACK_WIDTH of its own width (a container query, and
// `useBoard().stacked` for code) the lanes stack as grouped lists: a section header per lane and its cards as rows.
//
// Given `lanes` and `onMove` the board moves cards itself: a mouse drags a card within its lane or to another (a
// ghost follows the pointer and a dashed slot shows where it lands); the keyboard grabs the focused card with Space,
// moves it with the arrows and drops it with Space or Enter; a touch screen long-presses a card for its menu, which
// moves it up, down or to another lane. A click selects a card. crow.board-lane@1 and crow.board-card@1 are the lane
// and the card it draws with, usable on their own for a board laid out by its caller.

import { Avatar, Badge, cx, Icon, IconButton, longPress, Menu, type MenuItem, type Tone } from "@crow/kit"
import {
  createContext,
  type HTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  type Ref,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { flushSync } from "react-dom"
import { part } from "../part"
import { ensureCrowStyles } from "../styles"
import {
  BOARD_DROP,
  type BoardMove,
  type BoardPos,
  boardAutoScroll,
  boardDropIndex,
  boardEntries,
  boardFocusMove,
  boardKeyMove,
  boardLaneAt,
  boardMoveChoices,
  boardPastThreshold,
  boardPosition,
  findBoardCard,
  isBoardNoop,
  moveBoardCard,
  startsCardDrag,
} from "./move"

/** A board narrower than this (its own width, in px) shows its lanes as grouped lists. */
export const BOARD_STACK_WIDTH = 560
/** The width of a lane. */
export const BOARD_LANE_WIDTH = 272

/** A lane's dot: a label hue, or "neutral" for a grey one. */
export type BoardHue = "neutral" | "sky" | "teal" | "mint" | "amber" | "ember" | "rose" | "orchid"

interface BoardContextValue {
  /** The board is narrower than BOARD_STACK_WIDTH: lanes are grouped lists and cards are rows. */
  stacked: boolean
}

const BoardContext = createContext<BoardContextValue>({ stacked: false })

/** What the board around a lane or card knows: whether it is stacked into grouped lists. */
export function useBoard(): BoardContextValue {
  return useContext(BoardContext)
}

// ---------------------------------------------------------------------------------------------------------------
// Lane
// ---------------------------------------------------------------------------------------------------------------

export interface BoardLaneHeadProps {
  /** The lane's name. */
  name: string
  /** How many cards it holds, after the name; nothing when it holds none. */
  count?: number
  /** An icon before the name, in place of the dot. */
  icon?: string
  /** The dot before the name. */
  hue?: BoardHue
  /** Adds a card to this lane: a small plus at the head's end. */
  onAdd?: () => void
  /** The add control's label. Default "New in <name>". */
  addLabel?: string
}

/** A lane's head: the dot or icon, the name, the count and the add control. */
export function BoardLaneHead(props: BoardLaneHeadProps): ReactNode {
  return (
    <div data-part="board-lane-head" className="cr-board-lane__head">
      {props.icon ? (
        <span className="cr-board-lane__icon">
          <Icon name={props.icon} size="sm" />
        </span>
      ) : props.hue ? (
        <span className="cr-board-lane__dot" data-hue={props.hue} aria-hidden="true" />
      ) : null}
      <span className="cr-board-lane__name">{props.name}</span>
      {props.count ? (
        <span className="cr-board-lane__count" data-part="board-lane-count">
          {props.count}
        </span>
      ) : null}
      {props.onAdd ? (
        <span className="cr-board-lane__add">
          <IconButton icon="plus" size="sm" label={props.addLabel ?? `New in ${props.name}`} onClick={() => props.onAdd?.()} />
        </span>
      ) : null}
    </div>
  )
}

export interface BoardLaneProps extends BoardLaneHeadProps {
  /** A card is being dragged over this lane: the drop highlight. */
  drop?: boolean
  /** The lane's cards (BoardCards). */
  children?: ReactNode
  /** Under the cards ("Show 12 more"). */
  footer?: ReactNode
}

/**
 * crow.board-lane@1: a lane of a board, its head over its cards on a sunken well. In a stacked board it is a grouped
 * list: the head a section header, the cards rows of one group.
 */
export const BoardLane = part<BoardLaneProps>("crow.board-lane@1", (props) => {
  ensureCrowStyles()
  return (
    <section aria-label={props.name} data-part="board-lane" data-drop={props.drop ? "" : undefined} className="cr-board-lane">
      <BoardLaneHead
        name={props.name}
        count={props.count}
        icon={props.icon}
        hue={props.hue}
        onAdd={props.onAdd}
        addLabel={props.addLabel}
      />
      <div className="cr-board-lane__body">{props.children}</div>
      {props.footer ? <div className="cr-board-lane__foot">{props.footer}</div> : null}
    </section>
  )
})

// ---------------------------------------------------------------------------------------------------------------
// Card
// ---------------------------------------------------------------------------------------------------------------

export interface BoardCardProps extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  ref?: Ref<HTMLElement>
  /** The top row: a key or a little meta at the start, a person at the end. */
  top?: ReactNode
  /** The title, clamped to two lines. */
  title?: ReactNode
  /** An icon before the title. */
  icon?: string
  /** The meta row, on the card's bottom edge: labels, an estimate. */
  meta?: ReactNode
  /** The body laid out by the caller instead of top, title and meta. */
  children?: ReactNode
  /** The card's menu: its actions, from a button at its top end. */
  menu?: MenuItem[]
  /** The menu's name. Default "Card actions". */
  menuLabel?: string
  selected?: boolean
  /** Picked up by the keyboard: it moves with the arrow keys. */
  grabbed?: boolean
  /** Lifted by the pointer: hidden while its ghost follows the pointer. */
  lifted?: boolean
  /** The copy that follows the pointer while dragging. */
  ghost?: boolean
}

/** A card's top row: a key or meta at the start, a person or a little state at the end. */
export function BoardCardTop(props: { children: ReactNode }): ReactNode {
  return (
    <div data-part="board-card-top" className="cr-board-card__top">
      {props.children}
    </div>
  )
}

/** A card's title, clamped to two lines, with an optional icon before it. */
export function BoardCardTitle(props: { icon?: string; children: ReactNode }): ReactNode {
  return (
    <div data-part="board-card-title" className="cr-board-card__title">
      {props.icon ? (
        <span className="cr-board-card__icon">
          <Icon name={props.icon} size="sm" />
        </span>
      ) : null}
      <span className="cr-board-card__text">{props.children}</span>
    </div>
  )
}

/** A card's meta row, on its bottom edge whatever the title's length. */
export function BoardCardMeta(props: { children: ReactNode }): ReactNode {
  return (
    <div data-part="board-card-meta" className="cr-board-card__meta">
      {props.children}
    </div>
  )
}

/**
 * crow.board-card@1: a card on a board, as tall as its content: a top row, a title clamped to two lines and a meta
 * row on the bottom edge, with its menu at the top end. In a stacked board it is a row of a grouped list. Selection is
 * a fill; focus, the ring.
 */
export const BoardCard = part<BoardCardProps>("crow.board-card@1", (props) => {
  ensureCrowStyles()
  const { ref, top, title, icon, meta, children, menu, menuLabel, selected, grabbed, lifted, ghost, className, ...rest } = props
  return (
    <article
      ref={ref}
      data-part="board-card"
      data-selected={selected ? "" : undefined}
      data-grabbed={grabbed ? "" : undefined}
      data-lifted={lifted ? "" : undefined}
      data-ghost={ghost ? "" : undefined}
      aria-hidden={ghost ? "true" : undefined}
      className={cx("cr-board-card", className)}
      {...rest}
    >
      <div className="cr-board-card__body">
        {children == null ? (
          <>
            {top ? <BoardCardTop>{top}</BoardCardTop> : null}
            <BoardCardTitle icon={icon}>{title}</BoardCardTitle>
            {meta ? <BoardCardMeta>{meta}</BoardCardMeta> : null}
          </>
        ) : (
          children
        )}
      </div>
      {menu?.length && !ghost ? (
        <span className="cr-board-card__menu">
          <Menu items={menu} label={menuLabel ?? "Card actions"} icon="ellipsis" />
        </span>
      ) : null}
    </article>
  )
})

/** Where a dragged card would land: a dashed slot, as tall as the dragged card (`style.height`). */
export function BoardDrop(props: { height?: number }): ReactNode {
  return (
    <div
      aria-hidden="true"
      data-part="board-drop"
      className="cr-board-drop"
      style={props.height ? { height: `${props.height}px` } : undefined}
    />
  )
}

// ---------------------------------------------------------------------------------------------------------------
// Board
// ---------------------------------------------------------------------------------------------------------------

/** A label on a card: a badge in its meta row. */
export interface BoardLabel {
  label: string
  tone?: Tone
}

/** A card the board draws from data. */
export interface BoardCardData {
  id: string
  title: string
  /** A short key at the top start ("WEB-142"). */
  key?: string
  /** Whose it is: an avatar at the top end. */
  person?: string
  /** An icon before the title. */
  icon?: string
  /** Badges in the meta row. */
  labels?: BoardLabel[]
}

/** A lane the board draws from data. */
export interface BoardLaneData {
  id: string
  name: string
  hue?: BoardHue
  icon?: string
  cards: BoardCardData[]
  /** The add control's label. Default "New in <name>". */
  addLabel?: string
}

export interface BoardProps {
  /** The board's accessible name. */
  label: string
  /** The lanes and their cards, drawn and moved by the board. Leave out to lay out BoardLanes as `children`. */
  lanes?: BoardLaneData[]
  /** A card was dropped somewhere new. The caller moves it (moveBoardCard does), or it goes back. */
  onMove?: (move: BoardMove) => void
  /** Adds a card to a lane: a plus in each lane's head. */
  onAdd?: (lane: string) => void
  /** The selected card's id. */
  selected?: string | null
  /** A click on a card selects it, a second click clears it. */
  onSelect?: (id: string | null) => void
  /** Enter on a focused card. */
  onOpen?: (id: string) => void
  /** A card's own actions, in its menu after the moves. */
  actions?: (card: BoardCardData, lane: BoardLaneData) => MenuItem[]
  /** Draws a card's body instead of the key, person, title and labels. */
  renderCard?: (card: BoardCardData) => ReactNode
  /**
   * The board fills its frame's height and each lane scrolls inside itself (a board view). By default lanes are as
   * tall as their cards and the page scrolls (a board in a document).
   */
  fill?: boolean
  /** BoardLanes laid out by the caller, when there are no `lanes`. */
  children?: ReactNode
}

interface Drag {
  card: string
  from: BoardPos
  to: BoardPos
  mode: "pointer" | "keyboard"
}

interface Press {
  pointer: number
  card: string
  from: BoardPos
  el: HTMLElement
  x: number
  y: number
  dx: number
  dy: number
  lastX: number
  lastY: number
  lifted: boolean
  frame: number
}

/** The nearest ancestor that scrolls along `axis`, or the document's scroller. */
function scrollerOf(el: HTMLElement, axis: "x" | "y"): HTMLElement {
  let node = el.parentElement
  while (node && node !== document.body && node !== document.documentElement) {
    const css = getComputedStyle(node)
    const overflow = axis === "x" ? css.overflowX : css.overflowY
    const more = axis === "x" ? node.scrollWidth > node.clientWidth : node.scrollHeight > node.clientHeight
    if (/(auto|scroll|overlay)/.test(overflow) && more) return node
    node = node.parentElement
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement
}

const isPage = (s: HTMLElement) => s === document.scrollingElement || s === document.documentElement

function cardContent(c: BoardCardData, renderCard?: (card: BoardCardData) => ReactNode) {
  return renderCard
    ? { children: renderCard(c) }
    : {
        title: c.title,
        icon: c.icon,
        top:
          c.key || c.person ? (
            <>
              <span className="cr-board-card__key">{c.key}</span>
              {c.person ? <Avatar name={c.person} size="sm" /> : null}
            </>
          ) : undefined,
        meta: c.labels?.length
          ? c.labels.map((l, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: stateless badges whose text may repeat on one card
              <Badge key={i} tone={l.tone}>
                {l.label}
              </Badge>
            ))
          : undefined,
      }
}

function openCardMenu(cardElement: HTMLElement) {
  cardElement.querySelector<HTMLElement>(".cr-board-card__menu [data-part=menu]")?.click()
}

function CardItem(p: {
  card: BoardCardData
  menu: MenuItem[]
  isTabStop: boolean
  selected: boolean
  grabbed: boolean
  lifted: boolean
  renderCard?: (card: BoardCardData) => ReactNode
  onFocusCard: (id: string) => void
  onPointerDownCard: (e: PointerEvent, id: string, el: HTMLElement) => void
  onKeyDownCard: (e: ReactKeyboardEvent<HTMLElement>, id: string) => void
  onSelectCard: (id: string) => void
}): ReactNode {
  const cardRef = useRef<HTMLElement | null>(null)
  const longAtRef = useRef(0)

  // The menu opens when the finger lifts after the long press: Base UI's trigger doesn't open while a touch is down.
  useEffect(() => {
    const cardElement = cardRef.current
    if (!cardElement) return
    let held = false
    const stop = longPress(cardElement, () => {
      longAtRef.current = Date.now()
      held = true
      cardElement.setAttribute("data-held", "")
    })
    const release = (e: PointerEvent) => {
      if (!held) return
      held = false
      cardElement.removeAttribute("data-held")
      if (e.type === "pointerup") setTimeout(() => openCardMenu(cardElement), 0)
    }
    cardElement.addEventListener("pointerup", release)
    cardElement.addEventListener("pointercancel", release)
    return () => {
      stop()
      cardElement.removeEventListener("pointerup", release)
      cardElement.removeEventListener("pointercancel", release)
    }
  }, [])

  const c = cardContent(p.card, p.renderCard)
  return (
    <BoardCard
      ref={cardRef}
      data-card-id={p.card.id}
      tabIndex={p.isTabStop ? 0 : -1}
      aria-roledescription="card"
      aria-label={p.card.title}
      top={"top" in c ? c.top : undefined}
      title={"title" in c ? c.title : undefined}
      icon={"icon" in c ? c.icon : undefined}
      meta={"meta" in c ? c.meta : undefined}
      menu={p.menu}
      menuLabel={`Actions for ${p.card.title}`}
      selected={p.selected}
      grabbed={p.grabbed}
      lifted={p.lifted}
      onFocus={() => p.onFocusCard(p.card.id)}
      onPointerDown={(e: ReactPointerEvent<HTMLElement>) => {
        if (cardRef.current) p.onPointerDownCard(e.nativeEvent, p.card.id, cardRef.current)
      }}
      onKeyDown={(e: ReactKeyboardEvent<HTMLElement>) => p.onKeyDownCard(e, p.card.id)}
      onClick={(e: ReactMouseEvent<HTMLElement>) => {
        if ((e.target as Element).closest(".cr-board-card__menu")) return
        p.onSelectCard(p.card.id)
      }}
      onContextMenu={(e: ReactMouseEvent<HTMLElement>) => {
        if ((e.nativeEvent as unknown as PointerEvent).pointerType === "touch" || Date.now() - longAtRef.current < 1000) return
        if ((e.target as Element).closest(".cr-board-card__menu")) return
        e.preventDefault()
        if (cardRef.current) openCardMenu(cardRef.current)
      }}
    >
      {"children" in c ? c.children : undefined}
    </BoardCard>
  )
}

export const Board = part<BoardProps>("crow.board@1", (props) => {
  ensureCrowStyles()
  const [stacked, setStacked] = useState(false)
  const [drag, setDragState] = useState<Drag | null>(null)
  const [ghost, setGhost] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const [focusId, setFocusId] = useState<string | null>(null)
  const [said, setSaid] = useState("")

  const elRef = useRef<HTMLDivElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const pressRef = useRef<Press | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const listeningRef = useRef(false)

  const setDrag = useCallback((next: Drag | null) => {
    dragRef.current = next
    setDragState(next)
  }, [])

  const lanes = props.lanes ?? []
  const counts = useMemo(() => lanes.map((l) => ({ id: l.id, name: l.name, count: l.cards.length })), [lanes])
  const laneById = useMemo(() => new Map(lanes.map((l) => [l.id, l])), [lanes])
  const cardById = useMemo(() => new Map(lanes.flatMap((l) => l.cards.map((c) => [c.id, c] as const))), [lanes])

  const propsRef = useRef(props)
  propsRef.current = props
  const lanesRef = useRef(lanes)
  lanesRef.current = lanes
  const laneByIdRef = useRef(laneById)
  laneByIdRef.current = laneById
  const cardByIdRef = useRef(cardById)
  cardByIdRef.current = cardById

  const nameOf = (id: string) => cardByIdRef.current.get(id)?.title ?? "Card"
  const laneName = (id: string) => laneByIdRef.current.get(id)?.name ?? id

  // While the keyboard holds a card the board shows it where it would land; the pointer leaves it in place, hidden,
  // and shows a slot instead.
  const shown = useMemo(
    () => (drag?.mode === "keyboard" ? moveBoardCard(lanes, { card: drag.card, to: drag.to }) : lanes),
    [drag, lanes],
  )
  const shownById = useMemo(() => new Map(shown.map((l) => [l.id, l])), [shown])
  const laneIds = useMemo(() => lanes.map((l) => l.id), [lanes])
  const tabStop = focusId && cardById.has(focusId) ? focusId : (lanes.find((l) => l.cards.length)?.cards[0]?.id ?? null)

  const announce = useCallback((text: string) => {
    setSaid("")
    queueMicrotask(() => setSaid(text))
  }, [])

  const cardEl = (id: string) =>
    elRef.current
      ? [...elRef.current.querySelectorAll<HTMLElement>("[data-card-id]")].find((c) => c.dataset.cardId === id)
      : undefined

  const focusCard = (id: string) => {
    flushSync(() => setFocusId(id))
    cardEl(id)?.focus()
  }

  const commit = (m: BoardMove) => {
    if (isBoardNoop(m)) return
    propsRef.current.onMove?.(m)
    const n = (laneByIdRef.current.get(m.to.lane)?.cards.length ?? 0) + (m.from.lane === m.to.lane ? 0 : 1)
    announce(`${nameOf(m.card)} moved to ${laneName(m.to.lane)}, ${boardPosition(m.to.index, n)}.`)
  }

  // ---- Pointer ----
  const target = (x: number, y: number, card: string): BoardPos | null => {
    const el = elRef.current
    if (!el) return null
    const laneEls = [...el.querySelectorAll<HTMLElement>("[data-lane-id]")]
    const boxes = laneEls.map((l) => {
      const r = l.getBoundingClientRect()
      return { id: l.dataset.laneId as string, left: r.left, right: r.right, top: r.top, bottom: r.bottom }
    })
    const lane = boardLaneAt(boxes, x, y)
    const laneEl = laneEls.find((l) => l.dataset.laneId === lane)
    if (!lane || !laneEl) return null
    const mids = [...laneEl.querySelectorAll<HTMLElement>("[data-card-id]")]
      .filter((c) => c.dataset.cardId !== card)
      .map((c) => {
        const r = c.getBoundingClientRect()
        return (r.top + r.bottom) / 2
      })
    return { lane, index: boardDropIndex(mids, y) }
  }

  const follow = () => {
    const p = pressRef.current
    const d = dragRef.current
    if (!p || !d) return
    setGhost((g) => (g ? { ...g, x: p.lastX - p.dx, y: p.lastY - p.dy } : g))
    const to = target(p.lastX, p.lastY, p.card)
    if (to && (to.lane !== d.to.lane || to.index !== d.to.index)) setDrag({ ...d, to })
  }

  const autoScroll = () => {
    const p = pressRef.current
    const el = elRef.current
    const scroll = scrollRef.current
    if (!p?.lifted || !el || !scroll) return
    let moved = false
    const sx = scroll.getBoundingClientRect()
    const vx = boardAutoScroll(p.lastX, sx.left, sx.right)
    if (vx) {
      const before = scroll.scrollLeft
      scroll.scrollLeft = before + vx
      moved ||= scroll.scrollLeft !== before
    }
    const under = document.elementFromPoint(p.lastX, p.lastY) as HTMLElement | null
    const body = under?.closest<HTMLElement>(".cr-board-lane__body")
    const ys = body && body.scrollHeight > body.clientHeight ? body : scrollerOf(el, "y")
    const top = isPage(ys) ? 0 : ys.getBoundingClientRect().top
    const bottom = isPage(ys) ? window.innerHeight : ys.getBoundingClientRect().bottom
    const vy = boardAutoScroll(p.lastY, top, bottom)
    if (vy) {
      const before = ys.scrollTop
      ys.scrollTop = before + vy
      moved ||= ys.scrollTop !== before
    }
    if (moved) follow()
    p.frame = requestAnimationFrame(autoScroll)
  }

  const lift = () => {
    const p = pressRef.current
    if (!p) return
    p.lifted = true
    try {
      window.getSelection?.()?.removeAllRanges()
    } catch {}
    const r = p.el.getBoundingClientRect()
    p.dx = p.x - r.left
    p.dy = p.y - r.top
    setGhost({ x: r.left, y: r.top, w: r.width, h: r.height })
    setDrag({ card: p.card, from: p.from, to: p.from, mode: "pointer" })
    announce(`Moving ${nameOf(p.card)}.`)
    p.frame = requestAnimationFrame(autoScroll)
  }

  const swallowClick = () => {
    const swallow = (e: MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      done()
    }
    const done = () => {
      window.removeEventListener("click", swallow, true)
      clearTimeout(timer)
    }
    window.addEventListener("click", swallow, true)
    const timer = setTimeout(done, 0)
  }

  const handlersRef = useRef<{
    onMove: (e: PointerEvent) => void
    onUp: (e: PointerEvent) => void
    onEscape: (e: KeyboardEvent) => void
    noNativeDrag: (e: DragEvent) => void
  } | null>(null)

  const stopListening = useCallback(() => {
    if (!listeningRef.current || !handlersRef.current) return
    listeningRef.current = false
    const h = handlersRef.current
    window.removeEventListener("pointermove", h.onMove)
    window.removeEventListener("pointerup", h.onUp)
    window.removeEventListener("pointercancel", h.onUp)
    window.removeEventListener("keydown", h.onEscape, true)
    window.removeEventListener("dragstart", h.noNativeDrag, true)
  }, [])

  // `released`: the pointer went up, so the click it ends with is swallowed; Escape leaves the next click alone.
  const end = (drop: boolean, released = drop) => {
    const p = pressRef.current
    pressRef.current = null
    stopListening()
    if (p) cancelAnimationFrame(p.frame)
    const d = dragRef.current
    setDrag(null)
    setGhost(null)
    if (!p?.lifted || !d) return
    if (released) swallowClick()
    if (drop) commit({ card: d.card, from: d.from, to: d.to })
    else announce(`${nameOf(d.card)} is back in ${laneName(d.from.lane)}.`)
  }

  handlersRef.current = {
    onMove: (e: PointerEvent) => {
      const p = pressRef.current
      if (!p || e.pointerId !== p.pointer) return
      p.lastX = e.clientX
      p.lastY = e.clientY
      if (!p.lifted) {
        if (!boardPastThreshold(e.clientX - p.x, e.clientY - p.y)) return
        lift()
      }
      e.preventDefault()
      follow()
    },
    onUp: (e: PointerEvent) => {
      if (pressRef.current && e.pointerId === pressRef.current.pointer) end(e.type === "pointerup", true)
    },
    onEscape: (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !pressRef.current) return
      e.preventDefault()
      e.stopPropagation()
      end(false)
    },
    noNativeDrag: (e: DragEvent) => {
      if (pressRef.current) e.preventDefault()
    },
  }

  const [stableHandlers] = useState(() => ({
    onMove: (e: PointerEvent) => handlersRef.current?.onMove(e),
    onUp: (e: PointerEvent) => handlersRef.current?.onUp(e),
    onEscape: (e: KeyboardEvent) => handlersRef.current?.onEscape(e),
    noNativeDrag: (e: DragEvent) => handlersRef.current?.noNativeDrag(e),
  }))

  const startListening = () => {
    if (listeningRef.current) return
    listeningRef.current = true
    window.addEventListener("pointermove", stableHandlers.onMove, { passive: false })
    window.addEventListener("pointerup", stableHandlers.onUp)
    window.addEventListener("pointercancel", stableHandlers.onUp)
    window.addEventListener("keydown", stableHandlers.onEscape, true)
    window.addEventListener("dragstart", stableHandlers.noNativeDrag, true)
  }

  useEffect(() => {
    const el = elRef.current
    if (!el) return
    const measure = () => setStacked(el.clientWidth > 0 && el.clientWidth < BOARD_STACK_WIDTH)
    measure()
    let ro: ResizeObserver | undefined
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(measure)
      ro.observe(el)
    }
    return () => {
      ro?.disconnect()
      stopListening()
      if (pressRef.current) cancelAnimationFrame(pressRef.current.frame)
    }
  }, [stopListening])

  const pointerDown = (e: PointerEvent, card: string, cardElement: HTMLElement) => {
    // A finger scrolls; it moves a card through the card's menu (a long press opens it).
    if (!propsRef.current.onMove || e.pointerType === "touch" || e.button !== 0 || pressRef.current || dragRef.current) return
    if (!startsCardDrag(e.target as Element, cardElement)) return
    const from = findBoardCard(lanesRef.current, card)
    if (!from) return
    pressRef.current = {
      pointer: e.pointerId,
      card,
      from,
      el: cardElement,
      x: e.clientX,
      y: e.clientY,
      dx: 0,
      dy: 0,
      lastX: e.clientX,
      lastY: e.clientY,
      lifted: false,
      frame: 0,
    }
    startListening()
  }

  // ---- Keyboard ----
  const grab = (card: string) => {
    const from = findBoardCard(lanes, card)
    if (!from) return
    setDrag({ card, from, to: from, mode: "keyboard" })
    const n = laneById.get(from.lane)?.cards.length ?? 0
    announce(
      `Grabbed ${nameOf(card)} in ${laneName(from.lane)}, ${boardPosition(from.index, n)}. Arrow keys move it, Space or Enter drops it, Escape cancels.`,
    )
  }

  const keyDown = (e: ReactKeyboardEvent<HTMLElement>, card: string) => {
    if (e.target !== e.currentTarget) return
    const d = drag
    if (d?.mode === "keyboard") {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault()
        setDrag(null)
        commit({ card: d.card, from: d.from, to: d.to })
        focusCard(d.card)
        return
      }
      if (e.key === "Escape" || e.key === "Tab") {
        if (e.key === "Escape") e.preventDefault()
        setDrag(null)
        announce(`${nameOf(d.card)} is back in ${laneName(d.from.lane)}.`)
        if (e.key === "Escape") focusCard(d.card)
        return
      }
      const to = boardKeyMove(counts, d.from, d.to, e.key)
      if (!to) return
      e.preventDefault()
      setDrag({ ...d, to })
      const n = (laneById.get(to.lane)?.cards.length ?? 0) + (to.lane === d.from.lane ? 0 : 1)
      announce(`${laneName(to.lane)}, ${boardPosition(to.index, n)}.`)
      focusCard(d.card)
      return
    }
    if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
      e.preventDefault()
      openCardMenu(e.currentTarget)
      return
    }
    if (e.key === " " && props.onMove) {
      e.preventDefault()
      grab(card)
      return
    }
    if (e.key === "Enter") {
      e.preventDefault()
      if (props.onOpen) props.onOpen(card)
      else props.onSelect?.(props.selected === card ? null : card)
      return
    }
    const at = findBoardCard(lanes, card)
    const next = at && boardFocusMove(counts, at, e.key)
    if (!next) return
    e.preventDefault()
    const id = laneById.get(next.lane)?.cards[next.index]?.id
    if (id) focusCard(id)
  }

  // ---- Menu ----
  const menuFor = (card: BoardCardData, lane: BoardLaneData): MenuItem[] => {
    const at = findBoardCard(lanes, card.id)
    const moves: MenuItem[] =
      at && props.onMove
        ? boardMoveChoices(counts, at).map((c) => ({
            label: c.label,
            icon: c.kind === "up" ? "arrow-up" : c.kind === "down" ? "arrow-down" : "arrow-right",
            run: () => commit({ card: card.id, from: at, to: c.to }),
          }))
        : []
    return [...moves, ...(props.actions?.(card, lane) ?? [])]
  }

  const ghostCard = drag?.mode === "pointer" ? cardById.get(drag.card) : undefined
  const ghostBody = ghostCard ? cardContent(ghostCard, props.renderCard) : undefined

  return (
    <BoardContext.Provider value={{ stacked }}>
      <div
        ref={elRef}
        role="group"
        aria-label={props.label}
        data-part="board"
        data-fill={props.fill ? "" : undefined}
        data-stacked={stacked ? "" : undefined}
        data-dragging={drag?.mode === "pointer" ? "" : undefined}
        className="cr-board"
      >
        <div ref={scrollRef} className="cr-board__scroll">
          <div className="cr-board__lanes">
            {props.lanes
              ? laneIds.map((id) => {
                  const lane = shownById.get(id) as BoardLaneData
                  const origLane = laneById.get(id) as BoardLaneData
                  const entries = boardEntries(id, lane.cards, drag?.mode === "pointer" ? drag : null)
                  return (
                    <div key={id} className="cr-board__lane" data-lane-id={id}>
                      <BoardLane
                        name={lane.name}
                        hue={lane.hue}
                        icon={lane.icon}
                        count={origLane?.cards.length}
                        onAdd={props.onAdd ? () => props.onAdd?.(id) : undefined}
                        addLabel={lane.addLabel}
                        drop={drag?.mode === "pointer" && drag.to.lane === id}
                      >
                        {entries.map((entry) =>
                          entry === BOARD_DROP ? (
                            <BoardDrop key="__drop" height={ghost?.h} />
                          ) : (
                            <CardItem
                              key={(entry as BoardCardData).id}
                              card={entry as BoardCardData}
                              menu={menuFor(entry as BoardCardData, origLane)}
                              isTabStop={tabStop === (entry as BoardCardData).id}
                              selected={props.selected === (entry as BoardCardData).id}
                              grabbed={drag?.mode === "keyboard" && drag.card === (entry as BoardCardData).id}
                              lifted={drag?.mode === "pointer" && drag.card === (entry as BoardCardData).id}
                              renderCard={props.renderCard}
                              onFocusCard={setFocusId}
                              onPointerDownCard={pointerDown}
                              onKeyDownCard={keyDown}
                              onSelectCard={(cid) => props.onSelect?.(props.selected === cid ? null : cid)}
                            />
                          ),
                        )}
                      </BoardLane>
                    </div>
                  )
                })
              : props.children}
          </div>
        </div>
        {ghostCard && ghostBody ? (
          <BoardCard
            ghost
            style={{
              width: `${ghost?.w ?? 0}px`,
              transform: `translate(${ghost?.x ?? 0}px, ${ghost?.y ?? 0}px)`,
            }}
            top={"top" in ghostBody ? ghostBody.top : undefined}
            title={"title" in ghostBody ? ghostBody.title : undefined}
            icon={"icon" in ghostBody ? ghostBody.icon : undefined}
            meta={"meta" in ghostBody ? ghostBody.meta : undefined}
          >
            {"children" in ghostBody ? ghostBody.children : undefined}
          </BoardCard>
        ) : null}
        <div className="sp-sr-only" aria-live="polite" aria-atomic="true">
          {said}
        </div>
      </div>
    </BoardContext.Provider>
  )
})
