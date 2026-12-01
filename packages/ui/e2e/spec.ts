// What a browser test is: a name, the sizes it runs at, and a function of the page.

import type { Locator, Page } from "playwright-core"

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

/**
 * Waits until an element is on screen and has stopped moving: inside the window, its box unchanged for 300 ms.
 * A phone's sheet opens in steps (it waits below the window, then slides in), which take longer on
 * a slow machine; clicking before it lands makes Playwright scroll the sheet's container itself and fight its snap.
 */
export async function settled(c: SpecContext, locator: Locator): Promise<void> {
  const deadline = Date.now() + 10_000
  let last: string | undefined
  let since = Date.now()
  while (Date.now() < deadline) {
    const box = await locator.boundingBox()
    const height = c.page.viewportSize()?.height ?? Number.POSITIVE_INFINITY
    const at = box && box.y >= 0 && box.y + box.height <= height ? `${box.x},${box.y}` : undefined
    if (at === undefined || at !== last) since = Date.now()
    else if (Date.now() - since >= 300) return
    last = at
    await c.page.waitForTimeout(50)
  }
  throw new Error("the element never came to rest inside the window")
}
