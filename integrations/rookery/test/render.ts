// Drawing the console's screens in happy-dom against the fake, through the module's real entry.

import type { CollectionNode, CollectionState, Ref, Ui } from "@crow/kit"
import { Button, Collection, root, uiFor, useCollection } from "@crow/kit"
import { act, type ComponentType, createElement, Fragment } from "react"
import { createRoot } from "react-dom/client"
import { Api } from "../src/api"
import type { Ctx } from "../src/views/common"
import { FakeRpc } from "./fake"

export const NS = "rookery.console"

/** A module host as the client's hull gives one, as far as uiFor reads it. */
export function fakeHost(facet = NS) {
  const disposers: (() => void)[] = []
  return {
    host: {
      module: { id: `${facet}.web`, facet },
      schema: { annotations: {} },
      onDispose: (f: () => void) => disposers.push(f),
    } as never,
    dispose: () => {
      for (const f of disposers.splice(0)) f()
    },
  }
}

export interface Drawn {
  el: HTMLElement
  ctx: Ctx
  fake: FakeRpc
  toasts: { title: string; tone?: string }[]
  dispose: () => void
}

/** The ui handle, with confirm and prompt answered by the test instead of a dialog. */
export function testUi(answers: { confirm?: boolean; prompt?: unknown } = {}) {
  const h = fakeHost()
  const ui = uiFor(h.host) as Ui
  const toasts: { title: string; tone?: string }[] = []
  Object.assign(ui, {
    confirm: async () => answers.confirm ?? true,
    prompt: async () => answers.prompt,
    toast: (o: { title: string; tone?: string }) => {
      toasts.push(o)
      return toasts.length
    },
  })
  return { ui, toasts, dispose: h.dispose }
}

export function draw(
  // biome-ignore lint/suspicious/noExplicitAny: a test draws components of any props
  make: (ctx: Ctx) => ComponentType<any>,
  props: Record<string, unknown> = {},
  fake = new FakeRpc(),
  caps?: Ctx["caps"],
): Drawn {
  const { ui, toasts, dispose } = testUi()
  const ctx: Ctx = { api: new Api(fake), ui, ns: NS, caps }
  const el = document.createElement("div")
  document.body.appendChild(el)
  const C = make(ctx)
  const r = createRoot(el)
  act(() => r.render(createElement(C, props)))
  return {
    el,
    ctx,
    fake,
    toasts,
    dispose: () => {
      act(() => r.unmount())
      el.remove()
      dispose()
    },
  }
}

/** Lets what is on its way land: promises, timers that are due, and what React draws for them. */
export async function flush(ms = 0): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms))
  })
}

/** Waits for the DOM to show something, letting React draw as it goes. */
export async function until(cond: () => boolean, what: string, ms = 2000): Promise<void> {
  const end = Date.now() + ms
  for (;;) {
    if (cond()) return
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await flush(5)
  }
}

/** Dispatches an event as a person would cause it, and lets React draw what it changed. */
export function fire(target: EventTarget, ev: Event): boolean {
  let r = false
  act(() => {
    r = target.dispatchEvent(ev)
  })
  return r
}

export const text = (el: Element) => el.textContent ?? ""

/** The button with this text (the first). */
export function button(el: Element, label: string): HTMLButtonElement {
  const b = [...el.querySelectorAll("button")].find(
    (x) => (x.textContent ?? "").trim() === label || x.getAttribute("aria-label") === label,
  )
  if (!b) throw new Error(`no button "${label}" in: ${text(el).slice(0, 300)}`)
  return b as HTMLButtonElement
}

/** A switch or checkbox by its name: its aria-label, or the text of the label around it. */
export function namedSwitch(scope: ParentNode, name: string): HTMLElement | undefined {
  return [...scope.querySelectorAll<HTMLElement>("[role=switch], [role=checkbox], input[type=checkbox]:not([aria-hidden])")].find(
    (x) => x.getAttribute("aria-label") === name || (x.closest("label")?.textContent ?? "").trim() === name,
  )
}

/** Whether a switch or checkbox is on. */
export const isOn = (x: Element | undefined) =>
  x?.getAttribute("aria-checked") === "true" || (x instanceof HTMLInputElement && x.checked)

/** Flips a switch or checkbox by its name, as a click would. */
export function toggle(el: Element, label: string): HTMLElement {
  const i = namedSwitch(el, label)
  if (!i) throw new Error(`no switch "${label}" in: ${text(el).slice(0, 300)}`)
  i.click()
  return i
}

/** Presses with a mouse, as a browser sends it: down, up, then the click. Menus and selects open on these. */
export function press(el: HTMLElement): void {
  act(() => {
    el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }))
    el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
    el.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0, pointerType: "mouse" }))
    el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 0 }))
  })
  el.click()
}

/** Sets an input or textarea by its label's text, as typing would. */
export function fill(scope: ParentNode, label: string, value: string): void {
  const labels = [...scope.querySelectorAll("label")]
  const l = labels.find((x) => (x.textContent ?? "").trim().startsWith(label))
  let input: HTMLInputElement | HTMLTextAreaElement | null = null
  if (l) {
    const id = l.getAttribute("for")
    input = (id ? document.getElementById(id) : l.querySelector("input,textarea")) as HTMLInputElement | null
  }
  if (!input) input = scope.querySelector(`[aria-label="${label}"], [name="${label}"]`) as HTMLInputElement | null
  if (!input) throw new Error(`no field "${label}"`)
  setValue(input, value)
}

/** Sets an input's or a textarea's value as typing would, past React's value tracking. */
export function setValue(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  act(() => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(input, value)
    input.dispatchEvent(new Event("input", { bubbles: true }))
    input.dispatchEvent(new Event("change", { bubbles: true }))
  })
}

export { root }

/** Opens a menu by its button's label and picks an item, as a person would. */
export async function menuItem(el: Element, menu: string, item: string): Promise<void> {
  const trigger = [...el.querySelectorAll("button")].find((x) => x.getAttribute("aria-label") === menu)
  if (!trigger) throw new Error(`no menu "${menu}" in: ${text(el).slice(0, 300)}`)
  press(trigger)
  const find = () =>
    [...document.body.querySelectorAll("[role=menuitem]")].find((x) => (x.textContent ?? "").trim() === item) as
      | HTMLElement
      | undefined
  await until(() => !!find(), `the menu item ${item}`)
  find()!.click()
  // The item runs once the menu has closed.
  await flush(5)
}

/** A kit select by its name: the text of the label that names its trigger. */
export function selectNamed(scope: ParentNode, name: string): HTMLElement | undefined {
  return [...scope.querySelectorAll<HTMLElement>("[data-part=select]")].find((x) => {
    const by = x.getAttribute("aria-labelledby")
    return (by ? document.getElementById(by)?.textContent : x.getAttribute("aria-label"))?.trim() === name
  })
}

/** Opens a kit select by its name and picks the option with this text, as a person would. */
export async function choose(scope: ParentNode, name: string, option: string): Promise<void> {
  const trigger = selectNamed(scope, name)
  if (!trigger) throw new Error(`no select "${name}"`)
  press(trigger)
  const find = () =>
    [...document.body.querySelectorAll<HTMLElement>("[role=option]")].find((x) => (x.textContent ?? "").trim() === option)
  await until(() => !!find(), `the option ${option}`)
  find()!.click()
  await flush()
}

/** A place drawn with its layer, as a renderer draws it: the view, and the dialogs its actions open. */
let collections = 0

/**
 * A collection as a shell draws it: its actions as buttons, its query and items (a table, as in the console), and its
 * layer. The node is registered on the drawing's ui handle and goes with it. With `target` it is a collection `for`
 * that thing's kind, drawn for it.
 */
export function collected(
  ctx: Ctx,
  spec: Pick<CollectionNode, "items"> & Partial<Omit<CollectionNode, "kind" | "id" | "items">>,
  form: "table" | "tiles" | "list" = "table",
  target?: Ref,
): ComponentType {
  const id = `${NS}.test${++collections}`
  ctx.ui.node({
    label: "Test",
    noun: "item",
    show: "own",
    ...spec,
    kind: "collection",
    id,
    ...(target ? { for: target.kind } : {}),
  })
  const state = root.nav.collection(id, target)!
  return function Collected() {
    return createElement(
      Fragment,
      null,
      createElement(Actions, { state }),
      createElement(Collection, { state, form }),
      spec.layer ? createElement(spec.layer, target ? { target } : {}) : null,
    )
  }
}

function Actions(p: { state: CollectionState }) {
  const s = useCollection(p.state)
  return createElement(
    Fragment,
    null,
    ...s.actions().map((a, i) => createElement(Button, { key: i, onClick: () => a.run() }, a.label)),
  )
}

export function placed(p: { view: ComponentType; layer?: ComponentType }): ComponentType {
  return function Placed() {
    return createElement(Fragment, null, createElement(p.view), p.layer ? createElement(p.layer) : null)
  }
}
