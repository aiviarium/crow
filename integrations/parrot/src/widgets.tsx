// The widgets of a session's chat, and the area they are arranged in: a column beside the conversation and a bar over
// the composer. They are contributed like any module's (`ui.widget`), fit only a chat, and read the session the chat
// shows from the area's context.

import type { Session } from "@aiviarium/parrot-api"
import type { FieldSpec, Widget, WidgetArea, WidgetForm } from "@crow/kit"
import { Icon, Rows, WidgetCard } from "@crow/kit"
import { ContextWidget, compactCount, RateWidget } from "@crow/ui"
import type { ReactNode } from "react"
import type { CheckoutState } from "./checkout"
import type { Rate } from "./rate"

/** What the chat's widgets read: the session and what is known beside it. */
export interface ChatContext {
  session: Session
  machine: string
  checkout: CheckoutState
  rate: Rate
}

/** The kind of area a chat is, and what its context provides. */
export const chatTags = (ns: string) => ({ chat: `${ns}.chat`, session: `${ns}.session` })

export const widgetIds = (ns: string) => ({
  context: `${ns}.chat.context`,
  rate: `${ns}.chat.rate`,
  usage: `${ns}.chat.usage`,
  checkout: `${ns}.chat.checkout`,
  queue: `${ns}.chat.queue`,
})

/** A chat's area: a column beside the conversation, and a bar over the composer where approvals may grow. */
export function chatArea(ns: string): WidgetArea {
  const t = chatTags(ns)
  return {
    id: `${ns}.chat`,
    label: "Chat",
    accepts: [t.chat],
    provides: [t.session],
    zones: [
      { id: "side", label: "Side column", forms: ["card", "line"], layout: "column" },
      { id: "bar", label: "Bar over the composer", forms: ["chip", "line"], layout: "row", grow: true },
    ],
  }
}

/** The widths a chat has room for its column at; narrower, the column's widgets go to the bar. */
export const SIDE_MIN_WIDTH = 760

/** Where the widgets of `zone` show at a width of the chat: a column too narrow for the conversation folds into the bar. */
export const foldSide = (zone: string, width: number) => (zone === "side" && width < SIDE_MIN_WIDTH ? "bar" : zone)

/** What a form of a plain figure looks like: a pill, one line, or a card with `children`. */
function figure(p: {
  form: WidgetForm
  icon: string
  title: string
  value: string
  hue?: "ok" | "warn" | "danger"
  children?: ReactNode
}): ReactNode {
  if (p.form === "chip" || p.form === "tile")
    return (
      <span className="sp-wchip">
        <Icon name={p.icon} size="sm" />
        {p.value}
      </span>
    )
  const hue = p.hue ? { hue: p.hue } : {}
  if (p.form === "line" || p.form === "row") return <WidgetCard title={p.title} value={p.value} size="row" {...hue} />
  return (
    <WidgetCard title={p.title} value={p.value} {...hue}>
      {p.children}
    </WidgetCard>
  )
}

const hueOfShare = (share: number) => (share >= 90 ? "danger" : share >= 75 ? "warn" : undefined)

const DETAIL: FieldSpec = {
  key: "detail",
  kind: "enum",
  title: "Detail",
  options: [
    { value: "sm", label: "Share" },
    { value: "md", label: "Used of total" },
    { value: "lg", label: "Large" },
  ],
  default: "md",
}

/** The tokens one reading of usage names, in words people read: "12k in · 3.4k out". */
export const usageLine = (s: Session): string | undefined =>
  s.usage ? `${compactCount(s.usage.inputTokens)} in · ${compactCount(s.usage.outputTokens)} out` : undefined

const dollars = (n: number) => `$${n < 1 ? n.toFixed(3) : n.toFixed(2)}`

/** The widgets a chat offers. */
export function chatWidgets(ns: string): Widget<ChatContext>[] {
  const t = chatTags(ns)
  const id = widgetIds(ns)
  const fits = [t.chat]
  const needs = [t.session]
  return [
    {
      id: id.context,
      label: "Context window",
      icon: "gauge",
      description: "How much of the agent's context window is used",
      fits,
      needs,
      forms: ["card", "line", "chip"],
      size: { w: 4, h: 2 },
      settings: [DETAIL],
      live: (x) => !!x.session.usage?.contextWindow,
      mark: (x) => {
        const u = x.session.usage
        const share = u?.contextWindow ? Math.round(((u.contextTokens ?? 0) * 100) / u.contextWindow) : 0
        return share >= 90 ? "danger" : share >= 75 ? "warn" : undefined
      },
      render: ({ form, config, context: x }) => {
        const u = x.session.usage
        const total = u?.contextWindow ?? 0
        const used = u?.contextTokens ?? 0
        const share = total ? Math.round((used * 100) / total) : 0
        if (form === "chip" || form === "tile")
          return figure({ form, icon: "gauge", title: "Context", value: `${share}%`, hue: hueOfShare(share) })
        const hue = hueOfShare(share)
        const detail = config.detail === "sm" || config.detail === "lg" ? config.detail : "md"
        return <ContextWidget used={used} total={total} size={form === "line" ? "row" : detail} hue={hue} />
      },
    },
    {
      id: id.rate,
      label: "Output rate",
      icon: "activity",
      description: "Tokens per second the agent writes while it works",
      fits,
      needs,
      forms: ["card", "line"],
      size: { w: 4, h: 2 },
      live: (x) => x.rate.values.length > 0,
      render: ({ form, context: x }) => (
        <RateWidget
          size={form === "line" ? "row" : "md"}
          title="Output"
          value={x.rate.now}
          unit="tok/s"
          values={x.rate.values}
          stats={[{ label: "peak", value: String(x.rate.peak) }]}
        />
      ),
    },
    {
      id: id.usage,
      label: "Usage",
      icon: "coins",
      description: "Tokens and cost of the session",
      fits,
      needs,
      forms: ["card", "line", "chip"],
      size: { w: 4, h: 2 },
      live: (x) => !!x.session.usage,
      render: ({ form, context: x }) => {
        // Without a report there is nothing to show but the place, while the layout is edited.
        const u = x.session.usage
        const value = !u ? "—" : u.costUsd !== undefined ? dollars(u.costUsd) : compactCount(u.inputTokens + u.outputTokens)
        return figure({
          form,
          icon: "coins",
          title: "Usage",
          value,
          children: (
            <Rows
              plain
              label="Usage"
              items={
                u
                  ? [
                      { id: "in", label: "Input", end: compactCount(u.inputTokens) },
                      { id: "out", label: "Output", end: compactCount(u.outputTokens) },
                      { id: "cache", label: "Cache read", end: compactCount(u.cacheReadTokens) },
                    ]
                  : []
              }
            />
          ),
        })
      },
    },
    {
      id: id.checkout,
      label: "Checkout",
      icon: "git-branch",
      description: "The branch the session works on, and whether the checkout has changes",
      fits,
      needs,
      forms: ["card", "line", "chip"],
      size: { w: 4, h: 2 },
      live: (x) => !!(x.checkout.branch ?? x.session.workspace.branch),
      mark: (x) => (x.checkout.error ? "warn" : undefined),
      render: ({ form, context: x }) => {
        const w = x.session.workspace
        const branch = x.checkout.branch ?? w.branch ?? ""
        const changes = x.checkout.changes
        const value = changes ? `${branch} · ${changes} changed` : branch
        return figure({
          form,
          icon: "git-branch",
          title: w.worktree ? "Worktree" : "Branch",
          value,
          hue: x.checkout.error ? "warn" : undefined,
          children: (
            <Rows
              plain
              label="Checkout"
              items={[
                { id: "folder", label: "Folder", sub: w.root ?? w.path },
                { id: "machine", label: "Machine", end: x.machine },
                ...(changes !== undefined
                  ? [{ id: "changes", label: "Changes", end: changes ? `${changes} files` : "None" }]
                  : []),
                ...(x.checkout.error ? [{ id: "error", label: "Version control", end: x.checkout.error }] : []),
              ]}
            />
          ),
        })
      },
    },
    {
      id: id.queue,
      label: "Queue",
      icon: "list",
      description: "Messages waiting for the turn to end",
      fits,
      needs,
      forms: ["chip", "line"],
      live: (x) => x.session.queued > 0,
      mark: (x) => (x.session.queuePaused ? "warn" : undefined),
      render: ({ form, context: x }) =>
        figure({
          form,
          icon: "list",
          title: "Queue",
          value: x.session.queuePaused ? `${x.session.queued} queued, paused` : `${x.session.queued} queued`,
          hue: x.session.queuePaused ? "warn" : undefined,
        }),
    },
  ]
}
