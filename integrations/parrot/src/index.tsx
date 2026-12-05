// Parrot's web module: mounted once while the hub has any facet that implements parrot.agents@1, one per machine.

import type { ModuleHost } from "@aiviarium/sparrow-client"
import { type HubPrefs, namespaceOf, uiFor } from "@crow/kit"
import { registerAgents } from "./app"
import { parrotHealth } from "./health"
import { hostHub } from "./hub"
import { installStyle } from "./style"

export default function register(host: ModuleHost): void {
  installStyle()
  const hub = hostHub(host)
  // What the shell's health page shows of the hub's Parrot services.
  host.onDispose(host.provide(`crow.health:${host.module.facet}`, parrotHealth(hub)))
  const stop = registerAgents(uiFor(host), hub, namespaceOf(host.module.facet), () => host.get<HubPrefs>("sparrow.hub.prefs"), {
    get: (key) => host.get(key),
    provide: (key, v) => host.provide(key, v),
  })
  host.onDispose(stop)
}
