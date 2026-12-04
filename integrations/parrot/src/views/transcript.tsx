// A session's items as a conversation: each prompt a bubble, and what the agent did after it one reply: its text, its
// steps folded into runs of Crow's tool steps, and the files it changed as diffs.

import type { FileEdit, Item } from "@aiviarium/parrot-api"
import { Badge, Callout, Icon, IconButton } from "@crow/kit"
import { ChatMessage, DiffFiles, type StepStatus, ToolStep, type ToolStepProps, ToolSteps } from "@crow/ui"
import { memo, type ReactNode } from "react"
import { Markdown } from "../markdown"

/** A part of a reply: text, a run of steps, changed files, or a line that is not the agent's. */
export type ReplyPart =
  | { kind: "text"; item: Item }
  | { kind: "steps"; items: Item[] }
  | { kind: "change"; item: Item }
  | { kind: "note"; item: Item }

export type Block = { kind: "user"; item: Item } | { kind: "reply"; id: string; parts: ReplyPart[] }

const NOTES = new Set(["notice", "error", "compaction"])

/** Whether a file change has diffs to show; one without is a step like any. */
const hasDiff = (it: Item) => it.body.variant === "fileChange" && it.body.value.changes.some((c) => c.diff)

/** The conversation's blocks, from its items in the order they started. Items under another (a subagent's steps) go with it. */
export function blocksOf(items: readonly Item[]): Block[] {
  const out: Block[] = []
  let reply: { kind: "reply"; id: string; parts: ReplyPart[] } | undefined
  for (const it of items) {
    if (it.parent) continue
    const v = it.body.variant
    if (v === "user") {
      reply = undefined
      out.push({ kind: "user", item: it })
      continue
    }
    if (!reply) {
      reply = { kind: "reply", id: it.id, parts: [] }
      out.push(reply)
    }
    const last = reply.parts[reply.parts.length - 1]
    if (v === "assistant") reply.parts.push({ kind: "text", item: it })
    else if (typeof v === "string" && NOTES.has(v)) reply.parts.push({ kind: "note", item: it })
    else if (hasDiff(it)) reply.parts.push({ kind: "change", item: it })
    else if (last?.kind === "steps") last.items.push(it)
    else reply.parts.push({ kind: "steps", items: [it] })
  }
  return out
}

/** The items under each item, such as a subagent's steps, by the id of the item they are under. */
export function childrenOf(items: readonly Item[]): Map<string, Item[]> {
  const out = new Map<string, Item[]>()
  for (const it of items) {
    if (!it.parent) continue
    const list = out.get(it.parent)
    if (list) list.push(it)
    else out.set(it.parent, [it])
  }
  return out
}

function statusOf(s: unknown): StepStatus {
  switch (s) {
    case "completed":
      return "ok"
    case "failed":
    case "declined":
    case "cancelled":
      return "error"
    case "pending":
      return "pending"
    default:
      // Running, and any status a newer service has.
      return "running"
  }
}

const base = (path: string) => path.replace(/\/+$/, "").split("/").pop() || path

/** Lines added and removed in a unified diff. */
export function diffCounts(diff: string): { added: number; removed: number } {
  let added = 0
  let removed = 0
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++") || line.startsWith("---")) continue
    if (line.startsWith("+")) added++
    else if (line.startsWith("-")) removed++
  }
  return { added, removed }
}

/** A file's diff as a patch with its headers, which some agents leave out. */
export function patchOf(c: FileEdit): string {
  const diff = c.diff ?? ""
  if (/^(diff --git |--- )/m.test(diff)) return diff.endsWith("\n") ? diff : `${diff}\n`
  const from = c.op === "add" ? "/dev/null" : `a/${c.from ?? c.path}`
  const to = c.op === "delete" ? "/dev/null" : `b/${c.path}`
  return `--- ${from}\n+++ ${to}\n${diff.endsWith("\n") ? diff : `${diff}\n`}`
}

/** One line for a step, as a subagent's output lists its steps. */
const stepLine = (it: Item) => {
  const s = stepOf(it)
  return [s.verb, s.arg].filter(Boolean).join(" ")
}

/** How a step item shows as one of Crow's tool steps. `under` are the items under it. */
export function stepOf(it: Item, under: readonly Item[] = []): ToolStepProps {
  const b = it.body
  switch (b.variant) {
    case "command": {
      const v = b.value
      const status = statusOf(v.status)
      const failed = v.exitCode !== undefined && v.exitCode !== 0
      return {
        icon: "terminal",
        verb: status === "running" ? "Running" : status === "pending" ? "Run" : "Ran",
        arg: v.command,
        meta: failed ? `exit ${v.exitCode}` : undefined,
        status: failed && status === "ok" ? "error" : status,
        output: v.output || undefined,
      }
    }
    case "tool": {
      const v = b.value
      return {
        icon: v.server ? "plug" : "wrench",
        verb: v.title || v.name,
        arg: v.title ? v.name : v.input,
        meta: v.server,
        status: statusOf(v.status),
        output: v.error ? v.error : v.output || undefined,
      }
    }
    case "fileChange": {
      const v = b.value
      const status = statusOf(v.status)
      return {
        icon: "pencil",
        verb: status === "running" ? "Editing" : status === "pending" ? "Edit" : "Edited",
        arg: v.changes.map((c) => base(c.path)).join(", "),
        status,
      }
    }
    case "web": {
      const v = b.value
      return { icon: "globe", verb: v.url ? "Fetched" : "Searched", arg: v.url ?? v.query, status: statusOf(v.status) }
    }
    case "subagent":
      return {
        icon: "bot",
        verb: "Subagent",
        arg: b.value.title,
        meta: under.length ? `${under.length} step${under.length === 1 ? "" : "s"}` : undefined,
        status: statusOf(b.value.status),
        output: under.length ? under.map(stepLine).join("\n") : undefined,
      }
    case "plan": {
      const v = b.value
      const mark: Record<string, string> = { completed: "✓", inProgress: "→", pending: "·" }
      const lines = v.steps.map((s) => `${mark[String(s.status)] ?? "·"} ${s.text}`)
      const done = v.steps.filter((s) => s.status === "completed").length
      return {
        icon: "list",
        verb: v.status === "proposed" ? "Proposed a plan" : "Plan",
        arg: v.steps.length ? `${done} of ${v.steps.length} done` : undefined,
        status: "ok",
        output: v.text || lines.join("\n") || undefined,
      }
    }
    case "reasoning":
      return {
        icon: "sparkles",
        verb: it.streaming ? "Thinking" : "Thought",
        status: it.streaming ? "running" : "ok",
        output: b.value.text || undefined,
      }
  }
  // A kind of item a newer service has: a generic step.
  return { icon: "wrench", verb: "Step", status: "ok" }
}

const Note = memo(function Note(p: { item: Item }): ReactNode {
  const b = p.item.body
  if (b.variant === "error")
    return (
      <Callout tone="danger" title="Error">
        {b.value.message}
      </Callout>
    )
  const text =
    b.variant === "notice" ? b.value.text : b.variant === "compaction" ? (b.value.auto ? "Context compacted" : "Compacted") : ""
  const icon =
    b.variant === "compaction" ? "minimize-2" : b.variant === "notice" && b.value.level === "warning" ? "triangle-alert" : "info"
  return (
    <div className="pa-note" data-kind={b.variant} data-level={b.variant === "notice" ? String(b.value.level) : undefined}>
      <Icon name={icon} size="sm" />
      <span>{text}</span>
    </div>
  )
})

const Step = memo(function Step(p: { item: Item; under?: readonly Item[] }) {
  return <ToolStep {...stepOf(p.item, p.under)} />
})

const Change = memo(function Change(p: { item: Item }) {
  const b = p.item.body
  if (b.variant !== "fileChange") return null
  const patch = b.value.changes
    .filter((c) => c.diff)
    .map(patchOf)
    .join("")
  return (
    <div className="pa-change" data-status={String(b.value.status)}>
      <Step item={p.item} />
      <DiffFiles patch={patch} defaultCollapsed={b.value.changes.length > 3} />
    </div>
  )
})

const Text = memo(function Text(p: { item: Item }) {
  const b = p.item.body
  return b.variant === "assistant" ? <Markdown text={b.value.text} /> : null
})

const USER_STATE: Record<string, string> = { queued: "Queued", cancelled: "Taken out of the queue" }

const UserBubble = memo(function UserBubble(p: { item: Item; onUnqueue?: (item: string) => void }) {
  const b = p.item.body
  if (b.variant !== "user") return null
  const v = b.value
  const state = USER_STATE[String(v.state)]
  return (
    <div className="pa-user" data-state={String(v.state)}>
      <ChatMessage from="user">
        <span className="pa-user__text">{v.text}</span>
        {v.attachments.length ? (
          <span className="pa-user__files">
            {v.attachments.map((a) => (
              <span key={a.name} className="pa-user__file">
                <Icon name="paperclip" size="sm" />
                {a.name}
              </span>
            ))}
          </span>
        ) : null}
      </ChatMessage>
      {state ? (
        <span className="pa-user__state">
          <Badge>{state}</Badge>
          {v.state === "queued" && p.onUnqueue ? (
            <IconButton
              icon="x"
              size="sm"
              variant="ghost"
              label="Take out of the queue"
              onClick={() => p.onUnqueue?.(p.item.id)}
            />
          ) : null}
        </span>
      ) : null}
    </div>
  )
})

function Reply(p: { parts: ReplyPart[]; under: Map<string, Item[]> }) {
  return (
    <ChatMessage from="assistant">
      {p.parts.map((part) =>
        part.kind === "text" ? (
          <Text key={part.item.id} item={part.item} />
        ) : part.kind === "note" ? (
          <Note key={part.item.id} item={part.item} />
        ) : part.kind === "change" ? (
          <Change key={part.item.id} item={part.item} />
        ) : (
          <ToolSteps key={part.items[0]!.id}>
            {part.items.map((it) => (
              <Step key={it.id} item={it} under={p.under.get(it.id)} />
            ))}
          </ToolSteps>
        ),
      )}
    </ChatMessage>
  )
}

/** The conversation, oldest first. `onUnqueue` takes a queued prompt out of the queue; it must keep its identity. */
export function Transcript(p: { items: readonly Item[]; onUnqueue?: (item: string) => void }) {
  const under = childrenOf(p.items)
  return (
    <>
      {blocksOf(p.items).map((b) =>
        b.kind === "user" ? (
          <UserBubble key={b.item.id} item={b.item} onUnqueue={p.onUnqueue} />
        ) : (
          <Reply key={b.id} parts={b.parts} under={under} />
        ),
      )}
    </>
  )
}
