// Projects: teams and their projects, as a tree of spaces. Members are grants and settings are layers, both inherited
// from the enclosing spaces. Personal spaces aren't listed.

import type { Space, SpaceKind } from "@crow/console/api"
import {
  drawnOnce,
  kinds,
  Loading,
  Page,
  Section,
  spaceResource,
  useAction,
  useNotifyCollection,
  usePeople,
} from "@crow/console/common"
import { ago, atLeast } from "@crow/console/format"
import { load, useLoad } from "@crow/console/load"
import type { Column, Filter, Item, Ref } from "@crow/kit"
import {
  Actions,
  Badge,
  Button,
  cell,
  Dialog,
  Empty,
  Form,
  type MenuItem,
  Props,
  useCell,
  useVersion,
  WidgetDashboard,
} from "@crow/kit"
import { type CSSProperties, useEffect, useState } from "react"
import type { Ctx } from "../ctx"
import { grantsPlace } from "./access"
import { imageSource } from "./images"
import { peopleSource } from "./people"
import { projectDashboards } from "./project-dashboard"
import { RichText } from "./richtext"
import { spaceChain } from "./settings"

export { spaceResource }

/** A space's resource, for grants: space://<hex>. */

/** Spaces in tree order: each top-level one, then the spaces in it, with their depth. */
export function spaceTree(spaces: readonly Space[]): { space: Space; depth: number }[] {
  const ids = new Set(spaces.map((s) => s.id))
  const children = new Map<string, Space[]>()
  const top: Space[] = []
  for (const s of spaces) {
    if (s.parent && ids.has(s.parent)) children.set(s.parent, [...(children.get(s.parent) ?? []), s])
    else top.push(s)
  }
  const out: { space: Space; depth: number }[] = []
  const byName = (a: Space, b: Space) => a.name.localeCompare(b.name)
  const walk = (s: Space, depth: number) => {
    out.push({ space: s, depth })
    for (const c of (children.get(s.id) ?? []).sort(byName)) walk(c, depth + 1)
  }
  for (const s of top.sort(byName)) walk(s, 0)
  return out
}

const kindIcon = (kind: string) => (kind === "team" ? "users" : kind === "project" ? "folder" : "box")

/** The spaces store the place, its records and the space views share. */
function spacesStore(ctx: Ctx) {
  const has = () => ctx.api.has("magpie.spaces")
  const spaces = load(() => (has() ? ctx.api.spaces.list() : Promise.resolve([] as Space[])))
  const kindsList = load(() => (has() ? ctx.api.spaces.kinds() : Promise.resolve([] as SpaceKind[])))
  const reload = () => {
    void spaces.reload()
    void kindsList.reload()
  }
  // The place is made before the hub connects: read again whenever the connection changes.
  const stop = ctx.api.rpc.onChange(reload)
  return { has, spaces, kinds: kindsList, reload, stop }
}

type Store = ReturnType<typeof spacesStore>

function NewSpace(p: {
  ctx: Ctx
  store: Store
  open: { kind: string; parent?: string } | undefined
  onClose: () => void
  onMade: (s: Space) => void
}) {
  const kindOptions = () =>
    (p.store.kinds.value() ?? []).filter((k) => k.kind !== "personal").map((k) => ({ value: k.kind, label: k.label }))
  const parents = () => (p.store.spaces.value() ?? []).filter((s) => !s.personal && !s.archived && atLeast(s.level, "manage"))
  return (
    <Dialog open={!!p.open} onClose={p.onClose} title={p.open?.kind === "team" ? "New team" : "New project"}>
      {p.open ? (
        <Form
          key={`${p.open.kind}:${p.open.parent ?? ""}`}
          fields={[
            { key: "name", kind: "text", title: "Name", required: true },
            { key: "kind", kind: "enum", title: "Kind", required: true, segmented: true, options: kindOptions() },
            {
              key: "key",
              kind: "text",
              title: "Key",
              placeholder: "ROOK",
            },
            {
              key: "parent",
              kind: "enum",
              title: "In",
              options: [{ value: "", label: "Top level" }, ...parents().map((s) => ({ value: s.id, label: s.name }))],
            },
            { key: "description", kind: "longtext", title: "Description" },
          ]}
          value={{ kind: p.open.kind, parent: p.open.parent ?? "" }}
          submit="Make it"
          onSubmit={async (v) => {
            const s = await p.ctx.api.spaces.create({
              name: String(v.name).trim(),
              kind: String(v.kind),
              key: v.key ? String(v.key).trim().toUpperCase() : undefined,
              parent: v.parent ? String(v.parent) : undefined,
              description: v.description ? String(v.description) : undefined,
            })
            await p.store.spaces.reload()
            p.onMade(s)
          }}
        />
      ) : null}
    </Dialog>
  )
}

/** The projects place, its records, and the views of a space. */
export function projectsPlace(ctx: Ctx) {
  const k = kinds
  const store = spacesStore(ctx)
  const dashboards = projectDashboards(ctx, () => store.spaces.value() ?? [])
  const making = cell<{ kind: string; parent?: string } | undefined>(undefined)
  const SpaceDialog = drawnOnce(NewSpace)
  const open = (s: Space) => ctx.ui.nav.open({ kind: k.space, id: s.id, label: s.name })
  const shown = () => (store.spaces.value() ?? []).filter((s) => !s.personal)
  const kindLabel = (kind: string) => store.kinds.value()?.find((x) => x.kind === kind)?.label ?? kind
  const menu = (s: Space) => [
    { label: "Open", run: () => open(s) },
    {
      label: "New project in it",
      disabled: !atLeast(s.level, "manage") || s.archived,
      run: () => making.set({ kind: "project", parent: s.id }),
    },
  ]
  // The tree in its order, each space with its depth: the name column indents it.
  const items = (): Item[] =>
    spaceTree(shown()).map(({ space: s, depth }) => ({
      id: s.id,
      label: s.name,
      icon: kindIcon(s.kind),
      meta: [kindLabel(s.kind), s.level].join(" · "),
      archived: s.archived,
      ref: { kind: k.space, id: s.id, label: s.name },
      menu: menu(s).slice(1),
      fields: {
        depth,
        key: s.key ?? "",
        kind: kindLabel(s.kind),
        level: s.level,
        made: s.createdAt?.getTime() ?? 0,
        madeAgo: ago(s.createdAt),
      },
    }))
  const field = (it: Item, key: string) => String(it.fields?.[key] ?? "")
  const columns: Column<Item>[] = [
    {
      key: "name",
      title: "Name",
      sortable: false,
      render: (it) => (
        <span className="rk-indent" style={{ ["--rk-depth" as string]: String(it.fields?.depth ?? 0) } as CSSProperties}>
          {it.label}
          {it.archived ? (
            <>
              {" "}
              <Badge>archived</Badge>
            </>
          ) : null}
        </span>
      ),
    },
    { key: "key", title: "Key", sortable: false, value: (it) => field(it, "key") },
    { key: "kind", title: "Kind", sortable: false, value: (it) => field(it, "kind") },
    { key: "level", title: "You can", sortable: false, value: (it) => field(it, "level") },
    { key: "made", title: "Made", sortable: false, value: (it) => field(it, "madeAgo") },
  ]
  const filters: Filter[] = [
    { kind: "facet", id: "kind", label: "Kind", field: "kind" },
    { kind: "toggle", id: "archived", label: "Archived", reveals: (it) => !!it.archived },
  ]
  const error = () => {
    const e = store.spaces.error()
    return e ? { title: "Could not load the projects", detail: e, retry: () => store.reload() } : undefined
  }
  const actions = () =>
    store.has()
      ? [
          { label: "New project", icon: "plus", primary: true, run: () => making.set({ kind: "project" }) },
          { label: "New team", icon: "plus", run: () => making.set({ kind: "team" }) },
        ]
      : []
  function Layer() {
    const spacesVer = useVersion(store.spaces)
    const kindsVer = useVersion(store.kinds)
    const open_ = useCell(making)
    // Drawn while the projects are shown.
    useEffect(() => {
      if (store.has()) store.reload()
    }, [])
    useNotifyCollection(ctx, Layer, [spacesVer, kindsVer])
    return (
      <SpaceDialog
        ctx={ctx}
        store={store}
        open={open_}
        onClose={() => making.set(undefined)}
        onMade={(s) => {
          making.set(undefined)
          open(s)
        }}
      />
    )
  }

  /** One space, from the store or by asking: a space the caller can view may not be in their list yet. */
  const useSpace = (id: string) =>
    useLoad(async () => store.spaces.value()?.find((s) => s.id === id) ?? (await ctx.api.spaces.get(id)), [id])

  /** While a page of a space is open, it is the current space that calls to plugins carry. */
  const useEnterSpace = (id: string) => useEffect(() => ctx.api.enterSpace(id), [id])

  function SpaceOverview(p: { target: Ref }) {
    useEnterSpace(p.target.id)
    useVersion(store.spaces)
    useVersion(store.kinds)
    const space = useSpace(p.target.id)
    const act = useAction(ctx)
    const people = usePeople(ctx)
    const [editing, setEditing] = useState(false)
    const reload = async () => {
      await store.spaces.reload()
      await space.reload()
    }
    const change = (what: string, r: Parameters<typeof ctx.api.spaces.update>[0]) =>
      act.run(what, async () => {
        await ctx.api.spaces.update(r)
        await reload()
      })
    const move = async (s: Space) => {
      const choices = (store.spaces.value() ?? []).filter(
        (x) => !x.personal && x.id !== s.id && !spaceChain(store.spaces.value() ?? [], x.id).some((c) => c.id === s.id),
      )
      const to = await ctx.ui.prompt<string>({
        title: `Move ${s.name}`,
        field: {
          key: "parent",
          kind: "enum",
          title: "Into",
          options: [{ value: "", label: "Top level" }, ...choices.map((x) => ({ value: x.id, label: x.name }))],
        },
        value: s.parent ?? "",
        confirm: "Move",
      })
      if (to === undefined) return
      await change("Moving", to ? { id: s.id, parent: to } : { id: s.id, topLevel: true })
    }
    return (
      <Loading data={space} what="the space">
        {(s) => {
          const all = () => store.spaces.value() ?? []
          const path = () => spaceChain(all(), s.id).slice(0, -1)
          const manage = () => atLeast(s.level, "manage")
          return (
            <Page label={s.name}>
              <Section
                title={kindLabel(s.kind)}
                end={
                  manage() ? (
                    <Actions
                      label={`${s.name} actions`}
                      max={1}
                      items={[
                        { label: "Edit", icon: "pencil", run: () => setEditing(true) },
                        ...(s.personal
                          ? []
                          : [
                              { label: "Move", icon: "folder", run: () => void move(s) },
                              {
                                label: s.archived ? "Restore" : "Archive",
                                icon: "archive",
                                run: () =>
                                  void change(s.archived ? "Restoring" : "Archiving", { id: s.id, archived: !s.archived }),
                              },
                            ]),
                      ]}
                    />
                  ) : null
                }
              >
                <Props
                  items={[
                    { label: "Kind", value: s.kind },
                    {
                      label: "In",
                      value: path().length
                        ? path()
                            .map((x) => x.name)
                            .join(" › ")
                        : "Top level",
                    },
                    { label: "Owner", value: people(s.owner) },
                    { label: "You can", value: s.level },
                    { label: "Slug", value: s.slug, mono: true },
                    ...(s.key ? [{ label: "Key", value: s.key, mono: true }] : []),
                    { label: "Made", value: ago(s.createdAt) },
                  ]}
                />
                {s.archived ? <div className="sp-small sp-muted">Archived</div> : null}
              </Section>
              <About key={s.id} space={s} editable={manage() && !s.archived} />
              {!s.personal ? <ProjectWidgets space={s} /> : null}
              <Dialog open={editing} onClose={() => setEditing(false)} title={`Edit ${s.name}`}>
                <Form
                  fields={[{ key: "name", kind: "text", title: "Name", required: true }]}
                  value={{ name: s.name }}
                  submit="Save"
                  onSubmit={async (v) => {
                    await ctx.api.spaces.update({ id: s.id, name: String(v.name).trim() })
                    setEditing(false)
                    await reload()
                  }}
                />
              </Dialog>
            </Page>
          )
        }}
      </Loading>
    )
  }

  /** The project's widgets, arranged in place: what is inside it and who has access, until someone changes them. */
  function ProjectWidgets(p: { space: Space }) {
    const board = dashboards.boardFor(p.space)
    useVersion(board)
    return (
      <WidgetDashboard
        board={board}
        empty={<Empty title="No widgets" actions={<Button onClick={() => board.setEditing(true)}>Add widgets</Button>} />}
      />
    )
  }

  /** What a space is for, in the rich-text editor: Markdown, saved when the person says so. */
  function About(p: { space: Space; editable: boolean }) {
    const [draft, setDraft] = useState(p.space.description ?? "")
    const [base, setBase] = useState(p.space.description ?? "")
    const act = useAction(ctx)
    const changed = () => draft.trim() !== base.trim()
    const save = () =>
      act.run("Saving", async () => {
        const text = draft.trim()
        await ctx.api.spaces.update({ id: p.space.id, description: text })
        setBase(text)
        await store.spaces.reload()
      })
    return (
      <Section
        title="About"
        end={
          p.editable && changed() ? (
            <div className="rk-row rk-row--tight">
              <Button size="sm" onClick={() => setDraft(base)}>
                Discard
              </Button>
              <Button size="sm" variant="primary" onClick={() => void save()}>
                Save
              </Button>
            </div>
          ) : null
        }
      >
        {p.editable || base ? (
          <RichText
            ctx={ctx}
            label={`About ${p.space.name}`}
            value={draft}
            onChange={setDraft}
            placeholder="Description"
            readOnly={!p.editable}
            features={{
              formatting: true,
              shortcuts: true,
              markdown: true,
              mentions: true,
              blocks: true,
              slash: true,
              drag: true,
            }}
            mentions={peopleSource(ctx)}
            images={imageSource(ctx)}
          />
        ) : (
          <div className="sp-small sp-muted">No description</div>
        )}
      </Section>
    )
  }

  /**
   * What can be done on a space's overview: making a project in it, unless the caller can't. A space not in the list
   * yet offers it, and the hub says no if it must.
   */
  const makingIn = cell<{ kind: string; parent?: string } | undefined>(undefined)
  const overviewActions = (target?: Ref): MenuItem[] => {
    if (!target || !store.has()) return []
    const s = store.spaces.value()?.find((x) => x.id === target.id)
    const board = s && !s.personal ? dashboards.boardFor(s) : undefined
    const edit: MenuItem[] =
      board && !board.editing() ? [{ label: "Edit widgets", icon: "layout-dashboard", run: () => board.setEditing(true) }] : []
    if (s && (s.personal || s.archived || !atLeast(s.level, "manage"))) return edit
    return [
      {
        label: "New project in it",
        icon: "plus",
        primary: true,
        run: () => makingIn.set({ kind: "project", parent: target.id }),
      },
      ...edit,
    ]
  }
  // The place's layer is not drawn on a space's own page, so the overview has its own dialog for a space in it.
  function OverviewLayer() {
    const at = useCell(makingIn)
    return (
      <NewSpace
        ctx={ctx}
        store={store}
        open={at}
        onClose={() => makingIn.set(undefined)}
        onMade={(made) => {
          makingIn.set(undefined)
          open(made)
        }}
      />
    )
  }

  /** A space's members: the grants on it, and those it inherits. */
  const members = grantsPlace(ctx, (target) => (target ? spaceResource(target.id) : undefined), {
    onShow: (target) => (target ? ctx.api.enterSpace(target.id) : undefined),
  })

  return {
    items,
    columns,
    filters,
    actions,
    layer: Layer,
    has: store.has,
    loading: store.spaces.loading,
    error,
    reload: store.reload,
    stop: store.stop,
    views: { SpaceOverview },
    overview: { actions: overviewActions, layer: OverviewLayer },
    members,
  }
}
