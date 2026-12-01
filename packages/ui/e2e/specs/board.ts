import type { Locator, Page } from "playwright-core"
import { check, openPage, type Spec } from "../spec"

const demo = (page: Page) => page.locator("[data-board-demo=lanes]")
const card = (page: Page, id: string) => demo(page).locator(`[data-card-id="${id}"]`)
const laneCards = (page: Page, lane: string) =>
  demo(page)
    .locator(`[data-lane-id="${lane}"] [data-card-id]`)
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.cardId))

async function center(l: Locator): Promise<{ x: number; y: number }> {
  const b = await l.boundingBox()
  if (!b) throw new Error("not visible")
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}

/** Drags with real pointer moves: down on `from`, a few steps to (x, y), up. */
async function drag(page: Page, from: Locator, to: { x: number; y: number }): Promise<void> {
  const a = await center(from)
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(a.x + 6, a.y + 6, { steps: 2 })
  await page.mouse.move(to.x, to.y, { steps: 12 })
  await page.mouse.up()
}

async function waitFor(page: Page, lane: string, want: string[]): Promise<void> {
  const deadline = Date.now() + 3000
  let got: unknown[] = []
  while (Date.now() < deadline) {
    got = await laneCards(page, lane)
    if (JSON.stringify(got) === JSON.stringify(want)) return
    await page.waitForTimeout(50)
  }
  throw new Error(`${lane}: ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
}

export const specs: Spec[] = [
  {
    name: "board drags a card within its lane with the mouse",
    sizes: ["desktop"],
    async run(c) {
      await openPage(c, "board")
      await waitFor(c.page, "todo", ["web-137", "web-133", "web-131"])
      const last = await card(c.page, "web-131").boundingBox()
      if (!last) throw new Error("no card")
      // Mid-drag: a ghost follows the pointer and a slot shows where it lands.
      const a = await center(card(c.page, "web-137"))
      await c.page.mouse.move(a.x, a.y)
      await c.page.mouse.down()
      await c.page.mouse.move(a.x, a.y + 40, { steps: 4 })
      check(await demo(c.page).locator("[data-ghost]").count(), "no ghost while dragging")
      check(await demo(c.page).locator("[data-part=board-drop]").count(), "no drop slot while dragging")
      await c.page.mouse.move(last.x + last.width / 2, last.y + last.height - 4, { steps: 10 })
      await c.page.mouse.up()
      await waitFor(c.page, "todo", ["web-133", "web-131", "web-137"])
      check((await demo(c.page).locator("[data-ghost]").count()) === 0, "ghost left behind")
      // The click that ended the drag did not select the card.
      check((await card(c.page, "web-137").getAttribute("data-selected")) === null, "drag selected the card")
    },
  },
  {
    name: "board drags a card to another lane with the mouse",
    sizes: ["desktop"],
    async run(c) {
      await openPage(c, "board")
      const done = demo(c.page).locator('[data-lane-id="done"] .cr-board-lane__body')
      await done.scrollIntoViewIfNeeded()
      await drag(c.page, card(c.page, "web-142"), await center(done))
      await waitFor(c.page, "done", ["web-142"])
      await waitFor(c.page, "blocked", [])
      // And into the middle of a lane that has cards.
      const progress = demo(c.page).locator('[data-lane-id="progress"] .cr-board-lane__body')
      await progress.scrollIntoViewIfNeeded()
      const second = await card(c.page, "web-140").boundingBox()
      if (!second) throw new Error("no card")
      await drag(c.page, card(c.page, "web-137"), { x: second.x + second.width / 2, y: second.y + 6 })
      await waitFor(c.page, "progress", ["web-141", "web-137", "web-140"])
    },
  },
  {
    name: "board moves a card with the keyboard",
    async run(c) {
      await openPage(c, "board")
      await card(c.page, "web-141").focus()
      await c.page.keyboard.press("Space")
      check((await card(c.page, "web-141").getAttribute("data-grabbed")) !== null, "not grabbed")
      await c.page.keyboard.press("ArrowRight")
      await waitFor(c.page, "review", ["web-141", "web-139"])
      await c.page.keyboard.press("ArrowDown")
      await waitFor(c.page, "review", ["web-139", "web-141"])
      await c.page.keyboard.press("Space")
      await waitFor(c.page, "progress", ["web-140"])
      await waitFor(c.page, "review", ["web-139", "web-141"])
      check(
        await c.page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.cardId === "web-141"),
        "focus left the moved card",
      )
      // Escape puts a grabbed card back.
      await c.page.keyboard.press("Space")
      await c.page.keyboard.press("ArrowLeft")
      await waitFor(c.page, "progress", ["web-140", "web-141"])
      await c.page.keyboard.press("Escape")
      await waitFor(c.page, "review", ["web-139", "web-141"])
      await waitFor(c.page, "progress", ["web-140"])
    },
  },
  {
    name: "board moves a card from its menu after a long press (a sheet on a phone)",
    sizes: ["phone"],
    async run(c) {
      await openPage(c, "board")
      check((await demo(c.page).locator("[data-part=board]").getAttribute("data-stacked")) !== null, "not stacked on a phone")
      const target = card(c.page, "web-133")
      await target.scrollIntoViewIfNeeded()
      const p = await center(target)
      const cdp = await c.page.context().newCDPSession(c.page)
      const point = [{ x: p.x, y: p.y, id: 1, radiusX: 4, radiusY: 4, force: 1 }]
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point })
      await c.page.waitForTimeout(700)
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
      const menu = c.page.locator(".sp-menu[data-presentation]").filter({ hasText: "Move to Done" })
      await menu.waitFor()
      const presentation = await menu.getAttribute("data-presentation")
      check(presentation === "sheet", `presentation ${presentation}`)
      await c.page.getByRole("menuitem", { name: "Move to Done" }).tap()
      await waitFor(c.page, "done", ["web-133"])
      await waitFor(c.page, "todo", ["web-137", "web-131"])
      // A short tap selects instead of opening the menu.
      await card(c.page, "web-131").tap()
      await c.page.waitForFunction(() =>
        document.querySelector('[data-board-demo=lanes] [data-card-id="web-131"]')?.hasAttribute("data-selected"),
      )
    },
  },
]
