import { describe, expect, test } from "bun:test"
import { forcePhone, root } from "@crow/kit"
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

  for (const phone of [false, true]) {
    test(`its menu is a ${phone ? "sheet on a phone" : "popover on a desktop"}`, async () => {
      forcePhone(phone)
      const m = mount(() => <EffortMenu value="medium" />)
      try {
        press(m.el.querySelector("[data-part=effort-menu]"))
        await tick()
        expect(document.querySelector(".cr-choice")?.getAttribute("data-presentation")).toBe(phone ? "sheet" : "popover")
      } finally {
        m.dispose()
        forcePhone(null)
      }
    })
  }
})
