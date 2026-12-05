// The integration's navigation and chat, drawn in happy-dom against real Parrot services on the fake provider.

import { afterEach, describe, expect, it } from "bun:test"
import { FakeProvider } from "@aiviarium/parrot-service"
import { compat } from "@aiviarium/sparrow"
import type { Ref } from "@crow/kit"
import { OPEN_AGENTS, START_SESSION, type StartSession } from "@crow/rookery/agents"
import { act } from "react"
import { registerAgents } from "../src/app"
import { compatNote, crow } from "../src/hub"
import { nodeIds, PROJECT_KIND, sessionRef } from "../src/names"
import { machine, TestHub, unready } from "./machines"
import { button, choose, collectionOf, draw, flush, NS, pageOf, send, testBus, testUi, text, type, until } from "./render"

const ids = nodeIds(NS)
const cleanup: (() => void)[] = []
afterEach(() => {
  for (const f of cleanup.splice(0).reverse()) f()
})

async function setup(answers: { confirm?: boolean; prompt?: unknown } = {}) {
  localStorage.clear()
  const a = await machine("alpha")
  const b = await machine("beta")
  const hub = new TestHub([a, b])
  const t = testUi(answers)
  const stop = registerAgents(t.ui, hub, NS)
  cleanup.push(t.dispose, stop)
  return { a, b, hub, ...t }
}

const labels = (items: { label: string }[]) => items.map((it) => it.label)

describe("the sessions", () => {
  it("lists every machine's sessions in Agents, and a project's in its workbench", async () => {
    const { a, b, ui } = await setup()
    await a.client.call("Sessions.start", { provider: "fake", cwd: a.cwd, title: "Fix the build", labels: { project: "p1" } })
    await b.client.call("Sessions.start", { provider: "fake", cwd: b.cwd, title: "Write the docs" })
    const all = collectionOf(ui, ids.sessions)
    await until(() => all.items({}).length === 2, "both sessions")
    expect(labels(all.items({})).sort()).toEqual(["Fix the build", "Write the docs"])
    const item = all.items({}).find((it) => it.label === "Fix the build")!
    expect(item.ref).toMatchObject({ kind: `${NS}.session`, params: { facet: a.facet } })
    expect(item.description).toContain("main")
    expect(item.facts?.find((f) => f.label === "Machine")?.value).toBe("alpha")

    const project = collectionOf(ui, ids.projectSessions)
    expect(project.for).toBe(PROJECT_KIND)
    expect(project.purpose).toBe("browse")
    const p1: Ref = { kind: PROJECT_KIND, id: "p1" }
    expect(labels(project.items({}, p1))).toEqual(["Fix the build"])
    expect(project.items({}, { kind: PROJECT_KIND, id: "p2" })).toEqual([])
  })

  it("marks a session that needs someone, and counts them on Agents", async () => {
    const { a, ui } = await setup()
    const all = collectionOf(ui, ids.sessions)
    await a.client.call("Sessions.start", { provider: "fake", cwd: a.cwd, prompt: { text: "[[approve:make]]" } })
    await until(() => all.items({})[0]?.status?.label === "Needs you", "the waiting session")
    expect(all.badge?.()).toBe(1)
  })

  it("renames and removes a session from its menu", async () => {
    const { a, ui, answers, asked } = await setup({ prompt: "Better title", confirm: true })
    const s = await a.client.call("Sessions.start", { provider: "fake", cwd: a.cwd, title: "Old title" })
    const all = collectionOf(ui, ids.sessions)
    await until(() => all.items({}).length === 1, "the session")
    const menu = () => all.items({})[0]!.menu!
    expect(menu().map((m) => m.label)).toEqual(["Rename", "Stop", "Remove"])
    menu()
      .find((m) => m.label === "Rename")!
      .run()
    await until(() => all.items({})[0]?.label === "Better title", "the new title")
    expect((await a.client.call("Sessions.get", s.id)).title).toBe("Better title")

    answers.confirm = false
    menu()
      .find((m) => m.label === "Remove")!
      .run()
    await flush(20)
    expect(all.items({}).length).toBe(1)
    answers.confirm = true
    menu()
      .find((m) => m.label === "Remove")!
      .run()
    await until(() => all.items({}).length === 0, "the removal")
    expect(asked).toEqual(["Rename Old title", "Remove Better title?", "Remove Better title?"])
  })

  it("renames from the list in place", async () => {
    const { a, ui } = await setup()
    await a.client.call("Sessions.start", { provider: "fake", cwd: a.cwd, title: "One" })
    const all = collectionOf(ui, ids.sessions)
    await until(() => all.items({}).length === 1, "the session")
    await all.ops!.rename!(all.items({})[0]!, "Two")
    await until(() => all.items({})[0]?.label === "Two", "the new title")
  })
})

describe("the chat", () => {
  it("shows the conversation as it streams in, and sends what the person writes", async () => {
    const { a, ui } = await setup()
    const s = await a.client.call("Sessions.start", {
      provider: "fake",
      cwd: a.cwd,
      title: "Look around",
      prompt: { text: "[[think:Where to look]] [[command:ls]] [[edit:src/a.ts]] [[text:Here is **the** folder.]]" },
    })
    const page = pageOf(ui, ids.chat)
    expect(page.fill).toBe(true)
    const Render = page.render as (p: { target: Ref }) => React.ReactNode
    const view = draw(Render, { target: sessionRef(NS, a.facet, s) })
    cleanup.push(view.dispose)
    await until(() => text(view.el).includes("Here is the folder."), "the reply")
    expect(view.el.querySelector("strong")?.textContent).toBe("the")
    expect(text(view.el)).toContain("Ran")
    expect(text(view.el)).toContain("ls")
    expect(view.el.querySelector("[data-part=diff-files]")).not.toBeNull()
    expect(text(view.el)).toContain("main")
    expect(text(view.el)).toContain("alpha")

    await until(() => !view.el.querySelector("[data-part=composer-input][contenteditable=false]"), "the composer")
    await send(view.el, "hello there")
    await until(() => text(view.el).includes("You said: hello there"), "the second reply")
  })

  it("stops a turn from the composer", async () => {
    const { a, ui } = await setup()
    const s = await a.client.call("Sessions.start", { provider: "fake", cwd: a.cwd, prompt: { text: "[[hold]]" } })
    const Render = pageOf(ui, ids.chat).render as (p: { target: Ref }) => React.ReactNode
    const view = draw(Render, { target: sessionRef(NS, a.facet, s) })
    cleanup.push(view.dispose)
    await until(() => view.el.querySelector("[data-state=running]") !== null, "the running turn")
    button(view.el, "Stop").click()
    await until(() => view.el.querySelector("[data-state=idle]") !== null, "the interrupt")
  })

  it("says so when the session isn't there", async () => {
    const { a, ui } = await setup()
    const Render = pageOf(ui, ids.chat).render as (p: { target: Ref }) => React.ReactNode
    const view = draw(Render, { target: { kind: `${NS}.session`, id: "ses_gone", params: { facet: a.facet } } })
    cleanup.push(view.dispose)
    await until(() => text(view.el).includes("Session not found"), "the empty state")
  })
})

/** Draws a session's chat. */
function chatOf(ui: ReturnType<typeof testUi>["ui"], facet: string, s: { id: string }) {
  const Render = pageOf(ui, ids.chat).render as (p: { target: Ref }) => React.ReactNode
  const view = draw(Render, { target: sessionRef(NS, facet, s as never) })
  cleanup.push(view.dispose)
  return view
}

const dialog = () => document.querySelector<HTMLElement>("[data-part=dialog]")

describe("starting a session", () => {
  it("starts one in a project from New session, with the agent's defaults, and opens its chat", async () => {
    const { a, ui, opened } = await setup()
    // A session the project had: its folder is where the next one starts.
    await a.client.call("Sessions.start", { provider: "fake", cwd: a.cwd, title: "Earlier", labels: { project: "p1" } })
    const project = collectionOf(ui, ids.projectSessions)
    const p1: Ref = { kind: PROJECT_KIND, id: "p1", label: "Garden" }
    await until(() => project.items({}, p1).length === 1, "the earlier session")
    const layer = draw(project.layer!, { target: p1 })
    cleanup.push(layer.dispose)
    expect(dialog()).toBeNull()

    project.ops!.create!(p1)
    await until(() => !!dialog()?.querySelector("textarea"), "the start dialog")
    expect(text(dialog()!)).toContain("New session in Garden")
    await until(() => text(dialog()!).includes("Effort"), "the agent's settings")
    expect(dialog()!.querySelector<HTMLInputElement>('input[id$="-folder"]')!.value).toBe(a.cwd)
    type(dialog()!.querySelector("textarea")!, "Water the plants")
    act(() => button(dialog()!, "Start").click())

    await until(() => opened.length === 1, "the chat opened")
    expect(opened[0]!.from).toBe(ids.projectSessions)
    expect(opened[0]!.ref.params).toEqual({ facet: a.facet })
    await until(() => !dialog(), "the dialog closed")
    const s = await a.client.call("Sessions.get", opened[0]!.ref.id)
    // The small model takes low and high only: the default medium gives way to its first.
    expect(s).toMatchObject({ labels: { project: "p1" }, model: "fake-small", effort: "low", mode: "default" })
    expect(s.workspace.path).toBe(a.cwd)
    // What it was started with was kept for the next start.
    expect(JSON.parse(localStorage.getItem("parrot.agents.start")!)).toMatchObject({
      machine: a.facet,
      provider: "fake",
      folders: { [`${a.facet}#p1`]: a.cwd },
    })
  })

  it("says why a session did not start, and keeps the dialog open", async () => {
    const { ui, opened } = await setup()
    const all = collectionOf(ui, ids.sessions)
    const layer = draw(all.layer!, {})
    cleanup.push(layer.dispose)
    all.ops!.create!()
    await until(() => !!dialog()?.querySelector("textarea"), "the start dialog")
    const folder = dialog()!.querySelector<HTMLInputElement>('input[id$="-folder"]')!
    type(folder, "/no/such/folder")
    await until(() => !button(dialog()!, "Start").disabled, "Start enabled")
    act(() => button(dialog()!, "Start").click())
    await until(() => text(dialog()!).includes("The session did not start"), "the problem")
    expect(opened).toEqual([])
    act(() => button(dialog()!, "Cancel").click())
    await until(() => !dialog(), "the dialog closed")
  })
})

const HOST_HEX = "0f7c2a9e1b3d4c5e8f60123456789abc"

describe("starting a session from a host's Agents page", () => {
  async function onHost() {
    localStorage.clear()
    const a = await machine(HOST_HEX, [unready("claude", "Claude Code", "signedOut"), unready("codex", "Codex", "missing")])
    const b = await machine("beta")
    const t = testUi()
    const bus = testBus()
    const stop = registerAgents(t.ui, new TestHub([a, b]), NS, undefined, bus)
    cleanup.push(t.dispose, stop)
    return { a, b, bus, ...t }
  }

  it("opens the start dialog on that host with that agent, and starts it there", async () => {
    const { a, bus, ui, opened } = await onHost()
    const all = collectionOf(ui, ids.sessions)
    const layer = draw(all.layer!, {})
    cleanup.push(layer.dispose)
    const start = bus.offered.get(START_SESSION) as StartSession
    start({ host: HOST_HEX, provider: "fake" })
    await until(() => !!dialog()?.querySelector("textarea"), "the start dialog")
    await until(() => text(dialog()!).includes("Effort"), "the agent's settings")
    // The host is the one asked for, though the other machine sorts first.
    const machine = dialog()!.querySelector<HTMLElement>('[id$="-machine"]')
    expect(text(machine!)).toContain(HOST_HEX)
    type(dialog()!.querySelector<HTMLInputElement>('input[id$="-folder"]')!, a.cwd)
    await until(() => !button(dialog()!, "Start").disabled, "Start enabled")
    act(() => button(dialog()!, "Start").click())
    await until(() => opened.length === 1, "the chat opened")
    expect(opened[0]!.ref.params).toEqual({ facet: a.facet })
    // It is a session like any other: listed where sessions are.
    await until(() => all.items({}).length === 1, "the session listed")
  })

  it("says so when the host has no Parrot", async () => {
    const { bus, toasts } = await onHost()
    ;(bus.offered.get(START_SESSION) as StartSession)({ host: "f".repeat(32), provider: "fake" })
    expect(toasts.map((t) => t.title)).toContain("No Parrot on that host")
  })

  it("shows the agents that are not ready, with a way to the host's Agents page", async () => {
    const { a, bus, ui } = await onHost()
    const opened: string[] = []
    bus.offered.set(OPEN_AGENTS, (host: string) => opened.push(host))
    const all = collectionOf(ui, ids.sessions)
    const layer = draw(all.layer!, {})
    cleanup.push(layer.dispose)
    ;(bus.offered.get(START_SESSION) as StartSession)({ host: HOST_HEX, provider: "fake" })
    await until(() => !!dialog() && text(dialog()!).includes("Not ready"), "the note")
    expect(text(dialog()!)).toContain("Claude Code: Signed out")
    expect(text(dialog()!)).toContain("Codex: Not installed")
    act(() => button(dialog()!, "Fix on the Agents page").click())
    expect(opened).toEqual([HOST_HEX])
    await until(() => !dialog(), "the dialog closed")
    void a
  })

  it("offers no way to the Agents page where the console is not on the page", async () => {
    const { bus, ui } = await onHost()
    const all = collectionOf(ui, ids.sessions)
    const layer = draw(all.layer!, {})
    cleanup.push(layer.dispose)
    ;(bus.offered.get(START_SESSION) as StartSession)({ host: HOST_HEX, provider: "fake" })
    await until(() => !!dialog() && text(dialog()!).includes("Not ready"), "the note")
    expect(() => button(dialog()!, "Fix on the Agents page")).toThrow()
  })
})

describe("the composer", () => {
  it("changes the session's model and mode", async () => {
    const { a, ui } = await setup()
    const s = await a.client.call("Sessions.start", { provider: "fake", cwd: a.cwd })
    const view = chatOf(ui, a.facet, s)
    await until(() => !!view.el.querySelector("[data-part=composer-choice]"), "the settings")
    await choose(view.el, "Model", "Fake large")
    await until(() => a.runtime && view.el.querySelector('[aria-label^="Model: Fake large"]') !== null, "the new model")
    await choose(view.el, "Mode", "Plan")
    const got = await a.client.call("Sessions.get", s.id)
    expect(got).toMatchObject({ model: "fake-large", mode: "plan" })
  })

  it("steers a running turn, and takes a queued message out of the queue", async () => {
    const { a, ui } = await setup()
    const s = await a.client.call("Sessions.start", { provider: "fake", cwd: a.cwd, prompt: { text: "[[hold]]" } })
    const view = chatOf(ui, a.facet, s)
    await until(() => view.el.querySelector("[data-state=running]") !== null, "the running turn")
    await until(() => view.el.querySelector('[aria-label="While it works: Steer"]') !== null, "the steer choice")

    // A message queued meanwhile can be taken out again.
    await a.client.call("Sessions.prompt", { session: s.id, prompt: { text: "after that" }, delivery: "queue" })
    await until(() => text(view.el).includes("Queued"), "the queued message")
    act(() => button(view.el, "Take out of the queue").click())
    await until(() => text(view.el).includes("Taken out of the queue"), "the message out of the queue")

    await send(view.el, "go on")
    await until(() => text(view.el).includes("Steered: go on"), "the steered reply")
    await until(() => view.el.querySelector("[data-state=idle]") !== null, "the turn ended")
    expect(text(view.el)).not.toContain("You said: after that")
  })

  it("queues what is written while a turn runs, when asked to", async () => {
    const { a, ui } = await setup()
    const s = await a.client.call("Sessions.start", { provider: "fake", cwd: a.cwd, prompt: { text: "[[hold]]" } })
    const view = chatOf(ui, a.facet, s)
    await until(() => view.el.querySelector("[data-state=running]") !== null, "the running turn")
    await choose(view.el, "While it works", "Queue")
    await send(view.el, "next one")
    await until(() => text(view.el).includes("Queued"), "the queued message")
    await a.client.call("Sessions.interrupt", s.id)
    // The interrupt pauses the queue; the queue says so.
    await until(() => text(view.el).includes("Paused"), "the paused queue")
  })
})

/** A session whose first turn is held, with these messages waiting in its queue; the chat of it is drawn. */
async function queued(texts: string[], provider = "fake") {
  const t = await setup()
  const s = await t.a.client.call("Sessions.start", { provider, cwd: t.a.cwd, prompt: { text: "[[hold]]" } })
  const view = chatOf(t.ui, t.a.facet, s)
  await until(() => view.el.querySelector("[data-state=running]") !== null, "the running turn")
  for (const m of texts) await t.a.client.call("Sessions.prompt", { session: s.id, prompt: { text: m }, delivery: "queue" })
  await until(() => view.el.querySelectorAll(".pa-queue__row").length === texts.length, "the queued messages")
  const order = async () => {
    const got = await t.a.client.call("Sessions.get", s.id)
    const items = await Promise.all((got.queue ?? []).map((id) => rowText(view.el, id)))
    return items
  }
  return { ...t, s, view, order }
}

const rowText = async (el: ParentNode, id: string) => el.querySelector(`[data-item="${id}"] .pa-queue__text`)?.textContent
const rows = (el: ParentNode) => [...el.querySelectorAll(".pa-queue__row")]
const rowTexts = (el: ParentNode) => rows(el).map((r) => r.querySelector(".pa-queue__text")?.textContent)

describe("the queue over the composer", () => {
  it("lists queued messages in the order they run, not in the conversation", async () => {
    const { view } = await queued(["first", "second"])
    expect(rowTexts(view.el)).toEqual(["first", "second"])
    expect(text(view.el.querySelector(".pa-queue__head")!)).toContain("Queued · 2")
    // Only the held first prompt is in the conversation.
    expect([...view.el.querySelectorAll(".pa-user__text")].map((x) => x.textContent)).toEqual(["[[hold]]"])
  })

  it("edits a queued message where it stands", async () => {
    const { a, s, view } = await queued(["first", "second"])
    act(() => view.el.querySelector<HTMLButtonElement>('[data-item] button[aria-label="Edit"]')!.click())
    const area = view.el.querySelector<HTMLTextAreaElement>(".pa-queue__edit textarea")!
    expect(area.value).toBe("first")
    type(area, "first, but better")
    act(() => button(view.el, "Save").click())
    await until(() => rowTexts(view.el)[0] === "first, but better", "the new text")
    expect(rowTexts(view.el)).toEqual(["first, but better", "second"])
    expect((await a.client.call("Sessions.get", s.id)).queued).toBe(2)
  })

  it("leaves an edit alone with Escape", async () => {
    const { view } = await queued(["first"])
    act(() => view.el.querySelector<HTMLButtonElement>('[data-item] button[aria-label="Edit"]')!.click())
    const area = view.el.querySelector<HTMLTextAreaElement>(".pa-queue__edit textarea")!
    type(area, "nope")
    act(() => {
      area.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })
    expect(view.el.querySelector(".pa-queue__edit")).toBeNull()
    expect(rowTexts(view.el)).toEqual(["first"])
  })

  it("moves a message with the arrow keys on its handle", async () => {
    const { a, s, view } = await queued(["a", "b", "c"])
    const grip = () => view.el.querySelector<HTMLButtonElement>("[data-item] .pa-queue__grip")!
    act(() => {
      grip().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))
    })
    await until(() => rowTexts(view.el).join() === "b,a,c", "the new order")
    const got = await a.client.call("Sessions.get", s.id)
    expect(got.queue).toHaveLength(3)
    // The last one moves to the front the same way.
    const last = rows(view.el)[2]!.querySelector<HTMLButtonElement>(".pa-queue__grip")!
    act(() => {
      last.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }))
    })
    await until(() => rowTexts(view.el).join() === "b,c,a", "the order after the second move")
  })

  it("sends a queued message now, ahead of the others", async () => {
    const { view } = await queued(["later", "last"])
    act(() => rows(view.el)[1]!.querySelector<HTMLButtonElement>('button[aria-label="Send now"]')!.click())
    await until(() => text(view.el).includes("Steered: last"), "the message sent into the turn")
    // The one that was sent went first; the other runs when the turn ends.
    await until(() => text(view.el).includes("You said: later"), "the message that waited")
    expect(text(view.el).indexOf("Steered: last")).toBeLessThan(text(view.el).indexOf("You said: later"))
  })

  it("offers no Send now to an agent that can't steer, and nothing to edit a message with files", async () => {
    const quiet = Object.assign(new FakeProvider({ features: ["interrupt", "resume"] }), { id: "quiet" })
    localStorage.clear()
    const a = await machine("alpha", [quiet])
    const t = testUi()
    const stop = registerAgents(t.ui, new TestHub([a]), NS)
    cleanup.push(t.dispose, stop)
    const s = await a.client.call("Sessions.start", { provider: "quiet", cwd: a.cwd, prompt: { text: "[[hold]]" } })
    const view = chatOf(t.ui, a.facet, s)
    await until(() => view.el.querySelector("[data-state=running]") !== null, "the running turn")
    await a.client.call("Sessions.prompt", { session: s.id, prompt: { text: "wait" }, delivery: "queue" })
    await until(() => rows(view.el).length === 1, "the queued message")
    expect(view.el.querySelector('button[aria-label="Send now"]')).toBeNull()
    expect(view.el.querySelector('button[aria-label="Edit"]')).not.toBeNull()
  })

  it("resumes a paused queue", async () => {
    const { a, s, view } = await queued(["after the stop"])
    await a.client.call("Sessions.interrupt", s.id)
    await until(() => text(view.el).includes("Paused"), "the paused queue")
    act(() => button(view.el, "Resume").click())
    await until(() => text(view.el).includes("You said: after the stop"), "the queued message answered")
    await until(() => rows(view.el).length === 0, "the empty queue")
    expect((await a.client.call("Sessions.get", s.id)).queuePaused).toBe(false)
  })

  it("takes a message out of the queue", async () => {
    const { view } = await queued(["one", "two"])
    act(() => rows(view.el)[0]!.querySelector<HTMLButtonElement>('button[aria-label="Take out of the queue"]')!.click())
    await until(() => rowTexts(view.el).join() === "two", "the message out")
  })
})

describe("what the agent asks", () => {
  it("allows for the session, denies, and answers a question from the chat", async () => {
    const { a, ui } = await setup()
    const s = await a.client.call("Sessions.start", {
      provider: "fake",
      cwd: a.cwd,
      prompt: { text: "[[approve:make release]]" },
    })
    const view = chatOf(ui, a.facet, s)
    await until(() => !!view.el.querySelector("[data-part=approval-card]"), "the approval")
    expect(text(view.el)).toContain("make release")
    act(() => button(view.el, "Allow for this session").click())
    await until(() => text(view.el).includes("Approved."), "the approved command")
    await until(() => !view.el.querySelector("[data-part=approval-card]"), "the card gone")

    await until(() => view.el.querySelector("[data-state=idle]") !== null, "idle")
    await send(view.el, "[[approve:rm -rf build]]")
    await until(() => !!view.el.querySelector("[data-part=approval-card]"), "the second approval")
    act(() => button(view.el, "Deny").click())
    await until(() => text(view.el).includes("Denied."), "the denied command")

    await until(() => view.el.querySelector("[data-state=idle]") !== null, "idle again")
    await send(view.el, "[[ask:Which colour?|red|blue]]")
    await until(() => !!view.el.querySelector("[data-kind=question]"), "the question")
    const form = view.el.querySelector<HTMLElement>("[data-kind=question]")!
    expect(button(form, "Answer").disabled).toBe(true)
    const blue = [...form.querySelectorAll("label")].find((l) => text(l).trim() === "blue")!
    act(() => blue.querySelector<HTMLElement>("[role=radio], button, span")!.click())
    await until(() => !button(form, "Answer").disabled, "an answer picked")
    act(() => button(form, "Answer").click())
    await until(() => text(view.el).includes("You answered: blue"), "the answer")
  })

  it("takes an answer of one's own", async () => {
    const { a, ui } = await setup()
    const s = await a.client.call("Sessions.start", {
      provider: "fake",
      cwd: a.cwd,
      prompt: { text: "[[ask:Which colour?|red|blue]]" },
    })
    const view = chatOf(ui, a.facet, s)
    await until(() => !!view.el.querySelector("[data-kind=question]"), "the question")
    const form = view.el.querySelector<HTMLElement>("[data-kind=question]")!
    type(form.querySelector("input[type=text], input:not([type])")!, "teal")
    await until(() => !button(form, "Answer").disabled, "an answer written")
    act(() => button(form, "Answer").click())
    await until(() => text(view.el).includes("You answered: teal"), "the answer")
  })
})

describe("a Parrot that Crow cannot use, or only in part", () => {
  const problem = (have: string, kind: compat.Kind): compat.Problem => ({
    contract: "parrot.agents",
    have,
    want: "^1.7.1",
    kind,
    severity: compat.severityOf(kind),
  })

  it("says why there are no machines, as the list's error and when a session is asked for", async () => {
    localStorage.clear()
    const hub = new TestHub([])
    hub.wrong = [problem("2.0.0", "newer-major")]
    const t = testUi()
    const stop = registerAgents(t.ui, hub, NS)
    cleanup.push(t.dispose, stop)
    const all = collectionOf(t.ui, ids.sessions)
    const said = compatNote(hub.wrong[0]!).text
    expect(said).toBe(`Parrot serves parrot.agents 2.0.0, and Crow ${crow.version} needs ^1.7.1. Update Crow.`)
    expect(all.error?.()).toEqual({ title: said, detail: undefined })
    all.ops!.create!()
    expect(t.toasts.at(-1)).toMatchObject({ description: said, tone: "danger" })
  })

  it("shows a warning quietly in the start dialog, and still starts sessions", async () => {
    localStorage.clear()
    const a = await machine("alpha")
    const hub = new TestHub([a])
    hub.wrong = [problem("1.6.0", "older-minor")]
    const t = testUi()
    const stop = registerAgents(t.ui, hub, NS)
    cleanup.push(t.dispose, stop)
    const all = collectionOf(t.ui, ids.sessions)
    expect(all.error?.()).toBeUndefined()
    const layer = draw(all.layer!, {})
    cleanup.push(layer.dispose)
    all.ops!.create!()
    await until(() => !!dialog()?.querySelector("textarea"), "the start dialog")
    const note = dialog()!.querySelector("[data-part=callout]")!
    expect(note.getAttribute("data-tone")).toBe("neutral")
    expect(note.textContent).toBe(compatNote(hub.wrong[0]!).text)
    expect(note.textContent).toContain("so some actions are unavailable. Upgrade Parrot.")
  })
})
