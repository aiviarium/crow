import { check, openPage, type Spec } from "../spec"

export const specs: Spec[] = [
  {
    name: "diff: unfolds lines, selects lines, shows word marks",
    async run(c) {
      await openPage(c, "diff")
      const view = c.page.locator("[data-demo=strings] [data-part=diff-view]")
      await view.waitFor()
      await view.locator(".cm-editor").waitFor()
      check((await view.locator(".cm-changedLine").count()) > 0, "changed lines")
      const mark = await view
        .locator(".cm-changedLine")
        .first()
        .evaluate((el) => getComputedStyle(el).backgroundColor)
      check(mark !== "rgba(0, 0, 0, 0)", `a changed line has no fill: ${mark}`)

      const lines = await view.locator(".cm-line").count()
      await view.locator(".cm-collapsedLines").first().click()
      await c.page.waitForFunction((n) => document.querySelectorAll("[data-demo=strings] .cm-line").length > n, lines)

      await view.locator(".cm-lineNumbers .cm-gutterElement", { hasText: /^2$/ }).click()
      await view.locator(".cm-lineNumbers .cm-gutterElement", { hasText: /^4$/ }).click({ modifiers: ["Shift"] })
      const picked = await c.page.locator("[data-demo=strings] [data-out=picked]").textContent()
      check(/^[3-9] selected$/.test(picked ?? ""), `selection: ${picked}`)

      if (c.size === "desktop") {
        await c.page.getByRole("button", { name: "Accept" }).click()
        await c.page.locator("[data-out=state]", { hasText: "Accepted" }).waitFor()
      }
    },
  },
  {
    name: "diff: layout switch, folding a file, no squeezed columns on a phone",
    async run(c) {
      await openPage(c, "diff")
      const files = c.page.locator("[data-demo=files] [data-part=diff-files]")
      await files.waitFor()
      await files.locator(".cm-editor").first().waitFor()
      const first = files.locator("[data-part=diff-view]").first()
      if (c.size === "desktop") {
        check((await first.getAttribute("data-mode")) === "split", "starts split")
        await files.getByRole("radio", { name: "Unified" }).click()
        await c.page.waitForFunction(
          () => document.querySelector("[data-demo=files] [data-part=diff-view]")?.getAttribute("data-mode") === "unified",
        )
      } else {
        // The page asks for split; a phone draws unified, without the switch, and long lines scroll sideways.
        check((await first.getAttribute("data-mode")) === "unified", "a phone is unified")
        check((await files.getByRole("radio", { name: "Split" }).count()) === 0, "no layout switch on a phone")
        await first.locator(".cm-editor").waitFor()
        const scroll = first.locator(".cr-cm-diff")
        const [sw, cw] = await scroll.evaluate((el) => [el.scrollWidth, el.clientWidth])
        check(sw > cw, `long lines should scroll sideways (${sw} <= ${cw})`)
        const text = await first
          .locator(".cm-line")
          .first()
          .evaluate((el) => el.getBoundingClientRect().width)
        check(text > 200, `text column squeezed to ${text}px`)
        const toggle = await first.locator(".cr-diffview__toggle").evaluate((el) => el.getBoundingClientRect().height)
        check(toggle >= 44, `file toggle is ${toggle}px tall`)
      }
      const toggle = first.locator(".cr-diffview__toggle")
      await toggle.click()
      await c.page.waitForFunction(
        () => document.querySelector("[data-demo=files] .cr-diffview__toggle")?.getAttribute("aria-expanded") === "false",
      )
      check((await first.locator(".cm-editor").count()) === 0, "folded file hides its lines")
      await toggle.click()
      await first.locator(".cm-editor").waitFor()
    },
  },
  {
    name: "code editor: typing, Tab indent, undo",
    async run(c) {
      await openPage(c, "code-editor")
      const content = c.page.locator("[data-demo=editor] .cm-content")
      await content.waitFor()
      const text = async () => ((await content.innerText()) as string).replace(/\u00a0/g, " ")
      const start = await text()

      // Type on the empty last line; the language's colours follow.
      await content.click()
      await c.page.keyboard.press("Control+End")
      await c.page.keyboard.type("const x = 1")
      check((await text()).endsWith("const x = 1"), "typed text")
      await c.page
        .locator("[data-demo=editor] .cm-line span", { hasText: /^const$/ })
        .last()
        .waitFor()

      // Tab indents the line, Shift+Tab takes it back.
      await c.page.keyboard.press("Home")
      await c.page.keyboard.press("Tab")
      check((await text()).endsWith("\n  const x = 1"), `tab: ${JSON.stringify((await text()).slice(-16))}`)
      await c.page.keyboard.press("Shift+Tab")
      check((await text()).endsWith("\nconst x = 1"), "shift+tab")
      check(await content.evaluate((el) => document.activeElement === el), "focus stays in the editor")

      // Enter after an opening bracket indents the next line.
      await c.page.keyboard.press("End")
      await c.page.keyboard.type(" = {")
      await c.page.keyboard.press("Enter")
      check((await text()).includes("{\n  "), "enter indents inside the brackets")

      // Undo takes back the edits, the indents included.
      for (let i = 0; i < 20; i++) await c.page.keyboard.press("Control+z")
      check((await text()) === start, `undo to the start: ${JSON.stringify((await text()).slice(-20))}`)

      // Escape, then Tab, leaves the editor.
      await c.page.keyboard.press("Escape")
      await c.page.keyboard.press("Tab")
      check(await content.evaluate((el) => !el.contains(document.activeElement)), "escape then tab leaves")
    },
  },
  {
    name: "code editor: a long line scrolls the editor, not the page",
    async run(c) {
      await openPage(c, "code-editor")
      const content = c.page.locator("[data-demo=editor] .cm-content")
      await content.click()
      await c.page.keyboard.press("Control+End")
      await c.page.keyboard.type(`const long = '${"a long line ".repeat(16)}' // end`)
      const r = await c.page.evaluate(() => {
        const root = document.querySelector("[data-demo=editor]") as HTMLElement
        const scroller = root.querySelector(".cm-scroller") as HTMLElement
        return {
          scrolled: scroller.scrollLeft,
          wider: scroller.scrollWidth > scroller.clientWidth,
          fontPx: Number.parseFloat(getComputedStyle(root.querySelector(".cm-content") as HTMLElement).fontSize),
        }
      })
      check(r.wider, "the long line should overflow the editor")
      check(r.scrolled > 0, "the caret's line scrolled into view")
      if (c.size === "phone") check(r.fontPx >= 16, `phone font ${r.fontPx}px zooms on focus`)
    },
  },
  {
    name: "code editor: read-only selects but does not change",
    async run(c) {
      await openPage(c, "code-editor")
      const content = c.page.locator("[data-demo=readonly] .cm-content")
      await content.waitFor()
      const start = await content.innerText()
      await c.page.locator("[data-demo=readonly] .cm-editor").click()
      await c.page.keyboard.type("x")
      await c.page.keyboard.press("Tab")
      check((await content.innerText()) === start, "read-only text changed")
    },
  },
]
