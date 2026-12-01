// What the console adds to the hub's UI: its pages and collections in the navigation tree, the pages of its refs,
// and panels. Every id is under the
// module's namespace, its facet's name (docs/ui.md 1.2).

import type { Item, MenuItem, Ref, Tone, Ui } from "@crow/kit"
import type { JSX } from "@solidjs/web"
import type { Api } from "./api"
import { avatarUrl } from "./avatar"
import type { CodeModule } from "./code/api"
import type { CollabModule, EditorModule } from "./editor/api"
import { accessPlace, groupView } from "./views/access"
import { type Caps, type Ctx, kinds } from "./views/common"
import { hostViews } from "./views/host"
import { hostsPlace, hostsStore } from "./views/hosts"
import { hubName } from "./views/hubname"
import { auditPlace, jobsPlace, jobView } from "./views/jobs"
import { machinesPlace, provisionersPlace } from "./views/machines"
import { MeView } from "./views/me"
import { meshPlace } from "./views/mesh"
import { overviewPlace } from "./views/overview"
import { pluginsPlace, pluginView } from "./views/plugins"
import { profileView } from "./views/profile"
import { projectsPlace } from "./views/projects"
import { remoteDesktopView } from "./views/remotedesktop"
import { hostServicesView, servicesPlace, servicesStore, serviceViews } from "./views/services"
import { sessionView } from "./views/session"
import { SettingsPage, showAppLevel } from "./views/settings"
import { hostVolumesView } from "./views/volumes"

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
  settings: `${ns}.settings`,
  plugins: `${ns}.plugins`,
  // Older ids, which links may still name.
  infrastructure: `${ns}.services`,
  access: `${ns}.people`,
  activity: `${ns}.jobs`,
})

/** A row the console's lists hand out, as an item of a navigation collection. */
type Rec = { id: string; label: string; icon?: string; tone?: Tone; meta?: string; ref?: Ref; menu?: MenuItem[] }
const toItem = (r: Rec): Item => ({
  id: r.id,
  label: r.label,
  ...(r.icon ? { icon: r.icon } : {}),
  ...(r.meta ? { meta: r.meta } : {}),
  ...(r.ref ? { ref: r.ref } : {}),
  ...(r.menu ? { menu: r.menu } : {}),
  // Only the unusual is marked: a host that is down, a machine that failed.
  ...(r.tone === "danger" || r.tone === "warn" ? { status: { tone: r.tone } } : {}),
})

export const GROUP = "Rookery"
export const TEAM = "Team"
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
  // Rookery's overview is a page of the hub's Overview.
  ui.node({
    kind: "page",
    id: ids.overview,
    label: "Rookery",
    icon: "home",
    in: "overview",
    order: 1,
    render: overviewPlace(ctx, ids, name),
    actions: () => (api.has("rookery.settings") ? [{ label: "Name this hub", run: () => void name.rename() }] : []),
  })
  // Hosts and the infrastructure they run are in Nodes & peers, under Rookery.
  const hp = hostsPlace(ctx, hosts)
  const HostsPage = hp.view
  ui.node({
    kind: "collection",
    id: ids.hosts,
    label: "Hosts",
    icon: "nodes",
    in: "nodes",
    group: GROUP,
    order: 1,
    noun: "host",
    show: "own",
    items: () =>
      (hosts.value() ?? []).map((h) =>
        toItem({
          id: h.id,
          label: h.name,
          icon: "nodes",
          tone: h.state === "online" ? "ok" : h.state === "pending" ? "neutral" : "danger",
          meta: h.state,
          ref: { kind: k.host, id: h.id, label: h.name },
          menu: hp.menu(h),
        }),
      ),
    badge: () => {
      const down = (hosts.value() ?? []).filter((h) => h.state !== "online" && h.state !== "pending").length
      return down ? { tone: "danger", label: down === 1 ? "A host is down" : `${down} hosts are down` } : undefined
    },
    actions: hp.actions,
    layer: hp.layer,
    page: () => <HostsPage />,
  })
  const services = servicesStore(ctx)
  const ServicesPage = servicesPlace(ctx, services)
  ui.node({
    kind: "collection",
    id: ids.services,
    label: "Services",
    icon: "box",
    in: "nodes",
    group: GROUP,
    order: 2,
    noun: "service",
    show: "own",
    when: () => api.has("rookery.services"),
    items: () =>
      (services.list() ?? []).map((v) => toItem({ id: v.id, label: v.name, icon: "box", meta: v.state, ref: { kind: k.service, id: v.id, label: v.name } })),
    page: () => <ServicesPage />,
  })
  const infra: [string, string, string, string, () => JSX.Element][] = [
    [ids.provisioners, "Provisioners", "server", "rookery.provisioners", provisionersPlace(ctx)],
    [ids.mesh, "Mesh", "nodes", "rookery.mesh", meshPlace(ctx)],
  ]
  infra.forEach(([id, label, icon, facet, render], i) =>
    ui.node({ kind: "page", id, label, icon, in: "nodes", group: GROUP, order: 3 + i, when: () => api.has(facet), render }),
  )
  const mp = machinesPlace(ctx)
  const MachinesPage = mp.view
  ui.node({
    kind: "collection",
    id: ids.machines,
    label: "Machines",
    icon: "overview",
    group: GROUP,
    order: 2,
    noun: "machine",
    show: "own",
    items: () => mp.records().map(toItem),
    actions: mp.actions,
    layer: mp.layer,
    page: () => <MachinesPage />,
  })
  const pp = projectsPlace(ctx)
  const ProjectsPage = pp.view
  ui.node({
    kind: "collection",
    id: ids.projects,
    label: "Projects",
    icon: "folder",
    group: GROUP,
    order: 3,
    noun: "project",
    show: "own",
    items: () => pp.records().map(toItem),
    actions: pp.actions,
    layer: pp.layer,
    page: () => <ProjectsPage />,
  })
  // Who may use the hub, and what happened on it: each a section of pages, which the shells list under its name.
  const users = () => api.has("rookery.users")
  const team: [string, string, string, () => JSX.Element, boolean][] = [
    [ids.people, "People", "users", accessPlace(ctx, "people"), false],
    [ids.groups, "Groups", "shield", accessPlace(ctx, "groups"), true],
    [ids.grants, "Grants", "key", accessPlace(ctx, "grants"), true],
    [ids.me, "You", "user", () => MeView({ ctx }), true],
  ]
  team.forEach(([id, label, icon, render, needsUsers], i) =>
    ui.node({ kind: "page", id, label, icon, group: TEAM, order: 5 + i / 10, ...(needsUsers ? { when: users } : {}), render }),
  )
  ui.node({ kind: "page", id: ids.jobs, label: "Jobs", icon: "zap", group: ACTIVITY, order: 7, render: jobsPlace(ctx) })
  ui.node({ kind: "page", id: ids.audit, label: "Audit", icon: "shield", group: ACTIVITY, order: 7.1, when: () => api.has("rookery.audit"), render: auditPlace(ctx) })
  // The hub's settings and plugins come first in Settings, before the client's own page.
  ui.node({ kind: "page", id: ids.settings, label: "Hub", icon: "sliders", in: "settings", order: -2, render: () => SettingsPage({ ctx }) })
  ui.node({ kind: "page", id: ids.plugins, label: "Plugins", icon: "box", in: "settings", order: -1, render: pluginsPlace(ctx) })

  // The client's own settings page points here, where they show as the app's level (docs/ui.md 5.5). Only the
  // hub's own Rookery offers it, as only it names the hub.
  const appView =
    nameHub && caps && api.has("rookery.settings")
      ? caps.provide("sparrow.app.settings.view", () => {
          showAppLevel()
          ui.nav.go(ids.settings)
        })
      : undefined

  // The shell shows the person by name (docs/ui.md 5.7). Only the hub's own Rookery describes them: one linked in
  // through a peer serves people of its own.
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

  const hv = hostViews(ctx, ids)
  // A host's twelve pages in three groups: using it, running what is on it, and setting it up.
  const host = [
    ["overview", "Overview", "activity", "Use", hv.HostOverview],
    ["sessions", "Sessions", "terminal", "Use", hv.HostSessions],
    ["files", "Files", "folder", "Use", hv.HostFiles],
    ["desktop", "Remote desktop", "monitor", "Use", remoteDesktopView(ctx)],
    ["services", "Services", "box", "Run", hostServicesView(ctx)],
    ["volumes", "Volumes", "database", "Run", hostVolumesView(ctx)],
    ["units", "Units", "list", "Run", hv.HostUnits],
    ["logs", "Logs", "file", "Run", hv.HostLogs],
    ["actions", "Actions", "zap", "Run", hv.HostActions],
    ["profile", "Profile", "sliders", "Set up", profileView(ctx)],
    ["access", "Access", "key", "Set up", hv.HostAccess],
    ["settings", "Settings", "sliders", "Set up", hv.HostSettings],
  ] as const
  // The desktop is one big thing; the other pages keep the immersive renderer's reading column.
  const fills = new Set(["desktop"])
  host.forEach(([id, label, icon, group, render], order) => {
    ui.node({ kind: "page", id: `${ns}.host.${id}`, for: k.host, label, icon, group, order, fill: fills.has(id), render })
  })
  // Folders drill in under a host's Files; a file is a segment of its own, and a unit opens in a panel beside the list.
  ui.node({ kind: "page", id: `${ns}.folder.files`, for: k.folder, label: "Files", icon: "folder", render: hv.FolderFiles })
  ui.node({ kind: "page", id: `${ns}.file.edit`, for: k.file, label: "File", icon: "file-text", fill: true, render: hv.FileView })
  ui.panel({ id: `${ns}.file`, label: "File", icon: "file-text", render: hv.FilePanel })
  ui.panel({ id: `${ns}.unit`, label: "Unit", icon: "list", render: hv.UnitPanel })
  const sv = serviceViews(ctx, ids)
  const service = [
    ["overview", "Overview", "activity", sv.ServiceOverview],
    ["settings", "Settings", "sliders", sv.ServiceSettings],
    ["revisions", "Revisions", "refresh", sv.ServiceRevisions],
    ["logs", "Logs", "file", sv.ServiceLogs],
    ["terminal", "Terminal", "terminal", sv.ServiceTerminal],
  ] as const
  service.forEach(([id, label, icon, render], order) => {
    ui.node({ kind: "page", id: `${ns}.service.${id}`, for: k.service, label, icon, order, fill: id === "terminal", render })
  })
  ui.node({ kind: "page", id: `${ns}.session.terminal`, for: k.session, label: "Session", fill: true, render: sessionView(ctx) })
  ui.node({ kind: "page", id: `${ns}.job.detail`, for: k.job, label: "Job", render: jobView(ctx) })
  ui.node({ kind: "page", id: `${ns}.group.members`, for: k.group, label: "Members", render: groupView(ctx) })
  ui.node({ kind: "page", id: `${ns}.plugin.detail`, for: k.plugin, label: "Plugin", render: pluginView(ctx) })
  const space = [
    ["overview", "Overview", "activity", pp.views.SpaceOverview],
    ["members", "Members", "key", pp.views.SpaceMembers],
    ["settings", "Settings", "sliders", pp.views.SpaceSettings],
  ] as const
  space.forEach(([id, label, icon, render], order) => {
    ui.node({ kind: "page", id: `${ns}.space.${id}`, for: k.space, label, icon, order, render })
  })

  // The lists feed the collections' items even before they are opened.
  if (api.has("rookery.hosts")) void hosts.reload()
  if (api.has("rookery.spaces")) pp.reload()
  if (api.has("rookery.services")) void services.reload()
  return () => {
    hosts.stop()
    pp.stop()
    appView?.()
    unwatchMe?.()
    asked++
    described?.()
  }
}
