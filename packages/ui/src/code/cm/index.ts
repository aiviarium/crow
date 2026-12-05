// The code editor stack: one editor, diff and language server client on CodeMirror 6.

import type { CodeModule } from "./api"
import { createEditor } from "./editor"
import { attachLanguageServer, webSocketChannel } from "./lsp"
import { createDiffEditor } from "./merge"

export type * from "./api"
export { createEditor } from "./editor"
export { languageId } from "./languages"
export { attachLanguageServer, webSocketChannel } from "./lsp"
export { createDiffEditor, type DiffExtras, type DiffGap, type DiffHandle } from "./merge"
export { crowTheme, diffTheme } from "./theme"

/** The stack as the console's code module provides it. */
export const codeModule: CodeModule = {
  createEditor,
  createDiffEditor: (mount, options) => createDiffEditor(mount, options),
  attachLanguageServer,
  webSocketChannel,
}
