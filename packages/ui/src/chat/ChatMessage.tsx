// A conversation's pieces: crow.chat-message@1 (a person's bubble or the assistant's reply), crow.tool-step@1 and
// crow.tool-steps@1 (what the assistant did, one line each), crow.approval-card@1 (a decision it waits on) and
// crow.token@1 (a picked command, reference, skill or person, inline in a message or the composer).

import { Avatar, Button, Icon, State, StatusDot, type Tone } from "@aiviarium/sparrow-client/ui"
import type { JSX } from "@solidjs/web"
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/solid/collapsible"
import { For, Show, untrack } from "solid-js"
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
  avatar?: JSX.Element
  /** For an assistant reply: ToolSteps, text, ChatMedia and an ApprovalCard, in the order they happened. */
  children?: JSX.Element
}

/** The assistant's mark at the head of its replies. */
function AssistantMark(): JSX.Element {
  return (
    <span class="cr-msg__mark" data-part="assistant-mark" role="img" aria-label="Assistant">
      <Icon name="sparkles" size="sm" />
    </span>
  )
}

export const ChatMessage = part<ChatMessageProps>("crow.chat-message@1", (props) => {
  ensureCrowStyles()
  return (
    <Show
      when={props.from === "assistant"}
      fallback={
        <div class="cr-msg cr-msg--user" data-part="chat-message" data-role="user">
          {props.children}
        </div>
      }
    >
      <div class="cr-msg cr-msg--assistant" data-part="chat-message" data-role="assistant">
        {/* The mark heads the reply instead of taking a column of its own: the body starts at the left edge. */}
        <div class="cr-msg__head">
          {props.avatar ?? <AssistantMark />}
          <Show when={props.thought}>
            <span class="cr-msg__thought">{props.thought}</span>
          </Show>
        </div>
        <div class="cr-msg__body">{props.children}</div>
      </div>
    </Show>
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
  const status = () => props.status ?? "ok"
  const row = () => (
    <>
      <Icon name={props.icon ?? "terminal"} size="sm" />
      <span class="cr-step__verb">{props.verb}</span>
      <Show when={props.arg}>
        <span class="cr-step__arg" title={props.arg}>
          {props.arg}
        </span>
      </Show>
      <Show when={props.meta}>
        <span class="cr-step__meta">{props.meta}</span>
      </Show>
      <Show when={status() !== "ok"}>
        <StatusDot tone={STEP_TONE[status()]} pulse={status() === "running"} />
      </Show>
      <span class="sp-sr-only">{STEP_WORD[status()]}</span>
    </>
  )
  return (
    <div class="cr-step" data-part="tool-step" data-status={status()}>
      <Show when={props.output !== undefined} fallback={<div class="cr-step__row">{row()}</div>}>
        <Collapsible class="cr-step__fold" defaultOpen={untrack(() => props.defaultOpen ?? false)}>
          <CollapsibleTrigger class="cr-step__row cr-step__row--button">
            {row()}
            <span class="cr-step__chevron" aria-hidden="true">
              <Icon name="chevron-right" size="sm" />
            </span>
          </CollapsibleTrigger>
          <CollapsiblePanel keepMounted class="cr-step__output-wrap">
            <pre class="cr-step__output">{props.output}</pre>
          </CollapsiblePanel>
        </Collapsible>
      </Show>
    </div>
  )
})

export interface ToolStepsProps {
  steps?: ToolStepProps[]
  /** More steps after `steps`, as ToolStep parts. */
  children?: JSX.Element
  /** The list's accessible name. Default "Steps". */
  label?: string
}

export const ToolSteps = part<ToolStepsProps>("crow.tool-steps@1", (props) => {
  ensureCrowStyles()
  return (
    <div class="cr-steps" data-part="tool-steps" role="group" aria-label={props.label ?? "Steps"}>
      <For each={props.steps ?? []}>
        {(step) => (
          <ToolStep
            icon={step.icon}
            verb={step.verb}
            arg={step.arg}
            meta={step.meta}
            status={step.status}
            output={step.output}
            defaultOpen={step.defaultOpen}
          />
        )}
      </For>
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
  const decision = () => props.decision ?? "pending"
  return (
    <div class="cr-approval" data-part="approval-card" data-decision={decision()} role="group" aria-label="Approval">
      <Show
        when={decision() === "pending"}
        fallback={
          <State tone={decision() === "allowed" ? "ok" : "neutral"}>{decision() === "allowed" ? "Allowed" : "Denied"}</State>
        }
      >
        <State tone="warn">Needs your approval</State>
      </Show>
      <span class="cr-approval__summary">{props.summary}</span>
      <Show when={props.items?.length}>
        <ul class="cr-approval__items">
          <For each={props.items}>{(item) => <li>{item}</li>}</For>
        </ul>
      </Show>
      <Show when={decision() === "pending"}>
        <div class="cr-approval__actions">
          <Show when={props.extra}>
            {(x) => (
              <span class="cr-approval__extra">
                <Button size="sm" variant="ghost" onClick={() => x().onClick()}>
                  {x().label}
                </Button>
              </span>
            )}
          </Show>
          <Button size="sm" onClick={() => props.onDeny?.()}>
            {props.denyLabel ?? "Deny"}
          </Button>
          <Button size="sm" variant="primary" onClick={() => props.onAllow?.()}>
            {props.allowLabel ?? "Allow"}
          </Button>
        </div>
      </Show>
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
  children?: JSX.Element
}

export const Token = part<TokenProps>("crow.token@1", (props) => {
  ensureCrowStyles()
  return (
    <span class="cr-token" data-part="token" data-kind={props.kind}>
      <Show when={props.kind === "ref" && props.icon}>{(n) => <Icon name={n()} size="sm" />}</Show>
      <Show when={props.kind === "person" && props.name}>{(n) => <Avatar name={n()} size="xs" decorative />}</Show>
      {props.children}
    </span>
  )
})
