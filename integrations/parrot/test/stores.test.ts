// The directory and the conversation against real Parrot services on the fake provider.

import { describe, expect, it } from "bun:test"
import { Conversation } from "../src/conversation"
import { Directory } from "../src/sessions"
import { machine, TestHub, until } from "./machines"

const texts = (c: Conversation) => c.list().flatMap((it) => (it.body.variant === "assistant" ? [it.body.value.text] : []))

describe("the directory", () => {
  it("lists every machine's sessions, newest first, and follows their changes", async () => {
    const a = await machine("alpha")
    const b = await machine("beta")
    const hub = new TestHub([a, b])
    const dir = new Directory(hub, 50)
    dir.start()
    await until(() => !dir.loading(), "the first lists")
    expect(dir.all()).toEqual([])

    const first = await a.client.call("Sessions.start", { provider: "fake", cwd: a.cwd, title: "First" })
    const second = await b.client.call("Sessions.start", { provider: "fake", cwd: b.cwd, title: "Second" })
    await until(() => dir.all().length === 2, "both sessions")
    expect(dir.all().map((l) => [l.session.title, l.machine.label])).toEqual([
      ["Second", "beta"],
      ["First", "alpha"],
    ])

    await a.client.call("Sessions.configure", { session: first.id, title: "Renamed" })
    await until(() => dir.find(a.facet, first.id)?.session.title === "Renamed", "the new title")

    await b.client.call("Sessions.remove", second.id)
    await until(() => dir.all().length === 1, "the removal")
    dir.stop()
  })

  it("forgets a machine that goes, and lists one that comes", async () => {
    const a = await machine("alpha")
    const b = await machine("beta")
    await b.client.call("Sessions.start", { provider: "fake", cwd: b.cwd })
    const hub = new TestHub([a])
    const dir = new Directory(hub, 50)
    dir.start()
    await until(() => !dir.loading(), "alpha's list")
    expect(dir.machines().map((m) => m.label)).toEqual(["alpha"])
    hub.set([a, b])
    await until(() => dir.all().length === 1, "beta's session")
    hub.set([a])
    await until(() => dir.all().length === 0, "beta gone")
    dir.stop()
  })

  it("says which machine could not list its sessions, and lists it once it can", async () => {
    const a = await machine("alpha")
    await a.client.call("Sessions.start", { provider: "fake", cwd: a.cwd })
    const hub = new TestHub([a])
    let failing = true
    const client = hub.client.bind(hub)
    hub.client = (facet) => {
      const c = client(facet)
      if (!failing) return c
      return Object.assign(Object.create(c), {
        // biome-ignore lint/correctness/useYield: a watch that fails before its first event
        stream: async function* () {
          throw { status: 14, rawMessage: "the machine is asleep" }
        },
      })
    }
    const dir = new Directory(hub, 60_000)
    dir.start()
    await until(() => dir.errors().length === 1, "the error")
    expect(dir.errors()[0]!.error).toBe("Not reachable right now: the machine is asleep")
    expect(dir.loading()).toBe(false)
    failing = false
    dir.retry()
    await until(() => dir.all().length === 1 && dir.errors().length === 0, "the list")
    dir.stop()
  })
})

describe("the conversation", () => {
  it("streams a turn's items in order, and sends prompts", async () => {
    const a = await machine("alpha")
    const s = await a.client.call("Sessions.start", { provider: "fake", cwd: a.cwd })
    const c = new Conversation(a.client, s.id, 50)
    c.start()
    await until(() => c.synced, "synced")
    expect(c.list()).toEqual([])
    await c.prompt("[[think:Where to look]] [[command:ls]] [[text:Here is the folder.]]")
    await until(() => texts(c).includes("Here is the folder.") && c.session?.state === "idle", "the reply")
    expect(c.list().map((it) => it.body.variant)).toEqual(["user", "reasoning", "command", "assistant"])
    expect(c.runningTurn()).toBeUndefined()
    c.stop()
  })

  it("interrupts a turn, and holds what a request asks", async () => {
    const a = await machine("alpha")
    const s = await a.client.call("Sessions.start", { provider: "fake", cwd: a.cwd })
    const c = new Conversation(a.client, s.id, 50)
    c.start()
    await c.prompt("[[approve:make build]]")
    await until(() => c.openRequests().length === 1, "the approval")
    expect(c.session?.state).toBe("waiting")
    await c.interrupt()
    await until(() => c.openRequests().length === 0 && c.session?.state === "idle", "the interrupt")
    c.stop()
  })

  it("picks up where it left off after it was stopped", async () => {
    const a = await machine("alpha")
    const s = await a.client.call("Sessions.start", { provider: "fake", cwd: a.cwd, prompt: { text: "one" } })
    const c = new Conversation(a.client, s.id, 50)
    c.start()
    await until(() => texts(c).includes("You said: one") && c.session?.state === "idle", "the first reply")
    c.stop()
    await a.client.call("Sessions.prompt", { session: s.id, prompt: { text: "two" } })
    c.start()
    await until(() => texts(c).includes("You said: two") && c.session?.state === "idle", "the second reply")
    expect(texts(c)).toEqual(["You said: one", "You said: two"])
    c.stop()
  })

  it("says why a session can't be watched", async () => {
    const a = await machine("alpha")
    const c = new Conversation(a.client, "ses_none", 60_000)
    c.start()
    await until(() => c.error !== undefined, "the error")
    expect(c.synced).toBe(false)
    c.stop()
  })
})
