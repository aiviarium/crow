// The pure side of crow.context-widget@1: the compact count and how a context window splits into parts.

import type { Hue } from "@aiviarium/sparrow-client/ui"

/** `1234` as "1.2k", `124000` as "124k", `1500000` as "1.5M": a count of tokens at a glance. */
export function compactCount(n: number): string {
  const abs = Math.abs(n)
  const round = (v: number) => (Math.abs(v) < 10 ? Math.round(v * 10) / 10 : Math.round(v))
  if (abs >= 1_000_000) return `${round(n / 1_000_000)}M`
  if (abs >= 1000) return `${round(n / 1000)}k`
  return String(Math.round(n))
}

/** One part of what fills a context window. */
export interface ContextPart {
  /** Its short name: "System", "Tools", "Files", "Chat". */
  label: string
  /** Its size, in the same unit as the total. */
  value: number
  /** The size as shown: "12k". Default the widget's format of `value`. */
  display?: string
  /** Its colour. Default the next label hue, so neighbours differ. */
  hue?: Hue
}

/** The share of `used` in `total` as a whole percentage, from 0 to 100. */
export function sharePercent(used: number, total: number): number {
  return Math.max(0, Math.min(100, Math.round((used / Math.max(1, total)) * 100)))
}

/** A part as drawn: its share of the whole as a fraction for the bar, and as text ("<1%", "28%") for the list. */
export interface DrawnPart {
  label: string
  value: number
  display: string
  hue: Hue | "accent" | undefined
  /** The free rest of the window, drawn as the track. */
  free: boolean
  fraction: number
  share: string
}

/**
 * The parts of a window of `total` as drawn, then the free rest when there is any (named `freeLabel`). A total smaller
 * than the parts grows to them.
 */
export function drawnParts(
  parts: readonly ContextPart[],
  total: number,
  format: (n: number) => string,
  freeLabel = "Free",
): DrawnPart[] {
  const used = parts.reduce((sum, p) => sum + Math.max(0, p.value), 0)
  const whole = Math.max(1, total, used)
  const share = (v: number) => {
    const n = (v * 100) / whole
    return `${n > 0 && n < 1 ? "<1" : Math.round(n)}%`
  }
  const out: DrawnPart[] = parts.map((p) => {
    const value = Math.max(0, p.value)
    return {
      label: p.label,
      value,
      display: p.display ?? format(value),
      hue: p.hue,
      free: false,
      fraction: value / whole,
      share: share(value),
    }
  })
  const free = whole - used
  if (free > 0)
    out.push({
      label: freeLabel,
      value: free,
      display: format(free),
      hue: undefined,
      free: true,
      fraction: free / whole,
      share: share(free),
    })
  return out
}
