// What a Crow playground page is drawn with: a title and a sentence, then demos, each a titled box with an optional
// note. Pages are parts named crow.playground.<page>@1, which Sparrow's playground lists under Modules (spec/ui.md 8.2).

import type { JSX } from "@solidjs/web"
import { For, Show } from "solid-js"
import { part } from "../part"
import { ensureCrowStyles } from "../styles"

export interface Demo {
  title: string
  note?: string
  render: () => JSX.Element
}

export interface PageSpec {
  /** The page's name in crow.playground.<page>@1. */
  id: string
  title: string
  about: string
  demos: Demo[]
}

export function PlaygroundPage(p: { spec: PageSpec }): JSX.Element {
  ensureCrowStyles()
  return (
    <div class="cr-pg" data-crow-page={p.spec.id}>
      <h1 class="cr-pg__title">{p.spec.title}</h1>
      <p class="cr-pg__about">{p.spec.about}</p>
      <For each={p.spec.demos}>
        {(d) => (
          <section class="cr-pg__demo">
            <h2 class="cr-pg__demo-title">{d.title}</h2>
            <Show when={d.note}>
              <p class="cr-pg__note">{d.note}</p>
            </Show>
            <div class="cr-pg__box">{d.render()}</div>
          </section>
        )}
      </For>
    </div>
  )
}

/** Registers a page as crow.playground.<id>@1. */
export function page(spec: PageSpec): void {
  part(`crow.playground.${spec.id}@1`, () => <PlaygroundPage spec={spec} />)
}
