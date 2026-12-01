import { check, openPage, type Spec } from "../spec"

export const specs: Spec[] = [
  {
    name: "diff: unfolds lines, selects lines, shows word marks",
    async run(c) {
      await openPage(c, "diff")
      const view = c.page.locator("[data-demo=strings] [data-part=diff-view]")
      await view.waitFor()
      check((await view.locator("ins").count()) > 0 && (await view.locator("del").count()) > 0, "word marks")
      const mark = await view
        .locator("ins")
        .first()
        .evaluate((el) => getComputedStyle(el).backgroundColor)
      check(mark !== "rgba(0, 0, 0, 0)", `word mark has no fill: ${mark}`)

      const lines = await view.locator(".cr-diff__line").count()
      await view.getByRole("button", { name: /Show 3 unchanged lines/ }).click()
      await c.page.waitForFunction((n) => document.querySelectorAll("[data-demo=strings] .cr-diff__line").length === n + 3, lines)

      await view.getByRole("button", { name: "Select line 2" }).first().click()
      await view.getByRole("button", { name: "Select line 4" }).click({ modifiers: ["Shift"] })
      const picked = await c.page.locator("[data-demo=strings] [data-out=picked]").textContent()
      check(picked === "4 selected", `selection: ${picked}`)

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
        const scroll = first.locator(".cr-diffview__scroll")
        const [sw, cw] = await scroll.evaluate((el) => [el.scrollWidth, el.clientWidth])
        check(sw > cw, `long lines should scroll sideways (${sw} <= ${cw})`)
        const text = await first
          .locator(".cr-diff__text")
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
      check((await first.locator(".cr-diff").count()) === 0, "folded file hides its lines")
      await toggle.click()
      await first.locator(".cr-diff").waitFor()
    },
  },
  {
    name: "code editor: typing, Tab indent, undo",
    async run(c) {
      await openPage(c, "code-editor")
      const ta = c.page.locator("[data-demo=editor] textarea")
      await ta.waitFor()
      const value = () => ta.inputValue()
      const start = await value()

      // Type on the empty last line; the highlighted copy follows.
      await ta.click()
      await c.page.keyboard.press("Control+End")
      await c.page.keyboard.type("const x = 1")
      check((await value()) === `${start}const x = 1`, "typed text")
      await c.page.locator("[data-demo=editor] .cr-code-editor__view .sp-syn-k", { hasText: "const" }).last().waitFor()

      // Tab indents the line, Shift+Tab takes it back.
      await c.page.keyboard.press("Home")
      await c.page.keyboard.press("Tab")
      check((await value()).endsWith("\n  const x = 1"), `tab: ${JSON.stringify((await value()).slice(-16))}`)
      await c.page.keyboard.press("Shift+Tab")
      check((await value()).endsWith("\nconst x = 1"), "shift+tab")
      check(await ta.evaluate((el) => document.activeElement === el), "focus stays in the editor")

      // Enter keeps the indentation of the line.
      await c.page.keyboard.press("Tab")
      await c.page.keyboard.press("End")
      await c.page.keyboard.press("Enter")
      check((await value()).endsWith("\n  const x = 1\n  "), "enter keeps the indent")

      // The browser's undo takes back the edits, the indents included.
      for (let i = 0; i < 6; i++) await c.page.keyboard.press("Control+z")
      check((await value()) !== `${start}  const x = 1\n  `, "undo did nothing")
      for (let i = 0; i < 10; i++) await c.page.keyboard.press("Control+z")
      check((await value()) === start, `undo to the start: ${JSON.stringify((await value()).slice(-20))}`)

      // Escape, then Tab, leaves the editor.
      await c.page.keyboard.press("Escape")
      await c.page.keyboard.press("Tab")
      check(await ta.evaluate((el) => document.activeElement !== el), "escape then tab leaves")
    },
  },
  {
    name: "code editor: the copy lines up and the caret stays in view",
    async run(c) {
      await openPage(c, "code-editor")
      const ta = c.page.locator("[data-demo=editor] textarea")
      await ta.click()
      await c.page.keyboard.press("Control+End")
      await c.page.keyboard.type(`const long = '${"a long line ".repeat(16)}' // end`)
      const r = await c.page.evaluate(() => {
        const root = document.querySelector("[data-demo=editor]") as HTMLElement
        const t = root.querySelector("textarea") as HTMLTextAreaElement
        const scroll = root.querySelector(".cr-code-editor__scroll") as HTMLElement
        const lines = root.querySelectorAll(".cr-code-editor__view .sp-code__line")
        const last = lines[lines.length - 1]?.querySelector(".sp-code__text") as HTMLElement
        const cs = getComputedStyle(t)
        return {
          // Where the textarea's text starts and where the copy's does, from the stack's left edge.
          taLeft: parseFloat(cs.paddingLeft),
          copyLeft: last.getBoundingClientRect().left - t.getBoundingClientRect().left,
          taHeight: t.scrollHeight,
          boxHeight: t.clientHeight,
          scrolled: scroll.scrollLeft,
          lineCount: lines.length,
          textLines: t.value.split("\n").length,
          fontPx: parseFloat(cs.fontSize),
        }
      })
      check(Math.abs(r.taLeft - r.copyLeft) < 1, `text starts at ${r.taLeft}px, the copy at ${r.copyLeft}px`)
      check(r.taHeight <= r.boxHeight + 1, `textarea scrolls on its own (${r.taHeight} > ${r.boxHeight})`)
      check(r.lineCount === r.textLines, `copy has ${r.lineCount} lines, text ${r.textLines}`)
      check(r.scrolled > 0, "the caret's line scrolled into view")
      if (c.size === "phone") check(r.fontPx >= 16, `phone font ${r.fontPx}px zooms on focus`)
    },
  },
  {
    name: "code editor: read-only selects but does not change",
    async run(c) {
      await openPage(c, "code-editor")
      const ta = c.page.locator("[data-demo=readonly] textarea")
      const start = await ta.inputValue()
      await ta.click()
      await c.page.keyboard.type("x")
      await c.page.keyboard.press("Tab")
      check((await ta.inputValue()) === start, "read-only text changed")
    },
  },
]
