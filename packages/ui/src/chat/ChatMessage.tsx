// A conversation's pieces: crow.chat-message@1 (a person's bubble or the assistant's reply), crow.tool-step@1 and
// crow.tool-steps@1 (what the assistant did, one line each), crow.approval-card@1 (a decision it waits on) and
// crow.token@1 (a picked command, reference, skill or person, inline in a message or the composer).

import { Collapsible } from "@base-ui/react/collapsible"
import { Avatar, Button, Icon, State, StatusDot, type Tone } from "@crow/kit"
import { type ReactNode, useId, useState } from "react"
import { part } from "../part"
import { ensureCrowStyles } from "../styles"

export interface ChatMessageProps {
  /**
   * `user` is a bubble at the end of the column; `assistant` writes on the page at the column's full width, under a
   * line with its mark and the thought. Neither is indented.
   */
  from: "user" | "assistant"
  /** Assistant only: a quiet line beside the mark, such as "Thought for 9s". */
  thought?: string
  /** Assistant only: replaces the assistant's mark, such as an Avatar for a named agent. */
  avatar?: ReactNode
  /** For an assistant reply: ToolSteps, text, ChatMedia and an ApprovalCard, in the order they happened. */
  children?: ReactNode
}

/** The assistant's mark at the head of its replies. */
function AssistantMark(): ReactNode {
  return (
    <span className="cr-msg__mark" data-part="assistant-mark" role="img" aria-label="Assistant">
      <Icon name="sparkles" size="sm" />
    </span>
  )
}

export const ChatMessage = part<ChatMessageProps>("crow.chat-message@1", (props) => {
  ensureCrowStyles()
  if (props.from !== "assistant") {
    return (
      <div className="cr-msg cr-msg--user" data-part="chat-message" data-role="user">
        {props.children}
      </div>
    )
  }
  return (
    <div className="cr-msg cr-msg--assistant" data-part="chat-message" data-role="assistant">
      {/* The mark heads the reply instead of taking a column of its own: the body starts at the left edge. */}
      <div className="cr-msg__head">
        {props.avatar ?? <AssistantMark />}
        {props.thought ? <span className="cr-msg__thought">{props.thought}</span> : null}
      </div>
      <div className="cr-msg__body">{props.children}</div>
    </div>
  )
})

export type StepStatus = "ok" | "running" | "error" | "pending"

export interface ToolStepProps {
  /** An icon for the kind of step: file-text, pencil, terminal, search. Default terminal. */
  icon?: string
  /** What the step does, as a verb: "Read", "Edited", "Running". */
  verb: string
  /** The argument, in mono: a path, a command. Truncates to one line. */
  arg?: string
  /** At the end, in mono: `+22 −44`. */
  meta?: string
  /** Done (`ok`, the default) shows no dot; a running, failed or waiting step does. */
  status?: StepStatus
  /** Terminal output. With it the row is a button that shows the output under it. */
  output?: string
  /** Start with the output shown. Read once, so later data leaves it as the person set it. */
  defaultOpen?: boolean
}

const STEP_TONE: Record<StepStatus, Tone> = { ok: "ok", running: "info", error: "danger", pending: "neutral" }
const STEP_WORD: Record<StepStatus, string> = { ok: "done", running: "running", error: "failed", pending: "waiting" }

export const ToolStep = part<ToolStepProps>("crow.tool-step@1", (props) => {
  ensureCrowStyles()
  const status = props.status ?? "ok"
  // Read once: later data leaves the step as the person set it.
  const [defaultOpen] = useState(props.defaultOpen ?? false)
  const panelId = useId()
  const row = (
    <>
      <Icon name={props.icon ?? "terminal"} size="sm" />
      <span className="cr-step__verb">{props.verb}</span>
      {props.arg ? (
        <span className="cr-step__arg" title={props.arg}>
          {props.arg}
        </span>
      ) : null}
      {props.meta ? <span className="cr-step__meta">{props.meta}</span> : null}
      {status !== "ok" ? <StatusDot tone={STEP_TONE[status]} pulse={status === "running"} /> : null}
      <span className="sp-sr-only">{STEP_WORD[status]}</span>
    </>
  )
  return (
    <div className="cr-step" data-part="tool-step" data-status={status}>
      {props.output !== undefined ? (
        <Collapsible.Root className="cr-step__fold" defaultOpen={defaultOpen}>
          <Collapsible.Trigger className="cr-step__row cr-step__row--button" aria-controls={panelId}>
            {row}
            <span className="cr-step__chevron" aria-hidden="true">
              <Icon name="chevron-right" size="sm" />
            </span>
          </Collapsible.Trigger>
          <Collapsible.Panel keepMounted id={panelId} className="cr-step__output-wrap">
            <pre className="cr-step__output">{props.output}</pre>
          </Collapsible.Panel>
        </Collapsible.Root>
      ) : (
        <div className="cr-step__row">{row}</div>
      )}
    </div>
  )
})

export interface ToolStepsProps {
  steps?: ToolStepProps[]
  /** More steps after `steps`, as ToolStep parts. */
  children?: ReactNode
  /** The list's accessible name. Default "Steps". */
  label?: string
}

export const ToolSteps = part<ToolStepsProps>("crow.tool-steps@1", (props) => {
  ensureCrowStyles()
  return (
    <div className="cr-steps" data-part="tool-steps" role="group" aria-label={props.label ?? "Steps"}>
      {(props.steps ?? []).map((step, i) => (
        <ToolStep
          // biome-ignore lint/suspicious/noArrayIndexKey: steps carry no id and a turn only appends them, so a position names the same step across renders
          key={i}
          icon={step.icon}
          verb={step.verb}
          arg={step.arg}
          meta={step.meta}
          status={step.status}
          output={step.output}
          defaultOpen={step.defaultOpen}
        />
      ))}
      {props.children}
    </div>
  )
})

export type ApprovalDecision = "pending" | "allowed" | "denied"

export interface ApprovalCardProps {
  /** The decision in one line: "Edit 2 files and delete 1". */
  summary: string
  /** What it touches, in mono. */
  items?: string[]
  /** The decision so far. `pending` (default) shows the choices. */
  decision?: ApprovalDecision
  /** The primary button, which approves. Default "Allow". */
  allowLabel?: string
  /** Default "Deny". */
  denyLabel?: string
  onAllow?: () => void
  onDeny?: () => void
  /** A third, quieter choice at the start of the row: "Allow for this session". */
  extra?: { label: string; onClick: () => void }
}

export const ApprovalCard = part<ApprovalCardProps>("crow.approval-card@1", (props) => {
  ensureCrowStyles()
  const decision = props.decision ?? "pending"
  return (
    <div className="cr-approval" data-part="approval-card" data-decision={decision} role="group" aria-label="Approval">
      {decision === "pending" ? (
        <State tone="warn">Needs your approval</State>
      ) : (
        <State tone={decision === "allowed" ? "ok" : "neutral"}>{decision === "allowed" ? "Allowed" : "Denied"}</State>
      )}
      <span className="cr-approval__summary">{props.summary}</span>
      {props.items?.length ? (
        <ul className="cr-approval__items">
          {props.items.map((item, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: stateless text rows that may repeat, so the text is no key either
            <li key={i}>{item}</li>
          ))}
        </ul>
      ) : null}
      {decision === "pending" ? (
        <div className="cr-approval__actions">
          {props.extra ? (
            <span className="cr-approval__extra">
              <Button size="sm" variant="ghost" onClick={() => props.extra?.onClick()}>
                {props.extra.label}
              </Button>
            </span>
          ) : null}
          <Button size="sm" onClick={() => props.onDeny?.()}>
            {props.denyLabel ?? "Deny"}
          </Button>
          <Button size="sm" variant="primary" onClick={() => props.onAllow?.()}>
            {props.allowLabel ?? "Allow"}
          </Button>
        </div>
      ) : null}
    </div>
  )
})

export type TokenKind = "cmd" | "ref" | "skill" | "person"

export interface TokenProps {
  /** `cmd` for `/commands`, `ref` for `@` files and docs, `skill` for `$skills`, `person` for `@` people. */
  kind: TokenKind
  /** An icon for a `ref` token: file-text, folder, link. */
  icon?: string
  /** A person's name, for the avatar of a `person` token. */
  name?: string
  children?: ReactNode
}

export const Token = part<TokenProps>("crow.token@1", (props) => {
  ensureCrowStyles()
  return (
    <span className="cr-token" data-part="token" data-kind={props.kind}>
      {props.kind === "ref" && props.icon ? <Icon name={props.icon} size="sm" /> : null}
      {props.kind === "person" && props.name ? <Avatar name={props.name} size="xs" decorative /> : null}
      {props.children}
    </span>
  )
})
