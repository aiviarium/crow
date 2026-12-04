// Names for the things a link opens before their pages are known: a tab or title made from a notification, a pasted
// address or a palette result has only a ref with an id. Each kind says what it is called and, where the module has the
// thing, what its name is; the shell shows the name once it is there and the kind until then.

import type { RefLabel } from "@crow/kit"
import type { Api } from "../api"
import { kinds } from "./common"
import { titleOf } from "./messages"
import type { messagesStore } from "./messages-store"
import type { sourcesStore } from "./sources-store"

/**
 * Names read once from the hub, for kinds no store of the module holds. The first question starts the read and
 * answers nothing; the answer comes with `changed`, which redraws the places showing names. A read that fails is not
 * repeated: the kind's noun stands.
 */
function lazyNames(read: (id: string) => Promise<string | undefined>, changed: () => void) {
  const names = new Map<string, string>()
  const asked = new Set<string>()
  return (id: string): string | undefined => {
    const known = names.get(id)
    if (known || asked.has(id)) return known
    asked.add(id)
    void read(id)
      .then((name) => {
        if (name) {
          names.set(id, name)
          changed()
        }
      })
      .catch(() => {})
    return undefined
  }
}

export interface NameSources {
  api: Api
  ns: string
  /** Who a principal is, as a name. */
  person: (principal: string) => string
  hosts: { byId: (id: string) => { name: string } | undefined }
  messages: ReturnType<typeof messagesStore>
  sources: ReturnType<typeof sourcesStore>
  /** Redraws the places that show names. */
  changed: () => void
}

/** The resolvers of the console's kinds. */
export function refLabels(s: NameSources): RefLabel[] {
  const k = kinds(s.ns)
  const lazy = (read: (id: string) => Promise<string | undefined>) => lazyNames(read, s.changed)
  const space = lazy(async (id) => (await s.api.spaces.get(id)).name)
  const page = lazy(async (id) => (await s.api.documents.get(id)).title)
  const issue = lazy(async (id) => {
    const i = await s.api.issues.get(id)
    return `${i.key} ${i.title}`
  })
  // The list may not hold one a link names: read it once, and the store's change redraws the name. A redraw asks
  // again before the read is back, and one that can't be read keeps its noun.
  const askedConversations = new Set<string>()
  const conversation = (id: string) => {
    const c = s.messages.get(id)
    if (c) return titleOf(c, s.person, s.messages.me())
    if (!askedConversations.has(id)) {
      askedConversations.add(id)
      void s.messages.fetch(id)
    }
    return undefined
  }
  const named = (kind: string, noun: string, name?: (id: string) => string | undefined): RefLabel => ({
    id: `${kind}.name`,
    for: kind,
    noun,
    ...(name ? { name: (ref) => name(ref.id) } : {}),
  })
  return [
    named(k.host, "Host", (id) => s.hosts.byId(id)?.name),
    named(k.machine, "Machine"),
    named(k.service, "Service"),
    named(k.plugin, "Plugin"),
    named(k.job, "Job"),
    named(k.space, "Project", space),
    named(k.document, "Page", page),
    named(k.issue, "Issue", issue),
    named(k.conversation, "Conversation", conversation),
    named(k.message, "Message"),
    named(k.repository, "Repository", (id) => s.sources.repoState(id)?.repository?.name),
    named(k.change, "Change request", (id) => {
      const c = s.sources.change(id)
      return c ? `#${c.number} ${c.title}` : undefined
    }),
  ]
}
