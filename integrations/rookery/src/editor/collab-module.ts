// The collab module (Yjs, y-prosemirror), loaded lazily for shared documents after the editor module, whose
// ProseMirror it uses (shared.ts).

import type { ModuleHost } from "@aiviarium/sparrow-client"
import { type CollabModule, collabKey } from "./api"
import { collabPlugins, colorFor, yjs } from "./collab"
import { browserCache, DocProvider } from "./provider"

export default function register(host: ModuleHost): void {
  const module: CollabModule = {
    bind: (c) => ({ plugins: collabPlugins(c) }),
    yjs,
    provider: (o) => new DocProvider({ cache: browserCache(), ...o }),
    colorFor,
  }
  host.provide(collabKey(host.module.facet), module)
}
