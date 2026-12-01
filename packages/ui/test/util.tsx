// Test helpers: mount a part inside an .sp-ui root, as a shell would, and press an element.

import type { JSX } from "@solidjs/web"
import { render } from "@solidjs/web"
import { flush } from "solid-js"

export function mount(view: () => JSX.Element): { el: HTMLElement; dispose: () => void } {
  const el = document.createElement("div")
  el.className = "sp-ui"
  document.body.appendChild(el)
  const stop = render(view, el)
  flush()
  return {
    el,
    dispose: () => {
      stop()
      el.remove()
    },
  }
}

/** Clicks an element the way a pointer does: down, up, click. */
export function press(el: Element | null | undefined): void {
  if (!el) throw new Error("nothing to press")
  el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }))
  el.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0, pointerType: "mouse" }))
  ;(el as HTMLElement).click()
}

/** Waits a macrotask, for timers and the flush after it. */
export async function tick(ms = 0): Promise<void> {
  await new Promise((r) => setTimeout(r, ms))
  flush()
}
