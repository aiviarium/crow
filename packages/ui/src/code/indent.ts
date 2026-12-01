// The code editor's key edits as pure functions of the text and the selection: Tab and Shift+Tab indent and outdent,
// Enter keeps the line's indentation. crow.code-editor@1 applies the edit through the browser so undo keeps it.

/** Replace `from`..`to` with `insert`, then select `selStart`..`selEnd` (offsets in the new text). */
export interface TextEdit {
  from: number
  to: number
  insert: string
  selStart: number
  selEnd: number
}

const lineStartOf = (text: string, pos: number) => text.lastIndexOf("\n", pos - 1) + 1

/**
 * Tab (or Shift+Tab with `outdent`) over the selection `start`..`end`. Without a line break in the selection Tab puts
 * `unit` in place of it; otherwise, and always for Shift+Tab, every line the selection touches is indented by `unit`
 * or loses up to one unit (or one tab) of its leading whitespace. Blank lines are not indented. Null when nothing
 * changes.
 */
export function indentEdit(text: string, start: number, end: number, unit: string, outdent = false): TextEdit | null {
  if (!outdent && !text.slice(start, end).includes("\n")) {
    const at = start + unit.length
    return { from: start, to: end, insert: unit, selStart: at, selEnd: at }
  }
  const from = lineStartOf(text, start)
  // A selection that ends at the start of a line leaves that line alone.
  const last = end > start && text[end - 1] === "\n" ? end - 1 : end
  const nl = text.indexOf("\n", last)
  const to = nl < 0 ? text.length : nl
  const lines = text.slice(from, to).split("\n")
  // Per line: how many characters were added at its start (negative when removed).
  const deltas = lines.map((line) => {
    if (!outdent) return line.trim() === "" ? 0 : unit.length
    if (line.startsWith("\t")) return -1
    let n = 0
    while (n < unit.length && line[n] === " ") n++
    return -n
  })
  if (deltas.every((d) => d === 0)) return null
  const out = lines.map((line, i) => {
    const d = deltas[i] as number
    return d > 0 ? unit + line : line.slice(-d)
  })
  // Maps an offset in the old block to the new one. An offset at the very start of an indented line stays there
  // for the selection's start, so whole lines stay selected as whole lines.
  const map = (pos: number, isStart: boolean): number => {
    let oldAt = from
    let newAt = from
    for (let i = 0; i < lines.length; i++) {
      const len = (lines[i] as string).length
      const d = deltas[i] as number
      if (pos <= oldAt + len) {
        const col = pos - oldAt
        if (d > 0) return newAt + (col === 0 && isStart ? 0 : col + d)
        return newAt + Math.max(0, col + d)
      }
      oldAt += len + 1
      newAt += len + d + 1
    }
    return pos + newAt - oldAt
  }
  const selStart = map(start, true)
  return { from, to, insert: out.join("\n"), selStart, selEnd: Math.max(selStart, map(end, start === end)) }
}

/**
 * Enter at `start`..`end`: a line break, then the current line's leading whitespace, and one more `unit` after an
 * opening bracket.
 */
export function newlineEdit(text: string, start: number, end: number, unit: string): TextEdit {
  const lineStart = lineStartOf(text, start)
  const before = text.slice(lineStart, start)
  const indent = /^[ \t]*/.exec(before)?.[0] ?? ""
  const extra = /[{[(]\s*$/.test(before) ? unit : ""
  const insert = `\n${indent}${extra}`
  const at = start + insert.length
  return { from: start, to: end, insert, selStart: at, selEnd: at }
}

/** The 1-based line `pos` is on. */
export function lineAt(text: string, pos: number): number {
  let n = 1
  for (let i = text.indexOf("\n"); i >= 0 && i < pos; i = text.indexOf("\n", i + 1)) n++
  return n
}
