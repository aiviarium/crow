// A host's Docker volumes (rookery.services@1 Volumes): what each holds, its owner, the services that mount it and
// whether it is kept; making one, removing one nothing mounts, and pruning the orphans.

import type { Ref } from "@crow/kit"
import { Badge, Button, Dialog, Empty, Form, Menu, Table } from "@crow/kit"
import { useState } from "react"
import type { Service, Volume } from "../api"
import { bytes } from "../format"
import { useLoad } from "../load"
import { type Ctx, kinds, Loading, Missing, Page, Section, useAction } from "./common"
import { hasDocker, NoDocker } from "./services"

/** Whether something mounts a volume now or its service's deployed revision names it. */
export const mounted = (v: Volume) => v.services.length > 0 || v.containers.length > 0

export function hostVolumesView(ctx: Ctx) {
  const k = kinds(ctx.ns)
  function HostVolumesInner(p: { target: Ref }) {
    const host = p.target.id
    const [sizes, setSizes] = useState(false)
    const volumes = useLoad(() => ctx.api.volumes.list(host, sizes), [host, sizes])
    const services = useLoad(() => ctx.api.services.list({ host }).catch(() => [] as Service[]), [host])
    const act = useAction(ctx)
    const [making, setMaking] = useState(false)
    const serviceName = (id: string) => services.value()?.find((s) => s.id === id)?.name ?? id.slice(0, 8)
    const remove = async (v: Volume) => {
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
            await volumes.reload()
          },
          `Removed ${v.name}`,
        )
    }
    const setKeep = (v: Volume, keep: boolean) =>
      void act.run("Changing the volume", async () => {
        await ctx.api.volumes.setKeep(host, v.name, keep)
        await volumes.reload()
      })
    const prune = () =>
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
        await volumes.reload()
      })
    const create = async (v: Record<string, unknown>) => {
      await ctx.api.volumes.create(host, String(v.name ?? ""), String(v.owner ?? "") || undefined, !!v.keep)
      setMaking(false)
      await volumes.reload()
    }
    return (
      <Page label="Host volumes">
        <Section
          title="Volumes"
          end={
            <>
              <Button size="sm" icon="plus" disabled={!hasDocker(ctx, host)} onClick={() => setMaking(true)}>
                New volume
              </Button>
              <Menu
                label="Volume actions"
                items={[
                  {
                    label: sizes ? "Hide sizes" : "Measure sizes",
                    run: () => setSizes(!sizes),
                  },
                  { label: "Prune orphaned", icon: "trash", danger: true, run: () => void prune() },
                ]}
              />
            </>
          }
        >
          {hasDocker(ctx, host) || (volumes.value()?.length ?? 0) > 0 ? (
            <Loading data={volumes} what="the volumes">
              {(list) => (
                <Table
                  rows={list}
                  rowKey={(v: Volume) => v.name}
                  columns={[
                    {
                      key: "name",
                      title: "Name",
                      sortable: true,
                      render: (v: Volume) => <span className="sp-mono">{v.name}</span>,
                    },
                    { key: "sizeBytes", title: "Size", align: "end", value: (v: Volume) => bytes(v.sizeBytes) },
                    { key: "owner", title: "Owner", render: (v: Volume) => <span className="sp-mono">{v.owner ?? ""}</span> },
                    {
                      key: "services",
                      title: "Used by",
                      render: (v: Volume) => (
                        <span className="rk-row rk-row--tight">
                          {v.services.map((id) => (
                            <button
                              key={id}
                              type="button"
                              className="sp-link"
                              onClick={() => ctx.ui.nav.open({ kind: k.service, id, label: serviceName(id) })}
                            >
                              {serviceName(id)}
                            </button>
                          ))}
                          {!v.services.length && v.containers.length > 0 ? (
                            <span className="sp-mono">{v.containers.join(", ")}</span>
                          ) : null}
                        </span>
                      ),
                    },
                    {
                      key: "keep",
                      title: "Keep",
                      render: (v: Volume) => (v.keep ? <Badge tone="info">kept</Badge> : <span />),
                    },
                  ]}
                  menu={(v: Volume) => [
                    { label: v.keep ? "Do not keep" : "Keep", run: () => setKeep(v, !v.keep) },
                    { label: "Remove", icon: "trash", danger: true, disabled: mounted(v), run: () => void remove(v) },
                  ]}
                  empty={<Empty title="No volumes" />}
                />
              )}
            </Loading>
          ) : (
            <NoDocker />
          )}
        </Section>
        {making ? (
          <Dialog open size="sm" title="New volume" onClose={() => setMaking(false)}>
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
        ) : null}
      </Page>
    )
  }
  return function HostVolumes(p: { target: Ref }) {
    if (!ctx.api.has("rookery.services")) return <Missing facet="rookery.services" what="Volumes" />
    return <HostVolumesInner target={p.target} />
  }
}
