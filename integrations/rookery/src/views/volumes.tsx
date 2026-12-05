// A host's Docker volumes: listing, making, removing and pruning orphans.

import type { Service, Volume } from "@crow/console/api"
import { type Ctx, createAction, kinds, useNotifyCollection } from "@crow/console/common"
import { bytes } from "@crow/console/format"
import type { Column, Item, Ref } from "@crow/kit"
import { Badge, cell, Dialog, Form, useCell, useVersion } from "@crow/kit"
import { useEffect } from "react"
import { hasDocker, perThing } from "./services"

/** Whether something mounts a volume now or its service's deployed revision names it. */
export const mounted = (v: Volume) => v.services.length > 0 || v.containers.length > 0

/**
 * A host's volumes, as a collection `for` the host: each with its size (once measured), owner, the services that use
 * it and whether it is kept; making one, measuring their sizes and pruning the orphans are the collection's actions.
 */
export function hostVolumesPlace(ctx: Ctx) {
  const k = kinds
  const has = () => ctx.api.has("rookery.services")
  const act = createAction(ctx)
  // Hosts whose volumes are listed with their sizes, which takes longer.
  const sizes = cell<ReadonlySet<string>>(new Set())
  const data = perThing(async (host) => {
    const [volumes, services] = await Promise.all([
      ctx.api.volumes.list(host, sizes.peek().has(host)),
      // Only names the services that use a volume: without them the column shows their ids, and the volumes still list.
      ctx.api.services.list({ host }).catch(() => [] as Service[]),
    ])
    return { volumes, services }
  })
  const making = cell<string | undefined>(undefined)
  const reload = (host: string) => data.of(host).reload()

  const remove = async (host: string, v: Volume) => {
    const ok = await ctx.ui.confirm({
      title: `Remove ${v.name}?`,
      body: "What it holds is lost.",
      confirm: "Remove",
      danger: true,
    })
    if (ok)
      await act.run(
        "Removing the volume",
        async () => {
          await ctx.api.volumes.remove(host, v.name)
          await reload(host)
        },
        `Removed ${v.name}`,
      )
  }
  const setKeep = (host: string, v: Volume, keep: boolean) =>
    void act.run("Changing the volume", async () => {
      await ctx.api.volumes.setKeep(host, v.name, keep)
      await reload(host)
    })
  const prune = (host: string) =>
    act.run("Pruning", async () => {
      const going = await ctx.api.volumes.prune(host, true)
      if (!going.length) {
        ctx.ui.toast({ title: "No orphaned volumes", tone: "ok" })
        return
      }
      const ok = await ctx.ui.confirm({
        title: `Remove ${going.length} orphaned volume${going.length === 1 ? "" : "s"}?`,
        body: going.join(", "),
        confirm: "Remove",
        danger: true,
      })
      if (!ok) return
      const gone = await ctx.api.volumes.prune(host, false)
      ctx.ui.toast({ title: `Removed ${gone.length} volume${gone.length === 1 ? "" : "s"}`, tone: "ok" })
      await reload(host)
    })
  const measure = (host: string, on: boolean) => {
    const next = new Set(sizes.peek())
    if (on) next.add(host)
    else next.delete(host)
    sizes.set(next)
    void reload(host)
  }

  const items = (_q: unknown, target?: Ref): Item[] => {
    const host = target?.id
    const d = data.value(host)
    if (!host || !d) return []
    return d.volumes.map((v) => ({
      id: v.name,
      label: v.name,
      icon: "database",
      meta: [bytes(v.sizeBytes), v.keep ? "kept" : ""].filter(Boolean).join(" · "),
      menu: [
        { label: v.keep ? "Do not keep" : "Keep", run: () => setKeep(host, v, !v.keep) },
        { label: "Remove", icon: "trash", danger: true, disabled: mounted(v), run: () => void remove(host, v) },
      ],
      fields: {
        host,
        size: v.sizeBytes ?? -1,
        sizeText: bytes(v.sizeBytes),
        owner: v.owner ?? "",
        keep: v.keep,
        services: v.services.join(","),
        containers: v.containers.join(", "),
      },
    }))
  }
  const serviceName = (host: string | undefined, id: string) =>
    data.value(host)?.services.find((s) => s.id === id)?.name ?? id.slice(0, 8)
  const columns: Column<Item>[] = [
    { key: "name", title: "Name", sortValue: (it) => it.label, render: (it) => <span className="sp-mono">{it.label}</span> },
    {
      key: "size",
      title: "Size",
      align: "end",
      value: (it) => String(it.fields?.sizeText ?? ""),
      sortValue: (it) => Number(it.fields?.size ?? -1),
    },
    {
      key: "owner",
      title: "Owner",
      sortValue: (it) => String(it.fields?.owner ?? ""),
      render: (it) => <span className="sp-mono">{String(it.fields?.owner ?? "")}</span>,
    },
    {
      key: "services",
      title: "Used by",
      sortable: false,
      render: (it) => {
        const host = String(it.fields?.host ?? "")
        const ids = String(it.fields?.services ?? "")
          .split(",")
          .filter(Boolean)
        const containers = String(it.fields?.containers ?? "")
        return (
          <span className="rk-row rk-row--tight">
            {ids.map((id) => (
              <button
                key={id}
                type="button"
                className="sp-link"
                onClick={() => ctx.ui.nav.open({ kind: k.service, id, label: serviceName(host, id) })}
              >
                {serviceName(host, id)}
              </button>
            ))}
            {!ids.length && containers ? <span className="sp-mono">{containers}</span> : null}
          </span>
        )
      },
    },
    {
      key: "keep",
      title: "Keep",
      sortValue: (it) => (it.fields?.keep ? 1 : 0),
      render: (it) => (it.fields?.keep ? <Badge tone="info">kept</Badge> : <span />),
    },
  ]
  const actions = (target?: Ref) => {
    const host = target?.id
    if (!host || !has()) return []
    const measuring = sizes.get().has(host)
    return [
      ...(hasDocker(ctx, host) ? [{ label: "New volume", icon: "plus", primary: true, run: () => making.set(host) }] : []),
      { label: measuring ? "Hide sizes" : "Measure sizes", run: () => measure(host, !measuring) },
      { label: "Prune orphaned", icon: "trash", danger: true, run: () => void prune(host) },
    ]
  }
  const error = (target?: Ref) => {
    const e = data.error(target)
    return target && e ? { title: "Could not load the volumes", detail: e, retry: () => void reload(target.id) } : undefined
  }
  const empty = (target?: Ref) =>
    target && data.value(target.id) && !hasDocker(ctx, target.id) ? { title: "No Docker on this host" } : undefined

  function Layer(p: { target?: Ref }) {
    const host = p.target?.id
    useVersion(host ? data.of(host) : still)
    useCell(sizes)
    const isMaking = useCell(making)
    useEffect(() => {
      if (host) void reload(host)
    }, [host])
    useNotifyCollection(ctx, Layer, undefined, p.target)
    if (!host || isMaking !== host) return null
    const create = async (v: Record<string, unknown>) => {
      await ctx.api.volumes.create(host, String(v.name ?? ""), String(v.owner ?? "") || undefined, !!v.keep)
      making.set(undefined)
      await reload(host)
    }
    return (
      <Dialog open size="sm" title="New volume" onClose={() => making.set(undefined)}>
        <Form
          fields={[
            { key: "name", kind: "text", title: "Name", required: true, mono: true },
            { key: "owner", kind: "text", title: "Owner", placeholder: "uid:gid", mono: true },
            { key: "keep", kind: "boolean", title: "Keep when its service goes" },
          ]}
          value={{ keep: true }}
          submit="Create"
          onSubmit={create}
        />
      </Dialog>
    )
  }
  return { items, columns, actions, layer: Layer, has, loading: data.loading, error, empty }
}

/** A store that never changes, for useVersion when there is nothing to subscribe to. */
const still = { subscribe: () => () => {}, version: () => 0 }
