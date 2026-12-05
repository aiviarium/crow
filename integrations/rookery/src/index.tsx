// Rookery's web module: the entry the hub's client loads from the rookery.console facet's web.modules.

import type { ModuleHost } from "@aiviarium/sparrow-client"
import { Api } from "@crow/console/api"
import { type CodeModule, codeKey, codeModuleId } from "@crow/console/code"
import { lazyModule } from "@crow/console/lazy"
import { hostRpc } from "@crow/console/rpc"
import { installStyle } from "@crow/console/style"
import { namespaceOf, uiFor } from "@crow/kit"
import { registerConsole } from "./app"
import { rookeryHealth } from "./health"

export default function register(host: ModuleHost): void {
  installStyle()
  const caps = {
    get: <T,>(key: string) => host.get<T>(key),
    on: <T,>(key: string, cb: (v: T | undefined) => void) => host.onCapability<T>(key, cb),
    provide: <T,>(key: string, v: T) => host.provide(key, v),
  }
  const loadCode = lazyModule<CodeModule>(host, codeModuleId(host.module.id), codeKey(host.module.facet))
  const api = new Api(hostRpc(host))
  // What the shell's health page shows of this hub's Rookery.
  host.onDispose(host.provide(`crow.health:${host.module.facet}`, rookeryHealth(api)))
  host.onDispose(registerConsole(uiFor(host), api, namespaceOf(host.module.facet), caps, loadCode))
}
