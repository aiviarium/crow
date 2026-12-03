// The writing assistant. Imports no ProseMirror at run time; the plugin on the host's copy is @crow/ui/editor-assistant.

export {
  type AssistantPluginOptions,
  type AssistProsemirror,
  type AssistRange,
  type AssistState,
  assistantState,
  closeAssistant,
  makeAssistantPlugin,
  matchesShortcut,
  openAssistant,
} from "./assist-plugin"
export {
  type AssistAsk,
  type AssistContext,
  type AssistSession,
  type AssistStatus,
  actionsFor,
  CONTEXT_AFTER,
  CONTEXT_BEFORE,
  createAssistSession,
  paragraphsOf,
  requestContext,
  type TextSource,
} from "./session"
export {
  AI_ACTIONS,
  AI_COPY_DEFAULTS,
  type AiAction,
  type AiActionSpec,
  type AiCopy,
  type AiHandler,
  type AiRequest,
} from "./types"
export {
  type AssistAnchor,
  WritingAssistant,
  WritingAssistantPanel,
  type WritingAssistantPanelProps,
  type WritingAssistantProps,
  WritingSuggestion,
  type WritingSuggestionProps,
} from "./WritingAssistant"
