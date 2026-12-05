// Magpie's web module: mounted for every magpie.settings facet the hub offers (and a linked hub's under its peer
// prefix), with or without Rookery, under Magpie's namespace.

import type { ModuleHost } from "@aiviarium/sparrow-client"
import { Api } from "@crow/console/api"
import { type CodeModule, codeKey, codeModuleId } from "@crow/console/code"
import { MAGPIE_NS } from "@crow/console/common"
import { lazyModule } from "@crow/console/lazy"
import { hostRpc } from "@crow/console/rpc"
import { installStyle } from "@crow/console/style"
import { uiFor } from "@crow/kit"
import { registerMagpie } from "./app"
import { type CollabModule, collabKey, collabModuleId, type EditorModule, editorKey, editorModuleId } from "./editor/api"

export default function register(host: ModuleHost): void {
  installStyle()
  // The hub's name in the shell comes only from the hub's own Magpie: one linked into another hub through a peer
  // prefix leaves that hub's name alone.
  let named: (() => void) | undefined
  const nameHub = host.module.facet.includes("/")
    ? undefined
    : (name: string) => {
        named?.()
        named = name ? host.provide("sparrow.hub.name", name) : undefined
      }
  const caps = {
    get: <T,>(key: string) => host.get<T>(key),
    on: <T,>(key: string, cb: (v: T | undefined) => void) => host.onCapability<T>(key, cb),
    provide: <T,>(key: string, v: T) => host.provide(key, v),
  }
  const { id, facet } = host.module
  const loadEditor = lazyModule<EditorModule>(host, editorModuleId(id), editorKey(facet))
  // The collab module uses the editor module's ProseMirror, so the editor's loads first.
  const loadCollab = lazyModule<CollabModule>(host, collabModuleId(id), collabKey(facet), loadEditor)
  const loadCode = lazyModule<CodeModule>(host, codeModuleId(id), codeKey(facet))
  const stop = registerMagpie(
    uiFor(host, MAGPIE_NS),
    new Api(hostRpc(host)),
    MAGPIE_NS,
    nameHub,
    caps,
    loadEditor,
    loadCollab,
    loadCode,
  )
  host.onDispose(() => {
    named?.()
    stop()
  })
}
