import { check, openPage, type Spec } from "../spec"

export const specs: Spec[] = [
  {
    name: "effort menu picks a level (a sheet on a phone)",
    async run(c) {
      await openPage(c, "pickers")
      const btn = c.page.locator("[data-part=effort-menu]")
      await btn.click()
      const menu = c.page.locator(".cr-choice")
      await menu.waitFor()
      const presentation = await menu.getAttribute("data-presentation")
      check(presentation === (c.size === "phone" ? "sheet" : "popover"), `presentation ${presentation}`)
      await c.page.getByRole("menuitemradio", { name: /Max/ }).click()
      await c.page.waitForFunction(
        () => document.querySelector("[data-part=effort-menu]")?.getAttribute("aria-label") === "Effort: Max",
      )
    },
  },
]
