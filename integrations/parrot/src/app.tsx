// What the integration adds to the navigation: the Agents view of every machine's sessions, the agents of a project in
// its workbench, and a session's chat.

import type { CollectionNode, HubPrefs, Item, Ref, Ui } from "@crow/kit"
import { hostHexOf, PERSON_NAME, type PersonName } from "@crow/rookery/caps"
import { accountOf, ownerOf, principalLabel } from "./accounts"
import { MANAGES_HOST, type ManagesHost, OPEN_AGENTS, type OpenAgents, START_SESSION, type StartSession } from "./caps"
import { Checkouts } from "./checkout"
import { hostNodeOf } from "./host"
import { compatNote, type Hub } from "./hub"
import { kinds, nodeIds, PROJECT_KIND, sessionItemId } from "./names"
import { Providers } from "./providers"
import { Directory, type Listed } from "./sessions"
import { ChatView } from "./views/chat"
import {
  inProject,
  renameSession,
  sessionColumns,
  sessionFilters,
  sessionGroups,
  sessionItem,
  sessionSort,
} from "./views/sessions"
import { type AgentsCtx, Drawn, StartDialog, startCell } from "./views/start"
import { chatWidgets } from "./widgets"

/** What the integration uses of the client's capability bus: what other modules offer, and what it offers them. */
export interface Bus {
  get<T>(key: string): T | undefined
  provide<T>(key: string, v: T): () => void
}

/** Registers the integration on a UI handle. Everything goes when the handle is disposed; the result stops the watches. */
export function registerAgents(
  ui: Ui,
  hub: Hub,
  ns: string,
  prefs: () => HubPrefs | undefined = () => undefined,
  bus?: Bus,
): () => void {
  const directory = new Directory(hub)
  const providers = new Providers(hub)
  const checkouts = new Checkouts(hub)
  const ctx: AgentsCtx = {
    ui,
    ns,
    hub,
    directory,
    providers,
    checkouts,
    prefs,
    starting: startCell(),
    drawn: new Drawn(),
    // The setup module offers a host's Agents page while the Rookery console is on the page.
    openAgents(machine) {
      const hex = hostHexOf(hostNodeOf(machine) ?? "")
      const open = bus?.get<OpenAgents>(OPEN_AGENTS)
      return hex && open ? () => open(hex) : undefined
    },
    // A manager of the host sets up an API key there, which every person with use shares.
    async fixAccount(machine) {
      const hex = hostHexOf(hostNodeOf(machine) ?? "")
      const manages = bus?.get<ManagesHost>(MANAGES_HOST)
      const open = ctx.openAgents(machine)
      return hex && manages && open && (await manages(hex)) ? open : undefined
    },
    me: () => bus?.get<{ principal?: string }>("sparrow.hub.user")?.principal,
    person: (principal) => bus?.get<PersonName>(PERSON_NAME)?.(principal) ?? principalLabel(principal),
    agent(machine, id) {
      const p = providers.find(machine, id)
      const owner = ownerOf(p)
      return p ? { label: p.label, account: owner ? accountOf(owner, ctx.me(), ctx.person) : undefined } : undefined
    },
  }
  const ids = nodeIds(ns)
  const k = kinds(ns)

  // The collections read the directory; it tells them when it changed. A project's is one state per project.
  const projects = new Map<string, Ref>()
  const refreshLists = () => {
    tellUnreachable()
    ui.nav.collection(ids.sessions)?.refresh()
    for (const p of projects.values()) ui.nav.collection(ids.projectSessions, p)?.refresh()
    // The Agents view's badge counts the sessions that wait for someone.
    ui.nav.refresh()
  }
  // The agents' owners are in the rows, so a machine's agents arriving or changing redraws them too.
  const stopRefresh = (() => {
    const offs = [directory.subscribe(refreshLists), providers.subscribe(refreshLists)]
    return () => {
      for (const off of offs) off()
    }
  })()

  const items = (keep: (l: Listed) => boolean = () => true): Item[] =>
    directory
      .all()
      .filter(keep)
      .map((l) => sessionItem(ctx, l))
  const byItem = (it: Item) => directory.all().find((l) => sessionItemId(l.machine.facet, l.session.id) === it.id)
  // The machines that could not be listed, named with why.
  const unreachable = () => directory.errors().map((e) => `${e.machine.label}: ${e.error}`)
  const error = () => {
    // A hub whose only Parrot services are of a version Crow cannot use has no machines: say why, in Sparrow's words.
    const wrong = directory.problems().filter((p) => p.severity === "error")
    if (!directory.machines().length && wrong.length) {
      const [first, ...rest] = wrong.map((p) => compatNote(p).text)
      return { title: first!, detail: rest.join("\n") || undefined }
    }
    const errs = directory.errors()
    // Some machines failing while others list their sessions is not a failed list. With nothing to show, though, "No
    // agent sessions" would be false: say which machines could not be reached.
    if (!errs.length || (errs.length < directory.machines().length && directory.all().length)) return undefined
    return {
      title: errs.length < directory.machines().length ? "Some machines could not be listed" : "Sessions could not be listed",
      detail: unreachable().join("\n"),
      retry: () => directory.retry(),
    }
  }
  // And with sessions to show, once each time the set of machines that fail changes.
  let toldAbout = ""
  const tellUnreachable = () => {
    const names = directory
      .errors()
      .map((e) => e.machine.label)
      .sort()
      .join(", ")
    if (names === toldAbout) return
    toldAbout = names
    if (names && directory.all().length && directory.errors().length < directory.machines().length)
      ui.toast({ title: "Some machines are unreachable", description: `Sessions on ${names} are not shown.`, tone: "warn" })
  }
  const shared: Pick<
    CollectionNode,
    "noun" | "columns" | "filters" | "sort" | "groupBy" | "search" | "loading" | "error" | "empty"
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
  }
  // New session asks the list's layer for the start dialog; inside a project it starts there.
  const ops = (from: string): CollectionNode["ops"] => ({
    create: (target) => {
      const wrong = directory.problems().find((p) => p.severity === "error")
      if (directory.machines().length) ctx.starting.set({ from, project: target })
      else if (wrong)
        ui.toast({ title: "No machine runs a Parrot Crow can use", description: compatNote(wrong).text, tone: "danger" })
      else
        ui.toast({
          title: "No machine runs Parrot",
          description: "Sessions start on a machine with parrot serve on it.",
          tone: "warn",
        })
    },
    rename: async (it, label) => {
      const l = byItem(it)
      if (l) await renameSession(ctx, l.machine.facet, l.session.id, label)
    },
  })

  const offs: (() => void)[] = [
    ...(bus
      ? [
          bus.provide<StartSession>(START_SESSION, ({ host, provider }) => {
            const machine = directory.machines().find((m) => hostHexOf(hostNodeOf(m.facet) ?? "") === host)
            if (!machine) {
              ui.toast({
                title: "No Parrot on that host",
                description: "Sessions start on a host that runs Parrot.",
                tone: "warn",
              })
              return
            }
            // The dialog is drawn by the sessions list's layer, which draws while the list is shown: go there first.
            ui.nav.go(ids.sessions)
            ctx.starting.set({ from: ids.sessions, machine: machine.facet, provider })
          }),
        ]
      : []),
    ui.node({
      kind: "collection",
      id: ids.sessions,
      label: "Agents",
      icon: "bot",
      show: "inline",
      limit: 50,
      items: () => items(),
      badge: () => directory.all().filter((l) => l.session.state === "waiting").length || undefined,
      ops: ops(ids.sessions),
      layer: () => <StartDialog ctx={ctx} from={ids.sessions} />,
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
      ops: ops(ids.projectSessions),
      layer: (p: { target?: Ref }) => <StartDialog ctx={ctx} from={ids.projectSessions} project={p.target} />,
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
  for (const w of chatWidgets(ns)) offs.push(ui.widget(w))
  directory.start()
  return () => {
    stopRefresh()
    directory.stop()
    providers.stop()
    for (const off of offs) off()
  }
}
