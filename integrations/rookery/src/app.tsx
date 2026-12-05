// Registers the console's pages, collections and panels in the hub's navigation tree, under its facet's namespace.

import type { CollectionNode, Purpose, Ui } from "@crow/kit"
import { MANAGES_HOST, type ManagesHost, OPEN_AGENTS, type OpenAgents, PERSON_NAME, type PersonName } from "./agentcaps"
import type { Api } from "./api"
import { avatarUrl } from "./avatar"
import type { CodeModule } from "./code/api"
import type { CollabModule, EditorModule } from "./editor/api"
import { atLeast } from "./format"
import { accessPlace } from "./views/access"
import { agentsView } from "./views/agents"
import { type Caps, type Ctx, kinds, peopleOf } from "./views/common"
import { documentsPlace, documentsStore } from "./views/documents"
import { hostViews } from "./views/host"
import { hostsPlace, hostsStore } from "./views/hosts"
import { hubName } from "./views/hubname"
import { issuesPlace } from "./views/issues"
import { issuesStore } from "./views/issues-store"
import { auditPlace, jobsPlace, jobView } from "./views/jobs"
import { machinesPlace, provisionersPlace } from "./views/machines"
import { MeView, meActions } from "./views/me"
import { meshInvitesPlace, meshMembersPlace, meshPlace } from "./views/mesh"
import { messagesPlace } from "./views/messages"
import { messagesStore } from "./views/messages-store"
import { refLabels } from "./views/names"
import { notifyPlace, notifyStore } from "./views/notify"
import { overviewPlace } from "./views/overview"
import { pluginsPlace, pluginView } from "./views/plugins"
import { provideHubPrefs } from "./views/prefs"
import { profileView } from "./views/profile"
import { projectsPlace } from "./views/projects"
import { remoteDesktopView } from "./views/remotedesktop"
import { serverPage } from "./views/server"
import { hostServicesPlace, serviceRevisionsPlace, servicesPlace, servicesStore, serviceViews } from "./views/services"
import { sessionPage } from "./views/session"
import { settingsPages, settingsPlace } from "./views/settings"
import { sourcesPlace } from "./views/sources"
import { sourcesStore } from "./views/sources-store"
import { hostVolumesPlace } from "./views/volumes"
import { dashboardWidgets, projectWidgets } from "./views/widgets"

/** The ids of the console's places under a namespace. */
export const placeIds = (ns: string) => ({
  overview: `${ns}.overview`,
  hosts: `${ns}.hosts`,
  machines: `${ns}.machines`,
  projects: `${ns}.projects`,
  services: `${ns}.services`,
  provisioners: `${ns}.provisioners`,
  mesh: `${ns}.mesh`,
  people: `${ns}.people`,
  groups: `${ns}.groups`,
  grants: `${ns}.grants`,
  me: `${ns}.me`,
  jobs: `${ns}.jobs`,
  audit: `${ns}.audit`,
  plugins: `${ns}.plugins`,
  server: `${ns}.server`,
  inbox: `${ns}.inbox`,
  messages: `${ns}.messages`,
  thread: `${ns}.thread`,
  notifications: `${ns}.notifications`,
  // Older ids, which links may still name.
  infrastructure: `${ns}.services`,
  access: `${ns}.people`,
  activity: `${ns}.jobs`,
})

export const TEAM = "Team"
/** The heading of the hub's pages in Settings (the shell's), after the app's own. */
export const HUB = "Hub"
export const ACTIVITY = "Activity"

/** Registers the console on a UI handle. Everything goes when the handle is disposed; the result stops the watches. */
export function registerConsole(
  ui: Ui,
  api: Api,
  ns: string,
  nameHub?: (name: string) => void,
  caps?: Caps,
  editor?: () => Promise<EditorModule>,
  collab?: () => Promise<CollabModule>,
  code?: () => Promise<CodeModule>,
): () => void {
  const ctx: Ctx = { api, ui, ns, caps, editor, collab, code }
  const ids = placeIds(ns)
  const k = kinds(ns)
  const hosts = hostsStore(ctx)

  const name = hubName(ctx, nameHub)
  // Rookery's overview is a page of the hub's Settings, beside its settings and the hub's details, under the hub's
  // heading after the app's own pages.
  ui.node({
    kind: "page",
    id: ids.overview,
    label: "Rookery",
    icon: "bird",
    in: "settings",
    group: HUB,
    order: 80,
    keywords: ["overview", "hosts online", "hub name"],
    render: overviewPlace(ctx, ids, name),
    actions: () => (api.has("rookery.settings") ? [{ label: "Name this hub", run: () => void name.rename() }] : []),
  })
  // Machines, hosts and the infrastructure they run are in Mesh, beside the hub's own peers, with no heading of the
  // module's own: nodes are grouped by what they are, never by who adds them. Each list is a collection: the shell
  // draws it with its search, filters and actions; the module gives the items, columns and dialogs.
  const hp = hostsPlace(ctx, hosts)
  ui.node({
    kind: "collection",
    id: ids.hosts,
    label: "Hosts",
    icon: "server",
    in: "nodes",
    order: 1,
    noun: "host",
    show: "own",
    search: { placeholder: "Find a host" },
    when: hp.has,
    items: hp.items,
    columns: hp.columns,
    filters: hp.filters,
    actions: hp.actions,
    layer: hp.layer,
    loading: hp.loading,
    error: hp.error,
    badge: () => {
      const down = (hosts.value() ?? []).filter((h) => h.state !== "online" && h.state !== "pending").length
      return down ? { tone: "danger", label: down === 1 ? "A host is down" : `${down} hosts are down` } : undefined
    },
  })
  const services = servicesStore(ctx)
  const sp = servicesPlace(ctx, services)
  ui.node({
    kind: "collection",
    id: ids.services,
    label: "Services",
    icon: "boxes",
    in: "nodes",
    order: 2,
    noun: "service",
    show: "own",
    search: { placeholder: "Find a service" },
    when: sp.has,
    items: sp.items,
    columns: sp.columns,
    filters: sp.filters,
    actions: sp.actions,
    layer: sp.layer,
    loading: sp.loading,
    error: sp.error,
  })
  // The mesh is a page of its own; its members and its invites are lists beside it.
  const mesh = () => api.has("rookery.mesh")
  ui.node({
    kind: "page",
    id: ids.mesh,
    label: "Network",
    icon: "waypoints",
    in: "nodes",
    order: 3,
    when: mesh,
    render: meshPlace(ctx),
  })
  const mm = meshMembersPlace(ctx)
  ui.node({
    kind: "collection",
    id: `${ns}.mesh.members`,
    label: "Mesh members",
    icon: "monitor-smartphone",
    in: "nodes",
    order: 3.1,
    noun: "member",
    show: "own",
    layout: "table",
    search: { placeholder: "Find a member" },
    when: mm.has,
    items: mm.items,
    columns: mm.columns,
    filters: mm.filters,
    layer: mm.layer,
    loading: mm.loading,
    error: mm.error,
  })
  const mi = meshInvitesPlace(ctx)
  ui.node({
    kind: "collection",
    id: `${ns}.mesh.invites`,
    label: "Mesh invites",
    icon: "ticket",
    in: "nodes",
    order: 3.2,
    noun: "invite",
    show: "own",
    layout: "table",
    when: mi.has,
    items: mi.items,
    columns: mi.columns,
    filters: mi.filters,
    actions: mi.actions,
    layer: mi.layer,
    loading: mi.loading,
    error: mi.error,
  })
  const pv = provisionersPlace(ctx)
  ui.node({
    kind: "collection",
    id: ids.provisioners,
    label: "Provisioners",
    icon: "factory",
    in: "nodes",
    order: 2.5,
    noun: "provisioner",
    show: "own",
    layout: "table",
    search: { placeholder: "Find a provisioner" },
    when: pv.has,
    items: pv.items,
    columns: pv.columns,
    filters: pv.filters,
    layer: pv.layer,
    loading: pv.loading,
    error: pv.error,
  })
  // Machines lead Mesh; Projects are a top-level place of their own, first, not under a "Rookery" heading: much of
  // what the hub is lives in Rookery, so its name says nothing about where a thing is. A project is a workspace.
  const mp = machinesPlace(ctx)
  ui.node({
    kind: "collection",
    id: ids.machines,
    label: "Machines",
    icon: "container",
    in: "nodes",
    order: 0.5,
    noun: "machine",
    show: "own",
    search: { placeholder: "Find a machine" },
    when: mp.has,
    items: mp.items,
    columns: mp.columns,
    filters: mp.filters,
    actions: mp.actions,
    layer: mp.layer,
    loading: mp.loading,
    error: mp.error,
  })
  // The person's notifications: the inbox leads the views, its icon counting the unread ones.
  const notes = notifyStore(ctx)
  const np = notifyPlace(ctx, notes, ids.inbox)
  ui.node({
    kind: "collection",
    id: ids.inbox,
    label: "Inbox",
    icon: "inbox",
    order: -2,
    noun: "notification",
    show: "own",
    // A list on every screen: each notification's title and text, newest first.
    layout: "list",
    search: { placeholder: "Find a notification" },
    when: np.collection.has,
    items: np.collection.items,
    filters: np.collection.filters,
    actions: np.collection.actions,
    loading: np.collection.loading,
    error: np.collection.error,
    badge: np.collection.badge,
  })
  ui.node({
    kind: "page",
    id: `${ns}.notification.page`,
    for: k.notification,
    label: "Notification",
    icon: "bell",
    render: np.View,
    actions: np.actions,
  })
  ui.node({
    kind: "page",
    id: ids.notifications,
    label: "Notifications",
    icon: "bell",
    in: "settings",
    group: HUB,
    order: 13,
    keywords: ["mute", "notifications", "inbox", "system notifications"],
    when: np.collection.has,
    render: np.Settings,
  })
  // The collection reads the store, and the shell reads the badge and the names when it redraws.
  const stopNotes = notes.onChange(() => {
    ui.nav.collection(ids.inbox)?.refresh()
    ui.nav.refresh()
  })
  const pp = projectsPlace(ctx)
  ui.node({
    kind: "collection",
    id: ids.projects,
    label: "Projects",
    icon: "folder-kanban",
    order: -1,
    noun: "project",
    show: "own",
    search: { placeholder: "Find a team or project" },
    when: pp.has,
    items: pp.items,
    columns: pp.columns,
    filters: pp.filters,
    actions: pp.actions,
    layer: pp.layer,
    loading: pp.loading,
    error: pp.error,
  })
  // Pages people write together: the person's own (and their favourites) as a place of their own after Projects, and
  // each space's as a tree of its pages in the space.
  const docs = documentsStore(ctx)
  const dp = documentsPlace(ctx, docs)
  const docIds = { own: `${ns}.documents`, space: `${ns}.space.documents` }
  ui.node({
    kind: "collection",
    id: docIds.own,
    label: "Documents",
    icon: "file-text",
    order: -0.5,
    noun: "page",
    show: "own",
    keywords: ["pages", "notes", "wiki", "favourites"],
    search: { placeholder: "Search pages" },
    remote: true,
    when: dp.ownCollection.has,
    items: dp.ownCollection.items,
    loading: dp.ownCollection.loading,
    actions: dp.ownCollection.actions,
    ops: dp.ownCollection.ops,
    page: dp.ownCollection.page,
  })
  ui.node({
    kind: "page",
    id: `${ns}.document.page`,
    for: k.document,
    label: "Page",
    icon: "file-text",
    fill: true,
    render: dp.page.render,
    actions: dp.page.actions,
  })
  const unwatchDocs = docs.onChange(() => {
    ui.nav.collection(docIds.own)?.refresh()
    for (const t of dp.targets()) ui.nav.collection(docIds.space, t)?.refresh()
    // A page given its title: the trail and its tabs take it.
    ui.nav.refresh()
  })
  // Issues: each project's (with a key) as a list or a board, the person's own as a place of their own, and each
  // issue's page.
  const issues = issuesStore(ctx)
  const ip = issuesPlace(ctx, issues)
  const issueIds = { mine: `${ns}.issues`, space: `${ns}.space.issues` }
  ui.node({
    kind: "collection",
    id: issueIds.mine,
    label: "My issues",
    icon: "ticket",
    order: -0.4,
    noun: "issue",
    show: "own",
    forms: ["list", "board"],
    keywords: ["issues", "tasks", "tickets", "assigned", "board"],
    search: { placeholder: "Find an issue" },
    when: ip.has,
    items: ip.mineCollection.items,
    loading: ip.mineCollection.loading,
    error: ip.mineCollection.error,
    empty: ip.mineCollection.empty,
    groupBy: ip.mineCollection.groupBy,
    filters: ip.mineCollection.filters,
    sort: ip.mineCollection.sort,
    ops: ip.mineCollection.ops,
    layer: ip.Layer,
  })
  ui.node({
    kind: "page",
    id: `${ns}.issue.page`,
    for: k.issue,
    label: "Issue",
    icon: "ticket",
    render: ip.page.render,
    actions: ip.page.actions,
    layer: ip.Layer,
  })
  const unwatchIssues = issues.onChange(() => {
    ui.nav.collection(issueIds.mine)?.refresh()
    for (const t of ip.targets()) ui.nav.collection(issueIds.space, t)?.refresh()
    ui.nav.refresh()
  })
  // Messages: the person's direct and group conversations as a place of their own, each space's channels under it, a
  // conversation's page, and its threads in a panel.
  const messages = messagesStore(ctx)
  const msg = messagesPlace(ctx, messages, { thread: ids.thread })
  const messageIds = { own: ids.messages, space: `${ns}.space.channels` }
  ui.node({
    kind: "collection",
    id: messageIds.own,
    label: "Messages",
    icon: "messages-square",
    order: -0.45,
    noun: "conversation",
    show: "own",
    layout: "list",
    keywords: ["messages", "chat", "direct", "groups", "dm"],
    search: { placeholder: "Find a conversation" },
    when: msg.has,
    items: msg.ownCollection.items,
    loading: msg.ownCollection.loading,
    error: msg.ownCollection.error,
    empty: msg.ownCollection.empty,
    filters: msg.ownCollection.filters,
    actions: msg.ownCollection.actions,
    ops: msg.ownCollection.ops,
    badge: msg.ownCollection.badge,
    layer: msg.Layer,
  })
  ui.node({
    kind: "collection",
    id: messageIds.space,
    for: k.space,
    label: "Channels",
    icon: "hash",
    purpose: "browse",
    order: 0.65,
    noun: "channel",
    show: "own",
    layout: "list",
    keywords: ["messages", "chat", "channels"],
    search: { placeholder: "Find a channel" },
    when: msg.has,
    items: msg.spaceCollection.items,
    loading: msg.spaceCollection.loading,
    error: msg.spaceCollection.error,
    empty: msg.spaceCollection.empty,
    filters: msg.spaceCollection.filters,
    actions: msg.spaceCollection.actions,
    ops: msg.spaceCollection.ops,
    layer: msg.Layer,
  })
  ui.node({
    kind: "page",
    id: `${ns}.conversation.page`,
    for: k.conversation,
    label: "Conversation",
    icon: "messages-square",
    fill: true,
    render: msg.page.render,
    actions: msg.page.actions,
    layer: msg.Layer,
  })
  ui.node({
    kind: "page",
    id: `${ns}.message.page`,
    for: k.message,
    label: "Message",
    icon: "messages-square",
    render: msg.MessageLink,
  })
  ui.panel({ id: ids.thread, label: "Thread", icon: "messages-square", render: msg.ThreadView })
  const unwatchMessages = messages.onChange(() => {
    ui.nav.collection(messageIds.own)?.refresh()
    for (const t of msg.targets()) ui.nav.collection(messageIds.space, t)?.refresh()
    ui.nav.refresh()
  })
  // A notification may be about a message in a conversation the list doesn't hold yet.
  const stopNoteMessages = notes.onNew(() => void messages.refresh())
  // Sources: what each project works from, as its list; and a repository's pages, whichever version control system
  // holds it, with its change requests and revisions.
  const sources = sourcesStore(ctx)
  const srcs = sourcesPlace(ctx, sources)
  const sourceIds = { space: `${ns}.space.sources` }
  ui.node({
    kind: "collection",
    id: sourceIds.space,
    for: k.space,
    label: "Sources",
    icon: "layers",
    purpose: "browse",
    order: 0.55,
    noun: "source",
    show: "own",
    layout: "table",
    keywords: ["sources", "repositories", "code", "files", "folders", "version control"],
    when: srcs.has,
    items: srcs.spaceCollection.items,
    columns: srcs.spaceCollection.columns,
    loading: srcs.spaceCollection.loading,
    error: srcs.spaceCollection.error,
    empty: srcs.spaceCollection.empty,
    actions: srcs.spaceCollection.actions,
    ops: srcs.spaceCollection.ops,
    layer: srcs.Layer,
  })
  ui.node({
    kind: "page",
    id: `${ns}.repository.page`,
    for: k.repository,
    label: "Repository",
    icon: "layers",
    render: srcs.repository.render,
    actions: srcs.repository.actions,
    layer: srcs.Layer,
  })
  ui.node({
    kind: "page",
    id: `${ns}.change.page`,
    for: k.change,
    label: "Change request",
    icon: "git-pull-request",
    render: srcs.change.render,
    actions: srcs.change.actions,
    layer: srcs.Layer,
  })
  ui.node({
    kind: "page",
    id: `${ns}.revision.page`,
    for: k.revision,
    label: "Revision",
    icon: "history",
    render: srcs.revision.render,
    actions: srcs.revision.actions,
    layer: srcs.Layer,
  })
  const unwatchSources = sources.onChange(() => {
    for (const t of srcs.targets()) ui.nav.collection(sourceIds.space, t)?.refresh()
    ui.nav.refresh()
  })
  // Who may use the hub, and what happened on it: each a section of pages, which the shells list under its name.
  const users = () => api.has("rookery.users")
  const acc = accessPlace(ctx)
  ui.node({
    kind: "collection",
    id: ids.people,
    label: "People",
    icon: "users",
    group: TEAM,
    order: 5,
    noun: "person",
    when: acc.people.has,
    show: "own",
    layout: "table",
    search: { placeholder: "Find someone" },
    items: acc.people.items,
    columns: acc.people.columns,
    filters: acc.people.filters,
    actions: acc.people.actions,
    layer: acc.people.layer,
    loading: acc.people.loading,
    error: acc.people.error,
  })
  ui.node({
    kind: "collection",
    id: ids.groups,
    label: "Groups",
    icon: "contact",
    group: TEAM,
    order: 5.1,
    noun: "group",
    show: "own",
    search: { placeholder: "Find a group" },
    when: () => users() && acc.groups.admin(),
    items: acc.groups.items,
    columns: acc.groups.columns,
    ops: acc.groups.ops,
    layer: acc.groups.layer,
    loading: acc.groups.loading,
    error: acc.groups.error,
  })
  ui.node({
    kind: "collection",
    id: ids.grants,
    label: "Grants",
    icon: "key",
    group: TEAM,
    order: 5.2,
    noun: "grant",
    show: "own",
    layout: "table",
    when: () => users() && acc.groups.admin(),
    items: acc.grants.items,
    columns: acc.grants.columns,
    filters: acc.grants.filters,
    actions: acc.grants.actions,
    layer: acc.grants.layer,
    loading: acc.grants.loading,
    error: acc.grants.error,
  })
  ui.node({
    kind: "page",
    id: ids.me,
    label: "You",
    icon: "user",
    group: TEAM,
    order: 5.3,
    when: users,
    render: () => <MeView ctx={ctx} />,
    actions: () => meActions(ctx),
  })
  const jp = jobsPlace(ctx)
  ui.node({
    kind: "collection",
    id: ids.jobs,
    label: "Jobs",
    icon: "zap",
    group: ACTIVITY,
    order: 7,
    noun: "job",
    show: "own",
    layout: "table",
    search: { placeholder: "Find a job" },
    when: jp.has,
    items: jp.items,
    columns: jp.columns,
    filters: jp.filters,
    layer: jp.layer,
    loading: jp.loading,
    error: jp.error,
  })
  const ap = auditPlace(ctx)
  ui.node({
    kind: "collection",
    id: ids.audit,
    label: "Audit",
    icon: "scroll-text",
    group: ACTIVITY,
    order: 7.1,
    noun: "entry",
    show: "own",
    layout: "table",
    search: { placeholder: "Find in the audit record" },
    when: ap.has,
    items: ap.items,
    columns: ap.columns,
    filters: ap.filters,
    layer: ap.layer,
    loading: ap.loading,
    error: ap.error,
  })
  // The hub's settings and plugins are under the hub's heading in Settings, after the app's own pages: a page for each
  // category of settings, then the plugins.
  const settings = settingsPages(ctx, hosts, HUB, 10)
  void settings.sync()
  // Settings opens at the machine or project the person is in: the workspace they were in before opening it. The
  // workbench shows Settings over the workspace, which stays the location; a layout that goes to Settings leaves the
  // place as it was.
  const followPlace = () => {
    if (ui.nav.location().stack[0]?.node === "settings") return
    const ws = ui.nav.workspace()
    const ref = ws?.ref
    const label = ws?.title || ref?.label || ref?.id || ""
    settingsPlace(
      ref?.kind === k.host
        ? { host: { id: ref.id.replace(/-/g, ""), label } }
        : ref?.kind === k.space
          ? { space: { id: ref.id, label } }
          : {},
    )
  }
  const stopFollowing = ui.nav.subscribe(followPlace)
  // Plugins open as things of their own; the sources they come from are a list beside them.
  const plp = pluginsPlace(ctx)
  ui.node({
    kind: "collection",
    id: ids.plugins,
    label: "Plugins",
    icon: "puzzle",
    in: "settings",
    group: HUB,
    order: 11,
    keywords: ["install", "extensions", "uninstall"],
    noun: "plugin",
    show: "own",
    search: { placeholder: "Find a plugin" },
    when: plp.has,
    items: plp.items,
    columns: plp.columns,
    filters: plp.filters,
    actions: plp.actions,
    layer: plp.layer,
    loading: plp.loading,
    error: plp.error,
  })
  ui.node({
    kind: "collection",
    id: `${ns}.plugins.sources`,
    label: "Plugin sources",
    icon: "package",
    in: "settings",
    group: HUB,
    order: 12,
    keywords: ["registry", "repository", "install"],
    noun: "source",
    show: "own",
    layout: "table",
    search: { placeholder: "Find a source" },
    when: plp.sources.has,
    items: plp.sources.items,
    columns: plp.sources.columns,
    filters: plp.sources.filters,
    actions: plp.sources.actions,
    layer: plp.sources.layer,
    loading: plp.sources.loading,
    error: plp.sources.error,
  })

  // The server: its version, upgrading it and the web build the hub serves, after the plugins.
  ui.node({
    kind: "page",
    id: ids.server,
    label: "Server",
    icon: "server",
    in: "settings",
    group: HUB,
    order: 13,
    keywords: ["upgrade", "update", "version", "release", "web build"],
    when: () => api.has("rookery.server"),
    render: serverPage(ctx),
  })

  // The shell shows the person by name. Only the hub's own Rookery describes them: one linked in through a peer serves
  // people of its own.
  let described: (() => void) | undefined
  let asked = 0
  const describeMe =
    nameHub && caps && api.has("rookery.users")
      ? () => {
          const n = ++asked
          api.users
            .me()
            .then(async ({ user: u }) => {
              const avatar = u.avatar ? await avatarUrl(api, u.avatar) : undefined
              if (n !== asked) return
              described?.()
              described = caps.provide("sparrow.hub.user", {
                principal: u.principal,
                name: u.name || undefined,
                handle: u.handle || undefined,
                avatar,
              })
            })
            .catch(() => {})
        }
      : undefined
  ctx.describeMe = describeMe
  describeMe?.()
  // The console can start before the hub answers, so it asks again when the connection comes back.
  const unwatchMe = describeMe ? api.rpc.onChange(describeMe) : undefined
  // The shell keeps the person's arrangement of the navigation (and the like) in their settings on this hub, where it
  // declares them. As with the person's name, only the hub's own Rookery does.
  const prefs = nameHub && caps ? provideHubPrefs(ctx, (p) => caps.provide("sparrow.hub.prefs", p)) : undefined
  const unwatchPrefs = prefs ? api.rpc.onChange(prefs.refresh) : undefined
  // Parrot's start dialog sends people here to fix an agent that is signed out or missing.
  const stopOpenAgents = caps?.provide<OpenAgents>(OPEN_AGENTS, (hex) => {
    const id = hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5")
    ui.nav.open({ kind: k.host, id }, { from: `${ns}.hosts`, page: `${ns}.host.agents` })
  })

  // Parrot offers to set up an API key only to those who may: the person's level on the host, read when it is asked.
  const stopManages = caps?.provide<ManagesHost>(MANAGES_HOST, async (hex) => {
    const id = hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5")
    try {
      return atLeast((await api.hosts.get(id)).level, "manage")
    } catch {
      return false
    }
  })

  // Parrot names the owner of an account with it.
  const stopPersonName = caps?.provide<PersonName>(PERSON_NAME, peopleOf(ctx))

  // What a link's tab is called before its page is known: a notification opening a conversation or a host.
  for (const r of refLabels({
    api,
    ns,
    person: peopleOf(ctx),
    hosts,
    messages,
    sources,
    changed: () => ui.nav.refresh(),
  }))
    ui.refLabel(r)

  // Rookery's widgets, for Home and the dashboards of other areas, and for a project's overview.
  for (const w of [...dashboardWidgets(ctx, hosts), ...projectWidgets(ctx)]) ui.widget(w)

  const hv = hostViews(ctx, ids)
  // A host's eleven pages in three groups: using it, running what is on it, and setting it up. Its lists are
  // collections of the host, the rest pages. Their purposes say where each goes in a workspace: what is used on it and
  // what runs there (sessions, files, services, volumes) to browse, its overview its home, its units, logs and actions
  // what operates it, and Set up what configures it. The groups stay the immersive renderer's headings.
  const host = [
    ["overview", "Overview", "activity", "Use", 0, hv.HostOverview],
    ["files", "Files", "folder", "Use", 2, hv.HostFiles],
    ["desktop", "Remote desktop", "monitor", "Use", 3, remoteDesktopView(ctx)],
    ["agents", "Agents", "bot", "Use", 3.2, agentsView(ctx)],
    ["profile", "Profile", "file-cog", "Set up", 7, profileView(ctx)],
  ] as const
  // The desktop is one big thing; the other pages keep the immersive renderer's reading column. Picked from a rail it
  // opens beside what is being worked on, in a group of its own, rather than in its place.
  const fills = new Set(["desktop"])
  const purposeOf = (group: string): Purpose => (group === "Use" ? "browse" : group === "Run" ? "operate" : "configure")
  for (const [id, label, icon, group, order, render] of host)
    ui.node({
      kind: "page",
      id: `${ns}.host.${id}`,
      for: k.host,
      label,
      icon,
      group,
      purpose: id === "overview" ? "home" : purposeOf(group),
      order,
      fill: fills.has(id),
      ...(fills.has(id) ? { opens: "split" as const } : {}),
      render,
    })
  const hostList = (
    id: string,
    label: string,
    icon: string,
    group: string,
    order: number,
    spec: Omit<CollectionNode, "kind" | "id" | "label" | "icon" | "group" | "purpose" | "order" | "for" | "show">,
  ) =>
    ui.node({
      kind: "collection",
      id: `${ns}.host.${id}`,
      for: k.host,
      label,
      icon,
      group,
      purpose: purposeOf(group),
      order,
      show: "own",
      ...spec,
    })
  hostList("sessions", "Sessions", "square-terminal", "Use", 1, hv.HostSessions)
  hostList("units", "Units", "cog", "Run", 4, { layout: "table", ...hv.HostUnits })
  ui.node({
    kind: "page",
    id: `${ns}.host.logs`,
    for: k.host,
    label: "Logs",
    icon: "logs",
    group: "Run",
    purpose: "operate",
    order: 5,
    ...hv.HostLogs,
  })
  hostList("actions", "Actions", "zap", "Run", 6, { layout: "table", ...hv.HostActions })
  hostList("access", "Access", "key", "Set up", 8, { layout: "table", ...hv.HostAccess })
  // A host's services and volumes are collections for the host, after its remote desktop and before its units.
  const hsp = hostServicesPlace(ctx, services)
  ui.node({
    kind: "collection",
    id: `${ns}.host.services`,
    for: k.host,
    label: "Services",
    icon: "boxes",
    group: "Run",
    purpose: "browse",
    order: 3.5,
    noun: "service",
    show: "own",
    search: { placeholder: "Find a service" },
    when: hsp.has,
    items: hsp.items,
    columns: hsp.columns,
    filters: hsp.filters,
    actions: hsp.actions,
    layer: hsp.layer,
    loading: hsp.loading,
    error: hsp.error,
    empty: hsp.empty,
  })
  const hvp = hostVolumesPlace(ctx)
  ui.node({
    kind: "collection",
    id: `${ns}.host.volumes`,
    for: k.host,
    label: "Volumes",
    icon: "hard-drive",
    group: "Run",
    purpose: "browse",
    order: 3.6,
    noun: "volume",
    show: "own",
    layout: "table",
    search: { placeholder: "Find a volume" },
    when: hvp.has,
    items: hvp.items,
    columns: hvp.columns,
    actions: hvp.actions,
    layer: hvp.layer,
    loading: hvp.loading,
    error: hvp.error,
    empty: hvp.empty,
  })
  // Folders open in place in a host's Files (a folder ref, from an older link, shows that folder's tree); a file is a
  // segment of its own, and a unit opens in a panel beside the list.
  ui.node({ kind: "page", id: `${ns}.folder.files`, for: k.folder, label: "Files", icon: "folder", render: hv.FolderFiles })
  ui.node({ kind: "page", id: `${ns}.file.edit`, for: k.file, label: "File", icon: "file-text", fill: true, render: hv.FileView })
  ui.panel({ id: `${ns}.file`, label: "File", icon: "file-text", render: hv.FilePanel })
  ui.panel({ id: `${ns}.unit`, label: "Unit", icon: "cog", render: hv.UnitPanel })
  const sv = serviceViews(ctx, ids)
  const service = [
    ["overview", "Overview", "activity", sv.ServiceOverview],
    ["settings", "Settings", "sliders", sv.ServiceSettings],
    ["logs", "Logs", "logs", sv.ServiceLogs],
  ] as const
  service.forEach(([id, label, icon, render], order) => {
    ui.node({ kind: "page", id: `${ns}.service.${id}`, for: k.service, label, icon, order, render })
  })
  ui.node({
    kind: "page",
    id: `${ns}.service.terminal`,
    for: k.service,
    label: "Terminal",
    icon: "terminal",
    order: service.length,
    fill: true,
    ...sv.terminal,
  })
  // Its revisions come after its settings, where they are saved.
  const rp = serviceRevisionsPlace(ctx)
  ui.node({
    kind: "collection",
    id: `${ns}.service.revisions`,
    for: k.service,
    label: "Revisions",
    icon: "history",
    order: 1.5,
    noun: "revision",
    show: "own",
    layout: "table",
    when: rp.has,
    items: rp.items,
    columns: rp.columns,
    layer: rp.layer,
    loading: rp.loading,
    error: rp.error,
  })
  ui.node({
    kind: "page",
    id: `${ns}.session.terminal`,
    for: k.session,
    label: "Session",
    icon: "square-terminal",
    fill: true,
    ...sessionPage(ctx),
  })
  const jv = jobView(ctx)
  ui.node({ kind: "page", id: `${ns}.job.detail`, for: k.job, label: "Job", icon: "zap", render: jv.render, actions: jv.actions })
  ui.node({
    kind: "collection",
    id: `${ns}.group.members`,
    for: k.group,
    label: "Members",
    icon: "users",
    noun: "member",
    show: "own",
    layout: "table",
    search: { placeholder: "Find a member" },
    items: acc.members.items,
    columns: acc.members.columns,
    actions: acc.members.actions,
    layer: acc.members.layer,
    loading: acc.members.loading,
    error: acc.members.error,
  })
  const plv = pluginView(ctx)
  ui.node({
    kind: "page",
    id: `${ns}.plugin.detail`,
    for: k.plugin,
    label: "Plugin",
    icon: "puzzle",
    render: plv.render,
    actions: plv.actions,
  })
  // A space's pages: its overview, its home, and its members (the grants on it), what there is to browse in it, so a
  // project is a workspace. Its settings are in Settings, at its level.
  ui.node({
    kind: "page",
    id: `${ns}.space.overview`,
    for: k.space,
    label: "Overview",
    icon: "activity",
    purpose: "home",
    order: 0,
    render: pp.views.SpaceOverview,
    actions: pp.overview.actions,
    layer: pp.overview.layer,
  })
  ui.node({
    kind: "collection",
    id: docIds.space,
    for: k.space,
    label: "Documents",
    icon: "file-text",
    purpose: "browse",
    order: 0.5,
    noun: "page",
    show: "inline",
    limit: 12,
    search: { placeholder: "Search pages" },
    remote: true,
    when: dp.spaceCollection.has,
    items: dp.spaceCollection.items,
    loading: dp.spaceCollection.loading,
    error: dp.spaceCollection.error,
    actions: dp.spaceCollection.actions,
    ops: dp.spaceCollection.ops,
    page: dp.spaceCollection.page,
  })
  ui.node({
    kind: "collection",
    id: issueIds.space,
    for: k.space,
    label: "Issues",
    icon: "ticket",
    purpose: "browse",
    order: 0.6,
    noun: "issue",
    show: "own",
    forms: ["list", "board"],
    search: { placeholder: "Find an issue" },
    when: ip.has,
    items: ip.spaceCollection.items,
    loading: ip.spaceCollection.loading,
    error: ip.spaceCollection.error,
    empty: ip.spaceCollection.empty,
    groupBy: ip.spaceCollection.groupBy,
    filters: ip.spaceCollection.filters,
    sort: ip.spaceCollection.sort,
    actions: ip.spaceCollection.actions,
    groupActions: ip.spaceCollection.groupActions,
    ops: ip.spaceCollection.ops,
    layer: ip.Layer,
  })
  ui.node({
    kind: "collection",
    id: `${ns}.space.members`,
    for: k.space,
    label: "Members",
    icon: "users",
    purpose: "browse",
    order: 1,
    noun: "member",
    show: "own",
    layout: "table",
    search: { placeholder: "Find a member" },
    items: pp.members.items,
    columns: pp.members.columns,
    filters: pp.members.filters,
    actions: pp.members.actions,
    layer: pp.members.layer,
    loading: pp.members.loading,
    error: pp.members.error,
  })

  // The lists feed the collections' items even before they are opened.
  if (api.has("rookery.hosts")) void hosts.reload()
  if (api.has("rookery.spaces")) pp.reload()
  if (api.has("rookery.services")) void services.reload()
  return () => {
    stopOpenAgents?.()
    stopManages?.()
    stopPersonName?.()
    stopFollowing()
    unwatchDocs()
    unwatchIssues()
    unwatchMessages()
    unwatchSources()
    sources.stop()
    stopNoteMessages()
    messages.stop()
    issues.stop()
    docs.stop()
    dp.stop()
    stopNotes()
    np.stop()
    notes.stop()
    hosts.stop()
    pp.stop()
    settings.dispose()
    unwatchMe?.()
    unwatchPrefs?.()
    prefs?.dispose()
    asked++
    described?.()
  }
}
