// A session's chat: its conversation as it streams in, and the composer under it.

import type { Session } from "@aiviarium/parrot-api"
import { Badge, Callout, Empty, Icon, PageHead, type Ref, useVersion } from "@crow/kit"
import { Composer, type ComposerSubmit } from "@crow/ui"
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react"
import { Conversation } from "../conversation"
import { busy, stateMark } from "../format"
import { sessionLabel, sessionOf } from "../names"
import { attempt, type SessionsCtx, sessionActions } from "./sessions"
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

/** The chat of the session `target` points at. */
export function ChatView(p: { ctx: SessionsCtx; target: Ref }): ReactNode {
  const { ctx } = p
  const at = sessionOf(ctx.ns, p.target)
  if (!at) return <Empty title="No such session" icon="message-square" />
  return <Chat key={`${at.id}@${at.facet}`} ctx={ctx} facet={at.facet} id={at.id} />
}

function Chat(p: { ctx: SessionsCtx; facet: string; id: string }): ReactNode {
  const { ctx, facet, id } = p
  useVersion(ctx.directory)
  const conv = useConversation(ctx, facet, id)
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
  const send = (s: ComposerSubmit) => {
    const text = s.text.trim()
    if (text) void attempt(ctx, "Sending", () => conv.prompt(text))
  }
  const mark = session ? stateMark(session) : undefined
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
          <Transcript items={items} />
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
          />
        </div>
      </div>
    </div>
  )
}
