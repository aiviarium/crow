import type { Page } from "playwright-core"
import { check, openPage, type Spec, settled } from "../spec"

const grid = (c: { page: Page }, demo: string) => c.page.locator(`[data-demo=${demo}] [data-part=widget-grid]`)
const cellOf = (c: { page: Page }, demo: string, id: string) =>
  grid(c, demo).locator(`[data-widget-id=${id}]`).getAttribute("data-grid")
const order = (c: { page: Page }, demo: string) =>
  c.page.evaluate(
    (d) =>
      [...document.querySelectorAll<HTMLElement>(`[data-demo=${d}] [data-part=widget-grid-item]`)]
        .map((el) => ({ id: el.dataset.widgetId!, top: el.getBoundingClientRect().top }))
        .sort((a, b) => a.top - b.top)
        .map((x) => x.id),
    demo,
  )

async function edit(c: { page: Page }, demo: string) {
  await c.page.locator(`[data-demo=${demo}]`).getByRole("button", { name: "Edit widgets" }).click()
  await c.page.locator(`[data-demo=${demo}] [data-part=widget-grid][data-editing]`).waitFor()
}

export const specs: Spec[] = [
  {
    name: "widget grid moves and resizes a widget with the mouse",
    sizes: ["desktop"],
    async run(c) {
      await openPage(c, "widget-grid")
      await edit(c, "grid")
      const item = grid(c, "grid").locator("[data-widget-id=context]")
      const box = (await item.boundingBox())!
      const cols = (await grid(c, "grid").boundingBox())!.width / 12
      // Drag Context four columns right, onto Cost: Cost is pushed below it.
      await c.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await c.page.mouse.down()
      await c.page.mouse.move(box.x + box.width / 2 + cols * 2, box.y + box.height / 2, { steps: 4 })
      await c.page.mouse.move(box.x + box.width / 2 + cols * 4, box.y + box.height / 2, { steps: 4 })
      await c.page.mouse.up()
      check((await cellOf(c, "grid", "context")) === "4,0,4,2", `context at ${await cellOf(c, "grid", "context")}`)
      check((await cellOf(c, "grid", "cost"))?.split(",")[1] === "2", `cost at ${await cellOf(c, "grid", "cost")}`)
      // Resize it from its corner: two columns wider, one row taller.
      const handle = item.locator("[data-part=widget-grid-resize]")
      const h = (await handle.boundingBox())!
      await c.page.mouse.move(h.x + h.width / 2, h.y + h.height / 2)
      await c.page.mouse.down()
      await c.page.mouse.move(h.x + cols * 2, h.y + 84, { steps: 6 })
      await c.page.mouse.up()
      const size = (await cellOf(c, "grid", "context"))?.split(",").slice(2).join(",")
      check(size === "6,3", `context size ${size}`)
    },
  },
  {
    name: "widget grid moves and resizes with the keyboard",
    sizes: ["desktop"],
    async run(c) {
      await openPage(c, "widget-grid")
      await edit(c, "grid")
      const item = grid(c, "grid").locator("[data-widget-id=uptime]")
      await item.focus()
      await c.page.keyboard.press("ArrowRight")
      await c.page.keyboard.press("ArrowRight")
      check((await cellOf(c, "grid", "uptime")) === "2,2,6,2", `uptime at ${await cellOf(c, "grid", "uptime")}`)
      await c.page.keyboard.press("Shift+ArrowRight")
      await c.page.keyboard.press("Shift+ArrowDown")
      check((await cellOf(c, "grid", "uptime")) === "2,2,7,3", `uptime at ${await cellOf(c, "grid", "uptime")}`)
      // Focus stays on the item it moved.
      check(await item.evaluate((el) => el === document.activeElement), "focus left the item")
    },
  },
  {
    name: "widget grid stacks in one column and reorders without a drag",
    async run(c) {
      await openPage(c, "widget-grid")
      // The Stacked demo is stacked at any width; on a phone the Dashboard one is too.
      const demos = c.size === "phone" ? ["grid", "stacked"] : ["stacked"]
      for (const demo of demos) {
        const g = grid(c, demo)
        check(await g.evaluate((el) => el.hasAttribute("data-stacked")), `${demo} not stacked`)
        const gw = (await g.boundingBox())!.width
        const iw = (await g.locator("[data-widget-id=context]").boundingBox())!.width
        check(Math.abs(gw - iw) < 2, `${demo}: item ${iw} wide in a grid ${gw} wide`)
      }
      const demo = c.size === "phone" ? "grid" : "stacked"
      if (demo === "grid") await edit(c, "grid")
      check(
        JSON.stringify(await order(c, demo)) === JSON.stringify(["context", "cost", "tests", "uptime"]),
        `order ${await order(c, demo)}`,
      )
      const later = c.page.getByRole("button", { name: "Move Context later" }).filter({ visible: true }).first()
      const box = (await later.boundingBox())!
      if (c.size === "phone") check(box.width >= 44 && box.height >= 44, `Move button ${box.width}x${box.height}`)
      await later.click()
      await c.page.waitForTimeout(100)
      check(
        JSON.stringify(await order(c, demo)) === JSON.stringify(["cost", "context", "tests", "uptime"]),
        `after Move later: ${await order(c, demo)}`,
      )
      await grid(c, demo).locator("[data-widget-id=uptime]").focus()
      await c.page.keyboard.press("ArrowUp")
      await c.page.waitForTimeout(100)
      check(
        JSON.stringify(await order(c, demo)) === JSON.stringify(["cost", "context", "uptime", "tests"]),
        `after ArrowUp: ${await order(c, demo)}`,
      )
      // Items never overlap.
      const overlaps = await c.page.evaluate((d) => {
        const r = [...document.querySelectorAll(`[data-demo=${d}] [data-part=widget-grid-item]`)].map((e) =>
          e.getBoundingClientRect(),
        )
        return r.some((a, i) => r.some((b, j) => i !== j && a.top < b.bottom - 1 && b.top < a.bottom - 1))
      }, demo)
      check(!overlaps, "stacked items overlap")
    },
  },
  {
    name: "widget board adds and removes a widget",
    async run(c) {
      await openPage(c, "widget-board")
      const demo = c.page.locator("[data-demo=grid-zone]")
      await demo.getByRole("button", { name: "Edit widgets" }).click()
      // Its menu opens below it: bring the demo to the top of the window first.
      await demo.evaluate((el) => el.scrollIntoView({ block: "start" }))
      await demo.getByRole("button", { name: "Add widget" }).click()
      const uptime = c.page.getByRole("menuitem", { name: /Uptime/ })
      await uptime.waitFor()
      // On a phone a sheet scrolls into place: let it land.
      await settled(c, uptime)
      await uptime.click()
      await demo.locator("[data-part=widget-grid-item][data-widget-id=uptime]").waitFor()
      // The new widget's settings open, a sheet on a phone.
      const settings = c.page.locator("[data-part=widget-settings]")
      await settings.waitFor()
      const presentation = await settings.getAttribute("data-presentation")
      check(presentation === (c.size === "phone" ? "sheet" : "popover"), `settings presentation ${presentation}`)
      await settings.getByRole("button", { name: "Remove Uptime" }).click()
      await demo.locator("[data-part=widget-grid-item][data-widget-id=uptime]").waitFor({ state: "detached" })
      // Remove from a widget's menu too.
      await demo.locator("[data-widget-id=tests] [data-part=menu]").click()
      await c.page.getByRole("menuitem", { name: "Remove" }).click()
      await demo.locator("[data-part=widget-grid-item][data-widget-id=tests]").waitFor({ state: "detached" })
      await demo.getByRole("button", { name: "Done" }).click()
      check((await demo.locator("[data-part=widget-grid-item]").count()) === 2, "two widgets left")
    },
  },
  {
    name: "widget board drags a widget from the column to the bar",
    sizes: ["desktop"],
    async run(c) {
      await openPage(c, "widget-board")
      const demo = c.page.locator("[data-demo=column-bar]")
      await demo.getByRole("button", { name: "Edit widgets" }).click()
      const cost = demo.locator("[data-zone=side] [data-widget-id=cost]")
      const from = (await cost.boundingBox())!
      const bar = (await demo.locator("[data-zone=bar]").boundingBox())!
      await c.page.mouse.move(from.x + 40, from.y + 30)
      await c.page.mouse.down()
      await c.page.mouse.move(from.x + 60, from.y + 40, { steps: 3 })
      await c.page.mouse.move(bar.x + bar.width - 20, bar.y + bar.height / 2, { steps: 8 })
      await c.page.locator(".cr-wboard__ghost").waitFor()
      await c.page.mouse.up()
      await demo.locator("[data-zone=bar] [data-widget-id=cost][data-form=chip]").waitFor()
      check((await demo.locator("[data-zone=side] [data-widget-id=cost]").count()) === 0, "cost still in the column")
      // A drop is not also a click: no settings open.
      check((await c.page.locator("[data-part=widget-settings]:visible").count()) === 0, "settings opened on drop")
    },
  },
  {
    name: "widget board moves a widget to another zone from its menu",
    sizes: ["phone"],
    async run(c) {
      await openPage(c, "widget-board")
      const demo = c.page.locator("[data-demo=column-bar]")
      await demo.getByRole("button", { name: "Edit widgets" }).click()
      const more = demo.locator("[data-widget-id=cost] [data-part=menu]")
      const box = (await more.boundingBox())!
      check(box.width >= 44 && box.height >= 44, `menu button ${box.width}x${box.height}`)
      await more.click()
      await c.page.getByRole("menuitem", { name: "Move to Bar" }).click()
      await demo.locator("[data-zone=bar] [data-widget-id=cost]").waitFor()
    },
  },
]
