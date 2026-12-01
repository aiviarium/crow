// The writing assistant's contract with the app: what it asks (AiRequest), who answers (AiHandler, a stream of text),
// and its wording (AiCopy). Ported from Nocturne's editor services unchanged, so a handler written for Nocturne works.

/** The quick actions, and `custom` for an instruction the person typed. */
export type AiAction = "improve" | "shorten" | "longer" | "continue" | "fix" | "summarize" | "translate" | "custom"

/** One request to the writing assistant. Nothing in the document changes until the person accepts the answer. */
export interface AiRequest {
  /** A quick action, or `custom` for the instruction the person typed. */
  action: AiAction
  /** What to do, in words (for quick actions, the assistant's own wording). */
  instruction: string
  /** The selected text; empty when asking at the cursor. */
  selection: string
  /** The document's text before the selection or cursor (at most a few thousand characters), as context. */
  before: string
  /** The document's text after it. */
  after: string
  /** Aborted when the person stops, discards or closes the suggestion. */
  signal: AbortSignal
}

/** Answers a writing assistant request with text deltas. */
export type AiHandler = (req: AiRequest) => AsyncIterable<string>

/** The writing assistant's wording, for apps that name it their own way. Every field is optional. */
export interface AiCopy {
  /** Its name: a toolbar's button, a "/" menu's item and the prompt's label. Default "Assist". */
  label?: string
  /** A "/" menu item's description. Default "Write or edit the text". */
  description?: string
  /** The "/" menu group it is listed in. Default "Assist". */
  group?: string
  /** The prompt's placeholder when text is selected. Default "Say how to change the selection…". */
  editPlaceholder?: string
  /** The prompt's placeholder at the cursor. Default "Say what to write…". */
  writePlaceholder?: string
}

/** The wording used for what an AiCopy leaves out. */
export const AI_COPY_DEFAULTS: Required<AiCopy> = {
  label: "Assist",
  description: "Write or edit the text",
  group: "Assist",
  editPlaceholder: "Say how to change the selection…",
  writePlaceholder: "Say what to write…",
}

/** A quick action the assistant offers. */
export interface AiActionSpec {
  id: Exclude<AiAction, "custom">
  label: string
  /** Sent as the request's instruction. */
  instruction: string
  /** Offered with a selection (true) or at the cursor (false). */
  selection: boolean
}

/** The quick actions offered by default. */
export const AI_ACTIONS: readonly AiActionSpec[] = [
  { id: "improve", label: "Improve writing", instruction: "Improve the writing. Keep its meaning.", selection: true },
  { id: "shorten", label: "Make shorter", instruction: "Make it shorter. Keep its meaning.", selection: true },
  { id: "longer", label: "Make longer", instruction: "Make it longer. Keep its meaning and tone.", selection: true },
  { id: "fix", label: "Fix spelling and grammar", instruction: "Fix spelling and grammar only.", selection: true },
  { id: "summarize", label: "Summarise", instruction: "Summarise it in a few sentences.", selection: true },
  { id: "translate", label: "Translate to English", instruction: "Translate it to English.", selection: true },
  { id: "continue", label: "Continue writing", instruction: "Continue the text from here.", selection: false },
]
