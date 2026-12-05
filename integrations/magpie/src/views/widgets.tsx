// Rookery's widgets for dashboards: the hosts and whether they are there, the machines, and the jobs running or
// failed; and for a project's overview, its people and its sub-projects. Each draws in the forms a dashboard asks
// for and opens what it lists.

import type { Space } from "@crow/console/api"
import { kinds, spaceResource, usePeople } from "@crow/console/common"
import { useLoad } from "@crow/console/load"
import type { RowItem, Widget, WidgetForm, WidgetRenderProps } from "@crow/kit"
import { Icon, Rows, useVersion, WidgetCard } from "@crow/kit"
import type { ReactNode } from "react"
import type { Ctx } from "../ctx"

/** How often a widget reads what it shows again while it is shown. */
export const WIDGET_EVERY_MS = 15_000

/** The most a card lists. */
const LIST = 5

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

/** What a project's overview gives its widgets: the space it is. */
export interface ProjectContext {
  space: Space
  /** Every space, for its sub-projects. */
  spaces: () => readonly Space[]
}

/** The tag a project's widgets fit and its overview accepts, and the context they need. */
export const PROJECT = "project"
export const SPACE = "space"

/** The widgets of a project's overview: its people and its sub-projects. */
export function projectWidgets(ctx: Ctx): Widget<ProjectContext>[] {
  const k = kinds

  function PeopleWidget(p: WidgetRenderProps<ProjectContext>) {
    const grants = useLoad(() => ctx.api.access.grants(spaceResource(p.context.space.id)), [p.context.space.id])
    useVersion(grants)
    const people = usePeople(ctx)
    const list = grants.value()?.grants ?? []
    return reading({
      form: p.form,
      icon: "users",
      title: "People",
      value: String(list.length),
      rows: list.slice(0, LIST).map((g, i) => ({
        id: `${g.principal}:${i}`,
        label: people(g.principal),
        icon: "user",
        end: <span className="sp-muted">{g.level}</span>,
      })),
      empty: "Nobody yet",
    })
  }

  function InsideWidget(p: WidgetRenderProps<ProjectContext>) {
    const inside = p.context.spaces().filter((s) => s.parent === p.context.space.id)
    return reading({
      form: p.form,
      icon: "folder-kanban",
      title: "Inside",
      value: String(inside.length),
      rows: inside.slice(0, LIST).map(
        (s): RowItem => ({
          id: s.id,
          label: s.name,
          icon: "folder",
          onOpen: () => ctx.ui.nav.open({ kind: k.space, id: s.id, label: s.name }),
        }),
      ),
      empty: "No projects inside",
    })
  }

  return [
    {
      id: `${ctx.ns}.widget.project.people`,
      label: "People",
      icon: "users",
      description: "Who has access",
      fits: [PROJECT],
      needs: [SPACE],
      size: { w: 6, h: 3, minW: 3 },
      when: () => ctx.api.has("magpie.access"),
      render: PeopleWidget,
    },
    {
      id: `${ctx.ns}.widget.project.inside`,
      label: "Projects inside",
      icon: "folder-kanban",
      description: "The projects in this one",
      fits: [PROJECT],
      needs: [SPACE],
      size: { w: 6, h: 3, minW: 3 },
      render: InsideWidget,
    },
  ]
}
