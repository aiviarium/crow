// Registers the console's pages, collections and panels in the hub's navigation tree, under its facet's namespace.

import type { Api } from "@crow/console/api"
import type { CodeModule } from "@crow/console/code"
import { type Caps, type Ctx, kinds } from "@crow/console/common"
import type { CollectionNode, Purpose, Ui } from "@crow/kit"
import { hostViews } from "./views/host"
import { hostsPlace, hostsStore } from "./views/hosts"
import { auditPlace, jobsPlace, jobView } from "./views/jobs"
import { machinesPlace, provisionersPlace } from "./views/machines"
import { meshInvitesPlace, meshMembersPlace, meshPlace } from "./views/mesh"
import { refLabels } from "./views/names"
import { overviewPlace } from "./views/overview"
import { pluginsPlace, pluginView } from "./views/plugins"
import { profileView } from "./views/profile"
import { remoteDesktopView } from "./views/remotedesktop"
import { serverPage } from "./views/server"
import { hostServicesPlace, serviceRevisionsPlace, servicesPlace, servicesStore, serviceViews } from "./views/services"
import { sessionPage } from "./views/session"
import { hostVolumesPlace } from "./views/volumes"
import { dashboardWidgets } from "./views/widgets"

/** The ids of the console's places under a namespace. */
export const placeIds = (ns: string) => ({
  overview: `${ns}.overview`,
  hosts: `${ns}.hosts`,
  machines: `${ns}.machines`,
  services: `${ns}.services`,
  provisioners: `${ns}.provisioners`,
  mesh: `${ns}.mesh`,
  jobs: `${ns}.jobs`,
  audit: `${ns}.audit`,
  plugins: `${ns}.plugins`,
  server: `${ns}.server`,
  // Older ids, which links may still name.
  infrastructure: `${ns}.services`,
  activity: `${ns}.jobs`,
})

/** The heading of the hub's pages in Settings (the shell's), after the app's own. */
export const HUB = "Hub"
export const ACTIVITY = "Activity"

/** Registers the console on a UI handle. Everything goes when the handle is disposed; the result stops the watches. */
export function registerConsole(ui: Ui, api: Api, ns: string, caps?: Caps, code?: () => Promise<CodeModule>): () => void {
  const ctx: Ctx = { api, ui, ns, caps, code }
  const ids = placeIds(ns)
  const k = kinds
  const hosts = hostsStore(ctx)

  // Rookery's overview is a page of the hub's Settings, beside the hub's details, under the hub's heading after the
  // app's own pages.
  ui.node({
    kind: "page",
    id: ids.overview,
    label: "Rookery",
    icon: "bird",
    in: "settings",
    group: HUB,
    order: 80,
    keywords: ["overview", "hosts online"],
    render: overviewPlace(ctx, ids),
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
  // Machines lead Mesh, not under a "Rookery" heading: nodes are grouped by what they are.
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

  // What a link's tab is called before its page is known: a notification opening a host.
  for (const r of refLabels(hosts)) ui.refLabel(r)
  for (const w of dashboardWidgets(ctx, hosts)) ui.widget(w)

  const hv = hostViews(ctx, ids)
  // A host's ten pages in three groups: using it, running what is on it, and setting it up. Its lists are
  // collections of the host, the rest pages. Their purposes say where each goes in a workspace: what is used on it and
  // what runs there (sessions, files, services, volumes) to browse, its overview its home, its units, logs and actions
  // what operates it, and Set up what configures it. The groups stay the immersive renderer's headings.
  const host = [
    ["overview", "Overview", "activity", "Use", 0, hv.HostOverview],
    ["files", "Files", "folder", "Use", 2, hv.HostFiles],
    ["desktop", "Remote desktop", "monitor", "Use", 3, remoteDesktopView(ctx)],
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

  // The lists feed the collections' items even before they are opened.
  if (api.has("rookery.hosts")) void hosts.reload()
  if (api.has("rookery.services")) void services.reload()
  return () => {
    hosts.stop()
  }
}
