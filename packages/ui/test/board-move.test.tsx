import { describe, expect, test } from "bun:test"
import {
  BOARD_DROP,
  boardAutoScroll,
  boardDropIndex,
  boardEntries,
  boardFocusMove,
  boardKeyMove,
  boardLaneAt,
  boardMoveChoices,
  boardPastThreshold,
  findBoardCard,
  isBoardNoop,
  moveBoardCard,
  startsCardDrag,
} from "../src"

const lanes = () => [
  { id: "a", name: "A", cards: [{ id: "1" }, { id: "2" }, { id: "3" }] },
  { id: "b", name: "B", cards: [{ id: "4" }] },
  { id: "c", name: "C", cards: [] as { id: string }[] },
]
const ids = (ls: { id: string; cards: readonly { id: string }[] }[]) => ls.map((l) => l.cards.map((c) => c.id))
const counts = () => lanes().map((l) => ({ id: l.id, name: l.name, count: l.cards.length }))

describe("moveBoardCard", () => {
  test("moves within a lane, to the index the card has afterwards", () => {
    expect(ids(moveBoardCard(lanes(), { card: "1", to: { lane: "a", index: 2 } }))).toEqual([["2", "3", "1"], ["4"], []])
    expect(ids(moveBoardCard(lanes(), { card: "3", to: { lane: "a", index: 0 } }))).toEqual([["3", "1", "2"], ["4"], []])
  })

  test("moves to another lane, an empty one too, clamping the index", () => {
    expect(ids(moveBoardCard(lanes(), { card: "2", to: { lane: "b", index: 0 } }))).toEqual([["1", "3"], ["2", "4"], []])
    expect(ids(moveBoardCard(lanes(), { card: "2", to: { lane: "c", index: 9 } }))).toEqual([["1", "3"], ["4"], ["2"]])
  })

  test("keeps lanes that did not change, and changes nothing for a missing card or lane", () => {
    const before = lanes()
    const after = moveBoardCard(before, { card: "1", to: { lane: "b", index: 1 } })
    expect(after[2]).toBe(before[2])
    expect(after[1]?.cards[1]).toBe(before[0]?.cards[0])
    expect(ids(moveBoardCard(before, { card: "9", to: { lane: "a", index: 0 } }))).toEqual(ids(before))
    expect(ids(moveBoardCard(before, { card: "1", to: { lane: "z", index: 0 } }))).toEqual(ids(before))
  })

  test("finds a card and tells a move that goes nowhere", () => {
    expect(findBoardCard(lanes(), "4")).toEqual({ lane: "b", index: 0 })
    expect(findBoardCard(lanes(), "9")).toBeNull()
    expect(isBoardNoop({ from: { lane: "a", index: 1 }, to: { lane: "a", index: 1 } })).toBe(true)
    expect(isBoardNoop({ from: { lane: "a", index: 1 }, to: { lane: "b", index: 1 } })).toBe(false)
  })
})

describe("pointer decisions", () => {
  test("a press is a drag once it moves past the threshold", () => {
    expect(boardPastThreshold(2, 2)).toBe(false)
    expect(boardPastThreshold(4, 3)).toBe(true)
  })

  test("the drop index is the gap the pointer points at", () => {
    expect(boardDropIndex([10, 30, 50], 0)).toBe(0)
    expect(boardDropIndex([10, 30, 50], 20)).toBe(1)
    expect(boardDropIndex([10, 30, 50], 60)).toBe(3)
    expect(boardDropIndex([], 60)).toBe(0)
  })

  test("the lane under the pointer, or the nearest, side by side and stacked", () => {
    const row = [
      { id: "a", left: 0, right: 100, top: 0, bottom: 300 },
      { id: "b", left: 110, right: 210, top: 0, bottom: 300 },
    ]
    expect(boardLaneAt(row, 50, 50)).toBe("a")
    expect(boardLaneAt(row, 150, 900)).toBe("b")
    expect(boardLaneAt(row, 106, 10)).toBe("b")
    const stack = [
      { id: "a", left: 0, right: 300, top: 0, bottom: 100 },
      { id: "b", left: 0, right: 300, top: 120, bottom: 220 },
    ]
    expect(boardLaneAt(stack, 50, 150)).toBe("b")
    expect(boardLaneAt([], 0, 0)).toBeNull()
  })

  test("auto-scroll speeds up toward an edge and stops in between", () => {
    expect(boardAutoScroll(500, 0, 1000)).toBe(0)
    expect(boardAutoScroll(0, 0, 1000)).toBe(-18)
    expect(boardAutoScroll(1000, 0, 1000)).toBe(18)
    expect(boardAutoScroll(976, 0, 1000)).toBe(9)
  })

  test("a press on the card's own controls doesn't drag it", () => {
    const card = document.createElement("article")
    card.innerHTML = `<span class="t">Title</span><button>Menu</button><input />`
    expect(startsCardDrag(card.querySelector(".t"), card)).toBe(true)
    expect(startsCardDrag(card.querySelector("button"), card)).toBe(false)
    expect(startsCardDrag(card.querySelector("input"), card)).toBe(false)
    expect(startsCardDrag(null, card)).toBe(false)
  })

  test("a lane draws the drop slot at the target, counting without the dragged card", () => {
    const cards = [{ id: "1" }, { id: "2" }, { id: "3" }]
    const keys = (xs: Array<{ id: string } | typeof BOARD_DROP>) =>
      xs.map((x) => (x === BOARD_DROP ? "_" : (x as { id: string }).id))
    expect(keys(boardEntries("a", cards, null))).toEqual(["1", "2", "3"])
    // Card 1 dragged to the end of its own lane: after 2 and 3.
    expect(keys(boardEntries("a", cards, { from: { lane: "a", index: 0 }, to: { lane: "a", index: 2 } }))).toEqual([
      "1",
      "2",
      "3",
      "_",
    ])
    // Left where it was: the slot sits right after it (it is hidden).
    expect(keys(boardEntries("a", cards, { from: { lane: "a", index: 1 }, to: { lane: "a", index: 1 } }))).toEqual([
      "1",
      "2",
      "_",
      "3",
    ])
    expect(keys(boardEntries("a", cards, { from: { lane: "b", index: 0 }, to: { lane: "a", index: 1 } }))).toEqual([
      "1",
      "_",
      "2",
      "3",
    ])
    expect(keys(boardEntries("a", cards, { from: { lane: "a", index: 0 }, to: { lane: "b", index: 0 } }))).toEqual([
      "1",
      "2",
      "3",
    ])
  })
})

describe("keyboard decisions", () => {
  test("a grabbed card moves up and down in its lane and stops at the ends", () => {
    const from = { lane: "a", index: 1 }
    expect(boardKeyMove(counts(), from, from, "ArrowUp")).toEqual({ lane: "a", index: 0 })
    expect(boardKeyMove(counts(), from, { lane: "a", index: 0 }, "ArrowUp")).toEqual({ lane: "a", index: 0 })
    expect(boardKeyMove(counts(), from, from, "ArrowDown")).toEqual({ lane: "a", index: 2 })
    expect(boardKeyMove(counts(), from, { lane: "a", index: 2 }, "ArrowDown")).toEqual({ lane: "a", index: 2 })
    expect(boardKeyMove(counts(), from, from, "End")).toEqual({ lane: "a", index: 2 })
    expect(boardKeyMove(counts(), from, from, "x")).toBeNull()
  })

  test("a grabbed card moves to the lanes beside it, keeping its index where it can", () => {
    const from = { lane: "a", index: 2 }
    expect(boardKeyMove(counts(), from, from, "ArrowRight")).toEqual({ lane: "b", index: 1 })
    expect(boardKeyMove(counts(), from, { lane: "b", index: 1 }, "ArrowRight")).toEqual({ lane: "c", index: 0 })
    expect(boardKeyMove(counts(), from, { lane: "c", index: 0 }, "ArrowRight")).toEqual({ lane: "c", index: 0 })
    expect(boardKeyMove(counts(), from, { lane: "b", index: 1 }, "ArrowLeft")).toEqual({ lane: "a", index: 1 })
    expect(boardKeyMove(counts(), from, { lane: "b", index: 1 }, "ArrowDown")).toEqual({ lane: "b", index: 1 })
  })

  test("focus moves between cards and skips empty lanes", () => {
    expect(boardFocusMove(counts(), { lane: "a", index: 0 }, "ArrowDown")).toEqual({ lane: "a", index: 1 })
    expect(boardFocusMove(counts(), { lane: "a", index: 0 }, "ArrowUp")).toBeNull()
    expect(boardFocusMove(counts(), { lane: "a", index: 2 }, "ArrowRight")).toEqual({ lane: "b", index: 0 })
    expect(boardFocusMove(counts(), { lane: "b", index: 0 }, "ArrowRight")).toBeNull()
    expect(boardFocusMove(counts(), { lane: "b", index: 0 }, "ArrowLeft")).toEqual({ lane: "a", index: 0 })
    expect(boardFocusMove(counts(), { lane: "a", index: 0 }, "End")).toEqual({ lane: "a", index: 2 })
  })
})

describe("boardMoveChoices", () => {
  test("offers up, down and every other lane", () => {
    expect(boardMoveChoices(counts(), { lane: "a", index: 1 }).map((c) => c.label)).toEqual([
      "Move up",
      "Move down",
      "Move to B",
      "Move to C",
    ])
    const first = boardMoveChoices(counts(), { lane: "a", index: 0 })
    expect(first.map((c) => c.kind)).toEqual(["down", "lane", "lane"])
    expect(first.find((c) => c.label === "Move to B")?.to).toEqual({ lane: "b", index: 1 })
    expect(boardMoveChoices(counts(), { lane: "b", index: 0 }).map((c) => c.label)).toEqual(["Move to A", "Move to C"])
    expect(boardMoveChoices(counts(), { lane: "z", index: 0 })).toEqual([])
  })
})
