// The code editor's theme watcher: it follows the page's theme, and nothing else the page does.

import { afterEach, beforeEach, expect, describe as group, test } from "bun:test"
import { ThemedMounts, watchTheme } from "../src/code/theme-watch"
import { flush } from "./render"

function setup(initial = "dark") {
  const root = document.createElement("div")
  document.body.append(root)
  const child = document.createElement("div")
  root.append(child)
  let config: string | undefined = initial
  const applied: string[] = []
  const frames: (() => void)[] = []
  const stop = watchTheme({
    root,
    read: () => config,
    apply: (c) => applied.push(c),
    later: (fn) => frames.push(fn),
  })
  /** Lets the observer deliver, then runs the frame the watcher asked for. */
  const settle = async () => {
    await flush()
    for (const f of frames.splice(0)) f()
  }
  return {
    root,
    child,
    applied,
    frames,
    settle,
    stop,
    set: (c: string | undefined) => {
      config = c
    },
  }
}

group("watchTheme", () => {
  test("a theme change on the root applies the new configuration once", async () => {
    const w = setup()
    w.set("light")
    w.root.setAttribute("data-theme", "light")
    w.root.setAttribute("class", "x")
    await w.settle()
    expect(w.applied).toEqual(["light"])
    w.stop()
  })

  test("a change that leaves the configuration as it was applies nothing", async () => {
    const w = setup()
    w.root.setAttribute("style", "--sp-x: 1")
    await w.settle()
    expect(w.applied).toEqual([])
    w.stop()
  })

  test("style and class changes below the root are not watched, a theme there is", async () => {
    const w = setup()
    w.set("other")
    w.child.setAttribute("style", "transform: translateX(1px)")
    w.child.setAttribute("class", "dragging")
    await w.settle()
    expect(w.frames).toHaveLength(0)
    expect(w.applied).toEqual([])
    w.child.setAttribute("data-theme", "light")
    await w.settle()
    expect(w.applied).toEqual(["other"])
    w.stop()
  })

  test("many changes before the frame make one look at the page", async () => {
    const w = setup()
    w.set("a")
    for (let i = 0; i < 20; i++) w.root.setAttribute("style", `--sp-n: ${i}`)
    await flush()
    expect(w.frames).toHaveLength(1)
    w.stop()
  })

  test("nothing is applied while no editor is open, and the watcher stops", async () => {
    const w = setup()
    w.set(undefined)
    w.root.setAttribute("data-theme", "light")
    await w.settle()
    expect(w.applied).toEqual([])
    w.stop()
    w.set("late")
    w.root.setAttribute("data-theme", "dark")
    await w.settle()
    expect(w.applied).toEqual([])
  })
})

group("ThemedMounts", () => {
  /** A MutationObserver that only counts: which are watching, and a way to tell them something changed. */
  const live = new Set<{ cb: () => void }>()
  const real = globalThis.MutationObserver
  beforeEach(() => {
    live.clear()
    // biome-ignore lint/suspicious/noExplicitAny: a minimal stand-in for the browser's observer
    ;(globalThis as any).MutationObserver = class {
      private o: { cb: () => void }
      constructor(cb: () => void) {
        this.o = { cb }
      }
      observe() {
        live.add(this.o)
      }
      disconnect() {
        live.delete(this.o)
      }
    }
  })
  afterEach(() => {
    globalThis.MutationObserver = real
  })

  function setup() {
    let theme = "dark"
    const applied: string[] = []
    const frames: (() => void)[] = []
    const mounts = new ThemedMounts<HTMLElement>({
      root: document.createElement("div"),
      configurationFor: () => theme,
      apply: (c) => applied.push(c),
      later: (fn) => frames.push(fn),
    })
    const at = () => document.createElement("div")
    const settle = () => {
      for (const f of frames.splice(0)) f()
    }
    return { mounts, applied, at, settle, setTheme: (t: string) => (theme = t) }
  }

  test("the page is watched from the first editor to the last, and not while none is open", () => {
    const { mounts, at } = setup()
    expect(live.size).toBe(0)
    const a = at()
    const b = at()
    mounts.add(a)
    expect(live.size).toBe(2)
    mounts.add(b)
    // Another editor makes no more observers.
    expect(live.size).toBe(2)
    mounts.delete(a)
    expect(live.size).toBe(2)
    mounts.delete(b)
    expect(live.size).toBe(0)
    expect(mounts.watching).toBe(false)
  })

  test("a theme change is applied while an editor is open", () => {
    const { mounts, applied, at, settle, setTheme } = setup()
    mounts.started("dark")
    mounts.add(at())
    settle()
    expect(applied).toEqual([])
    setTheme("light")
    for (const o of [...live]) o.cb()
    settle()
    expect(applied).toEqual(["light"])
  })

  test("an editor opened after a gap applies the theme that changed meanwhile", () => {
    const { mounts, applied, at, settle, setTheme } = setup()
    mounts.started("dark")
    const a = at()
    mounts.add(a)
    mounts.delete(a)
    setTheme("light")
    mounts.add(at())
    settle()
    expect(applied).toEqual(["light"])
  })

  test("an editor opened after a gap with the theme as it was applies nothing", () => {
    const { mounts, applied, at, settle } = setup()
    mounts.started("dark")
    const a = at()
    mounts.add(a)
    mounts.delete(a)
    mounts.add(at())
    settle()
    expect(applied).toEqual([])
  })
})
