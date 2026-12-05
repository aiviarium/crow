// A session's chat: its conversation as it streams in, and the composer under it.

import type { ConfigureInput, ContextRef, Delivery, Provider, Session } from "@aiviarium/parrot-api"
import {
  Badge,
  Callout,
  createWidgetBoard,
  Empty,
  Icon,
  keepWidgetLayout,
  LoadState,
  type MenuItem,
  PageHead,
  type Ref,
  root,
  Segmented,
  Split,
  State,
  usePhone,
  useVersion,
  WidgetBoard,
  type WidgetBoardState,
  WidgetZone,
} from "@crow/kit"
import { Composer, ComposerChoice, type ComposerItem, type ComposerOption, ComposerOptions, type ComposerSubmit } from "@crow/ui"
import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from "react"
import { chosenBy } from "../accounts"
import {
  type Attached,
  attachmentChip,
  attachmentInputs,
  contextOf,
  mentionItems,
  mentionsOf,
  promptOf,
  splitQuery,
  takes,
  withinLimit,
} from "../composer"
import { Conversation, isQueued } from "../conversation"
import { busy, stateMark } from "../format"
import type { HostAccess } from "../host"
import { describe } from "../hub"
import { sessionLabel, sessionOf } from "../names"
import { can, effortsFor } from "../providers"
import { Rate } from "../rate"
import { type ChatContext, chatArea, foldSide, widgetIds } from "../widgets"
import { Queue, type QueueActions } from "./queue"
import { Requests } from "./requests"
import { attempt, type SessionsCtx, sessionActions } from "./sessions"
import type { AgentsCtx } from "./start"
import { TerminalPane } from "./terminal"
import { Transcript } from "./transcript"

/** How close to the end, in pixels, still counts as reading the end: new text keeps it in view. */
const FOLLOW_SLACK = 32

/** The conversation of one session, watched while the view is drawn and started again when the hub comes back. */
export function useConversation(ctx: SessionsCtx, facet: string, id: string): Conversation {
  // One per drawn view: a view of another session is keyed apart, so it never changes under it.
  const [conv] = useState(() => new Conversation(ctx.hub.client(facet), id))
  useEffect(() => {
    conv.start()
    const off = ctx.hub.onChange(() => conv.retry())
    return () => {
      off()
      conv.stop()
    }
  }, [conv, ctx.hub])
  useVersion(conv)
  return conv
}

/**
 * Keeps the end of what scrolls in view while the person reads the end: as text streams in, and when something above
 * grows. Scrolling up lets go; scrolling back to the end follows again.
 */
function useFollowEnd(scroller: RefObject<HTMLElement | null>, content: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = scroller.current
    const inner = content.current
    if (!el || !inner) return
    let following = true
    const onScroll = () => {
      following = el.scrollHeight - el.scrollTop - el.clientHeight <= FOLLOW_SLACK
    }
    el.addEventListener("scroll", onScroll, { passive: true })
    el.scrollTop = el.scrollHeight
    const ro =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(() => {
            if (following) el.scrollTop = el.scrollHeight
          })
    ro?.observe(inner)
    return () => {
      el.removeEventListener("scroll", onScroll)
      ro?.disconnect()
    }
  }, [scroller, content])
}

/** Where the session works: the folder's branch as its host's provider says now, else the one it started on. */
function Where(p: {
  session: Session
  machine: string
  branch?: string
  changes?: number
  /** The session's agent and whose account it runs on. */
  agent?: { label: string; account?: string }
  /** Who chose that an unattended session runs on a subscription. */
  chosenBy?: string
}): ReactNode {
  const w = p.session.workspace
  const branch = p.branch ?? w.branch
  return (
    <span className="pa-where">
      {branch ? (
        <span className="pa-where__part" data-where="branch" data-tip={w.worktree ? `Worktree of ${w.root ?? w.path}` : "Branch"}>
          <Icon name="git-branch" size="sm" />
          {branch}
          {p.changes ? <span className="pa-where__changes">{p.changes} changed</span> : null}
          {w.worktree ? <Badge>worktree</Badge> : null}
        </span>
      ) : null}
      <span className="pa-where__part" data-tip={w.path}>
        <Icon name="nodes" size="sm" />
        {p.machine}
      </span>
      {p.agent ? (
        <span className="pa-where__part" data-where="agent" data-tip={p.agent.account ? `Runs on ${p.agent.account}` : undefined}>
          <Icon name="bot" size="sm" />
          {p.agent.account ? `${p.agent.label} · ${p.agent.account}` : p.agent.label}
        </span>
      ) : null}
      {p.session.unattended ? <Badge>Unattended</Badge> : null}
      {p.chosenBy !== undefined ? (
        <span className="pa-where__part" data-where="chosen" data-tip="No one watches it, and it runs on a subscription">
          On a subscription chosen by {p.chosenBy}
        </span>
      ) : null}
    </span>
  )
}

/**
 * What a prompt written while a turn runs does, as the agent offers it. Steering comes first where it can. Until the
 * agent is known there is no choice, and the service does what it does by default.
 */
export function deliveries(p: Provider | undefined): ComposerOption[] {
  if (!p) return []
  const out: ComposerOption[] = []
  if (can(p, "steer")) out.push({ id: "steer", label: "Steer", description: "Send it into the turn that runs now" })
  out.push({ id: "queue", label: "Queue", description: "Send it when the turn ends" })
  if (can(p, "interrupt")) out.push({ id: "interrupt", label: "Interrupt", description: "Stop the turn and send it now" })
  return out
}

/** The agent's commands and skills, for the composer's `/` menu; a prompt that starts with /name runs one. */
export function commandItems(p: Provider | undefined): ComposerItem[] {
  return (p?.commands ?? []).map((c) => ({
    id: c.name,
    label: c.name,
    description: [c.description, c.argumentHint].filter(Boolean).join(" ") || undefined,
    group: c.kind === "skill" ? "Skills" : "Commands",
    icon: c.kind === "skill" ? "sparkles" : "terminal",
  }))
}

const options = (list: readonly { id: string; label: string; description?: string }[]): ComposerOption[] =>
  list.map((c) => ({ id: c.id, label: c.label, description: c.description }))

/** The session's model, effort and mode, in the composer's bottom row; each change goes to Sessions.configure. */
function Settings(p: { ctx: AgentsCtx; session: Session; provider: Provider; conv: Conversation }): ReactNode {
  const { session, provider } = p
  const efforts = effortsFor(provider, session.model)
  const change = (what: string, live: "liveModel" | "liveEffort" | "liveMode", c: Omit<ConfigureInput, "session">) =>
    void attempt(p.ctx, `Changing the ${what}`, async () => {
      await p.conv.configure(c)
      // Without the live feature, a change waits for the CLI to start again.
      if (!can(provider, live) && session.live)
        p.ctx.ui.toast({ title: `The new ${what} applies when the agent starts again`, tone: "info" })
    })
  return (
    <ComposerOptions
      settings={[
        ...(provider.models.length > 1
          ? [
              {
                label: "Model",
                options: options(provider.models),
                value: session.model ?? provider.defaultModel,
                onChange: (model: string) => change("model", "liveModel", { model }),
              },
            ]
          : []),
        ...(efforts.length > 1
          ? [
              {
                label: "Effort",
                options: options(efforts),
                value: session.effort ?? provider.defaultEffort,
                onChange: (effort: string) => change("effort", "liveEffort", { effort }),
              },
            ]
          : []),
        ...(provider.modes.length > 1
          ? [
              {
                label: "Mode",
                options: options(provider.modes),
                value: session.mode ?? provider.defaultMode,
                onChange: (mode: string) => change("mode", "liveMode", { mode }),
              },
            ]
          : []),
      ]}
    />
  )
}

/** The chat of the session `target` points at. */
export function ChatView(p: { ctx: AgentsCtx; target: Ref }): ReactNode {
  const { ctx } = p
  const at = sessionOf(ctx.ns, p.target)
  if (!at) return <Empty title="No such session" icon="message-square" />
  return <Chat key={`${at.id}@${at.facet}`} ctx={ctx} facet={at.facet} id={at.id} />
}

/** What the device remembers of the chat's layout choices; a browser may refuse storage. */
const deviceStore = {
  get(k: string): string | null {
    try {
      return typeof localStorage === "undefined" ? null : localStorage.getItem(k)
    } catch {
      return null
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v)
    } catch {
      // Only a convenience.
    }
  },
}

export const TERMINAL_KEY = "parrot.agents.terminal"

/**
 * The layout a chat starts from until the person arranges it: the numbers beside it. The queue is in the panel over the
 * composer, so its widget isn't here; it is offered by Add, and a layout that has it keeps it.
 */
export function initialLayout(ns: string) {
  const id = widgetIds(ns)
  return [
    { id: id.context, zone: "side" },
    { id: id.checkout, zone: "side" },
    { id: id.usage, zone: "side" },
    { id: id.rate, zone: "side" },
  ]
}

/** One board per drawn chat: the area, the person's layout of it kept on the device and on the hub, and what it reads. */
function useChatBoard(ctx: AgentsCtx, context: () => ChatContext | undefined): WidgetBoardState<ChatContext> {
  // The context reads the latest render through a ref, so the board is made once per chat.
  // biome-ignore lint/correctness/useExhaustiveDependencies: made once per chat
  const made = useMemo(() => {
    const store = keepWidgetLayout({ key: `${ctx.ns}.chat`, prefsKey: "chat", device: deviceStore })
    const board = createWidgetBoard<ChatContext>({
      area: chatArea(ctx.ns),
      widgets: () => root.contributions.widgets.list(),
      initial: initialLayout(ctx.ns),
      context,
      store,
      hideEmpty: true,
      fit: foldSide,
    })
    return { board, store }
  }, [ctx.ns])
  useEffect(() => {
    made.store.use(ctx.prefs())
    return ctx.hub.onChange(() => made.store.use(ctx.prefs()))
  }, [made, ctx])
  useEffect(
    () => () => {
      made.board.dispose()
      made.store.dispose()
    },
    [made],
  )
  useVersion(made.board)
  return made.board
}

/** The board's actions as a head's: Edit widgets, or Reset and Done while editing. */
const boardActions = (board: WidgetBoardState<ChatContext>): MenuItem[] =>
  board.actions().map((a) => ({ label: a.label, icon: a.icon, primary: a.primary, run: a.run }))

/** The folders the composer's `@` menu listed, by path. */
type Listing = Map<string, ComposerItem[]>

function Chat(p: { ctx: AgentsCtx; facet: string; id: string }): ReactNode {
  const { ctx, facet, id } = p
  useVersion(ctx.directory)
  useVersion(ctx.providers)
  useVersion(ctx.checkouts)
  const phone = usePhone()
  const conv = useConversation(ctx, facet, id)
  const [delivery, setDelivery] = useState<Delivery>()
  // What the queue's rows do, kept as they are between renders: each tells the person when it fails.
  const queueActions = useMemo<QueueActions>(
    () => ({
      edit: (item, text) => attempt(ctx, "Editing the message", () => conv.edit(item, text), facet),
      move: (item, before) => attempt(ctx, "Moving the message", () => conv.move(item, before), facet),
      promote: (item) => attempt(ctx, "Sending the message", () => conv.promote(item), facet),
      remove: (item) => attempt(ctx, "Taking it out of the queue", () => conv.unqueue(item), facet),
      resume: () => attempt(ctx, "Resuming the queue", () => conv.resume(), facet),
    }),
    [ctx, conv, facet],
  )
  const listed = ctx.directory.find(facet, id)
  const session = conv.session ?? listed?.session
  const machine = listed?.machine.label ?? ctx.directory.machines().find((m) => m.facet === facet)?.label ?? facet
  const scroller = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  useFollowEnd(scroller, content)

  const access = useMemo(() => ctx.hub.host(facet), [ctx.hub, facet])
  const top = session?.workspace.root
  const checkout = ctx.checkouts.of(facet, top)
  // A turn that ended may have changed the branch and the files: look at the checkout again.
  const settled = !!session && !busy(session)
  useEffect(() => {
    if (settled) ctx.checkouts.refresh(facet, top)
  }, [settled, ctx.checkouts, facet, top])

  const [rate] = useState(() => new Rate())
  const [, bump] = useState(0)
  const output = session?.usage?.outputTokens
  useEffect(() => {
    if (output !== undefined && rate.push(output, Date.now())) bump((n) => n + 1)
  }, [output, rate])

  const latest = useRef<ChatContext>(undefined)
  latest.current = session ? { session, machine, checkout, rate } : undefined
  const board = useChatBoard(ctx, () => latest.current)

  const [terminal, setTerminal] = useState(() => deviceStore.get(TERMINAL_KEY) === "1")
  const [view, setView] = useState<"chat" | "terminal">("chat")
  const toggleTerminal = () => {
    deviceStore.set(TERMINAL_KEY, terminal ? "0" : "1")
    setTerminal(!terminal)
  }

  if (!session && conv.error) {
    // A session that is not there is told apart from one that could not be reached: the second can be tried again.
    return (
      <div className="pa-chat pa-chat--empty">
        {conv.errorCode === "not_found" ? (
          <Empty title="Session not found" icon="message-square" />
        ) : (
          <LoadState what="the session" error={conv.error} retry={() => conv.retry()} />
        )}
      </div>
    )
  }
  // Queued messages are in the queue over the composer, not in the conversation until they are sent.
  const items = conv.list().filter((i) => !isQueued(i))
  const queued = conv.queued()
  // A prompt that waits for a free turn is in the line, so the turn line shows it and Stop takes it out again.
  const waiting = !!session?.waiting
  const running = session ? busy(session) || waiting : false
  const provider = session ? ctx.providers.find(facet, String(session.provider)) : undefined
  // Nothing runs to steer or interrupt while it waits: a message written then queues behind it.
  const ways = deliveries(provider).filter((w) => !waiting || (session && busy(session)) || w.id === "queue")
  const way = ways.find((w) => w.id === delivery)?.id ?? ways[0]?.id
  const mark = session ? stateMark(session) : undefined
  const requests = conv.openRequests()

  const terminals = access.terminals
  const actions: MenuItem[] = session
    ? [
        ...sessionActions(ctx, facet, session),
        ...(terminals && !phone
          ? [{ label: terminal ? "Hide terminal" : "Show terminal", icon: "terminal", group: "view", run: toggleTerminal }]
          : []),
        ...boardActions(board).map((a) => ({ ...a, group: "view" })),
      ]
    : []

  const chat = (
    <WidgetBoard board={board}>
      <div className="pa-chat__main" ref={board.measure}>
        <div className="pa-chat__stage">
          <div className="pa-chat__scroll" ref={scroller}>
            <div className="pa-chat__column" ref={content}>
              {!conv.synced && items.length === 0 ? (
                <LoadState what="the conversation" loading={!conv.error} error={conv.error} retry={() => conv.retry()} />
              ) : null}
              {conv.synced && items.length === 0 ? <Empty title="No messages yet" icon="message-square" /> : null}
              <Transcript items={items} />
              <Requests
                requests={requests}
                answer={(request, a) => attempt(ctx, "Answering", () => conv.answer({ request, ...a }), facet)}
              />
              {session?.error && !running ? (
                <Callout tone="danger" title="The agent stopped">
                  {session.error}
                </Callout>
              ) : null}
            </div>
          </div>
          <WidgetZone board={board} zone="side" className="pa-chat__side" />
        </div>
        <div className="pa-chat__foot">
          <div className="pa-chat__column">
            <WidgetZone board={board} zone="bar" />
            {waiting && session && !busy(session) ? (
              <div
                className="pa-turn"
                role="status"
                data-tip="The agent's account runs as many turns as it may at once. This one starts when another ends"
              >
                <State tone="info">Waiting for a free turn</State>
              </div>
            ) : null}
            <Queue
              items={queued}
              paused={!!session?.queuePaused}
              canSendNow={!!provider && can(provider, "steer")}
              actions={queueActions}
            />
            <PromptBox
              ctx={ctx}
              facet={facet}
              conv={conv}
              session={session}
              provider={provider}
              access={access}
              running={running}
              runningLabel={mark?.label}
              ways={ways}
              way={way}
              onWay={(w) => setDelivery(w as Delivery)}
            />
          </div>
        </div>
      </div>
    </WidgetBoard>
  )

  const pane =
    terminals && session ? <TerminalPane key={session.id} terminals={terminals} session={session} machine={machine} /> : undefined
  let body: ReactNode = chat
  if (pane && phone)
    body = (
      <>
        <div className="pa-chat__switch">
          <Segmented
            label="Show"
            size="sm"
            fill
            value={view}
            onChange={(v) => setView(v as "chat" | "terminal")}
            options={[
              { value: "chat", label: "Chat" },
              { value: "terminal", label: "Terminal" },
            ]}
          />
        </div>
        {view === "terminal" ? pane : chat}
      </>
    )
  else if (pane && terminal)
    body = <Split id={`${ctx.ns}.chat`} label="Resize the terminal" end size={42} min={20} max={70} first={chat} second={pane} />

  return (
    <div className="pa-chat" data-state={session ? String(session.state) : "loading"}>
      <PageHead actions={actions.length ? actions : undefined} label={session ? `${sessionLabel(session)} actions` : undefined}>
        {session ? (
          <Where
            session={session}
            machine={machine}
            branch={checkout.branch}
            changes={checkout.changes}
            agent={ctx.agent?.(facet, String(session.provider))}
            chosenBy={session.accountChosenBy === undefined ? undefined : chosenBy(session.accountChosenBy, ctx.me(), ctx.person)}
          />
        ) : null}
      </PageHead>
      <div className="pa-chat__body">{body}</div>
    </div>
  )
}

/**
 * The composer with what a prompt of Parrot's can carry: the agent's commands, the checkout's files mentioned with `@`,
 * and attached files, where the agent takes them. A mention is read through the machine's provider when it is sent.
 */
function PromptBox(p: {
  ctx: AgentsCtx
  facet: string
  conv: Conversation
  session: Session | undefined
  provider: Provider | undefined
  access: HostAccess
  running: boolean
  runningLabel: string | undefined
  ways: ComposerOption[]
  way: string | undefined
  onWay: (way: string) => void
}): ReactNode {
  const { ctx, conv, session, provider, access } = p
  const repo = session?.workspace.root
  const vcs = repo ? access.vcs : undefined
  const [attached, setAttached] = useState<Attached[]>([])
  const attachedRef = useRef<Attached[]>([])
  attachedRef.current = attached
  const [mentions, setMentions] = useState<ComposerItem[]>([])
  const listings = useRef<Listing>(new Map())
  useEffect(() => {
    // Previews are object URLs: let go of them with the chat.
    return () => {
      for (const a of attachedRef.current) if (a.preview) URL.revokeObjectURL(a.preview)
    }
  }, [])

  const offered = !!provider && (can(provider, "images") || can(provider, "files"))
  const add = (files: File[]) => {
    const next: Attached[] = []
    for (const file of files) {
      const why = takes(provider, file)
      if (why) {
        ctx.ui.toast({ title: `${file.name} not attached`, description: why, tone: "warn" })
        continue
      }
      next.push({
        id: `${file.name}:${file.size}:${file.lastModified}:${attachedRef.current.length + next.length}`,
        file,
        preview: file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined,
      })
    }
    const all = [...attachedRef.current, ...next]
    if (!withinLimit(all)) {
      for (const a of next) if (a.preview) URL.revokeObjectURL(a.preview)
      ctx.ui.toast({
        title: "Too much to attach",
        description: "Files go with the message, which has room for 8 MiB.",
        tone: "warn",
      })
      return
    }
    setAttached(all)
  }
  const pick = () => {
    const input = document.createElement("input")
    input.type = "file"
    input.multiple = true
    input.onchange = () => add([...(input.files ?? [])])
    input.click()
  }
  const remove = (id: string) =>
    setAttached((list) => {
      const gone = list.find((a) => a.id === id)
      if (gone?.preview) URL.revokeObjectURL(gone.preview)
      return list.filter((a) => a.id !== id)
    })

  // `@` lists the folder the typed path is in, read once each; the menu filters it by what is typed.
  const query = (q: { trigger: string; query: string } | null) => {
    if (!vcs || !repo || !q || q.trigger !== "@") return
    const { dir } = splitQuery(q.query)
    const cached = listings.current.get(dir)
    if (cached) return setMentions(cached)
    vcs.tree(repo, dir || undefined).then(
      (entries) => {
        const items = mentionItems(entries)
        listings.current.set(dir, items)
        setMentions(items)
      },
      () => setMentions([]),
    )
  }

  const send = async (s: ComposerSubmit) => {
    const text = s.text.trim()
    const files = attachedRef.current
    if (!text && !files.length) return
    const context: ContextRef[] = []
    if (vcs && repo) {
      for (const m of mentionsOf(s.value)) {
        try {
          const c = await contextOf(vcs, repo, m.id, m.kind === "folder" ? "folder" : "file")
          if (c) context.push(c)
        } catch (e) {
          ctx.ui.toast({ title: `Could not read ${m.id}`, description: describe(e), tone: "warn" })
        }
      }
    }
    const sent = await attempt(
      ctx,
      "Sending",
      async () =>
        conv.prompt(promptOf(text, context, await attachmentInputs(files)), p.running && p.way ? (p.way as Delivery) : undefined),
      p.facet,
    )
    if (sent) {
      for (const a of files) if (a.preview) URL.revokeObjectURL(a.preview)
      // Only what went: a file added while the prompt was on its way is the next message's.
      setAttached((now) => now.filter((a) => !files.includes(a)))
    }
  }

  return (
    <Composer
      placeholder={session ? `Message ${sessionLabel(session)}` : "Message the agent"}
      onSubmit={(s) => void send(s)}
      working={p.running}
      runningLabel={p.runningLabel}
      onStop={() => void attempt(ctx, "Stopping the turn", () => conv.interrupt(), p.facet)}
      disabled={!session}
      commands={commandItems(provider)}
      mentions={vcs ? mentions : undefined}
      onQuery={vcs ? query : undefined}
      attachments={attached.map(attachmentChip)}
      onAttach={offered ? pick : undefined}
      onAttachFiles={offered ? add : undefined}
      onRemoveAttachment={remove}
      tools={session && provider ? <Settings ctx={ctx} session={session} provider={provider} conv={conv} /> : undefined}
      toolsEnd={
        p.running && p.ways.length ? (
          <ComposerChoice label="While it works" options={p.ways} value={p.way} onChange={p.onWay} />
        ) : undefined
      }
    />
  )
}
