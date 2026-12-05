// Notifications: the store against a fake magpie.notify, the inbox as a collection, a notification's page, its
// settings, and the toasts for new ones.

import { afterEach, expect, describe as group, test } from "bun:test"
import { Api, type Notification } from "@crow/console/api"
import { kinds } from "@crow/console/common"
import type { Call } from "@crow/console/rpc"
import { Code, RpcError } from "@crow/console/rpc"
import { FakeRpc } from "@crow/console/test/fake"
import { button, draw, flush, isOn, NS, namedSwitch, testUi, text, until } from "@crow/console/test/render"
import { kindLabel, linkTarget, notifyPlace, notifyStore } from "../src/views/notify"

const at = (min: number) => new Date(Date.UTC(2026, 10, 20, 9, min))
let seq = 0
const note = (title: string, more: Partial<Notification> = {}): Notification => ({
  id: `0f7c2a9e-1b3d-4c5e-8f60-${String(++seq).padStart(12, "0")}`,
  kind: "notes.mention",
  title,
  data: {},
  actions: [],
  from: "user:ada",
  createdAt: at(seq),
  ...more,
})

/** A watch the test pushes notifications into, and ends. */
class Feed implements Call {
  private queue: Notification[] = []
  private wake: (() => void) | undefined
  private done: unknown
  cancelled = false
  push(n: Notification) {
    this.queue.push(n)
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

/** The fake hub with magpie.notify: an inbox, the person's preferences, and each watch opened. */
class NotifyRpc extends FakeRpc {
  inbox: Notification[] = []
  prefs: { kind: string; muted: boolean; native: boolean }[] = []
  feeds: Feed[] = []
  constructor() {
    super()
    this.facetNames.push("magpie.notify")
    this.on("magpie.notify", "Notify.list", async (q) => {
      const all = q.unreadOnly ? this.inbox.filter((n) => !n.readAt) : this.inbox
      return { notifications: all.slice(0, q.limit ?? 50), unread: this.inbox.filter((n) => !n.readAt).length }
    })
    this.on("magpie.notify", "Notify.markRead", async ({ ids }) => {
      let n = 0
      for (const x of this.inbox)
        if (!x.readAt && (!ids.length || ids.includes(x.id))) {
          x.readAt = new Date()
          n++
        }
      return n
    })
    this.on("magpie.notify", "Notify.answer", async ({ id, action }) => {
      const x = this.inbox.find((n) => n.id === id)
      if (!x) throw new RpcError(Code.notFound, "no such notification")
      if (x.answer) throw new RpcError(Code.failedPrecondition, "already answered")
      x.answer = action
      return x
    })
    this.on("magpie.notify", "Notify.preferences", async () => this.prefs)
    this.on("magpie.notify", "Notify.setPreference", async (p) => {
      this.prefs = [...this.prefs.filter((x) => x.kind !== p.kind), p]
      return null
    })
  }
  override open(facet: string, method: string, input?: unknown, opts?: Parameters<FakeRpc["open"]>[3]): Call {
    if (method !== "Notify.watch") return super.open(facet, method, input, opts)
    this.calls.push({ facet, method, input })
    const f = new Feed()
    this.feeds.push(f)
    return f
  }
  /** Sends a notification: in the inbox, and on the watch. */
  send(n: Notification) {
    this.inbox.unshift(n)
    this.feeds.at(-1)?.push(structuredClone(n))
  }
}

const live: (() => void)[] = []
afterEach(() => {
  for (const f of live.splice(0)) f()
})

function setup(fake = new NotifyRpc()) {
  const t = testUi()
  const ctx = { api: new Api(fake), ui: t.ui, ns: NS }
  const store = notifyStore(ctx, { retryMs: 5 })
  const place = notifyPlace(ctx, store, `${NS}.inbox`)
  live.push(() => {
    place.stop()
    store.stop()
    t.dispose()
  })
  return { fake, ctx, store, place, toasts: t.toasts }
}

group("the store", () => {
  test("reads the inbox and the unread count, then takes new ones from the watch, once each", async () => {
    const fake = new NotifyRpc()
    fake.inbox = [note("Old, read", { readAt: at(0) }), note("Older, unread")]
    const { store } = setup(fake)
    const got: string[] = []
    store.onNew((n) => got.push(n.title))
    await until(() => store.loaded(), "the inbox")
    expect(store.unread()).toBe(1)
    const n = note("Ada mentioned you")
    fake.send(n)
    await until(() => store.unread() === 2, "the new one")
    expect(store.list()[0]!.title).toBe("Ada mentioned you")
    expect(got).toEqual(["Ada mentioned you"])
    // The same one again (as after a reconnect) is not new.
    fake.feeds.at(-1)!.push(structuredClone(n))
    await flush(5)
    expect(store.list().filter((x) => x.id === n.id).length).toBe(1)
    expect(got.length).toBe(1)
  })

  test("marks read at once and on the hub, one or all", async () => {
    const fake = new NotifyRpc()
    fake.inbox = [note("One"), note("Two"), note("Three")]
    const { store } = setup(fake)
    await until(() => store.unread() === 3, "the inbox")
    const first = store.list()[0]!
    await store.markRead([first.id])
    expect(store.unread()).toBe(2)
    expect(store.get(first.id)!.readAt).toBeDefined()
    expect(fake.called("Notify.markRead").at(-1)!.input).toEqual({ ids: [first.id] })
    // Marking a read one again asks nothing.
    await store.markRead([first.id])
    expect(fake.called("Notify.markRead").length).toBe(1)
    await store.markAllRead()
    expect(store.unread()).toBe(0)
    expect(fake.called("Notify.markRead").at(-1)!.input).toEqual({ ids: [] })
  })

  test("a refused mark reads the inbox again", async () => {
    const fake = new NotifyRpc()
    fake.inbox = [note("One")]
    const { store } = setup(fake)
    await until(() => store.unread() === 1, "the inbox")
    fake.on("magpie.notify", "Notify.markRead", async () => {
      throw new RpcError(Code.unavailable, "down")
    })
    await expect(store.markRead([store.list()[0]!.id])).rejects.toThrow("down")
    await until(() => store.unread() === 1, "the count back")
  })

  test("an answer is given once and reads the notification", async () => {
    const fake = new NotifyRpc()
    fake.inbox = [
      note("Approve the deploy?", {
        actions: [
          { id: "yes", label: "Approve" },
          { id: "no", label: "Decline" },
        ],
      }),
    ]
    const { store } = setup(fake)
    await until(() => store.unread() === 1, "the inbox")
    await store.answer(store.list()[0]!, "yes")
    expect(store.list()[0]!.answer).toBe("yes")
    expect(store.unread()).toBe(0)
    await expect(store.answer(store.list()[0]!, "no")).rejects.toThrow("already answered")
  })

  test("a watch that ends starts again, and what came meanwhile is read", async () => {
    const fake = new NotifyRpc()
    const { store } = setup(fake)
    await until(() => fake.feeds.length === 1 && store.loaded(), "the first watch")
    fake.feeds[0]!.end()
    fake.inbox.unshift(note("While it was down"))
    await until(() => fake.feeds.length === 2, "the watch again")
    await until(() => store.list().some((n) => n.title === "While it was down"), "the one it missed")
    expect(store.unread()).toBe(1)
  })

  test("mutes a kind, and puts it back when the hub refuses", async () => {
    const fake = new NotifyRpc()
    fake.prefs = [{ kind: "jobs.failed", muted: false, native: true }]
    fake.inbox = [note("Hi")]
    const { store } = setup(fake)
    await until(() => store.kinds().length === 2, "the kinds")
    expect(store.kinds()).toEqual(["jobs.failed", "notes.mention"])
    expect(store.preference("jobs.failed").native).toBe(true)
    await store.setPreference("notes.mention", { muted: true })
    expect(fake.prefs.find((p) => p.kind === "notes.mention")).toEqual({ kind: "notes.mention", muted: true, native: false })
    fake.on("magpie.notify", "Notify.setPreference", async () => {
      throw new RpcError(Code.unavailable, "down")
    })
    await expect(store.setPreference("notes.mention", { muted: false })).rejects.toThrow()
    expect(store.preference("notes.mention").muted).toBe(true)
  })
})

group("the inbox", () => {
  test("lists the newest first, marks the unread and those that ask, and counts the unread on its icon", async () => {
    const fake = new NotifyRpc()
    fake.inbox = [
      note("Approve?", { actions: [{ id: "yes", label: "Approve" }] }),
      note("Backup done", { from: "node:rookery", readAt: at(1), link: "job://0f7c2a9e1b3d4c5e8f60aaaaaaaaaaaa" }),
    ]
    const { store, place } = setup(fake)
    await until(() => store.loaded(), "the inbox")
    const items = place.collection.items()
    expect(items.map((i) => [i.label, !!i.unread])).toEqual([
      ["Approve?", true],
      ["Backup done", false],
    ])
    expect(items[0]!.avatar?.name).toBe("ada")
    expect(items[0]!.badges?.[0]?.label).toBe("Asks you")
    expect(items[1]!.avatar).toBeUndefined()
    expect(place.collection.badge()).toBe(1)
    const unread = place.collection.filters.find((f) => f.id === "unread")!
    expect(items.filter((i) => unread.match!(i)).length).toBe(1)
    expect(place.collection.actions().map((a) => a.label)).toEqual(["Mark all read"])
    await store.markAllRead()
    expect(place.collection.badge()).toBeUndefined()
    expect(place.collection.actions()).toEqual([])
  })

  test("a new one is a toast; one asking a single thing is answered from it", async () => {
    const fake = new NotifyRpc()
    const { store, toasts } = setup(fake)
    await until(() => store.loaded() && fake.feeds.length > 0, "the watch")
    fake.send(note("Ada mentioned you", { body: "in Launch notes" }))
    await until(() => toasts.length === 1, "a toast")
    expect(toasts[0]).toMatchObject({ title: "Ada mentioned you", description: "in Launch notes" })
    fake.send(note("Approve the deploy?", { actions: [{ id: "yes", label: "Approve" }] }))
    await until(() => toasts.length === 2, "the second toast")
    const t = toasts[1] as { action?: { label: string; run: () => void } }
    expect(t.action?.label).toBe("Approve")
    t.action!.run()
    await until(() => fake.inbox[0]!.answer === "yes", "the answer")
  })

  test("a link opens the console's page for what it names, where there is one", () => {
    const t = testUi()
    live.push(t.dispose)
    const ctx = { api: new Api(new FakeRpc()), ui: t.ui, ns: NS }
    const k = kinds
    expect(linkTarget(ctx, "host://0f7c2a9e1b3d4c5e8f60123456789abc")).toBeUndefined()
    t.ui.node({ kind: "page", id: `${NS}.test.host`, for: k.host, label: "Host", render: () => null })
    expect(linkTarget(ctx, "host://0f7c2a9e1b3d4c5e8f60123456789abc")).toEqual({
      ref: { kind: k.host, id: "0f7c2a9e-1b3d-4c5e-8f60-123456789abc" },
      icon: "server",
      noun: "host",
    })
    expect(linkTarget(ctx, "https://example.com")).toBeUndefined()
    expect(linkTarget(ctx, "notes.note://12")).toBeUndefined()
    expect(linkTarget(ctx, undefined)).toBeUndefined()
  })

  test("kinds read as words", () => {
    expect(kindLabel("notes.mention")).toBe("Notes · mention")
    expect(kindLabel("rookery.job_failed")).toBe("Rookery · job failed")
    expect(kindLabel("deploys")).toBe("Deploys")
  })
})

group("a notification's page", () => {
  test("shows what it says and its answers; opening it reads it, an answer is sent once", async () => {
    const fake = new NotifyRpc()
    const asks = note("Approve the deploy?", {
      body: "web-1 to 2.4.0",
      actions: [
        { id: "yes", label: "Approve" },
        { id: "no", label: "Decline" },
      ],
    })
    fake.inbox = [asks]
    let store!: ReturnType<typeof notifyStore>
    const d = draw(
      (ctx) => {
        store = notifyStore(ctx, { retryMs: 5 })
        const place = notifyPlace(ctx, store, `${NS}.inbox`)
        live.push(() => {
          place.stop()
          store.stop()
        })
        return () => <place.View target={{ kind: kinds.notification, id: asks.id }} />
      },
      {},
      fake,
    )
    live.push(d.dispose)
    await until(() => text(d.el).includes("web-1 to 2.4.0"), "the page")
    expect(text(d.el)).toContain("Notes · mention")
    await until(() => store.unread() === 0, "it is read")
    button(d.el, "Decline").click()
    await until(() => text(d.el).includes("Answered: Decline"), "the answer")
    expect(fake.called("Notify.answer").map((c) => c.input)).toEqual([{ id: asks.id, action: "no" }])
    expect(d.el.querySelector('[aria-label="Answers"] button')).toBeNull()
  })

  test("one no longer in the inbox says so", async () => {
    const d = draw((ctx) => {
      const store = notifyStore(ctx)
      const place = notifyPlace(ctx, store, `${NS}.inbox`)
      live.push(() => {
        place.stop()
        store.stop()
      })
      return () => <place.View target={{ kind: kinds.notification, id: "gone" }} />
    })
    live.push(d.dispose)
    expect(text(d.el)).toContain("Not in your inbox")
  })
})

group("notification settings", () => {
  test("a row per kind; turning one off mutes it", async () => {
    const fake = new NotifyRpc()
    fake.inbox = [note("Hi"), note("Failed", { kind: "jobs.failed" })]
    let store!: ReturnType<typeof notifyStore>
    const d = draw(
      (ctx) => {
        store = notifyStore(ctx, { retryMs: 5 })
        const place = notifyPlace(ctx, store, `${NS}.inbox`)
        live.push(() => {
          place.stop()
          store.stop()
        })
        return place.Settings
      },
      {},
      fake,
    )
    live.push(d.dispose)
    await until(() => text(d.el).includes("Jobs · failed"), "the rows")
    expect(text(d.el)).toContain("Notes · mention")
    const row = [...d.el.querySelectorAll<HTMLElement>('[data-part="setting-row"]')].find((r) =>
      text(r).includes("Jobs · failed"),
    )!
    const sw = () => namedSwitch(row, "Show")
    expect(isOn(sw())).toBe(true)
    sw()!.click()
    await until(() => fake.prefs.some((p) => p.kind === "jobs.failed" && p.muted), "muted on the hub")
    await until(() => !isOn(sw()), "the switch off")
  })
})

group("a notification's body", () => {
  test("is shown as Rookery sends it, which is plain text", async () => {
    const fake = new NotifyRpc()
    const { store, toasts } = setup(fake)
    await until(() => store.loaded() && fake.feeds.length > 0, "the watch")
    fake.send(note("Mo mentioned you", { body: "Hello @Ada, see [1] and (2)" }))
    await until(() => toasts.length === 1, "a toast")
    expect(toasts[0]).toMatchObject({ description: "Hello @Ada, see [1] and (2)" })
    expect(store.list()[0]?.body).toBe("Hello @Ada, see [1] and (2)")
  })
})
