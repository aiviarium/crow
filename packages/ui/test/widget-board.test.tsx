import { afterEach, describe, expect, test } from "bun:test"
import { cell, root, useCell } from "@crow/kit"
import { act } from "react"
import {
  createWidgetBoard,
  moveWidget,
  newWidgetId,
  parseWidgetLayout,
  serializeWidgetLayout,
  stepWidget,
  WidgetBoard,
  WidgetBoardActions,
  type WidgetBoardState,
  type WidgetPlacement,
  WidgetRows,
  type WidgetType,
  WidgetZone,
  type WidgetZoneDef,
} from "../src"
import { mount, press, tick } from "./util"

let cleanup: Array<() => void> = []
afterEach(() => {
  for (const c of cleanup) c()
  cleanup = []
  document.body.innerHTML = ""
})

const one = (sel: string) => document.querySelector<HTMLElement>(sel)!
const all = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)]

const TYPES: Record<string, WidgetType<string>> = {
  context: {
    id: "context",
    label: "Context",
    icon: "activity",
    heights: [160, 240],
    render: (x, form) => <b data-form={form}>{x}</b>,
  },
  alerts: { id: "alerts", label: "Alerts", icon: "bell", live: () => false, render: () => <b>alerts</b> },
  screen: { id: "screen", label: "Screen", icon: "monitor", multiple: true, render: () => <b>screen</b> },
}
const ZONES: WidgetZoneDef[] = [
  { id: "side", label: "Side", forms: ["card", "line"], layout: "column" },
  { id: "bar", label: "Bar", forms: ["chip", "line"], layout: "row" },
]
const INITIAL: WidgetPlacement[] = [
  { id: "context", zone: "side" },
  { id: "alerts", zone: "side" },
]

function memory() {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }
}

function board(opts: { fit?: (z: string, w: number) => string; watch?: () => void } = {}) {
  const storage = memory()
  const b: WidgetBoardState<string> = createWidgetBoard<string>({
    types: TYPES,
    zones: ZONES,
    initial: INITIAL,
    storage,
    key: "widgets",
    context: () => "c-1",
    hideEmpty: true,
    fit: opts.fit,
  })
  const m = mount(() => {
    opts.watch?.()
    return (
      <WidgetBoard board={b}>
        <WidgetBoardActions board={b} />
        <WidgetZone board={b} zone="side" />
        <WidgetZone board={b} zone="bar" />
      </WidgetBoard>
    )
  })
  cleanup.push(m.dispose)
  return { b, storage }
}

const ids = (zone: string) =>
  all(`[data-part=widget-zone][data-zone=${zone}] > [data-part=widget-item]`).map((e) => e.dataset.widgetId)

describe("the widget model", () => {
  test("moves a placement to the end of a zone or before another, and steps it by one", () => {
    const l: WidgetPlacement[] = [
      { id: "a", zone: "x" },
      { id: "b", zone: "y" },
      { id: "c", zone: "y" },
    ]
    expect(moveWidget(l, "a", "y").map((p) => p.id)).toEqual(["b", "c", "a"])
    expect(moveWidget(l, "a", "y", "c").map((p) => `${p.id}:${p.zone}`)).toEqual(["b:y", "a:y", "c:y"])
    expect(stepWidget(l, [l[1]!, l[2]!], "c", -1).map((p) => p.id)).toEqual(["a", "c", "b"])
  })

  test("names a new instance after its type, numbered when the type is there already", () => {
    expect(newWidgetId([], "screen")).toBe("screen")
    expect(newWidgetId([{ id: "screen", zone: "x" }], "screen")).toBe("screen-2")
  })

  test("reads a stored layout back, keeping only well-formed placements", () => {
    const layout: WidgetPlacement[] = [
      { id: "a", zone: "x", x: 1, y: 2, w: 3, h: 4, form: "line", cfg: { on: true, mode: "fast" } },
    ]
    expect(parseWidgetLayout(serializeWidgetLayout(layout))).toEqual(layout)
    expect(parseWidgetLayout("not json")).toBeUndefined()
    expect(parseWidgetLayout('{"id":"a"}')).toBeUndefined()
    expect(
      parseWidgetLayout(
        JSON.stringify([
          { id: "a", zone: "x", form: "huge", x: "1", cfg: { n: 3 } },
          { id: "a", zone: "y" },
          { zone: "x" },
          null,
        ]),
      ),
    ).toEqual([{ id: "a", zone: "x" }])
  })
})

describe("crow.widget-board@1", () => {
  test("draws each zone's widgets in their zone's form, and leaves out an empty one outside editing", async () => {
    expect(root.parts.list().some((l) => l.name === "crow.widget-board@1")).toBe(true)
    board()
    await tick()
    expect(one("[data-part=widget-board]")).toBeTruthy()
    expect(ids("side")).toEqual(["context"])
    expect(one("[data-widget-id=context] b").getAttribute("data-form")).toBe("card")
    // An empty bar takes no room until editing.
    expect(one("[data-zone=bar]").hasAttribute("data-empty")).toBe(true)
  })

  test("Edit widgets shows the empty widget too, and its actions add, reset and end it", async () => {
    const { b } = board()
    await tick()
    expect(b.actions().map((a) => a.id)).toEqual(["widgets-edit"])
    press(all("[data-part=widget-board-actions] button").find((x) => x.textContent?.includes("Edit widgets")))
    await tick()
    expect(b.editing()).toBe(true)
    expect(ids("side")).toEqual(["context", "alerts"])
    expect(b.actions().map((a) => a.id)).toEqual(["widgets-add", "widgets-reset", "widgets-done"])
    // Add offers the types not placed yet, and those that may be placed more than once.
    expect(b.addable().map((t) => t.id)).toEqual(["screen"])
    act(() => {
      b.actions()[0]!.run("screen")
    })
    expect(b.layout().map((p) => p.id)).toEqual(["context", "alerts", "screen"])
    await tick()
    expect(b.settingsOf()).toBe("screen")
    act(() =>
      b
        .actions()
        .find((a) => a.id === "widgets-reset")!
        .run(),
    )
    expect(b.layout().map((p) => p.id)).toEqual(["context", "alerts"])
    act(() => {
      press(all("[data-part=widget-board-actions] button").find((x) => x.textContent === "Done"))
    })
    expect(b.editing()).toBe(false)
  })

  test("removing a widget from its menu takes it out of the layout", async () => {
    const { b } = board()
    await tick()
    act(() => {
      b.setEditing(true)
    })
    await tick()
    press(one("[data-widget-id=alerts] [data-part=menu]"))
    await tick()
    const remove = all("[role=menuitem]").find((m) => m.textContent?.includes("Remove"))
    expect(remove).toBeTruthy()
    press(remove)
    await tick(5)
    expect(b.layout().map((p) => p.id)).toEqual(["context"])
    expect(ids("side")).toEqual(["context"])
  })

  test("a widget moved to another zone takes that zone's form, and the layout is kept", async () => {
    const { b, storage } = board()
    await tick()
    act(() => {
      b.moveTo("context", "bar")
    })
    await tick()
    expect(ids("bar")).toEqual(["context"])
    expect(one("[data-widget-id=context] b").getAttribute("data-form")).toBe("chip")
    // A chip opens its card: it's a button.
    expect(one("[data-widget-id=context] .cr-witem__press").tagName).toBe("BUTTON")
    const kept = parseWidgetLayout(storage.m.get("widgets"))!
    expect(kept.find((p) => p.id === "context")?.zone).toBe("bar")
  })

  test("while editing a click on a widget opens its settings, which move it", async () => {
    const { b } = board()
    await tick()
    act(() => {
      b.setEditing(true)
    })
    await tick()
    act(() => {
      one("[data-widget-id=context]").dispatchEvent(new MouseEvent("click", { bubbles: true }))
    })
    await tick(4)
    expect(b.settingsOf()).toBe("context")
    const settings = one("[data-part=widget-settings]")
    expect(settings.textContent).toContain("Context")
    expect(settings.textContent).toContain("Place")
  })

  test("a right click opens the widget's menu: settings, order, removal and Edit widgets", async () => {
    const { b } = board()
    await tick()
    act(() => {
      one("[data-widget-id=context]").dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }),
      )
    })
    await tick()
    const labels = all("[role=menuitem]").map((m) => m.textContent?.trim())
    expect(labels).toEqual(["Settings", "Move earlier", "Move later", "Move to Bar", "Edit widgets", "Remove"])
    press(all("[role=menuitem]").find((m) => m.textContent?.includes("Settings")))
    await tick(20)
    expect(b.editing()).toBe(true)
    expect(b.settingsOf()).toBe("context")
  })

  test("fit shows a zone's widgets in another zone at a width, without changing the layout", async () => {
    const narrow = cell(false)
    const { b } = board({ fit: (z) => (narrow.peek() && z === "side" ? "bar" : z), watch: () => useCell(narrow) })
    await tick()
    act(() => narrow.set(true))
    await tick()
    expect(all("[data-zone=side]").length).toBe(0)
    expect(ids("bar")).toEqual(["context"])
    expect(b.layout()[0]!.zone).toBe("side")
  })

  test("a grid zone places new widgets in the first free cell and writes moves back", async () => {
    const b: WidgetBoardState<string> = createWidgetBoard<string>({
      types: { ...TYPES, screen: { ...TYPES.screen!, grid: { w: 6, h: 2 } } },
      zones: [{ id: "grid", label: "Dashboard", forms: ["card"], layout: "grid" }],
      initial: [{ id: "context", zone: "grid", x: 0, y: 0, w: 6, h: 2 }],
      context: () => "c-1",
    })
    const m = mount(() => (
      <WidgetBoard board={b}>
        <WidgetZone board={b} zone="grid" />
      </WidgetBoard>
    ))
    cleanup.push(m.dispose)
    await tick()
    act(() => {
      b.setEditing(true)
      b.add("screen")
    })
    await tick()
    expect(one("[data-part=widget-grid] [data-widget-id=screen]").getAttribute("data-grid")).toBe("6,0,6,2")
    act(() => {
      one("[data-part=widget-grid-item][data-widget-id=screen]").dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
      )
    })
    act(() => {
      one("[data-part=widget-grid-item][data-widget-id=context]").dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, shiftKey: true }),
      )
    })
    const ctx = b.layout().find((p) => p.id === "context")!
    expect([ctx.w, ctx.h]).toEqual([7, 2])
  })
})

describe("crow.widget-rows@1 and resizing", () => {
  test("a widget grown to a row draws in WidgetRows, and its zone keeps its place", async () => {
    const b: WidgetBoardState<string> = createWidgetBoard<string>({
      types: {
        approval: {
          id: "approval",
          label: "Approval",
          icon: "bell",
          expands: () => true,
          render: (_, form) => <b data-form={form}>approve</b>,
        },
      },
      zones: [{ id: "above", label: "Above", forms: ["chip"], layout: "row", grow: true }],
      initial: [{ id: "approval", zone: "above" }],
      context: () => "c-1",
    })
    const m = mount(() => (
      <WidgetBoard board={b}>
        <WidgetRows board={b} zones={["above"]} />
        <WidgetZone board={b} zone="above" />
      </WidgetBoard>
    ))
    cleanup.push(m.dispose)
    await tick()
    expect(one("[data-part=widget-rows] [data-widget-id=approval] b").getAttribute("data-form")).toBe("row")
    expect(ids("above")).toEqual([])
  })

  test("resizing steps through the forms and the heights the type declares, and nothing else", async () => {
    const { b } = board()
    await tick()
    act(() => {
      b.setEditing(true)
    })
    await tick()
    expect(one("[data-widget-id=context] [data-part=widget-item-resize]")).toBeTruthy()
    act(() => {
      b.setSize("context", "card", 160)
    })
    await tick()
    const item = one("[data-widget-id=context]")
    expect(item.style.height).toBe("160px")
    act(() => {
      b.setSize("context", "card", 190)
    })
    await tick()
    expect(item.style.height).toBe("")
    act(() => {
      b.setSize("context", "line")
    })
    await tick()
    expect(item.getAttribute("data-form")).toBe("line")
  })
})
