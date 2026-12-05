// The agents' setup module: mounted once for every rookery.console facet, beside the Rookery console, under the
// console's namespace, so its page is one of the console's hosts'.

import type { ModuleHost } from "@aiviarium/sparrow-client"
import { Api } from "@crow/console/api"
import { hostRpc } from "@crow/console/rpc"
import { namespaceOf, uiFor } from "@crow/kit"
import { installStyle } from "../style"
import { registerSetup } from "./app"

export default function register(host: ModuleHost): void {
  installStyle()
  const stop = registerSetup(uiFor(host), new Api(hostRpc(host)), namespaceOf(host.module.facet), {
    get: <T,>(key: string) => host.get<T>(key),
    on: <T,>(key: string, cb: (v: T | undefined) => void) => host.onCapability<T>(key, cb),
    provide: <T,>(key: string, v: T) => host.provide(key, v),
  })
  host.onDispose(stop)
}
