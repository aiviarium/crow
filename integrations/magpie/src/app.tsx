// Registers Magpie's pages, collections and panels in the hub's navigation tree, under Magpie's namespace.

import type { Api } from "@crow/console/api"
import { PERSON_NAME, type PersonName } from "@crow/console/caps"
import type { CodeModule } from "@crow/console/code"
import { type Caps, kinds, peopleOf } from "@crow/console/common"
import type { Ui } from "@crow/kit"
import { avatarUrl } from "./avatar"
import type { Ctx } from "./ctx"
import type { CollabModule, EditorModule } from "./editor/api"
import { accessPlace } from "./views/access"
import { documentsPlace, documentsStore } from "./views/documents"
import { hubName } from "./views/hubname"
import { issuesPlace } from "./views/issues"
import { issuesStore } from "./views/issues-store"
import { MeView, meActions } from "./views/me"
import { messagesPlace } from "./views/messages"
import { messagesStore } from "./views/messages-store"
import { refLabels } from "./views/names"
import { notifyPlace, notifyStore } from "./views/notify"
import { provideHubPrefs } from "./views/prefs"
import { projectsPlace } from "./views/projects"
import { settingsPages, settingsPlace } from "./views/settings"
import { sourcesPlace } from "./views/sources"
import { sourcesStore } from "./views/sources-store"
import { projectWidgets } from "./views/widgets"

/** The ids of Magpie's places under a namespace. */
export const placeIds = (ns: string) => ({
  projects: `${ns}.projects`,
  people: `${ns}.people`,
  groups: `${ns}.groups`,
  grants: `${ns}.grants`,
  me: `${ns}.me`,
  inbox: `${ns}.inbox`,
  messages: `${ns}.messages`,
  thread: `${ns}.thread`,
  notifications: `${ns}.notifications`,
})

export const TEAM = "Team"
/** The heading of the hub's pages in Settings (the shell's), after the app's own. */
export const HUB = "Hub"

/** Registers Magpie's views on a UI handle. Everything goes when the handle is disposed; the result stops the watches. */
export function registerMagpie(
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
  const k = kinds
  // The hub's name, which the shell shows; it is edited with Magpie's settings.
  const name = hubName(ctx, nameHub)
  ctx.saved = (namespace, key) => {
    if (namespace === "magpie" && key === "magpie.name") name.refresh()
  }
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
  const users = () => api.has("magpie.users")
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
  // The hub's settings and plugins are under the hub's heading in Settings, after the app's own pages: a page for each
  // category of settings, then the plugins.
  const settings = settingsPages(ctx, HUB, 10)
  void settings.sync()
  // Settings opens at the project the person is in: the workspace they were in before opening it. The
  // workbench shows Settings over the workspace, which stays the location; a layout that goes to Settings leaves the
  // place as it was.
  const followPlace = () => {
    if (ui.nav.location().stack[0]?.node === "settings") return
    const ws = ui.nav.workspace()
    const ref = ws?.ref
    const label = ws?.title || ref?.label || ref?.id || ""
    settingsPlace(ref?.kind === k.space ? { space: { id: ref.id, label } } : {})
  }
  const stopFollowing = ui.nav.subscribe(followPlace)
  // The shell shows the person by name. Only the hub's own Magpie describes them: one linked in through a peer serves
  // people of its own.
  let described: (() => void) | undefined
  let asked = 0
  const describeMe =
    nameHub && caps && api.has("magpie.users")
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
  // declares them. As with the person's name, only the hub's own Magpie does.
  const prefs = nameHub && caps ? provideHubPrefs(ctx, (p) => caps.provide("sparrow.hub.prefs", p)) : undefined
  const unwatchPrefs = prefs ? api.rpc.onChange(prefs.refresh) : undefined
  // The facets may not be known yet when the module registers.
  const unwatchName = api.rpc.onChange(name.refresh)
  // Other modules name people with it.
  const stopPersonName = caps?.provide<PersonName>(PERSON_NAME, peopleOf(ctx))

  // What a link's tab is called before its page is known: a notification opening a conversation.
  for (const r of refLabels({ api, person: peopleOf(ctx), messages, sources, changed: () => ui.nav.refresh() })) ui.refLabel(r)

  for (const w of projectWidgets(ctx)) ui.widget(w)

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

  if (api.has("magpie.spaces")) pp.reload()
  return () => {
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
    pp.stop()
    settings.dispose()
    unwatchMe?.()
    unwatchPrefs?.()
    unwatchName()
    prefs?.dispose()
    asked++
    described?.()
  }
}
