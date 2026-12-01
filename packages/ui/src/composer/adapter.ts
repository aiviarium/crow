// The composer's contenteditable as an editor ui-sdk's trigger menu reads and writes (its TextEditorAdapter): text
// and caret in flat positions, where a chip reads as U+FFFC just as ui-sdk's own token editors read a token.

import type { EditorChange, TextEditorAdapter, TextRange, TokenInsert } from "@ui-sdk/solid/trigger-menu"
import { flatText, rangeOf, selectionFlat } from "./editor"

export interface ComposerEditor extends TextEditorAdapter {
  /** Tells the menu what changed: the composer calls it after every edit, caret move and composition event. */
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
