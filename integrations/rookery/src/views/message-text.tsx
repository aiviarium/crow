// biome-ignore-all lint/suspicious/noArrayIndexKey: parsed text has no ids, and never reorders
// A message's text, which is Markdown: paragraphs, lists and quotes, fenced code, `code`, **bold**, *italic*, links and
// bare addresses. A link to a person is a mention. Nothing else is drawn, and nothing in the text is ever HTML.

import type { ReactNode } from "react"

export type Inline =
  | { t: "text"; v: string }
  | { t: "code"; v: string }
  | { t: "strong"; c: Inline[] }
  | { t: "em"; c: Inline[] }
  | { t: "link"; href: string; c: Inline[] }

export type Block =
  | { t: "p"; c: Inline[] }
  | { t: "code"; v: string; lang?: string }
  | { t: "quote"; c: Inline[] }
  | { t: "list"; items: Inline[][] }

const INLINE =
  /\[([^\]\n]+)\]\(([^)\s]+)\)|`([^`\n]+)`|\*\*([^*\n]+)\*\*|\*([^*\s][^*\n]*)\*|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?])/g

/** The inline parts of a line. */
export function parseInline(src: string): Inline[] {
  const out: Inline[] = []
  let at = 0
  for (const m of src.matchAll(INLINE)) {
    const i = m.index ?? 0
    if (i > at) out.push({ t: "text", v: src.slice(at, i) })
    if (m[2] !== undefined) out.push({ t: "link", href: m[2], c: [{ t: "text", v: m[1]! }] })
    else if (m[3] !== undefined) out.push({ t: "code", v: m[3] })
    else if (m[4] !== undefined) out.push({ t: "strong", c: parseInline(m[4]) })
    else if (m[5] !== undefined) out.push({ t: "em", c: parseInline(m[5]) })
    else out.push({ t: "link", href: m[6]!, c: [{ t: "text", v: m[6]! }] })
    at = i + m[0].length
  }
  if (at < src.length) out.push({ t: "text", v: src.slice(at) })
  return out
}

/** The blocks of a message: fenced code, quotes, lists and paragraphs, which keep their line breaks. */
export function parseBlocks(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, "\n").split("\n")
  const out: Block[] = []
  let para: string[] = []
  const flush = () => {
    if (para.length) out.push({ t: "p", c: parseInline(para.join("\n")) })
    para = []
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const fence = /^```\s*([\w+-]*)\s*$/.exec(line)
    if (fence) {
      flush()
      const body: string[] = []
      for (i++; i < lines.length && !/^```\s*$/.test(lines[i]!); i++) body.push(lines[i]!)
      out.push({ t: "code", v: body.join("\n"), ...(fence[1] ? { lang: fence[1] } : {}) })
    } else if (/^>\s?/.test(line)) {
      flush()
      const quote = [line.replace(/^>\s?/, "")]
      while (i + 1 < lines.length && /^>\s?/.test(lines[i + 1]!)) quote.push(lines[++i]!.replace(/^>\s?/, ""))
      out.push({ t: "quote", c: parseInline(quote.join("\n")) })
    } else if (/^[-*]\s+/.test(line)) {
      flush()
      const items = [parseInline(line.replace(/^[-*]\s+/, ""))]
      while (i + 1 < lines.length && /^[-*]\s+/.test(lines[i + 1]!)) items.push(parseInline(lines[++i]!.replace(/^[-*]\s+/, "")))
      out.push({ t: "list", items })
    } else if (line.trim() === "") flush()
    else para.push(line)
  }
  flush()
  return out
}

/** What the text needs of its place: who a user:// link names, and what following another link does. */
export interface TextLinks {
  /** The reader's own user:// URI, whose mentions are marked. */
  me?: string
  /** Opens a link to a thing of the console (an issue, a page); false where there is no page for it. */
  open: (uri: string) => boolean
  /** Whether a link to the console has a page, to draw it as a link or as text. */
  opens: (uri: string) => boolean
}

const CONSOLE = /^(issue|document|space|conversation|message|host|machine|job|service|plugin):\/\//i

function Part(p: { n: Inline; links: TextLinks }): ReactNode {
  const n = p.n
  if (n.t === "text") return n.v
  if (n.t === "code") return <code className="rk-msg__code">{n.v}</code>
  if (n.t === "strong")
    return (
      <strong>
        {n.c.map((c, i) => (
          <Part key={i} n={c} links={p.links} />
        ))}
      </strong>
    )
  if (n.t === "em")
    return (
      <em>
        {n.c.map((c, i) => (
          <Part key={i} n={c} links={p.links} />
        ))}
      </em>
    )
  const label = n.c.map((c, i) => <Part key={i} n={c} links={p.links} />)
  if (/^user:\/\//i.test(n.href))
    return (
      <span className="rk-mention" data-uri={n.href} data-me={p.links.me === n.href.toLowerCase() || undefined}>
        @{n.c.map((c) => (c.t === "text" ? c.v : "")).join("")}
      </span>
    )
  if (/^https?:\/\//i.test(n.href))
    return (
      <a className="rk-link" href={n.href} target="_blank" rel="noreferrer noopener">
        {label}
      </a>
    )
  if (CONSOLE.test(n.href) && p.links.opens(n.href))
    return (
      <button type="button" className="rk-link" onClick={() => p.links.open(n.href)}>
        {label}
      </button>
    )
  return label
}

/** A message's text drawn. */
export function MessageText(p: { text: string; links: TextLinks }): ReactNode {
  return (
    <div className="rk-msg">
      {parseBlocks(p.text).map((b, i) => {
        if (b.t === "code")
          return (
            <pre key={i} className="rk-msg__pre" data-lang={b.lang}>
              <code>{b.v}</code>
            </pre>
          )
        if (b.t === "quote")
          return (
            <blockquote key={i} className="rk-msg__quote">
              {b.c.map((c, j) => (
                <Part key={j} n={c} links={p.links} />
              ))}
            </blockquote>
          )
        if (b.t === "list")
          return (
            <ul key={i} className="rk-msg__list">
              {b.items.map((it, j) => (
                <li key={j}>
                  {it.map((c, k) => (
                    <Part key={k} n={c} links={p.links} />
                  ))}
                </li>
              ))}
            </ul>
          )
        return (
          <p key={i} className="rk-msg__p">
            {b.c.map((c, j) => (
              <Part key={j} n={c} links={p.links} />
            ))}
          </p>
        )
      })}
    </div>
  )
}

/** The plain words of a Markdown text, for a notice or a title: links as their labels. */
export const plainText = (src: string) => src.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
