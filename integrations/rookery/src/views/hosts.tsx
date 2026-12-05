// Hosts: the list, adding one (the flow in addhost.tsx), and a host's record (rename, labels, apply, remove).

import type { HostEvent, HostInfo, Release } from "@crow/console/api"
import { type Ctx, createAction, jobStarted, kinds, Section, useAction, useNotifyCollection } from "@crow/console/common"
import { ago, atLeast, byProblems, hostTone, labelsText, parseLabels, when } from "@crow/console/format"
import type { Loaded } from "@crow/console/load"
import { type Call, describe } from "@crow/console/rpc"
import {
  type ActionItem,
  Actions,
  Badge,
  Callout,
  type Column,
  cell,
  createLoaded,
  type Filter,
  type Item,
  type MenuItem,
  Props,
  State,
  useVersion,
} from "@crow/kit"
import { useEffect, useState } from "react"
import { AddHostFlow } from "./addhost"
import { RolloutFlow } from "./rollout"

/** How long the watch waits before it starts again after it ended or failed. */
export const HOSTS_RETRY_MS = 3_000

/**
 * The hosts, shared by the place, its records in the sidebar and the host views: one Hosts.watch, the hosts as
 * they are and then each change. It starts on the first reload and starts again when it ends or fails.
 */
export function hostsStore(ctx: Ctx): Loaded<HostInfo[]> & { byId: (id: string) => HostInfo | undefined; stop: () => void } {
  const driver = createLoaded<HostInfo[]>(async () => {
    if (retry) clearTimeout(retry)
    retry = undefined
    await Promise.resolve()
    void watch()
  })
  const store = driver.store
  let first = true
  const show = (v: HostInfo[]) => {
    first = false
    driver.ok(v)
  }
  let call: Call | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  const watch = async () => {
    if (call || stopped) return
    if (!ctx.api.has("rookery.hosts")) {
      // No facets at all is a schema that has not arrived: the list is loading, not empty. A hub that has some and
      // not this one has no hosts to show.
      if (ctx.api.rpc.facets().length) show([])
      return
    }
    const c = ctx.api.hosts.watch()
    call = c
    const hosts = new Map<string, HostInfo>()
    let synced = false
    try {
      for await (const ev of c as AsyncIterable<HostEvent>) {
        if (ev.variant === "changed") hosts.set(ev.value.id, ev.value)
        else if (ev.variant === "removed") hosts.delete(ev.value)
        else synced = true
        if (synced) show(byProblems([...hosts.values()]))
      }
    } catch (e) {
      // Before the first list the view says why; after it, the last list stays while the watch starts again.
      if (call === c && first) {
        first = false
        driver.fail(describe(e))
      }
    }
    if (call !== c) return
    call = undefined
    if (!stopped) retry = setTimeout(() => void watch(), HOSTS_RETRY_MS)
  }
  // A watch left on a session that ended would wait on it for ever: when the connection comes back, or the facets
  // change, it is cancelled and started on the one there is now.
  const off = ctx.api.rpc.onChange(() => {
    if (retry) clearTimeout(retry)
    retry = undefined
    const old = call
    call = undefined
    old?.cancel()
    void watch()
  })
  return {
    ...store,
    set: show,
    byId: (id: string) => store.value()?.find((h) => h.id === id),
    stop: () => {
      stopped = true
      off()
      if (retry) clearTimeout(retry)
      call?.cancel()
      call = undefined
    },
  }
}

/** rookeryd's version on a host, and whether it is another build than the server's. */
export const rookerydText = (h: HostInfo) => (h.version ? `${h.version}${h.behind ? " (out of date)" : ""}` : "unknown")

/** Whether the caller can update a host's rookeryd now. */
export const updatable = (h: HostInfo) => h.state === "online" && atLeast(h.level, "manage")

/** Starts updating hosts' rookeryd; no ids: every online host the caller manages that is out of date. */
export function updateRookeryd(ctx: Ctx, act: ReturnType<typeof createAction>, hosts: HostInfo[], what: string) {
  return act.run("Updating rookeryd", async () =>
    jobStarted(ctx, what, await ctx.api.hosts.updateRookeryd(hosts.map((h) => h.id))),
  )
}

/**
 * The hosts as a navigation collection: its items with their columns and filters, its actions, and the layer their
 * dialogs live in.
 */
export function hostsPlace(ctx: Ctx, store: ReturnType<typeof hostsStore>) {
  const k = kinds
  const addingCell = cell(false)
  const rollingOutCell = cell(false)
  const releaseCell = cell<Release | undefined>(undefined)
  const rowAct = createAction(ctx)
  const act = createAction(ctx)
  const auto = createAction(ctx)
  const has = () => ctx.api.has("rookery.hosts")
  /** What can be done to a host from its row, besides opening it. */
  const menu = (h: HostInfo) =>
    updatable(h) && (h.behind || !h.build)
      ? [
          {
            label: "Update rookeryd",
            icon: "refresh",
            run: () => void updateRookeryd(ctx, rowAct, [h], `Updating rookeryd on ${h.name}`),
          },
        ]
      : []
  const behind = () => (store.value() ?? []).filter((h) => h.behind && updatable(h))
  const toggleAuto = (on: boolean) =>
    auto.run(
      "Changing updates",
      async () => releaseCell.set(await ctx.api.release.setAutoUpdate(on)),
      on ? "Hosts update as they link" : "Hosts no longer update as they link",
    )
  const actions = (): MenuItem[] => {
    if (!has()) return []
    const r = releaseCell.get()
    return [
      { label: "Add host", icon: "plus", primary: true, run: () => addingCell.set(true) },
      { label: "Roll out", icon: "refresh", run: () => rollingOutCell.set(true) },
      ...(behind().length
        ? [
            {
              label: "Update rookeryd everywhere",
              icon: "download",
              run: () => void updateRookeryd(ctx, act, [], `Updating rookeryd on ${behind().length} hosts`),
            },
          ]
        : []),
      ...(r
        ? [
            {
              label: r.autoUpdate ? "Stop updating as hosts link" : "Update as hosts link",
              icon: "zap",
              run: () => void toggleAuto(!r.autoUpdate),
            },
          ]
        : []),
    ]
  }
  const items = (): Item[] =>
    (store.value() ?? []).map((h) => ({
      id: h.id,
      label: h.name,
      icon: "nodes",
      status: { tone: hostTone(h.state), label: h.state },
      ref: { kind: k.host, id: h.id, label: h.name },
      menu: menu(h),
      fields: {
        state: h.state,
        type: h.type,
        labels: labelsText(h.labels),
        version: h.version ?? "unknown",
        behind: !!h.behind,
        seen: h.state === "online" ? Date.now() : (h.lastSeenAt?.getTime() ?? 0),
        lastSeen: h.state === "online" ? "now" : ago(h.lastSeenAt),
      },
    }))
  const field = (it: Item, key: string) => String(it.fields?.[key] ?? "")
  const columns: Column<Item>[] = [
    { key: "name", title: "Name", value: (it) => it.label },
    {
      key: "state",
      title: "State",
      sortValue: (it) => field(it, "state"),
      render: (it) => <State tone={hostTone(field(it, "state") as HostInfo["state"])}>{field(it, "state")}</State>,
    },
    { key: "type", title: "Type", value: (it) => field(it, "type") },
    { key: "labels", title: "Labels", value: (it) => field(it, "labels") },
    {
      key: "version",
      title: "rookeryd",
      sortValue: (it) => field(it, "version"),
      render: (it) => (
        <span>
          {field(it, "version")} {it.fields?.behind ? <Badge tone="warn">out of date</Badge> : null}
        </span>
      ),
    },
    { key: "lastSeen", title: "Last seen", value: (it) => field(it, "lastSeen"), sortValue: (it) => it.fields?.seen },
  ]
  const filters: Filter[] = [
    { kind: "facet", id: "state", label: "State", field: "state" },
    { kind: "facet", id: "type", label: "Type", field: "type" },
  ]
  const error = () => {
    const e = store.error()
    return e ? { title: "Could not load the hosts", detail: e, retry: () => void store.reload() } : undefined
  }
  function Layer() {
    const ver = useVersion(store)
    const [adding, setAdding] = useState(() => addingCell.peek())
    const [rollingOut, setRollingOut] = useState(() => rollingOutCell.peek())
    const [release, setRelease] = useState(() => releaseCell.peek())

    useEffect(() => addingCell.subscribe(() => setAdding(addingCell.peek())), [])
    useEffect(() => rollingOutCell.subscribe(() => setRollingOut(rollingOutCell.peek())), [])
    useEffect(() => releaseCell.subscribe(() => setRelease(releaseCell.peek())), [])

    // Drawn while the hosts are shown: the watch runs, and the release says whether hosts update as they link.
    useEffect(() => {
      if (has()) void store.reload()
      if (ctx.api.has("rookery.release")) {
        ctx.api.release.current().then(
          (r) => releaseCell.set(r),
          () => releaseCell.set(undefined),
        )
      }
    }, [])

    useNotifyCollection(ctx, Layer, [ver, release])

    return (
      <>
        <AddHostFlow
          ctx={ctx}
          open={adding}
          onClose={() => addingCell.set(false)}
          onAdded={() => void store.reload()}
          taken={() => (store.value() ?? []).map((h) => h.name)}
        />
        <RolloutFlow ctx={ctx} open={rollingOut} hosts={store.value() ?? []} onClose={() => rollingOutCell.set(false)} />
      </>
    )
  }
  return { items, columns, filters, actions, layer: Layer, menu, has, loading: store.loading, error }
}

/** A host's record: what Rookery knows of it, and what can be done to the record. */
export function HostRecord(p: { ctx: Ctx; host: HostInfo; onChanged: () => void; onRemoved: () => void }) {
  const act = useAction(p.ctx)
  const manage = atLeast(p.host.level, "manage")
  const rename = async () => {
    const name = await p.ctx.ui.prompt<string>({
      title: `Rename ${p.host.name}`,
      field: { key: "name", kind: "text", title: "New name", required: true },
      value: p.host.name,
      confirm: "Rename",
    })
    if (!name || name === p.host.name) return
    await act.run(
      "Renaming",
      async () => {
        await p.ctx.api.hosts.update(p.host.id, { name })
        p.onChanged()
      },
      "Renamed",
    )
  }
  const relabel = async () => {
    const text = await p.ctx.ui.prompt<string>({
      title: `Labels of ${p.host.name}`,
      field: { key: "labels", kind: "text", title: "Labels", mono: true, placeholder: "key=value, key=value" },
      value: labelsText(p.host.labels),
      confirm: "Save",
    })
    if (text === undefined) return
    await act.run(
      "Saving the labels",
      async () => {
        await p.ctx.api.hosts.update(p.host.id, { labels: parseLabels(text) })
        p.onChanged()
      },
      "Saved",
    )
  }
  const remove = async () => {
    const ok = await p.ctx.ui.confirm({
      title: `Remove ${p.host.name}?`,
      body: "Rookery forgets the host, its grants, its certificate and its hub link. The machine itself stays.",
      confirm: "Remove",
      danger: true,
    })
    if (!ok) return
    // The record goes away only once the host is removed: a failed removal leaves the page where it is.
    await act.run(
      "Removing",
      async () => {
        await p.ctx.api.hosts.remove(p.host.id)
        p.onRemoved()
      },
      `Removing ${p.host.name}`,
    )
  }
  const apply = () => act.run("Applying", () => p.ctx.api.hosts.apply(p.host.id), `Applying ${p.host.name}`)
  const update = () => updateRookeryd(p.ctx, act, [p.host], `Updating rookeryd on ${p.host.name}`)
  // The one button is what the host needs, when it needs something; the rest are in the menu.
  const actions: ActionItem[] = [
    ...(updatable(p.host) && (p.host.behind || !p.host.build)
      ? [{ label: "Update rookeryd", icon: "download", busy: act.busy(), run: () => void update() }]
      : []),
    ...(p.host.type !== "managed" ? [{ label: "Apply", icon: "refresh", busy: act.busy(), run: () => void apply() }] : []),
    { label: "Rename", icon: "pencil", run: () => void rename() },
    { label: "Labels", icon: "tag", run: () => void relabel() },
    { label: "Remove", icon: "trash", danger: true, run: () => void remove() },
  ]
  return (
    <Section
      title="Host"
      sub={<State tone={hostTone(p.host.state)}>{p.host.state}</State>}
      end={manage ? <Actions label={`${p.host.name} actions`} max={1} items={actions} /> : null}
    >
      {p.host.problem ? (
        <Callout tone="warn" title={p.host.problem.message}>
          {p.host.problem.fix}
        </Callout>
      ) : null}
      <Props
        items={[
          { label: "Id", value: p.host.id, mono: true },
          { label: "Type", value: p.host.type },
          { label: "Labels", value: labelsText(p.host.labels) || "none" },
          { label: "Overlay address", value: p.host.address ?? "not on the mesh yet", mono: !!p.host.address },
          { label: "rookeryd", value: rookerydText(p.host) },
          { label: "Last seen", value: p.host.state === "online" ? "now" : ago(p.host.lastSeenAt) },
          { label: "Added", value: when(p.host.createdAt) },
          { label: "Your level", value: <Badge>{p.host.level}</Badge> },
        ]}
      />
    </Section>
  )
}
