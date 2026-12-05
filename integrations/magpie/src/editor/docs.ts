// What a page of the documents adds to a field: links to other pages typed as [[, following them, files, colour in
// code blocks, and the headings for an outline.

import { type CodeToken, highlight } from "@crow/kit/highlight.js"
import type { Node, Schema } from "prosemirror-model"
import { Plugin, PluginKey, TextSelection } from "prosemirror-state"
import { Decoration, DecorationSet, type EditorView, type NodeView } from "prosemirror-view"
import type { ImageSource } from "./blocks"
import type { MentionSource } from "./mentions"
import { isDocumentUri } from "./schema"
import { type SuggestItem, suggest } from "./suggest"

/** A file to put in a field: kept by the hub, with its name. */
export interface FileChoice {
  src: string
  name: string
  /** The blob's URI (blob://<id>). */
  blob?: string
  size?: number
  mime?: string
}

type LinkItem = SuggestItem & { uri: string }

/** The [[ picker: pages from the source, put in as links (mentions of the page's URI). */
export function wikiLinks(schema: Schema, source: MentionSource): Plugin {
  const type = schema.nodes.mention!
  return suggest<LinkItem>({
    char: "[[",
    name: source.name ?? "Pages",
    spaces: true,
    maxQuery: 60,
    async items(query) {
      const found = await source.search(query.replace(/\]+$/, ""))
      return found.map((m) => ({ key: m.uri, label: m.label, ...(m.detail ? { detail: m.detail } : {}), glyph: "↗", uri: m.uri }))
    },
    empty: (q) => (q ? `No page matches “${q}”` : (source.hint ?? "Type a page's title")),
    pick(view, item, range) {
      // A "]]" typed after the query goes with it.
      const after = view.state.doc.textBetween(range.to, Math.min(view.state.doc.content.size, range.to + 2), undefined, "￼")
      const to = after === "]]" ? range.to + 2 : range.to
      const node = type.create({ uri: item.uri, label: item.label })
      const tr = view.state.tr.replaceWith(range.from, to, [node, schema.text(" ")])
      tr.setSelection(TextSelection.create(tr.doc, range.from + 2))
      view.dispatch(tr.scrollIntoView())
    },
  })
}

/**
 * A click on a link to a page opens it; a mention of a person stays where it is. The page opens after the view is done
 * with the event: opening it can take this field away mid-click.
 */
export function followLinks(open: (uri: string) => void): Plugin {
  const later = (uri: string) => setTimeout(() => open(uri), 0)
  return new Plugin({
    props: {
      handleClickOn(_view, _pos, node, _nodePos, event) {
        if (node.type.name !== "mention" || !isDocumentUri(node.attrs.uri) || event.button !== 0) return false
        event.preventDefault()
        later(node.attrs.uri as string)
        return true
      },
      handleKeyDown(view, event) {
        // Mod-Enter on a link (the caret just after it) follows it, for the keyboard.
        if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return false
        const { $from, empty } = view.state.selection
        const before = empty ? $from.nodeBefore : undefined
        if (before?.type.name !== "mention" || !isDocumentUri(before.attrs.uri)) return false
        event.preventDefault()
        later(before.attrs.uri as string)
        return true
      },
    },
  })
}

const codeKey = new PluginKey<DecorationSet>("rk-code-colour")

/** The decorations colouring one code block at `pos`. */
function codeDecorations(node: Node, pos: number, tokenize: Tokenizer): Decoration[] {
  const lang = String(node.attrs.language || "")
  if (!lang) return []
  const out: Decoration[] = []
  let at = pos + 1
  tokenize(node.textContent, lang).forEach((line: CodeToken[], i: number) => {
    if (i > 0) at += 1
    for (const t of line) {
      if (t.kind) out.push(Decoration.inline(at, at + t.text.length, { class: `sp-syn-${t.kind}` }))
      at += t.text.length
    }
  })
  return out
}

function allCode(doc: Node, tokenize: Tokenizer): DecorationSet {
  const out: Decoration[] = []
  doc.descendants((n, pos) => {
    if (n.type.name === "code_block") {
      out.push(...codeDecorations(n, pos, tokenize))
      return false
    }
    return n.isBlock
  })
  return DecorationSet.create(doc, out)
}

/** Splits code into coloured tokens by line. */
export type Tokenizer = (code: string, language: string) => CodeToken[][]

/**
 * Colours code blocks that name their language, with the kit's tokenizer; only the blocks a change touched again.
 * `tokenize` is the tokenizer, for a test to count its calls.
 */
export function codeColour(tokenize: Tokenizer = highlight): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: codeKey,
    state: {
      init: (_, state) => allCode(state.doc, tokenize),
      apply(tr, set, _old, state) {
        if (!tr.docChanged) return set
        let next = set.map(tr.mapping, tr.doc)
        const touched = new Set<number>()
        tr.mapping.maps.forEach((map, i) => {
          map.forEach((_s, _e, from, to) => {
            const rest = tr.mapping.slice(i + 1)
            const a = rest.map(from, -1)
            const b = rest.map(to, 1)
            state.doc.nodesBetween(Math.max(0, a), Math.min(state.doc.content.size, b), (n, pos) => {
              if (n.type.name === "code_block") {
                touched.add(pos)
                return false
              }
              return n.isBlock
            })
          })
        })
        for (const pos of touched) {
          const n = state.doc.nodeAt(pos)
          if (!n) continue
          next = next.remove(next.find(pos, pos + n.nodeSize)).add(state.doc, codeDecorations(n, pos, tokenize))
        }
        return next
      },
    },
    props: { decorations: (state) => codeKey.getState(state) },
  })
}

/** A heading of the document, for its outline. */
export interface Heading {
  level: number
  text: string
  /** Where it starts. */
  pos: number
}

/** The document's headings in order. Only top-level blocks and those in quotes and callouts count. */
export function headingsOf(doc: Node): Heading[] {
  const out: Heading[] = []
  doc.descendants((n, pos) => {
    if (n.type.name === "heading") {
      const text = n.textContent.trim()
      if (text) out.push({ level: Number(n.attrs.level) || 1, text, pos })
      return false
    }
    return n.type.name === "blockquote" || n.type.name === "callout" || n.type.name === "doc"
  })
  return out
}

/** Scrolls a heading to the top of the field's scroller and puts the caret in it. */
export function goToHeading(view: EditorView, pos: number): void {
  const n = view.state.doc.nodeAt(pos)
  if (!n) return
  const el = view.nodeDOM(pos) as HTMLElement | null
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos + 1)))
  el?.scrollIntoView?.({ block: "start", behavior: "smooth" })
  view.focus()
}

const fmtSize = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`

/** A file block: its name and size, and a link that downloads it from the address its source resolves. */
export class FileView implements NodeView {
  dom: HTMLElement
  private link: HTMLAnchorElement
  private meta: HTMLElement
  private shown = ""

  constructor(
    private node: Node,
    private images?: ImageSource,
  ) {
    this.dom = document.createElement("div")
    this.dom.className = "rk-fileblock"
    this.dom.contentEditable = "false"
    const icon = document.createElement("span")
    icon.className = "rk-fileblock__icon"
    icon.textContent = "▤"
    icon.setAttribute("aria-hidden", "true")
    this.link = document.createElement("a")
    this.link.className = "rk-fileblock__name"
    this.link.rel = "noopener noreferrer"
    this.link.target = "_blank"
    this.meta = document.createElement("span")
    this.meta.className = "rk-fileblock__meta"
    this.dom.append(icon, this.link, this.meta)
    this.draw()
  }

  private draw() {
    const { src, name, blob, size } = this.node.attrs
    this.link.textContent = name || "File"
    this.link.download = name || ""
    this.meta.textContent = typeof size === "number" ? fmtSize(size) : ""
    const key = `${blob ?? ""} ${src}`
    if (key === this.shown) return
    this.shown = key
    const plain = typeof src === "string" && /^(https?:\/\/|\/(?!\/))/i.test(src) ? src : ""
    const resolve = this.images?.resolveFile ?? this.images?.resolve
    if (blob && resolve) {
      this.link.removeAttribute("href")
      void resolve(blob).then((url) => {
        if (this.shown === key && url) this.link.href = url
      })
    } else if (plain) this.link.href = plain
    else this.link.removeAttribute("href")
  }

  update(node: Node) {
    if (node.type !== this.node.type) return false
    this.node = node
    this.draw()
    return true
  }

  stopEvent(e: Event) {
    return e.target === this.link && e.type === "click"
  }

  ignoreMutation() {
    return true
  }
}

/** A plugin's block where nothing draws it: its type, kept as it is. */
export class PluginBlockView implements NodeView {
  dom: HTMLElement
  constructor(node: Node) {
    this.dom = document.createElement("div")
    this.dom.className = "rk-plugin-block"
    this.dom.contentEditable = "false"
    this.dom.textContent = String(node.attrs.type || "Block")
  }
  ignoreMutation() {
    return true
  }
}

/** Asks for files with the browser's chooser; none when it is cancelled. */
export function chooseFiles(doc: Document): Promise<File[]> {
  return new Promise((done) => {
    const input = doc.createElement("input")
    input.type = "file"
    input.multiple = true
    input.addEventListener("change", () => done([...(input.files ?? [])]), { once: true })
    input.addEventListener("cancel", () => done([]), { once: true })
    input.click()
  })
}

/** Keeps files through the source and puts each in at the caret as a file block; images go in as images. */
export async function insertFiles(view: EditorView, images: ImageSource, files: File[]): Promise<void> {
  const s = view.state.schema
  for (const f of files) {
    if (view.isDestroyed) return
    if (f.type.startsWith("image/") && images.upload && s.nodes.image) {
      const got = await images.upload(f).catch(() => undefined)
      if (got?.src && !view.isDestroyed)
        insertAfter(view, s.nodes.image.create({ src: got.src, alt: got.alt ?? "", blob: got.blob ?? null }))
      continue
    }
    if (!images.uploadFile || !s.nodes.file) continue
    const got = await images.uploadFile(f).catch(() => undefined)
    if (!got?.src || view.isDestroyed) continue
    insertAfter(
      view,
      s.nodes.file.create({
        src: got.src,
        name: got.name,
        blob: got.blob ?? null,
        size: got.size ?? null,
        mime: got.mime ?? null,
      }),
    )
  }
  if (!view.isDestroyed) view.focus()
}

/** Puts a block after the caret's block, or in place of an empty one. */
function insertAfter(view: EditorView, node: Node) {
  const { $from } = view.state.selection
  const d = Math.max(1, $from.depth)
  const empty = $from.parent.isTextblock && $from.parent.content.size === 0 && $from.depth > 0
  const at = empty ? $from.before(d) : $from.depth > 0 ? $from.after(d) : $from.pos
  const tr = empty ? view.state.tr.replaceWith(at, $from.after(d), node) : view.state.tr.insert(at, node)
  view.dispatch(tr.scrollIntoView())
}

/** Dropped or pasted files that aren't images become file blocks, through the source's uploadFile. */
export function fileUploads(images: ImageSource): Plugin {
  const others = (files: FileList | null | undefined) => [...(files ?? [])].filter((f) => !f.type.startsWith("image/"))
  return new Plugin({
    props: {
      handlePaste(view, ev) {
        const files = others(ev.clipboardData?.files)
        if (!files.length) return false
        void insertFiles(view, images, files)
        return true
      },
      handleDrop(view, ev) {
        const files = others((ev as DragEvent).dataTransfer?.files)
        if (!files.length) return false
        ev.preventDefault()
        void insertFiles(view, images, files)
        return true
      },
    },
  })
}
