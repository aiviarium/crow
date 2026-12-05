// Drawing the integration's views in happy-dom, through a UI handle whose confirm and prompt the test answers.

import type { CollectionNode, NavNode, PageNode, Ref, Ui } from "@crow/kit"
import { uiFor } from "@crow/kit"
import { act, type ComponentType, createElement } from "react"
import { createRoot } from "react-dom/client"
import type { Bus } from "../src/app"

export const NS = "parrot.agents"

/** The ui handle, with confirm and prompt answered by the test instead of a dialog. */
export function testUi(answers: { confirm?: boolean; prompt?: unknown } = {}) {
  const disposers: (() => void)[] = []
  const host = {
    module: { id: `${NS}.web`, facet: NS },
    schema: { annotations: {} },
    onDispose: (f: () => void) => disposers.push(f),
  } as never
  const ui = uiFor(host) as Ui
  const toasts: { title: string; description?: string; tone?: string; action?: { label: string; run: () => void } }[] = []
  const asked: string[] = []
  // What the integration opens, in place of moving the page's navigation.
  const opened: { ref: Ref; from?: string }[] = []
  const nav = ui.nav
  const spied = new Proxy(nav, {
    get(t, k) {
      if (k === "open") return (ref: Ref, o?: { from?: string }) => opened.push({ ref, from: o?.from })
      const v = Reflect.get(t, k, t)
      return typeof v === "function" ? v.bind(t) : v
    },
  })
  Object.defineProperty(ui, "nav", { value: spied, configurable: true })
  Object.assign(ui, {
    confirm: async (o: { title: string }) => {
      asked.push(o.title)
      return answers.confirm ?? true
    },
    prompt: async (o: { title: string }) => {
      asked.push(o.title)
      return answers.prompt
    },
    toast: (o: { title: string; tone?: string; description?: string; action?: { label: string; run: () => void } }) => {
      toasts.push(o)
      return toasts.length
    },
  })
  return {
    ui,
    toasts,
    asked,
    answers,
    opened,
    dispose: () => {
      for (const f of disposers.splice(0)) f()
    },
  }
}

export function nodeOf<K extends NavNode["kind"]>(ui: Ui, id: string, kind: K): Extract<NavNode, { kind: K }> {
  const n = ui.registry.nodes.list().find((x) => x.id === id)
  if (!n || n.kind !== kind) throw new Error(`no ${kind} ${id}`)
  return n as Extract<NavNode, { kind: K }>
}

export const collectionOf = (ui: Ui, id: string): CollectionNode => nodeOf(ui, id, "collection")
export const pageOf = (ui: Ui, id: string): PageNode => nodeOf(ui, id, "page")

/** Draws a component inside an .sp-ui root, as a shell would. */
// biome-ignore lint/suspicious/noExplicitAny: a test draws components of any props
export function draw(C: ComponentType<any>, props: Record<string, unknown> = {}) {
  const el = document.createElement("div")
  el.className = "sp-ui"
  document.body.appendChild(el)
  const r = createRoot(el)
  act(() => r.render(createElement(C, props)))
  return {
    el,
    dispose: () => {
      act(() => r.unmount())
      el.remove()
    },
  }
}

/** Lets what is on its way land: promises, timers that are due, and what React draws for them. */
export async function flush(ms = 0): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms))
  })
}

/** Waits for a condition, letting React draw as it goes. */
export async function until(cond: () => boolean, what: string, ms = 3000): Promise<void> {
  const end = Date.now() + ms
  for (;;) {
    if (cond()) return
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await flush(5)
  }
}

export const text = (el: Element) => el.textContent ?? ""

/** The button with this text or name (the first). */
export function button(el: ParentNode, label: string | RegExp): HTMLButtonElement {
  const is = (v: string) => (typeof label === "string" ? v === label : label.test(v))
  const b = [...el.querySelectorAll("button")].find(
    (x) => is((x.textContent ?? "").trim()) || is(x.getAttribute("aria-label") ?? ""),
  )
  if (!b) throw new Error(`no button "${label}"`)
  return b as HTMLButtonElement
}

/** Writes into the composer as typing would, and sends it with its button. */
export async function send(el: ParentNode, message: string): Promise<void> {
  const input = el.querySelector<HTMLElement>("[data-part=composer-input]")
  if (!input) throw new Error("no composer")
  act(() => {
    input.focus()
    input.textContent = message
    input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: message }))
  })
  await flush()
  act(() => button(el, "Send").click())
  await flush()
}

/** Sets a text field or text area as typing would. */
export function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  act(() => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value)
    el.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

/** Picks an option of a composer choice ("Model: Small"), as a person does with its menu. */
export async function choose(el: ParentNode, label: string, option: string): Promise<void> {
  const find = () =>
    [...el.querySelectorAll<HTMLButtonElement>("[data-part=composer-choice]")].find((b) =>
      b.getAttribute("aria-label")?.startsWith(`${label}:`),
    )
  // A choice shows once the agent's settings are read.
  await until(() => !!find(), `the ${label} choice`)
  const trigger = find()!
  act(() => trigger.click())
  await until(() => !!document.querySelector(`.cr-choice[aria-label="${label}"]`), `the ${label} menu`)
  const item = [...document.querySelectorAll<HTMLElement>(`.cr-choice[aria-label="${label}"] [role=menuitemradio]`)].find((x) =>
    (x.textContent ?? "").includes(option),
  )
  if (!item) throw new Error(`no option "${option}" in ${label}`)
  act(() => item.click())
  await flush()
}

/** A bus of capabilities as the client host has it: what a module offers is there for the others. */
export function testBus(): Bus & { offered: Map<string, unknown> } {
  const offered = new Map<string, unknown>()
  return {
    offered,
    get: <T>(key: string) => offered.get(key) as T | undefined,
    provide: <T>(key: string, v: T) => {
      offered.set(key, v)
      return () => offered.delete(key)
    },
  }
}
