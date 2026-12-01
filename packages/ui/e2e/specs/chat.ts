import { check, openPage, type Spec } from "../spec"

const count = (c: Parameters<Spec["run"]>[0]) => c.page.locator(".cr-viewer__count").textContent()

export const specs: Spec[] = [
  {
    name: "media viewer steps with the arrow keys and closes on Escape",
    sizes: ["desktop"],
    async run(c) {
      await openPage(c, "media")
      const tile = c.page.locator("[data-layout=grid] .cr-media__tile").nth(1)
      await tile.click()
      const viewer = c.page.locator("[data-part=media-viewer-dialog]")
      await viewer.waitFor()
      check((await viewer.getAttribute("data-presentation")) === "dialog", "a dialog on a desktop")
      check((await count(c)) === "2 of 6", `opened at ${await count(c)}`)
      await c.page.keyboard.press("ArrowRight")
      await c.page.waitForFunction(() => document.querySelector(".cr-viewer__count")?.textContent === "3 of 6")
      await c.page.keyboard.press("ArrowLeft")
      await c.page.keyboard.press("ArrowLeft")
      await c.page.keyboard.press("ArrowLeft")
      await c.page.waitForFunction(() => document.querySelector(".cr-viewer__count")?.textContent === "1 of 6")
      await c.page.getByRole("button", { name: "Next image" }).click()
      await c.page.waitForFunction(() => document.querySelector(".cr-viewer__count")?.textContent === "2 of 6")
      await c.page.keyboard.press("Escape")
      await viewer.waitFor({ state: "detached" })
      const focused = await c.page.evaluate(() => document.activeElement?.getAttribute("aria-label"))
      check(focused === "Open Layout 2", `focus went back to ${focused}`)
    },
  },
  {
    name: "media viewer is a sheet on a phone and a swipe steps",
    sizes: ["phone"],
    async run(c) {
      await openPage(c, "media")
      await c.page.locator("[data-layout=grid] .cr-media__tile").first().click()
      const viewer = c.page.locator("[data-part=media-viewer-dialog]")
      await viewer.waitFor()
      check((await viewer.getAttribute("data-presentation")) === "sheet", "a sheet on a phone")
      check(!(await c.page.locator(".cr-viewer__nav").first().isVisible()), "no arrow buttons on a phone")
      // Let the sheet finish sliding up.
      await c.page.waitForFunction(
        () => (document.querySelector("[data-part=media-viewer-dialog]")?.getBoundingClientRect().top ?? 999) < 100,
      )
      const box = await c.page.locator(".cr-viewer__stage").boundingBox()
      check(box, "the stage has a box")
      if (!box) return
      const y = box.y + box.height / 2
      // A sideways swipe, as touch events on the stage.
      await c.page.locator(".cr-viewer__stage").evaluate(
        (stage, at) => {
          const fire = (type: string, x: number) => {
            const t = new Touch({ identifier: 1, target: stage, clientX: x, clientY: at.y })
            stage.dispatchEvent(
              new TouchEvent(type, {
                bubbles: true,
                cancelable: true,
                touches: type === "touchend" ? [] : [t],
                changedTouches: [t],
              }),
            )
          }
          fire("touchstart", at.x + 120)
          fire("touchmove", at.x + 40)
          fire("touchend", at.x - 20)
        },
        { x: box.x + box.width / 2 - 50, y },
      )
      await c.page.waitForFunction(() => document.querySelector(".cr-viewer__count")?.textContent === "2 of 6")
      await c.page.getByRole("button", { name: "Close" }).click()
      await viewer.waitFor({ state: "detached" })
    },
  },
  {
    name: "a tool step opens its output and the approval decides",
    async run(c) {
      await openPage(c, "chat")
      const step = c.page.locator("[data-part=tool-step][data-status=error] button")
      check((await step.getAttribute("aria-expanded")) === "false", "starts closed")
      await step.click()
      await c.page.waitForFunction(
        () => document.querySelector("[data-part=tool-step][data-status=error] button")?.getAttribute("aria-expanded") === "true",
      )
      check(await c.page.getByText("moves completed tasks last").first().isVisible(), "output shows")
      const card = c.page.locator("[data-part=approval-card]").first()
      const allow = card.getByRole("button", { name: "Allow", exact: true })
      const box = await allow.boundingBox()
      if (c.size === "phone") check(box && box.height >= 44, `Allow is ${box?.height}px tall`)
      await allow.click()
      await c.page.waitForFunction(
        () => document.querySelector("[data-part=approval-card]")?.getAttribute("data-decision") === "allowed",
      )
    },
  },
]
