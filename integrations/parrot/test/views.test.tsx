// The integration's navigation and chat, drawn in happy-dom against real Parrot services on the fake provider.

import { afterEach, describe, expect, it } from "bun:test"
import type { Ref } from "@crow/kit"
import { registerAgents } from "../src/app"
import { nodeIds, PROJECT_KIND, sessionRef } from "../src/names"
import { machine, TestHub } from "./machines"
import { button, collectionOf, draw, flush, NS, pageOf, send, testUi, text, until } from "./render"

const ids = nodeIds(NS)
const cleanup: (() => void)[] = []
afterEach(() => {
  for (const f of cleanup.splice(0).reverse()) f()
})

async function setup(answers: { confirm?: boolean; prompt?: unknown } = {}) {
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
