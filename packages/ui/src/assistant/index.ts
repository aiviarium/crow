// The editor's writing assistant: its types, its parts (crow.writing-assistant@1 and the panel and suggestion inside
// it), the logic they run on, and makeAssistantPlugin for a page that brings its own ProseMirror. The plugin made with
// the host's ProseMirror is @crow/ui/editor-assistant (plugin.ts); this module imports no ProseMirror at run time.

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
