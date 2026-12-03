// The code editor's pieces that don't need Monaco; Monaco itself is covered by e2e/code.ts.

import { expect, describe as group, test } from "bun:test"
import { cell, useCell } from "@crow/kit"
import { act } from "react"
import type { CodeOptions, DiffEditor, DiffOptions, CodeEditor as Editor } from "../src/code/api"
import { reservedKeys } from "../src/code/keys"
import { darkSurface, hex, themeConfiguration, tokenRules, workbenchColors } from "../src/code/theme"
import { CodeDiff, CodeEditor } from "../src/views/code"
import { draw, flush, setValue, until } from "./render"

group("colours", () => {
  test("hex reads what a browser computes", () => {
    expect(hex("rgb(237, 237, 237)")).toBe("#ededed")
    expect(hex("rgba(255, 255, 255, 0.04)")).toBe("#ffffff0a")
    expect(hex("color(srgb 1 0.5 0 / 0.5)")).toBe("#ff800080")
    expect(hex("color(srgb 0.2 0.4 0.6)")).toBe("#336699")
    expect(hex("rgb(10 20 30 / 50%)")).toBe("#0a141e80")
    expect(hex("transparent")).toBeUndefined()
    expect(hex("#fff")).toBeUndefined()
  })

  // A page that has only these tokens: every other expression computes to the colour the unknown token gives.
  const read = (expr: string) => {
    const names: Record<string, string> = {
      "var(--sp-surface)": "rgb(17, 17, 17)",
      "var(--sp-text)": "rgb(237, 237, 237)",
      "var(--sp-syn-k)": "rgb(165, 165, 255)",
      "var(--sp-syn-c)": "rgb(138, 138, 138)",
      "var(--sp-hover)": "rgba(255, 255, 255, 0.04)",
    }
    return names[expr] ?? "rgb(1, 2, 3)"
  }

  test("the editor takes its surface, text and line highlight from the tokens", () => {
    const c = workbenchColors(read)
    expect(c["editor.background"]).toBe("#111111")
    expect(c["editor.foreground"]).toBe("#ededed")
    expect(c["editor.lineHighlightBackground"]).toBe("#ffffff0a")
    for (const v of Object.values(c)) expect(v).toMatch(/^#[0-9a-f]{6}([0-9a-f]{2})?$/)
  })

  test("the syntax tokens colour keywords and comments, comments in italics", () => {
    const rules = tokenRules(read)
    const keyword = rules.find((r) => r.scope.includes("keyword"))!
    expect(keyword.settings.foreground).toBe("#a5a5ff")
    const comment = rules.find((r) => r.scope.includes("comment"))!
    expect(comment.settings).toEqual({ foreground: "#8a8a8a", fontStyle: "italic" })
  })

  test("sticky lines, sliders and the overview ruler come from the tokens, never the base theme", () => {
    const c = workbenchColors(read)
    for (const k of [
      "editorStickyScroll.background",
      "editorStickyScrollHover.background",
      "editorStickyScrollGutter.background",
      "scrollbarSlider.background",
      "minimapSlider.background",
      "editorOverviewRuler.background",
      "quickInput.background",
    ])
      expect(c[k]).toMatch(/^#/)
    expect(c["editorStickyScroll.background"]).toBe("#111111")
  })

  test("the surface's colour says whether the editor is dark", () => {
    expect(darkSurface(read)).toBe(true)
    expect(darkSurface((e) => (e === "var(--sp-surface)" ? "rgb(255, 255, 255)" : read(e)))).toBe(false)
    expect(darkSurface(() => "")).toBeUndefined()
  })

  test("the base theme follows the page's scheme", () => {
    expect(themeConfiguration(read, true)["workbench.colorTheme"]).toBe("Dark Modern")
    expect(themeConfiguration(read, false)["workbench.colorTheme"]).toBe("Light Modern")
  })
})

group("keys", () => {
  test("the shell's palette keys are given up, Monaco's own table keeps the rest", () => {
    const mod = { CtrlCmd: 2048, Shift: 1024 }
    const code = { KeyP: 46, KeyK: 41, F1: 59 }
    expect(reservedKeys(mod, code)).toEqual([2048 | 1024 | 46, 59, 2048 | 41])
  })
})

group("CodeEditor in a view", () => {
  test("keeps a working text area when the module can't load", async () => {
    let got = ""
    const d = draw(() => () => <CodeEditor ctx={{} as never} label="Source" value="let a = 1" onChange={(v) => (got = v)} />)
    await until(() => d.el.querySelector("[data-code=plain]") !== null, "the plain fallback")
    const ta = d.el.querySelector("textarea")!
    expect(ta.readOnly).toBe(false)
    setValue(ta, "let a = 2")
    expect(got).toBe("let a = 2")
    d.dispose()
  })

  test("swaps in the editor once the module loads, and follows a new value", async () => {
    const made: CodeOptions[] = []
    const values: string[] = []
    const editor: Editor = {
      value: () => "",
      setValue: (v) => values.push(v),
      setReadOnly: () => {},
      setOptions: () => {},
      setLanguage: () => {},
      focus: () => {},
      layout: () => {},
      menu: () => [{ label: "Copy", run: () => {} }],
      run: () => {},
      destroy: () => values.push("destroyed"),
    }
    const value = cell("fn main() {}")
    const d = draw((ctx) => () => (
      <CodeEditor
        ctx={{
          ...ctx,
          code: async () => ({
            createEditor: async (_el, o) => {
              made.push(o)
              return editor
            },
            createDiffEditor: async () => {
              throw new Error("no diffs here")
            },
            attachLanguageServer: async () => ({ closed: Promise.resolve(), dispose: async () => {} }),
            webSocketChannel: async () => {
              throw new Error("no sockets in a test")
            },
          }),
        }}
        label="Source"
        path="/src/main.rs"
        value={useCell(value)}
      />
    ))
    await until(() => d.el.querySelector("[data-code=ready]") !== null, "the editor")
    await flush()
    expect(d.el.querySelector("textarea")).toBeNull()
    expect(made[0]?.path).toBe("/src/main.rs")
    expect(made[0]?.value).toBe("fn main() {}")
    act(() => value.set("fn other() {}"))
    await until(() => values.includes("fn other() {}"), "the new value")
    d.dispose()
    expect(values.at(-1)).toBe("destroyed")
  })
})

group("CodeDiff in a view", () => {
  test("shows the changed text in a code block where the module can't load", async () => {
    const d = draw(() => () => <CodeDiff ctx={{} as never} label="Change" original="a" modified="let b = 2" path="/x/b.ts" />)
    await until(() => d.el.querySelector("[data-code=plain]") !== null, "the plain fallback")
    expect(d.el.textContent).toContain("let b = 2")
    d.dispose()
  })

  test("draws the diff once the module loads, follows new texts and disposes with the view", async () => {
    const made: DiffOptions[] = []
    const calls: string[] = []
    const diff: DiffEditor = {
      value: () => "",
      setSides: (o, m) => calls.push(`sides ${o}|${m}`),
      setSideBySide: (b) => calls.push(`side ${b}`),
      goToChange: () => {},
      changes: () => 0,
      focus: () => {},
      layout: () => {},
      menu: () => [{ label: "Next change", run: () => {} }],
      destroy: () => calls.push("destroyed"),
    }
    const modified = cell("two")
    const d = draw((ctx) => () => (
      <CodeDiff
        ctx={{
          ...ctx,
          code: async () => ({
            createEditor: async () => {
              throw new Error("no editors here")
            },
            createDiffEditor: async (_el, o) => {
              made.push(o)
              return diff
            },
            attachLanguageServer: async () => ({ closed: Promise.resolve(), dispose: async () => {} }),
            webSocketChannel: async () => {
              throw new Error("no sockets in a test")
            },
          }),
        }}
        label="Change"
        path="/x/b.ts"
        original="one"
        modified={useCell(modified)}
      />
    ))
    await until(() => d.el.querySelector("[data-code=ready]") !== null, "the diff")
    await flush()
    expect(made[0]).toMatchObject({ original: "one", modified: "two", path: "/x/b.ts" })
    act(() => modified.set("three"))
    await until(() => calls.includes("sides one|three"), "the new text")
    d.dispose()
    expect(calls.at(-1)).toBe("destroyed")
  })
})
