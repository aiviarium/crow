// Messages: the store against a fake magpie.messages (the list, a timeline and its pages, the live watch with unread
// counts, threads, read state), a conversation as an item, the text of a message, and a conversation's page.

import { afterEach, expect, describe as group, test } from "bun:test"
import { Api, type ChatMessage, type Conversation, type ConversationEvent } from "@crow/console/api"
import { kinds } from "@crow/console/common"
import type { Call } from "@crow/console/rpc"
import { Code, RpcError } from "@crow/console/rpc"
import { FakeRpc } from "@crow/console/test/fake"
import { collected, flush, NS, testUi, text, until } from "@crow/console/test/render"
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { MessageText, parseBlocks, parseInline } from "../src/views/message-text"
import {
  composerValue,
  conversationItem,
  idOfUri,
  MAX_ATTACHMENTS,
  markdownOf,
  messagesPlace,
  titleOf,
} from "../src/views/messages"
import { messagesStore, ordered, PAGE, unreadOf, upsertBySeq, WATCH_MAX, watchSet } from "../src/views/messages-store"
import { linkTarget } from "../src/views/notify"

const SPACE = "0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b"
const t0 = new Date(Date.UTC(2026, 10, 20, 9, 0))
const ME = "user:ada"
const MO = "user:mo"

let n = 0
const uuid = () => `0190a1b2-c3d4-7e5f-8a6b-${String(++n).padStart(12, "0")}`

const conv = (name: string, more: Partial<Conversation> = {}): Conversation => ({
  id: uuid(),
  uri: "conversation://x",
  kind: "channel",
  space: SPACE,
  name,
  topic: "",
  members: [],
  archived: false,
  createdAt: t0,
  createdBy: ME,
  lastSeq: 0,
  readSeq: 0,
  unread: 0,
  mentions: 0,
  version: 1,
  level: "use",
  ...more,
})

const msg = (c: Conversation, seq: number, body: string, more: Partial<ChatMessage> = {}): ChatMessage => ({
  id: uuid(),
  uri: `message://${seq}`,
  conversation: c.id,
  seq,
  author: MO,
  body,
  attachments: [],
  reactions: [],
  mentions: [],
  replies: 0,
  createdAt: new Date(t0.getTime() + seq * 60_000),
  deleted: false,
  version: seq + 1,
  ...more,
})

/** A watch the test pushes events into, and ends. */
class Feed implements Call {
  private queue: ConversationEvent[] = []
  private wake: (() => void) | undefined
  private done: unknown
  private closed = false
  cancelled = false
  constructor(readonly from: { conversation: string; version?: number }[]) {}
  push(e: ConversationEvent) {
    this.queue.push(e)
    this.wake?.()
  }
  end(e: unknown = new RpcError(Code.unavailable, "the hub went")) {
    this.done = e
    this.wake?.()
  }
  /** The hub ends the watch without an error, as it does when no conversation is left to follow. */
  finish() {
    this.closed = true
    this.wake?.()
  }
  async *[Symbol.asyncIterator]() {
    for (;;) {
      const next = this.queue.shift()
      if (next) {
        yield next
        continue
      }
      if (this.closed) return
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

/** A hub with magpie.messages: conversations and their messages, and each watch opened. */
class MessagesRpc extends FakeRpc {
  convs: Conversation[] = []
  all: ChatMessage[] = []
  feeds: Feed[] = []
  /** What was posted, with the blobs each message carried. */
  posts: { body: string; attachments: string[] }[] = []
  puts = 0
  /** While set, an upload doesn't finish: its blob id comes back once this resolves. */
  hold: Promise<void> | undefined
  constructor() {
    super()
    this.facetNames.push("magpie.messages", "magpie.blobs")
    this.on("magpie.messages", "Conversations.conversations", async () => this.convs.map((c) => structuredClone(c)))
    this.on("magpie.messages", "Conversations.conversation", async (id) => {
      const c = this.convs.find((x) => x.id === id)
      if (!c) throw new RpcError(Code.notFound, "no such conversation")
      return c
    })
    this.on("magpie.messages", "Messages.messages", async (q) => {
      let list = this.all.filter((m) => m.conversation === q.conversation && (q.thread ? m.thread === q.thread : !m.thread))
      if (q.before !== undefined) list = list.filter((m) => m.seq < q.before!)
      if (q.after !== undefined) list = list.filter((m) => m.seq > q.after!)
      const limit = q.limit ?? 50
      const more = list.length > limit
      list = q.after !== undefined ? list.slice(0, limit) : list.slice(-limit)
      return { messages: list, more, version: 100 }
    })
    this.on("magpie.messages", "Messages.message", async (id) => {
      const m = this.all.find((x) => x.id === id)
      if (!m) throw new RpcError(Code.notFound, "no such message")
      return m
    })
    this.on("magpie.messages", "Messages.post", async (r) => {
      this.posts.push({ body: r.body, attachments: r.attachments ?? [] })
      const c = this.convs.find((x) => x.id === r.conversation)!
      const m = msg(c, c.lastSeq + 1, r.body, {
        author: ME,
        ...(r.thread ? { thread: r.thread } : {}),
        attachments: (r.attachments ?? []).map((blob) => ({ blob, name: "pic.png", contentType: "image/png", size: 3 })),
      })
      c.lastSeq = m.seq
      this.all.push(m)
      return m
    })
    this.on("magpie.messages", "Messages.react", async (r) => {
      const m = this.all.find((x) => x.id === r.message)!
      m.reactions = [{ emoji: r.emoji, count: 1, mine: true, by: [ME] }]
      return m
    })
    this.on("magpie.messages", "Messages.unreact", async (r) => {
      const m = this.all.find((x) => x.id === r.message)!
      m.reactions = []
      return m
    })
    this.on("magpie.messages", "Conversations.markRead", async (r) => {
      const c = this.convs.find((x) => x.id === r.conversation)!
      c.readSeq = Math.max(c.readSeq, r.seq)
      return c
    })
    this.on("magpie.users", "Users.me", async () => ({
      user: { id: "0190a1b2c3d47e5f8a6b00000000ada0" } as never,
      admin: true,
      personalSpace: SPACE,
    }))
  }
  override open(facet: string, method: string, input?: unknown, opts?: Parameters<FakeRpc["open"]>[3]): Call {
    if (method === "Blobs.put") {
      // A file kept as a blob: the bytes go in, its id comes back.
      this.calls.push({ facet, method, input })
      const id = `blob-${++this.puts}`
      const info = { id, name: (input as { name: string }).name, contentType: "image/png", size: 3 }
      return {
        result: async () => {
          await this.hold
          return info
        },
        sendBytes: async () => {},
        cancel() {},
      } as unknown as Call
    }
    if (method !== "Messages.watch") return super.open(facet, method, input, opts)
    this.calls.push({ facet, method, input })
    const f = new Feed(input as Feed["from"])
    this.feeds.push(f)
    return f
  }
  /** The conversation with `count` messages by someone else, the newest `count` seqs. */
  fill(c: Conversation, count: number) {
    for (let i = 1; i <= count; i++) this.all.push(msg(c, i, `message ${i}`))
    c.lastSeq = count
  }
  get feed() {
    return this.feeds[this.feeds.length - 1]!
  }
}

const live: (() => void)[] = []
afterEach(() => {
  for (const f of live.splice(0)) f()
})

function setup(fake = new MessagesRpc()) {
  const t = testUi()
  const caps = { get: (k: string) => (k === "sparrow.hub.user" ? { principal: ME } : undefined), on: () => () => {} }
  const ctx = { api: new Api(fake), ui: t.ui, ns: NS, caps: caps as never }
  const store = messagesStore(ctx, { retryMs: 5, refreshMs: 60_000 })
  live.push(() => {
    store.stop()
    t.dispose()
  })
  return { fake, ctx, store, ui: t.ui, toasts: t.toasts }
}

group("ordering and the watched set", () => {
  test("the latest message first, pinned conversations before them in the order pinned", () => {
    const a = conv("a", { lastMessageAt: new Date(t0.getTime() + 3000) })
    const b = conv("b", { lastMessageAt: new Date(t0.getTime() + 2000) })
    const c = conv("c", { lastMessageAt: new Date(t0.getTime() + 1000) })
    expect(ordered([c, a, b]).map((x) => x.name)).toEqual(["a", "b", "c"])
    expect(ordered([a, b, c], [c.id, b.id]).map((x) => x.name)).toEqual(["c", "b", "a"])
  })

  test("conversations in use first, then the latest, at most 50, archived ones never of their own accord", () => {
    const list = Array.from({ length: 60 }, (_, i) => conv(`c${i}`, { lastMessageAt: new Date(t0.getTime() + i * 1000) }))
    const old = list[0]!
    const archived = conv("old", { archived: true, lastMessageAt: new Date(t0.getTime() + 99_000) })
    const set = watchSet([...list, archived], [old.id])
    expect(set).toHaveLength(WATCH_MAX)
    expect(set[0]).toBe(old.id)
    expect(set).not.toContain(archived.id)
    expect(set).toContain(list[59]!.id)
    expect(watchSet(list, ["gone"])).not.toContain("gone")
  })

  test("a message replaces its older self, else joins in its place", () => {
    const c = conv("x")
    const a = msg(c, 1, "a")
    const b = msg(c, 3, "b")
    const mid = msg(c, 2, "mid")
    expect(upsertBySeq([a, b], mid).map((m) => m.seq)).toEqual([1, 2, 3])
    expect(upsertBySeq([a, b], { ...a, body: "edited" })[0]!.body).toBe("edited")
  })

  test("unread is the messages outside threads, or the mentions in threads when more", () => {
    expect(unreadOf({ unread: 3, mentions: 1 })).toBe(3)
    expect(unreadOf({ unread: 0, mentions: 1 })).toBe(1)
  })
})

group("the store", () => {
  test("reads the person's conversations and follows them with one watch from the versions it knows", async () => {
    const { fake, store } = setup()
    const a = conv("general", { version: 7 })
    const b = conv("random", { version: 9 })
    fake.convs = [a, b]
    store.ensure()
    await until(() => fake.feeds.length === 1, "the watch")
    expect(
      store
        .list()
        .map((c) => c.name)
        .sort(),
    ).toEqual(["general", "random"])
    expect(fake.feed.from).toEqual(
      expect.arrayContaining([
        { conversation: a.id, version: 7 },
        { conversation: b.id, version: 9 },
      ]),
    )
  })

  test("a message of someone else in a conversation that isn't open counts as unread, and a mention of the person as one", async () => {
    const { fake, store } = setup()
    const c = conv("general", { lastSeq: 4, readSeq: 4 })
    fake.convs = [c]
    store.ensure()
    await until(() => fake.feeds.length === 1, "the watch")
    await flush()
    fake.feed.push({ variant: "message", value: msg(c, 5, "hello") })
    await until(() => store.get(c.id)?.unread === 1, "the count")
    // A thread's message is no unread one, and the person's own never is.
    fake.feed.push({ variant: "message", value: msg(c, 6, "in a thread", { thread: uuid() }) })
    fake.feed.push({ variant: "message", value: msg(c, 7, "mine", { author: ME }) })
    await until(() => store.get(c.id)?.lastSeq === 7, "the last seq")
    expect(store.get(c.id)?.unread).toBe(1)
    expect(store.unread()).toBe(1)
    // The same message again (an edit, a reaction) counts nothing more.
    fake.feed.push({ variant: "message", value: msg(c, 5, "hello again", { id: store.get(c.id) ? uuid() : "" }) })
    await flush()
    expect(store.get(c.id)?.unread).toBe(1)
  })

  test("marking read moves the position at once, and keeps what threads hold unless it reaches the end", async () => {
    const { fake, store } = setup()
    const c = conv("general", { lastSeq: 9, readSeq: 2, unread: 5, mentions: 2 })
    fake.convs = [c]
    store.ensure()
    await until(() => store.loaded(), "the list")
    await store.markRead(c.id, 6, { topLevel: true })
    expect(store.get(c.id)).toMatchObject({ readSeq: 6, unread: 0, mentions: 2 })
    await store.markRead(c.id, 9)
    expect(store.get(c.id)).toMatchObject({ readSeq: 9, unread: 0, mentions: 0 })
    expect(fake.called("Conversations.markRead").map((x) => (x.input as { seq: number }).seq)).toEqual([6, 9])
    // It never moves back.
    await store.markRead(c.id, 3)
    expect(fake.called("Conversations.markRead")).toHaveLength(2)
  })

  test("a timeline reads the newest page, pages back, and takes live messages while it reaches the end", async () => {
    const { fake, store } = setup()
    const c = conv("general")
    fake.fill(c, 70)
    fake.convs = [c]
    const release = store.open(c.id)
    await until(() => store.timeline(c.id)?.loading === false, "the page")
    let tl = store.timeline(c.id)!
    expect(tl.messages).toHaveLength(PAGE)
    expect(tl.messages[0]!.seq).toBe(21)
    expect(tl.hasOlder).toBe(true)
    await store.loadOlder(c.id)
    tl = store.timeline(c.id)!
    expect(tl.messages).toHaveLength(70)
    expect(tl.hasOlder).toBe(false)
    await until(() => fake.feeds.length > 0, "the watch")
    fake.feed.push({ variant: "message", value: msg(c, 71, "new") })
    await until(() => store.timeline(c.id)!.messages.length === 71, "the live message")
    release()
  })

  test("around a seq it holds some before and after, and a live message waits for the jump to the latest", async () => {
    const { fake, store } = setup()
    const c = conv("general")
    fake.fill(c, 120)
    fake.convs = [c]
    store.open(c.id, 60)
    await until(() => store.timeline(c.id)?.loading === false, "the page")
    const tl = store.timeline(c.id)!
    expect(tl.messages.some((m) => m.seq === 60)).toBe(true)
    expect(tl.hasOlder).toBe(true)
    expect(tl.hasNewer).toBe(true)
    await until(() => fake.feeds.length > 0, "the watch")
    fake.feed.push({ variant: "message", value: msg(c, 121, "new") })
    await flush()
    expect(store.timeline(c.id)!.messages.some((m) => m.seq === 121)).toBe(false)
    expect(store.get(c.id)?.lastSeq).toBe(121)
    await store.loadLatest(c.id)
    expect(store.timeline(c.id)!.hasNewer).toBe(false)
  })

  test("a post shows at once, and an answer goes to its thread and the first message's count", async () => {
    const { fake, store } = setup()
    const c = conv("general")
    fake.convs = [c]
    const first = msg(c, 1, "question")
    fake.all.push(first)
    c.lastSeq = 1
    store.open(c.id)
    await until(() => store.timeline(c.id)?.loading === false, "the page")
    const release = store.openThread(first.id, c.id)
    await until(() => store.thread(first.id)?.loading === false, "the thread")
    const reply = await store.post(c.id, "an answer", { thread: first.id })
    expect(store.thread(first.id)!.replies.map((m) => m.id)).toEqual([reply.id])
    expect(store.timeline(c.id)!.messages.map((m) => m.id)).toEqual([first.id])
    // The first message with its new count, as the watch brings it.
    await until(() => fake.feeds.length > 0, "the watch")
    fake.feed.push({ variant: "message", value: { ...first, replies: 1, version: 9 } })
    await until(() => store.timeline(c.id)!.messages[0]!.replies === 1, "the count")
    expect(store.thread(first.id)!.root?.replies).toBe(1)
    release()
    expect(store.thread(first.id)).toBeUndefined()
  })

  test("reacting adds and takes away the person's reaction", async () => {
    const { fake, store } = setup()
    const c = conv("general")
    fake.convs = [c]
    fake.fill(c, 1)
    store.open(c.id)
    await until(() => store.timeline(c.id)?.loading === false, "the page")
    const m = store.timeline(c.id)!.messages[0]!
    await store.react(m.id, "🎉", true)
    expect(store.timeline(c.id)!.messages[0]!.reactions[0]).toMatchObject({ emoji: "🎉", mine: true })
    await store.react(m.id, "🎉", false)
    expect(store.timeline(c.id)!.messages[0]!.reactions).toEqual([])
  })

  test("a deleted message stays in its place, empty and marked, and a removed one goes", async () => {
    const { fake, store } = setup()
    const c = conv("general")
    fake.convs = [c]
    fake.fill(c, 2)
    fake.on("magpie.messages", "Messages.deleteMessage", async () => null as never)
    store.open(c.id)
    await until(() => store.timeline(c.id)?.loading === false, "the page")
    const [a, b] = store.timeline(c.id)!.messages
    await store.remove(a!)
    expect(store.timeline(c.id)!.messages[0]).toMatchObject({ id: a!.id, deleted: true, body: "" })
    await until(() => fake.feeds.length > 0, "the watch")
    fake.feed.push({ variant: "removed", value: b!.id })
    await until(() => store.timeline(c.id)!.messages.length === 1, "the removal")
  })

  test("the watch starts again from the versions seen when it ends", async () => {
    const { fake, store } = setup()
    const c = conv("general", { version: 3 })
    fake.convs = [c]
    store.ensure()
    await until(() => fake.feeds.length === 1, "the watch")
    fake.feed.push({ variant: "message", value: msg(c, 1, "hi", { version: 12 }) })
    await flush()
    fake.feed.end()
    await until(() => fake.feeds.length === 2, "the second watch")
    expect(fake.feed.from).toEqual([{ conversation: c.id, version: 12 }])
  })

  test("a conversation the watch drops is no longer live: out of the list, its timeline and its watch, the rest kept", async () => {
    const { fake, store } = setup()
    const a = conv("general")
    const b = conv("random")
    fake.fill(a, 3)
    fake.convs = [a, b]
    const release = store.open(a.id)
    await until(() => store.timeline(a.id)?.loading === false, "the timeline")
    await until(() => fake.feeds.length === 1, "the watch")
    fake.feed.push({ variant: "dropped", value: a.id })
    await until(() => store.get(a.id) === undefined, "the conversation gone")
    expect(store.list().map((c) => c.name)).toEqual(["random"])
    expect(store.timeline(a.id)).toBeUndefined()
    // The hub goes on with the one that is left: the watch is not opened again.
    await flush(40)
    expect(fake.feeds).toHaveLength(1)
    expect(store.error()).toBeUndefined()
    // A message of the one that is left still arrives.
    fake.feed.push({ variant: "message", value: msg(b, 1, "still here") })
    await until(() => store.get(b.id)!.lastSeq === 1, "the live message")
    release()
  })

  test("a watch that ends cleanly after every conversation was dropped is no error, and isn't opened again", async () => {
    const { fake, store } = setup()
    const a = conv("general")
    const b = conv("random")
    fake.convs = [a, b]
    store.ensure()
    await until(() => fake.feeds.length === 1, "the watch")
    const first = fake.feed
    first.push({ variant: "dropped", value: a.id })
    first.push({ variant: "dropped", value: b.id })
    first.finish()
    await until(() => store.list().length === 0, "both dropped")
    await flush(40)
    expect(store.error()).toBeUndefined()
    expect(fake.feeds).toHaveLength(1)
    expect(first.cancelled).toBe(true)
  })

  test("a conversation that was dropped is followed again once the hub lists it", async () => {
    const { fake, store } = setup()
    const a = conv("general")
    fake.convs = [a]
    store.ensure()
    await until(() => fake.feeds.length === 1, "the watch")
    fake.feed.push({ variant: "dropped", value: a.id })
    await until(() => store.list().length === 0, "dropped")
    await store.refresh()
    await until(() => store.list().length === 1, "listed again")
    await until(() => fake.feeds.length >= 2 && fake.feed.from.length === 1, "followed again")
    expect(fake.feed.from[0]!.conversation).toBe(a.id)
  })

  test("a conversation the list lacks is read from the hub, once", async () => {
    const { fake, store } = setup()
    const c = conv("hidden")
    fake.convs = []
    store.ensure()
    await until(() => store.loaded(), "the list")
    fake.convs = [c]
    expect((await store.fetch(c.id))?.name).toBe("hidden")
    expect(await store.fetch("0190a1b2-c3d4-7e5f-8a6b-ffffffffffff")).toBeUndefined()
  })

  test("pins keep their order, and mark conversations", async () => {
    const { store } = setup()
    store.pin("a", true)
    store.pin("b", true)
    store.pin("a", false)
    expect(store.pins()).toEqual(["b"])
    expect(store.isPinned("b")).toBe(true)
  })
})

group("a conversation as an item", () => {
  const name = (p: string) =>
    ({ [ME]: "Ada", [MO]: "Mo", "user:grace": "Grace", "user:ines": "Ines", "user:omar": "Omar" })[p] ?? p
  const ref = { kind: "k", id: "x" }

  test("a channel is its name with a hash; a direct one is the other person", () => {
    const ch = conversationItem(conv("general"), { name, me: ME, ref })
    expect(ch).toMatchObject({ label: "general", icon: "hash", pinned: false })
    const dm = conversationItem(conv("", { kind: "direct", members: [ME, MO], space: undefined }), { name, me: ME, ref })
    expect(dm.label).toBe("Mo")
    expect(dm.avatar).toEqual({ name: "Mo" })
    expect(titleOf(conv("", { kind: "direct", members: [ME] }), name, ME)).toBe("Ada (you)")
  })

  test("a group is its name, else the people in it, with the first three of them as its mark", () => {
    const g = conv("", { kind: "group", members: [ME, MO, "user:grace", "user:ines", "user:omar"], space: undefined })
    expect(titleOf(g, name, ME)).toBe("Mo, Grace, Ines +1")
    expect(conversationItem(g, { name, me: ME, ref }).people).toHaveLength(3)
    expect(titleOf({ ...g, name: "Launch crew" }, name, ME)).toBe("Launch crew")
  })

  test("the count shows only while above zero, with the unread folders matching it, and archived ones say so", () => {
    expect(conversationItem(conv("a"), { name, me: ME, ref }).unread).toBeUndefined()
    const it = conversationItem(conv("a", { unread: 2, archived: true, lastMessageAt: t0 }), { name, me: ME, ref, pinned: true })
    expect(it).toMatchObject({ unread: 2, archived: true, pinned: true })
    expect(it.fields?.unread).toBe(2)
  })
})

group("what a person writes", () => {
  test("a picked person is a link that mentions them, and reads back as a picked person", () => {
    const value = [
      { type: "text" as const, text: "Hi " },
      { type: "chip" as const, trigger: "@" as const, id: "user://0190aaaa", label: "Mo [QA]", kind: "person" as const },
      { type: "text" as const, text: ", look" },
    ]
    expect(markdownOf(value)).toBe("Hi [Mo QA](user://0190aaaa), look")
    expect(composerValue("Hi [Mo](user://0190aaaa), look")).toEqual([
      { type: "text", text: "Hi " },
      { type: "chip", trigger: "@", id: "user://0190aaaa", label: "Mo", kind: "person" },
      { type: "text", text: ", look" },
    ])
    expect(composerValue("no mention")).toEqual([{ type: "text", text: "no mention" }])
  })

  test("a message's id as a uuid, from its URI or itself", () => {
    expect(idOfUri("message://0190a1b2c3d47e5f8a6b000000000001")).toBe("0190a1b2-c3d4-7e5f-8a6b-000000000001")
    expect(idOfUri("0190a1b2-c3d4-7e5f-8a6b-000000000001")).toBe("0190a1b2-c3d4-7e5f-8a6b-000000000001")
    expect(MAX_ATTACHMENTS).toBe(10)
  })
})

group("the text of a message", () => {
  test("inline: code, bold, italic, links and bare addresses", () => {
    expect(parseInline("a `b` **c** *d* [e](user://01) https://x.test/y.")).toEqual([
      { t: "text", v: "a " },
      { t: "code", v: "b" },
      { t: "text", v: " " },
      { t: "strong", c: [{ t: "text", v: "c" }] },
      { t: "text", v: " " },
      { t: "em", c: [{ t: "text", v: "d" }] },
      { t: "text", v: " " },
      { t: "link", href: "user://01", c: [{ t: "text", v: "e" }] },
      { t: "text", v: " " },
      { t: "link", href: "https://x.test/y", c: [{ t: "text", v: "https://x.test/y" }] },
      { t: "text", v: "." },
    ])
  })

  test("blocks: fenced code, quotes, lists and paragraphs", () => {
    const b = parseBlocks("one\ntwo\n\n```ts\nlet x = 1\n```\n> quoted\n- a\n- b")
    expect(b.map((x) => x.t)).toEqual(["p", "code", "quote", "list"])
    expect(b[1]).toMatchObject({ v: "let x = 1", lang: "ts" })
    expect(b[3]).toMatchObject({ items: [[{ t: "text", v: "a" }], [{ t: "text", v: "b" }]] })
  })

  test("a mention is marked, a web link opens a new tab, and HTML is only text", () => {
    const el = document.createElement("div")
    document.body.appendChild(el)
    const r = createRoot(el)
    const open: string[] = []
    act(() =>
      r.render(
        createElement(MessageText, {
          text: "<img src=x onerror=boom> [Mo](user://0190aaaa) [site](https://x.test) [Fix](issue://ROOK-1)",
          links: {
            me: "user://0190aaaa",
            opens: () => true,
            open: (u) => {
              open.push(u)
              return true
            },
          },
        }),
      ),
    )
    live.push(() => {
      act(() => r.unmount())
      el.remove()
    })
    expect(el.querySelector("img")).toBeNull()
    expect(el.querySelector(".rk-mention")?.textContent).toBe("@Mo")
    expect(el.querySelector(".rk-mention")?.hasAttribute("data-me")).toBe(true)
    expect(el.querySelector("a")?.getAttribute("target")).toBe("_blank")
    act(() => (el.querySelector("button.rk-link") as HTMLButtonElement).click())
    expect(open).toEqual(["issue://ROOK-1"])
  })
})

group("a conversation's page and its places", () => {
  function place() {
    const s = setup()
    const p = messagesPlace(s.ctx, s.store, { thread: `${NS}.thread` })
    return { ...s, p }
  }

  test("a space's channels are its conversations, with what is unread; the person's own leave channels out", async () => {
    const { fake, ctx, store, p } = place()
    const space = { kind: kinds.space, id: SPACE }
    fake.convs = [
      conv("general", { unread: 2 }),
      conv("elsewhere", { space: "0190a1b2-c3d4-7e5f-8a6b-aaaaaaaaaaaa" }),
      conv("", { kind: "direct", members: [ME, MO], space: undefined, unread: 1 }),
    ]
    store.ensure()
    await until(() => store.loaded(), "the list")
    const View = collected(
      ctx,
      {
        items: p.spaceCollection.items,
        loading: p.spaceCollection.loading,
        error: p.spaceCollection.error,
        empty: p.spaceCollection.empty,
        filters: p.spaceCollection.filters,
        actions: p.spaceCollection.actions,
        layer: p.Layer,
      },
      "list",
      space,
    )
    const el = document.createElement("div")
    document.body.appendChild(el)
    const r = createRoot(el)
    act(() => r.render(createElement(View)))
    live.push(() => {
      act(() => r.unmount())
      el.remove()
    })
    await until(() => text(el).includes("general"), "the channel")
    expect(text(el)).not.toContain("elsewhere")
    expect(text(el)).not.toContain("Mo")
    expect(p.ownCollection.items().map((i) => i.label)).toEqual(["Mo"])
    expect(p.ownCollection.badge()).toBe(1)
  })

  test("the conversation page draws the messages with a mention marked, the unread line and the composer; links to threads show", async () => {
    const { fake, ctx, store, p } = place()
    const c = conv("general", { lastSeq: 3, readSeq: 1, unread: 2 })
    fake.convs = [c]
    fake.all = [
      msg(c, 1, "read one"),
      msg(c, 2, "ask [Ada](user://0190a1b2c3d47e5f8a6b00000000ada0)", {
        mentions: ["user://0190a1b2c3d47e5f8a6b00000000ada0"],
        replies: 2,
      }),
      msg(c, 3, "later", { reactions: [{ emoji: "👍", count: 1, mine: false, by: [MO] }] }),
    ]
    store.ensure()
    await until(() => store.loaded(), "the list")
    const el = document.createElement("div")
    document.body.appendChild(el)
    const r = createRoot(el)
    act(() => r.render(createElement(p.page.render, { target: { kind: kinds.conversation, id: c.id } })))
    live.push(() => {
      act(() => r.unmount())
      el.remove()
    })
    await until(() => text(el).includes("later"), "the messages")
    expect(el.querySelectorAll("[data-message]")).toHaveLength(3)
    expect(el.querySelector("[data-unread-line]")).not.toBeNull()
    expect(el.querySelector(".rk-mention")?.textContent).toBe("@Ada")
    expect(text(el)).toContain("2 replies")
    expect(el.querySelector('[data-reaction="👍"]')).not.toBeNull()
    expect(el.querySelector('[contenteditable], textarea, [role="textbox"]')).not.toBeNull()
    // Reading to the end moves the position.
    await until(() => store.get(c.id)?.readSeq === 3, "the read position")
    expect(store.unread()).toBe(0)
    expect(ctx.ns).toBe(NS)
  })

  /** The conversation page with its composer, and what a person does there: attach an image, type, send. */
  async function composing() {
    const { fake, store, p } = place()
    const c = conv("general")
    fake.convs = [c]
    store.ensure()
    await until(() => store.loaded(), "the list")
    const el = document.createElement("div")
    document.body.appendChild(el)
    const r = createRoot(el)
    act(() => r.render(createElement(p.page.render, { target: { kind: kinds.conversation, id: c.id } })))
    live.push(() => {
      act(() => r.unmount())
      el.remove()
    })
    await until(() => !!el.querySelector('[role="textbox"]'), "the composer")
    /** Chooses files in the picker (one image by default) and, unless told not to, waits for the first to show. */
    const attach = async (count = 1, wait = true) => {
      const input = el.querySelector<HTMLInputElement>('input[aria-label="Attach files"]')!
      Object.defineProperty(input, "files", {
        value: Array.from(
          { length: count },
          (_, i) => new File([new Uint8Array([1, 2, 3])], `pic${i}.png`, { type: "image/png" }),
        ),
        configurable: true,
      })
      act(() => {
        input.dispatchEvent(new Event("change", { bubbles: true }))
      })
      if (wait) await until(() => !!el.querySelector("[data-part=composer-attachments]"), "the attachment")
    }
    const type = (text: string) => {
      const box = el.querySelector<HTMLElement>('[role="textbox"]')!
      act(() => {
        box.focus()
        box.textContent = text
        box.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }))
      })
    }
    const sendButton = () => el.querySelector<HTMLButtonElement>("button[aria-label=Send]")!
    return { fake, el, attach, type, sendButton }
  }

  test("an image alone is a message: Send is enabled without text, and the image leaves the composer once sent", async () => {
    const { fake, el, attach, sendButton } = await composing()
    expect(sendButton().disabled).toBe(true)
    await attach()
    expect(sendButton().disabled).toBe(false)
    act(() => sendButton().click())
    await until(() => fake.posts.length === 1, "the post")
    expect(fake.posts[0]).toEqual({ body: "", attachments: ["blob-1"] })
    await until(() => !el.querySelector("[data-part=composer-attachments]"), "the attachment gone")
    expect(sendButton().disabled).toBe(true)
  })

  test("an image with a text goes together, and neither stays", async () => {
    const { fake, el, attach, sendButton } = await composing()
    await attach()
    const box = el.querySelector<HTMLElement>('[role="textbox"]')!
    act(() => {
      box.focus()
      box.textContent = "look at this"
      box.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: "look at this" }))
    })
    await until(() => !sendButton().disabled, "Send")
    act(() => sendButton().click())
    await until(() => fake.posts.length === 1, "the post")
    expect(fake.posts[0]).toEqual({ body: "look at this", attachments: ["blob-1"] })
    await until(() => !el.querySelector("[data-part=composer-attachments]"), "the attachment gone")
    await until(() => (box.textContent ?? "") === "", "the text gone")
  })

  test("a message sent while a file is still uploading carries it, and the composer is empty after", async () => {
    const { fake, el, attach, type, sendButton } = await composing()
    let release!: () => void
    fake.hold = new Promise<void>((r) => (release = r))
    await attach(1, false)
    type("here it comes")
    await until(() => !sendButton().disabled, "Send")
    act(() => sendButton().click())
    await new Promise((r) => setTimeout(r, 20))
    expect(fake.posts).toEqual([])
    await act(async () => release())
    await until(() => fake.posts.length === 1, "the post")
    expect(fake.posts[0]).toEqual({ body: "here it comes", attachments: ["blob-1"] })
    await until(() => !el.querySelector("[data-part=composer-attachments]"), "the attachment gone")
    await new Promise((r) => setTimeout(r, 20))
    expect(el.querySelector("[data-part=composer-attachments]")).toBeNull()
  })

  test("two quick choices of files stop at the limit", async () => {
    const { fake, el, attach } = await composing()
    await attach(MAX_ATTACHMENTS - 2, false)
    await attach(5, false)
    await until(() => fake.puts === MAX_ATTACHMENTS, "the uploads")
    await new Promise((r) => setTimeout(r, 30))
    expect(fake.puts).toBe(MAX_ATTACHMENTS)
    expect(el.querySelectorAll("[data-part=composer-attachments] [role=listitem]").length).toBe(MAX_ATTACHMENTS)
  })

  test("a preview is let go when its file is removed or sent", async () => {
    const revoked: string[] = []
    const real = URL.revokeObjectURL
    URL.revokeObjectURL = (u: string) => void revoked.push(u)
    try {
      const { fake, el, attach, sendButton } = await composing()
      await attach()
      const first = el.querySelector<HTMLImageElement>("[data-part=composer-attachments] img")!.src
      act(() => el.querySelector<HTMLButtonElement>("[data-part=composer-attachments] button")!.click())
      await until(() => !el.querySelector("[data-part=composer-attachments]"), "the attachment removed")
      expect(revoked).toContain(first)
      await attach()
      const second = el.querySelector<HTMLImageElement>("[data-part=composer-attachments] img")!.src
      act(() => sendButton().click())
      await until(() => fake.posts.length === 1, "the post")
      expect(revoked).toContain(second)
    } finally {
      URL.revokeObjectURL = real
    }
  })

  test("a file that finishes uploading after the composer is gone is not kept", async () => {
    const { fake, attach, el } = await composing()
    let release!: () => void
    fake.hold = new Promise<void>((r) => (release = r))
    await attach(1, false)
    const errors: unknown[] = []
    const log = console.error
    console.error = (...a: unknown[]) => void errors.push(a)
    try {
      for (const f of live.splice(0)) f()
      expect(el.isConnected).toBe(false)
      await act(async () => release())
      await new Promise((r) => setTimeout(r, 10))
    } finally {
      console.error = log
    }
    expect(errors).toEqual([])
  })

  test("clicking an image of a message opens it in the viewer", async () => {
    const { fake, store, p } = place()
    const c = conv("pics", { lastSeq: 1, readSeq: 1 })
    fake.convs = [c]
    fake.all = [msg(c, 1, "look", { attachments: [{ blob: "b1", name: "cat.png", contentType: "image/png", size: 3 }] })]
    fake.on("magpie.blobs", "Blobs.get", async () => ({ id: "b1", name: "cat.png", contentType: "image/png", size: 3 }) as never)
    fake.on("magpie.blobs", "Blobs.read", async () => new Uint8Array([1, 2, 3]) as never)
    store.ensure()
    await until(() => store.loaded(), "the list")
    const el = document.createElement("div")
    document.body.appendChild(el)
    const r = createRoot(el)
    act(() => r.render(createElement(p.page.render, { target: { kind: kinds.conversation, id: c.id } })))
    live.push(() => {
      act(() => r.unmount())
      el.remove()
    })
    await until(() => !!el.querySelector(".rk-chat__media img"), "the image")
    act(() => (el.querySelector(".rk-chat__media img")!.closest("button, [role=button]") as HTMLElement).click())
    await until(() => !!document.querySelector("[data-part=media-viewer]"), "the viewer")
  })

  test("an archived conversation is read only", async () => {
    const { fake, store, p } = place()
    const c = conv("old", { archived: true, lastSeq: 1, readSeq: 1 })
    fake.convs = [c]
    fake.all = [msg(c, 1, "the last word")]
    store.ensure()
    await until(() => store.loaded(), "the list")
    const el = document.createElement("div")
    document.body.appendChild(el)
    const r = createRoot(el)
    act(() => r.render(createElement(p.page.render, { target: { kind: kinds.conversation, id: c.id } })))
    live.push(() => {
      act(() => r.unmount())
      el.remove()
    })
    await until(() => text(el).includes("the last word"), "the messages")
    expect(text(el)).toContain("Archived")
    expect(el.querySelector('[contenteditable], textarea, [role="textbox"]')).toBeNull()
  })

  test("the page's actions are the conversation's menu, by what the person may do", async () => {
    const { fake, store, p } = place()
    const c = conv("general", { unread: 2, lastSeq: 2, level: "manage" })
    const view = conv("read only", { level: "view" })
    fake.convs = [c, view]
    store.ensure()
    await until(() => store.loaded(), "the list")
    const labels = (id: string) => p.page.actions({ kind: kinds.conversation, id }).map((m) => m.label)
    expect(labels(c.id)).toEqual(expect.arrayContaining(["Mark as read", "Rename", "Set topic", "Archive", "Delete"]))
    expect(labels(view.id)).toEqual([])
  })

  test("a notification about a message opens its conversation at the message, in its thread when it is in one", () => {
    const s = place()
    s.ctx.ui.node({ kind: "page", id: `${NS}.conversation.page`, for: kinds.conversation, label: "C", render: () => null })
    const data = {
      message: { variant: "text", value: "message://0190a1b2c3d47e5f8a6b000000000009" },
      thread: { variant: "text", value: "message://0190a1b2c3d47e5f8a6b000000000008" },
    } as never
    const t = linkTarget(s.ctx, "conversation://0190a1b2c3d47e5f8a6b000000000001", data)
    expect(t?.ref).toEqual({
      kind: kinds.conversation,
      id: "0190a1b2-c3d4-7e5f-8a6b-000000000001",
      params: { message: "0190a1b2-c3d4-7e5f-8a6b-000000000009", thread: "0190a1b2-c3d4-7e5f-8a6b-000000000008" },
    })
    expect(t?.noun).toBe("conversation")
    expect(linkTarget(s.ctx, "conversation://0190a1b2c3d47e5f8a6b000000000001")?.ref.params).toBeUndefined()
  })
})
