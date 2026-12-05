// Unified patch parsing, and the lines a diff view shows: the model it draws through the code stack's merge view.

import { Chunk } from "@codemirror/merge"
import { Text } from "@codemirror/state"
import type { DiffGap } from "./cm/merge"

export type DiffKind = "context" | "add" | "del"

export interface DiffLine {
  kind: DiffKind
  /** Line number in the old text, for context and removed lines. */
  oldNo?: number
  /** Line number in the new text, for context and added lines. */
  newNo?: number
  text: string
}

export interface DiffHunk {
  /** The `@@ -8,4 +8,6 @@ context` header line. */
  header: string
  lines: DiffLine[]
  /** From a patch's header: the first line's number in the old text. */
  oldStart?: number
}

export interface FileDiff {
  oldPath?: string
  newPath?: string
  hunks: DiffHunk[]
}

/** A line's key for selection: `o<n>` for a removed line (its old number), `n<n>` for the others (their new one). */
export function lineKey(line: DiffLine): string {
  return line.kind === "del" ? `o${line.oldNo}` : `n${line.newNo}`
}

/** The keys from `anchor` to `focus`, both included, in the order of `keys`; just `focus` without an anchor. */
export function selectRange(keys: readonly string[], anchor: string | undefined, focus: string): string[] {
  const b = keys.indexOf(focus)
  if (b < 0) return []
  const a = anchor === undefined ? -1 : keys.indexOf(anchor)
  if (a < 0) return [focus]
  return keys.slice(Math.min(a, b), Math.max(a, b) + 1)
}

/** Parse a unified patch (one or several files) into hunks. Lines outside hunks are ignored. */
export function parsePatch(patch: string): FileDiff[] {
  const files: FileDiff[] = []
  let file: FileDiff | undefined
  let hunk: DiffHunk | undefined
  let oldNo = 0
  let newNo = 0
  const ensureFile = () => {
    if (!file) {
      file = { hunks: [] }
      files.push(file)
    }
    return file
  }
  for (const raw of patch.replace(/\r\n/g, "\n").split("\n")) {
    if (raw.startsWith("diff --git ")) {
      file = { hunks: [] }
      files.push(file)
      hunk = undefined
    } else if (raw.startsWith("--- ") && !hunk) {
      ensureFile().oldPath = stripPrefix(raw.slice(4))
    } else if (raw.startsWith("+++ ") && !hunk) {
      ensureFile().newPath = stripPrefix(raw.slice(4))
    } else if (raw.startsWith("@@")) {
      const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw)
      if (!m) continue
      oldNo = Number(m[1])
      newNo = Number(m[2])
      hunk = { header: raw, lines: [], oldStart: oldNo }
      ensureFile().hunks.push(hunk)
    } else if (hunk) {
      if (raw.startsWith("\\")) continue
      const sign = raw[0]
      const text = raw.slice(1)
      if (sign === "+") hunk.lines.push({ kind: "add", newNo: newNo++, text })
      else if (sign === "-") hunk.lines.push({ kind: "del", oldNo: oldNo++, text })
      else if (sign === " ") hunk.lines.push({ kind: "context", oldNo: oldNo++, newNo: newNo++, text })
      else if (raw === "") continue
      else hunk = undefined
    }
  }
  return files.filter((f) => f.hunks.length > 0)
}

function stripPrefix(path: string): string {
  const clean = path.split("\t")[0] as string
  return clean === "/dev/null" ? clean : clean.replace(/^[ab]\//, "")
}

/** Count of added and removed lines across hunks. */
export function countChanges(hunks: DiffHunk[]): { added: number; removed: number } {
  let added = 0
  let removed = 0
  for (const h of hunks)
    for (const l of h.lines) {
      if (l.kind === "add") added++
      else if (l.kind === "del") removed++
    }
  return { added, removed }
}

/** What a diff view draws: the texts of both sides, which line of the diff each of their lines is, and the breaks. */
export interface DiffModel {
  original: string
  modified: string
  /** The diff's line of each line of `original`, by document line - 1. */
  originalLines: DiffLine[]
  /** The diff's line of each line of `modified`. */
  modifiedLines: DiffLine[]
  /** Every line in the order of a unified diff. */
  lines: DiffLine[]
  /** The number shown for a document line of each side. */
  numbers: { a: (line: number) => string; b: (line: number) => string }
  /** Where a patch skips unchanged lines. */
  gaps: DiffGap[]
  added: number
  removed: number
}

const linesIn = (doc: Text, from: number, to: number) => (to > from ? doc.lineAt(to - 1).number - doc.lineAt(from).number + 1 : 0)

/** The texts of a diff, each side's lines pointing back at the diff's. */
function modelOf(lines: DiffLine[], gaps: DiffGap[], numbered: boolean): DiffModel {
  const originalLines = lines.filter((l) => l.kind !== "add")
  const modifiedLines = lines.filter((l) => l.kind !== "del")
  const text = (l: DiffLine[]) => `${l.map((x) => x.text).join("\n")}\n`
  const { added, removed } = countChanges([{ header: "", lines }])
  return {
    original: text(originalLines),
    modified: text(modifiedLines),
    originalLines,
    modifiedLines,
    lines,
    numbers: numbered
      ? {
          a: (n) => String(originalLines[n - 1]?.oldNo ?? ""),
          b: (n) => String(modifiedLines[n - 1]?.newNo ?? ""),
        }
      : { a: String, b: String },
    gaps,
    added,
    removed,
  }
}

/** The lines of two texts, the unchanged ones included, as the merge view's diff has them. */
export function linesOfTexts(before: string, after: string): DiffLine[] {
  const a = Text.of(before.split("\n"))
  const b = Text.of(after.split("\n"))
  const out: DiffLine[] = []
  let ia = 1
  let ib = 1
  const context = (to: number) => {
    for (; ia < to; ia++, ib++) out.push({ kind: "context", oldNo: ia, newNo: ib, text: a.line(ia).text })
  }
  for (const c of Chunk.build(a, b, { scanLimit: 500 })) {
    const aFrom = c.toA > c.fromA ? a.lineAt(c.fromA).number : a.lineAt(Math.min(c.fromA, a.length)).number
    const bFrom = c.toB > c.fromB ? b.lineAt(c.fromB).number : b.lineAt(Math.min(c.fromB, b.length)).number
    context(aFrom)
    const na = linesIn(a, c.fromA, c.toA)
    const nb = linesIn(b, c.fromB, c.toB)
    for (let k = 0; k < na; k++) out.push({ kind: "del", oldNo: aFrom + k, text: a.line(aFrom + k).text })
    for (let k = 0; k < nb; k++) out.push({ kind: "add", newNo: bFrom + k, text: b.line(bFrom + k).text })
    ia = aFrom + na
    ib = bFrom + nb
  }
  context(a.lines + 1)
  // The empty line after a final line break is no line of the text.
  if (after.endsWith("\n") && before.endsWith("\n")) out.pop()
  return out
}

/** The model of a diff of two texts. */
export function modelOfTexts(before: string, after: string): DiffModel {
  return modelOf(linesOfTexts(before, after), [], false)
}

/** The model of a parsed file: its hunks, with a gap before each that says what was skipped. */
export function modelOfFile(file: FileDiff): DiffModel {
  const lines: DiffLine[] = []
  const gaps: DiffGap[] = []
  let nextOld = 1
  let a = 1
  let b = 1
  for (const hunk of file.hunks) {
    const start = hunk.oldStart ?? hunk.lines.find((l) => l.oldNo)?.oldNo ?? nextOld
    const skipped = Math.max(0, start - nextOld)
    if (skipped > 0 || hunk.header)
      gaps.push({
        a,
        b,
        label: skipped > 0 ? `${skipped} unchanged line${skipped === 1 ? "" : "s"}` : "",
        header: hunk.header,
      })
    for (const l of hunk.lines) {
      lines.push(l)
      if (l.kind !== "add") a++
      if (l.kind !== "del") b++
    }
    nextOld = start + hunk.lines.filter((l) => l.kind !== "add").length
  }
  return modelOf(lines, gaps, true)
}
