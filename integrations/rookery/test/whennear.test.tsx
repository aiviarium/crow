// WhenNear: a long thread of read-only comments makes an editor view only for those near the screen.

import { afterEach, beforeEach, expect, describe as group, test } from "bun:test"
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { WhenNear } from "../src/views/richtext"

type Callback = (entries: { isIntersecting: boolean }[]) => void
const observers: { cb: Callback; margin: string; disconnected: boolean }[] = []
const real = globalThis.IntersectionObserver

beforeEach(() => {
  observers.length = 0
  // biome-ignore lint/suspicious/noExplicitAny: a minimal stand-in for the browser's observer
  ;(globalThis as any).IntersectionObserver = class {
    private o: (typeof observers)[number]
    constructor(cb: Callback, opts?: { rootMargin?: string }) {
      this.o = { cb, margin: opts?.rootMargin ?? "", disconnected: false }
      observers.push(this.o)
    }
    observe() {}
    disconnect() {
      this.o.disconnected = true
    }
  }
})
afterEach(() => {
  globalThis.IntersectionObserver = real
})

function mount() {
  const el = document.createElement("div")
  document.body.append(el)
  const r = createRoot(el)
  act(() =>
    r.render(
      createElement(
        WhenNear,
        { fallback: createElement("p", { id: "hold" }, "text") },
        createElement("p", { id: "real" }, "editor"),
      ),
    ),
  )
  return { el, unmount: () => act(() => r.unmount()) }
}

group("WhenNear", () => {
  test("holds the place until it comes near, then draws its children and lets go of the observer", () => {
    const m = mount()
    expect(m.el.querySelector("#hold")).not.toBeNull()
    expect(m.el.querySelector("#real")).toBeNull()
    expect(observers).toHaveLength(1)
    act(() => observers[0]?.cb([{ isIntersecting: false }]))
    expect(m.el.querySelector("#real")).toBeNull()
    act(() => observers[0]?.cb([{ isIntersecting: true }]))
    expect(m.el.querySelector("#real")).not.toBeNull()
    expect(m.el.querySelector("#hold")).toBeNull()
    expect(observers[0]?.disconnected).toBe(true)
    m.unmount()
  })

  test("a page that can't observe draws the children at once", () => {
    // biome-ignore lint/suspicious/noExplicitAny: removing the browser's observer for this test
    ;(globalThis as any).IntersectionObserver = undefined
    const m = mount()
    expect(m.el.querySelector("#real")).not.toBeNull()
    m.unmount()
  })
})
