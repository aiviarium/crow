// Line and word diffing (Myers), unified patch parsing, and the row model crow.diff-view@1 draws: hunks of lines
// with the unchanged runs between them folded, side-by-side rows, and line keys for selecting lines.

export interface DiffSegment {
  text: string
  /** True for the words that differ between a removed and an added line. */
  changed: boolean
}

export type DiffKind = "context" | "add" | "del"

export interface DiffLine {
  kind: DiffKind
  /** Line number in the old text, for context and removed lines. */
  oldNo?: number
  /** Line number in the new text, for context and added lines. */
  newNo?: number
  text: string
  /** Word-level segments, set on removed and added lines that were paired. */
  segments?: DiffSegment[]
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

export type DiffOp = { type: "equal" | "add" | "del"; a?: number; b?: number }

/** Myers shortest edit script between two arrays of strings. */
export function myers(a: readonly string[], b: readonly string[]): DiffOp[] {
  const n = a.length
  const m = b.length
  const max = n + m
  if (max === 0) return []
  const offset = max
  const v = new Int32Array(2 * max + 2)
  const trace: Int32Array[] = []
  let found = false
  for (let d = 0; d <= max && !found; d++) {
    trace.push(v.slice())
    for (let k = -d; k <= d; k += 2) {
      let x: number
      if (k === -d || (k !== d && (v[offset + k - 1] as number) < (v[offset + k + 1] as number))) x = v[offset + k + 1] as number
      else x = (v[offset + k - 1] as number) + 1
      let y = x - k
      while (x < n && y < m && a[x] === b[y]) {
        x++
        y++
      }
      v[offset + k] = x
      if (x >= n && y >= m) {
        found = true
        break
      }
    }
  }
  const ops: DiffOp[] = []
  let x = n
  let y = m
  for (let d = trace.length - 1; d >= 0; d--) {
    const vd = trace[d] as Int32Array
    const k = x - y
    let prevK: number
    if (k === -d || (k !== d && (vd[offset + k - 1] as number) < (vd[offset + k + 1] as number))) prevK = k + 1
    else prevK = k - 1
    const prevX = vd[offset + prevK] as number
    const prevY = prevX - prevK
    while (x > prevX && y > prevY) {
      x--
      y--
      ops.push({ type: "equal", a: x, b: y })
    }
    if (d > 0) {
      if (x === prevX) {
        y--
        ops.push({ type: "add", b: y })
      } else {
        x--
        ops.push({ type: "del", a: x })
      }
    }
  }
  return ops.reverse()
}

const TOKEN = /\s+|[A-Za-z0-9_]+|[^\sA-Za-z0-9_]/g

/** Word-level diff of two lines: the segments of each side, with the differing words marked. */
export function diffWords(oldText: string, newText: string): { old: DiffSegment[]; new: DiffSegment[] } {
  const a = oldText.match(TOKEN) ?? []
  const b = newText.match(TOKEN) ?? []
  const ops = myers(a, b)
  const left: DiffSegment[] = []
  const right: DiffSegment[] = []
  const push = (list: DiffSegment[], text: string, changed: boolean) => {
    const last = list[list.length - 1]
    if (last && last.changed === changed) last.text += text
    else list.push({ text, changed })
  }
  for (const op of ops) {
    if (op.type === "equal") {
      push(left, a[op.a as number] as string, false)
      push(right, b[op.b as number] as string, false)
    } else if (op.type === "del") push(left, a[op.a as number] as string, true)
    else push(right, b[op.b as number] as string, true)
  }
  return { old: absorbNoise(left), new: absorbNoise(right) }
}

/**
 * A short run of spaces or punctuation left unchanged between two changes ("0.0.0.0" against "self.config") joins
 * them, so a rewritten stretch reads as one mark instead of a comb.
 */
function absorbNoise(segments: DiffSegment[]): DiffSegment[] {
  const out: DiffSegment[] = []
  segments.forEach((seg, i) => {
    const noise =
      !seg.changed &&
      segments[i - 1]?.changed === true &&
      segments[i + 1]?.changed === true &&
      /^[^A-Za-z0-9_]{1,2}$/.test(seg.text)
    const changed = seg.changed || noise
    const last = out[out.length - 1]
    if (last && last.changed === changed) last.text += seg.text
    else out.push({ text: seg.text, changed })
  })
  return out
}

function splitLines(text: string): string[] {
  if (text === "") return []
  const lines = text.split("\n")
  if (lines[lines.length - 1] === "") lines.pop()
  return lines
}

/** Pair removed and added lines that sit next to each other and add word-level segments to them. */
function pairWords(lines: DiffLine[]): void {
  let i = 0
  while (i < lines.length) {
    if ((lines[i] as DiffLine).kind !== "del") {
      i++
      continue
    }
    let j = i
    while (j < lines.length && (lines[j] as DiffLine).kind === "del") j++
    let k = j
    while (k < lines.length && (lines[k] as DiffLine).kind === "add") k++
    const dels = j - i
    const adds = k - j
    for (let p = 0; p < Math.min(dels, adds); p++) {
      const del = lines[i + p] as DiffLine
      const add = lines[j + p] as DiffLine
      const words = diffWords(del.text, add.text)
      // Skip pairs that share no word: marking the whole line adds no information.
      const shared = (s: DiffSegment) => !s.changed && /[A-Za-z0-9_]/.test(s.text)
      if (words.old.some(shared) || words.new.some(shared)) {
        del.segments = words.old
        add.segments = words.new
      }
    }
    i = k
  }
}

/** Every line of the diff of two strings, the unchanged ones included, with word segments on paired changes. */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = splitLines(before)
  const b = splitLines(after)
  const all: DiffLine[] = myers(a, b).map((op) =>
    op.type === "equal"
      ? {
          kind: "context",
          oldNo: (op.a as number) + 1,
          newNo: (op.b as number) + 1,
          text: a[op.a as number] as string,
        }
      : op.type === "del"
        ? { kind: "del", oldNo: (op.a as number) + 1, text: a[op.a as number] as string }
        : { kind: "add", newNo: (op.b as number) + 1, text: b[op.b as number] as string },
  )
  pairWords(all)
  return all
}

/** Which lines stay in view: the changes and `context` lines on each side of them. */
function keptLines(lines: DiffLine[], context: number): boolean[] {
  const keep = new Array<boolean>(lines.length).fill(false)
  lines.forEach((line, i) => {
    if (line.kind === "context") return
    for (let d = -context; d <= context; d++) if (i + d >= 0 && i + d < lines.length) keep[i + d] = true
  })
  return keep
}

/** Diff two strings into hunks with `context` unchanged lines around each change (default 3). */
export function diffStrings(before: string, after: string, options: { context?: number } = {}): DiffHunk[] {
  const all = diffLines(before, after)
  if (!all.some((l) => l.kind !== "context")) return []
  const keep = keptLines(all, options.context ?? 3)
  const hunks: DiffHunk[] = []
  let current: DiffLine[] | undefined
  for (let i = 0; i < all.length; i++) {
    if (keep[i]) {
      if (!current) {
        current = []
        hunks.push({ header: "", lines: current })
      }
      current.push(all[i] as DiffLine)
    } else current = undefined
  }
  for (const hunk of hunks) hunk.header = hunkHeader(hunk.lines)
  return hunks
}

/**
 * What a diff view draws, in order: runs of lines, and gaps where unchanged lines are folded. A gap from two strings
 * holds its lines, so it can be opened; a gap from a patch has only its count and the next hunk's header.
 */
export type DiffChunk =
  | { kind: "lines"; lines: DiffLine[] }
  | { kind: "gap"; id: number; count: number; lines?: DiffLine[]; header?: string }

/**
 * Folds the unchanged runs of `lines` (from diffLines) that lie more than `context` lines from a change (default 3).
 * A run of one line stays in view, since its fold would take as much room. No changes gives no chunks.
 */
export function foldLines(lines: DiffLine[], context = 3): DiffChunk[] {
  if (!lines.some((l) => l.kind !== "context")) return []
  const keep = keptLines(lines, context)
  const chunks: DiffChunk[] = []
  let gaps = 0
  let i = 0
  while (i < lines.length) {
    const shown = keep[i]
    let j = i
    while (j < lines.length && keep[j] === shown) j++
    const run = lines.slice(i, j)
    const last = chunks[chunks.length - 1]
    if (!shown && run.length > 1) chunks.push({ kind: "gap", id: gaps++, count: run.length, lines: run })
    else if (last?.kind === "lines") last.lines.push(...run)
    else chunks.push({ kind: "lines", lines: run })
    i = j
  }
  return chunks
}

/** The chunks of a parsed file: each hunk after a gap with its header and the count of lines skipped before it. */
export function patchChunks(file: FileDiff): DiffChunk[] {
  const chunks: DiffChunk[] = []
  let nextOld = 1
  file.hunks.forEach((hunk, id) => {
    const start = hunk.oldStart ?? hunk.lines.find((l) => l.oldNo)?.oldNo ?? nextOld
    chunks.push({ kind: "gap", id, count: Math.max(0, start - nextOld), header: hunk.header })
    chunks.push({ kind: "lines", lines: hunk.lines })
    nextOld = start + hunk.lines.filter((l) => l.kind !== "add").length
  })
  return chunks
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

function hunkHeader(lines: DiffLine[]): string {
  const old = lines.filter((l) => l.kind !== "add")
  const next = lines.filter((l) => l.kind !== "del")
  const oldStart = old[0]?.oldNo ?? lines.find((l) => l.oldNo)?.oldNo ?? 0
  const newStart = next[0]?.newNo ?? lines.find((l) => l.newNo)?.newNo ?? 0
  return `@@ -${oldStart},${old.length} +${newStart},${next.length} @@`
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
  for (const f of files) for (const h of f.hunks) pairWords(h.lines)
  return files.filter((f) => f.hunks.length > 0)
}

function stripPrefix(path: string): string {
  const clean = path.split("\t")[0] as string
  return clean === "/dev/null" ? clean : clean.replace(/^[ab]\//, "")
}

export interface SplitRow {
  left?: DiffLine
  right?: DiffLine
}

/** Lay a hunk's lines out in two columns: removed lines on the left, added on the right, paired in order. */
export function toSplitRows(lines: DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i] as DiffLine
    if (line.kind === "context") {
      rows.push({ left: line, right: line })
      i++
    } else {
      const dels: DiffLine[] = []
      const adds: DiffLine[] = []
      while (i < lines.length && (lines[i] as DiffLine).kind === "del") dels.push(lines[i++] as DiffLine)
      while (i < lines.length && (lines[i] as DiffLine).kind === "add") adds.push(lines[i++] as DiffLine)
      for (let p = 0; p < Math.max(dels.length, adds.length); p++) rows.push({ left: dels[p], right: adds[p] })
    }
  }
  return rows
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
