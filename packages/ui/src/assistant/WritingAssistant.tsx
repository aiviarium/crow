// The writing assistant's parts. crow.writing-assistant@1 is the overlay an editor opens over the text it is about: a
// popover below the text, a bottom sheet on a phone. Inside it, crow.writing-assistant-panel@1 asks what to do (a
// prompt and the quick actions), then shows crow.writing-suggestion@1: the answer as it streams in, with Accept, Try
// again and Discard. The parts are controlled: the editor's plugin (assist-plugin.tsx) owns the session and the text.

import { Drawer } from "@base-ui/react/drawer"
import { Popover } from "@base-ui/react/popover"
import { Button, Icon, TextField, usePhone } from "@crow/kit"
import { type FormEvent, type KeyboardEvent as ReactKeyboardEvent, useCallback, useEffect, useRef, useState } from "react"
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
  const canAccept = props.status === "done" && props.text.trim() !== ""
  return (
    <div className="cr-assist__suggestion" data-part="writing-suggestion" data-status={props.status} tabIndex={-1}>
      <div className="cr-assist__head">
        <Icon name="sparkles" size="sm" />
        <span className="cr-assist__heading" role="status">
          {heading(props)}
        </span>
        {props.asked ? <span className="cr-assist__asked">{props.asked}</span> : null}
      </div>
      {props.text || props.status === "streaming" ? (
        <p className="cr-assist__text" aria-busy={props.status === "streaming"}>
          <span className="cr-assist__new">{props.text}</span>
          {props.status === "streaming" ? <span className="cr-assist__caret" aria-hidden="true" /> : null}
        </p>
      ) : null}
      {props.status === "done" && !props.text.trim() ? <p className="cr-assist__none">No suggestion came back</p> : null}
      {props.status === "error" ? <p className="cr-assist__error">{props.error || "Something went wrong"}</p> : null}
      <div className="cr-assist__actions">
        {props.status === "streaming" ? (
          <Button size="sm" variant="ghost" onClick={() => props.onStop?.()}>
            Stop
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" onClick={() => props.onDiscard?.()}>
          Discard
        </Button>
        {props.status !== "streaming" ? (
          <Button size="sm" icon="rotate-ccw" onClick={() => props.onRetry?.()}>
            Try again
          </Button>
        ) : null}
        {canAccept ? (
          <Button size="sm" variant="primary" icon="check" onClick={() => props.onAccept?.()}>
            Accept
          </Button>
        ) : null}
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
  const [prompt, setPrompt] = useState("")
  const copy: Required<AiCopy> = { ...AI_COPY_DEFAULTS, ...props.copy }
  const actions = actionsFor(!!props.hasSelection, props.actions ?? AI_ACTIONS)
  const rootRef = useRef<HTMLDivElement | null>(null)

  const ask = (e: FormEvent) => {
    e.preventDefault()
    const q = prompt.trim()
    if (q) props.onAsk?.({ action: "custom", instruction: q, label: q })
  }

  // Keep the keyboard in the panel as it changes under it: on the answer while it streams, then on Accept (or Try
  // again) once it ends. Only when the focus was in the panel, or lost with the part it was on (to the page, or to the
  // popup holding the panel, where Base UI puts it when the focused element goes away).
  const beforeRef = useRef<AssistStatus | undefined>(undefined)
  useEffect(() => {
    const first = beforeRef.current === undefined
    beforeRef.current = props.status
    const root = rootRef.current
    if (first || !root || props.status === "idle") return
    const active = root.ownerDocument.activeElement
    if (active && active !== root.ownerDocument.body && !root.contains(active) && !active.contains(root)) return
    const s = props.status
    queueMicrotask(() => {
      const el = rootRef.current
      if (!el) return
      const target =
        s === "streaming"
          ? el.querySelector<HTMLElement>(".cr-assist__suggestion")
          : (el.querySelector<HTMLElement>(".cr-assist__actions [data-variant=primary]") ??
            el.querySelector<HTMLElement>(".cr-assist__actions [data-variant=default]"))
      target?.focus()
    })
  }, [props.status])

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    // Mod+Enter accepts a finished answer.
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && props.status === "done" && props.text.trim()) {
      e.preventDefault()
      props.onAccept?.()
    }
  }

  return (
    <div
      ref={rootRef}
      className="cr-assist__panel"
      role="group"
      aria-label={copy.label}
      data-part="writing-assistant-panel"
      data-status={props.status}
      onKeyDown={onKeyDown}
    >
      {props.status === "idle" ? (
        <>
          <form className="cr-assist__ask" onSubmit={ask}>
            <div className="cr-assist__prompt">
              <TextField
                icon="sparkles"
                label={copy.label}
                placeholder={props.hasSelection ? copy.editPlaceholder : copy.writePlaceholder}
                value={prompt}
                onChange={setPrompt}
              />
            </div>
            <Button type="submit" size="sm" variant="primary" disabled={!prompt.trim()}>
              Ask
            </Button>
          </form>
          {actions.length > 0 ? (
            <div className="cr-assist__actions-list" role="group" aria-label="Quick actions">
              {actions.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className="cr-assist__action"
                  data-action={a.id}
                  onClick={() => props.onAsk?.({ action: a.id, instruction: a.instruction, label: a.label })}
                >
                  {a.label}
                </button>
              ))}
            </div>
          ) : null}
        </>
      ) : (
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
      )}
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
  const isPhone = usePhone()
  const copy: Required<AiCopy> = { ...AI_COPY_DEFAULTS, ...props.copy }

  const handleOpenChange = (open: boolean, details: { reason: string; cancel: () => void }) => {
    if (open) return
    // Focus or the window leaving never closes it; a press outside does only before anything was asked.
    if (
      details.reason === "focus-out" ||
      details.reason === "window-blur" ||
      (ACCIDENTAL.has(details.reason) && props.status !== "idle")
    ) {
      details.cancel()
      return
    }
    props.onClose?.()
  }

  const finalFocus = () => props.finalFocus ?? false

  // On a desktop the prompt takes the keyboard as soon as the popover is in the page, so what is typed straight after
  // Mod-J lands in it rather than in the editor (Base UI moves the focus a frame later).
  const focusPrompt = useCallback((popup: HTMLDivElement | null) => {
    popup?.querySelector<HTMLInputElement>(".cr-assist__prompt input")?.focus()
  }, [])

  const panel = (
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
  )

  if (isPhone) {
    return (
      <Drawer.Root
        open={props.open}
        swipeDirection="down"
        disablePointerDismissal={props.status !== "idle"}
        onOpenChange={handleOpenChange}
      >
        <Drawer.Portal>
          <Drawer.Backdrop className="sp-ui sp-scrim" />
          <Drawer.Viewport>
            <Drawer.Popup
              className="sp-ui sp-sheet sp-pop cr-assist"
              data-part="writing-assistant"
              data-presentation="sheet"
              aria-label={copy.label}
              finalFocus={finalFocus}
            >
              <Drawer.Content>{panel}</Drawer.Content>
            </Drawer.Popup>
          </Drawer.Viewport>
        </Drawer.Portal>
      </Drawer.Root>
    )
  }

  return (
    <Popover.Root
      open={props.open}
      // A popover leaves the editor usable, so the text can be read and scrolled; a sheet is modal.
      modal={false}
      onOpenChange={handleOpenChange}
    >
      <Popover.Portal>
        <Popover.Positioner anchor={props.anchor ?? null} side="bottom" align="start" sideOffset={8} collisionPadding={8}>
          <Popover.Popup
            ref={focusPrompt}
            className="sp-ui sp-pop cr-assist"
            data-part="writing-assistant"
            data-presentation="popover"
            aria-label={copy.label}
            finalFocus={finalFocus}
          >
            {panel}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
})
