// What the integration adds to the navigation: the Agents view of every machine's sessions, the agents of a project in
// its workbench, and a session's chat.

import type { CollectionNode, Item, Ref, Ui } from "@crow/kit"
import type { Hub } from "./hub"
import { kinds, nodeIds, PROJECT_KIND, sessionItemId } from "./names"
import { Directory, type Listed } from "./sessions"
import { ChatView } from "./views/chat"
import {
  inProject,
  renameSession,
  type SessionsCtx,
  sessionColumns,
  sessionFilters,
  sessionGroups,
  sessionItem,
  sessionSort,
} from "./views/sessions"

/** Registers the integration on a UI handle. Everything goes when the handle is disposed; the result stops the watches. */
export function registerAgents(ui: Ui, hub: Hub, ns: string): () => void {
  const directory = new Directory(hub)
  const ctx: SessionsCtx = { ui, ns, hub, directory }
  const ids = nodeIds(ns)
  const k = kinds(ns)

  // The collections read the directory; it tells them when it changed. A project's is one state per project.
  const projects = new Map<string, Ref>()
  const stopRefresh = directory.subscribe(() => {
    ui.nav.collection(ids.sessions)?.refresh()
    for (const p of projects.values()) ui.nav.collection(ids.projectSessions, p)?.refresh()
    // The Agents view's badge counts the sessions that wait for someone.
    ui.nav.refresh()
  })

  const items = (keep: (l: Listed) => boolean = () => true): Item[] =>
    directory
      .all()
      .filter(keep)
      .map((l) => sessionItem(ctx, l))
  const byItem = (it: Item) => directory.all().find((l) => sessionItemId(l.machine.facet, l.session.id) === it.id)
  const error = () => {
    const errs = directory.errors()
    // A machine that can't be reached while others list their sessions shows as missing sessions, not a failed list.
    if (!errs.length || errs.length < directory.machines().length) return undefined
    return { title: "Sessions could not be listed", detail: errs[0]!.error, retry: () => directory.retry() }
  }
  const shared: Pick<
    CollectionNode,
    "noun" | "columns" | "filters" | "sort" | "groupBy" | "search" | "loading" | "error" | "empty" | "ops"
  > = {
    noun: "session",
    columns: sessionColumns,
    filters: sessionFilters,
    sort: sessionSort,
    groupBy: sessionGroups,
    search: { placeholder: "Find a session" },
    loading: () => directory.loading(),
    error,
    empty: () => ({ title: "No agent sessions", icon: "bot" }),
    ops: {
      rename: async (it, label) => {
        const l = byItem(it)
        if (l) await renameSession(ctx, l.machine.facet, l.session.id, label)
      },
    },
  }

  const offs = [
    ui.node({
      kind: "collection",
      id: ids.sessions,
      label: "Agents",
      icon: "bot",
      show: "inline",
      limit: 50,
      items: () => items(),
      badge: () => directory.all().filter((l) => l.session.state === "waiting").length || undefined,
      ...shared,
    }),
    ui.node({
      kind: "collection",
      id: ids.projectSessions,
      for: PROJECT_KIND,
      label: "Agents",
      icon: "bot",
      purpose: "browse",
      order: 2,
      show: "inline",
      limit: 50,
      items: (_q, target) => {
        if (!target) return []
        projects.set(target.id, target)
        return items(inProject(target))
      },
      ...shared,
    }),
    ui.node({
      kind: "page",
      id: ids.chat,
      for: k.session,
      label: "Chat",
      icon: "message-square",
      fill: true,
      render: (p: { target: Ref }) => <ChatView ctx={ctx} target={p.target} />,
    }),
  ]
  directory.start()
  return () => {
    stopRefresh()
    directory.stop()
    for (const off of offs) off()
  }
}
