// The `/`, `@` and `$` triggers of the composer: finding the one at the caret, the rules ui-sdk's trigger menu
// matches with, and filtering items by what was typed after the trigger.

import type { TriggerChar } from "./editor"

export type { TriggerChar } from "./editor"

export interface ActiveTrigger {
  char: TriggerChar
  /** Index of the trigger character in the text. */
  start: number
  /** What was typed after it. */
  query: string
}

/**
 * The trigger the caret is inside, if any. `@` and `$` start a word; `/` must start a line. Returns null when the
 * word under the caret does not begin with a trigger. A chip (U+FFFC) ends a word as whitespace does, as in ui-sdk's
 * matching, but a `/` right after one is still not at a line start.
 */
export function findTrigger(text: string, caret: number): ActiveTrigger | null {
  let i = Math.min(caret, text.length)
  while (i > 0 && !/[\s\uFFFC]/.test(text[i - 1] as string)) i--
  const word = text.slice(i, caret)
  const char = word[0]
  if (char !== "/" && char !== "@" && char !== "$") return null
  if (char === "/" && !(i === 0 || text[i - 1] === "\n")) return null
  return { char, start: i, query: word.slice(1) }
}

/** What a query may hold: anything but whitespace and chips, as `findTrigger` reads a word. */
export const QUERY_CHAR = /[^\s\uFFFC]/u

/** How ui-sdk's trigger menu matches each trigger, the same way `findTrigger` does. */
export function triggerRule(char: TriggerChar): { char: TriggerChar; boundary: "line" | "word"; pattern: RegExp } {
  return { char, boundary: char === "/" ? "line" : "word", pattern: QUERY_CHAR }
}

export interface Matchable {
  label: string
  description?: string
  keywords?: string
}

export interface Match<T> {
  item: T
  /** Matched character range inside `label`, for highlighting. */
  range?: [start: number, end: number]
}

/**
 * Filters by the typed query: label prefix first, then label substring, then description or keywords. An empty query
 * keeps every item.
 */
export function filterItems<T extends Matchable>(items: readonly T[], query: string): Match<T>[] {
  const q = query.toLowerCase()
  if (!q) return items.map((item) => ({ item }))
  const prefix: Match<T>[] = []
  const inside: Match<T>[] = []
  const other: Match<T>[] = []
  for (const item of items) {
    const label = item.label.toLowerCase()
    const at = label.indexOf(q)
    if (at === 0) prefix.push({ item, range: [0, q.length] })
    else if (at > 0) inside.push({ item, range: [at, at + q.length] })
    else if (`${item.description ?? ""} ${item.keywords ?? ""}`.toLowerCase().includes(q)) other.push({ item })
  }
  return [...prefix, ...inside, ...other]
}

/** The tabs of a trigger's menu: All and each group, or none when no item has a group. */
export function tabsOf(items: readonly { group?: string }[]): string[] {
  const groups = [...new Set(items.map((i) => i.group).filter((g): g is string => Boolean(g)))]
  return groups.length > 0 ? ["All", ...groups] : []
}
