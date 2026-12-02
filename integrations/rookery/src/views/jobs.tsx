// Jobs and the audit record: what Rookery is doing and has done, and who did what.

import type { Ref } from "@crow/kit"
import { Actions, Badge, Button, Callout, Empty, Form, LogViewer, Props, Table } from "@crow/kit"
import { useEffect, useState } from "react"
import type { AuditEntry, Job, JobEvent, JobState, LogItem } from "../api"
import { ago, jobDone, jobTone, when } from "../format"
import { useLoad } from "../load"
import { fromValue, fromValueMap, show } from "../value"
import { type Ctx, kinds, Loading, Missing, Page, Section, useAction, usePeople } from "./common"

export function jobsPlace(ctx: Ctx) {
  const k = kinds(ctx.ns)
  function JobsInner() {
    const [states, setStates] = useState<JobState[]>([])
    const jobs = useLoad(() => ctx.api.jobs.list({ states, limit: 200 }), [states])
    const people = usePeople(ctx)
    useEffect(() => {
      const timer = setInterval(() => void jobs.reload(), 5000)
      return () => clearInterval(timer)
    }, [jobs])
    const filters: { label: string; states: JobState[] }[] = [
      { label: "All", states: [] },
      { label: "Running", states: ["queued", "running"] },
      { label: "Failed", states: ["failed"] },
    ]
    return (
      <Page label="Jobs">
        <Section
          title="Jobs"
          end={filters.map((f) => (
            <Button
              key={f.label}
              size="sm"
              variant={states.join() === f.states.join() ? "primary" : "default"}
              onClick={() => setStates(f.states)}
            >
              {f.label}
            </Button>
          ))}
        >
          <Loading data={jobs} what="the jobs">
            {(list) => (
              <Table
                rows={list}
                rowKey={(j: Job) => j.id}
                onOpen={(j: Job) => ctx.ui.nav.open({ kind: k.job, id: j.id, label: j.kind })}
                columns={[
                  { key: "kind", title: "Job", sortable: true },
                  { key: "subject", title: "On", value: (j: Job) => j.subject ?? "" },
                  { key: "state", title: "State", render: (j: Job) => <Badge tone={jobTone(j.state)}>{j.state}</Badge> },
                  { key: "createdBy", title: "By", value: (j: Job) => people(j.createdBy) },
                  { key: "createdAt", title: "Made", value: (j: Job) => ago(j.createdAt) },
                ]}
                empty={<Empty icon="refresh" title="No jobs" />}
              />
            )}
          </Loading>
        </Section>
      </Page>
    )
  }
  return function Jobs() {
    if (!ctx.api.has("rookery.jobs")) return <Missing facet="rookery.jobs" what="Jobs" />
    return <JobsInner />
  }
}

/** A job, followed with rookery.jobs Jobs.watch while it runs. */
export function jobView(ctx: Ctx) {
  return function JobView(p: { target: Ref }) {
    const id = p.target.id
    const job = useLoad(() => ctx.api.jobs.get(id), [id])
    const [log, setLog] = useState<LogItem[]>([])
    const act = useAction(ctx)
    const people = usePeople(ctx)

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
            <Section
              title={j.kind}
              sub={<Badge tone={jobTone(j.state)}>{j.state}</Badge>}
              end={
                <Actions
                  label="Job actions"
                  items={[
                    ...(j.state === "failed" || j.state === "cancelled"
                      ? [
                          {
                            label: "Retry",
                            icon: "refresh",
                            busy: act.busy(),
                            run: () =>
                              void act.run("Retrying", async () => {
                                const r = await ctx.api.jobs.retry(id)
                                ctx.ui.nav.open({ kind: p.target.kind, id: r.id, label: r.kind }, { as: "replace" })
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
                            busy: act.busy(),
                            run: () => void act.run("Cancelling", async () => job.set(await ctx.api.jobs.cancel(id))),
                          },
                        ]),
                  ]}
                />
              }
            >
              {j.failure ? (
                <Callout tone="danger" title="It failed">
                  {j.failure.message}
                </Callout>
              ) : null}
              <Props
                items={[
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
            </Section>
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
}

export function auditPlace(ctx: Ctx) {
  function AuditInner() {
    const [q, setQ] = useState<{ actor?: string; action?: string; failedOnly?: boolean }>({})
    const entries = useLoad(
      () =>
        ctx.api.audit.list({
          actor: q.actor,
          actions: q.action ? [q.action] : [],
          failedOnly: q.failedOnly,
          limit: 200,
        }),
      [q],
    )
    const people = usePeople(ctx)
    return (
      <Page label="Audit">
        <Section title="Audit">
          <Form
            fields={[
              { key: "actor", kind: "text", title: "Who", placeholder: "user:ada", mono: true },
              { key: "action", kind: "text", title: "What", placeholder: "rookery.hosts.* ", mono: true },
              { key: "failedOnly", kind: "boolean", title: "Only what failed" },
            ]}
            submit="Show"
            onSubmit={async (v) => {
              setQ({
                actor: String(v.actor ?? "").trim() || undefined,
                action: String(v.action ?? "").trim() || undefined,
                failedOnly: !!v.failedOnly,
              })
            }}
          />
          <Loading data={entries} what="the audit record">
            {(list) => (
              <Table
                rows={list}
                rowKey={(e: AuditEntry) => String(e.seq)}
                columns={[
                  { key: "at", title: "When", value: (e: AuditEntry) => when(e.at) },
                  { key: "actor", title: "Who", value: (e: AuditEntry) => people(e.actor) },
                  { key: "action", title: "What", sortable: true },
                  { key: "subject", title: "On", value: (e: AuditEntry) => e.subject ?? "" },
                  {
                    key: "outcome",
                    title: "",
                    render: (e: AuditEntry) =>
                      e.outcome ? <Badge tone="danger">{e.outcome.message}</Badge> : <Badge tone="ok">done</Badge>,
                  },
                ]}
                empty={<Empty title="Nothing recorded" />}
              />
            )}
          </Loading>
        </Section>
      </Page>
    )
  }
  return function Audit() {
    if (!ctx.api.has("rookery.audit")) return <Missing facet="rookery.audit" what="The audit record" />
    return <AuditInner />
  }
}
