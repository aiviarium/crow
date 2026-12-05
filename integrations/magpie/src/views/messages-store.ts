// The conversations the console follows. The person's list is read once and again when something may have changed (a
// notification, a reconnect, every half minute); one Messages.watch follows the conversations that are open and the
// most recent of the rest, and starts again from the versions seen when the set changes or the call ends. The unread
// counts of conversations that aren't open follow from the messages the watch brings, since a post doesn't change the
// conversation itself.

import type { ChatMessage, Conversation, ConversationEvent } from "@crow/console/api"
import type { Call } from "@crow/console/rpc"
import { describe } from "@crow/console/rpc"
import { cell, StoreHub } from "@crow/kit"
import type { Ctx } from "../ctx"
import { userUri } from "./people"

/** How long a watch that ended waits before it starts again, in ms. */
export const MESSAGES_RETRY_MS = 3000
/** How often the list is read again, in ms. */
export const MESSAGES_REFRESH_MS = 30_000
/** Messages in a page. */
export const PAGE = 50
/** The most conversations one watch follows. */
export const WATCH_MAX = 50

/** What a conversation's timeline holds of it: the messages outside threads, oldest first, and how they continue. */
export interface Timeline {
  messages: ChatMessage[]
  hasOlder: boolean
  /** Newer messages than the last held exist: live ones aren't added, and the jump to the latest reads them. */
  hasNewer: boolean
  loading: boolean
  loadingOlder: boolean
  error?: string
}

/** One thread: its first message and the answers held, oldest first. */
export interface ThreadState {
  conversation: string
  root?: ChatMessage
  replies: ChatMessage[]
  hasOlder: boolean
  loading: boolean
  loadingOlder: boolean
  error?: string
}

/** `list` with `m` put in its place by seq: replacing the message of its id, else added. */
export function upsertBySeq(list: readonly ChatMessage[], m: ChatMessage): ChatMessage[] {
  const at = list.findIndex((x) => x.id === m.id)
  if (at >= 0) {
    const out = [...list]
    out[at] = m
    return out
  }
  const out = [...list, m]
  return out.sort((a, b) => a.seq - b.seq)
}

/** How many a conversation counts as unread: the messages outside threads, or the mentions in threads if more. */
export const unreadOf = (c: Pick<Conversation, "unread" | "mentions">) => Math.max(c.unread, c.mentions)

/** The conversations, the latest message first, the pinned ones before the rest in the order pinned. */
export function ordered(list: readonly Conversation[], pins: readonly string[] = []): Conversation[] {
  const at = (c: Conversation) => (c.lastMessageAt ?? c.createdAt).getTime()
  const rank = (c: Conversation) => {
    const i = pins.indexOf(c.id)
    return i < 0 ? Number.POSITIVE_INFINITY : i
  }
  return [...list].sort((a, b) => rank(a) - rank(b) || at(b) - at(a))
}

/** The conversations a watch follows: the ones in use first, then the latest of the others, at most WATCH_MAX. */
export function watchSet(list: readonly Conversation[], inUse: readonly string[]): string[] {
  const known = new Set(list.map((c) => c.id))
  const out = inUse.filter((id) => known.has(id))
  for (const c of ordered(list)) {
    if (out.length >= WATCH_MAX) break
    if (!c.archived && !out.includes(c.id)) out.push(c.id)
  }
  return out.slice(0, WATCH_MAX)
}

const readJson = (key: string): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "[]")
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []
  } catch {
    return []
  }
}
const writeJson = (key: string, v: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(v))
  } catch {
    // The device keeps nothing; the pins are this session's.
  }
}

export const PINS_KEY = "messages.pins"

export function messagesStore(ctx: Ctx, o: { retryMs?: number; refreshMs?: number } = {}) {
  const hub = new StoreHub()
  const listeners = new Set<() => void>()
  const convs = new Map<string, Conversation>()
  const versions = new Map<string, number>()
  const timelines = new Map<string, Timeline>()
  const threads = new Map<string, ThreadState>()
  const holds = new Map<string, number>()
  // Conversations the hub's watch dropped: deleted, or no longer readable. They are not followed again until the hub
  // lists them or answers for them.
  const dropped = new Set<string>()
  let loaded = false
  let error: string | undefined
  let started = false
  let stopped = false
  let call: Call | undefined
  let watchKey = ""
  // The conversations the open watch follows: the hub takes one out of it when it drops it.
  let followed: string[] = []
  let retry: ReturnType<typeof setTimeout> | undefined
  let refreshTimer: ReturnType<typeof setInterval> | undefined
  let reading: Promise<void> | undefined
  let myUri: Promise<string | undefined> | undefined
  const has = () => ctx.api.has("magpie.messages")
  const changed = () => {
    hub.notify()
    for (const f of listeners) f()
  }
  const me = () => ctx.caps?.get<{ principal?: string }>("sparrow.hub.user")?.principal

  // Pinned conversations: in the person's settings on the hub where it keeps them for the client, else on this device.
  const pinKey = `crow.${ctx.ns}.${PINS_KEY}`
  const pins = cell<string[]>(readJson(pinKey))
  const prefs = () => ctx.caps?.get<import("@crow/kit").HubPrefs>("sparrow.hub.prefs")
  const readPins = async () => {
    const p = prefs()
    if (!p?.has(PINS_KEY)) return
    const v = await p.get(PINS_KEY).catch(() => undefined)
    if (Array.isArray(v)) {
      pins.set(v.filter((x): x is string => typeof x === "string"))
      changed()
    }
  }
  void readPins()
  const unwatchPrefs = ctx.caps?.on("sparrow.hub.prefs", () => void readPins())
  const setPins = (next: string[]) => {
    pins.set(next)
    writeJson(pinKey, next)
    const p = prefs()
    if (p?.has(PINS_KEY)) void p.set(PINS_KEY, next).catch(() => {})
    changed()
  }

  /** The person's user:// URI, to know which messages mention them. */
  const mine = () => {
    myUri ??= ctx.api.has("magpie.users")
      ? ctx.api.users.me().then(
          (u) => userUri(u.user.id),
          () => undefined,
        )
      : Promise.resolve(undefined)
    return myUri
  }
  let myUriNow: string | undefined
  void mine().then((u) => {
    myUriNow = u
  })

  const bump = (id: string, v: number) => {
    if (v > (versions.get(id) ?? 0)) versions.set(id, v)
  }

  // ---------- the list ----------

  const list = (): Conversation[] => ordered([...convs.values()], pins.peek())

  async function read() {
    if (!has()) return
    try {
      const got = await ctx.api.messages.conversations({ archived: true })
      const ids = new Set(got.map((c) => c.id))
      for (const id of [...convs.keys()]) if (!ids.has(id)) convs.delete(id)
      for (const c of got) {
        dropped.delete(c.id)
        // What the watch brought since the read began stays: a newer message than the read knew of.
        const was = convs.get(c.id)
        convs.set(c.id, was && was.lastSeq > c.lastSeq ? was : c)
        bump(c.id, c.version)
      }
      loaded = true
      error = undefined
    } catch (e) {
      error = describe(e)
    }
    changed()
    syncWatch()
  }

  /** Reads the list again; reads in flight are joined. */
  const refresh = () => {
    reading ??= read().finally(() => {
      reading = undefined
    })
    return reading
  }

  /** Starts following the person's conversations, once. */
  const ensure = () => {
    if (started || stopped || !has()) return
    started = true
    void refresh()
    refreshTimer = setInterval(() => void refresh(), o.refreshMs ?? MESSAGES_REFRESH_MS)
  }

  /** A conversation by id, read from the hub when the list has none such (a link to one the list lacks). */
  async function fetch(id: string): Promise<Conversation | undefined> {
    const was = convs.get(id)
    if (was) return was
    try {
      const c = await ctx.api.messages.conversation(id)
      dropped.delete(c.id)
      convs.set(c.id, c)
      bump(c.id, c.version)
      changed()
      syncWatch()
      return c
    } catch {
      return undefined
    }
  }

  // ---------- the watch ----------

  const inUse = () => {
    const ids = new Set<string>()
    for (const [id, n] of holds) if (n > 0) ids.add(id)
    for (const t of threads.values()) ids.add(t.conversation)
    return [...ids].filter((id) => !dropped.has(id))
  }

  /** Puts a message where it belongs: its timeline or its thread, and the conversation's count of what is unread. */
  function take(m: ChatMessage) {
    bump(m.conversation, m.version)
    if (m.thread) {
      const t = threads.get(m.thread)
      if (t) threads.set(m.thread, { ...t, replies: upsertBySeq(t.replies, m) })
    } else {
      const tl = timelines.get(m.conversation)
      const t = threads.get(m.id)
      if (t) threads.set(m.id, { ...t, root: m })
      if (tl) {
        const held = tl.messages.some((x) => x.id === m.id)
        const last = tl.messages[tl.messages.length - 1]
        const ahead = !last || m.seq > last.seq
        // A live message is added only while the timeline reaches its end; else the jump to the latest reads it.
        if (held || (!tl.hasNewer && ahead) || (!tl.hasNewer && !tl.hasOlder))
          timelines.set(m.conversation, { ...tl, messages: upsertBySeq(tl.messages, m) })
      }
    }
    const c = convs.get(m.conversation)
    if (c && m.seq > c.lastSeq) {
      const foreign = m.author !== me()
      const mentionsMe = !!myUriNow && m.mentions.includes(myUriNow)
      convs.set(c.id, {
        ...c,
        lastSeq: m.seq,
        lastMessageAt: m.createdAt,
        ...(foreign && !m.thread ? { unread: c.unread + 1 } : {}),
        ...(foreign && mentionsMe ? { mentions: c.mentions + 1 } : {}),
      })
    }
  }

  /** A conversation the watch dropped is gone from what is live: its list entry, its timeline, its threads. */
  function drop(id: string) {
    dropped.add(id)
    convs.delete(id)
    versions.delete(id)
    timelines.delete(id)
    for (const [root, t] of threads) if (t.conversation === id) threads.delete(root)
    // The hub went on with the rest, so the watch is not started again for them. With none left it ends, and that isn't
    // an error.
    followed = followed.filter((x) => x !== id)
    if (call && !followed.length) {
      call.cancel()
      call = undefined
      watchKey = ""
    } else if (call) watchKey = followed.join(",")
    syncWatch()
  }

  function apply(ev: ConversationEvent) {
    if (ev.variant === "conversation") {
      // A conversation the hub sends is followed, whatever it was before.
      dropped.delete(ev.value.id)
      convs.set(ev.value.id, ev.value)
      bump(ev.value.id, ev.value.version)
    } else if (ev.variant === "message") {
      take(ev.value)
    } else if (ev.variant === "dropped") {
      drop(ev.value)
    } else if (ev.variant === "removed") {
      for (const [id, tl] of timelines) {
        if (tl.messages.some((x) => x.id === ev.value))
          timelines.set(id, { ...tl, messages: tl.messages.filter((x) => x.id !== ev.value) })
      }
      for (const [id, t] of threads) {
        if (t.replies.some((x) => x.id === ev.value))
          threads.set(id, { ...t, replies: t.replies.filter((x) => x.id !== ev.value) })
      }
    }
    // A variant a newer hub has changes nothing here.
    changed()
  }

  /** Follows the conversations in use and the latest others; starts again when that set is another. */
  function syncWatch() {
    if (stopped || !has() || !loaded) return
    const ids = watchSet([...convs.values()], inUse())
    const key = ids.join(",")
    if (call && key === watchKey) return
    if (!ids.length) {
      call?.cancel()
      call = undefined
      watchKey = ""
      return
    }
    run(ids, key)
  }

  async function run(ids: string[], key: string) {
    if (retry) clearTimeout(retry)
    retry = undefined
    call?.cancel()
    watchKey = key
    followed = ids
    const c = ctx.api.messages.watch(ids.map((id) => ({ conversation: id, version: versions.get(id) ?? convs.get(id)?.version })))
    call = c
    try {
      for await (const ev of c as AsyncIterable<ConversationEvent>) apply(ev)
    } catch (e) {
      if (call === c) {
        error = describe(e)
        changed()
      }
    }
    if (call !== c) return
    call = undefined
    watchKey = ""
    if (!stopped) retry = setTimeout(() => syncWatch(), o.retryMs ?? MESSAGES_RETRY_MS)
  }

  // The watch starts again when the connection comes back, and the list is read again.
  const off = ctx.api.rpc.onChange(() => {
    if (!started) return
    call?.cancel()
    call = undefined
    watchKey = ""
    void refresh()
  })

  // ---------- timelines ----------

  const blank = (): Timeline => ({ messages: [], hasOlder: false, hasNewer: false, loading: true, loadingOlder: false })

  const setTimeline = (id: string, f: (t: Timeline) => Timeline) => {
    timelines.set(id, f(timelines.get(id) ?? blank()))
    changed()
  }

  /** Reads the newest page of a conversation's messages. */
  async function loadLatest(id: string) {
    setTimeline(id, (t) => ({ ...t, loading: !t.messages.length, error: undefined }))
    try {
      const page = await ctx.api.messages.page({ conversation: id, limit: PAGE })
      bump(id, page.version)
      setTimeline(id, () => ({ ...blank(), messages: page.messages, hasOlder: page.more, loading: false }))
    } catch (e) {
      setTimeline(id, (t) => ({ ...t, loading: false, error: describe(e) }))
    }
  }

  /** Reads the messages around a seq: some before it, it and those after. */
  async function loadAround(id: string, seq: number) {
    setTimeline(id, (t) => ({ ...t, loading: !t.messages.length, error: undefined }))
    try {
      const half = Math.floor(PAGE / 2)
      const [older, newer] = await Promise.all([
        ctx.api.messages.page({ conversation: id, before: seq + 1, limit: half }),
        ctx.api.messages.page({ conversation: id, after: seq, limit: PAGE - half }),
      ])
      bump(id, Math.max(older.version, newer.version))
      setTimeline(id, () => ({
        ...blank(),
        messages: [...older.messages, ...newer.messages],
        hasOlder: older.more,
        hasNewer: newer.more,
        loading: false,
      }))
    } catch (e) {
      setTimeline(id, (t) => ({ ...t, loading: false, error: describe(e) }))
    }
  }

  async function loadOlder(id: string) {
    const t = timelines.get(id)
    const first = t?.messages[0]
    if (!t || !first || !t.hasOlder || t.loadingOlder) return
    setTimeline(id, (x) => ({ ...x, loadingOlder: true }))
    try {
      const page = await ctx.api.messages.page({ conversation: id, before: first.seq, limit: PAGE })
      setTimeline(id, (x) => ({
        ...x,
        messages: [...page.messages.filter((m) => !x.messages.some((y) => y.id === m.id)), ...x.messages],
        hasOlder: page.more,
        loadingOlder: false,
      }))
    } catch (e) {
      setTimeline(id, (x) => ({ ...x, loadingOlder: false, error: describe(e) }))
    }
  }

  /**
   * Holds a conversation open: its timeline is read (around `seq` when one is given) and followed live until the hold
   * is released.
   */
  function open(id: string, seq?: number): () => void {
    ensure()
    holds.set(id, (holds.get(id) ?? 0) + 1)
    void fetch(id).then(() => syncWatch())
    if (seq !== undefined) void loadAround(id, seq)
    else void loadLatest(id)
    syncWatch()
    let released = false
    return () => {
      if (released) return
      released = true
      const n = (holds.get(id) ?? 1) - 1
      if (n <= 0) holds.delete(id)
      else holds.set(id, n)
      syncWatch()
    }
  }

  // ---------- threads ----------

  async function loadThread(root: string, conversation: string) {
    const was = threads.get(root)
    threads.set(root, { conversation, replies: [], hasOlder: false, loadingOlder: false, ...was, loading: !was?.replies.length })
    changed()
    syncWatch()
    try {
      const [page, first] = await Promise.all([
        ctx.api.messages.page({ conversation, thread: root, limit: PAGE }),
        ctx.api.messages.message(root),
      ])
      bump(conversation, page.version)
      threads.set(root, {
        conversation,
        root: first,
        replies: page.messages,
        hasOlder: page.more,
        loading: false,
        loadingOlder: false,
      })
    } catch (e) {
      threads.set(root, { ...(threads.get(root) as ThreadState), loading: false, error: describe(e) })
    }
    changed()
  }

  async function loadOlderReplies(root: string) {
    const t = threads.get(root)
    const first = t?.replies[0]
    if (!t || !first || !t.hasOlder || t.loadingOlder) return
    threads.set(root, { ...t, loadingOlder: true })
    changed()
    try {
      const page = await ctx.api.messages.page({ conversation: t.conversation, thread: root, before: first.seq, limit: PAGE })
      const now = threads.get(root) ?? t
      threads.set(root, { ...now, replies: [...page.messages, ...now.replies], hasOlder: page.more, loadingOlder: false })
    } catch (e) {
      threads.set(root, { ...(threads.get(root) ?? t), loadingOlder: false, error: describe(e) })
    }
    changed()
  }

  /** Holds a thread open: read, then followed with its conversation, until released. */
  function openThread(root: string, conversation: string): () => void {
    ensure()
    holds.set(conversation, (holds.get(conversation) ?? 0) + 1)
    void loadThread(root, conversation)
    let released = false
    return () => {
      if (released) return
      released = true
      const n = (holds.get(conversation) ?? 1) - 1
      if (n <= 0) holds.delete(conversation)
      else holds.set(conversation, n)
      threads.delete(root)
      syncWatch()
    }
  }

  // ---------- what a person does ----------

  /** The hub's answer to a change of a message, shown. */
  const taken = (m: ChatMessage) => {
    take(m)
    changed()
    return m
  }

  const post = async (conversation: string, body: string, o: { thread?: string; attachments?: string[] } = {}) =>
    taken(
      await ctx.api.messages.post({
        conversation,
        body,
        ...(o.thread ? { thread: o.thread } : {}),
        ...(o.attachments?.length ? { attachments: o.attachments } : {}),
      }),
    )
  const edit = async (id: string, body: string) => taken(await ctx.api.messages.edit(id, body))
  const react = async (id: string, emoji: string, on: boolean) =>
    taken(await (on ? ctx.api.messages.react(id, emoji) : ctx.api.messages.unreact(id, emoji)))

  /** Deletes a message: it stays in its place, empty and marked, as the hub keeps it. */
  async function remove(m: ChatMessage) {
    await ctx.api.messages.delete(m.id)
    taken({ ...m, body: "", attachments: [], reactions: [], mentions: [], deleted: true })
  }

  /** Records how far the person has read, shown at once; the conversation is read again if the hub refuses. */
  async function markRead(id: string, seq: number, o: { topLevel?: boolean } = {}) {
    const c = convs.get(id)
    if (!c || seq <= c.readSeq) return
    const all = seq >= c.lastSeq
    // The end of the timeline read clears what is unread outside threads; what threads hold stays until they are read.
    convs.set(id, { ...c, readSeq: seq, ...(all || o.topLevel ? { unread: 0 } : {}), ...(all ? { mentions: 0 } : {}) })
    changed()
    try {
      await ctx.api.messages.markRead(id, seq)
    } catch {
      convs.delete(id)
      await fetch(id)
      changed()
    }
  }

  /** Puts a conversation the hub answered with into the list. */
  const learn = (c: Conversation) => {
    dropped.delete(c.id)
    convs.set(c.id, c)
    bump(c.id, c.version)
    changed()
    syncWatch()
    return c
  }

  return {
    has,
    hub,
    ensure,
    refresh,
    fetch,
    learn,
    list,
    get: (id: string) => convs.get(id),
    /** Tells what draws from the store that something outside it changed. */
    touch: changed,
    loaded: () => loaded,
    error: () => error,
    me,
    timeline: (id: string) => timelines.get(id),
    thread: (root: string) => threads.get(root),
    open,
    openThread,
    loadLatest,
    loadAround,
    loadOlder,
    loadOlderReplies,
    post,
    edit,
    react,
    remove,
    markRead,
    pins: () => pins.get(),
    isPinned: (id: string) => pins.peek().includes(id),
    pin: (id: string, on: boolean) =>
      setPins(on ? [...pins.peek().filter((x) => x !== id), id] : pins.peek().filter((x) => x !== id)),
    reorderPins: (ids: string[]) => setPins(ids),
    /** The unread count of the conversations that match. */
    unread: (match: (c: Conversation) => boolean = () => true) =>
      [...convs.values()].filter((c) => !c.archived && match(c)).reduce((n, c) => n + unreadOf(c), 0),
    onChange(f: () => void) {
      listeners.add(f)
      return () => listeners.delete(f)
    },
    stop() {
      stopped = true
      off()
      unwatchPrefs?.()
      if (retry) clearTimeout(retry)
      if (refreshTimer) clearInterval(refreshTimer)
      call?.cancel()
      call = undefined
    },
  }
}

export type MessagesStore = ReturnType<typeof messagesStore>
