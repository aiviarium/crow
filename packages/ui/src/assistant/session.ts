// The assistant's logic apart from any editor: what text a request carries, which quick actions apply, how an
// answer splits into paragraphs, and a session that streams a handler's answer into cells the panel draws.

import { cell, StoreHub } from "@crow/kit"
import { AI_ACTIONS, type AiAction, type AiActionSpec, type AiHandler } from "./types"

/** How much of the document goes with a request, in characters, before and after what it is about. */
export const CONTEXT_BEFORE = 4000
export const CONTEXT_AFTER = 2000

/** The part of a ProseMirror node the context needs, so this module needs no ProseMirror. */
export interface TextSource {
  textBetween(from: number, to: number, blockSeparator?: string, leafText?: string): string
  content: { size: number }
}

/** The text a request is about: the range's own text, and some of the document on either side of it. */
export interface AssistContext {
  selection: string
  before: string
  after: string
}

/** The context of a range of a document; blocks are separated by a blank line. */
export function requestContext(doc: TextSource, from: number, to: number): AssistContext {
  const size = doc.content.size
  return {
    selection: doc.textBetween(from, to, "\n\n", " "),
    before: doc.textBetween(Math.max(0, from - CONTEXT_BEFORE), from, "\n\n", " "),
    after: doc.textBetween(to, Math.min(size, to + CONTEXT_AFTER), "\n\n", " "),
  }
}

/** The quick actions that apply: those for a selection, or those for the cursor. */
export function actionsFor(hasSelection: boolean, actions: readonly AiActionSpec[] = AI_ACTIONS): AiActionSpec[] {
  return actions.filter((a) => a.selection === hasSelection)
}

/** An answer as paragraphs: trailing space dropped, each line one paragraph, blank lines between them dropped. */
export function paragraphsOf(text: string): string[] {
  const t = text.replace(/\s+$/, "")
  if (!t) return []
  return t.split(/\n\s*\n|\n/).filter((p, i) => i === 0 || p.trim() !== "")
}

export type AssistStatus = "idle" | "streaming" | "done" | "error"

/** What was last asked: the action, the instruction sent, and the words shown for it. */
export interface AssistAsk {
  action: AiAction
  instruction: string
  label: string
}

export interface AssistSession {
  status: () => AssistStatus
  /** The answer so far. */
  text: () => string
  error: () => string
  asked: () => AssistAsk | undefined
  subscribe: (listener: () => void) => () => void
  version: () => number
  /** Asks the handler; a request already under way is aborted first. Resolves when the answer ends. */
  run(ask: AssistAsk, context: AssistContext): Promise<void>
  /** Asks again what was last asked, with the same context. */
  retry(): Promise<void>
  /** Stops the answer where it is, keeping what came. */
  stop(): void
  /** Aborts any request and forgets the answer. */
  reset(): void
}

/** A session streaming `handler`'s answers. `onError` hears what went wrong, for a toast. */
export function createAssistSession(handler: () => AiHandler, onError?: (message: string) => void): AssistSession {
  const hub = new StoreHub()
  const status = cell<AssistStatus>("idle", hub.notify)
  const text = cell("", hub.notify)
  const error = cell("", hub.notify)
  const asked = cell<AssistAsk | undefined>(undefined, hub.notify)
  let ctrl: AbortController | undefined
  let last: { ask: AssistAsk; context: AssistContext } | undefined

  const abort = () => {
    ctrl?.abort()
    ctrl = undefined
  }

  async function run(ask: AssistAsk, context: AssistContext): Promise<void> {
    abort()
    const mine = new AbortController()
    ctrl = mine
    last = { ask, context }
    asked.set(ask)
    status.set("streaming")
    text.set("")
    error.set("")
    let acc = ""
    try {
      for await (const chunk of handler()({
        ...context,
        action: ask.action,
        instruction: ask.instruction,
        signal: mine.signal,
      })) {
        if (mine.signal.aborted) return
        acc += chunk
        text.set(acc)
      }
      if (!mine.signal.aborted) status.set("done")
    } catch (e) {
      if (mine.signal.aborted) return
      const message = e instanceof Error ? e.message : String(e)
      status.set("error")
      error.set(message || "Something went wrong")
      onError?.(message)
    } finally {
      if (ctrl === mine) ctrl = undefined
    }
  }

  return {
    status: () => status.get(),
    text: () => text.get(),
    error: () => error.get(),
    asked: () => asked.get(),
    subscribe: hub.subscribe,
    version: hub.version,
    run,
    retry: () => (last ? run(last.ask, last.context) : Promise.resolve()),
    stop() {
      if (!ctrl) return
      abort()
      status.set("done")
    },
    reset() {
      abort()
      last = undefined
      status.set("idle")
      text.set("")
      error.set("")
      asked.set(undefined)
    },
  }
}
