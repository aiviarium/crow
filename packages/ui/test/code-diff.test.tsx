// The diff logic (src/code/diff.ts), with Nocturne's diff tests ported.

import { describe, expect, test } from "bun:test"
import {
  countChanges,
  diffLines,
  diffStrings,
  diffWords,
  foldLines,
  lineKey,
  myers,
  parsePatch,
  patchChunks,
  selectRange,
  toSplitRows,
} from "../src/code/diff"

describe("diff", () => {
  test("myers finds the shortest script", () => {
    const ops = myers(["a", "b", "c", "d"], ["a", "c", "d", "e"])
    expect(ops.map((o) => o.type)).toEqual(["equal", "del", "equal", "equal", "add"])
  })

  test("diffStrings builds hunks with context and numbers", () => {
    const before = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"].join("\n")
    const after = before.replace("five", "FIVE")
    const [hunk, ...more] = diffStrings(before, after, { context: 2 })
    expect(more).toHaveLength(0)
    expect(hunk?.header).toBe("@@ -3,5 +3,5 @@")
    expect(hunk?.lines.filter((l) => l.kind !== "context").map((l) => [l.kind, l.text])).toEqual([
      ["del", "five"],
      ["add", "FIVE"],
    ])
    expect(countChanges(hunk ? [hunk] : [])).toEqual({ added: 1, removed: 1 })
  })

  test("identical text has no hunks and no chunks", () => {
    expect(diffStrings("a\nb\n", "a\nb\n")).toEqual([])
    expect(foldLines(diffLines("a\nb\n", "a\nb\n"))).toEqual([])
  })

  test("word diff marks only the changed words", () => {
    const { old, new: next } = diffWords("return store.tasks", "const visible = store.tasks")
    expect(old.filter((s) => s.changed).map((s) => s.text.trim())).toContain("return")
    expect(
      next
        .filter((s) => !s.changed)
        .map((s) => s.text)
        .join(""),
    ).toContain("store.tasks")
  })

  test("punctuation between changes joins them into one mark", () => {
    const { old, new: next } = diffWords('let addr = "0.0.0.0:4790";', "let addr = self.config.listen.as_str();")
    expect(old.filter((s) => s.changed).map((s) => s.text)).toEqual(['"0.0.0.0:4790"'])
    expect(next.filter((s) => s.changed).map((s) => s.text)).toEqual(["self.config.listen.as_str()"])
  })

  test("lines that share no word get no word marks", () => {
    const [hunk] = diffStrings("  alpha beta\n", "  gamma delta\n")
    expect(hunk?.lines.every((l) => !l.segments)).toBe(true)
  })

  test("far-apart edits make separate hunks", () => {
    const lines = Array.from({ length: 30 }, (_, i) => `line ${i}`)
    const after = lines.slice()
    after[2] = "changed 2"
    after[25] = "changed 25"
    expect(diffStrings(lines.join("\n"), after.join("\n"), { context: 2 })).toHaveLength(2)
  })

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

  test("split rows pair removed with added and pad the shorter side", () => {
    const hunk = diffStrings("a\nb\nc", "a\nB\nB2\nc", { context: 1 })[0]
    const rows = toSplitRows(hunk?.lines ?? [])
    expect(rows.map((r) => [r.left?.text, r.right?.text])).toEqual([
      ["a", "a"],
      ["b", "B"],
      [undefined, "B2"],
      ["c", "c"],
    ])
  })
})

describe("folding", () => {
  const lines = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`)
  const after = lines.slice()
  after[9] = "changed"

  test("folds the unchanged runs away from a change and keeps their lines", () => {
    const chunks = foldLines(diffLines(lines.join("\n"), after.join("\n")), 2)
    expect(chunks.map((c) => (c.kind === "gap" ? `gap ${c.count}` : `lines ${c.lines.length}`))).toEqual([
      "gap 7",
      "lines 6",
      "gap 8",
    ])
    const first = chunks[0]
    expect(first?.kind === "gap" && first.lines?.[0]?.text).toBe("line 1")
  })

  test("a one-line run stays in view", () => {
    const short = ["a", "b", "c", "d"]
    const chunks = foldLines(diffLines(short.join("\n"), ["a", "b", "c", "D"].join("\n")), 2)
    expect(chunks.map((c) => c.kind)).toEqual(["lines"])
  })

  test("a patch's chunks count the lines skipped before each hunk", () => {
    const [file] = parsePatch(
      ["--- a/x", "+++ b/x", "@@ -5,2 +5,2 @@ top", "-a", "+b", " c", "@@ -20,1 +20,1 @@", "-d", "+e"].join("\n"),
    )
    const chunks = file ? patchChunks(file) : []
    expect(chunks.map((c) => (c.kind === "gap" ? [c.count, c.header, !!c.lines] : c.lines.length))).toEqual([
      [4, "@@ -5,2 +5,2 @@ top", false],
      3,
      [13, "@@ -20,1 +20,1 @@", false],
      2,
    ])
  })
})

describe("line selection", () => {
  test("keys and ranges", () => {
    const all = diffLines("a\nb\n", "a\nc\n")
    const keys = all.map(lineKey)
    expect(keys).toEqual(["n1", "o2", "n2"])
    expect(selectRange(keys, undefined, "o2")).toEqual(["o2"])
    expect(selectRange(keys, "n2", "n1")).toEqual(["n1", "o2", "n2"])
    expect(selectRange(keys, "n1", "zz")).toEqual([])
  })
})
