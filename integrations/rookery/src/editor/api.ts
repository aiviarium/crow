// Ids and types of the editor and collab modules, so the console can use them without bundling ProseMirror or Yjs.

import type { Collab, colorFor, yjs } from "./collab"
import type { CollabBinding, createField } from "./field"
import type { DocProvider, ProviderOptions } from "./provider"

export type { ImageChoice, ImageSource } from "./blocks"
export type { Collab } from "./collab"
export type { FileChoice, Heading } from "./docs"
export type { CollabBinding, Features, Field, FieldOptions } from "./field"
export type { Mentionable, MentionSource } from "./mentions"
export type { FieldMenuItem } from "./menu"
export type { DocCache, DocProvider, ProviderOptions, SyncConnection, SyncState } from "./provider"

/** What the editor module provides. */
export interface EditorModule {
  createField: typeof createField
}

/** What the collab module provides: a field's binding to a shared document, and the Yjs to make documents with. */
export interface CollabModule {
  /** The binding a field's collab option takes. */
  bind(c: Collab): CollabBinding
  /** Yjs and its awareness. Documents and providers have to use this copy, the one the binding uses. */
  yjs: typeof yjs
  /** Keeps a document in step with the hub through a connection; the browser's cache keeps unconfirmed edits. */
  provider(o: ProviderOptions): DocProvider
  /** The colour a person's caret has, by their name. */
  colorFor: typeof colorFor
}

/** The editor module's id, next to the console module's (rookery.console.web → rookery.console.editor). */
export const editorModuleId = (consoleModuleId: string) => consoleModuleId.replace(/\.web$/, ".editor")

/** The collab module's id (rookery.console.web → rookery.console.collab). */
export const collabModuleId = (consoleModuleId: string) => consoleModuleId.replace(/\.web$/, ".collab")

/** The capability key the collab module provides under. */
export const collabKey = (facet: string) => `${facet}.collab`

/** The capability key the editor module provides under, for its facet (with any peer prefix). */
export const editorKey = (facet: string) => `${facet}.editor`
