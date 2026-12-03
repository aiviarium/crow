// @crow/ui/editor-assistant: the writing assistant as a ProseMirror plugin, for any field that takes extra plugins.
// prosemirror-state and -view are peer dependencies: the bundle has to resolve them to the editor's own copy.

import { Plugin, PluginKey, TextSelection } from "prosemirror-state"
import { Decoration, DecorationSet } from "prosemirror-view"
import { type AssistantPluginOptions, type AssistState, makeAssistantPlugin } from "./assist-plugin"

export {
  type AssistantPluginOptions,
  type AssistRange,
  type AssistState,
  assistantState,
  closeAssistant,
  matchesShortcut,
  openAssistant,
} from "./assist-plugin"
export {
  AI_ACTIONS,
  AI_COPY_DEFAULTS,
  type AiAction,
  type AiActionSpec,
  type AiCopy,
  type AiHandler,
  type AiRequest,
} from "./types"

/** The writing assistant's plugin, made with the host's ProseMirror. */
export function assistantPlugin(opts: AssistantPluginOptions): Plugin<AssistState> {
  return makeAssistantPlugin({ Plugin, PluginKey, TextSelection, Decoration, DecorationSet }, opts)
}
