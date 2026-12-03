// The DOM side of the composer's editor adapter: text and caret in flat positions, where a chip reads as U+FFFC.

import { flatText, rangeOf, selectionFlat } from "./editor"

export interface TextRange {
  start: number
  end: number
}

export interface TokenInsert {
  type: string
  value: string
  label: string
  data?: Record<string, unknown>
}

export type EditorChange =
  | { type: "input"; range: TextRange; inserted: string; user: boolean }
  | { type: "selection" }
  | { type: "compositionstart" }
  | { type: "compositionend" }

export interface TextEditorAdapter {
  element: HTMLElement
  tokens?: boolean
  textBefore(length: number): { text: string; offset: number } | null
  selection(): TextRange | null
  rectAt(offset: number): { x: number; y: number; width: number; height: number } | null
  replace(range: TextRange, content: string | TokenInsert): void
  subscribe(listener: (change: EditorChange) => void): () => void
  composing(): boolean
  submit?: (event?: Event) => void
}

export interface ComposerEditor extends TextEditorAdapter {
  /** Tells listeners what changed: the composer calls it after every edit, caret move and composition event. */
  emit(change: EditorChange): void
}

export function createComposerEditor(options: {
  element: HTMLElement
  composing: () => boolean
  /** Writes text or a picked item's token over a flat range, and leaves the caret after it. */
  replace: (range: TextRange, content: string | TokenInsert) => void
  submit?: (event?: Event) => void
}): ComposerEditor {
  const listeners = new Set<(change: EditorChange) => void>()
  const el = options.element
  const focused = () => el.isConnected && el.ownerDocument.activeElement === el
  return {
    element: el,
    tokens: true,
    textBefore(length) {
      const sel = focused() ? selectionFlat(el) : null
      if (!sel) return null
      const start = Math.max(0, sel.end - length)
      return { text: flatText(el).slice(start, sel.end), offset: start }
    },
    selection: () => (focused() ? selectionFlat(el) : null),
    rectAt(offset) {
      try {
        const r = rangeOf(el, offset).getBoundingClientRect()
        return { x: r.x, y: r.y, width: r.width, height: r.height }
      } catch {
        return null
      }
    },
    replace: (range, content) => options.replace(range, content),
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    composing: options.composing,
    submit: options.submit,
    emit(change) {
      for (const l of [...listeners]) l(change)
    },
  }
}
