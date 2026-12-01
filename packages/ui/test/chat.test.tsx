import { describe, expect, test } from "bun:test"
import { root } from "@aiviarium/sparrow-client/ui"
import { EffortMenu } from "../src"
import { mount, press, tick } from "./util"

describe("crow.effort-menu@1", () => {
  test("is registered and shows the level", () => {
    expect(root.parts.list().some((l) => l.name === "crow.effort-menu@1")).toBe(true)
    const m = mount(() => <EffortMenu value="high" />)
    const btn = m.el.querySelector<HTMLButtonElement>("[data-part=effort-menu]")
    expect(btn?.getAttribute("aria-label")).toBe("Effort: High")
    expect(btn?.querySelectorAll(".cr-effort__bar--on").length).toBe(3)
    m.dispose()
  })

  test("picks another level from its menu", async () => {
    const picked: string[] = []
    const m = mount(() => <EffortMenu value="medium" onChange={(e) => picked.push(e)} />)
    press(m.el.querySelector("[data-part=effort-menu]"))
    await tick()
    const items = [...document.querySelectorAll<HTMLElement>("[role=menuitemradio]")]
    expect(items.map((i) => i.textContent)).toEqual([
      expect.stringContaining("Low"),
      expect.stringContaining("Medium"),
      expect.stringContaining("High"),
      expect.stringContaining("Max"),
    ])
    press(items[3])
    await tick()
    expect(picked).toEqual(["max"])
    m.dispose()
  })
})
