// The writing assistant's parts. crow.writing-assistant@1 is the overlay an editor opens over the text it is about: a
// popover below the text, a bottom sheet on a phone. Inside it, crow.writing-assistant-panel@1 asks what to do (a
// prompt and the quick actions), then shows crow.writing-suggestion@1: the answer as it streams in, with Accept, Try
// again and Discard. The parts are controlled: the editor's plugin (assist-plugin.tsx) owns the session and the text.

import { Button, Icon, phone, sheetOr, TextField } from "@aiviarium/sparrow-client/ui"
import { PopoverContent, Popover as PopoverRoot } from "@ui-sdk/solid/popover"
import { createEffect, createSignal, For, Show } from "solid-js"
import { part } from "../part"
import { ensureCrowStyles } from "../styles"
import { type AssistAsk, type AssistStatus, actionsFor } from "./session"
import { AI_ACTIONS, AI_COPY_DEFAULTS, type AiActionSpec, type AiCopy } from "./types"

export interface WritingSuggestionProps {
  status: AssistStatus
  /** The answer so far. */
  text: string
  /** What went wrong, with status "error". */
  error?: string
  /** What was asked, in words, shown after the heading. */
  asked?: string
  /** Whether the answer replaces a selection (an edit) or goes in at the cursor (new text). */
  hasSelection?: boolean
  onStop?: () => void
  onRetry?: () => void
  onAccept?: () => void
  onDiscard?: () => void
}

function heading(p: WritingSuggestionProps): string {
  if (p.status === "streaming") return "Writing…"
  if (p.status === "error") return "Couldn't write it"
  return p.hasSelection ? "Suggested edit" : "Suggested text"
}

export const WritingSuggestion = part<WritingSuggestionProps>("crow.writing-suggestion@1", (props) => {
  ensureCrowStyles()
  const canAccept = () => props.status === "done" && props.text.trim() !== ""
  return (
    <div class="cr-assist__suggestion" data-part="writing-suggestion" data-status={props.status} tabindex={-1}>
      <div class="cr-assist__head">
        <Icon name="sparkles" size="sm" />
        <span class="cr-assist__heading" role="status">
          {heading(props)}
        </span>
        <Show when={props.asked}>
          <span class="cr-assist__asked">{props.asked}</span>
        </Show>
      </div>
      <Show when={props.text || props.status === "streaming"}>
        <p class="cr-assist__text" aria-busy={props.status === "streaming" ? "true" : "false"}>
          <span class="cr-assist__new">{props.text}</span>
          <Show when={props.status === "streaming"}>
            <span class="cr-assist__caret" aria-hidden="true" />
          </Show>
        </p>
      </Show>
      <Show when={props.status === "done" && !props.text.trim()}>
        <p class="cr-assist__none">No suggestion came back</p>
      </Show>
      <Show when={props.status === "error"}>
        <p class="cr-assist__error">{props.error || "Something went wrong"}</p>
      </Show>
      <div class="cr-assist__actions">
        <Show when={props.status === "streaming"}>
          <Button size="sm" variant="ghost" onClick={() => props.onStop?.()}>
            Stop
          </Button>
        </Show>
        <Button size="sm" variant="ghost" onClick={() => props.onDiscard?.()}>
          Discard
        </Button>
        <Show when={props.status !== "streaming"}>
          <Button size="sm" icon="rotate-ccw" onClick={() => props.onRetry?.()}>
            Try again
          </Button>
        </Show>
        <Show when={canAccept()}>
          <Button size="sm" variant="primary" icon="check" onClick={() => props.onAccept?.()}>
            Accept
          </Button>
        </Show>
      </div>
    </div>
  )
})

export interface WritingAssistantPanelProps extends Omit<WritingSuggestionProps, "asked"> {
  /** What was asked last; the suggestion shows its label. */
  asked?: AssistAsk
  /** The wording; AI_COPY_DEFAULTS for what is left out. */
  copy?: Partial<AiCopy>
  /** The quick actions. Default AI_ACTIONS: those for a selection, or Continue writing at the cursor. */
  actions?: readonly AiActionSpec[]
  /** The person asked: a quick action, or what they typed (action "custom"). */
  onAsk?: (ask: AssistAsk) => void
}

export const WritingAssistantPanel = part<WritingAssistantPanelProps>("crow.writing-assistant-panel@1", (props) => {
  ensureCrowStyles()
  const [prompt, setPrompt] = createSignal("")
  const copy = (): Required<AiCopy> => ({ ...AI_COPY_DEFAULTS, ...props.copy })
  const actions = () => actionsFor(!!props.hasSelection, props.actions ?? AI_ACTIONS)
  let root: HTMLDivElement | undefined

  const ask = (e: SubmitEvent) => {
    e.preventDefault()
    const q = prompt().trim()
    if (q) props.onAsk?.({ action: "custom", instruction: q, label: q })
  }

  // Keep the keyboard in the panel as it changes under it: on the answer while it streams, then on Accept (or Try
  // again) once it ends. Only when the focus was in the panel, or lost with the part it was on.
  let before: AssistStatus | undefined
  createEffect(
    () => props.status,
    (s) => {
      const first = before === undefined
      before = s
      if (first || !root || s === "idle") return
      const active = root.ownerDocument.activeElement
      if (active && active !== root.ownerDocument.body && !root.contains(active)) return
      queueMicrotask(() => {
        if (!root) return
        const target =
          s === "streaming"
            ? root.querySelector<HTMLElement>(".cr-assist__suggestion")
            : (root.querySelector<HTMLElement>(".cr-assist__actions [data-variant=primary]") ??
              root.querySelector<HTMLElement>(".cr-assist__actions [data-variant=default]"))
        target?.focus()
      })
    },
  )

  const onKeyDown = (e: KeyboardEvent) => {
    // Mod+Enter accepts a finished answer.
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && props.status === "done" && props.text.trim()) {
      e.preventDefault()
      props.onAccept?.()
    }
  }

  return (
    <div
      ref={root}
      class="cr-assist__panel"
      role="group"
      aria-label={copy().label}
      data-part="writing-assistant-panel"
      data-status={props.status}
      onKeyDown={onKeyDown}
    >
      <Show
        when={props.status === "idle"}
        fallback={
          <WritingSuggestion
            status={props.status}
            text={props.text}
            error={props.error}
            asked={props.asked?.label}
            hasSelection={props.hasSelection}
            onStop={props.onStop}
            onRetry={props.onRetry}
            onAccept={props.onAccept}
            onDiscard={props.onDiscard}
          />
        }
      >
        <form class="cr-assist__ask" onSubmit={ask}>
          <div class="cr-assist__prompt">
            <TextField
              icon="sparkles"
              label={copy().label}
              placeholder={props.hasSelection ? copy().editPlaceholder : copy().writePlaceholder}
              value={prompt()}
              onChange={setPrompt}
            />
          </div>
          <Button type="submit" size="sm" variant="primary" disabled={!prompt().trim()}>
            Ask
          </Button>
        </form>
        <Show when={actions().length}>
          <div class="cr-assist__actions-list" role="group" aria-label="Quick actions">
            <For each={actions()}>
              {(a) => (
                <button
                  type="button"
                  class="cr-assist__action"
                  data-action={a.id}
                  onClick={() => props.onAsk?.({ action: a.id, instruction: a.instruction, label: a.label })}
                >
                  {a.label}
                </button>
              )}
            </For>
          </div>
        </Show>
      </Show>
    </div>
  )
})

/** What the overlay is placed against: an element, or anything with a box, such as a range of text. */
export type AssistAnchor = Element | { getBoundingClientRect(): DOMRect }

export interface WritingAssistantProps extends WritingAssistantPanelProps {
  open: boolean
  /** What it opens below: the text it is about. Not used for a sheet. */
  anchor?: AssistAnchor
  /** It should close: Escape, a swipe, or a press outside before anything was asked. */
  onClose?: () => void
  /** Where the focus goes when it closes; the editor. */
  finalFocus?: HTMLElement
}

/** Dismissals that would throw away an answer by accident: they are refused while one is under way or shown. */
const ACCIDENTAL = new Set(["outside-press", "focus-out", "window-blur"])

export const WritingAssistant = part<WritingAssistantProps>("crow.writing-assistant@1", (props) => {
  ensureCrowStyles()
  const copy = (): Required<AiCopy> => ({ ...AI_COPY_DEFAULTS, ...props.copy })
  return (
    <PopoverRoot
      open={props.open}
      presentation={sheetOr("popover")}
      // A popover leaves the editor usable, so the text can be read and scrolled; a sheet is modal.
      modal={phone() ? undefined : false}
      onOpenChange={(open: boolean, d: { reason: string; cancel: () => void }) => {
        if (open) return
        // Focus or the window leaving never closes it; a press outside does only before anything was asked.
        if (d.reason === "focus-out" || d.reason === "window-blur" || (ACCIDENTAL.has(d.reason) && props.status !== "idle")) {
          d.cancel()
          return
        }
        props.onClose?.()
      }}
    >
      <PopoverContent
        class="sp-ui sp-pop cr-assist"
        data-part="writing-assistant"
        aria-label={copy().label}
        anchor={props.anchor ?? null}
        side="bottom"
        align="start"
        sideOffset={8}
        collisionPadding={8}
        finalFocus={props.finalFocus ?? "none"}
      >
        <WritingAssistantPanel
          status={props.status}
          text={props.text}
          error={props.error}
          asked={props.asked}
          hasSelection={props.hasSelection}
          copy={props.copy}
          actions={props.actions}
          onAsk={props.onAsk}
          onStop={props.onStop}
          onRetry={props.onRetry}
          onAccept={props.onAccept}
          onDiscard={props.onDiscard}
        />
      </PopoverContent>
    </PopoverRoot>
  )
})
