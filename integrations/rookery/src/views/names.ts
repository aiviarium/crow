// Names for the things a link opens before their pages are known: a tab or title made from a notification, a pasted
// address or a palette result has only a ref with an id. Each kind says what it is called and, where the module has the
// thing, what its name is; the shell shows the name once it is there and the kind until then.

import { kinds } from "@crow/console/common"
import type { RefLabel } from "@crow/kit"

/** The resolvers of Rookery's kinds; a host is named from the console's list of hosts. */
export function refLabels(hosts: { byId: (id: string) => { name: string } | undefined }): RefLabel[] {
  const k = kinds
  const named = (kind: string, noun: string, name?: (id: string) => string | undefined): RefLabel => ({
    id: `${kind}.name`,
    for: kind,
    noun,
    ...(name ? { name: (ref) => name(ref.id) } : {}),
  })
  return [
    named(k.host, "Host", (id) => hosts.byId(id)?.name),
    named(k.machine, "Machine"),
    named(k.service, "Service"),
    named(k.plugin, "Plugin"),
    named(k.job, "Job"),
  ]
}
