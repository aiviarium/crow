// Rookery's widgets for dashboards: the hosts and whether they are there, the machines, and the jobs running or
// failed; and for a project's overview, its people and its sub-projects. Each draws in the forms a dashboard asks
// for and opens what it lists.

import type { HostInfo, Job, Machine } from "@crow/console/api"
import { type Ctx, kinds } from "@crow/console/common"
import { ago, jobTone } from "@crow/console/format"
import { type Loaded, useLoad } from "@crow/console/load"
import type { FieldSpec, RowItem, Tone, Widget, WidgetForm, WidgetRenderProps } from "@crow/kit"
import { Icon, Rows, State, useVersion, WidgetCard } from "@crow/kit"
import { type ReactNode, useEffect } from "react"

/** How often a widget reads what it shows again while it is shown. */
export const WIDGET_EVERY_MS = 15_000

/** The most a card lists. */
const LIST = 5

/** Reads again now and then while the widget is shown. */
function usePolled<T>(fetch: () => Promise<T>, deps: readonly unknown[] = []): Loaded<T> {
  const data = useLoad(fetch, deps)
  useEffect(() => {
    const t = setInterval(() => void data.reload(), WIDGET_EVERY_MS)
    return () => clearInterval(t)
  }, [data])
  return data
}

/** A reading in a form: a pill in a bar, one line, or a card with what it lists. */
function reading(p: {
  form: WidgetForm
  icon: string
  title: string
  value: string
  hue?: "ok" | "warn" | "danger"
  rows?: RowItem[]
  empty?: string
}): ReactNode {
  if (p.form === "chip" || p.form === "tile")
    return (
      <span className="sp-wchip">
        <Icon name={p.icon} size="sm" />
        {p.value}
      </span>
    )
  if (p.form === "line" || p.form === "row")
    return <WidgetCard title={p.title} value={p.value} size="row" {...(p.hue ? { hue: p.hue } : {})} />
  return (
    <WidgetCard title={p.title} value={p.value} {...(p.hue ? { hue: p.hue } : {})}>
      {p.rows ? (
        <Rows items={p.rows} plain label={p.title} empty={p.empty ? <span className="sp-muted">{p.empty}</span> : undefined} />
      ) : null}
    </WidgetCard>
  )
}

const HOST_TONE: Record<string, Tone> = { online: "ok", offline: "danger", pending: "warn" }

const showSetting = (options: { value: string; label: string }[]): FieldSpec => ({
  key: "show",
  kind: "enum",
  title: "Show",
  options,
  default: options[0]!.value,
  required: true,
})

/**
 * The dashboard widgets: hosts, machines and jobs, each offered while the hub has what it reads. `hosts` is the
 * console's live list of hosts.
 */
export function dashboardWidgets(ctx: Ctx, hosts: Loaded<HostInfo[]>): Widget[] {
  const k = kinds
  const open = (kind: string, id: string, label: string) => ctx.ui.nav.open({ kind, id, label }, { from: `${ctx.ns}.hosts` })

  function HostsWidget(p: WidgetRenderProps) {
    useVersion(hosts)
    const all = hosts.value() ?? []
    const up = all.filter((h) => h.state === "online").length
    const shown = p.config.show === "offline" ? all.filter((h) => h.state !== "online") : all
    return reading({
      form: p.form,
      icon: "server",
      title: "Hosts",
      value: `${up} of ${all.length}`,
      ...(up < all.length ? { hue: "warn" as const } : {}),
      rows: shown.slice(0, LIST).map((h) => ({
        id: h.id,
        label: h.name,
        icon: "server",
        end: <State tone={HOST_TONE[h.state] ?? "neutral"}>{h.state}</State>,
        onOpen: () => ctx.ui.nav.open({ kind: k.host, id: h.id, label: h.name }, { from: `${ctx.ns}.hosts` }),
      })),
      empty: p.config.show === "offline" ? "All online" : "No hosts",
    })
  }

  function MachinesWidget(p: WidgetRenderProps) {
    const data = usePolled(() => ctx.api.machines.list())
    useVersion(data)
    const all = data.value() ?? []
    const running = all.filter((m) => m.state === "running").length
    const failed = all.filter((m) => m.state === "failed").length
    const shown = p.config.show === "running" ? all.filter((m) => m.state === "running") : all
    return reading({
      form: p.form,
      icon: "boxes",
      title: "Machines",
      value: `${running} running`,
      ...(failed ? { hue: "danger" as const } : {}),
      rows: shown.slice(0, LIST).map((m: Machine) => ({
        id: m.id,
        label: m.name,
        icon: "box",
        end: <State tone={m.state === "running" ? "ok" : m.state === "failed" ? "danger" : "neutral"}>{m.state}</State>,
        onOpen: () => open(k.machine, m.id, m.name),
      })),
      empty: "No machines",
    })
  }

  function JobsWidget(p: WidgetRenderProps) {
    const states = p.config.show === "failed" ? (["failed"] as const) : (["running", "queued", "failed"] as const)
    const data = usePolled(() => ctx.api.jobs.list({ states: [...states], limit: 20 }), [p.config.show])
    useVersion(data)
    const all = data.value() ?? []
    const running = all.filter((j) => j.state === "running" || j.state === "queued").length
    const failed = all.filter((j) => j.state === "failed").length
    return reading({
      form: p.form,
      icon: "zap",
      title: p.config.show === "failed" ? "Failed jobs" : "Jobs",
      value: p.config.show === "failed" ? String(failed) : `${running} running`,
      ...(failed ? { hue: "danger" as const } : {}),
      rows: all.slice(0, LIST).map((j: Job) => ({
        id: j.id,
        label: j.kind,
        sub: [j.subject, ago(j.createdAt)].filter(Boolean).join(" · "),
        icon: "zap",
        end: <State tone={jobTone(j.state)}>{j.state}</State>,
        onOpen: () => ctx.ui.nav.open({ kind: k.job, id: j.id, label: j.kind }, { from: `${ctx.ns}.jobs` }),
      })),
      empty: p.config.show === "failed" ? "Nothing failed" : "Nothing running",
    })
  }

  return [
    {
      id: `${ctx.ns}.widget.hosts`,
      label: "Hosts",
      icon: "server",
      description: "Which hosts are there",
      order: 1,
      size: { w: 4, h: 3, minW: 3, minH: 2 },
      settings: [
        showSetting([
          { value: "all", label: "All" },
          { value: "offline", label: "Offline only" },
        ]),
      ],
      when: () => ctx.api.has("rookery.hosts"),
      mark: () => ((hosts.value() ?? []).some((h) => h.state === "offline") ? "warn" : undefined),
      render: HostsWidget,
    },
    {
      id: `${ctx.ns}.widget.machines`,
      label: "Machines",
      icon: "boxes",
      description: "The machines provisioners made",
      order: 2,
      size: { w: 4, h: 3, minW: 3, minH: 2 },
      settings: [
        showSetting([
          { value: "all", label: "All" },
          { value: "running", label: "Running" },
        ]),
      ],
      when: () => ctx.api.has("rookery.machines"),
      render: MachinesWidget,
    },
    {
      id: `${ctx.ns}.widget.jobs`,
      label: "Jobs",
      icon: "zap",
      description: "What is running, and what failed",
      order: 3,
      size: { w: 4, h: 3, minW: 3, minH: 2 },
      settings: [
        showSetting([
          { value: "active", label: "Running and failed" },
          { value: "failed", label: "Failed only" },
        ]),
      ],
      when: () => ctx.api.has("rookery.jobs") || ctx.api.has("magpie.jobs"),
      render: JobsWidget,
    },
  ]
}
