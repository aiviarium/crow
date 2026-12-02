import { afterEach, describe, expect, test } from "bun:test"
import { root } from "@crow/kit"
import { Schema, Slice } from "prosemirror-model"
import { EditorState, TextSelection } from "prosemirror-state"
import { EditorView } from "prosemirror-view"
import { act } from "react"
import {
  AI_ACTIONS,
  AI_COPY_DEFAULTS,
  type AiRequest,
  actionsFor,
  createAssistSession,
  matchesShortcut,
  paragraphsOf,
  requestContext,
  WritingAssistant,
  WritingAssistantPanel,
  WritingSuggestion,
} from "../src"
import { fakeAnswer, fakeHandler } from "../src/assistant/fake"
import { assistantPlugin, assistantState, closeAssistant, openAssistant } from "../src/assistant/plugin"
import { mount, press, tick } from "./util"

const schema = new Schema({
  nodes: {
    doc: { content: "paragraph+" },
    paragraph: { content: "text*", parseDOM: [{ tag: "p" }], toDOM: () => ["p", 0] },
    text: {},
  },
})

const docOf = (...paras: string[]) =>
  schema.node(
    "doc",
    null,
    paras.map((t) => schema.node("paragraph", null, t ? [schema.text(t)] : [])),
  )

const textOf = (view: EditorView) => view.state.doc.textBetween(0, view.state.doc.content.size, "\n")

/** A handler that answers with `parts`, one per macrotask, and records what it was asked. */
/** Sends one chunk and then stays open until the request is aborted. */
function hanging(asked: AiRequest[]) {
  return async function* (req: AiRequest) {
    asked.push(req)
    yield "a"
    await new Promise((r) => req.signal.addEventListener("abort", r, { once: true }))
  }
}

function scripted(parts: string[], asked: AiRequest[] = []) {
  return async function* (req: AiRequest) {
    asked.push(req)
    for (const p of parts) {
      await new Promise((r) => setTimeout(r, 0))
      if (req.signal.aborted) return
      yield p
    }
  }
}

const button = (name: string, scope: ParentNode = document) =>
  [...scope.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === name)

afterEach(() => {
  for (const el of document.querySelectorAll(".cr-assist-host, .sp-ui")) el.remove()
})

describe("assistant logic", () => {
  test("a request's context is the range and the text around it", () => {
    const doc = docOf("One two three.", "Four five.")
    // "two" is 5..8 in the first paragraph (position 1 is its start).
    const c = requestContext(doc, 5, 8)
    expect(c).toEqual({ selection: "two", before: "One ", after: " three.\n\nFour five." })
  })

  test("quick actions are those for a selection or for the cursor", () => {
    expect(actionsFor(true).map((a) => a.id)).toEqual(["improve", "shorten", "longer", "fix", "summarize", "translate"])
    expect(actionsFor(false).map((a) => a.id)).toEqual(["continue"])
    expect(actionsFor(true, [AI_ACTIONS[0]!]).length).toBe(1)
    expect(AI_COPY_DEFAULTS.label).toBe("Assist")
  })

  test("an answer splits into paragraphs, without trailing space or blank lines", () => {
    expect(paragraphsOf("One.\n\nTwo.\nThree.  \n")).toEqual(["One.", "Two.", "Three."])
    expect(paragraphsOf("  \n")).toEqual([])
    expect(paragraphsOf(" lead")).toEqual([" lead"])
  })

  test("shortcuts match as ProseMirror writes them", () => {
    const ev = (init: KeyboardEventInit) => new KeyboardEvent("keydown", init)
    expect(matchesShortcut(ev({ key: "j", ctrlKey: true }), "Mod-j", false)).toBe(true)
    expect(matchesShortcut(ev({ key: "j", metaKey: true }), "Mod-j", true)).toBe(true)
    expect(matchesShortcut(ev({ key: "j", metaKey: true }), "Mod-j", false)).toBe(false)
    expect(matchesShortcut(ev({ key: "J", ctrlKey: true, shiftKey: true }), "Shift-Mod-j", false)).toBe(true)
    expect(matchesShortcut(ev({ key: "j", ctrlKey: true, shiftKey: true }), "Mod-j", false)).toBe(false)
  })

  test("the stand-in handler answers each action and fails on request", async () => {
    expect(fakeAnswer({ action: "fix", instruction: "", selection: "teh cat" })).toBe("the cat")
    const handler = fakeHandler(0)
    const out: string[] = []
    const signal = new AbortController().signal
    for await (const p of handler({ action: "fix", instruction: "", selection: "Teh dog", before: "", after: "", signal }))
      out.push(p)
    expect(out.join("")).toBe("The dog")
    const failing = handler({ action: "custom", instruction: "fail", selection: "a", before: "", after: "", signal })
    await expect(
      (async () => {
        for await (const _ of failing);
      })(),
    ).rejects.toThrow()
  })
})

describe("assist session", () => {
  test("streams an answer into its signals", async () => {
    const asked: AiRequest[] = []
    const s = createAssistSession(() => scripted(["Hello", " world"], asked))
    const run = s.run({ action: "improve", instruction: "Do it.", label: "Improve" }, { selection: "hi", before: "", after: "" })
    expect(s.status()).toBe("streaming")
    await run
    expect(s.status()).toBe("done")
    expect(s.text()).toBe("Hello world")
    expect(asked[0]).toMatchObject({ action: "improve", instruction: "Do it.", selection: "hi" })
  })

  test("stop keeps what came; retry asks again; reset forgets", async () => {
    const asked: AiRequest[] = []
    const s = createAssistSession(() => scripted(["a", "b", "c"], asked))
    const run = s.run({ action: "custom", instruction: "x", label: "x" }, { selection: "", before: "", after: "" })
    await tick()
    s.stop()
    await run
    expect(s.status()).toBe("done")
    expect(asked[0]?.signal.aborted).toBe(true)
    await s.retry()
    expect(asked.length).toBe(2)
    expect(s.text()).toBe("abc")
    s.reset()
    expect([s.status(), s.text(), s.asked()]).toEqual(["idle", "", undefined])
  })

  test("a failure shows as an error and is reported", async () => {
    const errors: string[] = []
    const s = createAssistSession(
      () =>
        async function* () {
          yield "x"
          throw new Error("down")
        },
      (m) => errors.push(m),
    )
    await s.run({ action: "custom", instruction: "x", label: "x" }, { selection: "", before: "", after: "" })
    expect([s.status(), s.error()]).toEqual(["error", "down"])
    expect(errors).toEqual(["down"])
  })
})

describe("crow.writing-suggestion@1", () => {
  test("offers Stop while it streams, then Accept, Try again and Discard", () => {
    expect(root.parts.list().some((l) => l.name === "crow.writing-suggestion@1")).toBe(true)
    const calls: string[] = []
    const m = mount(() => (
      <div>
        <WritingSuggestion status="streaming" text="Hel" onStop={() => calls.push("stop")} />
        <WritingSuggestion
          status="done"
          text="Hello"
          asked="Improve writing"
          hasSelection
          onAccept={() => calls.push("accept")}
          onRetry={() => calls.push("retry")}
          onDiscard={() => calls.push("discard")}
        />
      </div>
    ))
    const [streaming, done] = [...m.el.querySelectorAll<HTMLElement>("[data-part=writing-suggestion]")]
    expect(streaming?.querySelector("[role=status]")?.textContent).toBe("Writing…")
    expect(button("Accept", streaming)).toBeUndefined()
    press(button("Stop", streaming))
    expect(done?.querySelector("[role=status]")?.textContent).toBe("Suggested edit")
    expect(done?.textContent).toContain("Improve writing")
    press(button("Accept", done))
    press(button("Try again", done))
    press(button("Discard", done))
    expect(calls).toEqual(["stop", "accept", "retry", "discard"])
    m.dispose()
  })

  test("an error says what went wrong and offers no Accept", () => {
    const m = mount(() => <WritingSuggestion status="error" text="" error="down" />)
    expect(m.el.querySelector(".cr-assist__error")?.textContent).toBe("down")
    expect(button("Accept", m.el)).toBeUndefined()
    expect(button("Try again", m.el)).toBeDefined()
    m.dispose()
  })
})

describe("crow.writing-assistant-panel@1", () => {
  test("asks with a quick action or a typed instruction", async () => {
    const asks: string[] = []
    const m = mount(() => (
      <WritingAssistantPanel status="idle" text="" hasSelection onAsk={(a) => asks.push(`${a.action}:${a.instruction}`)} />
    ))
    const actions = [...m.el.querySelectorAll<HTMLElement>(".cr-assist__action")].map((b) => b.textContent)
    expect(actions).toContain("Improve writing")
    expect(actions).not.toContain("Continue writing")
    press(m.el.querySelector("[data-action=shorten]"))
    const input = m.el.querySelector<HTMLInputElement>("input:not([aria-hidden])")!
    expect(input.placeholder).toBe(AI_COPY_DEFAULTS.editPlaceholder)
    act(() => {
      // Through the prototype's setter, as typing does, so React sees the change.
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "Make it formal")
      input.dispatchEvent(new Event("input", { bubbles: true }))
    })
    await tick()
    act(() => {
      m.el.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(asks).toEqual(["shorten:Make it shorter. Keep its meaning.", "custom:Make it formal"])
    m.dispose()
  })

  test("at the cursor it offers Continue writing and the writing placeholder", () => {
    const m = mount(() => <WritingAssistantPanel status="idle" text="" copy={{ writePlaceholder: "Write…" }} />)
    expect([...m.el.querySelectorAll(".cr-assist__action")].map((b) => b.textContent)).toEqual(["Continue writing"])
    expect(m.el.querySelector<HTMLInputElement>("input:not([aria-hidden])")?.placeholder).toBe("Write…")
    m.dispose()
  })

  test("Mod+Enter accepts a finished answer", () => {
    let accepted = 0
    const m = mount(() => <WritingAssistantPanel status="done" text="Hi" onAccept={() => accepted++} />)
    act(() => {
      m.el
        .querySelector("[data-part=writing-assistant-panel]")!
        .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }))
    })
    expect(accepted).toBe(1)
    m.dispose()
  })
})

describe("crow.writing-assistant@1", () => {
  test("opens over its anchor and closes on Escape", async () => {
    let closed = 0
    const anchor = document.createElement("div")
    document.body.append(anchor)
    const m = mount(() => <WritingAssistant open status="idle" text="" anchor={anchor} onClose={() => closed++} />)
    await tick()
    const dialog = document.querySelector<HTMLElement>("[data-part=writing-assistant]")
    expect(dialog?.getAttribute("role")).toBe("dialog")
    expect(dialog?.getAttribute("aria-label")).toBe("Assist")
    expect(dialog?.querySelector("[data-part=writing-assistant-panel]")).not.toBeNull()
    act(() => {
      dialog?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })
    await tick()
    expect(closed).toBeGreaterThan(0)
    m.dispose()
    anchor.remove()
  })
})

describe("the editor plugin", () => {
  function editor(handler = fakeHandler(0), paras = ["Teh cat sat.", "Second line."], extra: Record<string, unknown> = {}) {
    const el = document.createElement("div")
    el.className = "sp-ui"
    document.body.append(el)
    const view = new EditorView(el, {
      state: EditorState.create({ doc: docOf(...paras), plugins: [assistantPlugin({ handler })] }),
      ...extra,
    })
    return {
      view,
      select(from: number, to: number) {
        act(() => {
          view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)))
        })
      },
      destroy() {
        act(() => view.destroy())
        el.remove()
      },
    }
  }

  const overlay = () => document.querySelector<HTMLElement>("[data-part=writing-assistant]")

  test("Mod-J opens it on the selection and marks the range", async () => {
    const e = editor()
    e.select(1, 4)
    const key = new KeyboardEvent("keydown", { key: "j", ctrlKey: true, metaKey: false })
    let handled: boolean | undefined
    act(() => {
      handled = e.view.someProp("handleKeyDown", (f) => f(e.view, key)) ?? undefined
    })
    expect(handled).toBe(true)
    await tick()
    expect(assistantState(e.view.state)).toMatchObject({ open: true, range: { from: 1, to: 4 } })
    expect(e.view.dom.querySelector(".cr-assist-range")?.textContent).toBe("Teh")
    expect(overlay()).not.toBeNull()
    e.destroy()
  })

  test("an action streams an answer that Accept puts in place of the selection, in one undo step", async () => {
    const e = editor()
    e.select(1, 13)
    let opened = false
    act(() => {
      opened = openAssistant(e.view)
    })
    expect(opened).toBe(true)
    await tick()
    press(overlay()!.querySelector("[data-action=fix]"))
    await tick()
    expect(e.view.dom.querySelector(".cr-assist-range--old")).not.toBeNull()
    for (let i = 0; i < 10 && !button("Accept"); i++) await tick(5)
    expect(textOf(e.view)).toBe("Teh cat sat.\nSecond line.")
    press(button("Accept"))
    await tick()
    expect(textOf(e.view)).toBe("The cat sat.\nSecond line.")
    expect(assistantState(e.view.state)?.open).toBe(false)
    expect(e.view.state.selection.from).toBe(13)
    e.destroy()
  })

  test("Discard leaves the document as it was", async () => {
    const e = editor()
    e.select(1, 4)
    act(() => {
      openAssistant(e.view)
    })
    await tick()
    press(overlay()!.querySelector("[data-action=improve]"))
    for (let i = 0; i < 10 && !button("Accept"); i++) await tick(5)
    press(button("Discard"))
    await tick()
    expect(textOf(e.view)).toBe("Teh cat sat.\nSecond line.")
    expect(assistantState(e.view.state)?.open).toBe(false)
    expect(e.view.dom.querySelector(".cr-assist-range")).toBeNull()
    e.destroy()
  })

  test("at the cursor, a multi-line answer becomes paragraphs", async () => {
    const e = editor(scripted(["One.\n\nTwo."]))
    e.select(13, 13)
    act(() => {
      openAssistant(e.view)
    })
    await tick()
    press(overlay()!.querySelector("[data-action=continue]"))
    for (let i = 0; i < 10 && !button("Accept"); i++) await tick(5)
    press(button("Accept"))
    await tick()
    expect(textOf(e.view)).toBe("Teh cat sat.One.\nTwo.\nSecond line.")
    e.destroy()
  })

  test("uses the editor's clipboardTextParser for the answer when it has one", async () => {
    const seen: string[] = []
    const e = editor(scripted(["**Bold**"]), undefined, {
      clipboardTextParser: (text: string) => {
        seen.push(text)
        return new Slice(schema.node("doc", null, [schema.node("paragraph", null, [schema.text("Parsed")])]).content, 1, 1)
      },
    })
    e.select(1, 4)
    act(() => {
      openAssistant(e.view)
    })
    await tick()
    press(overlay()!.querySelector("[data-action=improve]"))
    for (let i = 0; i < 10 && !button("Accept"); i++) await tick(5)
    press(button("Accept"))
    await tick()
    expect(seen).toEqual(["**Bold**"])
    expect(textOf(e.view)).toBe("Parsed cat sat.\nSecond line.")
    e.destroy()
  })

  test("the range follows edits before it, and closing from outside stops the request", async () => {
    const asked: AiRequest[] = []
    const e = editor(hanging(asked))
    e.select(5, 8)
    act(() => {
      openAssistant(e.view)
    })
    act(() => {
      e.view.dispatch(e.view.state.tr.insertText("Big ", 1))
    })
    expect(assistantState(e.view.state)?.range).toEqual({ from: 9, to: 12 })
    await tick()
    press(overlay()!.querySelector("[data-action=improve]"))
    await tick()
    expect(asked[0]?.selection).toBe("cat")
    act(() => {
      closeAssistant(e.view)
    })
    await tick()
    expect(asked[0]?.signal.aborted).toBe(true)
    e.destroy()
  })

  test("doesn't open in a read-only editor", () => {
    const e = editor(undefined, undefined, { editable: () => false })
    expect(openAssistant(e.view)).toBe(false)
    e.destroy()
  })
})
