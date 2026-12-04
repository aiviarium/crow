// An agent's Markdown as React elements: markdown-it parses it (raw HTML off, so tags show as text), and its tokens
// become elements, so nothing the agent writes is ever set as HTML. Code blocks are the kit's.

import { CodeBlock } from "@crow/kit"
import MarkdownIt, { type Token } from "markdown-it"
import { createElement, memo, type ReactNode } from "react"

const md = new MarkdownIt({ html: false, linkify: true, breaks: false })

/** Tags a block or inline open token becomes. */
const TAGS: Record<string, string> = {
  paragraph_open: "p",
  bullet_list_open: "ul",
  ordered_list_open: "ol",
  list_item_open: "li",
  blockquote_open: "blockquote",
  table_open: "table",
  thead_open: "thead",
  tbody_open: "tbody",
  tr_open: "tr",
  th_open: "th",
  td_open: "td",
  strong_open: "strong",
  em_open: "em",
  s_open: "s",
  link_open: "a",
}

interface Node {
  token: Token
  children: (Node | Token)[]
}

/** Nests a flat run of tokens by their open and close pairs. */
function nest(tokens: Token[]): (Node | Token)[] {
  const top: (Node | Token)[] = []
  const stack: Node[] = []
  for (const t of tokens) {
    const into = stack.length ? stack[stack.length - 1]!.children : top
    if (t.nesting === 1) {
      const n: Node = { token: t, children: [] }
      into.push(n)
      stack.push(n)
    } else if (t.nesting === -1) stack.pop()
    else into.push(t)
  }
  return top
}

/** Only addresses a person can safely follow: web pages and mail. */
export function safeHref(href: string | null): string | undefined {
  if (!href) return undefined
  return /^(https?:|mailto:)/i.test(href.trim()) ? href : undefined
}

/** An attribute of a token as text. */
const attr = (t: Token, name: string): string | null => {
  const v = t.attrGet(name)
  return v === null ? null : String(v)
}

function render(nodes: (Node | Token)[], key = ""): ReactNode[] {
  return nodes.map((n, i) => {
    const k = `${key}${i}`
    if ("children" in n && "token" in n) {
      const t = n.token
      if (t.type === "heading_open") {
        // Headings in a reply are emphasis, not page structure: one size down from the view's own.
        const level = Math.min(6, Number(t.tag.slice(1)) + 2)
        return createElement(`h${level}`, { key: k, className: "pa-md__h" }, render(n.children, `${k}.`))
      }
      if (t.type === "link_open") {
        const href = safeHref(attr(t, "href"))
        const kids = render(n.children, `${k}.`)
        return href ? createElement("a", { key: k, href, target: "_blank", rel: "noreferrer noopener" }, kids) : kids
      }
      if (t.type === "ordered_list_open") {
        const start = Number(t.attrGet("start") ?? 1)
        return createElement("ol", { key: k, start: start === 1 ? undefined : start }, render(n.children, `${k}.`))
      }
      if ((t.type === "th_open" || t.type === "td_open") && t.attrGet("style")) {
        const align = /text-align:(\w+)/.exec(attr(t, "style") ?? "")?.[1]
        return createElement(t.tag, { key: k, "data-align": align }, render(n.children, `${k}.`))
      }
      if (t.type === "table_open")
        return (
          <div key={k} className="pa-md__table">
            <table>{render(n.children, `${k}.`)}</table>
          </div>
        )
      const tag = TAGS[t.type]
      // A paragraph of a tight list item draws its text straight into the item.
      if (t.type === "paragraph_open" && t.hidden) return render(n.children, `${k}.`)
      return tag ? createElement(tag, { key: k }, render(n.children, `${k}.`)) : render(n.children, `${k}.`)
    }
    const t = n as Token
    switch (t.type) {
      case "inline":
        return render(nest(t.children ?? []), `${k}.`)
      case "text":
        return t.content
      case "code_inline":
        return (
          <code key={k} className="pa-md__code">
            {t.content}
          </code>
        )
      case "softbreak":
        return "\n"
      case "hardbreak":
        return <br key={k} />
      case "fence":
      case "code_block": {
        const lang = t.info.trim().split(/\s+/)[0] || undefined
        return <CodeBlock key={k} code={t.content.replace(/\n$/, "")} language={lang} lineNumbers={false} />
      }
      case "hr":
        return <hr key={k} />
      case "image":
        // Pictures from an agent's text are not fetched: their description stands in.
        return t.content || t.attrGet("alt") || ""
      case "html_block":
      case "html_inline":
        return t.content
      default:
        return t.content || null
    }
  })
}

/** Markdown as elements, in the reply's own column. */
export const Markdown = memo(function Markdown(p: { text: string }) {
  return <div className="pa-md">{render(nest(md.parse(p.text, {})))}</div>
})
