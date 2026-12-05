// The directory and the conversation against real Parrot services on the fake provider.

import { describe, expect, it } from "bun:test"
import { Conversation } from "../src/conversation"
import { Providers } from "../src/providers"
import { Directory } from "../src/sessions"
import { startDefaults } from "../src/views/start"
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
    // Newest first goes by the millisecond: the second starts in a later one.
    await until(() => Date.now() > +first.updatedAt, "a later millisecond")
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
    const dir = new Directory(hub, 50, 20)
    dir.start()
    await until(() => !dir.loading(), "alpha's list")
    expect(dir.machines().map((m) => m.label)).toEqual(["alpha"])
    hub.set([a, b])
    await until(() => dir.all().length === 1, "beta's session")
    hub.set([a])
    await until(() => dir.all().length === 0, "beta gone")
    dir.stop()
  })

  it("keeps a machine's watch and sessions across a list that is briefly empty", async () => {
    const a = await machine("alpha")
    await a.client.call("Sessions.start", { provider: "fake", cwd: a.cwd, title: "Kept" })
    const hub = new TestHub([a])
    const dir = new Directory(hub, 50, 60_000)
    dir.start()
    await until(() => dir.all().length === 1, "alpha's session")
    // A hub restarting lists no machine for a moment, and then the machine again.
    hub.set([])
    expect(dir.machines()).toEqual([])
    expect(dir.all().map((l) => l.session.title)).toEqual(["Kept"])
    expect(dir.loading()).toBe(false)
    hub.set([a])
    expect(dir.all().map((l) => l.session.title)).toEqual(["Kept"])
    expect(dir.loading()).toBe(false)
    // Its watch runs again: a new session comes through it.
    await a.client.call("Sessions.start", { provider: "fake", cwd: a.cwd, title: "After" })
    await until(() => dir.all().length === 2, "the session started after")
    dir.stop()
  })

  it("does not call a machine that is gone, and forgets it after the grace", async () => {
    const a = await machine("alpha")
    await a.client.call("Sessions.start", { provider: "fake", cwd: a.cwd })
    const hub = new TestHub([a])
    const dir = new Directory(hub, 50, 30)
    dir.start()
    await until(() => dir.all().length === 1, "the session")
    hub.set([])
    // Gone, its failures would not be news: it has no error and is not loading.
    expect(dir.errors()).toEqual([])
    await until(() => dir.all().length === 0, "the grace to pass")
    dir.stop()
  })

  it("stops following a machine whose list the service refuses, and follows it again when told to retry", async () => {
    const a = await machine("alpha")
    await a.client.call("Sessions.start", { provider: "fake", cwd: a.cwd })
    const hub = new TestHub([a])
    let streams = 0
    let refusing = true
    const client = hub.client.bind(hub)
    hub.client = (facet) => {
      const c = client(facet)
      if (!refusing) return c
      return Object.assign(Object.create(c), {
        // biome-ignore lint/correctness/useYield: a watch the service refuses
        stream: async function* () {
          streams++
          throw { status: 7, rawMessage: "not yours" }
        },
      })
    }
    const dir = new Directory(hub, 5)
    dir.start()
    await until(() => dir.errors().length === 1, "the refusal")
    expect(dir.errors()[0]!.error).toBe("You may not do this: not yours")
    // Several retry periods pass: it is not asked again.
    await new Promise((r) => setTimeout(r, 60))
    expect(streams).toBe(1)
    refusing = false
    dir.retry()
    await until(() => dir.all().length === 1 && dir.errors().length === 0, "the list")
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

describe("the agents", () => {
  it("reads a machine's agents when first asked, and again when the hub changes", async () => {
    const a = await machine("alpha")
    const hub = new TestHub([a])
    const p = new Providers(hub)
    expect(p.of(a.facet).loading).toBe(true)
    await until(() => !!p.of(a.facet).list, "the agents")
    const fake = p.find(a.facet, "fake")!
    expect(fake.status).toBe("ready")
    expect(fake.models.map((m) => m.id)).toContain("fake-small")
    // A machine that went away keeps what it listed, and says why it could not be read again.
    hub.set([])
    await until(() => p.of(a.facet).error !== undefined, "the error")
    expect(p.find(a.facet, "fake")).toBeDefined()
    hub.set([a])
    await until(() => p.of(a.facet).error === undefined && !p.of(a.facet).loading, "the agents again")
    p.stop()
  })
})

describe("talking to the agent", () => {
  async function watched(prompt?: string) {
    const a = await machine("alpha")
    const s = await a.client.call("Sessions.start", {
      provider: "fake",
      cwd: a.cwd,
      prompt: prompt ? { text: prompt } : undefined,
    })
    const c = new Conversation(a.client, s.id, 50)
    c.start()
    await until(() => c.synced, "synced")
    return { a, c }
  }

  it("changes the session's model, effort and mode", async () => {
    const { c } = await watched()
    await c.configure({ model: "fake-large", effort: "high", mode: "plan" })
    expect(c.session).toMatchObject({ model: "fake-large", effort: "high", mode: "plan" })
    c.stop()
  })

  it("steers a running turn, and queues a prompt that can be taken out again", async () => {
    const { c } = await watched("[[hold]]")
    await until(() => c.session?.state === "running", "the running turn")
    const queued = await c.prompt("later", "queue")
    expect(queued.delivered).toBe("queued")
    await until(() => c.session?.queued === 1, "the queue")
    await c.unqueue(queued.item)
    await until(() => {
      const it = c.items.get(queued.item)
      return it?.body.variant === "user" && it.body.value.state === "cancelled"
    }, "the prompt out of the queue")
    const steered = await c.prompt("go on", "steer")
    expect(steered.delivered).toBe("steered")
    await until(() => texts(c).includes("Steered: go on") && c.session?.state === "idle", "the steered turn")
    // Taken out of the queue, it never ran.
    expect(texts(c).some((t) => t.includes("later"))).toBe(false)
    c.stop()
  })

  it("answers an approval and a question", async () => {
    const { c } = await watched("[[approve:make release]] [[ask:Which one?|red|blue]]")
    await until(() => c.openRequests().length === 1, "the approval")
    const approval = c.openRequests()[0]!
    expect(approval.body.variant).toBe("approval")
    await c.answer({ request: approval.id, choice: "allowSession" })
    expect(c.requests.get(approval.id)?.status).toBe("answered")
    await until(() => c.openRequests()[0]?.body.variant === "question", "the question")
    await c.answer({ request: c.openRequests()[0]!.id, answers: [{ question: "q1", values: ["blue"] }] })
    await until(() => texts(c).includes("You answered: blue") && c.session?.state === "idle", "the answer")
    expect(texts(c)).toContain("Approved.")
    c.stop()
  })
})

describe("where a new session starts", () => {
  it("in the folder last used on the machine or in the project, else where its sessions worked", async () => {
    const a = await machine("alpha")
    const b = await machine("beta")
    const directory = new Directory(new TestHub([a, b]), 50)
    directory.start()
    await a.client.call("Sessions.start", { provider: "fake", cwd: a.cwd, labels: { project: "p1" } })
    await until(() => directory.all().length === 1, "the session")
    const ctx = { directory } as never
    const p1 = { kind: "rookery.console.space", id: "p1" }
    expect(startDefaults(ctx, { from: "x" }, {})).toEqual({ machine: a.facet, folder: a.cwd })
    expect(startDefaults(ctx, { from: "x" }, { machine: b.facet })).toEqual({ machine: b.facet, folder: "" })
    const last = { machine: a.facet, folders: { [a.facet]: "/srv/one", [`${a.facet}#p1`]: "/srv/garden" } }
    expect(startDefaults(ctx, { from: "x" }, last).folder).toBe("/srv/one")
    expect(startDefaults(ctx, { from: "x", project: p1 }, last).folder).toBe("/srv/garden")
    // A machine that is gone gives way to the first there is.
    expect(startDefaults(ctx, { from: "x" }, { machine: "host.gone.parrot" }).machine).toBe(a.facet)
    directory.stop()
  })
})

describe("the conversation's transcript", () => {
  const ev = (seq: number, body: unknown) => ({ seq, body }) as never
  const item = (id: string, text: string) => ({ id, body: { variant: "assistant", value: { text } } })
  const texts2 = (c: Conversation) => c.list().map((it) => (it.body.value as { text: string }).text)

  it("keeps the transcript on screen after a reset until the replay has arrived", async () => {
    const a = await machine("alpha")
    const c = new Conversation(a.client, "s1")
    c.apply(ev(1, { variant: "item", value: item("i1", "old one") }))
    c.apply(ev(2, { variant: "item", value: item("i2", "old two") }))
    c.apply(ev(0, { variant: "synced", value: null }))
    expect(texts2(c)).toEqual(["old one", "old two"])

    c.apply(ev(0, { variant: "reset", value: null }))
    expect(texts2(c)).toEqual(["old one", "old two"]) // nothing flashes away
    c.apply(ev(1, { variant: "item", value: item("n1", "new one") }))
    expect(texts2(c)).toEqual(["old one", "old two"])
    c.apply(ev(0, { variant: "synced", value: null }))
    expect(texts2(c)).toEqual(["new one"])
  })

  it("drops a replay its watch ended in the middle of, and asks again from where it was", async () => {
    const a = await machine("alpha")
    const asked: unknown[] = []
    let round = 0
    const client = Object.assign(Object.create(a.client), {
      stream(_m: string, input: unknown) {
        asked.push(input)
        const n = round++
        return (async function* () {
          if (n === 0) {
            yield ev(5, { variant: "item", value: item("i1", "old") })
            yield ev(0, { variant: "synced", value: null })
            yield ev(0, { variant: "reset", value: null })
            yield ev(1, { variant: "item", value: item("n1", "half a replay") })
            throw { status: 14, rawMessage: "the link dropped" }
          }
          yield ev(0, { variant: "synced", value: null })
        })()
      },
    })
    const c = new Conversation(client, "s1", 5)
    c.start()
    await until(() => asked.length === 2, "the second watch")
    expect(texts2(c)).toEqual(["old"])
    expect(asked[1]).toEqual({ session: "s1", after: 5 })
    c.stop()
  })

  it("tells a session that is not there from one that could not be reached, and stops asking for the first", async () => {
    const a = await machine("alpha")
    let streams = 0
    const failing = (status: number) =>
      Object.assign(Object.create(a.client), {
        // biome-ignore lint/correctness/useYield: a watch that fails at once
        stream: async function* () {
          streams++
          throw { status, rawMessage: "no" }
        },
      })
    const gone = new Conversation(failing(5), "s1", 5)
    gone.start()
    await until(() => gone.error !== undefined, "the error")
    expect(gone.errorCode).toBe("not_found")
    await new Promise((r) => setTimeout(r, 40))
    expect(streams).toBe(1)
    gone.stop()

    const down = new Conversation(failing(14), "s1", 5)
    down.start()
    await until(() => down.error !== undefined, "the error")
    expect(down.errorCode).toBe("unavailable")
    down.stop()
  })
})
