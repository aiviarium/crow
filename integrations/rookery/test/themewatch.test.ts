// The code editor's theme watcher: it follows the page's theme, and nothing else the page does.

import { expect, describe as group, test } from "bun:test"
import { watchTheme } from "../src/code/theme-watch"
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
