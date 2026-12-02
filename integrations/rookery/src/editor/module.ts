// The editor module, loaded lazily so ProseMirror loads only when a view first draws a field.

import type { ModuleHost } from "@aiviarium/sparrow-client"
import { type EditorModule, editorKey } from "./api"
import { createField } from "./field"
import { shareProsemirror } from "./shared"

// Before the collab module can load: it uses this module's ProseMirror.
shareProsemirror()

export default function register(host: ModuleHost): void {
  const module: EditorModule = { createField }
  host.provide(editorKey(host.module.facet), module)
}
