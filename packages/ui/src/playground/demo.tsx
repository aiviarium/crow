// What a Crow playground page is drawn with: a title and a sentence, then demos, each a titled box with an optional
// note. Pages are parts named crow.playground.<page>@1, which Sparrow's playground lists under Modules (docs/ui.md 8.2).

import type { ReactNode } from "react"
import { part } from "../part"
import { ensureCrowStyles } from "../styles"

export interface Demo {
  title: string
  note?: string
  render: () => ReactNode
}

export interface PageSpec {
  /** The page's name in crow.playground.<page>@1. */
  id: string
  title: string
  about: string
  demos: Demo[]
}

export function PlaygroundPage(p: { spec: PageSpec }): ReactNode {
  ensureCrowStyles()
  return (
    <div className="cr-pg" data-crow-page={p.spec.id}>
      <h1 className="cr-pg__title">{p.spec.title}</h1>
      <p className="cr-pg__about">{p.spec.about}</p>
      {p.spec.demos.map((d) => (
        <section key={d.title} className="cr-pg__demo">
          <h2 className="cr-pg__demo-title">{d.title}</h2>
          {d.note ? <p className="cr-pg__note">{d.note}</p> : null}
          <div className="cr-pg__box">{d.render()}</div>
        </section>
      ))}
    </div>
  )
}

/** Registers a page as crow.playground.<id>@1. */
export function page(spec: PageSpec): void {
  part(`crow.playground.${spec.id}@1`, () => <PlaygroundPage spec={spec} />)
}
