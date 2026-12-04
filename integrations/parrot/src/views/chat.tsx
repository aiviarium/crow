// A session's chat: its conversation as it streams in, and the composer under it.

import type { ConfigureInput, Delivery, Provider, Session } from "@aiviarium/parrot-api"
import { Badge, Callout, Empty, Icon, PageHead, type Ref, useVersion } from "@crow/kit"
import { Composer, ComposerChoice, type ComposerItem, type ComposerOption, type ComposerSubmit } from "@crow/ui"
import { type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from "react"
import { Conversation } from "../conversation"
import { busy, stateMark } from "../format"
import { sessionLabel, sessionOf } from "../names"
import { can, effortsFor } from "../providers"
import { Requests } from "./requests"
import { attempt, type SessionsCtx, sessionActions } from "./sessions"
import type { AgentsCtx } from "./start"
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

function Where(p: { session: Session; machine: string }): ReactNode {
  const w = p.session.workspace
  return (
    <span className="pa-where">
      {w.branch ? (
        <span className="pa-where__part" data-tip={w.worktree ? `Worktree of ${w.root ?? w.path}` : "Branch"}>
          <Icon name="git-branch" size="sm" />
          {w.branch}
          {w.worktree ? <Badge>worktree</Badge> : null}
        </span>
      ) : null}
      <span className="pa-where__part" data-tip={w.path}>
        <Icon name="nodes" size="sm" />
        {p.machine}
      </span>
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
    <>
      {provider.models.length > 1 ? (
        <ComposerChoice
          label="Model"
          options={options(provider.models)}
          value={session.model ?? provider.defaultModel}
          onChange={(model) => change("model", "liveModel", { model })}
        />
      ) : null}
      {efforts.length > 1 ? (
        <ComposerChoice
          label="Effort"
          options={options(efforts)}
          value={session.effort ?? provider.defaultEffort}
          onChange={(effort) => change("effort", "liveEffort", { effort })}
        />
      ) : null}
      {provider.modes.length > 1 ? (
        <ComposerChoice
          label="Mode"
          options={options(provider.modes)}
          value={session.mode ?? provider.defaultMode}
          onChange={(mode) => change("mode", "liveMode", { mode })}
        />
      ) : null}
    </>
  )
}

/** The chat of the session `target` points at. */
export function ChatView(p: { ctx: AgentsCtx; target: Ref }): ReactNode {
  const { ctx } = p
  const at = sessionOf(ctx.ns, p.target)
  if (!at) return <Empty title="No such session" icon="message-square" />
  return <Chat key={`${at.id}@${at.facet}`} ctx={ctx} facet={at.facet} id={at.id} />
}

function Chat(p: { ctx: AgentsCtx; facet: string; id: string }): ReactNode {
  const { ctx, facet, id } = p
  useVersion(ctx.directory)
  useVersion(ctx.providers)
  const conv = useConversation(ctx, facet, id)
  const [delivery, setDelivery] = useState<Delivery>()
  const unqueue = useCallback(
    (item: string) => void attempt(ctx, "Taking it out of the queue", () => conv.unqueue(item)),
    [ctx, conv],
  )
  const listed = ctx.directory.find(facet, id)
  const session = conv.session ?? listed?.session
  const machine = listed?.machine.label ?? ctx.directory.machines().find((m) => m.facet === facet)?.label ?? facet
  const scroller = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  useFollowEnd(scroller, content)

  if (!session && conv.error) {
    return (
      <div className="pa-chat pa-chat--empty">
        <Empty title="Session not found" icon="message-square" />
      </div>
    )
  }
  const items = conv.list()
  const running = session ? busy(session) : false
  const provider = session ? ctx.providers.find(facet, String(session.provider)) : undefined
  const ways = deliveries(provider)
  const way = ways.find((w) => w.id === delivery)?.id ?? ways[0]?.id
  const send = (s: ComposerSubmit) => {
    const text = s.text.trim()
    // While a turn runs the chosen way applies; an idle session starts a turn with any.
    if (text) void attempt(ctx, "Sending", () => conv.prompt(text, running && way ? (way as Delivery) : undefined))
  }
  const mark = session ? stateMark(session) : undefined
  const requests = conv.openRequests()
  const notice = session?.queuePaused
    ? `The queue waits since the turn was stopped: ${session.queued} queued. What you send next starts it again.`
    : undefined
  return (
    <div className="pa-chat" data-state={session ? String(session.state) : "loading"}>
      <PageHead
        actions={session ? sessionActions(ctx, facet, session) : undefined}
        label={session ? `${sessionLabel(session)} actions` : undefined}
      >
        {session ? <Where session={session} machine={machine} /> : null}
      </PageHead>
      <div className="pa-chat__scroll" ref={scroller}>
        <div className="pa-chat__column" ref={content}>
          {conv.error && !conv.synced ? (
            <Callout tone="danger" title="The conversation could not be loaded">
              {conv.error}
            </Callout>
          ) : null}
          {conv.synced && items.length === 0 ? <Empty title="No messages yet" icon="message-square" /> : null}
          <Transcript items={items} onUnqueue={unqueue} />
          <Requests
            requests={requests}
            answer={(request, a) => attempt(ctx, "Answering", () => conv.answer({ request, ...a }))}
          />
          {session?.error && !running ? (
            <Callout tone="danger" title="The agent stopped">
              {session.error}
            </Callout>
          ) : null}
        </div>
      </div>
      <div className="pa-chat__foot">
        <div className="pa-chat__column">
          <Composer
            placeholder={session ? `Message ${sessionLabel(session)}` : "Message the agent"}
            onSubmit={send}
            working={running}
            runningLabel={mark?.label}
            onStop={() => void attempt(ctx, "Stopping the turn", () => conv.interrupt())}
            disabled={!session}
            notice={notice}
            commands={commandItems(provider)}
            tools={session && provider ? <Settings ctx={ctx} session={session} provider={provider} conv={conv} /> : undefined}
            toolsEnd={
              running && ways.length ? (
                <ComposerChoice label="While it works" options={ways} value={way} onChange={(w) => setDelivery(w as Delivery)} />
              ) : undefined
            }
          />
        </div>
      </div>
    </div>
  )
}
