// The code module, loaded lazily so Monaco loads only when a view first draws an editor.

import type { ModuleHost } from "@aiviarium/sparrow-client"
import { type CodeModule, codeKey } from "./api"
import { createDiffEditor, createEditor, whenStarted } from "./editor"
import { attachLanguageServer, webSocketChannel } from "./lsp"

export default function register(host: ModuleHost): void {
  const module: CodeModule = {
    createEditor,
    createDiffEditor,
    attachLanguageServer: async (config) => {
      await whenStarted()
      return attachLanguageServer(config)
    },
    webSocketChannel,
  }
  host.provide(codeKey(host.module.facet), module)
}
