// Whose account an agent runs on, and unattended sessions: drawn in happy-dom against real Parrot services whose fake
// agent signs in as a person, so the owner, the refusals and the choices are the service's own.

import { afterEach, describe, expect, it } from "bun:test"
import { PERSON_NAME } from "@crow/console/caps"
import type { Ref } from "@crow/kit"
import { act } from "react"
import { registerAgents } from "../src/app"
import { MANAGES_HOST, OPEN_AGENTS } from "../src/caps"
import { nodeIds, sessionRef } from "../src/names"
import { machine, signInAs, TestHub } from "./machines"
import { button, collectionOf, draw, pageOf, send, testBus, testUi, text, type, until } from "./render"

const ids = nodeIds("parrot.agents")
const NS = "parrot.agents"
const HOST_HEX = "0f7c2a9e1b3d4c5e8f60123456789abc"
const ADA = "user:ada"
const BOB = "user:bob"

const cleanup: (() => void)[] = []
afterEach(() => {
  for (const f of cleanup.splice(0).reverse()) f()
})

const dialog = () => document.querySelector<HTMLElement>("[data-part=dialog]")

interface World {
  automation?: "apiKey" | "accountWithConsent"
  /** Who signed in to the agent, and how; nobody when it stays signed out. */
  owner?: string
  method?: "account" | "key"
  /** The person may manage the host. */
  manager?: boolean
  maxTurns?: number
}

/** The page of Ada, with the fake agent signed in as `owner` on a host whose Agents page the console can open. */
async function world(o: World = {}) {
  localStorage.clear()
  const a = await machine(HOST_HEX, [], {
    fake: { signedOut: true, keySignIn: true, ...(o.automation ? { automation: o.automation } : {}) },
    principal: ADA,
    maxTurns: o.maxTurns,
  })
  if (o.owner) await signInAs(a, o.owner, o.method ?? "account")
  const t = testUi()
  const bus = testBus()
  bus.offered.set("sparrow.hub.user", { principal: ADA })
  bus.offered.set(PERSON_NAME, (p: string) => (p === BOB ? "Bob" : p.replace(/^user:/, "")))
  // Every answer is kept, so a test can wait for the lookups to settle instead of for a time.
  const lookups: Promise<boolean>[] = []
  bus.offered.set(MANAGES_HOST, (host: string) => {
    const answer = (async () => host === HOST_HEX && !!o.manager)()
    lookups.push(answer)
    return answer
  })
  const fixed: string[] = []
  bus.offered.set(OPEN_AGENTS, (host: string) => fixed.push(host))
  const stop = registerAgents(t.ui, new TestHub([a]), NS, undefined, bus)
  cleanup.push(t.dispose, stop)
  return { a, bus, fixed, lookups, ...t }
}

function chatOf(ui: ReturnType<typeof testUi>["ui"], facet: string, s: { id: string }) {
  const Render = pageOf(ui, ids.chat).render as (p: { target: Ref }) => React.ReactNode
  const view = draw(Render, { target: sessionRef(NS, facet, s as never) })
  cleanup.push(view.dispose)
  return view
}

/** The start dialog, opened on the list of sessions and ready with the folder. */
async function startDialog(w: Awaited<ReturnType<typeof world>>) {
  const all = collectionOf(w.ui, ids.sessions)
  const layer = draw(all.layer!, {})
  cleanup.push(layer.dispose)
  all.ops!.create!()
  await until(() => !!dialog()?.querySelector("textarea"), "the start dialog")
  await until(() => text(dialog()!).includes("Effort"), "the agent's settings")
  type(dialog()!.querySelector<HTMLInputElement>('input[id$="-folder"]')!, w.a.cwd)
  return all
}

const toggle = (suffix: string) => act(() => dialog()!.querySelector<HTMLElement>(`[id$="-${suffix}"]`)!.click())

describe("whose account the agent runs on", () => {
  it("shows the owner beside the agent in the chat and in the list, as the person's name or as theirs", async () => {
    const w = await world({ owner: BOB })
    const s = await w.a.runtime.start({ provider: "fake", cwd: w.a.cwd }, BOB)
    const view = chatOf(w.ui, w.a.facet, s)
    await until(() => !!view.el.querySelector('[data-where="agent"]'), "the agent in the head")
    expect(text(view.el.querySelector('[data-where="agent"]')!)).toContain("Fake agent · Bob's account")
    const all = collectionOf(w.ui, ids.sessions)
    await until(() => all.items({}).length === 1, "the session listed")
    await until(
      () => all.items({})[0]!.facts?.some((f) => f.value === "Fake agent · Bob's account") === true,
      "the owner in the list",
    )
  })

  it("calls the account the person's own when they signed in to it", async () => {
    const w = await world({ owner: ADA })
    const s = await w.a.runtime.start({ provider: "fake", cwd: w.a.cwd }, ADA)
    const view = chatOf(w.ui, w.a.facet, s)
    await until(() => text(view.el).includes("Fake agent · your account"), "your account in the head")
  })

  it("names no owner for an API key", async () => {
    const w = await world({ owner: ADA, method: "key" })
    const s = await w.a.runtime.start({ provider: "fake", cwd: w.a.cwd }, ADA)
    const view = chatOf(w.ui, w.a.facet, s)
    await until(() => !!view.el.querySelector('[data-where="agent"]'), "the agent in the head")
    expect(text(view.el.querySelector('[data-where="agent"]')!)).toBe("Fake agent")
  })

  it("shows the refusal of a prompt as written, with a way to set up an API key for a manager only", async () => {
    for (const manager of [true, false]) {
      const w = await world({ owner: BOB, manager })
      const s = await w.a.runtime.start({ provider: "fake", cwd: w.a.cwd }, BOB)
      const view = chatOf(w.ui, w.a.facet, s)
      await until(() => !!view.el.querySelector("[data-part=composer-input]"), "the composer")
      await send(view.el, "Hello")
      await until(() => w.toasts.some((t) => t.title === "Sending failed"), "the refusal")
      const toast = w.toasts.find((t) => t.title === "Sending failed")!
      expect(toast.description).toContain("subscription of user:bob")
      expect(toast.description).not.toContain("You may not do this")
      expect(toast.action?.label).toBe(manager ? "Set up an API key" : undefined)
      if (manager) {
        toast.action!.run()
        expect(w.fixed).toEqual([HOST_HEX])
      }
      for (const f of cleanup.splice(0).reverse()) f()
    }
  })

  it("tells in the start dialog whose account it is, and refuses in the service's words", async () => {
    const w = await world({ owner: BOB, manager: true })
    await startDialog(w)
    expect(text(dialog()!)).toContain("Runs on Bob's account")
    await until(() => !button(dialog()!, "Start").disabled, "Start enabled")
    act(() => button(dialog()!, "Start").click())
    await until(() => text(dialog()!).includes("The session did not start"), "the problem")
    expect(text(dialog()!)).toContain("subscription of user:bob")
    expect(text(dialog()!)).not.toContain("You may not do this")
    await until(
      () => !!dialog() && [...dialog()!.querySelectorAll("button")].some((b) => b.textContent === "Set up an API key"),
      "the key button",
    )
    act(() => button(dialog()!, "Set up an API key").click())
    expect(w.fixed).toEqual([HOST_HEX])
    await until(() => !dialog(), "the dialog closed")
  })

  it("offers no way to a key to a person who may not manage the host", async () => {
    const w = await world({ owner: BOB, manager: false })
    await startDialog(w)
    await until(() => !button(dialog()!, "Start").disabled, "Start enabled")
    act(() => button(dialog()!, "Start").click())
    await until(() => text(dialog()!).includes("The session did not start"), "the problem")
    // The refusal was checked against the person's rights, and the answer has landed in the dialog.
    await until(() => w.lookups.length > 0, "the lookup of the person's rights")
    expect(await Promise.all(w.lookups)).toEqual(w.lookups.map(() => false))
    await act(async () => {})
    expect(() => button(dialog()!, "Set up an API key")).toThrow()
  })
})

describe("unattended sessions", () => {
  it("warns with the terms and offers the choice to the owner where the terms allow it, and starts on it", async () => {
    const w = await world({ owner: ADA, automation: "accountWithConsent" })
    await startDialog(w)
    expect(text(dialog()!)).not.toContain("subscription?")
    toggle("unattended")
    await until(() => text(dialog()!).includes("Run on your Fake agent subscription?"), "the warning")
    expect(text(dialog()!)).toContain("only for its owner's own work")
    // Until the owner chose it, there is nothing to start.
    expect(button(dialog()!, "Start").disabled).toBe(true)
    toggle("chosen")
    await until(() => !button(dialog()!, "Start").disabled, "Start enabled")
    act(() => button(dialog()!, "Start").click())
    await until(() => w.opened.length === 1, "the chat opened")
    const s = await w.a.client.call("Sessions.get", w.opened[0]!.ref.id)
    expect(s).toMatchObject({ unattended: true, accountChosenBy: ADA })
  })

  it("shows on the session that it is unattended and on whose choice it runs on a subscription", async () => {
    const w = await world({ owner: ADA, automation: "accountWithConsent" })
    const mine = await w.a.runtime.start({ provider: "fake", cwd: w.a.cwd, unattended: true, accountChosen: true }, ADA)
    const view = chatOf(w.ui, w.a.facet, mine)
    await until(() => !!view.el.querySelector('[data-where="chosen"]'), "the choice in the head")
    expect(text(view.el)).toContain("Unattended")
    expect(text(view.el.querySelector('[data-where="chosen"]')!)).toContain("chosen by you")
  })

  it("says the host's own choice as the host's", async () => {
    const w = await world({ owner: ADA, automation: "accountWithConsent" })
    const s = await w.a.runtime.start({ provider: "fake", cwd: w.a.cwd, unattended: true, accountChosen: true }, "")
    const view = chatOf(w.ui, w.a.facet, s)
    await until(() => !!view.el.querySelector('[data-where="chosen"]'), "the choice in the head")
    expect(text(view.el.querySelector('[data-where="chosen"]')!)).toContain("chosen by the host")
  })

  it("offers no choice where the terms keep automation to API keys, and does not start", async () => {
    const w = await world({ owner: ADA, manager: true })
    await startDialog(w)
    toggle("unattended")
    await until(() => text(dialog()!).includes("Unattended needs an API key here"), "the warning")
    expect(text(dialog()!)).toContain("keep automation to API keys")
    expect(dialog()!.querySelector('[id$="-chosen"]')).toBeNull()
    expect(button(dialog()!, "Start").disabled).toBe(true)
    // A manager may set the key up.
    await until(
      () => [...dialog()!.querySelectorAll("button")].some((b) => b.textContent === "Set up an API key"),
      "the key button",
    )
  })

  it("offers the choice to no one but the owner", async () => {
    const w = await world({ owner: BOB, automation: "accountWithConsent" })
    await startDialog(w)
    toggle("unattended")
    await until(() => text(dialog()!).includes("Unattended needs an API key here"), "the warning")
    expect(dialog()!.querySelector('[id$="-chosen"]')).toBeNull()
    expect(button(dialog()!, "Start").disabled).toBe(true)
  })

  it("starts unattended on an API key without a warning", async () => {
    const w = await world({ owner: ADA, method: "key" })
    await startDialog(w)
    toggle("unattended")
    expect(text(dialog()!)).not.toContain("API key here")
    await until(() => !button(dialog()!, "Start").disabled, "Start enabled")
    act(() => button(dialog()!, "Start").click())
    await until(() => w.opened.length === 1, "the chat opened")
    const s = await w.a.client.call("Sessions.get", w.opened[0]!.ref.id)
    expect(s.unattended).toBe(true)
    expect(s.accountChosenBy).toBeUndefined()
  })
})

describe("a prompt that waits for a free turn", () => {
  it("shows in the turn line that it waits, and takes only a queued message meanwhile", async () => {
    const w = await world({ owner: ADA, method: "key", maxTurns: 1 })
    const first = await w.a.client.call("Sessions.start", { provider: "fake", cwd: w.a.cwd })
    await w.a.client.call("Sessions.prompt", { session: first.id, prompt: { text: "[[hold]]" } })
    const s = await w.a.client.call("Sessions.start", { provider: "fake", cwd: w.a.cwd })
    await w.a.client.call("Sessions.prompt", { session: s.id, prompt: { text: "after" } })
    const view = chatOf(w.ui, w.a.facet, s)
    await until(() => text(view.el).includes("Waiting for a free turn"), "the waiting turn line")
    // Stop is there to take it out of the line; nothing runs to steer, so a message written meanwhile queues.
    expect(button(view.el, "Stop")).toBeTruthy()
    expect(view.el.querySelector(".pa-turn")).not.toBeNull()
    await until(() => !!view.el.querySelector('[data-part=composer-choice][aria-label^="While it works"]'), "the delivery choice")
    expect(
      view.el.querySelector('[data-part=composer-choice][aria-label^="While it works"]')!.getAttribute("aria-label"),
    ).toContain("Queue")
    const all = collectionOf(w.ui, ids.sessions)
    expect(all.items({}).some((it) => it.status?.label === "Waiting for a free turn")).toBe(true)
  })
})

describe("a refusal while the rights lookup hangs", () => {
  it("still tells the person, without the way to a key", async () => {
    const { attempt } = await import("../src/views/sessions")
    const { ParrotError } = await import("../src/hub")
    const toasts: { title: string; action?: unknown }[] = []
    const ctx = {
      ui: { toast: (t: { title: string; action?: unknown }) => toasts.push(t) },
      fixAccount: () => new Promise<undefined>(() => {}),
    }
    const ok = await attempt(
      ctx as never,
      "Sending",
      () => Promise.reject(new ParrotError("permission_denied", "the subscription of user:bob")),
      HOST_HEX,
    )
    expect(ok).toBe(false)
    expect(toasts).toHaveLength(1)
    expect(toasts[0]!.action).toBeUndefined()
  })
})
