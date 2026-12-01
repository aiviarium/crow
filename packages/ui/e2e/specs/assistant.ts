// The writing assistant on the playground's ProseMirror editor: select text, open it (Mod-J or the Assist button),
// pick an action or type one, watch the answer stream in, then accept or discard it; with the keyboard alone; and as a
// sheet on a phone.
//
// The playground serves ProseMirror (one shared copy) through its import map; Crow's bundle leaves it out.

import { check, openPage, type Spec, type SpecContext } from "../spec"

async function openEditor(c: SpecContext): Promise<void> {
  await openPage(c, "writing-assistant")
  await c.page.locator(".cr-assist-demo__editor .ProseMirror").waitFor()
}

const editorText = (c: SpecContext) =>
  c.page.locator(".cr-assist-demo__editor .ProseMirror").evaluate((el) => (el as HTMLElement).innerText)

/** Selects the first `n` characters of the editor's first paragraph, as a person's drag would. */
async function selectStart(c: SpecContext, n: number): Promise<void> {
  await c.page.locator(".cr-assist-demo__editor .ProseMirror").evaluate((el, n) => {
    const text = el.querySelector("p")?.firstChild as Text
    const range = document.createRange()
    range.setStart(text, 0)
    range.setEnd(text, n)
    ;(el as HTMLElement).focus()
    const sel = getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)
  }, n)
  // ProseMirror reads the DOM selection on selectionchange.
  await c.page.waitForTimeout(50)
}

const overlay = (c: SpecContext) => c.page.locator("[data-part=writing-assistant]")
const accept = (c: SpecContext) => overlay(c).getByRole("button", { name: "Accept" })

export const specs: Spec[] = [
  {
    name: "assistant: Mod-J on a selection, an action streams, Accept replaces it",
    sizes: ["desktop"],
    async run(c) {
      await openEditor(c)
      await c.page.locator(".cr-assist-demo__editor p").first().getByText("Teh writing").waitFor()
      await c.page
        .locator(".cr-assist-demo__editor p")
        .first()
        .dblclick({ position: { x: 8, y: 8 } })
      await c.page.keyboard.press("Control+j")
      await overlay(c).waitFor()
      check((await overlay(c).getAttribute("data-presentation")) === "popover", "a popover on a desktop")
      check(await c.page.locator(".cr-assist-range").count(), "the selection is marked in the editor")
      check(
        await c.page.evaluate(() => !!document.activeElement?.closest("[data-part=writing-assistant]")),
        "the focus moves into the assistant",
      )
      await overlay(c).getByRole("button", { name: "Fix spelling and grammar" }).click()
      await overlay(c).getByRole("status").getByText("Writing…").waitFor()
      check(await c.page.locator(".cr-assist-range--old").count(), "the old text is struck through while the answer comes")
      await c.page.waitForFunction(() => (document.querySelector(".cr-assist__new")?.textContent ?? "").length > 0)
      await accept(c).waitFor()
      check((await overlay(c).locator(".cr-assist__new").textContent()) === "The", "the streamed answer")
      await accept(c).click()
      await overlay(c).waitFor({ state: "hidden" })
      const text = await editorText(c)
      check(text.startsWith("The writing assistant"), `accepted: ${text.slice(0, 40)}`)
      check(
        await c.page.evaluate(() => document.activeElement?.classList.contains("ProseMirror")),
        "the focus is back in the editor",
      )
    },
  },
  {
    name: "assistant: keyboard only, a typed instruction, Mod+Enter accepts, Escape closes",
    sizes: ["desktop"],
    async run(c) {
      await openEditor(c)
      await selectStart(c, 3)
      await c.page.keyboard.press("Control+j")
      await overlay(c).waitFor()
      await c.page.keyboard.type("make it formal")
      await c.page.keyboard.press("Enter")
      await accept(c).waitFor()
      // Once the answer ends the focus is on Accept.
      await c.page.waitForFunction(() => document.activeElement?.textContent?.trim() === "Accept")
      await c.page.keyboard.press("Control+Enter")
      await overlay(c).waitFor({ state: "hidden" })
      const text = await editorText(c)
      check(text.startsWith("The. (make it formal.)"), `accepted: ${text.slice(0, 40)}`)
      // Escape closes it and leaves the text alone.
      await selectStart(c, 3)
      await c.page.keyboard.press("Control+j")
      await overlay(c).waitFor()
      await c.page.keyboard.press("Escape")
      await overlay(c).waitFor({ state: "hidden" })
      check((await editorText(c)) === text, "Escape changed nothing")
      check(!(await c.page.locator(".cr-assist-range").count()), "the mark is gone")
    },
  },
  {
    name: "assistant: Discard keeps the text; a failure shows and Try again is offered",
    sizes: ["desktop"],
    async run(c) {
      await openEditor(c)
      const before = await editorText(c)
      await selectStart(c, 20)
      await c.page.getByRole("button", { name: "Assist" }).click()
      await overlay(c).waitFor()
      await overlay(c).getByRole("button", { name: "Improve writing" }).click()
      await accept(c).waitFor()
      await overlay(c).getByRole("button", { name: "Discard" }).click()
      await overlay(c).waitFor({ state: "hidden" })
      check((await editorText(c)) === before, "Discard changed nothing")
      await selectStart(c, 20)
      await c.page.keyboard.press("Control+j")
      await overlay(c).waitFor()
      await c.page.keyboard.type("fail now")
      await c.page.keyboard.press("Enter")
      await overlay(c).locator(".cr-assist__error").waitFor()
      check(await overlay(c).getByRole("button", { name: "Try again" }).isVisible(), "Try again after a failure")
      check(!(await accept(c).count()), "no Accept after a failure")
      // A press outside doesn't throw the answer away.
      await c.page.mouse.click(4, 4)
      await c.page.waitForTimeout(100)
      check(await overlay(c).isVisible(), "still open after a press outside")
    },
  },
  {
    name: "assistant: a sheet on a phone, opened from the Assist button",
    sizes: ["phone"],
    async run(c) {
      await openEditor(c)
      await selectStart(c, 3)
      await c.page.getByRole("button", { name: "Assist" }).tap()
      await overlay(c).waitFor()
      check((await overlay(c).getAttribute("data-presentation")) === "sheet", "a sheet on a phone")
      const action = overlay(c).getByRole("button", { name: "Fix spelling and grammar" })
      const box = await action.boundingBox()
      check(box && box.height >= 44, `touch-sized actions (${box?.height})`)
      await action.tap()
      await accept(c).waitFor()
      const acc = await accept(c).boundingBox()
      check(acc && acc.height >= 44, `touch-sized Accept (${acc?.height})`)
      await accept(c).tap()
      await overlay(c).waitFor({ state: "hidden" })
      const text = await editorText(c)
      check(text.startsWith("The writing"), `accepted: ${text.slice(0, 30)}`)
    },
  },
]
