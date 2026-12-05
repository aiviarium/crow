// Issues: the store against a fake magpie.issues, an issue as an item, moves on a board, a space's issues as a board,
// and an issue's page with a relation to an issue the person can't view.

import { afterEach, expect, describe as group, test } from "bun:test"
import { Api, type Issue, type IssueEvent, type IssueFilter, type Space } from "@crow/console/api"
import { kinds } from "@crow/console/common"
import type { Call } from "@crow/console/rpc"
import { Code, RpcError } from "@crow/console/rpc"
import { FakeRpc } from "@crow/console/test/fake"
import { collected, flush, NS, testUi, text, until } from "@crow/console/test/render"
import { act, createElement } from "react"
import { dueText, isBlocked, issueItem, issueMove, issuesPlace, overdue, stateOf } from "../src/views/issues"
import { byRank, issuesStore, withMoves } from "../src/views/issues-store"

const SPACE = "0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b"
const OTHER_SPACE = "0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f9999"
const t0 = new Date(Date.UTC(2026, 10, 20, 9, 0))

const STATES = [
  { id: "backlog", name: "Backlog", category: "backlog" as const },
  { id: "todo", name: "Todo", category: "unstarted" as const, color: "#888888" },
  { id: "doing", name: "In progress", category: "started" as const },
  { id: "done", name: "Done", category: "completed" as const },
]

let seq = 0
const issue = (title: string, more: Partial<Issue> = {}): Issue => {
  const n = ++seq
  return {
    id: `0190a1b2-c3d4-7e5f-8a6b-${String(n).padStart(12, "0")}`,
    uri: `issue://0190a1b2c3d47e5f8a6b${String(n).padStart(12, "0")}`,
    key: `ACME-${n}`,
    number: n,
    space: SPACE,
    title,
    state: "todo",
    category: "unstarted",
    priority: "none",
    rank: `m${String(n).padStart(3, "0")}`,
    assignees: [],
    labels: [],
    relations: [],
    subscribed: false,
    createdBy: "user:ada",
    createdAt: t0,
    updatedAt: t0,
    level: "manage",
    ...more,
  }
}

/** A watch the test pushes events into, and ends. */
class Feed implements Call {
  private queue: IssueEvent[] = []
  private wake: (() => void) | undefined
  private done: unknown
  cancelled = false
  constructor(readonly filter: IssueFilter) {}
  push(e: IssueEvent) {
    this.queue.push(e)
    this.wake?.()
  }
  end(e: unknown = new RpcError(Code.unavailable, "the hub went")) {
    this.done = e
    this.wake?.()
  }
  async *[Symbol.asyncIterator]() {
    for (;;) {
      const n = this.queue.shift()
      if (n) {
        yield n
        continue
      }
      if (this.done) throw this.done
      await new Promise<void>((ok) => (this.wake = ok))
      this.wake = undefined
    }
  }
  result = async () => null
  bytes = async () => new Uint8Array()
  async *byteChunks() {}
  sendBytes = async () => {}
  cancel() {
    this.cancelled = true
    this.end(new RpcError(Code.cancelled, "cancelled"))
  }
}

/** The fake hub with magpie.issues on one space with a key: its issues, workflow, and each watch opened. */
class IssuesRpc extends FakeRpc {
  issues: Issue[] = []
  feeds: Feed[] = []
  space: Space = { id: SPACE, name: "Acme", kind: "project", key: "ACME", level: "manage" } as Space
  constructor() {
    super()
    this.facetNames.push("magpie.issues", "magpie.spaces")
    this.on("magpie.spaces", "Spaces.get", async () => this.space)
    this.on("magpie.issues", "Issues.states", async () => STATES)
    this.on("magpie.issues", "Labels.labels", async () => [{ id: "l-bug", space: SPACE, name: "Bug" }])
    this.on("magpie.issues", "Cycles.cycles", async () => [])
    this.on("magpie.issues", "Issues.get", async (r) => {
      const i = this.issues.find((x) => (r.variant === "id" ? x.id === r.value : x.key === r.value))
      if (!i) throw new RpcError(Code.notFound, "no such issue")
      return i
    })
    this.on("magpie.issues", "Issues.move", async (r) => this.change(r.id, { ...(r.state ? { state: r.state } : {}), rank: "z" }))
    this.on("magpie.issues", "Issues.update", async (r) => {
      const { id, clear: _c, ...rest } = r
      return this.change(id, rest as Partial<Issue>)
    })
    this.on("magpie.issues", "Comments.comments", async () => [])
    this.on("magpie.issues", "Issues.history", async () => ({ activity: [] }))
  }
  change(id: string, to: Partial<Issue>): Issue {
    const i = this.issues.find((x) => x.id === id)
    if (!i) throw new RpcError(Code.notFound, "no such issue")
    Object.assign(i, to, to.state ? { category: STATES.find((s) => s.id === to.state)?.category ?? i.category } : {})
    return structuredClone(i)
  }
  override open(facet: string, method: string, input?: unknown, opts?: Parameters<FakeRpc["open"]>[3]): Call {
    if (method !== "Issues.watch") return super.open(facet, method, input, opts)
    this.calls.push({ facet, method, input })
    const f = new Feed(input as IssueFilter)
    this.feeds.push(f)
    const mine = f.filter.assignees.includes("user:me")
    const matching = this.issues.filter((i) => (mine ? i.assignees.includes("user:ada") : f.filter.spaces.includes(i.space)))
    f.push({ variant: "snapshot", value: { issues: structuredClone(matching) } })
    return f
  }
}

const live: (() => void)[] = []
afterEach(() => {
  for (const f of live.splice(0)) f()
})

function setup(fake = new IssuesRpc()) {
  const t = testUi()
  const ctx = { api: new Api(fake), ui: t.ui, ns: NS }
  const store = issuesStore(ctx, { retryMs: 5 })
  const place = issuesPlace(ctx, store)
  live.push(() => {
    store.stop()
    t.dispose()
  })
  return { fake, ctx, store, place, toasts: t.toasts }
}

group("an issue as an item", () => {
  test("its key over its title, its state, priority, due date, people and labels", () => {
    const i = issue("Fix the login", {
      priority: "urgent",
      due: "2020-01-02",
      assignees: ["user:ada"],
      labels: ["l-bug"],
      state: "doing",
      category: "started",
    })
    const it = issueItem(i, {
      kind: "rookery.console.issue",
      sd: { states: STATES, labels: [{ id: "l-bug", space: SPACE, name: "Bug" }], loading: false },
      name: (p) => (p === "user:ada" ? "Ada" : p),
    })
    expect(it.meta).toBe(i.key)
    expect(it.icon).toBe("circle-dot")
    expect(it.people).toEqual([{ name: "Ada" }])
    expect(it.badges).toEqual([{ label: "Bug" }])
    expect(it.marks?.map((m) => [m.label, m.tone])).toEqual([
      ["Urgent priority", "danger"],
      ["Due 2020-01-02", "danger"],
    ])
    expect(it.fields?.status).toBe("In progress")
    expect(it.ref).toEqual({ kind: "rookery.console.issue", id: i.id, label: i.key })
  })

  test("a state the workflow no longer has shows as its category", () => {
    expect(stateOf({ state: "gone", category: "unstarted" }, { states: STATES, loading: false }).name).toBe("Todo")
    expect(stateOf({ state: "todo", category: "unstarted" }, { states: STATES, loading: false }).color).toBe("#888888")
  })

  test("blocked while an issue it waits on isn't done, or can't be seen", () => {
    const blocker = issue("Blocker")
    const i = issue("Waits", { relations: [{ kind: "blockedBy", issue: blocker.id, key: blocker.key }] })
    expect(isBlocked(i, (id) => (id === blocker.id ? blocker : undefined))).toBe(true)
    expect(isBlocked(i, () => undefined)).toBe(true)
    expect(isBlocked(i, () => ({ ...blocker, category: "completed" }))).toBe(false)
  })

  test("due dates", () => {
    const now = new Date(2026, 11, 4)
    expect(overdue("2026-12-03", now)).toBe(true)
    expect(overdue("2026-12-04", now)).toBe(false)
    expect(dueText("2027-01-05", now)).toContain("2027")
  })
})

group("moves", () => {
  test("a board's move as a state, a priority or assignees, with the neighbours", () => {
    expect(issueMove({ grouping: "state", group: "doing", after: "a" })).toEqual({ after: "a", state: "doing" })
    expect(issueMove({ grouping: "priority", group: "high", before: "b" })).toEqual({ before: "b", priority: "high" })
    expect(issueMove({ grouping: "assignee", group: "" })).toEqual({ assignees: [] })
    expect(issueMove({ grouping: "category", group: "started" }, { stateFor: () => "doing" })).toEqual({ state: "doing" })
    expect(issueMove({ after: "a", before: "b" })).toEqual({ after: "a", before: "b" })
  })

  test("a move not taken yet shows at once, between its new neighbours", () => {
    const [a, b, c] = [issue("A"), issue("B"), issue("C")]
    const list = [c, a, b].sort(byRank)
    const moved = withMoves(list, new Map([[c.id, { state: "doing", after: a.id, before: b.id }]]), () => "started")
    expect(moved.map((x) => x.title)).toEqual(["A", "C", "B"])
    expect(moved[1]!.state).toBe("doing")
    expect(moved[1]!.category).toBe("started")
  })
})

group("the store", () => {
  test("follows a space: the snapshot, then changes and removals", async () => {
    const fake = new IssuesRpc()
    const [a, b] = [issue("A"), issue("B")]
    fake.issues = [b, a]
    const { store } = setup(fake)
    store.ensureSpace(SPACE)
    await until(() => store.loaded(`space:${SPACE}`), "the snapshot")
    expect(store.issues(`space:${SPACE}`).map((i) => i.title)).toEqual(["A", "B"])
    expect(store.space(SPACE)?.states?.length).toBe(4)
    fake.feeds[0]!.push({ variant: "changed", value: { ...a, title: "A, renamed" } })
    fake.feeds[0]!.push({ variant: "removed", value: b.id })
    await until(() => store.issues(`space:${SPACE}`).length === 1, "the change")
    expect(store.issues(`space:${SPACE}`)[0]!.title).toBe("A, renamed")
  })

  test("a watch that ends starts again", async () => {
    const fake = new IssuesRpc()
    fake.issues = [issue("A")]
    const { store } = setup(fake)
    store.ensureSpace(SPACE)
    await until(() => store.loaded(`space:${SPACE}`), "the first watch")
    fake.issues.push(issue("B"))
    fake.feeds[0]!.end()
    await until(() => fake.feeds.length === 2 && store.issues(`space:${SPACE}`).length === 2, "the second watch")
  })

  test("a connection that comes back cancels the watch left on the one that ended, and watches on the new one", async () => {
    const fake = new IssuesRpc()
    fake.issues = [issue("A")]
    const { store } = setup(fake)
    store.ensureSpace(SPACE)
    await until(() => store.loaded(`space:${SPACE}`), "the first watch")
    // The first session ended without its stream ever failing: it would wait for ever.
    fake.issues.push(issue("B"))
    fake.changed()
    await until(() => fake.feeds.length === 2 && store.issues(`space:${SPACE}`).length === 2, "the watch on the new session")
    expect(fake.feeds[0]!.cancelled).toBe(true)
    expect(fake.feeds[1]!.cancelled).toBe(false)
  })

  test("a move shows at once, goes to the hub with its neighbours and state, and is put back when refused", async () => {
    const fake = new IssuesRpc()
    const [a, b, c] = [issue("A"), issue("B"), issue("C")]
    fake.issues = [a, b, c]
    const { store, toasts } = setup(fake)
    store.ensureSpace(SPACE)
    await until(() => store.loaded(`space:${SPACE}`), "the snapshot")
    const done = store.move(store.get(c.id)!, { state: "doing", after: a.id, before: b.id })
    expect(store.issues(`space:${SPACE}`).map((i) => i.title)).toEqual(["A", "C", "B"])
    await done
    expect(fake.called("Issues.move").at(-1)!.input).toEqual({ id: c.id, after: a.id, before: b.id, state: "doing" })
    expect(store.get(c.id)!.state).toBe("doing")

    fake.on("magpie.issues", "Issues.move", async () => {
      throw new RpcError(Code.permissionDenied, "not yours")
    })
    await store.move(store.get(a.id)!, { state: "done" })
    expect(store.get(a.id)!.state).toBe("todo")
    expect(toasts.at(-1)!.title).toBe(`${a.key} wasn't moved`)
  })
})

group("a space's issues", () => {
  test("drawn as a board by state, with Arrange; Alt and an arrow moves a card to the next state", async () => {
    const fake = new IssuesRpc()
    const [a, b] = [issue("Fix the login"), issue("Write the guide", { state: "doing", category: "started" })]
    fake.issues = [a, b]
    const { ctx, place, store } = setup(fake)
    const k = kinds
    const target = { kind: k.space, id: SPACE, label: "Acme" }
    const el = document.createElement("div")
    document.body.appendChild(el)
    const { createRoot } = await import("react-dom/client")
    const r = createRoot(el)
    // As the app does: the collection is drawn again when the store changes.
    live.push(store.onChange(() => ctx.ui.nav.refresh()) as () => void)
    const C = collected(
      ctx,
      { ...place.spaceCollection, forms: ["list", "board"], layer: place.Layer },
      "board" as "table",
      target,
    )
    act(() => r.render(createElement(C)))
    live.push(() => {
      act(() => r.unmount())
      el.remove()
    })
    await until(() => el.querySelectorAll("[data-column]").length === 4, "the columns")
    expect([...el.querySelectorAll("[data-column]")].map((c) => c.getAttribute("aria-label"))).toEqual([
      "Backlog, 0",
      "Todo, 1",
      "In progress, 1",
      "Done, 0",
    ])
    expect(text(el.querySelector(`[data-card="${a.id}"]`)!)).toContain(a.key)

    const arrange = [...el.querySelectorAll("button")].find((x) => x.textContent === "Arrange")!
    act(() => arrange.click())
    await flush()
    const card = el.querySelector<HTMLElement>(`[data-card="${a.id}"]`)!
    act(() => {
      card.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", altKey: true, bubbles: true, cancelable: true }))
    })
    await until(() => fake.called("Issues.move").length === 1, "the move")
    expect(fake.called("Issues.move")[0]!.input).toEqual({ id: a.id, before: b.id, state: "doing" })
  })

  test("refuses a move by someone who can only view it", () => {
    const { place, store } = setup()
    const i = issue("Theirs", { level: "view" })
    store.take(i)
    expect(place.spaceCollection.ops.canMove({ id: i.id, label: i.title }, { grouping: "state", group: "doing" })).toBe(
      `You can view ${i.key}, not change it`,
    )
  })

  test("a space without a key says what it needs", async () => {
    const fake = new IssuesRpc()
    fake.space = { ...fake.space, key: undefined } as Space
    const { store, place } = setup(fake)
    store.ensureSpace(SPACE)
    await until(() => !!store.space(SPACE)?.space, "the space")
    expect(place.spaceCollection.empty({ kind: "x", id: SPACE })?.title).toBe("Give this project a key to track issues in it")
    expect(place.spaceCollection.actions({ kind: "x", id: SPACE })).toEqual([])
  })
})

group("the person's issues", () => {
  test("a move to another status takes its project's first state of it, and leaves out neighbours from other projects", async () => {
    const fake = new IssuesRpc()
    const a = issue("Mine here", { assignees: ["user:ada"] })
    const b = issue("Mine there", { assignees: ["user:ada"], space: OTHER_SPACE })
    fake.issues = [a, b]
    const { store, place } = setup(fake)
    // The items are read again on each change, as the shell draws them; that follows each issue's project.
    await until(() => {
      place.mineCollection.items()
      return store.loaded("mine") && !!store.space(SPACE)?.states
    }, "my issues")
    expect(store.issues("mine").length).toBe(2)
    place.mineCollection.ops.move({ id: a.id, label: a.title }, { grouping: "category", group: "started", after: b.id })
    await until(() => fake.called("Issues.move").length === 1, "the move")
    expect(fake.called("Issues.move")[0]!.input).toEqual({ id: a.id, state: "doing" })
  })
})

group("an issue's page", () => {
  test("shows a relation to an issue the person can't view by its key, and the issue's actions", async () => {
    const fake = new IssuesRpc()
    const hidden = { id: "0190a1b2-c3d4-7e5f-8a6b-ffffffffffff", key: "SECRET-4" }
    const i = issue("Ship it", { relations: [{ kind: "blockedBy", issue: hidden.id, key: hidden.key }] })
    fake.issues = [i]
    const { place } = setup(fake)
    const el = document.createElement("div")
    document.body.appendChild(el)
    const { createRoot } = await import("react-dom/client")
    const r = createRoot(el)
    act(() => r.render(createElement(place.page.render, { target: { kind: kinds.issue, id: i.key } })))
    live.push(() => {
      act(() => r.unmount())
      el.remove()
    })
    await until(() => text(el).includes(i.key) && text(el).includes("SECRET-4"), "the page")
    expect(el.querySelector<HTMLInputElement>('input[aria-label="Title"], [aria-label="Title"]')).not.toBeNull()
    expect(el.querySelector(".rk-issue__hidden")).not.toBeNull()
    expect(text(el)).toContain("Blocked by")
    // The page's actions are the issue's menu, without Open.
    expect(place.page.actions({ kind: kinds.issue, id: i.id }).map((m) => m.label)).toContain("Subscribe")
  })
})
