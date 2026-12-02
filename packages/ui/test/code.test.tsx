import { describe, expect, test } from "bun:test"
import { cell, root, useCell } from "@crow/kit"
import { act } from "react"
import { CodeEditor, DiffFiles, type DiffLine, DiffView } from "../src"
import { mount, press, tick } from "./util"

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
  test("is registered and shows the path, counts and word marks", () => {
    expect(root.parts.list().some((l) => l.name === "crow.diff-view@1")).toBe(true)
    const m = mount(() => <DiffView before={"a\nb\nc\n"} after={"a\nB c\nc\n"} path="notes.txt" />)
    expect(m.el.querySelector(".cr-diffview__path")?.textContent).toBe("notes.txt")
    expect(m.el.querySelector(".cr-diffview__count[data-kind=add]")?.textContent).toBe("+1 added")
    expect(m.el.querySelector(".cr-diffview__count[data-kind=del]")?.textContent).toBe("−1 removed")
    expect(m.el.querySelectorAll(".cr-diff__line[data-kind=add]").length).toBe(1)
    m.dispose()
  })

  test("opens a folded run of unchanged lines", async () => {
    const m = mount(() => <DiffView before={BEFORE} after={AFTER} context={2} />)
    const unfold = () => [...m.el.querySelectorAll<HTMLButtonElement>(".cr-diff__unfold")]
    expect(unfold().map((b) => b.textContent)).toEqual(["Show 7 unchanged lines", "Show 8 unchanged lines"])
    const before = m.el.querySelectorAll(".cr-diff__line").length
    press(unfold()[0])
    await tick()
    expect(unfold().length).toBe(1)
    expect(m.el.querySelectorAll(".cr-diff__line").length).toBe(before + 7)
    m.dispose()
  })

  test("switches between unified and split, and folds the file", async () => {
    const modes: string[] = []
    const m = mount(() => <DiffView before={"x\n"} after={"y\n"} onModeChange={(v) => modes.push(v)} />)
    const view = m.el.querySelector<HTMLElement>("[data-part=diff-view]")
    expect(view?.dataset.mode).toBe("unified")
    const split = [...m.el.querySelectorAll<HTMLElement>("[role=radio], button")].find((b) => b.textContent === "Split")
    press(split)
    await tick()
    expect(modes).toEqual(["split"])
    expect(view?.dataset.mode).toBe("split")
    expect(m.el.querySelectorAll(".cr-diff__pair").length).toBe(1)

    const toggle = m.el.querySelector<HTMLButtonElement>(".cr-diffview__toggle")
    expect(toggle?.getAttribute("aria-expanded")).toBe("true")
    press(toggle)
    expect(toggle?.getAttribute("aria-expanded")).toBe("false")
    expect(m.el.querySelector(".cr-diff")).toBeNull()
    m.dispose()
  })

  test("selects lines from their numbers, shift extending", () => {
    const picks: DiffLine[][] = []
    const m = mount(() => <DiffView before={"a\nb\nc\n"} after={"a\nB\nc\n"} selectable onSelect={(l) => picks.push(l)} />)
    const pick = (n: number) => m.el.querySelectorAll<HTMLButtonElement>(".cr-diff__pick")[n] as HTMLButtonElement
    act(() => {
      pick(0).click()
    })
    act(() => {
      pick(2).dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }))
    })
    expect(picks.map((p) => p.map((l) => l.text))).toEqual([["a"], ["a", "b", "B"]])
    expect(m.el.querySelectorAll(".cr-diff__line[data-selected]").length).toBe(3)
    expect(pick(1).getAttribute("aria-pressed")).toBe("true")
    m.dispose()
  })

  test("Accept and Reject, a patch's path and headers, and no changes", () => {
    const calls: string[] = []
    const m = mount(() => <DiffView patch={PATCH} onAccept={() => calls.push("accept")} onReject={() => calls.push("reject")} />)
    expect(m.el.querySelector(".cr-diffview__path")?.textContent).toBe("src/app.ts")
    expect(m.el.querySelector(".cr-diff__header")?.textContent).toBe("@@ -1,2 +1,2 @@")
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
  test("is registered and highlights its text with line numbers", () => {
    expect(root.parts.list().some((l) => l.name === "crow.code-editor@1")).toBe(true)
    const m = mount(() => <CodeEditor language="ts" defaultValue={"const a = 1\nlet b"} title="a.ts" />)
    const ta = m.el.querySelector("textarea")
    expect(ta?.value).toBe("const a = 1\nlet b")
    expect(ta?.getAttribute("aria-label")).toBe("a.ts")
    expect(m.el.querySelectorAll(".sp-code__line").length).toBe(2)
    expect(m.el.querySelector(".sp-syn-k")?.textContent).toBe("const")
    m.dispose()
  })

  test("typing reports the text and redraws the copy", () => {
    const seen: string[] = []
    const m = mount(() => <CodeEditor defaultValue="a" onChange={(v) => seen.push(v)} />)
    const ta = m.el.querySelector("textarea") as HTMLTextAreaElement
    ta.value = "a\nb\nc"
    act(() => {
      ta.dispatchEvent(new InputEvent("input", { bubbles: true }))
    })
    expect(seen).toEqual(["a\nb\nc"])
    expect(m.el.querySelectorAll(".sp-code__line").length).toBe(3)
    m.dispose()
  })

  test("Tab indents and Shift+Tab outdents the selected lines", () => {
    const seen: string[] = []
    const m = mount(() => <CodeEditor defaultValue={"a\nb"} onChange={(v) => seen.push(v)} />)
    const ta = m.el.querySelector("textarea") as HTMLTextAreaElement
    act(() => {
      ta.focus()
      ta.setSelectionRange(0, 3)
    })
    act(() => {
      ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }))
    })
    expect(ta.value).toBe("  a\n  b")
    expect(seen.at(-1)).toBe("  a\n  b")
    act(() => {
      ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true }))
    })
    expect(ta.value).toBe("a\nb")
    m.dispose()
  })

  test("Escape then Tab leaves the text alone; read-only ignores Tab", () => {
    const m = mount(() => <CodeEditor defaultValue="a" />)
    const ta = m.el.querySelector("textarea") as HTMLTextAreaElement
    ta.setSelectionRange(1, 1)
    const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true })
    act(() => {
      ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
      ta.dispatchEvent(tab)
    })
    expect(tab.defaultPrevented).toBe(false)
    expect(ta.value).toBe("a")
    m.dispose()

    const ro = mount(() => <CodeEditor defaultValue="a" readOnly />)
    const rta = ro.el.querySelector("textarea") as HTMLTextAreaElement
    expect(rta.readOnly).toBe(true)
    const t2 = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true })
    act(() => {
      rta.dispatchEvent(t2)
    })
    expect(t2.defaultPrevented).toBe(false)
    ro.dispose()
  })

  test("a new value from the caller replaces the text", () => {
    const v = cell("one")
    const m = mount(() => <CodeEditor value={useCell(v)} />)
    const ta = m.el.querySelector("textarea") as HTMLTextAreaElement
    expect(ta.value).toBe("one")
    act(() => v.set("two\nthree"))
    expect(ta.value).toBe("two\nthree")
    m.dispose()
  })
})
