// @crow/ui/editor-assistant: the writing assistant as a ProseMirror plugin, for any field that takes extra plugins.
//
// A Rookery field takes it through FieldOptions.plugins, after the field's own:
//
//   const m = await loadEditor() // the EditorModule offered under editorKey(facet)
//   m.createField(el, { features: { formatting: true, markdown: true }, plugins: [assistantPlugin({ handler })] })
//
// where `handler` is an AiHandler: (req) => AsyncIterable<string>, such as a call to Crow's model streaming its text.
// Mod-J opens it on the selection or at the cursor; openAssistant(field.view) opens it from a button. Accepted text
// is parsed with the field's own clipboardTextParser, so a Markdown field gets headings and lists.
//
// This module imports prosemirror-state and prosemirror-view, which are peer dependencies: the bundle that uses it
// must resolve them to the editor's copy. Rookery's editor module shares its copy on a global
// (SHARED_PROSEMIRROR in web/src/editor/shared.ts), so a bundle without ProseMirror points prosemirror-* there, as
// its collab module does. A page that loads ProseMirror itself can skip this module and call makeAssistantPlugin
// (exported from @crow/ui) with what it loaded.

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
