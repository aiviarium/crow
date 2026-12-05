// The schema for a field's features. A plain field has only paragraphs and breaks, so pasted formatting is dropped.

import { type MarkSpec, type NodeSpec, Schema } from "prosemirror-model"
import { tableNodes } from "prosemirror-tables"

/** What a field holds beyond plain text. */
export interface SchemaFeatures {
  /** Headings, quotes, lists, code blocks, rules, and bold, italic, strike, code and links. */
  formatting?: boolean
  /** Mentions of people and other entities, by URI. */
  mentions?: boolean
  /** Callouts, to-do lists, tables and images. Needs formatting. */
  blocks?: boolean
}

export const CALLOUT_TONES = ["info", "success", "warning", "danger"] as const

/** Whether an image may be shown from this address: the web, a path on the hub, or an image's data. */
export function safeImageSrc(src: string): boolean {
  const s = src.trim()
  return (
    /^https?:\/\//i.test(s) ||
    (s.startsWith("/") && !s.startsWith("//")) ||
    /^data:image\/(png|jpeg|gif|webp);/i.test(s) ||
    s.startsWith("blob:")
  )
}

/**
 * Callouts, to-dos, tables and images, with the documents' names and attributes (host/src/documents/schema.ts),
 * so y-prosemirror and the index read them as they are.
 */
const richBlocks: Record<string, NodeSpec> = {
  callout: {
    content: "block+",
    group: "block",
    defining: true,
    attrs: { tone: { default: "info", validate: "string" } },
    parseDOM: [{ tag: "aside[data-callout]", getAttrs: (d) => ({ tone: (d as HTMLElement).dataset.callout || "info" }) }],
    toDOM: (n) => ["aside", { class: "rk-callout", "data-callout": n.attrs.tone }, 0],
  },
  // A block that folds: its first paragraph is the line that stays shown, the blocks after it fold away while `open`
  // is false. The documents keep `open`, so it is folded for everyone.
  toggle: {
    content: "paragraph block*",
    group: "block",
    defining: true,
    attrs: { open: { default: false } },
    parseDOM: [
      {
        tag: "details",
        getAttrs: (d) => ({ open: (d as HTMLElement).hasAttribute("open") }),
      },
      { tag: "div[data-toggle]", getAttrs: (d) => ({ open: (d as HTMLElement).dataset.toggle === "open" }) },
    ],
    toDOM: (n) => ["div", { class: "rk-toggle", "data-toggle": n.attrs.open ? "open" : "closed" }, 0],
  },
  task_list: {
    content: "task_item+",
    group: "block",
    parseDOM: [{ tag: "ul[data-tasks]", priority: 60 }],
    toDOM: () => ["ul", { class: "rk-tasks", "data-tasks": "" }, 0],
  },
  task_item: {
    content: "paragraph block*",
    defining: true,
    attrs: { checked: { default: false } },
    parseDOM: [
      {
        tag: "li[data-task]",
        priority: 60,
        getAttrs: (d) => ({ checked: (d as HTMLElement).dataset.task === "done" }),
      },
    ],
    toDOM: (n) => ["li", { "data-task": n.attrs.checked ? "done" : "open" }, 0],
  },
  image: {
    group: "block",
    atom: true,
    draggable: true,
    attrs: { src: { default: "" }, alt: { default: "" }, title: { default: null }, blob: { default: null } },
    parseDOM: [
      {
        tag: "img[src]",
        getAttrs: (d) => {
          const el = d as HTMLImageElement
          const src = el.getAttribute("src") ?? ""
          return safeImageSrc(src) ? { src, alt: el.getAttribute("alt") ?? "", title: el.getAttribute("title") } : false
        },
      },
    ],
    toDOM: (n) => [
      "figure",
      { class: "rk-image" },
      ["img", { src: safeImageSrc(n.attrs.src) ? n.attrs.src : "", alt: n.attrs.alt, title: n.attrs.title }],
    ],
  },
  // A kept file: a card with its name that opens it.
  file: {
    group: "block",
    atom: true,
    draggable: true,
    attrs: {
      src: { default: "" },
      name: { default: "" },
      blob: { default: null },
      size: { default: null },
      mime: { default: null },
    },
    parseDOM: [
      {
        tag: "div[data-file]",
        getAttrs: (d) => {
          const el = d as HTMLElement
          return { src: el.getAttribute("data-file") ?? "", name: el.getAttribute("data-name") ?? el.textContent ?? "" }
        },
      },
    ],
    toDOM: (n) => ["div", { class: "rk-fileblock", "data-file": n.attrs.src, "data-name": n.attrs.name }, n.attrs.name || "File"],
  },
  // A plugin's block: kept as it is, with its type and attributes, and drawn as a placeholder where nothing draws it.
  plugin_block: {
    group: "block",
    atom: true,
    draggable: true,
    attrs: { type: { default: "" }, attrs: { default: null } },
    parseDOM: [
      { tag: "div[data-plugin-block]", getAttrs: (d) => ({ type: (d as HTMLElement).getAttribute("data-plugin-block") ?? "" }) },
    ],
    toDOM: (n) => ["div", { class: "rk-plugin-block", "data-plugin-block": n.attrs.type }, n.attrs.type || "Block"],
  },
  ...tableNodes({ tableGroup: "block", cellContent: "block+", cellAttributes: {} }),
}

/** The scheme of a document's URI: a mention of one is a link to the page. */
export const DOCUMENT_SCHEME = "document://"

/** Whether a mention names a document, which reads as a link rather than "@name". */
export const isDocumentUri = (uri: unknown) => typeof uri === "string" && uri.startsWith(DOCUMENT_SCHEME)

/**
 * A mention: an entity's URI (user://<hex id> for a person) and the label it had when it was made. The node and
 * attribute names are the documents' (host/src/documents/schema.ts), whose index reads mentions from them.
 */
const mention: NodeSpec = {
  inline: true,
  group: "inline",
  atom: true,
  selectable: false,
  attrs: { uri: { validate: "string" }, label: { default: "", validate: "string" } },
  leafText: (n) => (isDocumentUri(n.attrs.uri) ? n.attrs.label : `@${n.attrs.label}`),
  parseDOM: [
    {
      tag: "span[data-mention]",
      getAttrs: (d) => {
        const el = d as HTMLElement
        const uri = el.getAttribute("data-mention") ?? ""
        return entityUri(uri) ? { uri, label: el.getAttribute("data-label") ?? el.textContent?.replace(/^@/, "") ?? "" } : false
      },
    },
  ],
  toDOM: (n) =>
    isDocumentUri(n.attrs.uri)
      ? [
          "span",
          { class: "rk-mention rk-mention--doc", "data-mention": n.attrs.uri, "data-label": n.attrs.label },
          n.attrs.label || "Untitled",
        ]
      : ["span", { class: "rk-mention", "data-mention": n.attrs.uri, "data-label": n.attrs.label }, `@${n.attrs.label}`],
}

/** Whether a URI names an entity (user://, space://…) rather than a web address. */
export function entityUri(uri: string): boolean {
  const m = /^([a-z][a-z0-9-]*):\/\/[^\s]+$/.exec(uri)
  return !!m && !["http", "https", "ftp", "file", "javascript", "data", "vbscript"].includes(m[1]!)
}

const base: Record<string, NodeSpec> = {
  doc: { content: "block+" },
  paragraph: {
    content: "inline*",
    group: "block",
    // A pasted <details>'s <summary> is its toggle's line.
    parseDOM: [{ tag: "p" }, { tag: "summary" }],
    toDOM: () => ["p", 0],
  },
  text: { group: "inline" },
  hard_break: {
    inline: true,
    group: "inline",
    selectable: false,
    parseDOM: [{ tag: "br" }],
    toDOM: () => ["br"],
  },
}

const blocks: Record<string, NodeSpec> = {
  heading: {
    attrs: { level: { default: 1, validate: "number" } },
    content: "inline*",
    group: "block",
    defining: true,
    parseDOM: [
      { tag: "h1", attrs: { level: 1 } },
      { tag: "h2", attrs: { level: 2 } },
      { tag: "h3", attrs: { level: 3 } },
      // Smaller headings than the field draws become its smallest.
      { tag: "h4", attrs: { level: 3 } },
      { tag: "h5", attrs: { level: 3 } },
      { tag: "h6", attrs: { level: 3 } },
    ],
    toDOM: (n) => [`h${n.attrs.level}`, 0],
  },
  blockquote: {
    content: "block+",
    group: "block",
    defining: true,
    parseDOM: [{ tag: "blockquote" }],
    toDOM: () => ["blockquote", 0],
  },
  code_block: {
    content: "text*",
    marks: "",
    group: "block",
    code: true,
    defining: true,
    attrs: { language: { default: "", validate: "string" } },
    parseDOM: [{ tag: "pre", preserveWhitespace: "full" }],
    toDOM: () => ["pre", ["code", 0]],
  },
  horizontal_rule: {
    group: "block",
    parseDOM: [{ tag: "hr" }],
    toDOM: () => ["hr"],
  },
  bullet_list: {
    content: "list_item+",
    group: "block",
    attrs: { tight: { default: true } },
    parseDOM: [{ tag: "ul" }],
    toDOM: () => ["ul", 0],
  },
  ordered_list: {
    content: "list_item+",
    group: "block",
    attrs: { order: { default: 1, validate: "number" }, tight: { default: true } },
    parseDOM: [{ tag: "ol", getAttrs: (d) => ({ order: Number((d as HTMLElement).getAttribute("start") ?? 1) || 1 }) }],
    toDOM: (n) => (n.attrs.order === 1 ? ["ol", 0] : ["ol", { start: n.attrs.order }, 0]),
  },
  list_item: {
    content: "paragraph block*",
    defining: true,
    parseDOM: [{ tag: "li" }],
    toDOM: () => ["li", 0],
  },
}

/** Whether a link may be followed: web, mail and relative addresses, not scripts. */
export function safeHref(href: string): boolean {
  const h = href.trim()
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(h)
  return !scheme || ["http", "https", "mailto"].includes(scheme[1]!.toLowerCase())
}

const marks: Record<string, MarkSpec> = {
  link: {
    attrs: { href: { validate: "string" }, title: { default: null } },
    inclusive: false,
    parseDOM: [
      {
        tag: "a[href]",
        getAttrs: (d) => {
          const href = (d as HTMLElement).getAttribute("href") ?? ""
          return safeHref(href) ? { href, title: (d as HTMLElement).getAttribute("title") } : false
        },
      },
    ],
    toDOM: (m) => [
      "a",
      { href: safeHref(m.attrs.href) ? m.attrs.href : "#", title: m.attrs.title, rel: "noopener noreferrer" },
      0,
    ],
  },
  em: {
    parseDOM: [
      { tag: "i" },
      { tag: "em" },
      { style: "font-style=italic" },
      { style: "font-style=normal", clearMark: (m) => m.type.name === "em" },
    ],
    toDOM: () => ["em", 0],
  },
  strong: {
    parseDOM: [
      { tag: "strong" },
      // Google Docs wraps everything in <b style="font-weight: normal">.
      { tag: "b", getAttrs: (d) => (d as HTMLElement).style.fontWeight !== "normal" && null },
      { style: "font-weight=400", clearMark: (m) => m.type.name === "strong" },
      { style: "font-weight", getAttrs: (v) => /^(bold(er)?|[5-9]\d{2,})$/.test(v as string) && null },
    ],
    toDOM: () => ["strong", 0],
  },
  underline: {
    parseDOM: [{ tag: "u" }, { style: "text-decoration=underline" }],
    toDOM: () => ["u", 0],
  },
  strike: {
    parseDOM: [{ tag: "s" }, { tag: "del" }, { tag: "strike" }, { style: "text-decoration=line-through" }],
    toDOM: () => ["s", 0],
  },
  code: {
    excludes: "_",
    code: true,
    parseDOM: [{ tag: "code" }],
    toDOM: () => ["code", 0],
  },
}

/** The schema for these features. */
export function buildSchema(f: SchemaFeatures = {}): Schema {
  // paragraph stays first: it is the default block.
  const { doc, paragraph, text, hard_break } = base
  const nodes: Record<string, NodeSpec> = {
    doc: doc!,
    paragraph: paragraph!,
    ...(f.formatting ? blocks : {}),
    ...(f.formatting && f.blocks ? richBlocks : {}),
    text: text!,
    hard_break: hard_break!,
  }
  if (f.mentions) nodes.mention = mention
  return new Schema({ nodes, marks: f.formatting ? marks : {} })
}
