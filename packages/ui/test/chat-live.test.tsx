import { afterEach, describe, expect, test } from "bun:test"
import { root } from "@aiviarium/sparrow-client/ui"
import { createSignal, flush } from "solid-js"
import { ContextWidget, compactCount, drawnParts, RateWidget, sharePercent } from "../src"
import { mount } from "./util"

let mounted: Array<{ dispose: () => void }> = []
afterEach(() => {
  for (const m of mounted) m.dispose()
  mounted = []
})

const one = <T extends Element = HTMLElement>(sel: string, in_: ParentNode = document): T => {
  const el = in_.querySelector<T>(sel)
  if (!el) throw new Error(`no ${sel}`)
  return el
}
const texts = (sel: string, in_: ParentNode) => [...in_.querySelectorAll(sel)].map((n) => n.textContent)

describe("live helpers", () => {
  test("compactCount", () => {
    expect([999, 1234, 9_950, 124_000, 1_500_000, -2500].map(compactCount)).toEqual([
      "999",
      "1.2k",
      "10k",
      "124k",
      "1.5M",
      "-2.5k",
    ])
  })

  test("sharePercent clamps", () => {
    expect([sharePercent(124_000, 200_000), sharePercent(5, 0), sharePercent(-1, 10)]).toEqual([62, 100, 0])
  })

  test("drawnParts adds the free rest and its shares", () => {
    const parts = drawnParts(
      [
        { label: "System", value: 1_000 },
        { label: "Chat", value: 115_000 },
      ],
      200_000,
      compactCount,
    )
    expect(parts.map((p) => [p.label, p.display, p.share, p.free])).toEqual([
      ["System", "1k", "<1%", false],
      ["Chat", "115k", "58%", false],
      ["Free", "84k", "42%", true],
    ])
    expect(drawnParts([{ label: "A", value: 300 }], 200, String).map((p) => p.share)).toEqual(["100%"])
  })
})

describe("crow.context-widget@1", () => {
  const parts = [
    { label: "System", value: 9_000 },
    { label: "Chat", value: 115_000 },
  ]
  test("is a ring at row, one bar at sm, a legend at md and the full account at lg", () => {
    expect(root.parts.list().some((l) => l.name === "crow.context-widget@1")).toBe(true)
    const [size, setSize] = createSignal<"row" | "sm" | "md" | "lg">("row")
    const m = mount(() => <ContextWidget size={size()} used={124_000} total={200_000} parts={parts} />)
    mounted.push(m)
    const widget = () => one("[data-part=widget]", m.el)
    expect(widget().dataset.size).toBe("row")
    expect(one("[data-part=ring]", m.el).getAttribute("aria-valuenow")).toBe("62")
    expect(one(".sp-widget__value", m.el).textContent).toBe("62%")
    setSize("sm")
    flush()
    expect(widget().dataset.size).toBe("sm")
    expect(one("[data-part=context-segments]", m.el).dataset.labels).toBe("none")
    expect(one("[data-part=context-segments]", m.el).getAttribute("aria-label")).toBe("Context: System 9k, Chat 115k, Free 76k")
    setSize("md")
    flush()
    expect(one(".sp-widget__value", m.el).textContent).toBe("124k / 200k")
    expect(texts(".cr-segments__key", m.el)).toEqual(["System 9k", "Chat 115k", "Free 76k"])
    setSize("lg")
    flush()
    expect(one(".sp-widget__figure", m.el).textContent).toBe("62%")
    expect(texts(".cr-segments__name", m.el)).toEqual(["System", "Chat", "Free"])
    expect(texts(".cr-segments__share", m.el)).toEqual(["5%", "58%", "38%"])
  })

  test("is a plain bar without parts", () => {
    const m = mount(() => <ContextWidget used={50} total={200} hue="warn" />)
    mounted.push(m)
    expect(one("[data-part=widget]", m.el).dataset.size).toBe("md")
    expect(one("[data-part=widget]", m.el).dataset.hue).toBe("warn")
    expect(
      one("[data-part=progress] [role=progressbar], [data-part=progress][role=progressbar]", m.el).getAttribute("aria-valuenow"),
    ).toBe("25")
  })
})

describe("crow.rate-widget@1", () => {
  const values = Array.from({ length: 30 }, (_, i) => i + 1)
  const stats = [
    { label: "p50", value: "41" },
    { label: "Peak", value: "82" },
  ]
  test("is one line at row, the rate over the wave at md, and adds the readings at lg", () => {
    const [size, setSize] = createSignal<"row" | "md" | "lg" | undefined>("row")
    const m = mount(() => <RateWidget size={size()} title="Output" value="48" unit="tok/s" values={values} stats={stats} />)
    mounted.push(m)
    expect(one("[data-part=widget]", m.el).getAttribute("aria-label")).toBe("Output")
    expect(m.el.querySelectorAll(".sp-spark__bar")).toHaveLength(12)
    expect(one(".sp-widget__value", m.el).textContent).toBe("48tok/s")
    setSize(undefined)
    flush()
    expect(one("[data-part=widget]", m.el).dataset.size).toBe("md")
    expect(m.el.querySelectorAll(".sp-spark__bar")).toHaveLength(30)
    expect(one(".sp-widget__value", m.el).textContent).toBe("p50 41")
    expect(m.el.querySelector(".cr-live__stats")).toBeNull()
    setSize("lg")
    flush()
    expect(one(".sp-widget__eyebrow", m.el).textContent).toBe("Output")
    expect(texts(".cr-live__stats dt", m.el)).toEqual(["p50", "Peak"])
  })
})
