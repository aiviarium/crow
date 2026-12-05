// The code editor in a view, against a fake code module; the editor stack itself is tested in @crow/ui.

import { expect, describe as group, test } from "bun:test"
import type { CodeOptions, DiffEditor, DiffOptions, CodeEditor as Editor } from "@crow/console/code"
import { draw, flush, setValue, until } from "@crow/console/test/render"
import { cell, useCell } from "@crow/kit"
import { act } from "react"
import { CodeDiff, CodeEditor } from "../src/views/code"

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
