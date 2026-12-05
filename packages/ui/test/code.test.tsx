import { describe, expect, test } from "bun:test"
import { EditorView } from "@codemirror/view"
import { cell, root, useCell } from "@crow/kit"
import { act } from "react"
import { CodeEditor, DiffFiles, type DiffLine, DiffView } from "../src"
import { mount, press, tick } from "./util"

/** Waits for something the editors draw after their language has loaded. */
async function until(what: () => unknown): Promise<void> {
  for (let i = 0; i < 100 && !what(); i++) await tick(10)
  if (!what()) throw new Error("it was not drawn")
}

const viewOf = (el: Element) => EditorView.findFromDOM(el.querySelector(".cm-editor") as HTMLElement) as EditorView

const BEFORE = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`).join("\n")
const AFTER = BEFORE.replace("line 10", "line ten")

const PATCH = [
  "diff --git a/src/app.ts b/src/app.ts",
  "--- a/src/app.ts",
  "+++ b/src/app.ts",
  "@@ -1,2 +1,2 @@",
  "-const a = 1",
  "+const a = 2",
  " export { a }",
  "diff --git a/b.txt b/b.txt",
  "--- a/b.txt",
  "+++ b/b.txt",
  "@@ -3,1 +3,2 @@",
  " keep",
  "+more",
].join("\n")

describe("crow.diff-view@1", () => {
  test("is registered and shows the path, counts and the changed lines", async () => {
    expect(root.parts.list().some((l) => l.name === "crow.diff-view@1")).toBe(true)
    const m = mount(() => <DiffView before={"a\nb\nc\n"} after={"a\nB c\nc\n"} path="notes.txt" />)
    expect(m.el.querySelector(".cr-diffview__path")?.textContent).toBe("notes.txt")
    expect(m.el.querySelector(".cr-diffview__count[data-kind=add]")?.textContent).toBe("+1 added")
    expect(m.el.querySelector(".cr-diffview__count[data-kind=del]")?.textContent).toBe("−1 removed")
    await until(() => m.el.querySelector(".cm-editor"))
    expect(m.el.querySelectorAll(".cm-changedLine").length).toBe(1)
    expect(m.el.querySelector(".cm-deletedChunk")?.textContent).toContain("b")
    m.dispose()
  })

  test("folds the unchanged lines away from the changes", async () => {
    const m = mount(() => <DiffView before={BEFORE} after={AFTER} context={2} />)
    await until(() => m.el.querySelector(".cm-editor"))
    expect(m.el.querySelectorAll(".cm-collapsedLines").length).toBe(2)
    m.dispose()
  })

  test("switches between unified and split, and folds the file", async () => {
    const modes: string[] = []
    const m = mount(() => <DiffView before={"x\n"} after={"y\n"} onModeChange={(v) => modes.push(v)} />)
    const view = m.el.querySelector<HTMLElement>("[data-part=diff-view]")
    expect(view?.dataset.mode).toBe("unified")
    await until(() => m.el.querySelector(".cm-editor"))
    expect(m.el.querySelector(".cm-mergeView")).toBeNull()
    const split = [...m.el.querySelectorAll<HTMLElement>("[role=radio], button")].find((b) => b.textContent === "Split")
    press(split)
    await until(() => m.el.querySelector(".cm-mergeView"))
    expect(modes).toEqual(["split"])
    expect(view?.dataset.mode).toBe("split")
    expect(m.el.querySelectorAll(".cm-mergeViewEditor").length).toBe(2)

    const toggle = m.el.querySelector<HTMLButtonElement>(".cr-diffview__toggle")
    expect(toggle?.getAttribute("aria-expanded")).toBe("true")
    press(toggle)
    expect(toggle?.getAttribute("aria-expanded")).toBe("false")
    expect(m.el.querySelector(".cm-editor")).toBeNull()
    m.dispose()
  })

  test("selects lines from their numbers, shift extending", async () => {
    const picks: DiffLine[][] = []
    const m = mount(() => <DiffView before={"a\nb\nc\n"} after={"a\nB\nc\n"} selectable onSelect={(l) => picks.push(l)} />)
    await until(() => m.el.querySelector(".cm-lineNumbers .cm-gutterElement"))
    const view = viewOf(m.el)
    // A press is on the line under it: the pointer's height is that of the line's block.
    const down = (line: number, shiftKey = false) => {
      const y = view.documentTop + view.lineBlockAt(view.state.doc.line(line).from).top + 1
      act(() => {
        view.dom
          .querySelector(".cm-lineNumbers")
          ?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, shiftKey, clientY: y }))
      })
    }
    down(1)
    down(3, true)
    expect(picks.map((p) => p.map((l) => l.text))).toEqual([["a"], ["a", "b", "B", "c"]])
    expect(m.el.querySelectorAll(".cm-line.cr-cm-picked").length).toBeGreaterThan(0)
    m.dispose()
  })

  test("Accept and Reject, a patch's path and breaks, and no changes", async () => {
    const calls: string[] = []
    const m = mount(() => <DiffView patch={PATCH} onAccept={() => calls.push("accept")} onReject={() => calls.push("reject")} />)
    expect(m.el.querySelector(".cr-diffview__path")?.textContent).toBe("src/app.ts")
    await until(() => m.el.querySelector(".cr-cm-gap"))
    expect(m.el.querySelector(".cr-cm-gap__header")?.textContent).toBe("@@ -1,2 +1,2 @@")
    const buttons = [...m.el.querySelectorAll<HTMLButtonElement>("button")]
    press(buttons.find((b) => b.textContent === "Reject"))
    press(buttons.find((b) => b.textContent === "Accept"))
    expect(calls).toEqual(["reject", "accept"])
    m.dispose()

    const same = mount(() => <DiffView before="same" after="same" bare />)
    expect(same.el.querySelector(".cr-diffview__head")).toBeNull()
    expect(same.el.textContent).toContain("No changes")
    same.dispose()
  })
})

describe("crow.diff-files@1", () => {
  test("lists each file of a patch with the totals", () => {
    expect(root.parts.list().some((l) => l.name === "crow.diff-files@1")).toBe(true)
    const m = mount(() => <DiffFiles patch={PATCH} />)
    expect(m.el.querySelector(".cr-difffiles__summary")?.textContent).toBe("2 files")
    expect([...m.el.querySelectorAll(".cr-diffview__path")].map((p) => p.textContent)).toEqual(["src/app.ts", "b.txt"])
    m.dispose()
  })
})

describe("crow.code-editor@1", () => {
  test("is registered and draws its text with line numbers", async () => {
    expect(root.parts.list().some((l) => l.name === "crow.code-editor@1")).toBe(true)
    const m = mount(() => <CodeEditor language="ts" defaultValue={"const a = 1\nlet b"} title="a.ts" />)
    await until(() => m.el.querySelector(".cm-editor"))
    expect(viewOf(m.el).state.doc.toString()).toBe("const a = 1\nlet b")
    expect(m.el.querySelector(".cm-content")?.getAttribute("aria-label")).toBe("a.ts")
    expect(m.el.querySelectorAll(".cm-line").length).toBe(2)
    expect(m.el.querySelectorAll(".cm-lineNumbers .cm-gutterElement").length).toBeGreaterThan(1)
    m.dispose()
  })

  test("typing reports the text", async () => {
    const seen: string[] = []
    const m = mount(() => <CodeEditor defaultValue="a" onChange={(v) => seen.push(v)} />)
    await until(() => m.el.querySelector(".cm-editor"))
    act(() => viewOf(m.el).dispatch({ changes: { from: 1, insert: "\nb\nc" } }))
    expect(seen).toEqual(["a\nb\nc"])
    expect(m.el.querySelectorAll(".cm-line").length).toBe(3)
    m.dispose()
  })

  test("Tab indents the selected lines, Shift+Tab outdents them", async () => {
    const m = mount(() => <CodeEditor defaultValue={"a\nb"} />)
    await until(() => m.el.querySelector(".cm-editor"))
    const view = viewOf(m.el)
    const key = (init: KeyboardEventInit) =>
      act(() => {
        view.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }))
      })
    act(() => view.dispatch({ selection: { anchor: 0, head: 3 } }))
    key({ key: "Tab", keyCode: 9 })
    expect(view.state.doc.toString()).toBe("  a\n  b")
    key({ key: "Tab", keyCode: 9, shiftKey: true })
    expect(view.state.doc.toString()).toBe("a\nb")
    m.dispose()
  })

  test("Escape then Tab leaves the text alone; read-only ignores Tab", async () => {
    const m = mount(() => <CodeEditor defaultValue="a" />)
    await until(() => m.el.querySelector(".cm-editor"))
    const view = viewOf(m.el)
    const tab = new KeyboardEvent("keydown", { key: "Tab", keyCode: 9, bubbles: true, cancelable: true })
    act(() => {
      view.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", keyCode: 27, bubbles: true }))
      view.contentDOM.dispatchEvent(tab)
    })
    expect(tab.defaultPrevented).toBe(false)
    expect(view.state.doc.toString()).toBe("a")
    m.dispose()

    const ro = mount(() => <CodeEditor defaultValue="a" readOnly />)
    await until(() => ro.el.querySelector(".cm-editor"))
    const rv = viewOf(ro.el)
    expect(rv.state.readOnly).toBe(true)
    act(() => {
      rv.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", keyCode: 9, bubbles: true, cancelable: true }))
    })
    expect(rv.state.doc.toString()).toBe("a")
    ro.dispose()
  })

  test("a new value from the caller replaces the text", async () => {
    const v = cell("one")
    const m = mount(() => <CodeEditor value={useCell(v)} />)
    await until(() => m.el.querySelector(".cm-editor"))
    expect(viewOf(m.el).state.doc.toString()).toBe("one")
    act(() => v.set("two\nthree"))
    expect(viewOf(m.el).state.doc.toString()).toBe("two\nthree")
    m.dispose()
  })
})
