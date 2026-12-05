// Diffs: @codemirror/merge, side by side (MergeView) or inline (unifiedMergeView), with the editor's look and language.

import { defaultKeymap, history, historyKeymap } from "@codemirror/commands"
import { getChunks, goToNextChunk, goToPreviousChunk, MergeView, unifiedMergeView } from "@codemirror/merge"
import { searchKeymap } from "@codemirror/search"
import { EditorState, type Extension, RangeSet, RangeSetBuilder, StateEffect, StateField } from "@codemirror/state"
import { Decoration, EditorView, GutterMarker, keymap, lineNumberMarkers, lineNumbers, WidgetType } from "@codemirror/view"
import type { CodeMenuItem, DiffEditor, DiffOptions } from "./api"
import { baseExtensions } from "./editor"
import { withoutReserved } from "./keys"
import { loadLanguage } from "./languages"
import { diffTheme } from "./theme"

/** A break between two stretches of a patch, drawn above the line each side's document continues with. */
export interface DiffGap {
  /** The line of the original document it comes before (1-based). */
  a: number
  /** The line of the modified document it comes before. */
  b: number
  /** What it says, such as "12 unchanged lines". */
  label: string
  /** The patch's own note on where it is, such as the function. */
  header?: string
}

/** What the part that draws patches adds to a diff. */
export interface DiffExtras {
  /** The number shown for a line of each document (1-based document line in, text out). Default the line itself. */
  numbers?: { a: (line: number) => string; b: (line: number) => string }
  /** Breaks between stretches of a patch. */
  gaps?: DiffGap[]
  /** Called when a line number is pressed: the side, the document line, and whether the press extends a selection. */
  onPick?: (side: "a" | "b", line: number, extend: boolean) => void
  /** Extensions for the modified document's editor. */
  modified?: Extension
  /** Extensions for the original document's editor. */
  original?: Extension
}

/** A diff drawn: the diff editor, and the editors it is made of. */
export interface DiffHandle extends DiffEditor {
  /** The original side's editor, in side by side. */
  originalView(): EditorView | undefined
  /** The modified side's editor. */
  modifiedView(): EditorView
  /** Marks lines (document lines, 1-based) of each side as picked. */
  setPicked(a: readonly number[], b: readonly number[]): void
}

const setPicked = StateEffect.define<readonly number[]>()

class PickedMarker extends GutterMarker {
  elementClass = "cr-cm-picked"
}
const pickedMarker = new PickedMarker()

/** The lines marked picked: tinted, with their numbers marked too. */
const picked = StateField.define<readonly number[]>({
  create: () => [],
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setPicked)) return e.value
    return value
  },
  provide: (f) => [
    EditorView.decorations.compute([f], (state) => {
      const b = new RangeSetBuilder<Decoration>()
      for (const n of [...state.field(f)].sort((x, y) => x - y)) {
        if (n >= 1 && n <= state.doc.lines)
          b.add(state.doc.line(n).from, state.doc.line(n).from, Decoration.line({ class: "cr-cm-picked" }))
      }
      return b.finish()
    }),
    lineNumberMarkers.compute([f], (state) =>
      RangeSet.of(
        [...state.field(f)]
          .filter((n) => n >= 1 && n <= state.doc.lines)
          .sort((x, y) => x - y)
          .map((n) => pickedMarker.range(state.doc.line(n).from)),
      ),
    ),
  ],
})

class GapWidget extends WidgetType {
  constructor(
    readonly label: string,
    readonly header?: string,
  ) {
    super()
  }
  eq(o: GapWidget) {
    return o.label === this.label && o.header === this.header
  }
  toDOM() {
    const el = document.createElement("div")
    el.className = "cr-cm-gap"
    el.textContent = this.label
    if (this.header) {
      const h = el.appendChild(document.createElement("span"))
      h.className = "cr-cm-gap__header"
      h.textContent = this.header
    }
    return el
  }
  ignoreEvent() {
    return true
  }
}

/** The gaps as block widgets above the lines they come before. */
function gapExtension(gaps: DiffGap[], side: "a" | "b"): Extension {
  return EditorView.decorations.compute([], (state) => {
    const b = new RangeSetBuilder<Decoration>()
    for (const g of [...gaps].sort((x, y) => x[side] - y[side])) {
      const n = Math.min(Math.max(g[side], 1), state.doc.lines)
      b.add(
        state.doc.line(n).from,
        state.doc.line(n).from,
        Decoration.widget({ widget: new GapWidget(g.label, g.header), block: true, side: -1 }),
      )
    }
    return b.finish()
  })
}

export async function createDiffEditor(mount: HTMLElement, options: DiffOptions, extras: DiffExtras = {}): Promise<DiffHandle> {
  const language = await loadLanguage(options.path, options.language)
  const editable = !!options.editable
  let sideBySide = options.sideBySide ?? true
  let original = options.original
  let modified = options.modified
  let merge: MergeView | undefined
  let single: EditorView | undefined

  const wrap = document.createElement("div")
  wrap.className = "cr-cm-diff"
  wrap.style.cssText = options.maxHeight ? `max-height:${options.maxHeight}px;overflow:auto` : "height:100%;overflow:auto"
  mount.appendChild(wrap)

  const common = (side: "a" | "b"): Extension[] => [
    baseExtensions(),
    diffTheme,
    language ?? [],
    lineNumbers({
      formatNumber: (n) => (extras.numbers ? extras.numbers[side](n) : String(n)),
      domEventHandlers: extras.onPick
        ? {
            mousedown: (view, block, e) => {
              extras.onPick?.(side, view.state.doc.lineAt(block.from).number, (e as MouseEvent).shiftKey)
              return true
            },
          }
        : undefined,
    }),
    picked,
    EditorView.contentAttributes.of({ "aria-label": options.label }),
    keymap.of(withoutReserved([...defaultKeymap, ...searchKeymap, ...historyKeymap])),
    extras.gaps ? gapExtension(extras.gaps, side) : [],
    sideBySide ? EditorView.lineWrapping : [],
  ]
  const modifiedExtensions = (): Extension[] => [
    ...common("b"),
    editable ? history() : [],
    EditorState.readOnly.of(!editable),
    EditorView.updateListener.of((u) => {
      if (u.docChanged) {
        modified = u.state.doc.toString()
        options.onChange?.(modified)
      }
    }),
    extras.modified ?? [],
  ]

  const fold = options.context !== undefined ? { margin: options.context, minSize: 4 } : undefined
  const build = () => {
    wrap.textContent = ""
    merge?.destroy()
    single?.destroy()
    merge = single = undefined
    if (sideBySide) {
      merge = new MergeView({
        parent: wrap,
        a: { doc: original, extensions: [...common("a"), EditorState.readOnly.of(true), extras.original ?? []] },
        b: { doc: modified, extensions: modifiedExtensions() },
        highlightChanges: true,
        gutter: true,
        collapseUnchanged: fold,
      })
    } else {
      single = new EditorView({
        parent: wrap,
        doc: modified,
        extensions: [
          modifiedExtensions(),
          unifiedMergeView({
            original,
            mergeControls: false,
            gutter: true,
            highlightChanges: true,
            syntaxHighlightDeletions: true,
            collapseUnchanged: fold,
          }),
        ],
      })
    }
  }
  build()

  const target = () => (merge ? merge.b : (single as EditorView))
  const selection = () => {
    const v = target()
    const r = v.state.selection.main
    return r.empty ? "" : v.state.sliceDoc(r.from, r.to)
  }
  const go = (which: "next" | "previous") => {
    const v = target()
    ;(which === "next" ? goToNextChunk : goToPreviousChunk)({ state: v.state, dispatch: v.dispatch.bind(v) })
  }
  const changes = () => (merge ? merge.chunks.length : (getChunks(target().state)?.chunks.length ?? 0))

  const api: DiffHandle = {
    value: () => target().state.doc.toString(),
    setSides(o, m) {
      if (o === original && m === target().state.doc.toString()) return
      original = o
      modified = m
      const scroll = wrap.scrollTop
      build()
      wrap.scrollTop = scroll
    },
    setSideBySide(on) {
      if (on === sideBySide) return
      sideBySide = on
      modified = target().state.doc.toString()
      build()
    },
    goToChange: go,
    changes,
    focus: () => target().focus(),
    layout: () => target().requestMeasure(),
    menu(): CodeMenuItem[] {
      return [
        { label: "Copy", disabled: selection() === "", run: () => void navigator.clipboard?.writeText(selection()) },
        { label: "Next change", run: () => go("next") },
        { label: "Previous change", run: () => go("previous") },
        { label: sideBySide ? "Inline" : "Side by side", run: () => api.setSideBySide(!sideBySide) },
      ]
    },
    setPicked(a, b) {
      merge?.a.dispatch({ effects: setPicked.of(a) })
      target().dispatch({ effects: setPicked.of(b) })
    },
    originalView: () => merge?.a,
    modifiedView: () => target(),
    destroy() {
      merge?.destroy()
      single?.destroy()
      wrap.remove()
    },
  }
  return api
}
