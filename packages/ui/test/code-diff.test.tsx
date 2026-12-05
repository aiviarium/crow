// The diff logic (src/code/diff.ts): patches, the lines of a diff and its model.

import { describe, expect, test } from "bun:test"
import { countChanges, lineKey, modelOfFile, modelOfTexts, parsePatch, selectRange } from "../src/code/diff"

describe("diff", () => {
  test("parsePatch reads paths, hunks and numbers", () => {
    const patch = [
      "diff --git a/src/a.ts b/src/a.ts",
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -8,3 +8,4 @@ fn",
      " keep",
      "-old",
      "+new",
      "+extra",
      " tail",
    ].join("\n")
    const [file] = parsePatch(patch)
    expect(file?.newPath).toBe("src/a.ts")
    const lines = file?.hunks[0]?.lines ?? []
    expect(lines.map((l) => l.kind)).toEqual(["context", "del", "add", "add", "context"])
    expect(lines[1]?.oldNo).toBe(9)
    expect(lines[3]?.newNo).toBe(10)
  })

  test("the lines of two texts, the unchanged ones included, with their numbers", () => {
    const m = modelOfTexts("a\nb\nc\n", "a\nB\nc\n")
    expect(m.lines.map((l) => [l.kind, l.text, l.oldNo, l.newNo])).toEqual([
      ["context", "a", 1, 1],
      ["del", "b", 2, undefined],
      ["add", "B", undefined, 2],
      ["context", "c", 3, 3],
    ])
    expect([m.added, m.removed]).toEqual([1, 1])
    expect(m.original).toBe("a\nb\nc\n")
    expect(m.modified).toBe("a\nB\nc\n")
    expect(m.modifiedLines.map((l) => l.text)).toEqual(["a", "B", "c"])
  })

  test("identical text has no changes", () => {
    const m = modelOfTexts("same\n", "same\n")
    expect([m.added, m.removed]).toEqual([0, 0])
  })

  test("a patch's model numbers its lines as the patch does and breaks where lines were skipped", () => {
    const [file] = parsePatch(
      ["--- a/x", "+++ b/x", "@@ -5,2 +5,2 @@ top", "-a", "+b", " c", "@@ -20,1 +20,1 @@", "-d", "+e"].join("\n"),
    )
    const m = file ? modelOfFile(file) : undefined
    expect(m?.gaps).toEqual([
      { a: 1, b: 1, label: "4 unchanged lines", header: "@@ -5,2 +5,2 @@ top" },
      { a: 3, b: 3, label: "13 unchanged lines", header: "@@ -20,1 +20,1 @@" },
    ])
    expect(m?.numbers.a(3)).toBe("20")
    expect(m?.numbers.b(3)).toBe("20")
    expect(m?.numbers.b(2)).toBe("6")
    expect(countChanges(file?.hunks ?? [])).toEqual({ added: 2, removed: 2 })
  })
})

describe("line selection", () => {
  test("keys and ranges", () => {
    const keys = modelOfTexts("a\nb\n", "a\nc\n").lines.map(lineKey)
    expect(keys).toEqual(["n1", "o2", "n2"])
    expect(selectRange(keys, undefined, "o2")).toEqual(["o2"])
    expect(selectRange(keys, "n2", "n1")).toEqual(["n1", "o2", "n2"])
    expect(selectRange(keys, "n1", "zz")).toEqual([])
  })
})
