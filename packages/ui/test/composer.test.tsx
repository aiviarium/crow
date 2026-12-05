import { afterEach, describe, expect, test } from "bun:test"
import { cell, forcePhone, root, useCell } from "@crow/kit"
import { act } from "react"
import {
  Composer,
  ComposerAttachments,
  ComposerOptions,
  type ComposerProps,
  type ComposerSubmit,
  type ComposerValue,
} from "../src"
import { flatOffset, flatText, selectFlat, selectionFlat } from "../src/composer/editor"
import { mount, tick } from "./util"

let cleanup: Array<() => void> = []
const track = <T extends { dispose: () => void }>(m: T): T => {
  cleanup.push(m.dispose)
  return m
}
afterEach(() => {
  for (const c of cleanup) c()
  cleanup = []
  document.body.innerHTML = ""
})

// ---------- DOM helpers: what typing, keys and clicks do ----------

const all = <T extends Element = HTMLElement>(selector: string): T[] => Array.from(document.querySelectorAll<T>(selector))
function one<T extends Element = HTMLElement>(selector: string, within: ParentNode = document): T {
  const el = within.querySelector<T>(selector)
  if (!el) throw new Error(`no element for ${selector}`)
  return el
}
const editorOf = (within: ParentNode = document) => one<HTMLDivElement>("[data-part=composer-input]", within)

function key(el: Element, k: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init })
  act(() => {
    el.dispatchEvent(event)
  })
  return event
}
function click(el: Element): void {
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
  })
}
/** Puts the caret at a flat position of the field (chips count 1) and focuses it. */
function placeCaret(el: HTMLElement, flat = Number.POSITIVE_INFINITY, end = flat): void {
  act(() => {
    el.focus()
    selectFlat(el, flat, end)
    document.dispatchEvent(new Event("selectionchange"))
  })
}
/** What typing does to the DOM: insert text at the caret (replacing a selection), then fire `input`. */
function typeText(el: HTMLElement, text: string): void {
  act(() => el.focus())
  const sel = window.getSelection() as Selection
  if (sel.rangeCount === 0 || !el.contains(sel.getRangeAt(0).startContainer)) placeCaret(el)
  const range = sel.getRangeAt(0)
  const start = flatOffset(el, range.startContainer, range.startOffset)
  range.deleteContents()
  range.insertNode(document.createTextNode(text))
  el.normalize()
  selectFlat(el, start + text.length)
  act(() => {
    el.dispatchEvent(new InputEvent("input", { inputType: "insertText", data: text, bubbles: true }))
    document.dispatchEvent(new Event("selectionchange"))
  })
}
const settle = () => tick(5)

// ---------- fixtures ----------

const commands = [
  { id: "review", label: "review", description: "Review the current changes", group: "Workspace" },
  { id: "refactor", label: "refactor", description: "Restructure the selected code", group: "Workspace" },
  { id: "reset", label: "reset", description: "Clear the conversation", group: "Built-in" },
]
const mentions = [
  { id: "f1", label: "useTasks.ts", description: "app/src/hooks", kind: "file" as const, group: "Files" },
  { id: "p1", label: "Sarah Chen", description: "sarah · Design", kind: "person" as const, group: "People" },
]
const skills = [{ id: "rn", label: "release-notes", description: "Turn merged changes into notes" }]

const options = () => all("[role=option]").filter((o) => !o.hidden)
const listbox = () => document.querySelector("[role=listbox]")
const chips = () => all("[data-chip]")
const text = (value: string): ComposerValue[number] => ({ type: "text", text: value })
const chip = (trigger: "/" | "@" | "$", id: string, label: string, extra: object = {}): ComposerValue[number] => ({
  type: "chip",
  trigger,
  id,
  label,
  ...extra,
})

/** A composer that records every reported value. */
function setup(props: Partial<ComposerProps> = {}) {
  const values: ComposerValue[] = []
  const sent: ComposerSubmit[] = []
  const picks: string[] = []
  const m = track(
    mount(() => (
      <Composer
        commands={commands}
        mentions={mentions}
        skills={skills}
        onValueChange={(v) => values.push(v)}
        onSubmit={(s) => sent.push(s)}
        onPick={(p) => picks.push(`${p.trigger}${p.item.id}`)}
        {...props}
      />
    )),
  )
  return { ...m, values, sent, picks, editor: () => editorOf(), last: () => values[values.length - 1] }
}

describe("crow.composer@1 menus", () => {
  test("is registered", () => {
    expect(root.parts.list().some((l) => l.name === "crow.composer@1")).toBe(true)
    expect(root.parts.list().some((l) => l.name === "crow.composer-attachments@1")).toBe(true)
  })

  test("/ at the start of a line opens the command menu, filters as you type and Enter inserts a chip", async () => {
    const { editor, picks, last } = setup()
    typeText(editor(), "/re")
    await settle()
    expect(options().map((o) => o.querySelector(".cr-composer-menu__name")?.textContent)).toEqual([
      "/review",
      "/refactor",
      "/reset",
    ])
    typeText(editor(), "f")
    await settle()
    expect(options()).toHaveLength(1)
    expect(one(".cr-composer-menu__match").textContent).toBe("ref")
    key(editor(), "Enter")
    await settle()
    expect(last()).toEqual([chip("/", "refactor", "refactor"), text(" ")])
    expect(picks).toEqual(["/refactor"])
    expect(listbox()).toBeNull()
    expect(chips()).toHaveLength(1)
    expect(chips()[0]?.textContent).toBe("/refactor")
  })

  test("arrow keys move the highlighted option and aria-activedescendant follows", async () => {
    const { editor } = setup()
    typeText(editor(), "/")
    await settle()
    expect(options()[0]?.getAttribute("aria-selected")).toBe("true")
    key(editor(), "ArrowDown")
    await settle()
    expect(options()[1]?.getAttribute("aria-selected")).toBe("true")
    expect(editor().getAttribute("aria-activedescendant")).toBe(options()[1]?.id)
    key(editor(), "ArrowUp")
    key(editor(), "ArrowUp")
    await settle()
    expect(options()[2]?.getAttribute("aria-selected")).toBe("true")
  })

  test("@ opens mentions after a space, with tabs by group; picking replaces only the word", async () => {
    const { editor, last } = setup()
    typeText(editor(), "look at @use")
    await settle()
    expect(all(".cr-composer-menu__tab").map((t) => t.textContent)).toEqual(["All", "Files", "People"])
    expect(options()).toHaveLength(1)
    click(options()[0] as HTMLElement)
    await settle()
    expect(last()).toEqual([text("look at "), chip("@", "f1", "useTasks.ts", { kind: "file" }), text(" ")])
    expect(editor().textContent).toBe("look at useTasks.ts ")
    // The caret is after the space that follows the chip, so typing goes on from there.
    expect(selectionFlat(editor())).toEqual({ start: 10, end: 10 })
  })

  test("a tab narrows the menu to its group", async () => {
    const { editor } = setup()
    typeText(editor(), "@")
    await settle()
    expect(options()).toHaveLength(2)
    click(all(".cr-composer-menu__tab").find((t) => t.textContent === "People") as HTMLElement)
    await settle()
    expect(options().map((o) => o.textContent)).toEqual([expect.stringContaining("Sarah Chen")])
  })

  test("a person chip shows initials and a file chip an icon", async () => {
    const { editor } = setup({
      defaultValue: [chip("@", "p1", "Sarah Chen", { kind: "person" }), chip("@", "f1", "a.ts", { kind: "file" })],
    })
    await settle()
    expect(chips()[0]?.querySelector(".sp-avatar")?.textContent).toBe("SC")
    expect(chips()[1]?.querySelector("svg")).not.toBeNull()
    expect(editor().querySelectorAll("[data-chip]")).toHaveLength(2)
  })

  test("$ opens skills; Escape dismisses the menu without clearing the text", async () => {
    const { editor, last } = setup()
    typeText(editor(), "then $re")
    await settle()
    expect(options()).toHaveLength(1)
    key(editor(), "Escape")
    await settle()
    expect(listbox()).toBeNull()
    expect(last()).toEqual([text("then $re")])
  })

  test("no menu for a / in the middle of a line, or for a trigger with no items", async () => {
    const { editor } = setup({ mentions: [] })
    typeText(editor(), "and/or")
    await settle()
    expect(listbox()).toBeNull()
    typeText(editor(), " see @x")
    await settle()
    expect(listbox()).toBeNull()
  })

  test("a / after a chip on the same line is not a command", async () => {
    const { editor } = setup({ defaultValue: [chip("@", "f1", "a.ts", { kind: "file" }), text(" ")] })
    await settle()
    placeCaret(editor())
    typeText(editor(), "/re")
    await settle()
    expect(listbox()).toBeNull()
  })

  test("onQuery reports the text after a trigger as it is typed", async () => {
    const queries: Array<string | null> = []
    const { editor } = setup({ onQuery: (q) => queries.push(q ? `${q.trigger}${q.query}` : null) })
    typeText(editor(), "@sa")
    await settle()
    typeText(editor(), " ")
    await settle()
    expect(queries).toEqual(["@sa", null])
  })
})

describe("crow.composer@1 chips", () => {
  const withChip = (extra: Partial<ComposerProps> = {}) =>
    setup({ defaultValue: [text("see "), chip("@", "f1", "useTasks.ts", { kind: "file" }), text(" now")], ...extra })

  test("a chip is atomic and reads back as one segment between text segments", async () => {
    const { editor, values } = withChip()
    await settle()
    expect(chips()).toHaveLength(1)
    expect(chips()[0]?.getAttribute("contenteditable")).toBe("false")
    expect(editor().textContent).toBe("see useTasks.ts now")
    typeText(editor(), "!")
    await settle()
    expect(values.at(-1)).toEqual([text("see "), chip("@", "f1", "useTasks.ts", { kind: "file" }), text(" now!")])
  })

  test("the caret cannot enter a chip: a selection inside one moves to its edge", async () => {
    const { editor } = withChip()
    await settle()
    act(() => editor().focus())
    const inner = (chips()[0] as HTMLElement).lastChild as Text
    const range = document.createRange()
    range.setStart(inner, 3)
    range.collapse(true)
    const sel = window.getSelection() as Selection
    sel.removeAllRanges()
    sel.addRange(range)
    act(() => {
      document.dispatchEvent(new Event("selectionchange"))
    })
    expect(selectionFlat(editor())).toEqual({ start: 5, end: 5 })
    expect((window.getSelection() as Selection).getRangeAt(0).startContainer).not.toBe(inner)
  })

  test("one backspace right after a chip removes the whole chip, and the caret stays where it was", async () => {
    const { editor, values } = withChip({ defaultValue: [text("see "), chip("@", "f1", "useTasks.ts", { kind: "file" })] })
    await settle()
    placeCaret(editor())
    expect(selectionFlat(editor())).toEqual({ start: 5, end: 5 })
    const event = key(editor(), "Backspace")
    await settle()
    expect(event.defaultPrevented).toBe(true)
    expect(chips()).toHaveLength(0)
    expect(values.at(-1)).toEqual([text("see ")])
    expect(selectionFlat(editor())).toEqual({ start: 4, end: 4 })
  })

  test("Delete right before a chip removes it", async () => {
    const { editor, values } = withChip()
    await settle()
    placeCaret(editor(), 4)
    key(editor(), "Delete")
    await settle()
    expect(chips()).toHaveLength(0)
    expect(values.at(-1)).toEqual([text("see  now")])
  })

  test("Backspace after the space that follows a chip leaves the chip for the next key", async () => {
    const { editor } = withChip()
    await settle()
    placeCaret(editor(), 6)
    const event = key(editor(), "Backspace")
    expect(event.defaultPrevented).toBe(false)
    expect(chips()).toHaveLength(1)
  })

  test("a chip with no neighbours can still be removed and typed around", async () => {
    const { editor, values } = setup({ defaultValue: [chip("/", "review", "review")] })
    await settle()
    placeCaret(editor())
    typeText(editor(), "x")
    await settle()
    expect(values.at(-1)).toEqual([chip("/", "review", "review"), text("x")])
    placeCaret(editor(), 1)
    key(editor(), "Backspace")
    await settle()
    expect(values.at(-1)).toEqual([text("x")])
  })

  test("undo and redo step over chip picks and typing", async () => {
    const { editor, values } = setup()
    typeText(editor(), "/rev")
    await settle()
    key(editor(), "Enter")
    await settle()
    expect(chips()).toHaveLength(1)
    const undo = new InputEvent("beforeinput", { inputType: "historyUndo", cancelable: true, bubbles: true })
    act(() => {
      editor().dispatchEvent(undo)
    })
    await settle()
    expect(undo.defaultPrevented).toBe(true)
    expect(chips()).toHaveLength(0)
    expect(values.at(-1)).toEqual([text("/rev")])
    act(() => {
      editor().dispatchEvent(new InputEvent("beforeinput", { inputType: "historyRedo", cancelable: true, bubbles: true }))
    })
    await settle()
    expect(chips()).toHaveLength(1)
  })
})

describe("crow.composer@1 value", () => {
  test("is controlled when set: an outside change draws the field again and keeps the caret", async () => {
    const value = cell<ComposerValue>([text("one two")])
    track(mount(() => <Composer value={useCell(value)} onValueChange={(v) => value.set(v)} />))
    await settle()
    placeCaret(editorOf(), 3)
    act(() => value.set([text("one two"), chip("$", "rn", "release-notes")]))
    await settle()
    expect(chips()).toHaveLength(1)
    expect(selectionFlat(editorOf())).toEqual({ start: 3, end: 3 })
  })

  test("typing in a controlled composer reports the new value and does not rebuild the DOM", async () => {
    const value = cell<ComposerValue>([text("hi")])
    track(mount(() => <Composer value={useCell(value)} onValueChange={(v) => value.set(v)} />))
    await settle()
    const node = editorOf().firstChild
    typeText(editorOf(), " there")
    await settle()
    expect(value.peek()).toEqual([text("hi there")])
    expect(editorOf().firstChild).toBe(node)
  })

  test("Enter sends the value and the text; a chip alone is not blank; an uncontrolled composer clears", async () => {
    const { editor, sent } = setup()
    const send = one<HTMLButtonElement>("button[aria-label=Send]")
    expect(send.disabled).toBe(true)
    typeText(editor(), "/re")
    await settle()
    key(editor(), "Enter")
    await settle()
    expect(send.disabled).toBe(false)
    typeText(editor(), "the changes")
    await settle()
    key(editor(), "Enter")
    expect(sent).toHaveLength(1)
    expect(sent[0]?.text).toBe("/review the changes")
    expect(sent[0]?.value).toEqual([chip("/", "review", "review"), text(" the changes")])
    await settle()
    expect(editor().textContent).toBe("")
    expect(send.disabled).toBe(true)
  })

  test("Shift+Enter adds a line and does not send", async () => {
    const { editor, sent, last } = setup()
    typeText(editor(), "one")
    const event = key(editor(), "Enter", { shiftKey: true })
    await settle()
    expect(event.defaultPrevented).toBe(true)
    expect(sent).toEqual([])
    typeText(editor(), "two")
    await settle()
    expect(last()).toEqual([text("one\ntwo")])
    expect(flatText(editor())).toBe("one\ntwo")
  })

  test("a blank composer shows the placeholder, and typing hides it", async () => {
    const { editor } = setup({ placeholder: "Ask the team…" })
    expect(one(".cr-composer__placeholder").textContent).toBe("Ask the team…")
    typeText(editor(), "x")
    await settle()
    expect(document.querySelector(".cr-composer__placeholder")).toBeNull()
  })

  test("a disabled composer is not editable and sends nothing", async () => {
    const { editor, sent } = setup({ disabled: true, defaultValue: [text("hi")] })
    await settle()
    expect(editor().getAttribute("contenteditable")).toBe("false")
    expect(one<HTMLButtonElement>("button[aria-label=Send]").disabled).toBe(true)
    key(editor(), "Enter")
    expect(sent).toEqual([])
  })
})

describe("crow.composer@1 paste and drop", () => {
  const paste = (el: HTMLElement, data: Record<string, string>) => {
    const dt = new DataTransfer()
    for (const [type, value] of Object.entries(data)) dt.setData(type, value)
    const event = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })
    act(() => {
      el.dispatchEvent(event)
    })
    return event
  }

  test("pastes plain text only, with line breaks normalised, at the caret", async () => {
    const { editor, values } = setup({ defaultValue: [text("ab")] })
    await settle()
    placeCaret(editor(), 1)
    const event = paste(editor(), { "text/plain": "X\r\nY", "text/html": "<b>X</b><div>Y</div>" })
    await settle()
    expect(event.defaultPrevented).toBe(true)
    expect(values.at(-1)).toEqual([text("aX\nYb")])
    expect(editor().querySelector("b, div")).toBeNull()
    expect(selectionFlat(editor())).toEqual({ start: 4, end: 4 })
  })

  test("replaces the selection, including chips inside it", async () => {
    const { editor, values } = setup({ defaultValue: [text("a "), chip("@", "f1", "x.ts", { kind: "file" }), text(" b")] })
    await settle()
    placeCaret(editor(), 1, 4)
    paste(editor(), { "text/plain": "-" })
    await settle()
    expect(values.at(-1)).toEqual([text("a-b")])
  })

  test("pasting markup as text does not create elements, and a paste with no text does nothing", async () => {
    const { editor, values } = setup()
    paste(editor(), { "text/plain": "<script>alert(1)</script>" })
    await settle()
    expect(editor().querySelector("script")).toBeNull()
    expect(values.at(-1)).toEqual([text("<script>alert(1)</script>")])
    const before = values.length
    paste(editor(), { "text/html": "<b>only html</b>" })
    await settle()
    expect(values.length).toBe(before)
  })

  test("a pasted slash does not become a chip, but the menu opens as for typing", async () => {
    const { editor, last } = setup()
    act(() => editor().focus())
    paste(editor(), { "text/plain": "/re" })
    await settle()
    expect(last()).toEqual([text("/re")])
    expect(chips()).toHaveLength(0)
    expect(options().length).toBe(3)
  })

  test("formatting keys and rich drops are refused", async () => {
    const { editor, last } = setup({ defaultValue: [text("hi")] })
    await settle()
    const bold = new InputEvent("beforeinput", { inputType: "formatBold", cancelable: true, bubbles: true })
    act(() => {
      editor().dispatchEvent(bold)
    })
    expect(bold.defaultPrevented).toBe(true)
    const dt = new DataTransfer()
    dt.setData("text/plain", "dropped")
    placeCaret(editor())
    const drop = new InputEvent("beforeinput", { inputType: "insertFromDrop", dataTransfer: dt, cancelable: true, bubbles: true })
    act(() => {
      editor().dispatchEvent(drop)
    })
    await settle()
    expect(drop.defaultPrevented).toBe(true)
    expect(last()).toEqual([text("hidropped")])
  })
})

describe("crow.composer@1 composition", () => {
  const compose = (el: HTMLElement, data: string) => {
    const node = el.firstChild as Text
    node.nodeValue = data
    selectFlat(el, data.length)
    act(() => {
      el.dispatchEvent(new InputEvent("input", { inputType: "insertCompositionText", data, isComposing: true, bubbles: true }))
    })
  }

  test("Enter that confirms a candidate neither sends nor picks, and the value follows when composition ends", async () => {
    const { editor, sent, values } = setup()
    typeText(editor(), "/")
    await settle()
    expect(options().length).toBeGreaterThan(0)
    act(() => {
      editor().dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }))
    })
    compose(editor(), "/にほ")
    const enter = key(editor(), "Enter", { isComposing: true })
    expect(enter.defaultPrevented).toBe(false)
    const key229 = key(editor(), "Process", { keyCode: 229 })
    expect(key229.defaultPrevented).toBe(false)
    expect(sent).toEqual([])
    expect(chips()).toHaveLength(0)
    compose(editor(), "/日本")
    act(() => {
      editor().dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "/日本" }))
    })
    await settle()
    expect(values.at(-1)).toEqual([text("/日本")])
    expect(sent).toEqual([])
  })

  test("a value that arrives from outside during composition does not rebuild the field", async () => {
    const value = cell<ComposerValue>([text("a")])
    track(mount(() => <Composer value={useCell(value)} onValueChange={() => {}} />))
    await settle()
    const node = editorOf().firstChild as Text
    act(() => {
      editorOf().dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }))
    })
    node.nodeValue = "あ"
    act(() => value.set([text("elsewhere")]))
    await settle()
    expect(editorOf().firstChild).toBe(node)
    expect(node.nodeValue).toBe("あ")
  })

  test("a virtual keyboard's Enter (insertParagraph) sends", async () => {
    const { editor, sent } = setup({ defaultValue: [text("hello")] })
    await settle()
    const event = new InputEvent("beforeinput", { inputType: "insertParagraph", cancelable: true, bubbles: true })
    act(() => {
      editor().dispatchEvent(event)
    })
    expect(event.defaultPrevented).toBe(true)
    expect(sent).toHaveLength(1)
  })
})

describe("crow.composer@1 states", () => {
  test("running shows the stop bar; Stop and Escape both call onStop", async () => {
    let stops = 0
    track(mount(() => <Composer running runningLabel="Running tests…" onStop={() => stops++} />))
    expect(document.querySelector("[data-part=composer-input]")).toBeNull()
    expect(document.body.textContent).toContain("Running tests…")
    click(one("button[aria-label=Stop]"))
    key(one("[data-part=composer]"), "Escape")
    expect(stops).toBe(2)
  })

  test("working keeps the field: the round button stops while empty and sends once something is typed", async () => {
    let stops = 0
    const sent: unknown[] = []
    track(mount(() => <Composer working onStop={() => stops++} onSubmit={(v) => sent.push(v)} />))
    expect(document.querySelector("[data-part=composer-input]")).not.toBeNull()
    expect(document.querySelector("button[aria-label=Send]")).toBeNull()
    click(one("[data-part=composer-stop]"))
    expect(stops).toBe(1)
    typeText(editorOf(), "also run the tests")
    await settle()
    expect(document.querySelector("[data-part=composer-stop]")).toBeNull()
    click(one("button[aria-label=Send]"))
    expect(sent.length).toBe(1)
    expect(stops).toBe(1)
  })

  test("the typed text survives a run: the field comes back with the value", async () => {
    const running = cell(false)
    const value = cell<ComposerValue>([text("draft "), chip("$", "rn", "release-notes")])
    track(mount(() => <Composer running={useCell(running)} value={useCell(value)} onValueChange={(v) => value.set(v)} />))
    await settle()
    act(() => running.set(true))
    await settle()
    act(() => running.set(false))
    await settle()
    expect(editorOf().textContent).toBe("draft $release-notes")
    expect(chips()).toHaveLength(1)
  })

  test("dictation states: idle mic, recording with timer and finish, transcribing, blocked", async () => {
    const calls: string[] = []
    const state = cell<"idle" | "recording" | "transcribing" | "blocked">("idle")
    track(
      mount(() => (
        <Composer
          dictation={{
            state: useCell(state),
            elapsed: 7,
            level: 0.5,
            onStart: () => calls.push("start"),
            onFinish: () => calls.push("finish"),
            onCancel: () => calls.push("cancel"),
            onOpenSettings: () => calls.push("settings"),
          }}
        />
      )),
    )
    click(one("button[aria-label='Start dictation']"))
    act(() => state.set("recording"))
    await settle()
    expect(one("[data-part=dictation]").textContent).toContain("0:07")
    expect(document.querySelector("button[aria-label=Send]")).toBeNull()
    click(one("button[aria-label='Finish dictation']"))
    click(one("button[aria-label='Cancel dictation']"))
    act(() => state.set("transcribing"))
    await settle()
    expect(one("[data-part=dictation]").textContent).toContain("Transcribing")
    expect(one<HTMLButtonElement>("button[aria-label=Transcribing]").disabled).toBe(true)
    act(() => state.set("blocked"))
    await settle()
    expect(one("[data-part=dictation]").closest("[data-part=composer-notice]")).not.toBeNull()
    click(all("button").find((b) => b.textContent === "Open settings") as HTMLElement)
    expect(calls).toEqual(["start", "finish", "cancel", "settings"])
  })
})

describe("crow.composer@1 bottom row", () => {
  test("draws the app's controls at its start and its end", () => {
    const { el } = track(
      mount(() => <Composer tools={<b data-test="start">start</b>} toolsEnd={<b data-test="end">end</b>} onSubmit={() => {}} />),
    )
    const bar = one(".cr-composer__bar", el)
    const start = one("[data-part=composer-tools]", bar)
    const end = one("[data-part=composer-tools-end]", bar)
    expect(start.textContent).toBe("start")
    expect(end.textContent).toBe("end")
    expect(start.compareDocumentPosition(end) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test("shows the model, mode and effort pickers when given", () => {
    const { el } = track(
      mount(() => (
        <Composer
          models={[{ id: "deep", label: "Deep" }]}
          modes={[{ id: "ask", label: "Ask" }]}
          effort="medium"
          onEffortChange={() => {}}
        />
      )),
    )
    expect(one("[data-part=composer-choice][aria-label='Model: Deep']", el)).toBeDefined()
    expect(one("[data-part=composer-choice][aria-label='Mode: Ask']", el)).toBeDefined()
    expect(one("[data-part=effort-menu]", el).textContent).toContain("Medium")
  })
})

describe("crow.composer@1 on a phone", () => {
  test("model, mode and effort are one control that opens a sheet of choices", async () => {
    forcePhone(true)
    try {
      const picked: string[] = []
      track(
        mount(() => (
          <Composer
            models={[
              { id: "deep", label: "Deep" },
              { id: "fast", label: "Fast" },
            ]}
            model="deep"
            onModelChange={(id) => picked.push(id)}
            effort="high"
            onEffortChange={(e) => picked.push(e)}
          />
        )),
      )
      expect(document.querySelector("[data-part=composer-choice]")).toBeNull()
      const options = one("[data-part=composer-options]")
      expect(options.getAttribute("aria-label")).toBe("Options: Deep, High")
      click(options)
      await settle()
      // Click the choice's label: happy-dom runs a label's activation before React's handler can cancel it, so a
      // click on the radio itself would reach the hidden input twice.
      const fast = all("[role=radio]")
        .map((r) => r.closest("label"))
        .find((l) => l?.textContent?.includes("Fast"))
      click(fast as HTMLElement)
      await settle()
      expect(picked).toEqual(["fast"])
    } finally {
      forcePhone(null)
    }
  })
})

describe("crow.composer-options@1", () => {
  const settings = (picked: string[]) => [
    {
      label: "Model",
      options: [
        { id: "deep", label: "Deep" },
        { id: "fast", label: "Fast" },
      ],
      value: "deep",
      onChange: (id: string) => picked.push(`model:${id}`),
    },
    {
      label: "Mode",
      options: [
        { id: "ask", label: "Ask first" },
        { id: "plan", label: "Plan" },
      ],
      value: "ask",
      onChange: (id: string) => picked.push(`mode:${id}`),
    },
    { label: "Empty", options: [] },
  ]

  test("is a picker for each setting where there is room, and nothing for a setting with no choices", () => {
    const { el } = track(mount(() => <ComposerOptions settings={settings([])} />))
    expect(all("[data-part=composer-choice]").map((b) => b.getAttribute("aria-label"))).toEqual([
      "Model: Deep",
      "Mode: Ask first",
    ])
    expect(el.querySelector("[data-part=composer-options]")).toBeNull()
  })

  test("is one button on a phone that names the first choice and opens a sheet with all of them", async () => {
    forcePhone(true)
    try {
      const picked: string[] = []
      track(mount(() => <ComposerOptions settings={settings(picked)} />))
      expect(document.querySelector("[data-part=composer-choice]")).toBeNull()
      const options = one("[data-part=composer-options]")
      expect(options.textContent).toBe("Deep")
      expect(options.getAttribute("aria-label")).toBe("Options: Model Deep, Mode Ask first")
      click(options)
      await settle()
      const plan = all("[role=radio]")
        .map((r) => r.closest("label"))
        .find((l) => l?.textContent?.includes("Plan"))
      click(plan as HTMLElement)
      await settle()
      expect(picked).toEqual(["mode:plan"])
    } finally {
      forcePhone(null)
    }
  })

  test("draws nothing without a setting", () => {
    const { el } = track(mount(() => <ComposerOptions settings={[]} />))
    expect(el.innerHTML).toBe("")
  })
})

describe("crow.composer-attachments@1", () => {
  test("draws a chip for a file and a thumbnail for an image, each with a remove button", () => {
    const removed: string[] = []
    const { el } = track(
      mount(() => (
        <ComposerAttachments
          attachments={[
            { id: "a", name: "plan.md" },
            { id: "b", name: "shot.png", kind: "image", preview: "data:image/png;base64,AA==" },
          ]}
          onRemove={(id) => removed.push(id)}
        />
      )),
    )
    expect(one("img[alt='shot.png']", el)).toBeDefined()
    expect(el.textContent).toContain("plan.md")
    click(one("button[aria-label='Remove shot.png']", el))
    click(one(".sp-chip__remove", el))
    expect(removed).toEqual(["b", "a"])
  })

  test("attachments alone are a message: Send is enabled without text, and sends them", async () => {
    const sent: ComposerSubmit[] = []
    const files = [
      { id: "a", name: "pic.png", kind: "image" as const },
      { id: "b", name: "plan.md" },
    ]
    track(mount(() => <Composer attachments={files} onSubmit={(s) => sent.push(s)} />))
    const send = one<HTMLButtonElement>("button[aria-label=Send]")
    expect(send.disabled).toBe(false)
    click(send)
    expect(sent).toHaveLength(1)
    expect(sent[0]!.text).toBe("")
    expect(sent[0]!.attachments.map((a) => a.id)).toEqual(["a", "b"])
    // Enter sends them too.
    key(editorOf(), "Enter")
    expect(sent).toHaveLength(2)
  })

  test("without text or attachments Send stays disabled, and a disabled composer sends nothing", async () => {
    const sent: ComposerSubmit[] = []
    track(mount(() => <Composer onSubmit={(s) => sent.push(s)} />))
    expect(one<HTMLButtonElement>("button[aria-label=Send]").disabled).toBe(true)
    key(editorOf(), "Enter")
    expect(sent).toEqual([])
    cleanup.pop()?.()
    track(mount(() => <Composer disabled attachments={[{ id: "a", name: "plan.md" }]} onSubmit={(s) => sent.push(s)} />))
    expect(one<HTMLButtonElement>("button[aria-label=Send]").disabled).toBe(true)
    expect(sent).toEqual([])
  })

  test("attachments only: a working composer sends them instead of stopping", async () => {
    let stops = 0
    const sent: ComposerSubmit[] = []
    track(
      mount(() => (
        <Composer working attachments={[{ id: "a", name: "pic.png" }]} onStop={() => stops++} onSubmit={(s) => sent.push(s)} />
      )),
    )
    expect(document.querySelector("[data-part=composer-stop]")).toBeNull()
    click(one("button[aria-label=Send]"))
    expect(sent).toHaveLength(1)
    expect(stops).toBe(0)
  })

  test("the composer passes removals through", async () => {
    const removed: string[] = []
    track(mount(() => <Composer attachments={[{ id: "a", name: "plan.md" }]} onRemoveAttachment={(id) => removed.push(id)} />))
    click(one("[data-part=composer-attachments] .sp-chip__remove"))
    expect(removed).toEqual(["a"])
  })
})
