// What a browser test is: a name, the sizes it runs at, and a function of the page.

import type { Page } from "playwright-core"

export interface SpecContext {
  page: Page
  /** The playground's URL, ending in /playground/. */
  base: string
  size: "desktop" | "phone"
}

export interface Spec {
  name: string
  /** Default both. */
  sizes?: Array<"desktop" | "phone">
  run: (c: SpecContext) => Promise<void>
}

/** Opens a Crow playground page (crow.playground.<id>@1) and waits for it to draw. */
export async function openPage(c: SpecContext, id: string): Promise<void> {
  await c.page.goto(`${c.base}#/part/crow.playground.${id}@1`)
  await c.page.locator(`[data-crow-page="${id}"]`).waitFor()
}

/** Fails with `msg` unless `ok`. */
export function check(ok: unknown, msg: string): void {
  if (!ok) throw new Error(msg)
}
