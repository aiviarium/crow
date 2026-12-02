// The writing assistant as a ProseMirror plugin, made from a ProseMirror the caller passes in, so it never brings a
// copy of its own: plugin.ts makes it with the prosemirror-state and prosemirror-view the host's bundler resolves,
// and a page that loads ProseMirror itself (the playground) passes what it loaded.
//
// The plugin decides when the assistant opens (Mod-J, or openAssistant(view) from a toolbar button or a "/" menu),
// keeps the range it is about in step with every edit and marks it, and draws crow.writing-assistant@1 over the
// editor. The handler's answer streams into the overlay; the document changes only when the person accepts it, in one
// undo step. Accepted text goes through the editor's own clipboardTextParser when it has one (a Rookery field's reads
// Markdown), else each line becomes a paragraph.

import { cell, useCell, useVersion } from "@crow/kit"
import type { EditorState, Plugin, PluginKey, TextSelection } from "prosemirror-state"
import type { Decoration, DecorationSet, EditorView } from "prosemirror-view"
import { createRoot, type Root } from "react-dom/client"
import { ensureCrowStyles } from "../styles"
import { type AssistAsk, type AssistSession, createAssistSession, paragraphsOf, requestContext } from "./session"
import type { AiActionSpec, AiCopy, AiHandler } from "./types"
import { type AssistAnchor, WritingAssistant } from "./WritingAssistant"

/** The ProseMirror values the plugin is made with: the host's, so its plugin and decorations are the editor's kind. */
export interface AssistProsemirror {
  Plugin: typeof Plugin
  PluginKey: typeof PluginKey
  TextSelection: typeof TextSelection
  Decoration: typeof Decoration
  DecorationSet: typeof DecorationSet
}

export interface AssistantPluginOptions {
  /** Answers the requests with a stream of text. */
  handler: AiHandler
  /** The wording; AI_COPY_DEFAULTS for what is left out. */
  copy?: Partial<AiCopy>
  /** The quick actions. Default AI_ACTIONS. */
  actions?: readonly AiActionSpec[]
  /** The key that opens it, in ProseMirror's notation. Default "Mod-j"; false for none. */
  shortcut?: string | false
  /** Hears what went wrong when a request fails, for a toast. The overlay shows it too. */
  onError?: (message: string) => void
}

export interface AssistRange {
  from: number
  to: number
}

/** The plugin's state: whether the assistant is open, the range it is about, and whether an answer is pending for it. */
export interface AssistState {
  open: boolean
  range: AssistRange
  pending: boolean
}

type Meta = { open: AssistRange } | { close: true } | { pending: boolean }

const CLOSED: AssistState = { open: false, range: { from: 0, to: 0 }, pending: false }

/** Marks the assistant's plugin among a state's plugins, for openAssistant. */
const MARK = "crowAssistant"

const isMac = () => typeof navigator !== "undefined" && /Mac|iP(hone|[oa]d)/.test(navigator.platform)

/** Whether a key event is a shortcut written as ProseMirror writes them: "Mod-j", "Shift-Mod-k", "Alt-a". */
export function matchesShortcut(ev: KeyboardEvent, shortcut: string, mac = isMac()): boolean {
  const parts = shortcut.split(/-(?!$)/)
  const key = parts.pop()?.toLowerCase()
  if (!key) return false
  let ctrl = false
  let meta = false
  let alt = false
  let shift = false
  for (const m of parts) {
    if (/^(cmd|meta|m)$/i.test(m)) meta = true
    else if (/^(ctrl|control|c)$/i.test(m)) ctrl = true
    else if (/^(alt|a)$/i.test(m)) alt = true
    else if (/^(shift|s)$/i.test(m)) shift = true
    else if (/^mod$/i.test(m)) {
      if (mac) meta = true
      else ctrl = true
    }
  }
  return ev.key.toLowerCase() === key && ev.ctrlKey === ctrl && ev.metaKey === meta && ev.altKey === alt && ev.shiftKey === shift
}

function pluginOf(state: EditorState): Plugin | undefined {
  return state.plugins.find((p) => (p.spec as Record<string, unknown>)[MARK])
}

/** The assistant's state in an editor state, when the editor has the plugin. */
export function assistantState(state: EditorState): AssistState | undefined {
  const p = pluginOf(state)
  return p ? (p.getState(state) as AssistState | undefined) : undefined
}

/**
 * Opens the assistant on the editor's selection, or at the cursor: for a toolbar's button or a "/" menu's item.
 * False when the editor has no assistant or can't be edited.
 */
export function openAssistant(view: EditorView): boolean {
  const p = pluginOf(view.state)
  if (!p || !view.editable) return false
  const { from, to } = view.state.selection
  view.dispatch(view.state.tr.setMeta(p, { open: { from, to } } satisfies Meta).setMeta("addToHistory", false))
  return true
}

/** Closes the assistant, dropping any answer. */
export function closeAssistant(view: EditorView): void {
  const p = pluginOf(view.state)
  if (p && (p.getState(view.state) as AssistState | undefined)?.open)
    view.dispatch(view.state.tr.setMeta(p, { close: true } satisfies Meta).setMeta("addToHistory", false))
}

/** Makes the assistant's plugin from the given ProseMirror. */
export function makeAssistantPlugin(pm: AssistProsemirror, opts: AssistantPluginOptions): Plugin<AssistState> {
  const key = new pm.PluginKey<AssistState>("crow-assistant")
  const shortcut = opts.shortcut === undefined ? "Mod-j" : opts.shortcut

  return new pm.Plugin<AssistState>({
    key,
    [MARK]: true,
    state: {
      init: () => CLOSED,
      apply(tr, prev) {
        const meta = tr.getMeta(key) as Meta | undefined
        if (meta && "open" in meta) return { open: true, range: meta.open, pending: false }
        if (meta && "close" in meta) return CLOSED
        if (!prev.open) return prev
        const pending = meta && "pending" in meta ? meta.pending : prev.pending
        if (!tr.docChanged) return pending === prev.pending ? prev : { ...prev, pending }
        const from = tr.mapping.map(prev.range.from, 1)
        const to = Math.max(from, tr.mapping.map(prev.range.to, -1))
        return { open: true, range: { from, to }, pending }
      },
    },
    props: {
      handleKeyDown(view, ev) {
        if (!shortcut || ev.isComposing || !matchesShortcut(ev, shortcut)) return false
        if (!key.getState(view.state)?.open) openAssistant(view)
        return true
      },
      decorations(state) {
        const s = key.getState(state)
        if (!s?.open || s.range.to <= s.range.from) return pm.DecorationSet.empty
        return pm.DecorationSet.create(state.doc, [
          pm.Decoration.inline(s.range.from, s.range.to, {
            class: s.pending ? "cr-assist-range cr-assist-range--old" : "cr-assist-range",
          }),
        ])
      },
    },
    view: (view) => new AssistView(view, key, pm, opts),
  })
}

function AssistOverlay(p: {
  open: ReturnType<typeof cell<boolean>>
  hasSelection: ReturnType<typeof cell<boolean>>
  session: AssistSession
  anchor: AssistAnchor
  finalFocus: () => HTMLElement
  copy?: Partial<AiCopy>
  actions?: readonly AiActionSpec[]
  onAsk: (a: AssistAsk) => void
  onRetry: () => void
  onAccept: () => void
  onClose: () => void
}) {
  const open = useCell(p.open)
  const hasSelection = useCell(p.hasSelection)
  useVersion(p.session)
  return (
    <WritingAssistant
      open={open}
      anchor={p.anchor}
      finalFocus={p.finalFocus()}
      hasSelection={hasSelection}
      status={p.session.status()}
      text={p.session.text()}
      error={p.session.error()}
      asked={p.session.asked()}
      copy={p.copy}
      actions={p.actions}
      onAsk={p.onAsk}
      onStop={() => p.session.stop()}
      onRetry={p.onRetry}
      onAccept={p.onAccept}
      onDiscard={p.onClose}
      onClose={p.onClose}
    />
  )
}

/** The plugin's part of the page: the overlay, drawn with React next to the editor. */
class AssistView {
  private readonly host: HTMLElement
  private readonly root: Root
  private readonly openCell = cell(false)
  private readonly hasSelectionCell = cell(false)
  private readonly session: AssistSession
  private wasOpen = false

  constructor(
    private view: EditorView,
    private readonly key: PluginKey<AssistState>,
    private readonly pm: AssistProsemirror,
    private readonly opts: AssistantPluginOptions,
  ) {
    const doc = view.dom.ownerDocument
    ensureCrowStyles(doc)
    this.host = doc.createElement("div")
    this.host.className = "cr-assist-host"
    // Inside the nearest .sp-ui, so the kit's tokens reach the overlay; one of its own otherwise.
    const ui = view.dom.closest(".sp-ui")
    if (!ui) this.host.classList.add("sp-ui")
    ;(ui ?? doc.body).append(this.host)

    const session = createAssistSession(() => this.opts.handler, this.opts.onError)
    this.session = session
    const anchor: AssistAnchor = { getBoundingClientRect: () => this.anchorRect() }

    this.root = createRoot(this.host)
    this.root.render(
      <AssistOverlay
        open={this.openCell}
        hasSelection={this.hasSelectionCell}
        session={session}
        anchor={anchor}
        finalFocus={() => this.view.dom}
        copy={this.opts.copy}
        actions={this.opts.actions}
        onAsk={(a) => this.ask(a)}
        onRetry={() => {
          this.setPending(true)
          void session.retry()
        }}
        onAccept={() => this.accept()}
        onClose={() => this.close()}
      />,
    )
  }

  private get state(): AssistState {
    return this.key.getState(this.view.state) ?? CLOSED
  }

  update(view: EditorView): void {
    this.view = view
    const s = this.state
    // Closed from outside (the document replaced, closeAssistant): drop the answer and stop the request.
    if (this.wasOpen && !s.open) this.session.reset()
    this.wasOpen = s.open
    this.openCell.set(s.open)
    this.hasSelectionCell.set(s.range.to > s.range.from)
  }

  private dispatchMeta(meta: Meta) {
    this.view.dispatch(this.view.state.tr.setMeta(this.key, meta).setMeta("addToHistory", false))
  }

  private setPending(pending: boolean) {
    if (this.state.open && this.state.pending !== pending) this.dispatchMeta({ pending })
  }

  private ask(a: AssistAsk) {
    const { from, to } = this.state.range
    this.setPending(true)
    void this.session.run(a, requestContext(this.view.state.doc, from, to))
  }

  private close() {
    this.session.reset()
    if (this.state.open) this.dispatchMeta({ close: true })
    this.view.focus()
  }

  /** Replaces the range with the answer, in one transaction, and puts the cursor after it. */
  private accept() {
    const text = this.session.text().replace(/\s+$/, "")
    const s = this.state
    const lines = paragraphsOf(text)
    if (!s.open || !lines.length) return this.close()
    const { from, to } = s.range
    const { state } = this.view
    const tr = state.tr
    const parse = this.view.someProp("clipboardTextParser")
    if (parse) {
      tr.replaceRange(from, to, parse(text, state.doc.resolve(from), false, this.view))
    } else {
      tr.insertText(lines[0] ?? "", from, to)
      let pos = from + (lines[0]?.length ?? 0)
      for (const line of lines.slice(1)) {
        tr.split(pos)
        pos += 2
        if (line) tr.insertText(line, pos)
        pos += line.length
      }
    }
    const end = tr.mapping.map(to, 1)
    tr.setSelection(this.pm.TextSelection.near(tr.doc.resolve(Math.min(end, tr.doc.content.size)), -1))
    tr.setMeta(this.key, { close: true } satisfies Meta)
    this.session.reset()
    this.view.dispatch(tr.scrollIntoView())
    this.view.focus()
  }

  /** The box of the range: from its first line to its last, across the editor when it spans lines. */
  private anchorRect(): DOMRect {
    const box = this.view.dom.getBoundingClientRect()
    const { from, to } = this.state.range
    try {
      const a = this.view.coordsAtPos(from, 1)
      const b = this.view.coordsAtPos(to, -1)
      const top = Math.min(a.top, b.top)
      const bottom = Math.max(a.bottom, b.bottom)
      const oneLine = Math.abs(a.top - b.top) < 2
      const left = oneLine ? a.left : box.left
      const right = oneLine ? Math.max(a.left + 1, b.right) : box.right
      return {
        x: left,
        y: top,
        left,
        top,
        right,
        bottom,
        width: right - left,
        height: bottom - top,
        toJSON: () => ({}),
      } as DOMRect
    } catch {
      return box
    }
  }

  destroy(): void {
    this.session.reset()
    this.root.unmount()
    this.host.remove()
  }
}
