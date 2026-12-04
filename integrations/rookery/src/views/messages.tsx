// Messages: a space's channels under its project, and the person's direct and group conversations in a place of their
// own, each as a collection; a conversation's page is a timeline over a composer, with one level of threads in a side
// panel (a sheet on a phone), reactions, mentions, attachments and the person's read position.

import {
  Button,
  Callout,
  cell,
  Dialog,
  Empty,
  Form,
  type Item,
  type MenuItem,
  MessageList,
  type MessageListItem,
  type MessageReaction,
  type Query,
  type Ref,
  submenu,
  useCell,
  useVersion,
} from "@crow/kit"
import { ChatMedia, type ChatMediaItem, MediaViewer } from "@crow/ui/chat"
import { Composer, type ComposerAttachment, type ComposerItem, type ComposerSubmit, type ComposerValue } from "@crow/ui/composer"
import { useEffect, useMemo, useRef, useState } from "react"
import type { ChatMessage, Conversation, MessageAttachment } from "../api"
import { ago, atLeast } from "../format"
import { describe } from "../rpc"
import { type Ctx, drawnOnce, kinds, peopleOf } from "./common"
import { fileUrl, imageUrl } from "./images"
import { MessageText, type TextLinks } from "./message-text"
import { type MessagesStore, unreadOf } from "./messages-store"
import { linkTarget } from "./notify"
import { userUri } from "./people"

/** The most files a message carries. */
export const MAX_ATTACHMENTS = 10

/** A URI's id as a UUID: `message://0190…` (32 hex digits) or a UUID itself. */
export function idOfUri(s: string): string {
  const id = s.replace(/^[a-z]+:\/\//i, "")
  return /^[0-9a-f]{32}$/i.test(id)
    ? `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`.toLowerCase()
    : id
}

// ---------- what a conversation is called ----------

/** The others in a direct or group conversation. */
export const othersOf = (c: Pick<Conversation, "members">, me?: string) => c.members.filter((m) => m !== me)

/** A conversation's name: a channel's, a named group's, else the people in it. */
export function titleOf(c: Conversation, name: (principal: string) => string, me?: string): string {
  if (c.kind === "channel") return c.name
  if (c.name) return c.name
  const others = othersOf(c, me)
  if (!others.length) return `${name(me ?? c.createdBy)} (you)`
  const shown = others.slice(0, 3).map(name).join(", ")
  return others.length > 3 ? `${shown} +${others.length - 3}` : shown
}

/** A conversation as a list item. */
export function conversationItem(
  c: Conversation,
  o: { name: (principal: string) => string; me?: string; pinned?: boolean; menu?: MenuItem[]; ref: Ref },
): Item {
  const others = othersOf(c, o.me)
  const unread = unreadOf(c)
  return {
    id: c.id,
    label: titleOf(c, o.name, o.me),
    ...(c.kind === "channel" ? { icon: "hash" } : {}),
    ...(c.kind === "direct" ? { avatar: { name: o.name(others[0] ?? o.me ?? c.createdBy) } } : {}),
    ...(c.kind === "group" ? { people: others.slice(0, 3).map((p) => ({ name: o.name(p) })) } : {}),
    ...(c.lastMessageAt ? { meta: ago(c.lastMessageAt) } : {}),
    ...(unread > 0 ? { unread } : {}),
    pinned: !!o.pinned,
    archived: c.archived,
    ref: o.ref,
    ...(o.menu ? { menu: o.menu } : {}),
    fields: { kind: c.kind, unread, ...(c.space ? { space: c.space } : {}) },
  }
}

// ---------- what a person writes ----------

/** A composer's value as the Markdown the hub keeps: a picked person is a link to them, which mentions them. */
export function markdownOf(value: ComposerValue): string {
  return value
    .map((s) => (s.type === "text" ? s.text : `[${s.label.replace(/[[\]]/g, "")}](${s.id})`))
    .join("")
    .trim()
}

/** Markdown as a composer's value: a link to a person is a picked person again. */
export function composerValue(md: string): ComposerValue {
  const out: ComposerValue = []
  let at = 0
  for (const m of md.matchAll(/\[([^\]\n]+)\]\((user:\/\/[0-9a-f]+)\)/gi)) {
    const i = m.index ?? 0
    if (i > at) out.push({ type: "text", text: md.slice(at, i) })
    out.push({ type: "chip", trigger: "@", id: m[2]!, label: m[1]!, kind: "person" })
    at = i + m[0].length
  }
  if (at < md.length) out.push({ type: "text", text: md.slice(at) })
  return out
}

/** What a reaction says of who reacted, for a tooltip. */
const reactionsOf = (m: ChatMessage, name: (p: string) => string): MessageReaction[] =>
  m.reactions.map((r) => ({ emoji: r.emoji, count: r.count, mine: r.mine, by: r.by.map(name) }))

export function messagesPlace(ctx: Ctx, store: MessagesStore, ids: { thread: string }) {
  const k = kinds(ctx.ns)
  const name = peopleOf(ctx)
  const making = cell<{ what: "direct" | "group" | "channel" | "add"; space?: string; conversation?: string } | undefined>(
    undefined,
  )
  const fail = (title: string) => (e: unknown) => void ctx.ui.toast({ title, description: describe(e), tone: "danger" })
  const has = () => {
    const h = store.has()
    if (h) store.ensure()
    return h
  }
  const ref = (c: Conversation): Ref => ({ kind: k.conversation, id: c.id, label: titleOf(c, name, store.me()) })
  const open = (c: Conversation) => ctx.ui.nav.open(ref(c))
  const canUse = (c: Conversation) => c.level !== undefined && atLeast(c.level, "use")
  const canManage = (c: Conversation) => c.level !== undefined && atLeast(c.level, "manage")
  const writable = (c: Conversation) => !c.archived && canUse(c)

  const links = (): TextLinks => ({
    me: undefined,
    opens: (uri) => !!linkTarget(ctx, uri),
    open: (uri) => {
      const t = linkTarget(ctx, uri)
      if (t) ctx.ui.nav.open(t.ref)
      return !!t
    },
  })

  // ---------- a conversation's menu ----------

  const rename = async (c: Conversation) => {
    const next = await ctx.ui.prompt({
      title: c.kind === "channel" ? "Rename the channel" : "Name the group",
      field: { key: "name", kind: "text", title: "Name", required: true, default: c.name },
      confirm: "Save",
    })
    if (typeof next !== "string" || !next.trim() || next.trim() === c.name) return
    try {
      store.learn(await ctx.api.messages.update({ id: c.id, name: next.trim() }))
    } catch (e) {
      fail("It wasn't renamed")(e)
    }
  }
  const setTopic = async (c: Conversation) => {
    const next = await ctx.ui.prompt({
      title: "Set the topic",
      field: { key: "topic", kind: "text", title: "Topic", default: c.topic },
      confirm: "Save",
    })
    if (typeof next !== "string" || next === c.topic) return
    try {
      store.learn(await ctx.api.messages.update({ id: c.id, topic: next.trim() }))
    } catch (e) {
      fail("The topic wasn't saved")(e)
    }
  }
  const archive = async (c: Conversation, on: boolean) => {
    try {
      store.learn(await ctx.api.messages.update({ id: c.id, archived: on }))
    } catch (e) {
      fail(on ? "It wasn't archived" : "It wasn't brought back")(e)
    }
  }
  const leave = async (c: Conversation) => {
    const me = store.me()
    if (!me) return
    const ok = await ctx.ui.confirm({ title: `Leave ${titleOf(c, name, me)}?`, confirm: "Leave", danger: true })
    if (!ok) return
    try {
      await ctx.api.messages.removeMembers(c.id, [me])
      await store.refresh()
      ctx.ui.nav.refresh()
    } catch (e) {
      fail("You didn't leave")(e)
    }
  }
  const remove = async (c: Conversation) => {
    const ok = await ctx.ui.confirm({
      title: `Delete ${titleOf(c, name, store.me())}?`,
      body: "Its messages go with it.",
      confirm: "Delete",
      danger: true,
    })
    if (!ok) return
    try {
      await ctx.api.messages.remove(c.id)
      await store.refresh()
      ctx.ui.nav.refresh()
    } catch (e) {
      fail("It wasn't deleted")(e)
    }
  }

  /** What can be done with a conversation, wherever it is listed. */
  const conversationMenu = (c: Conversation): MenuItem[] => {
    const me = store.me()
    const out: MenuItem[] = []
    if (unreadOf(c) > 0 || c.readSeq < c.lastSeq)
      out.push({ label: "Mark as read", icon: "mail-open", run: () => void store.markRead(c.id, c.lastSeq) })
    if (c.kind === "channel" && canManage(c)) {
      out.push({ label: "Rename", icon: "pencil", run: () => void rename(c) })
      out.push({ label: "Set topic", icon: "message-square", run: () => void setTopic(c) })
    }
    if (c.kind === "group" && canUse(c)) {
      out.push({ label: "Rename", icon: "pencil", run: () => void rename(c) })
      out.push({ label: "Add people", icon: "user-plus", run: () => making.set({ what: "add", conversation: c.id }) })
    }
    if (c.kind !== "channel" && canUse(c) && !c.archived)
      out.push({ label: "Archive", icon: "archive", run: () => void archive(c, true) })
    if (c.kind === "channel" && canManage(c) && !c.archived)
      out.push({ label: "Archive", icon: "archive", run: () => void archive(c, true) })
    if (c.archived && (c.kind === "channel" ? canManage(c) : canUse(c)))
      out.push({ label: "Bring back", icon: "rotate-ccw", run: () => void archive(c, false) })
    if (c.kind === "group" && canUse(c)) out.push({ label: "Leave", icon: "log-out", run: () => void leave(c) })
    if ((c.kind === "channel" && canManage(c)) || (c.kind === "group" && c.createdBy === me))
      out.push({ label: "Delete", icon: "trash", danger: true, run: () => void remove(c) })
    return out
  }

  const itemOf = (c: Conversation): Item =>
    conversationItem(c, { name, me: store.me(), pinned: store.isPinned(c.id), menu: conversationMenu(c), ref: ref(c) })

  // ---------- the person's own: direct and group conversations ----------

  const FOLDERS = [
    { id: "all", label: "All" },
    { id: "unread", label: "Unread" },
    { id: "direct", label: "Direct" },
    { id: "group", label: "Groups" },
  ]

  const ownCollection = {
    has,
    items: (): Item[] =>
      store
        .list()
        .filter((c) => c.kind !== "channel")
        .map(itemOf),
    loading: () => has() && !store.loaded() && !store.error(),
    error: () =>
      store.error() && !store.loaded()
        ? { title: "Could not load your conversations", detail: store.error(), retry: () => void store.refresh() }
        : undefined,
    empty: () => ({ icon: "messages-square", title: "No conversations yet" }),
    filters: [
      ...FOLDERS.map((f) => ({
        kind: "folder" as const,
        id: f.id,
        label: f.label,
        ...(f.id === "unread" ? { match: (it: Item) => Number(it.fields?.unread) > 0 } : {}),
        ...(f.id === "direct" || f.id === "group" ? { match: (it: Item) => it.fields?.kind === f.id } : {}),
      })),
      { kind: "toggle" as const, id: "archived", label: "Archived", reveals: (it: Item) => !!it.archived },
    ],
    actions: (): MenuItem[] => [
      { label: "New message", icon: "plus", primary: true, run: () => making.set({ what: "direct" }) },
      { label: "New group", icon: "users", run: () => making.set({ what: "group" }) },
    ],
    ops: {
      pin: (item: Item, on: boolean) => store.pin(item.id, on),
    },
    badge: () => (has() ? store.unread((c) => c.kind !== "channel") : 0),
  }

  // ---------- a space's channels ----------

  const targets = new Map<string, Ref>()
  const levels = new Map<string, boolean>()
  const spaceUse = (id: string) => {
    if (!levels.has(id)) {
      levels.set(id, false)
      void ctx.api.spaces
        .get(id)
        .then((s) => {
          levels.set(id, atLeast(s.level, "use"))
          store.touch()
        })
        .catch(() => {})
    }
    return levels.get(id) === true
  }

  const spaceCollection = {
    has,
    items: (_q: Query, target?: Ref): Item[] => {
      if (!target) return []
      targets.set(target.id, target)
      return store
        .list()
        .filter((c) => c.kind === "channel" && c.space === target.id)
        .map(itemOf)
    },
    loading: () => has() && !store.loaded() && !store.error(),
    error: () =>
      store.error() && !store.loaded()
        ? { title: "Could not load the channels", detail: store.error(), retry: () => void store.refresh() }
        : undefined,
    empty: () => ({ icon: "hash", title: "No channels yet" }),
    filters: [
      { kind: "folder" as const, id: "all", label: "All" },
      { kind: "folder" as const, id: "unread", label: "Unread", match: (it: Item) => Number(it.fields?.unread) > 0 },
      { kind: "toggle" as const, id: "archived", label: "Archived", reveals: (it: Item) => !!it.archived },
    ],
    actions: (target?: Ref): MenuItem[] =>
      target && spaceUse(target.id)
        ? [{ label: "New channel", icon: "plus", primary: true, run: () => making.set({ what: "channel", space: target.id }) }]
        : [],
    ops: { pin: (item: Item, on: boolean) => store.pin(item.id, on) },
  }

  // ---------- the dialogs ----------

  function usePeopleOptions() {
    const [list, setList] = useState<{ value: string; label: string; id: string }[]>([])
    useEffect(() => {
      if (!ctx.api.has("rookery.users")) return
      let gone = false
      ctx.api.users
        .list(false)
        .then((us) => {
          if (!gone)
            setList(
              us
                .filter((u) => !u.disabled && u.principal !== store.me())
                .map((u) => ({ value: u.principal, label: u.name || u.handle || u.login || u.principal, id: u.id })),
            )
        })
        .catch(() => {})
      return () => {
        gone = true
      }
    }, [])
    return list
  }

  function Layer() {
    const at = useCell(making)
    const people = usePeopleOptions()
    const close = () => making.set(undefined)
    const opened = (c: Conversation) => {
      store.learn(c)
      close()
      open(c)
    }
    if (!at) return null
    if (at.what === "direct")
      return (
        <Dialog open onClose={close} title="New message">
          <Form
            fields={[
              {
                key: "person",
                kind: "enum",
                title: "To",
                required: true,
                options: people.map((p) => ({ value: p.value, label: p.label })),
              },
            ]}
            submit="Open"
            onSubmit={async (v) => opened(await ctx.api.messages.open([String(v.person)]))}
          />
        </Dialog>
      )
    if (at.what === "group")
      return (
        <Dialog open onClose={close} title="New group">
          <Form
            fields={[
              {
                key: "people",
                kind: "tags",
                title: "People",
                required: true,
                options: people.map((p) => ({ value: p.label, label: p.label })),
              },
              { key: "name", kind: "text", title: "Name" },
            ]}
            submit="Make it"
            onSubmit={async (v) => {
              const chosen = ((v.people as string[]) ?? []).map((l) => {
                const p = people.find((x) => x.label.toLowerCase() === l.trim().toLowerCase())
                if (!p) throw new Error(`No one is called ${l}`)
                return p.value
              })
              opened(await ctx.api.messages.open(chosen, typeof v.name === "string" && v.name.trim() ? v.name.trim() : undefined))
            }}
          />
        </Dialog>
      )
    if (at.what === "add")
      return (
        <Dialog open onClose={close} title="Add people">
          <Form
            fields={[
              {
                key: "people",
                kind: "tags",
                title: "People",
                required: true,
                options: people.map((p) => ({ value: p.label, label: p.label })),
              },
            ]}
            submit="Add"
            onSubmit={async (v) => {
              const chosen = ((v.people as string[]) ?? []).map((l) => {
                const p = people.find((x) => x.label.toLowerCase() === l.trim().toLowerCase())
                if (!p) throw new Error(`No one is called ${l}`)
                return p.value
              })
              store.learn(await ctx.api.messages.addMembers(at.conversation!, chosen))
              close()
            }}
          />
        </Dialog>
      )
    return (
      <Dialog open onClose={close} title="New channel">
        <Form
          fields={[
            { key: "name", kind: "text", title: "Name", required: true },
            { key: "topic", kind: "text", title: "Topic" },
          ]}
          submit="Make it"
          onSubmit={async (v) =>
            opened(
              await ctx.api.messages.createChannel({
                space: at.space!,
                name: String(v.name).trim(),
                ...(typeof v.topic === "string" && v.topic.trim() ? { topic: v.topic.trim() } : {}),
              }),
            )
          }
        />
      </Dialog>
    )
  }

  // ---------- attachments ----------

  function Attachments(p: { items: MessageAttachment[] }) {
    const [urls, setUrls] = useState<Record<string, string | undefined>>({})
    const [viewing, setViewing] = useState<number | null>(null)
    useEffect(() => {
      let gone = false
      for (const a of p.items) {
        if (urls[a.blob] !== undefined) continue
        const isMedia = /^(image|audio|video)\//i.test(a.contentType)
        if (!isMedia) continue
        void (a.contentType.startsWith("image/") ? imageUrl(ctx.api, a.blob) : fileUrl(ctx.api, a.blob)).then((u) => {
          if (!gone && u) setUrls((now) => ({ ...now, [a.blob]: u }))
        })
      }
      return () => {
        gone = true
      }
    }, [p.items, urls])
    const media: ChatMediaItem[] = p.items.map((a) => {
      const kind = a.contentType.startsWith("image/")
        ? "image"
        : a.contentType.startsWith("audio/")
          ? "audio"
          : a.contentType.startsWith("video/")
            ? "video"
            : "file"
      const src = urls[a.blob]
      return {
        kind,
        name: a.name,
        alt: a.name,
        size: a.size,
        type: a.contentType,
        ...(src ? { src } : {}),
        ...(kind !== "file" && !src ? { pending: true } : {}),
      }
    })
    const images = media.filter((m) => m.kind === "image" && m.src)
    return (
      <div className="rk-chat__media">
        <ChatMedia
          items={media}
          onOpen={(item) => {
            const a = p.items[media.indexOf(item)]
            if (!a) return
            void fileUrl(ctx.api, a.blob).then((u) => {
              if (!u) return
              const link = document.createElement("a")
              link.href = u
              link.download = a.name
              link.click()
            })
          }}
        />
        {viewing !== null ? (
          <MediaViewer open items={images} index={viewing} onClose={() => setViewing(null)} onIndexChange={setViewing} />
        ) : null}
      </div>
    )
  }

  // ---------- the composer ----------

  /** The people "@" offers: those who match what is typed. */
  async function mentionItems(query: string): Promise<ComposerItem[]> {
    if (!ctx.api.has("rookery.users")) return []
    try {
      const found = query.trim() ? await ctx.api.users.search(query.trim(), 8) : await ctx.api.users.list(false)
      return found
        .filter((u) => !u.disabled)
        .slice(0, 8)
        .map((u) => ({
          id: userUri(u.id),
          label: u.name || u.handle || u.login || "Someone",
          kind: "person" as const,
          ...(u.handle ? { description: `@${u.handle}` } : {}),
        }))
    } catch {
      return []
    }
  }

  function MessageComposer(p: { conv: Conversation; thread?: string; label: string }) {
    const [value, setValue] = useState<ComposerValue>([])
    const [files, setFiles] = useState<(ComposerAttachment & { blob: string })[]>([])
    const [people, setPeople] = useState<ComposerItem[]>([])
    const [busy, setBusy] = useState(false)
    const input = useRef<HTMLInputElement | null>(null)
    const asked = useRef(0)
    useEffect(() => {
      void mentionItems("").then(setPeople)
    }, [])

    const upload = async (list: File[]) => {
      for (const f of list.slice(0, MAX_ATTACHMENTS - files.length)) {
        try {
          const info = await ctx.api.blobs.put(
            f.name,
            f.type || "application/octet-stream",
            new Uint8Array(await f.arrayBuffer()),
          )
          const image = f.type.startsWith("image/")
          setFiles((now) => [
            ...now,
            {
              id: info.id,
              blob: info.id,
              name: f.name,
              kind: image ? "image" : "file",
              ...(image ? { preview: URL.createObjectURL(f) } : {}),
            },
          ])
        } catch (e) {
          fail(`${f.name} wasn't attached`)(e)
        }
      }
    }

    const send = async (s: ComposerSubmit) => {
      const body = markdownOf(s.value)
      if (busy || (!body && !files.length)) return
      setBusy(true)
      try {
        await store.post(p.conv.id, body, { thread: p.thread, attachments: files.map((f) => f.blob) })
        setValue([])
        setFiles([])
      } catch (e) {
        fail("The message wasn't sent")(e)
      } finally {
        setBusy(false)
      }
    }

    return (
      <div className="rk-chat__composer" data-busy={busy || undefined}>
        <Composer
          value={value}
          onValueChange={setValue}
          onSubmit={(s) => void send(s)}
          placeholder={p.label}
          mentions={people}
          onQuery={(q) => {
            if (!q || q.trigger !== "@") return
            const n = ++asked.current
            void mentionItems(q.query).then((items) => {
              if (n === asked.current) setPeople(items)
            })
          }}
          attachments={files}
          onAttach={files.length < MAX_ATTACHMENTS ? () => input.current?.click() : undefined}
          onRemoveAttachment={(id) => setFiles((now) => now.filter((f) => f.id !== id))}
          onAttachFiles={(list) => void upload(list)}
          disabled={busy}
        />
        <input
          ref={input}
          type="file"
          multiple
          hidden
          aria-label="Attach files"
          onChange={(e) => {
            void upload([...(e.target.files ?? [])])
            e.target.value = ""
          }}
        />
      </div>
    )
  }

  function EditComposer(p: { message: ChatMessage; done: () => void }) {
    const [value, setValue] = useState<ComposerValue>(() => composerValue(p.message.body))
    const [people, setPeople] = useState<ComposerItem[]>([])
    const save = async (s: ComposerSubmit) => {
      const body = markdownOf(s.value)
      if (!body) return
      try {
        if (body !== p.message.body) await store.edit(p.message.id, body)
        p.done()
      } catch (e) {
        fail("The change wasn't saved")(e)
      }
    }
    return (
      <div className="rk-chat__edit">
        <Composer
          value={value}
          onValueChange={setValue}
          onSubmit={(s) => void save(s)}
          placeholder="Edit the message"
          mentions={people}
          onQuery={(q) => {
            if (q?.trigger === "@") void mentionItems(q.query).then(setPeople)
          }}
        />
        <Button size="sm" onClick={p.done}>
          Cancel
        </Button>
      </div>
    )
  }

  // ---------- the messages as a list's items ----------

  /** The timeline's items for messages, with the menu of each. */
  function useItems(
    conv: Conversation | undefined,
    messages: readonly ChatMessage[],
    o: { thread?: boolean; open: (id: string) => void },
  ) {
    const [editing, setEditing] = useState<string | undefined>()
    const me = store.me()
    const myUri = useRef<string | undefined>(undefined)
    useEffect(() => {
      if (ctx.api.has("rookery.users"))
        void ctx.api.users
          .me()
          .then((m) => {
            myUri.current = userUri(m.user.id)
          })
          .catch(() => {})
    }, [])
    const text = useMemo(() => links(), [])
    const items: MessageListItem[] = messages.map((m) => {
      const mine = m.author === me
      const write = !!conv && writable(conv) && !m.deleted
      const menu: MenuItem[] = []
      if (write)
        menu.push(
          submenu(
            "React",
            ["👍", "❤️", "😄", "🎉", "🚀", "👀"].map((e) => ({
              label: e,
              checked: m.reactions.some((r) => r.emoji === e && r.mine),
              run: () =>
                void store
                  .react(m.id, e, !m.reactions.some((r) => r.emoji === e && r.mine))
                  .catch(fail("The reaction wasn't saved")),
            })),
            { icon: "smile-plus" },
          ),
        )
      if (write && !o.thread) menu.push({ label: "Reply in thread", icon: "messages-square", run: () => o.open(m.id) })
      if (write && mine) menu.push({ label: "Edit", icon: "pencil", run: () => setEditing(m.id) })
      if (!m.deleted)
        menu.push({ label: "Copy link", icon: "link", run: () => void navigator.clipboard?.writeText(m.uri).catch(() => {}) })
      if (!m.deleted && conv && (mine || canManage(conv)) && !conv.archived)
        menu.push({
          label: "Delete",
          icon: "trash",
          danger: true,
          run: async () => {
            const ok = await ctx.ui.confirm({
              title: "Delete this message?",
              body: "It is removed for everyone.",
              confirm: "Delete",
              danger: true,
            })
            if (ok) await store.remove(m).catch(fail("The message wasn't deleted"))
          },
        })
      return {
        id: m.id,
        author: { name: name(m.author), id: m.author },
        at: m.createdAt,
        body:
          editing === m.id ? (
            <EditComposer message={m} done={() => setEditing(undefined)} />
          ) : m.deleted ? (
            "This message was deleted"
          ) : (
            <MessageText text={m.body} links={{ ...text, me: myUri.current }} />
          ),
        ...(m.attachments.length && !m.deleted ? { media: <Attachments items={m.attachments} /> } : {}),
        reactions: m.deleted ? [] : reactionsOf(m, name),
        ...(!o.thread && m.replies > 0
          ? { replies: { count: m.replies, ...(m.lastReplyAt ? { last: m.lastReplyAt } : {}) } }
          : {}),
        edited: !!m.editedAt && !m.deleted,
        deleted: m.deleted,
        mentioned: !mine && !!myUri.current && m.mentions.includes(myUri.current),
        menu,
      }
    })
    return items
  }

  // ---------- a conversation's page ----------

  /** The ref of a thread, for its panel. */
  const threadRef = (conversation: string, root: string, focus?: string): Ref => ({
    kind: k.thread,
    id: root,
    label: "Thread",
    params: { conversation, ...(focus ? { focus } : {}) },
  })
  const openThread = (conversation: string, root: string, focus?: string) =>
    ctx.ui.nav.openPanel(ids.thread, threadRef(conversation, root, focus))

  function useVisible() {
    const [visible, setVisible] = useState(() => document.visibilityState === "visible")
    useEffect(() => {
      const on = () => setVisible(document.visibilityState === "visible")
      document.addEventListener("visibilitychange", on)
      window.addEventListener("focus", on)
      return () => {
        document.removeEventListener("visibilitychange", on)
        window.removeEventListener("focus", on)
      }
    }, [])
    return visible
  }

  function ConversationBody(p: { target: Ref }) {
    const id = p.target.id
    useVersion(store.hub)
    const wanted = p.target.params?.message ? idOfUri(p.target.params.message) : undefined
    const wantedThread = p.target.params?.thread ? idOfUri(p.target.params.thread) : undefined
    const [around, setAround] = useState<number | "wait" | undefined>(wanted && !wantedThread ? "wait" : undefined)
    const [focus, setFocus] = useState<string | undefined>(wanted && !wantedThread ? wanted : undefined)
    const [atEnd, setAtEnd] = useState(true)
    const [unreadFrom, setUnreadFrom] = useState<string | null | undefined>()
    const visible = useVisible()
    const conv = store.get(id)

    useEffect(() => {
      if (!conv) void store.fetch(id)
    }, [id, conv])

    // A link to a message: the thread it is in opens beside, else the timeline reads around it.
    useEffect(() => {
      if (!wanted) return
      if (wantedThread) {
        openThread(id, wantedThread, wanted)
        return
      }
      let gone = false
      void ctx.api.messages
        .message(wanted)
        .then((m) => {
          if (gone) return
          if (m.thread) {
            openThread(id, m.thread, m.id)
            setAround(undefined)
          } else setAround(m.seq)
        })
        .catch(() => !gone && setAround(undefined))
      return () => {
        gone = true
      }
    }, [id, wanted, wantedThread])

    useEffect(() => {
      if (around === "wait") return
      return store.open(id, around)
    }, [id, around])

    const tl = store.timeline(id)
    const me = store.me()
    // The line before what was unread when the conversation was opened stays while it is shown.
    useEffect(() => {
      if (unreadFrom !== undefined || !conv || !tl || tl.loading) return
      setUnreadFrom(tl.messages.find((m) => m.seq > conv.readSeq && m.author !== me)?.id ?? null)
    }, [unreadFrom, conv, tl, me])

    // Reading: the end of the timeline in view, in a window the person sees, moves the read position to it.
    const last = tl?.messages[tl.messages.length - 1]
    const lastSeq = last?.seq
    const readSeq = conv?.readSeq
    useEffect(() => {
      if (!atEnd || !visible || !tl || tl.loading || tl.hasNewer || lastSeq === undefined || readSeq === undefined) return
      if (lastSeq > readSeq) void store.markRead(id, lastSeq, { topLevel: true })
    }, [atEnd, visible, tl, lastSeq, readSeq, id])

    const items = useItems(conv, tl?.messages ?? [], { open: (m) => openThread(id, m) })

    if (!conv)
      return store.loaded() || store.error() ? (
        <Empty icon="messages-square" title="This conversation is gone" />
      ) : (
        <MessageList label="Messages" items={[]} loading />
      )

    return (
      <div className="rk-chat" data-archived={conv.archived || undefined}>
        <MessageList
          label={titleOf(conv, name, me)}
          items={items}
          loading={!tl || tl.loading}
          error={
            tl?.error
              ? { title: "Could not load the messages", detail: tl.error, retry: () => void store.loadLatest(id) }
              : undefined
          }
          unreadFrom={unreadFrom ?? undefined}
          focus={focus}
          hasOlder={tl?.hasOlder}
          loadingOlder={tl?.loadingOlder}
          onLoadOlder={() => void store.loadOlder(id)}
          hasNewer={tl?.hasNewer}
          onJumpToLatest={() => {
            setFocus(undefined)
            void store.loadLatest(id)
          }}
          onAtEnd={setAtEnd}
          onReact={(m, e) => {
            const x = tl?.messages.find((y) => y.id === m)
            if (x)
              void store.react(m, e, !x.reactions.some((r) => r.emoji === e && r.mine)).catch(fail("The reaction wasn't saved"))
          }}
          onOpenThread={(m) => openThread(id, m)}
          empty={<Empty icon={conv.kind === "channel" ? "hash" : "messages-square"} title="No messages yet" />}
        />
        {conv.archived ? (
          <Callout tone="info" title="Archived">
            Read only
          </Callout>
        ) : writable(conv) ? (
          <MessageComposer conv={conv} label={conv.kind === "channel" ? `Message #${conv.name}` : "Write a message"} />
        ) : null}
      </div>
    )
  }

  function ConversationView(p: { target: Ref }) {
    // A conversation is drawn afresh when another is shown or another message is linked to.
    return <ConversationBody key={`${p.target.id}:${p.target.params?.message ?? ""}`} target={p.target} />
  }

  /** What can be done in a conversation's page: the shell draws them. */
  const pageActions = (target?: Ref): MenuItem[] => {
    const c = target ? store.get(target.id) : undefined
    return c ? conversationMenu(c) : []
  }

  /** A link to a message: the conversation it is in, shown at it. */
  function MessageLink(p: { target: Ref }) {
    useEffect(() => {
      let gone = false
      void ctx.api.messages
        .message(idOfUri(p.target.id))
        .then((m) => {
          if (gone) return
          ctx.ui.nav.open(
            { kind: k.conversation, id: m.conversation, params: { message: m.id, ...(m.thread ? { thread: m.thread } : {}) } },
            { as: "replace" },
          )
        })
        .catch(fail("The message can't be opened"))
      return () => {
        gone = true
      }
    }, [p.target.id])
    return <MessageList label="Message" items={[]} loading />
  }

  // ---------- a thread ----------

  function ThreadView(p: { target?: Ref }) {
    const root = p.target?.id
    const conversation = p.target?.params?.conversation
    useVersion(store.hub)
    useEffect(() => (root && conversation ? store.openThread(root, conversation) : undefined), [root, conversation])
    const state = root ? store.thread(root) : undefined
    const conv = conversation ? store.get(conversation) : undefined
    const messages = useMemo(
      () => (state?.root ? [state.root, ...state.replies] : (state?.replies ?? [])),
      [state?.root, state?.replies],
    )
    const items = useItems(conv, messages, { thread: true, open: () => {} })
    const visible = useVisible()
    const last = state?.replies[state.replies.length - 1]
    useEffect(() => {
      if (conversation && last && visible && conv && last.seq > conv.readSeq) void store.markRead(conversation, last.seq)
    }, [conversation, last, visible, conv])
    if (!root || !conversation) return <Empty icon="messages-square" title="No thread" />
    return (
      <div className="rk-chat rk-chat--thread">
        <MessageList
          label="Thread"
          items={items}
          loading={!state || state.loading}
          error={state?.error && !state.replies.length ? { title: "Could not load the thread", detail: state.error } : undefined}
          focus={p.target?.params?.focus}
          hasOlder={state?.hasOlder}
          loadingOlder={state?.loadingOlder}
          onLoadOlder={() => void store.loadOlderReplies(root)}
          onReact={(m, e) => {
            const x = messages.find((y) => y.id === m)
            if (x)
              void store.react(m, e, !x.reactions.some((r) => r.emoji === e && r.mine)).catch(fail("The reaction wasn't saved"))
          }}
        />
        {conv && writable(conv) ? <MessageComposer conv={conv} thread={root} label="Reply" /> : null}
      </div>
    )
  }

  return {
    has,
    targets: () => targets.values(),
    ownCollection,
    spaceCollection,
    Layer: drawnOnce(Layer),
    page: { render: ConversationView, actions: pageActions },
    MessageLink,
    ThreadView,
    openThread,
  }
}
