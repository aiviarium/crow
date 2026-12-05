// Jobs and the audit record: what Rookery is doing and has done, and who did what.

import type { AuditEntry, Job, JobEvent, LogItem } from "@crow/console/api"
import {
  type Ctx,
  createAction,
  kinds,
  Loading,
  Page,
  peopleOf,
  Section,
  useNotifyCollection,
  usePeople,
} from "@crow/console/common"
import { ago, jobDone, jobTone, when } from "@crow/console/format"
import { load, useLoad } from "@crow/console/load"
import { fromValue, fromValueMap, show } from "@crow/console/value"
import type { Column, Filter, Item, MenuItem, Ref } from "@crow/kit"
import { Badge, Callout, LogViewer, Props, useVersion } from "@crow/kit"
import { useEffect, useState } from "react"
import { redrawHead, thingCell } from "./head"

/** How often the jobs are read again while they are shown. */
export const JOBS_EVERY_MS = 5_000

const field = (it: Item, key: string) => String(it.fields?.[key] ?? "")

/** The jobs as a navigation collection: running and failed as folders, each opening its job. */
export function jobsPlace(ctx: Ctx) {
  const k = kinds
  const has = () => ctx.api.has("rookery.jobs") || ctx.api.has("magpie.jobs")
  const jobs = load(() => (has() ? ctx.api.jobs.list({ states: [], limit: 200 }) : Promise.resolve([] as Job[])))
  const items = (): Item[] => {
    const people = peopleOf(ctx)
    return (jobs.value() ?? []).map((j) => {
      const tone = jobTone(j.state)
      return {
        id: j.id,
        label: j.kind,
        icon: "zap",
        meta: [j.subject, j.state].filter(Boolean).join(" · "),
        ...(tone === "danger" ? { status: { tone, label: j.state } } : {}),
        ref: { kind: k.job, id: j.id, label: j.kind },
        fields: {
          kind: j.kind,
          subject: j.subject ?? "",
          state: j.state,
          by: people(j.createdBy),
          made: j.createdAt?.getTime() ?? 0,
          madeAgo: ago(j.createdAt),
        },
      }
    })
  }
  const columns: Column<Item>[] = [
    { key: "kind", title: "Job", value: (it) => it.label },
    { key: "subject", title: "On", value: (it) => field(it, "subject") },
    {
      key: "state",
      title: "State",
      sortValue: (it) => field(it, "state"),
      render: (it) => <Badge tone={jobTone(field(it, "state") as Job["state"])}>{field(it, "state")}</Badge>,
    },
    { key: "by", title: "By", value: (it) => field(it, "by") },
    { key: "made", title: "Made", value: (it) => field(it, "madeAgo"), sortValue: (it) => it.fields?.made },
  ]
  const state = (it: Item) => field(it, "state")
  const filters: Filter[] = [
    { kind: "folder", id: "all", label: "All" },
    { kind: "folder", id: "running", label: "Running", match: (it) => state(it) === "queued" || state(it) === "running" },
    { kind: "folder", id: "failed", label: "Failed", match: (it) => state(it) === "failed" },
    { kind: "facet", id: "kind", label: "Job", field: "kind" },
    { kind: "facet", id: "by", label: "By", field: "by" },
  ]
  const error = () => {
    const e = jobs.error()
    return e ? { title: "Could not load the jobs", detail: e, retry: () => void jobs.reload() } : undefined
  }
  function Layer() {
    const ver = useVersion(jobs)
    const people = usePeople(ctx)
    // Drawn while the jobs are shown: they are read again every few seconds.
    useEffect(() => {
      void jobs.reload()
      const timer = setInterval(() => void jobs.reload(), JOBS_EVERY_MS)
      return () => clearInterval(timer)
    }, [])
    useNotifyCollection(ctx, Layer, [ver, (jobs.value() ?? []).map((j) => people(j.createdBy)).join()])
    return null
  }
  return { has, items, columns, filters, layer: Layer, loading: jobs.loading, error }
}

/**
 * A job, followed with rookery.jobs Jobs.watch while it runs: its facts and its log. Retry and Cancel are the
 * page's actions, which the shell draws.
 */
export function jobView(ctx: Ctx) {
  const shown = thingCell<Job>()
  const act = createAction(ctx)
  const put = (j: Job) => {
    shown.set(j.id, j)
    redrawHead(ctx)
  }
  const actions = (target?: Ref): MenuItem[] => {
    const j = target && shown.get(target.id)
    if (!target || !j) return []
    return [
      ...(j.state === "failed" || j.state === "cancelled"
        ? [
            {
              label: "Retry",
              icon: "refresh",
              primary: true,
              run: () =>
                void act.run("Retrying", async () => {
                  const r = await ctx.api.jobs.retry(j.id)
                  ctx.ui.nav.open({ kind: target.kind, id: r.id, label: r.kind }, { as: "replace" })
                }),
            },
          ]
        : []),
      ...(jobDone(j.state)
        ? []
        : [
            {
              label: "Cancel",
              icon: "x",
              danger: true,
              run: () => void act.run("Cancelling", async () => put(await ctx.api.jobs.cancel(j.id))),
            },
          ]),
    ]
  }
  function JobView(p: { target: Ref }) {
    const id = p.target.id
    const job = useLoad(() => ctx.api.jobs.get(id), [id])
    const [log, setLog] = useState<LogItem[]>([])
    const people = usePeople(ctx)
    const kept = shown.use(id)
    const loaded = job.value()

    // What the page loads and watches is what its actions read; Cancel's answer comes back the other way.
    useEffect(() => {
      if (loaded) put(loaded)
    }, [loaded])
    useEffect(() => {
      if (kept && loaded && kept !== loaded) job.set(kept)
    }, [kept, loaded, job])

    useEffect(() => {
      setLog([])
      let stopped = false
      const call = ctx.api.jobs.watch(id)
      void (async () => {
        try {
          for await (const ev of call as AsyncIterable<JobEvent>) {
            if (stopped) return
            if (ev.variant === "state") job.set(ev.value)
            else if (ev.variant === "log") setLog((l) => [...l, ev.value])
          }
        } catch {
          // The watch ended or is not offered: what was loaded stays.
        }
      })()
      return () => {
        stopped = true
        call.cancel()
      }
    }, [id, job])

    return (
      <Page label="Job">
        <Loading data={job} what="the job">
          {(j) => (
            <>
              {j.failure ? (
                <Callout tone="danger" title="It failed">
                  {j.failure.message}
                </Callout>
              ) : null}
              <Props
                items={[
                  { label: "State", value: <Badge tone={jobTone(j.state)}>{j.state}</Badge> },
                  { label: "Id", value: j.id, mono: true },
                  { label: "On", value: j.subject ?? "nothing in particular", mono: !!j.subject },
                  { label: "By", value: people(j.createdBy) },
                  { label: "Made", value: when(j.createdAt) },
                  { label: "Started", value: when(j.startedAt) || "not yet" },
                  { label: "Ended", value: when(j.finishedAt) || "not yet" },
                  { label: "Attempt", value: `${j.attempt} of ${j.maxAttempts}` },
                  ...(j.progress
                    ? [
                        {
                          label: "Progress",
                          value: `${j.progress.done}${j.progress.total ? ` of ${j.progress.total}` : ""} ${j.progress.note ?? ""}`,
                        },
                      ]
                    : []),
                  ...Object.entries(fromValueMap(j.params)).map(([k, v]) => ({ label: k, value: show(v), mono: true })),
                  ...(j.result ? [{ label: "Result", value: show(fromValue(j.result)), mono: true }] : []),
                ]}
              />
            </>
          )}
        </Loading>
        <Section title="Log">
          <LogViewer
            label="Job log"
            title="Log"
            entries={log.map((l) => ({ id: l.seq, text: l.text, at: l.at, level: l.level }))}
            timestamps
            height="60vh"
            empty="No log lines"
          />
        </Section>
      </Page>
    )
  }
  return { render: JobView, actions }
}

/** The audit record as a navigation collection: who did what, on what, and whether it failed. */
export function auditPlace(ctx: Ctx) {
  const has = () => ctx.api.has("rookery.audit") || ctx.api.has("magpie.audit")
  const entries = load(() => (has() ? ctx.api.audit.list({ actions: [], limit: 200 }) : Promise.resolve([] as AuditEntry[])))
  const items = (): Item[] => {
    const people = peopleOf(ctx)
    return (entries.value() ?? []).map((e) => ({
      id: String(e.seq),
      label: e.action,
      icon: "shield",
      meta: people(e.actor),
      ...(e.subject ? { description: e.subject } : {}),
      ...(e.outcome ? { status: { tone: "danger" as const, label: e.outcome.message } } : {}),
      fields: {
        at: e.at?.getTime() ?? 0,
        when: when(e.at),
        who: people(e.actor),
        action: e.action,
        subject: e.subject ?? "",
        outcome: e.outcome?.message ?? "",
      },
    }))
  }
  const columns: Column<Item>[] = [
    { key: "at", title: "When", value: (it) => field(it, "when"), sortValue: (it) => it.fields?.at },
    { key: "who", title: "Who", value: (it) => field(it, "who") },
    { key: "action", title: "What", value: (it) => it.label },
    { key: "subject", title: "On", value: (it) => field(it, "subject") },
    {
      key: "outcome",
      title: "",
      sortValue: (it) => field(it, "outcome"),
      render: (it) => (it.fields?.outcome ? <Badge tone="danger">{field(it, "outcome")}</Badge> : <Badge tone="ok">done</Badge>),
    },
  ]
  const filters: Filter[] = [
    { kind: "folder", id: "all", label: "All" },
    { kind: "folder", id: "failed", label: "Failed", match: (it) => !!it.fields?.outcome },
    { kind: "facet", id: "who", label: "Who", field: "who" },
    { kind: "facet", id: "action", label: "What", field: "action" },
  ]
  const error = () => {
    const e = entries.error()
    return e ? { title: "Could not load the audit record", detail: e, retry: () => void entries.reload() } : undefined
  }
  function Layer() {
    const ver = useVersion(entries)
    const people = usePeople(ctx)
    useEffect(() => {
      void entries.reload()
    }, [])
    useNotifyCollection(ctx, Layer, [ver, (entries.value() ?? []).map((e) => people(e.actor)).join()])
    return null
  }
  return { has, items, columns, filters, layer: Layer, loading: entries.loading, error }
}
