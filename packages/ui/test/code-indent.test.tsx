// The code editor's key edits (src/code/indent.ts).

import { describe, expect, test } from "bun:test"
import { indentEdit, lineAt, newlineEdit, type TextEdit } from "../src/code/indent"

const apply = (text: string, e: TextEdit | null) =>
  e ? { text: text.slice(0, e.from) + e.insert + text.slice(e.to), sel: [e.selStart, e.selEnd] } : null

describe("indentEdit", () => {
  test("Tab without a line break puts the unit in place of the selection", () => {
    expect(apply("ab", indentEdit("ab", 1, 1, "  "))).toEqual({ text: "a  b", sel: [3, 3] })
    expect(apply("abc", indentEdit("abc", 1, 2, "  "))).toEqual({ text: "a  c", sel: [3, 3] })
  })

  test("Tab over lines indents each, skipping blank ones, and keeps them selected", () => {
    const text = "one\n\ntwo\nthree"
    const r = apply(text, indentEdit(text, 0, 8, "  "))
    expect(r?.text).toBe("  one\n\n  two\nthree")
    expect(r?.sel).toEqual([0, 12])
  })

  test("a selection ending at a line's start leaves that line alone", () => {
    const text = "a\nb\nc"
    expect(apply(text, indentEdit(text, 0, 2, "  "))?.text).toBe("  a\nb\nc")
  })

  test("Shift+Tab removes up to one unit or a tab", () => {
    const text = "    a\n b\n\tc\nd"
    const r = apply(text, indentEdit(text, 0, text.length, "  ", true))
    expect(r?.text).toBe("  a\nb\nc\nd")
  })

  test("Shift+Tab with the caret moves it back with the text", () => {
    const text = "x\n    abc"
    const r = apply(text, indentEdit(text, 8, 8, "  ", true))
    expect(r).toEqual({ text: "x\n  abc", sel: [6, 6] })
  })

  test("Shift+Tab with nothing to remove does nothing", () => {
    expect(indentEdit("abc", 1, 1, "  ", true)).toBeNull()
  })
})

describe("newlineEdit", () => {
  test("keeps the indentation and adds one after an opening bracket", () => {
    expect(apply("  a", newlineEdit("  a", 3, 3, "  "))).toEqual({ text: "  a\n  ", sel: [6, 6] })
    expect(apply("  f() {", newlineEdit("  f() {", 7, 7, "  "))?.text).toBe("  f() {\n    ")
  })
})

test("lineAt", () => {
  expect(lineAt("a\nb\nc", 0)).toBe(1)
  expect(lineAt("a\nb\nc", 2)).toBe(2)
  expect(lineAt("a\nb\nc", 5)).toBe(3)
})
