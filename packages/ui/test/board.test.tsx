import { describe, expect, test } from "bun:test"
import { cell, root, useCell } from "@crow/kit"
import { act } from "react"
import { Board, BoardCard, BoardLane, type BoardLaneData, type BoardMove, moveBoardCard } from "../src"
import { mount, press, tick } from "./util"

const LANES = (): BoardLaneData[] => [
  {
    id: "todo",
    name: "Todo",
    cards: [
      { id: "a", key: "A-1", title: "Alpha", labels: [{ label: "Bug", tone: "danger" }] },
      { id: "b", title: "Bravo", person: "Sarah Chen" },
    ],
  },
  { id: "doing", name: "Doing", hue: "sky", cards: [{ id: "c", title: "Charlie" }] },
  { id: "done", name: "Done", cards: [] },
]

function harness() {
  const moves: BoardMove[] = []
  const lanes = cell(LANES())
  const selected = cell<string | null>(null)
  const m = mount(() => (
    <Board
      label="Issues"
      lanes={useCell(lanes)}
      selected={useCell(selected)}
      onSelect={(v) => selected.set(v)}
      onMove={(mv) => {
        moves.push(mv)
        lanes.set(moveBoardCard(lanes.peek(), mv))
      }}
    />
  ))
  const card = (id: string) => m.el.querySelector<HTMLElement>(`[data-card-id="${id}"]`) as HTMLElement
  const laneCards = (lane: string) =>
    [...m.el.querySelectorAll<HTMLElement>(`[data-lane-id="${lane}"] [data-card-id]`)].map((c) => c.dataset.cardId)
  const key = (el: HTMLElement, k: string) => {
    act(() => {
      el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }))
    })
  }
  return { m, moves, card, laneCards, key, selected: () => selected.peek(), lanes: () => lanes.peek() }
}

describe("crow.board@1", () => {
  test("is registered with its lane and card, and draws lanes, counts and cards", () => {
    const names = root.parts.list().map((l) => l.name)
    for (const n of ["crow.board@1", "crow.board-lane@1", "crow.board-card@1"]) expect(names).toContain(n)
    const h = harness()
    const board = h.m.el.querySelector("[data-part=board]")
    expect(board?.getAttribute("role")).toBe("group")
    expect(board?.getAttribute("aria-label")).toBe("Issues")
    const lanes = [...h.m.el.querySelectorAll("[data-part=board-lane]")]
    expect(lanes.map((l) => l.getAttribute("aria-label"))).toEqual(["Todo", "Doing", "Done"])
    expect(lanes.map((l) => l.querySelector("[data-part=board-lane-count]")?.textContent ?? "")).toEqual(["2", "1", ""])
    expect(h.laneCards("todo")).toEqual(["a", "b"])
    expect(h.card("a").textContent).toContain("A-1")
    expect(h.card("a").querySelector("[data-part=badge]")?.textContent).toBe("Bug")
    expect(h.card("b").querySelector("[data-part=avatar]")).not.toBeNull()
    // One card is the tab stop.
    expect([...h.m.el.querySelectorAll("[data-card-id][tabindex='0']")].map((c) => c.getAttribute("data-card-id"))).toEqual(["a"])
    h.m.dispose()
  })

  test("a click selects a card and a second click clears it", () => {
    const h = harness()
    press(h.card("b"))
    expect(h.selected()).toBe("b")
    expect(h.card("b").hasAttribute("data-selected")).toBe(true)
    press(h.card("b"))
    expect(h.selected()).toBeNull()
    h.m.dispose()
  })

  test("arrow keys move the focus between cards and lanes", () => {
    const h = harness()
    act(() => h.card("a").focus())
    h.key(h.card("a"), "ArrowDown")
    expect(document.activeElement).toBe(h.card("b"))
    expect(h.card("b").getAttribute("tabindex")).toBe("0")
    h.key(h.card("b"), "ArrowRight")
    expect(document.activeElement).toBe(h.card("c"))
    h.m.dispose()
  })

  test("Space grabs a card, the arrows move it, Space drops it", async () => {
    const h = harness()
    act(() => h.card("a").focus())
    h.key(h.card("a"), " ")
    expect(h.card("a").hasAttribute("data-grabbed")).toBe(true)
    h.key(h.card("a"), "ArrowDown")
    expect(h.laneCards("todo")).toEqual(["b", "a"])
    h.key(h.card("a"), "ArrowRight")
    expect(h.laneCards("doing")).toEqual(["c", "a"])
    expect(document.activeElement).toBe(h.card("a"))
    expect(h.moves).toEqual([])
    h.key(h.card("a"), " ")
    expect(h.moves).toEqual([{ card: "a", from: { lane: "todo", index: 0 }, to: { lane: "doing", index: 1 } }])
    expect(h.laneCards("todo")).toEqual(["b"])
    expect(h.laneCards("doing")).toEqual(["c", "a"])
    expect(h.card("a").hasAttribute("data-grabbed")).toBe(false)
    await tick()
    expect(h.m.el.querySelector("[aria-live]")?.textContent).toContain("Alpha moved to Doing, position 2 of 2")
    h.m.dispose()
  })

  test("Escape puts a grabbed card back", () => {
    const h = harness()
    act(() => h.card("b").focus())
    h.key(h.card("b"), " ")
    h.key(h.card("b"), "ArrowRight")
    expect(h.laneCards("doing")).toEqual(["c", "b"])
    h.key(h.card("b"), "Escape")
    expect(h.laneCards("todo")).toEqual(["a", "b"])
    expect(h.moves).toEqual([])
    h.m.dispose()
  })

  test("a card's menu moves it and runs its own actions", async () => {
    const h = harness()
    press(h.card("a").querySelector("[data-part=menu]"))
    await tick()
    const items = [...document.querySelectorAll<HTMLElement>("[role=menuitem]")]
    expect(items.map((i) => i.textContent)).toEqual(["Move down", "Move to Doing", "Move to Done"])
    press(items[2])
    await tick(5)
    expect(h.moves).toEqual([{ card: "a", from: { lane: "todo", index: 0 }, to: { lane: "done", index: 0 } }])
    expect(h.laneCards("done")).toEqual(["a"])
    h.m.dispose()
  })

  test("a mouse press that doesn't move is a click, not a drag", () => {
    const h = harness()
    const c = h.card("c")
    act(() => {
      c.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse", pointerId: 1 }))
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0, pointerType: "mouse", pointerId: 1 }))
    })
    expect(h.m.el.querySelector("[data-part=board]")?.hasAttribute("data-dragging")).toBe(false)
    expect(h.moves).toEqual([])
    h.m.dispose()
  })

  test("a mouse drag lifts the card, shows a ghost and a slot, and Escape puts it back", () => {
    const h = harness()
    const c = h.card("c")
    act(() => {
      c.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse", pointerId: 1, clientX: 5, clientY: 5 }),
      )
      window.dispatchEvent(
        new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse", pointerId: 1, clientX: 40, clientY: 40 }),
      )
    })
    expect(h.m.el.querySelector("[data-part=board]")?.hasAttribute("data-dragging")).toBe(true)
    expect(h.card("c").hasAttribute("data-lifted")).toBe(true)
    expect(h.m.el.querySelector("[data-part=board-card][data-ghost]")?.textContent).toContain("Charlie")
    expect(h.m.el.querySelector("[data-part=board-drop]")).not.toBeNull()
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
    })
    expect(h.m.el.querySelector("[data-ghost]")).toBeNull()
    expect(h.m.el.querySelector("[data-part=board-drop]")).toBeNull()
    expect(h.moves).toEqual([])
    h.m.dispose()
  })
})

describe("crow.board-lane@1 and crow.board-card@1", () => {
  test("a lane draws its head and adds a card from its plus", () => {
    let added = 0
    const m = mount(() => (
      <BoardLane name="Todo" count={2} hue="sky" onAdd={() => added++}>
        <BoardCard title="One" />
      </BoardLane>
    ))
    expect(m.el.querySelector("[data-part=board-lane-count]")?.textContent).toBe("2")
    expect(m.el.querySelector(".cr-board-lane__dot")?.getAttribute("data-hue")).toBe("sky")
    const add = m.el.querySelector<HTMLButtonElement>("button[aria-label='New in Todo']")
    press(add)
    expect(added).toBe(1)
    m.dispose()
  })

  test("a card draws its rows and its menu", async () => {
    let ran = 0
    const m = mount(() => (
      <BoardCard top={<span>K-1</span>} title="Title" meta={<span>meta</span>} menu={[{ label: "Open", run: () => ran++ }]} />
    ))
    const card = m.el.querySelector("[data-part=board-card]")
    expect(card?.querySelector("[data-part=board-card-top]")?.textContent).toBe("K-1")
    expect(card?.querySelector("[data-part=board-card-title]")?.textContent).toBe("Title")
    expect(card?.querySelector("[data-part=board-card-meta]")?.textContent).toBe("meta")
    press(card?.querySelector("[data-part=menu]"))
    await tick()
    press([...document.querySelectorAll("[role=menuitem]")].find((i) => i.textContent === "Open"))
    await tick(5)
    expect(ran).toBe(1)
    m.dispose()
  })
})
