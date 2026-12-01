import type { Page } from "playwright-core"
import { check, openPage, type Spec, type SpecContext } from "../spec"

const live = "[data-demo=live]"
const field = (c: SpecContext, demo = live) => c.page.locator(`${demo} [data-part=composer-input]`)

/** The field's text as the composer reads it: a chip as U+FFFC. */
const flat = (page: Page, demo = live) =>
  page.evaluate((d) => {
    const el = document.querySelector(`${d} [data-part=composer-input]`) as HTMLElement
    let out = ""
    for (const n of Array.from(el.childNodes)) {
      if (n.nodeType === 3) out += n.nodeValue
      else if ((n as Element).hasAttribute?.("data-chip")) out += "\uFFFC"
    }
    return out
  }, demo)

/** Whether the selection is inside a chip. */
const caretInChip = (page: Page) =>
  page.evaluate(() => {
    const sel = window.getSelection()
    if (!sel?.rangeCount) return false

    const node = sel.getRangeAt(0).startContainer
    const el = node.nodeType === 1 ? (node as Element) : node.parentElement
    return Boolean(el?.closest("[data-chip]"))
  })

const menu = (c: SpecContext) => c.page.locator(".cr-composer-menu")
const highlighted = (c: SpecContext) => c.page.locator(".cr-composer-menu [role=option][data-highlighted]")

export const specs: Spec[] = [
  {
    name: "composer: typing, the / @ $ menus with arrows and Enter",
    async run(c) {
      await openPage(c, "composer")
      await field(c).click()
      await c.page.keyboard.type("/re")
      await menu(c).waitFor()
      check((await c.page.locator(".cr-composer-menu [role=option]").count()) === 5, "five /re commands")
      check((await highlighted(c).textContent())?.includes("review"), "first highlighted")
      await c.page.keyboard.press("ArrowDown")
      check((await highlighted(c).textContent())?.includes("refactor"), "arrow moved the highlight")
      await c.page.keyboard.press("Enter")
      await menu(c).waitFor({ state: "detached" })
      check((await c.page.locator(`${live} [data-chip][data-trigger="/"]`).textContent()) === "/refactor", "command chip")

      await c.page.keyboard.type("look at @use")
      await menu(c).waitFor()
      await c.page.keyboard.press("ArrowDown")
      check((await highlighted(c).textContent())?.includes("useTasks.test.ts"), "second mention highlighted")
      await c.page.keyboard.press("Enter")
      await menu(c).waitFor({ state: "detached" })
      await c.page.keyboard.type("then $rel")
      await menu(c).waitFor()
      await c.page.keyboard.press("Enter")
      await menu(c).waitFor({ state: "detached" })
      await c.page.keyboard.type("done")
      const text = await flat(c.page)
      check(text === "\uFFFC look at \uFFFC then \uFFFC done", `field reads ${JSON.stringify(text)}`)
      check((await c.page.locator(`${live} [data-chip]`).count()) === 3, "three chips")
    },
  },
  {
    name: "composer: the caret never enters a chip and one backspace removes it",
    async run(c) {
      await openPage(c, "composer")
      const demo = "[data-demo=chips]"
      const chip = c.page.locator(`${demo} [data-chip][data-trigger="@"][data-kind=file]`)
      // A click in the middle of a chip leaves the caret beside it, never inside.
      await chip.click()
      check(!(await caretInChip(c.page)), "caret entered the chip after a click")
      await c.page.keyboard.press("ArrowLeft")
      await c.page.keyboard.press("ArrowRight")
      check(!(await caretInChip(c.page)), "caret entered the chip with the arrows")
      const before = await flat(c.page, demo)
      const chipsBefore = await c.page.locator(`${demo} [data-chip]`).count()
      // The caret is right after the chip: one Backspace takes the whole chip out.
      await c.page.keyboard.press("Backspace")
      check((await c.page.locator(`${demo} [data-chip]`).count()) === chipsBefore - 1, "one backspace removed one chip")
      const after = await flat(c.page, demo)
      check(after.length === before.length - 1, `removed one position: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`)
      await c.page.keyboard.type("X")
      check((await flat(c.page, demo)).includes("in X with"), "typing goes on where the chip was")
    },
  },
  {
    name: "composer: Enter sends, Shift+Enter adds a line, a paste is plain text",
    async run(c) {
      await openPage(c, "composer")
      await field(c).click()
      await c.page.keyboard.type("one")
      await c.page.keyboard.press("Shift+Enter")
      await c.page.keyboard.type("two")
      check((await flat(c.page)) === "one\ntwo", `Shift+Enter: ${JSON.stringify(await flat(c.page))}`)
      // A rich paste keeps only its text.
      await field(c).evaluate((el) => {
        const dt = new DataTransfer()
        dt.setData("text/plain", " pasted\r\nline")
        dt.setData("text/html", "<b>pasted</b><div>line</div>")
        el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }))
      })
      check((await flat(c.page)) === "one\ntwo pasted\nline", `paste: ${JSON.stringify(await flat(c.page))}`)
      check((await field(c).locator("b, div").count()) === 0, "markup was pasted")
      await c.page.keyboard.press("Enter")
      await c.page.locator(`${live} [data-part=composer-log]`).filter({ hasText: "Sent: one" }).waitFor()
      // The pretend run starts: the field gives way to the running bar.
      await c.page.locator(`${live} [aria-label=Stop]`).waitFor()
    },
  },
  {
    name: "composer: on a phone the trigger list is a sheet and send is in reach",
    sizes: ["phone"],
    async run(c) {
      await openPage(c, "composer")
      await field(c).tap()
      await c.page.keyboard.type("look at @")
      await menu(c).waitFor()
      check((await menu(c).getAttribute("data-presentation")) === "sheet", "menu is not a sheet")
      const sheet = await menu(c).boundingBox()
      const box = await c.page.locator(`${live} .cr-composer__box`).boundingBox()
      check(sheet && box && Math.abs(sheet.width - box.width) < 2, "sheet spans the composer")
      check(sheet && box && sheet.y + sheet.height <= box.y + 1, "sheet sits on the composer's top edge")
      const row = await c.page.locator(".cr-composer-menu [role=option]").first().boundingBox()
      check(row && row.height >= 44, `row is ${row?.height}px tall`)
      await c.page.locator(".cr-composer-menu [role=option]", { hasText: "Sarah Chen" }).tap()
      await menu(c).waitFor({ state: "detached" })
      check((await c.page.locator(`${live} [data-chip][data-kind=person]`).count()) === 1, "person chip")
      const send = c.page.locator(`${live} [data-part=composer-send]`)
      const s = await send.boundingBox()
      check(s && s.x >= 0 && s.x + s.width <= 375 && s.width >= 36, `send at ${JSON.stringify(s)}`)
      await send.tap()
      await c.page.locator(`${live} [data-part=composer-log]`).filter({ hasText: "Sent: look at @Sarah Chen" }).waitFor()
    },
  },
]
