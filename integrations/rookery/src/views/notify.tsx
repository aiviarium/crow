// Notifications: the person's inbox on rookery.notify, new ones as they come (a toast, and the system's notification
// where they asked for it), answering those that ask something, and the kinds they muted.

import {
  Badge,
  Button,
  Checkbox,
  cell,
  Empty,
  type Item,
  type MenuItem,
  type Ref,
  SettingRow,
  StoreHub,
  Switch,
  useCell,
  useVersion,
} from "@crow/kit"
import { useEffect } from "react"
import type { Notification as Note, NotifyPreference } from "../api"
import { ago, principalLabel } from "../format"
import type { Call } from "../rpc"
import { describe } from "../rpc"
import { fromValueMap, type Value } from "../value"
import { type Ctx, kinds, Page, Section } from "./common"

/** How many notifications the inbox reads at a time. */
export const NOTIFY_PAGE = 50
/** How long the watch waits before it starts again after it ended or failed. */
export const NOTIFY_RETRY_MS = 3_000

/** A kind as part of an element's id. */
const domId = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-")

/**
 * The person's notifications: the newest page of the inbox and the count of unread ones, kept up to date by one
 * Notify.watch, which starts again when it ends or fails; and the kinds they muted.
 */
export function notifyStore(ctx: Ctx, o: { retryMs?: number } = {}) {
  const hub = new StoreHub()
  let list: Note[] = []
  let unread = 0
  let next: Uint8Array | undefined
  let loaded = false
  let loading = false
  let error: string | undefined
  const prefs = new Map<string, NotifyPreference>()
  const fresh = new Set<(n: Note) => void>()
  const listeners = new Set<() => void>()
  const has = () => ctx.api.has("rookery.notify")
  const changed = () => {
    hub.notify()
    for (const f of listeners) f()
  }

  /** Reads the newest page again, keeping what the watch brought that the page doesn't have yet. */
  async function load() {
    if (!has()) return
    loading = !loaded
    changed()
    try {
      const page = await ctx.api.notify.list({ limit: NOTIFY_PAGE })
      const got = new Set(page.notifications.map((n) => n.id))
      const newest = page.notifications[0]?.createdAt.getTime() ?? 0
      const kept = list.filter((n) => !got.has(n.id) && n.createdAt.getTime() > newest)
      list = [...kept, ...page.notifications.map(readable)]
      unread = page.unread + kept.filter((n) => !n.readAt).length
      next = page.next
      loaded = true
      error = undefined
    } catch (e) {
      error = describe(e)
    }
    loading = false
    changed()
  }

  /** Reads the next page of older ones. */
  async function more() {
    if (!next) return
    const page = await ctx.api.notify.list({ limit: NOTIFY_PAGE, after: next })
    const got = new Set(list.map((n) => n.id))
    list = [...list, ...page.notifications.filter((n) => !got.has(n.id)).map(readable)]
    next = page.next
    changed()
  }

  async function loadPrefs() {
    if (!has()) return
    try {
      const ps = await ctx.api.notify.preferences()
      prefs.clear()
      for (const p of ps) prefs.set(p.kind, p)
      changed()
    } catch {
      // The settings page says so when it is opened; the inbox works without them.
    }
  }

  /** A notification the watch brought, or an answer changed. */
  const take = (note: Note, isNew: boolean) => {
    const n = readable(note)
    const at = list.findIndex((x) => x.id === n.id)
    const was = at >= 0 ? list[at] : undefined
    if (was) list = list.map((x) => (x.id === n.id ? n : x))
    else list = [n, ...list]
    unread = Math.max(0, unread + (n.readAt ? 0 : 1) - (was && !was.readAt ? 1 : 0))
    changed()
    if (isNew && !was) for (const f of fresh) f(n)
  }

  let call: Call | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  const watch = async () => {
    if (call || stopped || !has()) return
    const c = ctx.api.notify.watch()
    call = c
    // What came while the watch was down is in the inbox's first page.
    void load()
    try {
      for await (const n of c as AsyncIterable<Note>) take(n, true)
    } catch {
      // It starts again below; the inbox keeps what it has.
    }
    if (call !== c) return
    call = undefined
    if (!stopped) retry = setTimeout(() => void watch(), o.retryMs ?? NOTIFY_RETRY_MS)
  }
  const start = () => {
    void loadPrefs()
    void watch()
  }
  const off = ctx.api.rpc.onChange(start)
  start()

  /** Marks these read at once, and on the hub; reads the inbox again when the hub refuses. */
  async function markRead(ids: string[]) {
    const now = new Date()
    const todo = new Set(ids.filter((id) => list.some((n) => n.id === id && !n.readAt)))
    if (!todo.size) return
    list = list.map((n) => (todo.has(n.id) ? { ...n, readAt: now } : n))
    unread = Math.max(0, unread - todo.size)
    changed()
    try {
      await ctx.api.notify.markRead([...todo])
    } catch (e) {
      void load()
      throw e
    }
  }

  async function markAllRead() {
    const now = new Date()
    list = list.map((n) => (n.readAt ? n : { ...n, readAt: now }))
    unread = 0
    changed()
    try {
      await ctx.api.notify.markRead([])
    } catch (e) {
      void load()
      throw e
    }
  }

  async function answer(n: Note, action: string) {
    const got = await ctx.api.notify.answer(n.id, action)
    // Answering reads it.
    take(got.readAt ? got : { ...got, readAt: new Date() }, false)
    if (!got.readAt) void ctx.api.notify.markRead([n.id]).catch(() => {})
  }

  async function setPreference(kind: string, change: { muted?: boolean; native?: boolean }) {
    const was = prefs.get(kind) ?? { kind, muted: false, native: false }
    const p = { ...was, ...change }
    prefs.set(kind, p)
    changed()
    try {
      await ctx.api.notify.setPreference(p)
    } catch (e) {
      prefs.set(kind, was)
      changed()
      throw e
    }
  }

  return {
    has,
    hub,
    list: () => list,
    get: (id: string) => list.find((n) => n.id === id),
    unread: () => unread,
    loaded: () => loaded,
    loading: () => loading,
    error: () => error,
    hasMore: () => !!next,
    load,
    more,
    markRead,
    markAllRead,
    answer,
    preference: (kind: string): NotifyPreference => prefs.get(kind) ?? { kind, muted: false, native: false },
    setPreference,
    /** The kinds the person has had or set: theirs to mute. */
    kinds: () => [...new Set([...prefs.keys(), ...list.map((n) => n.kind)])].sort(),
    /** Calls `f` with each new notification as it comes. */
    onNew(f: (n: Note) => void) {
      fresh.add(f)
      return () => fresh.delete(f)
    },
    /** Calls `f` after each change, for the inbox's collection and badge. */
    onChange(f: () => void) {
      listeners.add(f)
      return () => listeners.delete(f)
    },
    stop() {
      stopped = true
      off()
      if (retry) clearTimeout(retry)
      call?.cancel()
      call = undefined
    },
  }
}

export type NotifyStore = ReturnType<typeof notifyStore>

/** "notes.mention" → "Notes · mention", "rookery.job_failed" → "Rookery · job failed". */
export function kindLabel(kind: string): string {
  const [head = "", ...rest] = kind.split(".")
  const words = (s: string) => s.replace(/[_-]+/g, " ").trim()
  const first = words(head)
  const name = first ? first[0]!.toUpperCase() + first.slice(1) : kind
  return rest.length ? `${name} · ${words(rest.join(" "))}` : name
}

/** The message a conversation's notification is about, and the thread it is in, as a ref's params. */
function messageParams(data: Record<string, Value>): Record<string, string> | undefined {
  const plain = fromValueMap(data)
  const id = (v: unknown) => (typeof v === "string" ? asId(v.replace(/^[a-z]+:\/\//i, "")) : undefined)
  const message = id(plain.message)
  const thread = id(plain.thread)
  return message ? { message, ...(thread ? { thread } : {}) } : undefined
}

/**
 * A notification's body as plain text. A message's mention arrives as the Markdown it was written in, so a link to a
 * person reads as @name and any other link as its text.
 */
export function plainBody(body: string): string {
  return body.replace(/\[([^\]]*)\]\(([^)\s]*)\)/g, (_, text: string, href: string) =>
    /^user:\/\//i.test(href) ? `@${text.replace(/^@/, "")}` : text || href,
  )
}

const readable = (n: Note): Note => (n.body ? { ...n, body: plainBody(n.body) } : n)

/** The things a link can name, by its scheme, and the kind of the console's page for each. */
const LINKED: Record<string, { kind: (k: ReturnType<typeof kinds>) => string; icon: string; noun: string }> = {
  host: { kind: (k) => k.host, icon: "server", noun: "host" },
  machine: { kind: (k) => k.machine, icon: "monitor", noun: "machine" },
  space: { kind: (k) => k.space, icon: "folder-kanban", noun: "project" },
  job: { kind: (k) => k.job, icon: "zap", noun: "job" },
  service: { kind: (k) => k.service, icon: "boxes", noun: "service" },
  plugin: { kind: (k) => k.plugin, icon: "puzzle", noun: "plugin" },
  document: { kind: (k) => k.document, icon: "file-text", noun: "page" },
  issue: { kind: (k) => k.issue, icon: "ticket", noun: "issue" },
  conversation: { kind: (k) => k.conversation, icon: "messages-square", noun: "conversation" },
  message: { kind: (k) => k.message, icon: "message-square", noun: "message" },
  repository: { kind: (k) => k.repository, icon: "layers", noun: "repository" },
  change: { kind: (k) => k.change, icon: "git-pull-request", noun: "change request" },
}

/** 32 hex digits as a UUID, as the console's refs name things; anything else as it is. */
const asId = (s: string) =>
  /^[0-9a-f]{32}$/i.test(s)
    ? `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`.toLowerCase()
    : s

/**
 * What a notification's link opens in the console, when there is a page for it. A link to a conversation opens at the
 * message the notification's data names, in its thread when it is in one.
 */
export function linkTarget(
  ctx: Ctx,
  uri: string | undefined,
  data?: Record<string, Value>,
): { ref: Ref; icon: string; noun: string } | undefined {
  const m = uri ? /^([a-z][a-z0-9.+-]*):\/\/(.+)$/i.exec(uri) : null
  if (!m) return undefined
  const how = LINKED[m[1]!.toLowerCase()]
  if (!how) return undefined
  const kind = how.kind(kinds(ctx.ns))
  const paged = ctx.ui.registry.nodes.list().some((n) => n.kind === "page" && (n as { for?: string }).for === kind)
  if (!paged) return undefined
  const about = m[1]!.toLowerCase() === "conversation" && data ? messageParams(data) : undefined
  const id = asId(m[2]!)
  // A tab is named by its ref's label, and the page isn't known yet: a thing's kind reads better than its uuid.
  const label = /^[0-9a-f]{8}-[0-9a-f]{4}-/.test(id) ? how.noun[0]!.toUpperCase() + how.noun.slice(1) : undefined
  return { ref: { kind, id, ...(label ? { label } : {}), ...(about ? { params: about } : {}) }, icon: how.icon, noun: how.noun }
}

/** The inbox, a notification's page, its settings, and the toasts for new ones. */
export function notifyPlace(ctx: Ctx, store: NotifyStore, inbox: string) {
  const k = kinds(ctx.ns)
  const ref = (n: Note): Ref => ({ kind: k.notification, id: n.id, label: n.title })
  const fail = (title: string) => (e: unknown) => void ctx.ui.toast({ title, description: describe(e), tone: "danger" })

  const openLink = (n: Note) => {
    const t = linkTarget(ctx, n.link, n.data)
    if (!t) return
    void store.markRead([n.id]).catch(() => {})
    try {
      ctx.ui.nav.open(t.ref)
    } catch {
      // Nothing is shown yet (a toast's button at start): open it from the inbox.
      ctx.ui.nav.open(t.ref, { from: inbox })
    }
  }
  const answer = (n: Note, action: string) => void store.answer(n, action).catch(fail("The answer wasn't sent"))
  const mute = (n: Note) =>
    void store
      .setPreference(n.kind, { muted: true })
      .then(() =>
        ctx.ui.toast({
          title: `${kindLabel(n.kind)} muted`,
          action: { label: "Undo", run: () => void store.setPreference(n.kind, { muted: false }) },
        }),
      )
      .catch(fail("It wasn't muted"))

  /** What can be done with a notification, wherever it is listed. */
  const menuOf = (n: Note): MenuItem[] => {
    const t = linkTarget(ctx, n.link, n.data)
    return [
      ...(t ? [{ label: `Open the ${t.noun}`, icon: "external", run: () => openLink(n) }] : []),
      ...(!n.answer ? n.actions.map((a) => ({ label: a.label, group: "answer", run: () => answer(n, a.id) })) : []),
      ...(!n.readAt
        ? [
            {
              label: "Mark read",
              icon: "check",
              group: "read",
              run: () => void store.markRead([n.id]).catch(fail("It wasn't marked read")),
            },
          ]
        : []),
      { label: `Mute ${kindLabel(n.kind)}`, icon: "bell", group: "mute", run: () => mute(n) },
    ]
  }

  const itemOf = (n: Note): Item => {
    const from = principalLabel(n.from)
    const person = n.from.startsWith("user:")
    return {
      id: n.id,
      label: n.title,
      ...(n.body ? { description: n.body } : {}),
      ...(person ? { avatar: { name: from } } : { icon: linkTarget(ctx, n.link, n.data)?.icon ?? "bell" }),
      meta: ago(n.createdAt),
      unread: !n.readAt,
      ...(n.actions.length && !n.answer ? { badges: [{ label: "Asks you", tone: "info" as const }] } : {}),
      ref: ref(n),
      menu: menuOf(n),
      fields: { kind: n.kind, from, read: !!n.readAt, created: n.createdAt.getTime() },
    }
  }

  /** The inbox as a collection: the newest first, its unread ones marked, and a count of them on its icon. */
  const collection = {
    has: store.has,
    items: () => store.list().map(itemOf),
    filters: [
      { kind: "folder" as const, id: "all", label: "All" },
      { kind: "folder" as const, id: "unread", label: "Unread", match: (it: Item) => !!it.unread },
      { kind: "folder" as const, id: "asks", label: "Asks you", match: (it: Item) => !!it.badges?.length },
    ],
    actions: () => [
      ...(store.unread() > 0
        ? [
            {
              label: "Mark all read",
              icon: "circle-check",
              primary: true,
              run: () => void store.markAllRead().catch(fail("They weren't marked read")),
            },
          ]
        : []),
      ...(store.hasMore()
        ? [{ label: "Load older", icon: "archive", run: () => void store.more().catch(fail("Couldn't load older ones")) }]
        : []),
    ],
    loading: () => store.loading(),
    error: () => {
      const e = store.error()
      return e ? { title: "Could not load your notifications", detail: e, retry: () => void store.load() } : undefined
    },
    badge: () => store.unread() || undefined,
  }

  /** A notification's own page: what it says, its answers, and what it is about. Opening it reads it. */
  function NotificationView(p: { target: Ref }) {
    useVersion(store.hub)
    const n = store.get(p.target.id)
    const unreadId = n && !n.readAt ? n.id : undefined
    useEffect(() => {
      if (unreadId) void store.markRead([unreadId]).catch(() => {})
    }, [unreadId])
    if (!n) return <Empty icon="bell" title="Not in your inbox" />
    const t = linkTarget(ctx, n.link, n.data)
    const chosen = n.answer ? n.actions.find((a) => a.id === n.answer) : undefined
    return (
      <Page label={n.title}>
        <div className="rk-note">
          <div className="rk-note__from">
            <span>{principalLabel(n.from)}</span>
            <span>{ago(n.createdAt)}</span>
            <Badge>{kindLabel(n.kind)}</Badge>
          </div>
          {n.body ? <p className="rk-note__body">{n.body}</p> : null}
          {n.actions.length ? (
            <div className="rk-note__answers" role="group" aria-label="Answers">
              {n.answer ? (
                <Badge tone="ok">Answered: {chosen?.label ?? n.answer}</Badge>
              ) : (
                n.actions.map((a, i) => (
                  <Button key={a.id} variant={i === 0 ? "primary" : "default"} onClick={() => answer(n, a.id)}>
                    {a.label}
                  </Button>
                ))
              )}
            </div>
          ) : null}
          {t ? (
            <div>
              <Button icon={t.icon} onClick={() => openLink(n)}>
                Open the {t.noun}
              </Button>
            </div>
          ) : null}
        </div>
      </Page>
    )
  }

  /** The kinds the person has had, each to mute, and to have on the system's notifications as well. */
  function NotifySettings() {
    useVersion(store.hub)
    const native = useCell(permission)
    const list = store.kinds()
    if (!list.length) return <Empty icon="bell" title="No notifications yet" />
    return (
      <Page label="Notifications">
        <Section title="Kinds">
          {list.map((kind) => {
            const pref = store.preference(kind)
            const id = `rk-notify-${domId(kind)}`
            return (
              <SettingRow key={kind} for={id} label={kindLabel(kind)} meta={<span className="sp-mono">{kind}</span>} stack>
                <Switch
                  id={id}
                  checked={!pref.muted}
                  onChange={(on) => void store.setPreference(kind, { muted: !on }).catch(fail("The setting wasn't saved"))}
                  label="Show"
                />
                {native !== "unsupported" ? (
                  <Checkbox
                    checked={pref.native}
                    disabled={pref.muted || native === "denied"}
                    onChange={(on) =>
                      void allowSystem(on)
                        .then(async (ok) => {
                          if (ok) await store.setPreference(kind, { native: on })
                        })
                        .catch(fail("The setting wasn't saved"))
                    }
                    label={
                      native === "denied" ? "System notifications are blocked for this site" : "Also as a system notification"
                    }
                  />
                ) : null}
              </SettingRow>
            )
          })}
        </Section>
      </Page>
    )
  }

  // New ones as they come: a toast while the console is in front, the system's notification where asked for and it isn't.
  const stopToasts = store.onNew((n) => {
    if (systemNotify(n, store.preference(n.kind), () => openLink(n))) return
    const t = linkTarget(ctx, n.link, n.data)
    const first = !n.answer && n.actions.length === 1 ? n.actions[0] : undefined
    ctx.ui.toast({
      title: n.title,
      ...(n.body ? { description: n.body } : {}),
      ...(first
        ? { action: { label: first.label, run: () => answer(n, first.id) } }
        : n.actions.length
          ? { action: { label: "Answer", run: () => ctx.ui.nav.open(ref(n), { from: inbox }) } }
          : t
            ? { action: { label: "Open", run: () => openLink(n) } }
            : {}),
    })
  })

  return {
    collection,
    menuOf,
    itemOf,
    openLink,
    View: NotificationView,
    Settings: NotifySettings,
    /** A notification's page actions: open what it is about, mute its kind. */
    actions: (target?: Ref): MenuItem[] => {
      const n = target ? store.get(target.id) : undefined
      return n ? menuOf(n).filter((m) => m.group !== "answer") : []
    },
    stop: stopToasts,
  }
}

/** Whether this browser may show the system's notifications: asked once, then what the person said. */
type Permission = "unsupported" | "default" | "granted" | "denied"
const permissionNow = (): Permission =>
  typeof Notification === "undefined" ? "unsupported" : (Notification.permission as Permission)
const permission = cell<Permission>(permissionNow())

/** Asks for the system's notifications when turning them on; false when the person said no. */
async function allowSystem(on: boolean): Promise<boolean> {
  if (!on || typeof Notification === "undefined") return true
  if (Notification.permission === "granted") return true
  const got = (await Notification.requestPermission()) as Permission
  permission.set(got)
  return got === "granted"
}

/** Shows a notification on the system when its kind asks for it and the console isn't in front; true when it did. */
function systemNotify(n: Note, pref: NotifyPreference, open: () => void): boolean {
  if (!pref.native || typeof Notification === "undefined" || Notification.permission !== "granted") return false
  if (typeof document !== "undefined" && document.visibilityState === "visible") return false
  const sys = new Notification(n.title, { ...(n.body ? { body: n.body } : {}), tag: n.id })
  sys.onclick = () => {
    window.focus()
    open()
    sys.close()
  }
  return true
}
