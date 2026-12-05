// People, groups and grants. People lists the identity provider's accounts when Rookery set it up (Zitadel), else
// those who signed in.

import {
  type Account,
  type AccountState,
  accessFacet,
  type Grant,
  type GrantList,
  type Group,
  type Level,
  type Tone,
  type User,
} from "@crow/console/api"
import {
  createAction,
  kinds,
  Loading,
  Missing,
  peopleOf,
  Section,
  useAction,
  useNotifyCollection,
  usePeople,
} from "@crow/console/common"
import { ago, parsePrincipal, principalLabel, when } from "@crow/console/format"
import { type Loaded, load, useLoad } from "@crow/console/load"
import type { Cell, Column, Filter, Item, MenuItem, Ref } from "@crow/kit"
import { Badge, Button, CopyBlock, cell, Dialog, Empty, Form, Table, useCell, useVersion } from "@crow/kit"
import { useEffect, useState } from "react"
import type { Ctx } from "../ctx"
import { AddPersonFlow } from "./invites"

/** Loads by key, each once and again on `open`; `shown` is the key the collection shows now. */
function keyedLoads<T>(fetch: (key: string) => Promise<T>) {
  const tick = cell(0)
  const shown = cell<string | undefined>(undefined)
  const map = new Map<string, Loaded<T>>()
  const bump = () => tick.set(tick.peek() + 1)
  const of = (key: string | undefined) => (key ? map.get(key) : undefined)
  return {
    tick,
    shown,
    of,
    /** Loads the key, or loads it again. */
    open(key: string) {
      const l = map.get(key)
      if (l) {
        void l.reload()
        return
      }
      const n = load(() => fetch(key))
      map.set(key, n)
      n.subscribe(bump)
      bump()
    },
    /** Tells the layers watching `tick` to look again. */
    touch: bump,
    reload: (key: string) => map.get(key)?.reload() ?? Promise.resolve(),
    loading: () => {
      const key = shown.get()
      return !!key && (map.get(key)?.loading() ?? true)
    },
    error: () => of(shown.get())?.error(),
  }
}

type Granted = Grant & { inherited?: boolean }

/**
 * The grants on a resource as a collection: who has which level, with granting and taking away. `resourceOf` names
 * the resource for the thing the collection is for (none for one that is not); `named` lists a direct grant's resource
 * in place of "here", for a collection whose resource is not the thing it is on.
 */
export function grantsPlace(
  ctx: Ctx,
  resourceOf: (target?: Ref) => string | undefined,
  opts: { named?: boolean; onShow?: (target?: Ref) => undefined | (() => void) } = {},
) {
  const named = !!opts.named
  const has = () => ctx.api.has("rookery.access") || ctx.api.has("magpie.access")
  const act = createAction(ctx)
  const store = keyedLoads<GrantList>((r) => ctx.api.access.grants(r))
  const granting = cell<string | undefined>(undefined)
  const people = peopleOf(ctx)
  const revoke = async (resource: string, g: Grant) => {
    const ok = await ctx.ui.confirm({
      title: `Take ${g.level} away from ${people(g.principal)}?`,
      confirm: "Take away",
      danger: true,
    })
    if (ok)
      await act.run("Taking the grant away", async () => {
        await ctx.api.access.revoke(resource, g.principal)
        await store.reload(resource)
      })
  }
  const items = (_q: unknown, target?: Ref): Item[] => {
    const resource = resourceOf(target)
    const gl = store.of(resource)?.value()
    if (!resource || !gl) return []
    const owner: Item[] = gl.owner
      ? [{ id: `owner:${gl.owner}`, label: people(gl.owner), icon: "user", meta: "owner", fields: { level: "owner", from: "" } }]
      : []
    const rows: Granted[] = [...gl.grants, ...gl.inherited.map((g) => ({ ...g, inherited: true }))]
    return [
      ...owner,
      ...rows.map((g) => {
        const from = g.inherited ? `inherited from ${g.resource}` : named ? g.resource : "here"
        return {
          id: `${g.principal}@${g.resource}`,
          label: people(g.principal),
          icon: g.principal.startsWith("group:") ? "users" : "user",
          meta: [g.level, from].join(" · "),
          menu: [{ label: "Take away", danger: true, disabled: !!g.inherited, run: () => void revoke(resource, g) }],
          fields: { level: g.level, from, grantedBy: `${people(g.createdBy)}, ${ago(g.createdAt)}` },
        }
      }),
    ]
  }
  const field = (it: Item, key: string) => String(it.fields?.[key] ?? "")
  const columns: Column<Item>[] = [
    { key: "who", title: "Who", value: (it) => it.label },
    {
      key: "level",
      title: "Level",
      sortValue: (it) => field(it, "level"),
      render: (it) => {
        const level = field(it, "level")
        return <Badge tone={level === "manage" || level === "owner" ? "warn" : "neutral"}>{level}</Badge>
      },
    },
    { key: "from", title: "From", value: (it) => field(it, "from") },
    { key: "grantedBy", title: "Granted by", value: (it) => field(it, "grantedBy") },
  ]
  const filters: Filter[] = [{ kind: "facet", id: "level", label: "Level", field: "level" }]
  const actions = (target?: Ref): MenuItem[] => {
    const resource = resourceOf(target)
    return has() && resource ? [{ label: "Grant", icon: "plus", primary: true, run: () => granting.set(resource) }] : []
  }
  const error = () => {
    const e = store.error()
    return e
      ? { title: "Could not load the grants", detail: e, retry: () => void store.reload(store.shown.peek() ?? "") }
      : undefined
  }
  function Layer(p: { target?: Ref }) {
    const tick = useCell(store.tick)
    const people_ = usePeople(ctx)
    const resource = resourceOf(p.target)
    const at = useCell(granting)
    useEffect(() => {
      store.shown.set(resource)
      if (resource && has()) store.open(resource)
    }, [resource])
    const targetId = p.target?.id
    // biome-ignore lint/correctness/useExhaustiveDependencies: what it does depends on the thing alone.
    useEffect(() => opts.onShow?.(p.target), [targetId])
    useNotifyCollection(ctx, Layer, [tick, people_], p.target)
    return (
      <Dialog open={!!at} onClose={() => granting.set(undefined)} title="Grant a level" description={at}>
        {at ? (
          <Form
            key={at}
            fields={[
              { key: "principal", kind: "text", title: "Who", required: true, mono: true },
              {
                key: "level",
                kind: "enum",
                title: "Level",
                required: true,
                segmented: true,
                options: [
                  { value: "view", label: "View" },
                  { value: "use", label: "Use" },
                  { value: "manage", label: "Manage" },
                ],
              },
            ]}
            value={{ level: "use" }}
            submit="Grant"
            onSubmit={async (v) => {
              await ctx.api.access.grant(at, parsePrincipal(String(v.principal)), v.level as Level)
              granting.set(undefined)
              await store.reload(at)
            }}
          />
        ) : null}
      </Dialog>
    )
  }
  return { has, items, columns, filters, actions, layer: Layer, loading: store.loading, error, touch: store.touch }
}

function GrantsEditorInner(p: { ctx: Ctx; resource: string; title?: string }) {
  const ctx = p.ctx
  const grants = useLoad(() => ctx.api.access.grants(p.resource), [p.resource])
  const act = useAction(ctx)
  const people = usePeople(ctx)
  const [adding, setAdding] = useState(false)
  const revoke = async (g: Grant) => {
    const ok = await ctx.ui.confirm({
      title: `Take ${g.level} away from ${people(g.principal)}?`,
      confirm: "Take away",
      danger: true,
    })
    if (ok)
      await act.run("Taking the grant away", async () => {
        await ctx.api.access.revoke(p.resource, g.principal)
        await grants.reload()
      })
  }
  return (
    <Section
      title={p.title ?? "Grants"}
      sub={<span className="sp-mono">{p.resource}</span>}
      end={
        <Button size="sm" icon="plus" onClick={() => setAdding(true)}>
          Grant
        </Button>
      }
    >
      <Loading data={grants} what="the grants">
        {(gl) => (
          <>
            {gl.owner ? <div className="sp-small">Owner: {people(gl.owner)}</div> : null}
            <Table
              rows={[...gl.grants, ...gl.inherited.map((g) => ({ ...g, inherited: true }))]}
              rowKey={(g: Granted) => `${g.principal}@${g.resource}`}
              columns={[
                { key: "principal", title: "Who", value: (g: Grant) => people(g.principal) },
                {
                  key: "level",
                  title: "Level",
                  render: (g: Grant) => <Badge tone={g.level === "manage" ? "warn" : "neutral"}>{g.level}</Badge>,
                },
                {
                  key: "from",
                  title: "From",
                  value: (g: Granted) => (g.inherited ? `inherited from ${g.resource}` : "here"),
                },
                {
                  key: "createdBy",
                  title: "Granted by",
                  value: (g: Grant) => `${people(g.createdBy)}, ${ago(g.createdAt)}`,
                },
              ]}
              menu={(g: Granted) => [{ label: "Take away", danger: true, disabled: !!g.inherited, run: () => void revoke(g) }]}
              empty={<Empty title="No grants" />}
            />
          </>
        )}
      </Loading>
      <Dialog open={adding} onClose={() => setAdding(false)} title="Grant a level" description={p.resource}>
        <Form
          fields={[
            { key: "principal", kind: "text", title: "Who", required: true, mono: true },
            {
              key: "level",
              kind: "enum",
              title: "Level",
              required: true,
              segmented: true,
              options: [
                { value: "view", label: "View" },
                { value: "use", label: "Use" },
                { value: "manage", label: "Manage" },
              ],
            },
          ]}
          value={{ level: "use" }}
          submit="Grant"
          onSubmit={async (v) => {
            await ctx.api.access.grant(p.resource, parsePrincipal(String(v.principal)), v.level as Level)
            setAdding(false)
            await grants.reload()
          }}
        />
      </Dialog>
    </Section>
  )
}

/** The grants on one resource, with adding and taking away, as a section of a page. */
export function GrantsEditor(p: { ctx: Ctx; resource: string; title?: string }) {
  if (!p.ctx.api.hasAccess(p.resource)) return <Missing api={p.ctx.api} facet={accessFacet(p.resource)} what="Grants" />
  return <GrantsEditorInner ctx={p.ctx} resource={p.resource} title={p.title} />
}

const stateTone: Record<AccountState, Tone> = { active: "ok", inactive: "danger", initial: "info", locked: "warn" }
const stateLabel: Record<AccountState, string> = {
  active: "active",
  inactive: "deactivated",
  initial: "invited",
  locked: "locked",
}

/** What People, Groups and a group's members read: loaded while one of them is shown. */
function accessStore(ctx: Ctx) {
  const has = () => ctx.api.has("magpie.users")
  const users = load(() => (has() ? ctx.api.users.list(true) : Promise.resolve([] as User[])))
  const groups = load(() => (has() ? ctx.api.users.groups() : Promise.resolve([] as Group[])))
  // The accounts are for administrators, on a hub with an accounts facet: anyone else sees the records.
  const directory = load(async () => {
    if (!ctx.api.accounts.available()) return { managed: false, accounts: [] as Account[] }
    return ctx.api.accounts.list().then(
      (accounts) => ({ managed: true, accounts }),
      () => ({ managed: false, accounts: [] as Account[] }),
    )
  })
  const groupName = (id: string) => groups.value()?.find((g) => g.id === id)?.name ?? id
  // Anyone may read the people, but an administrator alone sees their email, sign-in, groups and last visit, and
  // changes them: the nav asks again once this is known.
  const me = load(async () => (has() ? (await ctx.api.users.me()).admin : false))
  me.subscribe(() => ctx.ui.nav.refresh())
  const admin = () => me.value() === true
  return { has, users, groups, directory, groupName, me, admin }
}

type Store = ReturnType<typeof accessStore>

const loadError = (what: string, ...ls: Pick<Loaded<unknown>, "error" | "reload">[]) => {
  const bad = ls.find((l) => l.error() !== undefined)
  return bad ? { title: `Could not load ${what}`, detail: bad.error()!, retry: () => void bad.reload() } : undefined
}

/** People: the identity provider's accounts when the hub has an accounts facet, else the records of those who signed in. */
function peoplePlace(ctx: Ctx, store: Store) {
  const act = createAction(ctx)
  const adding = cell(false)
  const resetting = cell<Account | undefined>(undefined)
  const link = cell<{ title: string; link: string } | undefined>(undefined)
  const managed = () => !!store.directory.value()?.managed
  const reload = async () => {
    await store.directory.reload()
    await store.users.reload()
  }
  const setActive = async (a: Account, active: boolean) => {
    if (!active) {
      const ok = await ctx.ui.confirm({
        title: `Deactivate ${a.name}?`,
        body: "They can no longer sign in. You can reactivate them.",
        confirm: "Deactivate",
        danger: true,
      })
      if (!ok) return
    }
    await act.run(active ? "Reactivating" : "Deactivating", async () => {
      await (active ? ctx.api.accounts.reactivate(a.subject) : ctx.api.accounts.deactivate(a.subject))
      await reload()
    })
  }
  const remove = async (a: Account) => {
    const ok = await ctx.ui.confirm({
      title: `Remove ${a.name}?`,
      body: `Their account ${a.login} goes from the identity provider and cannot be brought back. Their record of what they did stays, disabled.`,
      confirm: "Remove",
      danger: true,
    })
    if (ok)
      await act.run("Removing", async () => {
        await ctx.api.accounts.remove(a.subject)
        await reload()
      })
  }
  const toggle = async (u: User) => {
    if (!u.disabled) {
      const ok = await ctx.ui.confirm({
        title: `Stop ${u.name} from signing in?`,
        body: "Their calls are refused from now on. You can let them in again.",
        confirm: "Disable",
        danger: true,
      })
      if (!ok) return
    }
    await act.run(u.disabled ? "Enabling" : "Disabling", async () => {
      await ctx.api.users.setDisabled(u.id, !u.disabled)
      await store.users.reload()
    })
  }
  const groupsOf = (ids: readonly string[]) => ids.map(store.groupName).join(", ")
  const accountItem = (a: Account): Item => {
    const state = stateLabel[a.state] ?? a.state
    // The record of someone who has signed in, by how they sign in.
    const user = store.users.value()?.find((u) => u.login === a.login)
    const notes = [a.machine ? "service account" : "", user?.disabled && a.state !== "inactive" ? "disabled here" : ""]
    return {
      id: a.subject,
      label: a.name,
      icon: a.machine ? "server" : "user",
      meta: [a.login, state].join(" · "),
      menu: [
        a.state === "inactive"
          ? { label: "Reactivate", run: () => void setActive(a, true) }
          : { label: "Deactivate", danger: true, run: () => void setActive(a, false) },
        { label: "Reset password", disabled: a.machine, run: () => resetting.set(a) },
        { label: "Remove", danger: true, run: () => void remove(a) },
      ],
      fields: {
        login: a.login,
        email: a.email ?? "",
        state,
        tone: stateTone[a.state] ?? "neutral",
        notes: notes.filter(Boolean).join(" "),
        groups: groupsOf(user?.groups ?? []),
        seen: user?.lastSeenAt?.getTime() ?? 0,
        seenAgo: user?.lastSeenAt ? ago(user.lastSeenAt) : "never",
      },
    }
  }
  const userItem = (u: User): Item => ({
    id: u.id,
    label: u.name,
    icon: "user",
    meta: u.login ?? principalLabel(u.principal),
    menu: store.admin()
      ? [{ label: u.disabled ? "Let sign in" : "Disable", danger: !u.disabled, run: () => void toggle(u) }]
      : [],
    fields: {
      login: u.login ?? principalLabel(u.principal),
      email: u.email ?? "",
      state: u.disabled ? "disabled" : "",
      tone: "danger",
      notes: "",
      groups: groupsOf(u.groups),
      seen: u.lastSeenAt?.getTime() ?? 0,
      seenAgo: ago(u.lastSeenAt),
      handle: u.handle ? `@${u.handle}` : "",
      since: ago(u.createdAt),
      sinceAt: u.createdAt?.getTime() ?? 0,
    },
  })
  const items = (): Item[] => {
    const dir = store.directory.value()
    if (!dir) return []
    return dir.managed ? dir.accounts.map(accountItem) : (store.users.value() ?? []).map(userItem)
  }
  const field = (it: Item, key: string) => String(it.fields?.[key] ?? "")
  // What anyone may read of a person: their name, handle and since when they are here. An administrator also sees how
  // they sign in, their email, state, groups and last visit.
  const publicColumns: Column<Item>[] = [
    { key: "name", title: "Name", value: (it) => it.label },
    { key: "handle", title: "Handle", value: (it) => field(it, "handle") },
    { key: "since", title: "Here since", value: (it) => field(it, "since"), sortValue: (it) => it.fields?.sinceAt },
  ]
  const adminColumns: Column<Item>[] = [
    { key: "name", title: "Name", value: (it) => it.label },
    { key: "login", title: "Sign-in", value: (it) => field(it, "login") },
    { key: "email", title: "Email", value: (it) => field(it, "email") },
    {
      key: "state",
      title: "State",
      sortValue: (it) => field(it, "state"),
      render: (it) =>
        field(it, "state") ? (
          <span>
            <Badge tone={field(it, "tone") as Tone}>{field(it, "state")}</Badge>
            {field(it, "notes") ? ` ${field(it, "notes")}` : ""}
          </span>
        ) : null,
    },
    { key: "groups", title: "Groups", value: (it) => field(it, "groups") },
    { key: "seen", title: "Last seen", value: (it) => field(it, "seenAgo"), sortValue: (it) => it.fields?.seen },
  ]
  const columns = () => (store.admin() ? adminColumns : publicColumns)
  const filters: Filter[] = [{ kind: "facet", id: "state", label: "State", field: "state" }]
  const actions = (): MenuItem[] =>
    managed() ? [{ label: "Add person", icon: "plus", primary: true, run: () => adding.set(true) }] : []
  const loading = () => store.directory.loading() || (!managed() && store.users.loading())
  const error = () => loadError("the people", store.directory, ...(managed() ? [] : [store.users]))
  function Layer() {
    const dirVer = useVersion(store.directory)
    const usersVer = useVersion(store.users)
    const groupsVer = useVersion(store.groups)
    const meVer = useVersion(store.me)
    const isAdding = useCell(adding)
    const reset = useCell(resetting)
    const shown = useCell(link)
    useEffect(() => {
      if (!store.has()) return
      void store.directory.reload()
      void store.users.reload()
      void store.groups.reload()
    }, [])
    useNotifyCollection(ctx, Layer, [dirVer, usersVer, groupsVer, meVer])
    return (
      <>
        {managed() ? (
          <AddPersonFlow
            ctx={ctx}
            open={isAdding}
            groups={store.groups.value() ?? []}
            people={store.users.value() ?? []}
            onClose={() => adding.set(false)}
            onAdded={() => void reload()}
          />
        ) : null}
        <Dialog open={!!reset} onClose={() => resetting.set(undefined)} title={`Reset ${reset?.name ?? ""}'s password`}>
          <Form
            fields={[{ key: "mail", kind: "boolean", title: "Email them the link" }]}
            value={{ mail: false }}
            submit="Start the reset"
            onSubmit={async (v) => {
              const a = reset
              if (!a) return
              const r = await ctx.api.accounts.reset(a.subject, v.mail === true)
              resetting.set(undefined)
              if (r.link) link.set({ title: `A new password for ${a.name}`, link: r.link })
              else ctx.ui.toast({ title: `The provider emails ${a.login} a link`, tone: "ok" })
            }}
          />
        </Dialog>
        <Dialog open={!!shown} onClose={() => link.set(undefined)} title={shown?.title ?? ""}>
          {shown ? (
            <div className="rk-stack rk-stack--loose">
              <CopyBlock text={shown.link} label="Link" />
            </div>
          ) : null}
        </Dialog>
      </>
    )
  }
  return { has: store.has, items, columns, filters, actions, layer: Layer, loading, error }
}

/** The groups: each opens as a thing, with its members. */
function groupsPlace(ctx: Ctx, store: Store) {
  const k = kinds
  const act = createAction(ctx)
  const making = cell(false)
  const removeGroup = async (g: Group) => {
    const ok = await ctx.ui.confirm({
      title: `Delete the group ${g.name}?`,
      body: "Its grants go with it. Its members stay.",
      confirm: "Delete",
      danger: true,
    })
    if (ok)
      await act.run("Deleting the group", async () => {
        await ctx.api.users.deleteGroup(g.id)
        await store.groups.reload()
      })
  }
  const items = (): Item[] =>
    (store.groups.value() ?? []).map((g) => ({
      id: g.id,
      label: g.name,
      icon: "users",
      marks: [{ icon: "users", value: g.members, label: `${g.members} ${g.members === 1 ? "member" : "members"}` }],
      ...(g.description ? { description: g.description } : {}),
      ...(g.builtin ? { badges: [{ label: "built in" }] } : {}),
      ref: { kind: k.group, id: g.id, label: g.name },
      menu: [{ label: "Delete", danger: true, disabled: g.builtin, run: () => void removeGroup(g) }],
      fields: { description: g.description ?? "", members: g.members, builtin: g.builtin },
    }))
  const columns: Column<Item>[] = [
    { key: "name", title: "Group", value: (it) => it.label },
    { key: "description", title: "For", value: (it) => String(it.fields?.description ?? "") },
    {
      key: "members",
      title: "Members",
      align: "end",
      value: (it) => String(it.fields?.members ?? 0),
      sortValue: (it) => it.fields?.members,
    },
    { key: "builtin", title: "", sortable: false, render: (it) => (it.fields?.builtin ? <Badge>built in</Badge> : null) },
  ]
  function Layer() {
    const ver = useVersion(store.groups)
    const open = useCell(making)
    useEffect(() => {
      if (store.has()) void store.groups.reload()
    }, [])
    useNotifyCollection(ctx, Layer, [ver])
    return (
      <Dialog open={open} onClose={() => making.set(false)} title="New group">
        <Form
          fields={[
            { key: "name", kind: "text", title: "Name", required: true },
            { key: "description", kind: "text", title: "Description" },
          ]}
          submit="Make the group"
          onSubmit={async (v) => {
            await ctx.api.users.createGroup(String(v.name).trim(), v.description ? String(v.description) : undefined)
            making.set(false)
            await store.groups.reload()
          }}
        />
      </Dialog>
    )
  }
  return {
    has: store.has,
    admin: store.admin,
    items,
    columns,
    ops: { create: () => making.set(true) },
    layer: Layer,
    loading: store.groups.loading,
    error: () => loadError("the groups", store.groups),
  }
}

/** A group's members (`for` a group): adding someone and taking them out. */
function membersPlace(ctx: Ctx, store: Store) {
  const act = createAction(ctx)
  const members = keyedLoads<User[]>((id) => ctx.api.users.members(id))
  const adding = cell<string | undefined>(undefined)
  const items = (_q: unknown, target?: Ref): Item[] => {
    const id = target?.id
    return (members.of(id)?.value() ?? []).map((u) => ({
      id: u.id,
      label: u.name,
      icon: "user",
      meta: principalLabel(u.principal),
      menu: [
        {
          label: "Take out of the group",
          danger: true,
          run: () =>
            void act.run("Taking them out", async () => {
              await ctx.api.users.removeMember(id!, u.id)
              await members.reload(id!)
            }),
        },
      ],
      fields: { principal: principalLabel(u.principal), since: u.createdAt?.getTime() ?? 0, sinceWhen: when(u.createdAt) },
    }))
  }
  const columns: Column<Item>[] = [
    { key: "name", title: "Name", value: (it) => it.label },
    { key: "principal", title: "Sign-in", value: (it) => String(it.fields?.principal ?? "") },
    { key: "since", title: "First seen", value: (it) => String(it.fields?.sinceWhen ?? ""), sortValue: (it) => it.fields?.since },
  ]
  const actions = (target?: Ref): MenuItem[] =>
    target && store.has() ? [{ label: "Add someone", icon: "plus", primary: true, run: () => adding.set(target.id) }] : []
  function Layer(p: { target?: Ref }) {
    const id = p.target?.id
    const tick = useCell(members.tick)
    useVersion(store.users)
    const at = useCell(adding)
    useEffect(() => {
      members.shown.set(id)
      if (id && store.has()) {
        members.open(id)
        void store.users.reload()
      }
    }, [id])
    useNotifyCollection(ctx, Layer, [tick], p.target)
    const inGroup = members.of(at)?.value() ?? []
    const others = (store.users.value() ?? []).filter((u) => !u.disabled && !inGroup.some((m) => m.id === u.id))
    return (
      <Dialog open={!!at} onClose={() => adding.set(undefined)} title="Add someone">
        {others.length > 0 ? (
          <Form
            fields={[
              {
                key: "user",
                kind: "enum",
                title: "Person",
                required: true,
                options: others.map((u) => ({ value: u.id, label: `${u.name} (${principalLabel(u.principal)})` })),
              },
            ]}
            submit="Add"
            onSubmit={async (v) => {
              if (!at) return
              await ctx.api.users.addMember(at, String(v.user))
              adding.set(undefined)
              await members.reload(at)
            }}
          />
        ) : (
          <Empty title="Nobody left to add" />
        )}
      </Dialog>
    )
  }
  return {
    has: store.has,
    items,
    columns,
    actions,
    layer: Layer,
    loading: members.loading,
    error: () => {
      const e = members.error()
      return e
        ? { title: "Could not load the members", detail: e, retry: () => void members.reload(members.shown.peek() ?? "") }
        : undefined
    },
  }
}

/** The grants on any resource, the one chosen with "Show grants on…". */
function resourceGrantsPlace(ctx: Ctx) {
  const chosen: Cell<string | undefined> = cell<string | undefined>(undefined)
  const grants = grantsPlace(ctx, () => chosen.get(), { named: true })
  const choose = async () => {
    const r = await ctx.ui.prompt<string>({
      title: "Grants on a resource",
      field: { key: "resource", kind: "text", title: "Resource", required: true, mono: true, placeholder: "host://…" },
      value: chosen.peek() ?? "",
      confirm: "Show grants",
    })
    const path = r?.trim()
    if (!path) return
    chosen.set(path)
    grants.touch()
  }
  return {
    ...grants,
    has: () => ctx.api.has("magpie.users"),
    actions: (): MenuItem[] => [
      ...grants.actions(),
      {
        label: chosen.get() ? "Another resource" : "Show grants on…",
        icon: "search",
        primary: !chosen.get(),
        run: () => void choose(),
      },
    ],
  }
}

/** People, Groups and Grants, each a collection; and a group's members, a collection `for` a group. */
export function accessPlace(ctx: Ctx) {
  const store = accessStore(ctx)
  return {
    people: peoplePlace(ctx, store),
    groups: groupsPlace(ctx, store),
    grants: resourceGrantsPlace(ctx),
    members: membersPlace(ctx, store),
  }
}
