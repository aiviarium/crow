// The pure side of crow.chat-media@1 and crow.media-viewer@1: the item type, how a list of items is laid out, the
// formatters, the waveform bars and the swipe decision. Kept apart from the parts so they are tested as functions.

/** One piece of media in a message: an image, audio, a video or a file. Sources are URLs or object URLs. */
export interface ChatMediaItem {
  kind: "image" | "audio" | "video" | "file"
  /** The URL or object URL. Not needed while `pending`. */
  src?: string
  /** Alt text of an image or video; also the caption in the viewer. */
  alt?: string
  /** File name, shown on a file card and in the viewer. */
  name?: string
  /** Size in bytes, shown on a file card. */
  size?: number
  /** MIME type, such as `application/pdf`. A file card shows it as a short label. */
  type?: string
  /** Natural width of an image or video, in px. With `height` it sets the aspect ratio before the media loads. */
  width?: number
  /** Natural height, in px. */
  height?: number
  /** Length of audio or video, in seconds, shown before the metadata loads. */
  duration?: number
  /** Video only: the frame shown before it plays. */
  poster?: string
  /** Still arriving: a placeholder at the final aspect ratio, so the message doesn't jump when it lands. */
  pending?: boolean
  /** Audio only: bar heights from 0 to 1 for the waveform. Default bars made from the source. */
  waveform?: number[]
}

/** How many images a grid shows; the last one shown carries "+N" for the rest. */
export const GRID_MAX = 4

/** How far a finger has to travel sideways for a swipe to change the image, in px. */
export const SWIPE_DISTANCE = 48

/** `0:07`, `3:25`, `1:02:09`. */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, "0")
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`
}

/** A short label for a file name or a MIME type: `PDF`, `CSV`, `GZ`. The name's extension wins. */
export function fileTypeLabel(item: Pick<ChatMediaItem, "type" | "name">): string | undefined {
  const ext = item.name?.includes(".") ? item.name.split(".").pop() : undefined
  if (ext) return ext.toUpperCase()
  if (!item.type) return undefined
  const sub = item.type.split("/").pop() ?? item.type
  return sub
    .replace(/^(x-|vnd\.)/, "")
    .split(/[.+]/)[0]
    ?.toUpperCase()
}

/** `900 B`, `2.5 MB`: a file's size on its card. */
export function fileSizeText(n: number): string {
  if (n < 1024) return `${n} B`
  const units = ["KB", "MB", "GB", "TB"]
  let v = n / 1024
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(v)} ${units[i]}`
}

/** The icon of a file card: an archive, a table or a plain file. */
export function fileIcon(item: Pick<ChatMediaItem, "type" | "name">): "archive" | "chart-column" | "file-text" | "file" {
  const t = `${item.type ?? ""} ${item.name ?? ""}`.toLowerCase()
  if (/zip|tar|gzip|rar|7z|compressed/.test(t)) return "archive"
  if (/csv|sheet|excel/.test(t)) return "chart-column"
  if (/pdf|text|markdown|\.md\b|\.txt\b/.test(t)) return "file-text"
  return "file"
}

/** `1280 / 800` for an item with both sides, for CSS aspect-ratio. */
export const ratioOf = (item: Pick<ChatMediaItem, "width" | "height">): string | undefined =>
  item.width && item.height ? `${item.width} / ${item.height}` : undefined

/** An image as laid out: the item, its place in `items`, and its place in the viewer (-1 when it can't be viewed). */
export interface ShownImage {
  item: ChatMediaItem
  index: number
  view: number
}

/** A run of images next to each other, or one other item. */
export type MediaRun = { kind: "images"; items: ShownImage[] } | { kind: "one"; item: ChatMediaItem; index: number }

/**
 * Splits items into runs, keeping their order: neighbouring images make one grid, everything else stands alone.
 * `viewable` is what the viewer steps through: the images that have landed, in order.
 */
export function mediaRuns(items: readonly ChatMediaItem[]): { runs: MediaRun[]; viewable: ChatMediaItem[] } {
  const runs: MediaRun[] = []
  const viewable: ChatMediaItem[] = []
  items.forEach((item, index) => {
    if (item.kind !== "image") {
      runs.push({ kind: "one", item, index })
      return
    }
    const view = !item.pending && item.src ? viewable.push(item) - 1 : -1
    const last = runs[runs.length - 1]
    if (last?.kind === "images") last.items.push({ item, index, view })
    else runs.push({ kind: "images", items: [{ item, index, view }] })
  })
  return { runs, viewable }
}

/** How a grid of `count` images is laid out. */
export function gridLayout(count: number): "single" | "pair" | "three" | "grid" {
  return count === 1 ? "single" : count === 2 ? "pair" : count === 3 ? "three" : "grid"
}

/** Bars for a waveform from a string, so the same clip always draws the same shape: `count` heights from 0.2 to 1. */
export function waveBars(seed: string, count = 40): number[] {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
  const out: number[] = []
  for (let i = 0; i < count; i++) {
    h = Math.imul(h ^ (h >>> 15), 2246822507) ^ i
    const r = ((h >>> 0) % 1000) / 1000
    const envelope = Math.sin((Math.PI * (i + 0.5)) / count)
    out.push(0.2 + 0.8 * r * (0.4 + 0.6 * envelope))
  }
  return out
}

/**
 * What a finger's move from (0, 0) to (dx, dy) does in the viewer: 1 for the next image (a swipe to the left), -1
 * for the previous, 0 when it was too short or mostly vertical.
 */
export function swipeStep(dx: number, dy: number): -1 | 0 | 1 {
  if (Math.abs(dx) < SWIPE_DISTANCE || Math.abs(dx) <= Math.abs(dy) * 1.5) return 0
  return dx < 0 ? 1 : -1
}

/** The viewer's index after stepping `delta` from `at` among `count` images; it stops at the ends. */
export function stepIndex(at: number, delta: number, count: number): number {
  if (count < 2) return at
  return Math.min(count - 1, Math.max(0, at + delta))
}
