// What Magpie's views work with: the console's context and the lazy editor modules its fields are drawn with.

import type { Ctx as ConsoleCtx } from "@crow/console/common"
import type { CollabModule, EditorModule } from "./editor/api"

export interface Ctx extends ConsoleCtx {
  /** Loads the rich-text editor's module, which is lazy; absent where the client can't load it. */
  editor?: () => Promise<EditorModule>
  /** Loads the collab module (Yjs), lazy too, for fields on shared documents; it loads the editor's first. */
  collab?: () => Promise<CollabModule>
  /** Called after a setting is saved, so what shows it (the hub's name) reads it again. */
  saved?: (namespace: string, key: string) => void
}
