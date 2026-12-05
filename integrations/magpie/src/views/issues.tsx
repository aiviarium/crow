// Issues: the issues of the spaces with a key, as a list or a board by state, priority or assignee, and each issue's
// page: its properties, its description (a document edited together), sub-issues, relations, comments and history.

import type { Issue, IssueActivity, IssueComment, IssuePriority, IssueRelationKind, StateCategory } from "@crow/console/api"
import { drawnOnce, kinds, Loading, Page, peopleOf, usePeople } from "@crow/console/common"
import { ago, atLeast } from "@crow/console/format"
import { useLoad } from "@crow/console/load"
import { describe } from "@crow/console/rpc"
import { fromValue } from "@crow/console/value"
import {
  AvatarStack,
  Badge,
  Button,
  Callout,
  cell,
  cx,
  DatePicker,
  Dialog,
  Empty,
  Form,
  Icon,
  IconButton,
  InlineField,
  type Item,
  type ItemMark,
  type ItemMove,
  Menu,
  type MenuItem,
  type Query,
  type Ref,
  Select,
  submenu,
  useCell,
  useVersion,
} from "@crow/kit"
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import type { Ctx } from "../ctx"
import { docConnection, syncRefused } from "../docsync"
import type { DocProvider } from "../editor/api"
import { statusText } from "./documents"
import { imageSource } from "./images"
import {
  CATEGORIES,
  categoryOf,
  type IssueMove,
  type IssuesStore,
  PRIORITIES,
  priorityOf,
  type SpaceIssues,
} from "./issues-store"
import { peopleSource } from "./people"
import { RichText, WhenNear } from "./richtext"

/** The folders of a list of issues, by what their states mean. */
const FOLDERS: readonly { id: string; label: string; categories?: StateCategory[] }[] = [
  { id: "all", label: "All" },
  { id: "active", label: "Active", categories: ["unstarted", "started"] },
  { id: "backlog", label: "Backlog", categories: ["backlog"] },
  { id: "done", label: "Done", categories: ["completed", "canceled"] },
]
const folderCategories = (q: Query) => FOLDERS.find((f) => f.id === q.folder)?.categories

const RELATIONS: readonly { kind: IssueRelationKind; label: string }[] = [
  { kind: "blockedBy", label: "Blocked by" },
  { kind: "blocks", label: "Blocks" },
  { kind: "related", label: "Related" },
  { kind: "duplicates", label: "Duplicates" },
  { kind: "duplicatedBy", label: "Duplicated by" },
]

const NO_ONE = "No one"
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** A due date as a short day: "Dec 4", with the year when it isn't this one. */
export function dueText(due: string, now = new Date()): string {
  const d = new Date(`${due}T00:00:00`)
  if (Number.isNaN(d.getTime())) return due
  const opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }
  if (d.getFullYear() !== now.getFullYear()) opts.year = "numeric"
  return d.toLocaleDateString(undefined, opts)
}

/** Whether a due date has gone by: the day after it has begun. */
export const overdue = (due: string, now = new Date()) => {
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
  return due < today
}

/** An issue's state's name and colour, from its space's workflow, else what its category says. */
export function stateOf(i: Pick<Issue, "state" | "category">, sd?: SpaceIssues): { name: string; color: string; icon: string } {
  const c = categoryOf(i.category)
  const s = sd?.states?.find((x) => x.id === i.state)
  return { name: s?.name ?? c.label, color: s?.color ?? c.color, icon: c.icon }
}

/** An issue as a list's or a board's item. */
export function issueItem(
  i: Issue,
  o: { kind: string; sd?: SpaceIssues; name: (p: string) => string; blocked?: boolean; space?: string },
): Item {
  const prio = priorityOf(i.priority)
  const state = stateOf(i, o.sd)
  const labels = (i.labels.map((id) => o.sd?.labels?.find((l) => l.id === id)?.name).filter(Boolean) as string[]).sort()
  const cycle = i.cycle ? o.sd?.cycles?.find((c) => c.id === i.cycle) : undefined
  const marks: ItemMark[] = []
  if (i.priority !== "none")
    marks.push({
      icon: prio.icon,
      label: `${prio.label} priority`,
      ...(i.priority === "urgent" ? { tone: "danger" as const } : {}),
    })
  if (i.due)
    marks.push({
      icon: "calendar",
      value: dueText(i.due),
      label: `Due ${i.due}`,
      ...(overdue(i.due) && i.category !== "completed" && i.category !== "canceled" ? { tone: "danger" as const } : {}),
    })
  const people = i.assignees.map(o.name)
  return {
    id: i.id,
    label: i.title,
    meta: i.key,
    icon: state.icon,
    ref: { kind: o.kind, id: i.id, label: i.key },
    ...(people.length ? { people: people.map((name) => ({ name })) } : {}),
    ...(marks.length ? { marks } : {}),
    ...(labels.length ? { badges: labels.slice(0, 3).map((label) => ({ label })) } : {}),
    ...(o.blocked ? { status: { tone: "warn" as const, label: "Blocked" } } : {}),
    fields: {
      key: i.key,
      number: i.number,
      state: i.state,
      status: state.name,
      category: i.category,
      priority: prio.label,
      priorityRank: PRIORITIES.findIndex((p) => p.value === i.priority),
      assignee: i.assignees[0] ?? "",
      assignees: people.length ? people.join(", ") : NO_ONE,
      labels: labels.join(", "),
      cycle: cycle ? cycle.name || `Cycle ${cycle.number}` : "",
      due: i.due ?? "",
      updated: i.updatedAt.getTime(),
      created: i.createdAt.getTime(),
      ...(o.space ? { space: o.space } : {}),
    },
  }
}

/** Whether an issue waits on another that isn't done, of those the console has seen. */
export const isBlocked = (i: Issue, get: (id: string) => Issue | undefined) =>
  i.relations.some((r) => {
    if (r.kind !== "blockedBy") return false
    const other = get(r.issue)
    return !other || (other.category !== "completed" && other.category !== "canceled")
  })

/** What a move on a board means for an issue, by the grouping it is grouped by; undefined when it means nothing. */
export function issueMove(to: ItemMove, o: { stateFor?: (category: string) => string | undefined } = {}): IssueMove {
  const order = { ...(to.after ? { after: to.after } : {}), ...(to.before ? { before: to.before } : {}) }
  if (to.group === undefined) return order
  switch (to.grouping) {
    case "state":
      return { ...order, state: to.group }
    case "category": {
      const state = o.stateFor?.(to.group)
      return { ...order, ...(state ? { state } : {}) }
    }
    case "priority":
      return { ...order, priority: to.group as IssuePriority }
    case "assignee":
      return { ...order, assignees: to.group ? [to.group] : [] }
    default:
      return order
  }
}

/** The issues place: a space's issues, the person's, each issue's page, and making one. */
export function issuesPlace(ctx: Ctx, store: IssuesStore) {
  const k = kinds
  const name = peopleOf(ctx)
  const making = cell<
    { space: string; state?: string; parent?: string; priority?: IssuePriority; assignee?: string } | undefined
  >(undefined)
  const ref = (i: Issue): Ref => ({ kind: k.issue, id: i.id, label: i.key })
  const open = (i: Issue) => ctx.ui.nav.open(ref(i))
  const fail = (title: string) => (e: unknown) => void ctx.ui.toast({ title, description: describe(e), tone: "danger" })
  const canUse = (i: Issue) => atLeast(i.level, "use")
  const spaceOf = (id: string) => store.space(id)?.space

  const remove = async (i: Issue) => {
    const ok = await ctx.ui.confirm({
      title: `Delete ${i.key}?`,
      body: "Its comments, history and description go with it.",
      confirm: "Delete",
      danger: true,
    })
    if (!ok) return
    try {
      await ctx.api.issues.remove(i.id)
      store.forget(i.id)
      ctx.ui.toast({ title: `${i.key} deleted`, tone: "ok" })
    } catch (e) {
      fail(`${i.key} wasn't deleted`)(e)
    }
  }

  const change = (i: Issue, r: Omit<Parameters<IssuesStore["update"]>[0], "id">) =>
    store.update({ id: i.id, ...r }).catch(fail(`${i.key} wasn't changed`))

  /** An issue's menu: set its state or priority in place, open, subscribe, delete. */
  const issueMenu = (i: Issue): MenuItem[] => {
    const sd = store.space(i.space)
    const use = canUse(i)
    const out: MenuItem[] = [{ label: "Open", icon: "external-link", run: () => open(i) }]
    if (use && sd?.states?.length)
      out.push(
        submenu(
          "Status",
          sd.states.map((s) => ({
            label: s.name,
            icon: categoryOf(s.category).icon,
            checked: s.id === i.state,
            run: () => void change(i, { state: s.id }),
          })),
          { icon: "circle-dot" },
        ),
      )
    if (use)
      out.push(
        submenu(
          "Priority",
          PRIORITIES.map((p) => ({
            label: p.label,
            icon: p.icon,
            checked: p.value === i.priority,
            run: () => void change(i, { priority: p.value }),
          })),
          { icon: "signal-high" },
        ),
      )
    if (use) out.push({ label: "New sub-issue", icon: "plus", run: () => making.set({ space: i.space, parent: i.id }) })
    out.push({
      label: i.subscribed ? "Unsubscribe" : "Subscribe",
      icon: "bell",
      run: () =>
        void ctx.api.issues
          .subscribe(i.id, !i.subscribed)
          .then(store.take)
          .catch(fail(i.subscribed ? "You weren't unsubscribed" : "You weren't subscribed")),
    })
    if (atLeast(i.level, "manage")) out.push({ label: "Delete", icon: "trash", danger: true, run: () => void remove(i) })
    return out
  }

  // ---------- a space's issues ----------

  /** The spaces whose issues a collection has listed, to tell it when they change. */
  const targets = new Map<string, Ref>()
  const spaceKey = (id: string) => `space:${id}`

  const spaceItems = (target?: Ref): Item[] => {
    if (!target) return []
    targets.set(target.id, target)
    store.ensureSpace(target.id)
    const sd = store.space(target.id)
    return store
      .issues(spaceKey(target.id))
      .map((i) => ({ ...issueItem(i, { kind: k.issue, sd, name, blocked: isBlocked(i, store.get) }), menu: issueMenu(i) }))
  }

  /** The assignees of a space's issues as lanes, those with none first. */
  const assigneeLanes = (key: string) => {
    const seen = new Set<string>()
    for (const i of store.issues(key)) for (const a of i.assignees) seen.add(a)
    return [
      { value: "", label: NO_ONE },
      ...[...seen].map((p) => ({ value: p, label: name(p) })).sort((a, b) => a.label.localeCompare(b.label)),
    ]
  }

  const stateLanes = (q: Query, target?: Ref) => {
    const only = folderCategories(q)
    return (target ? (store.space(target.id)?.states ?? []) : [])
      .filter((s) => !only || only.includes(s.category))
      .map((s) => ({ value: s.id, label: s.name, color: s.color ?? categoryOf(s.category).color }))
  }

  const priorityLanes = () => PRIORITIES.map((p) => ({ value: p.value, label: p.label, icon: p.icon }))

  /** Why an issue can't go there, or true. */
  const canMoveTo = (i: Issue | undefined, to: ItemMove): boolean | string => {
    if (!i) return false
    if (!canUse(i)) return `You can view ${i.key}, not change it`
    if (to.grouping === "category" && to.group && !store.space(i.space)?.states?.some((s) => s.category === to.group))
      return `${spaceOf(i.space)?.name ?? "Its project"} has no such state`
    return true
  }

  const filters = [
    ...FOLDERS.map((f) => ({
      kind: "folder" as const,
      id: f.id,
      label: f.label,
      ...(f.categories ? { match: (it: Item) => f.categories!.includes(it.fields?.category as StateCategory) } : {}),
    })),
    { kind: "facet" as const, id: "status", label: "Status", field: "status" },
    {
      kind: "facet" as const,
      id: "priority",
      label: "Priority",
      field: "priority",
      options: () => PRIORITIES.map((p) => ({ value: p.label, label: p.label })),
    },
    {
      kind: "facet" as const,
      id: "assignee",
      label: "Assignee",
      field: "assignees",
      values: (it: Item) =>
        String(it.fields?.assignees ?? "")
          .split(", ")
          .filter(Boolean),
    },
    {
      kind: "facet" as const,
      id: "label",
      label: "Label",
      field: "labels",
      values: (it: Item) =>
        String(it.fields?.labels ?? "")
          .split(", ")
          .filter(Boolean),
    },
    { kind: "facet" as const, id: "cycle", label: "Cycle", field: "cycle" },
  ]

  const sort = [
    { key: "priorityRank", label: "Priority" },
    { key: "updated", label: "Updated" },
    { key: "created", label: "Created" },
    { key: "due", label: "Due date" },
    { key: "number", label: "Number" },
  ]

  const spaceCollection = {
    has: store.has,
    items: (_q: Query, target?: Ref) => spaceItems(target),
    loading: (target?: Ref) => (target ? !store.loaded(spaceKey(target.id)) && !store.error(spaceKey(target.id)) : false),
    error: (target?: Ref) => {
      if (!target) return undefined
      const e = store.error(spaceKey(target.id)) ?? store.space(target.id)?.error
      return e && !store.loaded(spaceKey(target.id))
        ? { title: "Could not load the issues", detail: e, retry: () => void store.loadSpace(target.id) }
        : undefined
    },
    empty: (target?: Ref) => {
      const sp = target ? spaceOf(target.id) : undefined
      return sp && !sp.key
        ? { icon: "ticket", title: "Give this project a key to track issues in it" }
        : { icon: "ticket", title: "No issues yet" }
    },
    groupBy: [
      { id: "state", label: "Status", by: (it: Item) => String(it.fields?.state ?? ""), lanes: stateLanes },
      {
        id: "priority",
        label: "Priority",
        by: (it: Item) => String(PRIORITIES[Number(it.fields?.priorityRank)]?.value ?? "none"),
        lanes: priorityLanes,
      },
      {
        id: "assignee",
        label: "Assignee",
        by: (it: Item) => String(it.fields?.assignee ?? ""),
        lanes: (_q: Query, target?: Ref) => (target ? assigneeLanes(spaceKey(target.id)) : []),
      },
    ],
    filters,
    sort,
    actions: (target?: Ref): MenuItem[] => {
      const sp = target ? spaceOf(target.id) : undefined
      return target && sp?.key && atLeast(sp.level, "use")
        ? [{ label: "New issue", icon: "plus", primary: true, run: () => making.set({ space: target.id }) }]
        : []
    },
    groupActions: (g: { id: string; value?: string }): MenuItem[] => {
      const sp = [...targets.values()].find(
        (t) => g.id.startsWith("state:") && store.space(t.id)?.states?.some((s) => s.id === g.value),
      )
      if (!sp || g.value === undefined) return []
      return [{ label: "New issue here", icon: "plus", run: () => making.set({ space: sp.id, state: g.value }) }]
    },
    ops: {
      rename: async (item: Item, label: string) => {
        const i = store.get(item.id)
        if (i) await change(i, { title: label })
      },
      move: (item: Item, to: ItemMove) => {
        const i = store.get(item.id)
        if (i) void store.move(i, issueMove(to))
      },
      canMove: (item: Item, to: ItemMove) => canMoveTo(store.get(item.id), to),
    },
  }

  // ---------- the person's issues ----------

  const mineItems = (): Item[] => {
    store.ensureMine()
    return store.issues("mine").map((i) => {
      store.ensureSpace(i.space)
      const sd = store.space(i.space)
      return {
        ...issueItem(i, { kind: k.issue, sd, name, blocked: isBlocked(i, store.get), space: sd?.space?.name ?? "" }),
        menu: issueMenu(i),
      }
    })
  }

  const mineCollection = {
    has: store.has,
    items: mineItems,
    loading: () => !store.loaded("mine") && !store.error("mine"),
    error: () => {
      const e = store.error("mine")
      return e && !store.loaded("mine")
        ? { title: "Could not load your issues", detail: e, retry: () => store.ensureMine() }
        : undefined
    },
    empty: () => ({ icon: "ticket", title: "Nothing is assigned to you" }),
    groupBy: [
      {
        id: "category",
        label: "Status",
        by: (it: Item) => String(it.fields?.category ?? ""),
        lanes: (q: Query) => {
          const only = folderCategories(q)
          return CATEGORIES.filter((c) => !only || only.includes(c.value)).map((c) => ({
            value: c.value,
            label: c.label,
            color: c.color,
          }))
        },
      },
      {
        id: "priority",
        label: "Priority",
        by: (it: Item) => String(PRIORITIES[Number(it.fields?.priorityRank)]?.value ?? "none"),
        lanes: priorityLanes,
      },
      { id: "space", label: "Project", by: (it: Item) => String(it.fields?.space ?? "") },
    ],
    filters: filters.filter((f) => f.id !== "assignee" && f.id !== "status"),
    sort,
    ops: {
      move: (item: Item, to: ItemMove) => {
        const i = store.get(item.id)
        if (!i) return
        const m = issueMove(to, { stateFor: (c) => store.space(i.space)?.states?.find((s) => s.category === c)?.id })
        // The manual order is a space's: neighbours from another space say nothing about it.
        const near = (id?: string) => (id && store.get(id)?.space === i.space ? id : undefined)
        const after = near(m.after)
        const before = near(m.before)
        void store.move(i, { ...m, after, before })
      },
      canMove: (item: Item, to: ItemMove) => canMoveTo(store.get(item.id), to),
    },
  }

  // ---------- an issue's page ----------

  /** The new issue dialog, wherever the issues are shown, drawn once. */
  function NewIssue() {
    const at = useCell(making)
    useVersion(store.hub)
    const sd = at ? store.space(at.space) : undefined
    const space = at?.space
    useEffect(() => {
      if (space) store.ensureSpace(space)
    }, [space])
    const parent = at?.parent ? store.get(at.parent) : undefined
    const people = usePeopleList(ctx)
    return (
      <Dialog
        open={!!at}
        onClose={() => making.set(undefined)}
        title={parent ? `New sub-issue of ${parent.key}` : `New issue in ${sd?.space?.name ?? "the project"}`}
      >
        {at ? (
          <Form
            key={`${at.space}:${at.state ?? ""}:${at.parent ?? ""}:${(sd?.states ?? []).length}`}
            fields={[
              { key: "title", kind: "text", title: "Title", required: true },
              { key: "description", kind: "longtext", title: "Description", placeholder: "Markdown" },
              {
                key: "state",
                kind: "enum",
                title: "Status",
                options: (sd?.states ?? []).map((s) => ({ value: s.id, label: s.name })),
              },
              {
                key: "priority",
                kind: "enum",
                title: "Priority",
                options: PRIORITIES.map((p) => ({ value: p.value, label: p.label })),
              },
              { key: "assignee", kind: "enum", title: "Assignee", options: [{ value: "", label: NO_ONE }, ...people] },
              { key: "due", kind: "date", title: "Due" },
            ]}
            value={{
              state: at.state ?? sd?.states?.[0]?.id ?? "",
              priority: at.priority ?? "none",
              assignee: at.assignee ?? "",
            }}
            submit="Make it"
            onSubmit={async (v) => {
              const got = await ctx.api.issues.create({
                space: at.space,
                title: String(v.title).trim(),
                ...(v.description ? { description: String(v.description) } : {}),
                ...(v.state ? { state: String(v.state) } : {}),
                ...(v.priority ? { priority: v.priority as IssuePriority } : {}),
                ...(v.due ? { due: String(v.due) } : {}),
                ...(at.parent ? { parent: at.parent } : {}),
                assignees: v.assignee ? [String(v.assignee)] : [],
              })
              store.take(got)
              making.set(undefined)
              ctx.ui.toast({ title: `${got.key} made`, tone: "ok", action: { label: "Open", run: () => open(got) } })
            }}
          />
        ) : null}
      </Dialog>
    )
  }

  /** The issue's description: its document, edited together, with the others' carets. */
  function Description(p: { issue: Issue }) {
    const id = p.issue.description
    const [session, setSession] = useState<{ provider: DocProvider } | undefined>()
    const [failed, setFailed] = useState<string | undefined>()
    const [shown, setShown] = useState(false)
    const me = ctx.caps?.get<{ name?: string; handle?: string }>("sparrow.hub.user")
    useEffect(() => {
      if (!id) return
      if (!ctx.collab) {
        setFailed("This client can't edit descriptions together.")
        return
      }
      let gone = false
      let destroy = () => {}
      ctx
        .collab()
        .then((m) => {
          if (gone) return
          const { Y, awarenessProtocol } = m.yjs
          const doc = new Y.Doc()
          const awareness = new awarenessProtocol.Awareness(doc)
          const pr = m.provider({ doc, awareness, key: id, connect: () => docConnection(ctx.api, id), fatal: syncRefused })
          destroy = () => {
            pr.destroy()
            awareness.destroy()
            doc.destroy()
          }
          setSession({ provider: pr })
          void pr.ready.then(() => {
            if (!gone) setShown(true)
          })
        })
        .catch((e) => {
          if (!gone) setFailed(describe(e))
        })
      return () => {
        gone = true
        destroy()
        setSession(undefined)
        setShown(false)
      }
    }, [id])
    // Made again only for another session: inline functions would make React attach and detach on every render.
    const subscribe = useCallback((cb: () => void) => session?.provider.subscribe(cb) ?? (() => {}), [session])
    const snapshot = useCallback(() => session?.provider.state(), [session])
    const state = useSyncExternalStore(subscribe, snapshot)
    const collab = useMemo(
      () =>
        session
          ? {
              fragment: session.provider.doc.getXmlFragment("prosemirror"),
              awareness: session.provider.awareness,
              user: { name: me?.name || me?.handle || "Someone" },
            }
          : undefined,
      [session, me?.name, me?.handle],
    )
    const images = useMemo(() => imageSource(ctx, { files: true }), [])
    const mentions = useMemo(() => peopleSource(ctx), [])
    if (!id) return <div className="sp-muted sp-small">This hub keeps no descriptions.</div>
    if (failed || state?.refused)
      return (
        <Callout tone="danger" title="The description can't be opened">
          {failed ?? state?.error}
        </Callout>
      )
    return (
      <section className="rk-issue__desc" aria-label="Description">
        {shown && collab ? (
          <RichText
            ctx={ctx}
            label="Description"
            value=""
            placeholder="Add a description, or type / for blocks"
            readOnly={!canUse(p.issue) || !!state?.readOnly}
            collab={collab}
            features={{ formatting: true, shortcuts: true, mentions: true, blocks: true, slash: true, links: true, code: true }}
            mentions={mentions}
            images={images}
          />
        ) : (
          <div className="sp-muted sp-small" role="status">
            {state?.status === "offline" ? statusText(state) : "Opening the description…"}
          </div>
        )}
        {state && state.status !== "synced" ? (
          <span className={cx("rk-doc__status", `rk-doc__status--${state.status}`)} role="status" data-status={state.status}>
            {statusText(state)}
          </span>
        ) : null}
      </section>
    )
  }

  /** A short line for an issue elsewhere: its state, key and title, which opens it. */
  function IssueLine(p: { issue: Issue; end?: ReactNode }) {
    const st = stateOf(p.issue, store.space(p.issue.space))
    return (
      <li className="rk-issue__line">
        <button type="button" className="rk-docs__mark" onClick={() => open(p.issue)}>
          <span className="rk-issue__state" style={{ color: st.color }} data-tip={st.name}>
            <Icon name={st.icon} size="sm" />
          </span>
          <span className="rk-issue__key">{p.issue.key}</span>
          <span className="rk-docs__mark-label">{p.issue.title}</span>
        </button>
        {p.end}
      </li>
    )
  }

  function SubIssues(p: { issue: Issue }) {
    useVersion(store.hub)
    const list = store.children(p.issue)
    const done = list.filter((i) => i.category === "completed").length
    return (
      <section className="rk-issue__sec" aria-label="Sub-issues">
        <div className="rk-issue__sec-head">
          <h3 className="rk-docs__heading">Sub-issues{list.length ? ` · ${done}/${list.length}` : ""}</h3>
          {canUse(p.issue) ? (
            <IconButton
              icon="plus"
              label="New sub-issue"
              size="sm"
              onClick={() => making.set({ space: p.issue.space, parent: p.issue.id })}
            />
          ) : null}
        </div>
        {list.length ? (
          <ul className="rk-docs__mark-list">
            {list.map((i) => (
              <IssueLine key={i.id} issue={i} />
            ))}
          </ul>
        ) : null}
      </section>
    )
  }

  /** The other issue of a relation: the console's copy, else read; one in a space the person can't view stays its key. */
  function useOther(id: string) {
    useVersion(store.hub)
    const known = store.get(id)
    const read = useLoad(async () => {
      if (known) return known
      const got = await ctx.api.issues.get(id)
      store.take(got)
      return got
    }, [id])
    return known ?? read.value()
  }

  function RelationLine(p: { issue: Issue; kind: IssueRelationKind; other: string; otherKey: string }) {
    const other = useOther(p.other)
    const drop = canUse(p.issue) ? (
      <IconButton
        icon="x"
        size="sm"
        label={`Remove the relation to ${p.otherKey}`}
        onClick={() =>
          void ctx.api.issues
            .unrelate({ issue: p.issue.id, kind: p.kind, other: p.other })
            .then(store.take)
            .catch(fail("The relation wasn't removed"))
        }
      />
    ) : null
    if (other) return <IssueLine issue={other} end={drop} />
    return (
      <li className="rk-issue__line">
        <span className="rk-docs__mark rk-issue__hidden" data-tip="In a project you can't view">
          <Icon name="lock" size="sm" />
          <span className="rk-issue__key">{p.otherKey}</span>
        </span>
        {drop}
      </li>
    )
  }

  const relate = async (i: Issue) => {
    const kind = await ctx.ui.prompt<string>({
      title: `Relate ${i.key}`,
      field: { key: "kind", kind: "enum", title: "How", options: RELATIONS.map((r) => ({ value: r.kind, label: r.label })) },
      value: "related",
      confirm: "Next",
    })
    if (!kind) return
    const key = await ctx.ui.prompt<string>({
      title: `${RELATIONS.find((r) => r.kind === kind)?.label ?? "Related to"}…`,
      field: { key: "key", kind: "text", title: "Issue", required: true, placeholder: "ROOK-12" },
      confirm: "Relate",
    })
    if (!key?.trim()) return
    try {
      const other = await ctx.api.issues.byKey(key.trim().toUpperCase())
      store.take(other)
      store.take(await ctx.api.issues.relate({ issue: i.id, kind: kind as IssueRelationKind, other: other.id }))
    } catch (e) {
      fail("The relation wasn't added")(e)
    }
  }

  function Relations(p: { issue: Issue }) {
    const rs = p.issue.relations
    return (
      <section className="rk-issue__sec" aria-label="Relations">
        <div className="rk-issue__sec-head">
          <h3 className="rk-docs__heading">Relations</h3>
          {canUse(p.issue) ? (
            <IconButton icon="plus" label="Add a relation" size="sm" onClick={() => void relate(p.issue)} />
          ) : null}
        </div>
        {RELATIONS.map((r) => {
          const these = rs.filter((x) => x.kind === r.kind)
          if (!these.length) return null
          return (
            <div key={r.kind} className="rk-issue__rel">
              <span className="rk-issue__rel-kind">{r.label}</span>
              <ul className="rk-docs__mark-list">
                {these.map((x) => (
                  <RelationLine key={`${x.kind}:${x.issue}`} issue={p.issue} kind={x.kind} other={x.issue} otherKey={x.key} />
                ))}
              </ul>
            </div>
          )
        })}
      </section>
    )
  }

  /** A change in an issue's history in words: "set the priority to High". */
  const activityText = (a: IssueActivity, sd?: SpaceIssues): string | undefined => {
    const v = (x: IssueActivity["from"]) => fromValue(x ?? null)
    const stateName = (s: unknown) => (typeof s === "string" ? (sd?.states?.find((x) => x.id === s)?.name ?? s) : "")
    const list = (x: unknown) => (Array.isArray(x) ? x.map(String) : [])
    switch (a.kind) {
      case "created":
        return "made the issue"
      case "title":
        return `renamed it to “${String(v(a.to) ?? "")}”`
      case "state":
        return `moved it to ${stateName(v(a.to))}`
      case "priority":
        return `set the priority to ${priorityOf((v(a.to) as IssuePriority) ?? "none").label}`
      case "estimate":
        return v(a.to) === null || v(a.to) === undefined ? "cleared the estimate" : `estimated it at ${String(v(a.to))}`
      case "due":
        return v(a.to) ? `set it due ${String(v(a.to))}` : "cleared the due date"
      case "cycle":
        return v(a.to) ? "planned it for a cycle" : "took it out of its cycle"
      case "parent":
        return v(a.to) ? "made it a sub-issue" : "made it an issue of its own"
      case "assignees": {
        const to = list(v(a.to)).map(name)
        return to.length ? `assigned it to ${to.join(", ")}` : "unassigned it"
      }
      case "labels": {
        const to = list(v(a.to)).map((id) => sd?.labels?.find((l) => l.id === id)?.name ?? id)
        return to.length ? `labelled it ${to.join(", ")}` : "took its labels off"
      }
      case "relation":
        return "changed its relations"
      default:
        // Comments show as themselves, and moves in the manual order say nothing worth reading.
        return undefined
    }
  }

  function CommentBody(p: { comment: IssueComment }) {
    return (
      // The editor view of a comment is made as it comes near the screen; the text holds its place until then.
      <WhenNear fallback={<div className="sp-pre sp-muted">{p.comment.body}</div>}>
        <RichText
          key={`${p.comment.id}:${p.comment.editedAt?.getTime() ?? 0}`}
          ctx={ctx}
          label={`Comment by ${name(p.comment.createdBy)}`}
          value={p.comment.body}
          readOnly
          features={{ formatting: true, markdown: true, mentions: true, code: true }}
        />
      </WhenNear>
    )
  }

  function Composer(p: {
    label: string
    submit: string
    start?: string
    onSubmit: (body: string) => Promise<void>
    onCancel?: () => void
  }) {
    const [text, setText] = useState(p.start ?? "")
    const [busy, setBusy] = useState(false)
    const [round, setRound] = useState(0)
    const mentions = useMemo(() => peopleSource(ctx), [])
    const send = async () => {
      if (!text.trim() || busy) return
      setBusy(true)
      try {
        await p.onSubmit(text.trim())
        setText("")
        setRound((n) => n + 1)
      } catch (e) {
        fail("The comment wasn't saved")(e)
      } finally {
        setBusy(false)
      }
    }
    return (
      <div className="rk-issue__composer">
        <RichText
          key={round}
          ctx={ctx}
          label={p.label}
          value={text}
          onChange={setText}
          placeholder="Write a comment, @ to mention someone"
          features={{ formatting: true, markdown: true, mentions: true, shortcuts: true, code: true }}
          mentions={mentions}
        />
        <div className="rk-row rk-row--end">
          {p.onCancel ? (
            <Button size="sm" onClick={p.onCancel}>
              Cancel
            </Button>
          ) : null}
          <Button size="sm" variant="primary" disabled={!text.trim() || busy} onClick={() => void send()}>
            {p.submit}
          </Button>
        </div>
      </div>
    )
  }

  /** The issue's comments with their answers and its history, oldest first, and a comment to write. */
  function Activity(p: { issue: Issue }) {
    const people = usePeople(ctx)
    const me = ctx.caps?.get<{ principal?: string }>("sparrow.hub.user")?.principal
    const comments = useLoad(() => ctx.api.issues.comments(p.issue.id), [p.issue.id])
    const history = useLoad(() => ctx.api.issues.history(p.issue.id), [p.issue.id])
    const [replying, setReplying] = useState<string | undefined>()
    const [editing, setEditing] = useState<string | undefined>()
    const sd = store.space(p.issue.space)
    // A change the watch brings may be a comment or a change made elsewhere: both are read again.
    const at = p.issue.updatedAt.getTime()
    const seen = useRef(at)
    useEffect(() => {
      if (seen.current === at) return
      seen.current = at
      void comments.reload()
      void history.reload()
    }, [at, comments, history])
    const all = comments.value() ?? []
    const top = all.filter((c) => !c.parent)
    const answers = (id: string) => all.filter((c) => c.parent === id)
    type Entry = { at: number; comment?: IssueComment; activity?: IssueActivity; text?: string }
    const entries: Entry[] = [
      ...top.map((c) => ({ at: c.createdAt.getTime(), comment: c })),
      ...(history.value() ?? []).flatMap((a) => {
        const text = activityText(a, sd)
        return text ? [{ at: a.at.getTime(), activity: a, text }] : []
      }),
    ].sort((a, b) => a.at - b.at)

    const commentMenu = (c: IssueComment): MenuItem[] => {
      const out: MenuItem[] = []
      if (c.createdBy === me) out.push({ label: "Edit", icon: "pencil", run: () => setEditing(c.id) })
      if (c.createdBy === me || atLeast(p.issue.level, "manage"))
        out.push({
          label: "Delete",
          icon: "trash",
          danger: true,
          run: () =>
            void ctx.api.issues
              .deleteComment(c.id)
              .then(() => comments.reload())
              .catch(fail("The comment wasn't deleted")),
        })
      return out
    }

    const commentView = (c: IssueComment, reply = false) => (
      <div key={c.id} className={cx("rk-issue__comment", { "rk-issue__comment--answer": reply })}>
        <div className="rk-issue__comment-head">
          <AvatarStack people={[{ name: people(c.createdBy) }]} size="xs" />
          <span className="rk-strong">{people(c.createdBy)}</span>
          <span className="sp-muted sp-small" data-tip={c.createdAt.toLocaleString()}>
            {ago(c.createdAt)}
            {c.editedAt ? " · edited" : ""}
          </span>
          <span className="rk-grow" />
          {!reply && canUse(p.issue) ? (
            <Button size="sm" variant="ghost" onClick={() => setReplying(c.id)}>
              Reply
            </Button>
          ) : null}
          {commentMenu(c).length ? <Menu items={commentMenu(c)} label="Comment actions" /> : null}
        </div>
        {editing === c.id ? (
          <Composer
            label="Edit the comment"
            submit="Save"
            start={c.body}
            onCancel={() => setEditing(undefined)}
            onSubmit={async (body) => {
              await ctx.api.issues.editComment(c.id, body)
              setEditing(undefined)
              await comments.reload()
            }}
          />
        ) : (
          <CommentBody comment={c} />
        )}
      </div>
    )

    return (
      <section className="rk-issue__sec" aria-label="Activity">
        <h3 className="rk-docs__heading">Activity</h3>
        <ol className="rk-issue__activity">
          {entries.map((e) =>
            e.comment ? (
              <li key={`c:${e.comment.id}`} className="rk-issue__thread">
                {commentView(e.comment)}
                {answers(e.comment.id).map((a) => commentView(a, true))}
                {replying === e.comment.id ? (
                  <Composer
                    label={`Answer ${people(e.comment.createdBy)}`}
                    submit="Reply"
                    onCancel={() => setReplying(undefined)}
                    onSubmit={async (body) => {
                      await ctx.api.issues.comment({ issue: p.issue.id, parent: e.comment!.id, body })
                      setReplying(undefined)
                      await comments.reload()
                    }}
                  />
                ) : null}
              </li>
            ) : (
              <li key={`a:${e.activity!.seq}`} className="rk-issue__event">
                <span className="rk-strong">{people(e.activity!.by)}</span> {e.text}
                <span className="sp-muted"> · {ago(e.activity!.at)}</span>
              </li>
            ),
          )}
        </ol>
        {comments.error() ? <div className="sp-small rk-issue__error">{comments.error()}</div> : null}
        {canUse(p.issue) ? (
          <Composer
            label="Comment"
            submit="Comment"
            onSubmit={async (body) => {
              await ctx.api.issues.comment({ issue: p.issue.id, body })
              await comments.reload()
            }}
          />
        ) : null}
      </section>
    )
  }

  /** The issue's properties, each changed in place. */
  function Properties(p: { issue: Issue }) {
    const i = p.issue
    const sd = store.space(i.space)
    const use = canUse(i)
    const people = usePeopleList(ctx)
    const st = stateOf(i, sd)
    const toggle = (list: readonly string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
    const assignMenu: MenuItem[] = people.map((u) => ({
      label: u.label,
      checked: i.assignees.includes(u.value),
      run: () => void change(i, { assignees: toggle(i.assignees, u.value) }),
    }))
    const labelMenu: MenuItem[] = (sd?.labels ?? []).map((l) => ({
      label: l.name,
      checked: i.labels.includes(l.id),
      run: () => void change(i, { labels: toggle(i.labels, l.id) }),
    }))
    if (sd?.space && atLeast(sd.space.level, "manage"))
      labelMenu.push({
        label: "New label…",
        icon: "plus",
        group: "new",
        run: async () => {
          const label = await ctx.ui.prompt<string>({
            title: "New label",
            field: { key: "name", kind: "text", title: "Name", required: true },
            confirm: "Make it",
          })
          if (!label?.trim()) return
          try {
            const l = await ctx.api.issues.createLabel({ space: i.space, name: label.trim() })
            await store.loadSpace(i.space)
            await change(i, { labels: [...i.labels, l.id] })
          } catch (e) {
            fail("The label wasn't made")(e)
          }
        },
      })
    const parent = i.parent ? store.get(i.parent) : undefined
    const setEstimate = async () => {
      const v = await ctx.ui.prompt<number>({
        title: "Estimate",
        field: { key: "estimate", kind: "number", title: "Estimate", min: 0 },
        value: i.estimate,
        confirm: "Save",
      })
      if (v === undefined) return
      void change(i, v === null || Number.isNaN(Number(v)) ? { clear: ["estimate"] } : { estimate: Number(v) })
    }
    return (
      <dl className="rk-issue__props">
        <dt>Status</dt>
        <dd>
          <Select
            label="Status"
            value={i.state}
            readOnly={!use}
            options={(sd?.states ?? [{ id: i.state, name: st.name, category: i.category }]).map((s) => ({
              value: s.id,
              label: s.name,
            }))}
            onChange={(v) => void change(i, { state: v })}
          />
        </dd>
        <dt>Priority</dt>
        <dd>
          <Select
            label="Priority"
            value={i.priority}
            readOnly={!use}
            options={PRIORITIES.map((x) => ({ value: x.value, label: x.label, icon: x.icon }))}
            onChange={(v) => void change(i, { priority: v as IssuePriority })}
          />
        </dd>
        <dt>Assignees</dt>
        <dd>
          {i.assignees.length ? (
            <AvatarStack people={i.assignees.map((a) => ({ name: name(a) }))} size="sm" />
          ) : (
            <span className="sp-muted">{NO_ONE}</span>
          )}
          <span className="rk-issue__names">{i.assignees.map(name).join(", ")}</span>
          {use && assignMenu.length ? <Menu items={assignMenu} label="Assign" icon="user-plus" /> : null}
        </dd>
        <dt>Labels</dt>
        <dd>
          {i.labels.length ? (
            i.labels.map((id) => <Badge key={id}>{sd?.labels?.find((l) => l.id === id)?.name ?? "…"}</Badge>)
          ) : (
            <span className="sp-muted">None</span>
          )}
          {use && labelMenu.length ? <Menu items={labelMenu} label="Labels" icon="tag" /> : null}
        </dd>
        <dt>Cycle</dt>
        <dd>
          <Select
            label="Cycle"
            value={i.cycle ?? ""}
            readOnly={!use}
            noneLabel="None"
            options={(sd?.cycles ?? []).map((c) => ({ value: c.id, label: c.name || `Cycle ${c.number}` }))}
            onChange={(v) => void change(i, v ? { cycle: v } : { clear: ["cycle"] })}
          />
        </dd>
        <dt>Due</dt>
        <dd>
          <DatePicker
            label="Due"
            value={i.due ?? null}
            readOnly={!use}
            onChange={(v) => void change(i, v ? { due: v } : { clear: ["due"] })}
          />
        </dd>
        <dt>Estimate</dt>
        <dd>
          <span className={i.estimate === undefined ? "sp-muted" : undefined}>{i.estimate ?? "None"}</span>
          {use ? <IconButton icon="pencil" size="sm" label="Change the estimate" onClick={() => void setEstimate()} /> : null}
        </dd>
        {i.parent ? (
          <>
            <dt>Parent</dt>
            <dd>
              {parent ? (
                <button type="button" className="rk-issue__link" onClick={() => open(parent)}>
                  {parent.key} {parent.title}
                </button>
              ) : (
                <span className="sp-muted">…</span>
              )}
            </dd>
          </>
        ) : null}
        <dt>Made</dt>
        <dd className="sp-muted">
          {ago(i.createdAt)} by {name(i.createdBy)}
        </dd>
      </dl>
    )
  }

  function IssueView(p: { target: Ref }) {
    const id = p.target.id
    const info = useLoad(async () => {
      const got = UUID.test(id) ? await ctx.api.issues.get(id) : await ctx.api.issues.byKey(id)
      store.take(got)
      return got
    }, [id])
    useVersion(store.hub)
    const loaded = info.value()
    const i = (loaded && store.get(loaded.id)) ?? loaded
    const space = i?.space
    const parent = i?.parent
    useEffect(() => {
      if (!space) return
      store.ensureSpace(space)
      if (parent && !store.get(parent))
        void ctx.api.issues
          .get(parent)
          .then(store.take)
          .catch(() => {})
    }, [space, parent])
    useEffect(() => (space ? ctx.api.enterSpace(space) : undefined), [space])
    return (
      <Loading data={info} what="the issue">
        {() =>
          i ? (
            <Page label={`${i.key} ${i.title}`}>
              <div className="rk-issue">
                <div className="rk-issue__main">
                  <div className="rk-issue__kicker">
                    <span className="rk-issue__key">{i.key}</span>
                    <span className="sp-muted">{spaceOf(i.space)?.name ?? ""}</span>
                  </div>
                  <InlineField
                    variant="title"
                    label="Title"
                    value={i.title}
                    readOnly={!canUse(i)}
                    onCommit={(t) => t.trim() && void change(i, { title: t.trim() })}
                  />
                  <Description issue={i} />
                  <SubIssues issue={i} />
                  <Relations issue={i} />
                  <Activity issue={i} />
                </div>
                <aside className="rk-issue__side" aria-label="Properties">
                  <Properties issue={i} />
                </aside>
              </div>
            </Page>
          ) : (
            <Empty icon="ticket" title="This issue is gone" />
          )
        }
      </Loading>
    )
  }

  /** What can be done on an issue's page: the shell draws them. */
  const actions = (target?: Ref): MenuItem[] => {
    const i = target ? store.get(target.id) : undefined
    return i ? issueMenu(i).filter((m) => m.label !== "Open") : []
  }

  return {
    has: store.has,
    targets: () => targets.values(),
    spaceCollection,
    mineCollection,
    Layer: drawnOnce(NewIssue),
    page: { render: IssueView, actions },
  }
}

/** Everyone who can sign in, as choices: their principal and name. */
export function usePeopleList(ctx: Ctx): { value: string; label: string }[] {
  const list = useLoad(async () => (ctx.api.has("magpie.users") ? await ctx.api.users.list(false) : []), [])
  return (list.value() ?? [])
    .filter((u) => !u.disabled)
    .map((u) => ({ value: u.principal, label: u.name || u.handle || u.login || u.principal }))
}
