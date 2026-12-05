// The agents' setup on the Rookery console's hosts: a host's Agents page, where its agent CLIs are installed through
// its profile and signed in, and the capabilities the agents' module uses to send people there.

import type { Api } from "@crow/console/api"
import { hostIdOf } from "@crow/console/caps"
import { type Caps, type Ctx, kinds } from "@crow/console/common"
import { atLeast } from "@crow/console/format"
import type { Ui } from "@crow/kit"
import { MANAGES_HOST, type ManagesHost, OPEN_AGENTS, type OpenAgents } from "../caps"
import { agentsView } from "./agents"

/** The id of a host's Agents page under the console's namespace. */
export const agentsPageId = (ns: string) => `${ns}.host.agents`

/**
 * Registers the setup for the console whose namespace is `ns` (its facet's name) and whose API `api` reaches. Its
 * nodes go when the handle is disposed; the result withdraws the capabilities.
 */
export function registerSetup(ui: Ui, api: Api, ns: string, caps?: Caps): () => void {
  const ctx: Ctx = { api, ui, ns, caps }
  const k = kinds
  const page = agentsPageId(ns)
  // A page of every host, with what is used on it, after its files and its desktop.
  ui.node({
    kind: "page",
    id: page,
    for: k.host,
    label: "Agents",
    icon: "bot",
    group: "Use",
    purpose: "browse",
    order: 3.2,
    render: agentsView(ctx),
  })
  // The start dialog sends people here to fix an agent that is signed out or missing.
  const stopOpen = caps?.provide<OpenAgents>(OPEN_AGENTS, (hex) => {
    ui.nav.open({ kind: k.host, id: hostIdOf(hex) }, { from: `${ns}.hosts`, page })
  })
  // An API key is offered only to those who may set one up: the person's level on the host, read when it is asked.
  const stopManages = caps?.provide<ManagesHost>(MANAGES_HOST, async (hex) => {
    try {
      return atLeast((await api.hosts.get(hostIdOf(hex))).level, "manage")
    } catch {
      return false
    }
  })
  return () => {
    stopOpen?.()
    stopManages?.()
  }
}
