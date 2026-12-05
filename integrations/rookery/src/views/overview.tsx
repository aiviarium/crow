// The console's start page: hosts with problems first, then running and failed jobs.

import { Badge, Empty, Rows, Stat, State } from "@crow/kit"
import { useEffect, useSyncExternalStore } from "react"
import type { HostSummary, JobRef } from "../api"
import { ago, hostTone } from "../format"
import { useLoad } from "../load"
import { CompatNotes, type Ctx, kinds, Loading, Missing, Page, Section } from "./common"
import type { hubName } from "./hubname"

/** How often the start page reads the overview again. */
export const OVERVIEW_EVERY_MS = 10_000

function HubNameSection(p: { hub: ReturnType<typeof hubName> }) {
  const name = useSyncExternalStore(p.hub.subscribe, p.hub.peek, p.hub.peek)
  return (
    <Section title="Name">
      <div className={name ? undefined : "sp-muted"}>{name || "Not named"}</div>
    </Section>
  )
}

export function overviewPlace(ctx: Ctx, places: { hosts: string; jobs: string }, hub?: ReturnType<typeof hubName>) {
  const k = kinds(ctx.ns)
  const openHost = (h: HostSummary) => ctx.ui.nav.open({ kind: k.host, id: h.id, label: h.name }, { from: places.hosts })
  const openJob = (j: JobRef) => ctx.ui.nav.open({ kind: k.job, id: j.id, label: j.kind }, { from: places.jobs })
  function OverviewInner() {
    const data = useLoad(() => ctx.api.console.overview(), [])
    useEffect(() => {
      hub?.refresh()
      const timer = setInterval(() => void data.reload(), OVERVIEW_EVERY_MS)
      return () => clearInterval(timer)
    }, [data])
    return (
      <Page label="Rookery overview">
        <CompatNotes api={ctx.api} />
        <Loading data={data} what="the overview">
          {(o) => (
            <>
              <div className="sp-stats">
                <Stat label="Online" value={String(o.hostCounts.online ?? 0)} tone="ok" />
                <Stat
                  label="Offline"
                  value={String(o.hostCounts.offline ?? 0)}
                  tone={(o.hostCounts.offline ?? 0) > 0 ? "danger" : undefined}
                />
                <Stat label="Pending" value={String(o.hostCounts.pending ?? 0)} />
                <Stat label="Jobs running" value={String(o.running.length)} />
                <Stat label="Failed today" value={String(o.failed.length)} tone={o.failed.length > 0 ? "warn" : undefined} />
              </div>
              <Section title="Hosts">
                <Rows
                  items={o.hosts.map((h) => ({
                    id: h.id,
                    label: h.name,
                    sub: h.state === "online" ? undefined : h.lastSeenAt ? `last seen ${ago(h.lastSeenAt)}` : "never connected",
                    end: <State tone={hostTone(h.state)}>{h.state}</State>,
                    onOpen: () => openHost(h),
                  }))}
                  empty={<Empty icon="nodes" title="No hosts yet" />}
                />
              </Section>
              {o.running.length + o.failed.length > 0 ? (
                <Section title="Jobs">
                  <Rows
                    items={[...o.running, ...o.failed].map((j, i) => ({
                      id: `${j.id}-${i}`,
                      label: j.kind,
                      sub: j.subject ?? "",
                      end: i < o.running.length ? <Badge tone="info">running</Badge> : <Badge tone="danger">failed</Badge>,
                      onOpen: () => openJob(j),
                    }))}
                  />
                </Section>
              ) : null}
            </>
          )}
        </Loading>
        {hub && ctx.api.has("rookery.settings") ? <HubNameSection hub={hub} /> : null}
      </Page>
    )
  }
  return function Overview() {
    // The start page says what is wrong with the hub's interfaces, all of them, before anything else.
    if (!ctx.api.has("rookery.console"))
      return (
        <Page label="Rookery overview">
          <CompatNotes api={ctx.api} />
          {ctx.api.problems(["rookery.console"]).length ? null : (
            <Missing api={ctx.api} facet="rookery.console" what="Rookery's views" />
          )}
        </Page>
      )
    return <OverviewInner />
  }
}
