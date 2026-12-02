// Docker services (rookery.services@1): the list, making one as a flow, and a service's views: its overview,
// its settings (the spec, saved as revisions), revisions, logs and a shell in its container. A service is keyed by
// its id; its name is for display.

import type { Column, Filter, Item, MenuItem, Ref } from "@crow/kit"
import {
  Actions,
  Badge,
  Button,
  Callout,
  type Cell,
  Control,
  cell,
  copyText,
  Dialog,
  Empty,
  Flow,
  Form,
  IconButton,
  LogViewer,
  Props,
  Rows,
  State,
  StoreHub,
  Table,
  useCell,
  useSteps,
  useVersion,
} from "@crow/kit"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import type {
  Container,
  HostInfo,
  JobRef,
  LogItem,
  Revision,
  Service,
  ServiceSpec,
  ServiceState,
  ServiceStatus,
  Tone,
  Volume,
} from "../api"
import { ago, atLeast, jobDone, when } from "../format"
import { type Loaded, load, useLoad } from "../load"
import { Code, describe, RpcError } from "../rpc"
import { fromValue } from "../value"
import {
  type Ctx,
  createAction,
  kinds,
  Lines,
  Loading,
  Missing,
  Page,
  peopleOf,
  Section,
  jobStarted as started,
  useAction,
  useNotifyCollection,
  usePeople,
} from "./common"
import { Choice, JobProgress, useFollowJob } from "./flows"
import { redrawHead, thingCell } from "./head"
import {
  ComposeEditor,
  type Draft,
  type DraftEdit,
  draftProblems,
  EnvEditor,
  emptyDraft,
  envProblems,
  envText,
  FilesEditor,
  fromSpec,
  generatedName,
  ImageEditor,
  imageProblems,
  mountProblems,
  mountText,
  nameProblem,
  newVolumes,
  PortsEditor,
  type Problems,
  portProblems,
  portText,
  RuntimeEditor,
  setEnvSecret,
  specChanges,
  TextField,
  toSpec,
  VolumesEditor,
} from "./servicespec"
import { Terminal } from "./session"

/** How often a list or a service's overview is read again while shown: jobs move them on. */
export const SERVICES_EVERY_MS = 5_000
/** The namespace of the secrets a service's environment names. */
export const SECRETS_NS = "rookery.services"

export const serviceTone = (s: ServiceState): Tone =>
  s === "running"
    ? "ok"
    : s === "deploying"
      ? "info"
      : s === "failed"
        ? "danger"
        : s === "degraded" || s === "unknown"
          ? "warn"
          : "neutral"

export const containerTone = (c: Container): Tone =>
  c.health === "unhealthy" || c.state === "dead"
    ? "danger"
    : c.state === "restarting" || c.health === "starting"
      ? "warn"
      : c.state === "running"
        ? "ok"
        : c.state === "exited" && c.exitCode
          ? "danger"
          : "neutral"

export const containerText = (c: Container) =>
  `${c.state}${c.health !== "none" ? `, ${c.health}` : ""}${c.state === "exited" && c.exitCode !== undefined ? ` (${c.exitCode})` : ""}`

/** Whether a host has docker/engine applied: its feature's facet is there. */
export const hasDocker = (ctx: Ctx, host: string) =>
  ctx.api
    .host(host)
    .features()
    .some((f) => f.feature === "docker/engine")

/** The hosts a service can go on. */
export async function dockerHosts(ctx: Ctx): Promise<HostInfo[]> {
  if (!ctx.api.has("rookery.hosts")) return []
  return (await ctx.api.hosts.list()).filter((h) => hasDocker(ctx, h.id)).sort((a, b) => a.name.localeCompare(b.name))
}

/** The names of the secrets an environment can name, or undefined without rookery.secrets. */
function useSecrets(ctx: Ctx) {
  return useLoad(async () =>
    ctx.api.has("rookery.secrets")
      ? (await ctx.api.secrets.list(SECRETS_NS)).map((s) => s.key.name).sort()
      : (undefined as string[] | undefined),
  )
}

/** The name a new secret gets: the service's and the variable's, in lower case. */
export function secretName(service: string, variable: string): string {
  return `${service}-${variable}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

/** Asks for a variable's secret value in one dialog and sets it under a name made from the service's and the variable's; gives the name. */
async function newSecret(ctx: Ctx, service: string, variable: string): Promise<string | undefined> {
  const name = secretName(service || "service", variable || "secret")
  const value = await ctx.ui.prompt<string>({
    title: `Secret for ${variable || "the variable"}`,
    field: { key: "value", kind: "secret", title: "Value", required: true },
    confirm: "Set",
  })
  if (value === undefined || value === null) return undefined
  try {
    await ctx.api.secrets.set(SECRETS_NS, name, String(value))
  } catch (e) {
    ctx.ui.toast({ title: "Setting the secret failed", description: describe(e), tone: "danger", duration: 10_000 })
    return undefined
  }
  return name
}

/** Makes the draft's new volumes on a host; one that is there already is fine. */
async function makeVolumes(ctx: Ctx, host: string, d: Draft) {
  for (const v of newVolumes(d)) {
    try {
      await ctx.api.volumes.create(host, v.name, v.owner)
    } catch (e) {
      if (!(e instanceof RpcError && e.code === Code.alreadyExists)) throw e
    }
  }
}

type Edit = DraftEdit & {
  set: (d: Draft) => void
  check: (f: (d: Draft) => Problems) => boolean
  showAll: () => void
  subscribe: (listener: () => void) => () => void
  version: () => number
}

/** A draft in cells, edited by the spec's editors; a component subscribes with useVersion. */
function draftEdit(initial: Draft, onChange?: () => void): Edit {
  const hub = new StoreHub()
  const draft = cell(initial, hub.notify)
  const problems = cell<Problems>({}, hub.notify)
  const checking = cell(false, hub.notify)
  return {
    draft: () => draft.get(),
    problems: () => (checking.get() ? draftProblems(draft.get()) : problems.get()),
    update: (f) => {
      draft.set(f(draft.get()))
      problems.set({})
      onChange?.()
    },
    set: (d) => {
      draft.set(d)
      problems.set({})
      checking.set(false)
    },
    check: (f) => {
      const found = f(draft.get())
      problems.set(found)
      return Object.keys(found).length === 0
    },
    showAll: () => checking.set(true),
    subscribe: hub.subscribe,
    version: hub.version,
  }
}

/** A draft edit kept for a component's life, which draws again as it changes. */
function useDraftEdit(initial: () => Draft, onChange?: () => void): Edit {
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const [edit] = useState(() => draftEdit(initial(), () => onChangeRef.current?.()))
  useVersion(edit)
  return edit
}

// ---------------------------------------------------------------------------------------------------------------
// Making a service
// ---------------------------------------------------------------------------------------------------------------

type Step = "basics" | "image" | "ports" | "volumes" | "env" | "review" | "progress"
const STEP_LABELS: Record<Step, string> = {
  basics: "Basics",
  image: "Image",
  ports: "Ports",
  volumes: "Volumes",
  env: "Environment",
  review: "Review",
  progress: "Deploy",
}
const STEPS: Step[] = ["basics", "image", "ports", "volumes", "env", "review", "progress"]

/** Making a service as a flow (sparrow.flow@1): basics, image, ports, volumes, environment, review, then its deploy. */
export function NewServiceFlow(p: { ctx: Ctx; open: boolean; host?: string; onClose: () => void; onMade?: () => void }) {
  const k = kinds(p.ctx.ns)
  const hosts = useLoad(() => dockerHosts(p.ctx))
  const secrets = useSecrets(p.ctx)
  const [name, setName] = useState(() => generatedName())
  const [nameError, setNameError] = useState<string>()
  const [picked, setHost] = useState<string | undefined>(p.host)
  // The first host stands until another is picked, so Next works at once.
  const host = picked ?? hosts.value()?.[0]?.id
  const edit = useDraftEdit(emptyDraft)
  const volumes = useLoad(
    async () => (host ? await p.ctx.api.volumes.list(host).catch(() => [] as Volume[]) : ([] as Volume[])),
    [host],
  )
  const [made, setMade] = useState<Service>()
  const [deployJob, setDeployJob] = useState<JobRef>()
  const job = useFollowJob(p.ctx)
  const s = useSteps<Step>({ steps: () => STEPS, label: (x) => STEP_LABELS[x], final: ["progress"], describe })
  const hostName = (id?: string) => hosts.value()?.find((h) => h.id === id)?.name ?? ""

  const reset = () => {
    job.stop()
    setName(generatedName())
    setNameError(undefined)
    setHost(p.host)
    edit.set(emptyDraft())
    setMade(undefined)
    setDeployJob(undefined)
    s.reset()
  }
  const close = () => {
    const j = deployJob
    const st = job.state()?.job
    if (j && !(st && jobDone(st.state))) started(p.ctx, `Deploying ${made?.name ?? "the service"}`, j)
    reset()
    p.onClose()
  }
  const openService = (svc: Service) => {
    close()
    p.ctx.ui.nav.open({ kind: k.service, id: svc.id, label: svc.name })
  }

  const nextFromBasics = () =>
    s.next(() => {
      const n = name.trim()
      const bad = nameProblem(n)
      setNameError(bad)
      if (bad) return false
      setName(n)
      if (!host) throw new Error("Pick a host.")
      void volumes.reload()
    })
  const nextChecked = (f: (d: Draft) => Problems) => s.next(() => edit.check(f))

  const create = (deploy: boolean) =>
    s.run(async () => {
      const h = host
      if (!h) return
      let svc = made
      if (!svc) {
        await makeVolumes(p.ctx, h, edit.draft())
        svc = await p.ctx.api.services.create(name, h, toSpec(edit.draft()))
        setMade(svc)
        p.onMade?.()
      }
      if (!deploy) {
        p.ctx.ui.toast({ title: `Made ${svc.name}`, tone: "ok" })
        openService(svc)
        return
      }
      const j = await p.ctx.api.services.deploy(svc.id)
      setDeployJob(j)
      s.go("progress")
      job.start(j.id)
    })

  const pickSecret = async (row: number) => {
    const n = await newSecret(p.ctx, name, edit.draft().env.find((e) => e.key === row)?.name ?? "")
    if (!n) return
    await secrets.reload()
    setEnvSecret(edit, row, n)
  }

  const heading = () => {
    switch (s.step()) {
      case "basics":
        return "Name it and pick its host"
      case "image":
        return "What does it run?"
      case "ports":
        return "Ports"
      case "volumes":
        return "Volumes"
      case "env":
        return "Environment"
      case "review":
        return `Make ${name}?`
      case "progress": {
        const j = job.state()?.job
        if (!j || !jobDone(j.state)) return `Deploying ${name}`
        return j.state === "succeeded" ? `${name} is deployed` : `${name} was not deployed`
      }
    }
  }
  const next = (f: () => void) => (
    <Button variant="primary" busy={s.busy()} onClick={() => void f()}>
      Next
    </Button>
  )
  const footer = () => {
    switch (s.step()) {
      case "basics":
        return next(nextFromBasics)
      case "image":
        return next(() => nextChecked(imageProblems))
      case "ports":
        return next(() => nextChecked(portProblems))
      case "volumes":
        return next(() => nextChecked(mountProblems))
      case "env":
        return next(() => nextChecked(envProblems))
      case "review":
        return (
          <>
            <Button busy={s.busy()} onClick={() => void create(false)}>
              Create
            </Button>
            <Button variant="primary" busy={s.busy()} onClick={() => void create(true)}>
              Create and deploy
            </Button>
          </>
        )
      case "progress":
        return (
          <>
            {deployJob ? (
              <Button
                onClick={() => {
                  const id = deployJob.id
                  close()
                  p.ctx.ui.nav.open({ kind: k.job, id, label: deployJob.kind })
                }}
              >
                Open the job
              </Button>
            ) : null}
            {made ? (
              <Button variant="primary" onClick={() => openService(made)}>
                Open the service
              </Button>
            ) : null}
          </>
        )
    }
  }
  const step = s.step()
  const error = s.error()

  return (
    <Flow
      open={p.open}
      onClose={close}
      title="New service"
      steps={s.flowSteps()}
      step={step}
      heading={heading()}
      onBack={s.onBack()}
      closeLabel={s.closeLabel()}
      footer={footer()}
    >
      {error ? <Callout tone="danger">{error}</Callout> : null}
      {step === "basics" ? (
        <>
          <TextField label="Name" required mono value={name} error={nameError} onChange={setName} />
          <Loading data={hosts} what="the hosts">
            {(list) =>
              list.length ? (
                <div className="sp-field">
                  <span className="sp-field__label">Host</span>
                  {list.map((h) => (
                    <Choice
                      key={h.id}
                      title={h.name}
                      text={h.state === "online" ? h.address : h.state}
                      pressed={host === h.id}
                      onPick={() => setHost(h.id)}
                    />
                  ))}
                </div>
              ) : (
                <Empty title="No host runs Docker" />
              )
            }
          </Loading>
        </>
      ) : step === "image" ? (
        <ImageEditor edit={edit} />
      ) : step === "ports" ? (
        <PortsEditor edit={edit} />
      ) : step === "volumes" ? (
        <VolumesEditor edit={edit} volumes={volumes.value() ?? []} />
      ) : step === "env" ? (
        <EnvEditor edit={edit} secrets={secrets.value()} onNewSecret={secrets.value() ? (r) => void pickSecret(r) : undefined} />
      ) : step === "review" ? (
        <SpecSummary name={name} host={hostName(host)} spec={toSpec(edit.draft())} />
      ) : step === "progress" ? (
        <JobProgress job={job.state()} />
      ) : null}
    </Flow>
  )
}

/** A spec in a few lines. */
function SpecSummary(p: { name?: string; host?: string; spec: ServiceSpec }) {
  const list = (xs: string[]) =>
    xs.length ? (
      <div>
        <Lines items={xs} className="sp-mono" />
      </div>
    ) : (
      "none"
    )
  return (
    <Props
      items={[
        ...(p.name !== undefined ? [{ label: "Name", value: p.name }] : []),
        ...(p.host !== undefined ? [{ label: "Host", value: p.host }] : []),
        ...(p.spec.compose !== undefined
          ? [{ label: "Compose", value: "its own file" }]
          : [{ label: "Image", value: `${p.spec.image}${p.spec.digest ? `@${p.spec.digest}` : ""}`, mono: true }]),
        ...(p.spec.command.length ? [{ label: "Command", value: p.spec.command.join(" "), mono: true }] : []),
        { label: "Ports", value: list(p.spec.ports.map(portText)) },
        { label: "Volumes", value: list(p.spec.mounts.map(mountText)) },
        { label: "Environment", value: list(p.spec.env.map(envText)) },
      ]}
    />
  )
}

// ---------------------------------------------------------------------------------------------------------------
// Deploying
// ---------------------------------------------------------------------------------------------------------------

/** What a deploy dialog does: offer one just saved, deploy a revision, or roll back to one. */
type DeployMode = "saved" | "deploy" | "rollback"

/** Deploying a revision: first the offer, then the job, followed until it ends. */
function DeployDialog(p: { ctx: Ctx; service: Service; revision: number; mode: DeployMode; onClose: () => void }) {
  const k = kinds(p.ctx.ns)
  const act = useAction(p.ctx)
  const job = useFollowJob(p.ctx)
  const [ref, setRef] = useState<JobRef>()
  const go = () =>
    act.run(p.mode === "rollback" ? "Rolling back" : "Deploying", async () => {
      const j =
        p.mode === "rollback"
          ? await p.ctx.api.services.rollback(p.service.id, p.revision)
          : await p.ctx.api.services.deploy(p.service.id, p.revision)
      setRef(j)
      job.start(j.id)
    })
  const running = () => {
    const j = job.state()?.job
    return !!ref && !(j && jobDone(j.state))
  }
  const close = () => {
    if (ref && running()) started(p.ctx, `Deploying ${p.service.name}`, ref)
    p.onClose()
  }
  const title = () => {
    const j = job.state()?.job
    const r = p.revision
    if (!ref)
      return p.mode === "saved"
        ? `Saved revision ${r}. Deploy it now?`
        : p.mode === "rollback"
          ? `Roll back to revision ${r}?`
          : `Deploy revision ${r}?`
    if (!j || !jobDone(j.state)) return `Deploying revision ${r}`
    return j.state === "succeeded" ? `Revision ${r} is deployed` : `Revision ${r} was not deployed`
  }
  return (
    <Dialog
      open
      size={ref ? "md" : "sm"}
      title={title()}
      onClose={close}
      footer={
        ref ? (
          <>
            <Button onClick={() => p.ctx.ui.nav.open({ kind: k.job, id: ref.id, label: ref.kind })}>Open the job</Button>
            <Button variant="primary" onClick={close}>
              Close
            </Button>
          </>
        ) : (
          <>
            <Button onClick={close}>{p.mode === "saved" ? "Later" : "Cancel"}</Button>
            <Button variant="primary" busy={act.busy()} onClick={() => void go()}>
              {p.mode === "saved" ? "Deploy now" : p.mode === "rollback" ? "Roll back" : "Deploy"}
            </Button>
          </>
        )
      }
    >
      {ref ? <JobProgress job={job.state()} /> : null}
    </Dialog>
  )
}

/** What runs a service's actions: a button's useAction, or a collection's createAction. */
type Act = { run: (what: string, f: () => Promise<unknown>, done?: string) => Promise<void> }

/** The actions on a service, for its menu: deploy the latest, start, stop, restart, rename, remove. */
function serviceActions(ctx: Ctx, svc: Service, o: { act: Act; deploy: () => void; changed: () => void; removed?: () => void }) {
  const manage = atLeast(svc.level, "manage")
  const job = (what: string, f: () => Promise<JobRef>) =>
    void o.act.run(what, async () => {
      started(ctx, `${what} ${svc.name}`, await f())
      o.changed()
    })
  const rename = async () => {
    const name = await ctx.ui.prompt<string>({
      title: `Rename ${svc.name}`,
      field: { key: "name", kind: "text", title: "Name", required: true, mono: true },
      value: svc.name,
      confirm: "Rename",
    })
    if (!name || name === svc.name) return
    await o.act.run("Renaming", async () => {
      await ctx.api.services.rename(svc.id, String(name))
      o.changed()
    })
  }
  const remove = async () => {
    const ok = await ctx.ui.confirm({
      title: `Remove ${svc.name}?`,
      body: "Its containers and revisions go. Volumes marked keep stay.",
      confirm: "Remove",
      danger: true,
    })
    if (ok)
      await o.act.run("Removing", async () => {
        started(ctx, `Removing ${svc.name}`, await ctx.api.services.remove(svc.id))
        o.removed?.()
        o.changed()
      })
  }
  return [
    { label: "Deploy", icon: "refresh", disabled: !manage, run: () => o.deploy() },
    {
      label: "Start",
      disabled: !manage || svc.state === "running",
      run: () => job("Starting", () => ctx.api.services.start(svc.id)),
    },
    {
      label: "Stop",
      disabled: !manage || svc.state === "stopped" || svc.state === "draft",
      run: () => job("Stopping", () => ctx.api.services.stop(svc.id)),
    },
    {
      label: "Restart",
      disabled: !manage || svc.state === "draft",
      run: () => job("Restarting", () => ctx.api.services.restart(svc.id)),
    },
    { label: "Rename", disabled: !manage, run: () => void rename() },
    { label: "Remove", icon: "trash", danger: true, disabled: !manage, run: () => void remove() },
  ]
}

/** The revision deployed against the latest. */
function RevisionCell(p: { svc: Service }) {
  const d = p.svc.deployed
  if (!d) return <Badge>{`r${p.svc.revision} not deployed`}</Badge>
  return (
    <span>
      {`r${d.revision}`}
      {!d.ok ? (
        <>
          {" "}
          <Badge tone="danger">failed</Badge>
        </>
      ) : null}
      {d.revision !== p.svc.revision ? (
        <>
          {" "}
          <Badge tone="warn">{`r${p.svc.revision} saved`}</Badge>
        </>
      ) : null}
    </span>
  )
}

function ServiceStateCell(p: { svc: Service }) {
  return (
    <span>
      <State tone={serviceTone(p.svc.state)}>{p.svc.state}</State>
      {p.svc.problem ? (
        <>
          {" "}
          <Badge tone="danger">{p.svc.problem.message}</Badge>
        </>
      ) : null}
    </span>
  )
}

/**
 * The deploy dialog of a list or a page, kept outside what reloads: Loading draws its content again with each value,
 * which would start a dialog under way afresh. View draws the dialog while a service is being deployed.
 */
function deployState(ctx: Ctx, onChanged: () => void) {
  const deploying: Cell<Service | undefined> = cell<Service | undefined>(undefined)
  function View() {
    const s = useCell(deploying)
    if (!s) return null
    return (
      <DeployDialog
        key={`${s.id}:${s.revision}`}
        ctx={ctx}
        service={s}
        revision={s.revision}
        mode="deploy"
        onClose={() => {
          deploying.set(undefined)
          onChanged()
        }}
      />
    )
  }
  return { open: (s: Service) => deploying.set(s), View }
}

/** deployState kept for a component's life. */
function useDeploy(ctx: Ctx, onChanged: () => void) {
  const onChangedRef = useRef(onChanged)
  onChangedRef.current = onChanged
  return useMemo(() => deployState(ctx, () => onChangedRef.current()), [ctx])
}

/**
 * A loaded value per thing, for a collection `for` a kind: its layer loads the one shown, and the collection's items,
 * loading and error read the value of their target.
 */
export function perThing<T>(fetch: (id: string) => Promise<T>) {
  const all = new Map<string, Loaded<T>>()
  const of = (id: string) => {
    const known = all.get(id)
    if (known) return known
    const l = load(() => fetch(id))
    all.set(id, l)
    return l
  }
  return {
    /** The value for a thing, once loaded; loads nothing. */
    value: (id: string | undefined) => (id ? all.get(id)?.value() : undefined),
    of,
    loading: (target?: Ref) => (target ? (all.get(target.id)?.loading() ?? true) : false),
    error: (target?: Ref) => (target ? all.get(target.id)?.error() : undefined),
  }
}

/** The services of a store as a collection's items and columns, opened by id, each with its menu. */
function serviceList(ctx: Ctx, store: ReturnType<typeof servicesStore>, deploy: ReturnType<typeof deployState>, act: Act) {
  const k = kinds(ctx.ns)
  const byId = () => new Map((store.list() ?? []).map((v) => [v.id, v]))
  const svc = (it: Item) => byId().get(it.id)
  const items = (list: readonly Service[], hostName?: (id: string) => string): Item[] =>
    list.map((v) => ({
      id: v.id,
      label: v.name,
      icon: "box",
      meta: [hostName?.(v.host), v.state].filter(Boolean).join(" · "),
      ref: { kind: k.service, id: v.id, label: v.name },
      menu: serviceActions(ctx, v, { act, deploy: () => deploy.open(v), changed: () => void store.reload() }),
      fields: {
        ...(hostName ? { host: hostName(v.host) } : {}),
        image: v.image,
        state: v.state,
        updated: v.updatedAt?.getTime() ?? 0,
        updatedAgo: ago(v.updatedAt),
      },
    }))
  const columns = (withHost: boolean): Column<Item>[] => [
    { key: "name", title: "Name", value: (it) => it.label },
    ...(withHost ? [{ key: "host", title: "Host", value: (it: Item) => String(it.fields?.host ?? "") }] : []),
    {
      key: "image",
      title: "Image",
      sortValue: (it) => String(it.fields?.image ?? ""),
      render: (it) => <span className="sp-mono">{String(it.fields?.image ?? "")}</span>,
    },
    {
      key: "state",
      title: "State",
      sortValue: (it) => String(it.fields?.state ?? ""),
      render: (it) => {
        const v = svc(it)
        return v ? <ServiceStateCell svc={v} /> : null
      },
    },
    {
      key: "revision",
      title: "Revision",
      sortable: false,
      render: (it) => {
        const v = svc(it)
        return v ? <RevisionCell svc={v} /> : null
      },
    },
    {
      key: "updated",
      title: "Changed",
      value: (it) => String(it.fields?.updatedAgo ?? ""),
      sortValue: (it) => it.fields?.updated,
    },
  ]
  const error = () => {
    const e = store.error()
    return e ? { title: "Could not load the services", detail: e, retry: () => void store.reload() } : undefined
  }
  return { items, columns, error }
}

/** The services the caller may view, for the Services collection: the list, whether it is loading, and why it failed. */
export function servicesStore(ctx: Ctx) {
  const hub = new StoreHub()
  const list = cell<Service[] | undefined>(undefined, hub.notify)
  const error = cell<string | undefined>(undefined, hub.notify)
  const loading = cell(false, hub.notify)
  return {
    list: () => list.get(),
    error: () => error.get(),
    loading: () => loading.get() && list.get() === undefined,
    set: (v: Service[]) => list.set(v),
    reload: () => {
      loading.set(true)
      return ctx.api.services
        .list()
        .then((v) => {
          list.set(v)
          error.set(undefined)
        })
        .catch((e) => error.set(describe(e)))
        .finally(() => loading.set(false))
    },
    subscribe: hub.subscribe,
    version: hub.version,
  }
}

/** Reads the store again every few seconds while a layer that calls it is drawn. */
function usePoll(store: ReturnType<typeof servicesStore>) {
  useEffect(() => {
    void store.reload()
    const timer = setInterval(() => void store.reload(), SERVICES_EVERY_MS)
    return () => clearInterval(timer)
  }, [store])
}

/**
 * Every service the caller may view, as a navigation collection: by host through its Host filter, each with its
 * revision and state, and making one.
 */
export function servicesPlace(ctx: Ctx, store: ReturnType<typeof servicesStore>) {
  const act = createAction(ctx)
  const has = () => ctx.api.has("rookery.services")
  const hosts = load(() => (ctx.api.has("rookery.hosts") ? ctx.api.hosts.list() : Promise.resolve([] as HostInfo[])))
  const hostName = (id: string) => hosts.value()?.find((h) => h.id === id)?.name ?? id.slice(0, 8)
  const making = cell(false)
  const deploy = deployState(ctx, () => void store.reload())
  const list = serviceList(ctx, store, deploy, act)
  const items = (): Item[] => list.items(store.list() ?? [], hostName)
  const filters: Filter[] = [
    { kind: "facet", id: "host", label: "Host", field: "host" },
    { kind: "facet", id: "state", label: "State", field: "state" },
  ]
  const actions = () => (has() ? [{ label: "New service", icon: "plus", primary: true, run: () => making.set(true) }] : [])
  function Layer() {
    useVersion(store)
    useVersion(hosts)
    const isMaking = useCell(making)
    // Drawn while the services are shown: they are read again every few seconds.
    usePoll(store)
    useEffect(() => void hosts.reload(), [])
    useNotifyCollection(ctx, Layer)
    return (
      <>
        <deploy.View />
        <NewServiceFlow ctx={ctx} open={isMaking} onClose={() => making.set(false)} onMade={() => void store.reload()} />
      </>
    )
  }
  return {
    items,
    columns: list.columns(true),
    filters,
    actions,
    layer: Layer,
    has,
    loading: store.loading,
    error: list.error,
  }
}

/**
 * A host's Services, as a collection `for` the host: the services of the hub-wide store on it, and making one
 * there. A host without Docker offers no New service, and says so while it has none.
 */
export function hostServicesPlace(ctx: Ctx, store: ReturnType<typeof servicesStore>) {
  const act = createAction(ctx)
  const has = () => ctx.api.has("rookery.services")
  const making = cell<string | undefined>(undefined)
  const deploy = deployState(ctx, () => void store.reload())
  const list = serviceList(ctx, store, deploy, act)
  const on = (host: string) => (store.list() ?? []).filter((s) => s.host === host)
  const items = (_q: unknown, target?: Ref): Item[] => (target ? list.items(on(target.id)) : [])
  const filters: Filter[] = [{ kind: "facet", id: "state", label: "State", field: "state" }]
  const actions = (target?: Ref) =>
    target && has() && hasDocker(ctx, target.id)
      ? [{ label: "New service", icon: "plus", primary: true, run: () => making.set(target.id) }]
      : []
  const empty = (target?: Ref) =>
    target && store.list() && !hasDocker(ctx, target.id) ? { title: "No Docker on this host" } : undefined
  function Layer(p: { target?: Ref }) {
    useVersion(store)
    const isMaking = useCell(making)
    const host = p.target?.id
    usePoll(store)
    useNotifyCollection(ctx, Layer, undefined, p.target)
    if (!host) return null
    return (
      <>
        <deploy.View />
        <NewServiceFlow
          key={host}
          ctx={ctx}
          open={isMaking === host}
          host={host}
          onClose={() => making.set(undefined)}
          onMade={() => void store.reload()}
        />
      </>
    )
  }
  return {
    items,
    columns: list.columns(false),
    filters,
    actions,
    layer: Layer,
    has,
    loading: store.loading,
    error: list.error,
    empty,
  }
}

// ---------------------------------------------------------------------------------------------------------------
// A service's views
// ---------------------------------------------------------------------------------------------------------------

type Target = { target: Ref }

export function serviceViews(ctx: Ctx, places: { services: string }) {
  const k = kinds(ctx.ns)
  const volumesView = `${ctx.ns}.host.volumes`
  const openVolumes = (host: string, label?: string) =>
    ctx.ui.nav.open({ kind: k.host, id: host, label: label ?? "Host" }, { from: `${ctx.ns}.hosts`, page: volumesView })

  /** A service view's frame: Missing without rookery.services, else the view, drawn afresh for each service. */
  function guarded(Inner: (p: { id: string }) => ReactNode) {
    return function Guarded(p: Target) {
      if (!ctx.api.has("rookery.services")) return <Missing facet="rookery.services" what="Services" />
      return <Inner key={p.target.id} id={p.target.id} />
    }
  }

  function ServiceOverviewInner(p: { id: string }) {
    const id = p.id
    const act = useAction(ctx)
    const svc = useLoad(() => ctx.api.services.get(id))
    const [statusError, setStatusError] = useState<string>()
    const status = useLoad(async () => {
      try {
        const st = await ctx.api.services.status(id)
        setStatusError(undefined)
        return st
      } catch (e) {
        setStatusError(describe(e))
        return undefined as ServiceStatus | undefined
      }
    })
    const host = useLoad(async () => {
      const s = svc.value() ?? (await ctx.api.services.get(id))
      return ctx.api.has("rookery.hosts") ? await ctx.api.hosts.get(s.host).catch(() => undefined) : undefined
    })
    const spec = useLoad(async () => {
      const s = svc.value() ?? (await ctx.api.services.get(id))
      return (await ctx.api.services.revision(id, s.deployed?.revision ?? s.revision)).spec
    })
    useEffect(() => {
      const timer = setInterval(() => {
        void svc.reload()
        void status.reload()
      }, SERVICES_EVERY_MS)
      return () => clearInterval(timer)
    }, [svc, status])
    const changed = () => {
      void svc.reload()
      void status.reload()
    }
    const deploy = useDeploy(ctx, changed)
    const address = (port: ServiceStatus["containers"][number]["ports"][number]) => {
      const a = port.address
      const at = !a || a === "0.0.0.0" || a === "::" ? (host.value()?.address ?? a ?? "") : a
      return `${at.includes(":") ? `[${at}]` : at}:${port.host ?? port.container}`
    }
    const problem = status.value()?.problem
    const mounts = spec.value()?.mounts
    return (
      <Page label="Service overview">
        <Loading data={svc} what="the service">
          {(s) => (
            <Section
              title="Service"
              sub={<ServiceStateCell svc={s} />}
              end={
                <Actions
                  label={`${s.name} actions`}
                  max={1}
                  items={serviceActions(ctx, s, {
                    act,
                    deploy: () => deploy.open(s),
                    changed,
                    removed: () => ctx.ui.nav.go(places.services),
                  })}
                />
              }
            >
              <Props
                items={[
                  {
                    label: "Host",
                    value: (
                      <button
                        type="button"
                        className="sp-link"
                        onClick={() => ctx.ui.nav.open({ kind: k.host, id: s.host, label: host.value()?.name })}
                      >
                        {host.value()?.name ?? s.host}
                      </button>
                    ),
                  },
                  { label: "Image", value: s.image, mono: true },
                  {
                    label: "Deployed",
                    value: s.deployed
                      ? `revision ${s.deployed.revision}, ${when(s.deployed.at)}${s.deployed.ok ? "" : ", failed"}`
                      : "never",
                  },
                  { label: "Latest", value: `revision ${s.revision}` },
                ]}
              />
              {s.deployed?.revision !== s.revision && atLeast(s.level, "manage") ? (
                <Callout
                  tone="info"
                  actions={
                    <Button size="sm" variant="primary" onClick={() => deploy.open(s)}>
                      Deploy
                    </Button>
                  }
                >
                  {`Revision ${s.revision} is not deployed.`}
                </Callout>
              ) : null}
            </Section>
          )}
        </Loading>
        <deploy.View />
        <Section title="Containers" end={<IconButton icon="refresh" label="Refresh" onClick={() => void status.reload()} />}>
          {statusError ? <Callout tone="warn">{statusError}</Callout> : null}
          {problem ? <Callout tone="warn">{problem.message}</Callout> : null}
          <Table
            rows={status.value()?.containers ?? []}
            rowKey={(c: Container) => c.id || c.name}
            columns={[
              { key: "name", title: "Container", render: (c: Container) => <span className="sp-mono">{c.name}</span> },
              {
                key: "state",
                title: "State",
                render: (c: Container) => <State tone={containerTone(c)}>{containerText(c)}</State>,
              },
              { key: "status", title: "Status" },
              {
                key: "ports",
                title: "Ports",
                render: (c: Container) => (
                  <span className="rk-stack rk-stack--tight">
                    {c.ports
                      .filter((x) => x.host !== undefined)
                      .map((x) => (
                        <span key={`${x.address ?? ""}|${x.host}/${x.protocol}`} className="rk-row rk-row--snug">
                          <span className="sp-mono">{`${address(x)}/${x.protocol}`}</span>
                          <IconButton
                            icon="copy"
                            size="sm"
                            label={`Copy ${address(x)}`}
                            onClick={() => void copyText(address(x))}
                          />
                        </span>
                      ))}
                  </span>
                ),
              },
            ]}
            empty={<Empty title="No containers" />}
          />
        </Section>
        {mounts?.length ? (
          <Section title="Volumes">
            <Rows
              items={mounts.map((m, i) => ({
                id: String(i),
                label: <span className="sp-mono">{mountText(m)}</span>,
                sub: m.kind,
                onOpen: m.kind === "named" && svc.value() ? () => openVolumes(svc.value()!.host, host.value()?.name) : undefined,
              }))}
            />
          </Section>
        ) : null}
      </Page>
    )
  }

  /** The spec editor, once the service and its latest revision are loaded. */
  function SettingsEditor(p: { svc: Service; rev: Revision; onSaved: () => void }) {
    const act = useAction(ctx)
    const [base, setBase] = useState(p.rev.revision)
    const [name, setName] = useState(p.svc.name)
    const [nameError, setNameError] = useState<string>()
    const [dirty, setDirty] = useState(false)
    const [offer, setOffer] = useState<number>()
    const [svc, setSvc] = useState(p.svc)
    const edit = useDraftEdit(
      () => fromSpec(p.rev.spec),
      () => setDirty(true),
    )
    const secrets = useSecrets(ctx)
    const volumes = useLoad(() => ctx.api.volumes.list(p.svc.host).catch(() => [] as Volume[]))
    const manage = () => atLeast(p.svc.level, "manage")
    const discard = () => {
      edit.set(fromSpec(p.rev.spec))
      setName(svc.name)
      setNameError(undefined)
      setDirty(false)
    }
    const save = () =>
      act.run("Saving", async () => {
        const n = name.trim()
        const bad = nameProblem(n)
        setNameError(bad)
        edit.showAll()
        const found = draftProblems(edit.draft())
        if (bad || Object.keys(found).length) {
          const count = Object.keys(found).length + (bad ? 1 : 0)
          ctx.ui.toast({ title: `${count} problem${count === 1 ? "" : "s"} to fix`, tone: "danger" })
          return
        }
        await makeVolumes(ctx, p.svc.host, edit.draft())
        if (n !== svc.name) setSvc(await ctx.api.services.rename(p.svc.id, n))
        const rev = await ctx.api.services.put(p.svc.id, base, toSpec(edit.draft()))
        setBase(rev.revision)
        edit.set(fromSpec(rev.spec))
        setDirty(false)
        setOffer(rev.revision)
        void volumes.reload()
      })
    const pickSecret = async (row: number) => {
      const n = await newSecret(ctx, p.svc.name, edit.draft().env.find((e) => e.key === row)?.name ?? "")
      if (!n) return
      await secrets.reload()
      setEnvSecret(edit, row, n)
    }
    return (
      <>
        <Section title="Service" sub={`Revision ${base}`}>
          <TextField
            label="Name"
            required
            mono
            value={name}
            error={nameError}
            onChange={(v) => {
              setName(v)
              setDirty(true)
            }}
          />
          <ImageEditor edit={edit} entrypoint />
        </Section>
        <Section title="Ports">
          <PortsEditor edit={edit} />
        </Section>
        <Section
          title="Volumes"
          end={
            <Button size="sm" onClick={() => openVolumes(p.svc.host)}>
              Host volumes
            </Button>
          }
        >
          <VolumesEditor edit={edit} volumes={volumes.value() ?? []} />
        </Section>
        <Section title="Environment">
          <EnvEditor
            edit={edit}
            secrets={secrets.value()}
            onNewSecret={secrets.value() ? (r) => void pickSecret(r) : undefined}
          />
        </Section>
        <Section title="Files">
          <FilesEditor edit={edit} />
        </Section>
        <Section title="Runtime">
          <RuntimeEditor edit={edit} />
        </Section>
        <Section title="Advanced">
          <ComposeEditor edit={edit} />
        </Section>
        {dirty ? (
          <div className="sp-savebar">
            <span className="sp-muted" data-app-msg>
              Unsaved changes
            </span>
            <Button onClick={discard}>Discard</Button>
            <Button variant="primary" busy={act.busy()} disabled={!manage()} onClick={() => void save()}>
              Save
            </Button>
          </div>
        ) : null}
        {offer ? (
          <DeployDialog
            key={offer}
            ctx={ctx}
            service={svc}
            revision={offer}
            mode="saved"
            onClose={() => {
              setOffer(undefined)
              p.onSaved()
            }}
          />
        ) : null}
      </>
    )
  }

  function ServiceSettingsInner(p: { id: string }) {
    const id = p.id
    const data = useLoad(async () => {
      const svc = await ctx.api.services.get(id)
      return { svc, rev: await ctx.api.services.revision(id, svc.revision) }
    })
    return (
      <Page label="Service settings">
        <Loading data={data} what="the settings">
          {(d) => <SettingsEditor svc={d.svc} rev={d.rev} onSaved={() => undefined} />}
        </Loading>
      </Page>
    )
  }

  function ServiceLogsInner(p: { id: string }) {
    const id = p.id
    const [lines, setLines] = useState<LogItem[]>([])
    const [follow, setFollow] = useState(true)
    const [tail, setTail] = useState(200)
    const [error, setError] = useState<string>()
    const [live, setLive] = useState(false)
    // Bumped by Read again, which starts the same read afresh.
    const [round, setRound] = useState(0)
    // Started on the first draw and again with each change of what is read; stopped when it goes.
    // biome-ignore lint/correctness/useExhaustiveDependencies: round is not read; bumping it is how Read again restarts the stream.
    useEffect(() => {
      let call: ReturnType<typeof ctx.api.services.logs> | undefined
      setLines([])
      setError(undefined)
      const c = ctx.api.services.logs(id, tail, follow)
      call = c
      setLive(true)
      void (async () => {
        try {
          for await (const item of c as AsyncIterable<LogItem>) {
            if (call !== c) return
            setLines((l) => [...l, item].slice(-2000))
          }
        } catch (e) {
          if (call === c && !(e instanceof RpcError && e.code === Code.cancelled)) setError(describe(e))
        }
        if (call === c) setLive(false)
      })()
      return () => {
        call?.cancel()
        call = undefined
        setLive(false)
      }
    }, [id, tail, follow, round])
    const containers = useMemo(() => new Set(lines.map((l) => container(l))), [lines])
    const line = (l: LogItem) => {
      const c = container(l)
      return containers.size > 1 && c ? `${c} | ${l.text}` : l.text
    }
    return (
      <Page label="Service logs">
        {error ? <Callout tone="warn">{error}</Callout> : null}
        <LogViewer
          title={
            <State tone={live ? (follow ? "info" : "neutral") : "neutral"}>
              {live ? (follow ? "following" : "reading") : "ended"}
            </State>
          }
          label="Lines"
          actions={
            <>
              <Control
                id="service-logs-tail"
                spec={{
                  key: "tail",
                  kind: "enum",
                  title: "Lines",
                  required: true,
                  options: ["100", "200", "1000", "5000"].map((v) => ({ value: v, label: `Last ${v}` })),
                }}
                value={String(tail)}
                onChange={(v) => {
                  setTail(Number(v))
                  setRound((n) => n + 1)
                }}
              />
              <Control
                id="service-logs-follow"
                spec={{
                  key: "follow",
                  kind: "enum",
                  segmented: true,
                  title: "Follow",
                  required: true,
                  options: [
                    { value: "follow", label: "Follow" },
                    { value: "once", label: "Once" },
                  ],
                }}
                value={follow ? "follow" : "once"}
                onChange={(v) => {
                  setFollow(v === "follow")
                  setRound((n) => n + 1)
                }}
              />
              <IconButton icon="refresh" label="Read again" onClick={() => setRound((n) => n + 1)} />
            </>
          }
          entries={lines.map((l) => ({ id: l.seq, text: line(l), at: l.at, level: l.level }))}
          wrap
          height="65vh"
          empty={live ? "Waiting for lines…" : "No lines"}
        />
      </Page>
    )
  }

  // A service's shell: the running containers it can open in and the open session, by service. The page draws the
  // session and keeps the containers; its actions open and close the shell, and pick a container in its layer.
  type Shell = { host: string; id: string; lasting: boolean }
  const shells = thingCell<{ running: string[]; session?: Shell }>()
  const picking = cell<string | undefined>(undefined)
  const shellAct = createAction(ctx)
  const putShell = (id: string, patch: { running?: string[]; session?: Shell | undefined }) => {
    const was = shells.get(id)
    shells.set(id, { running: [], ...was, ...patch })
    redrawHead(ctx)
  }
  const endSession = (s: Shell | undefined) =>
    s
      ? ctx.api
          .host(s.host)
          .close(s.id)
          .catch(() => undefined)
      : Promise.resolve(undefined)
  const closeShell = async (id: string) => {
    const st = shells.get(id)
    if (!st?.session) return
    putShell(id, { session: undefined })
    await endSession(st.session)
  }
  const openShell = (id: string, container?: string) =>
    shellAct.run("Opening a shell", async () => {
      await closeShell(id)
      const t = await ctx.api.services.terminal(id, container || undefined)
      const h = ctx.api.host(t.host)
      if (!h.reachable()) throw new RpcError(Code.unavailable, "the host is not connected")
      const s = await h.open({ kind: "terminal", command: t.command, size: { cols: 120, rows: 32 }, title: t.container })
      const session = { host: t.host, id: s.id, lasting: !!s.lasting }
      // The page went while the shell opened: nothing would draw or close it.
      if (!shells.get(id)) await endSession(session)
      else putShell(id, { session })
    })
  const terminalActions = (target?: Ref): MenuItem[] => {
    const st = target && shells.get(target.id)
    if (!target || !st) return []
    return [
      {
        label: st.session ? "New shell" : "Open a shell",
        icon: "terminal",
        primary: true,
        run: () => (st.running.length > 1 ? picking.set(target.id) : void openShell(target.id)),
      },
      ...(st.session ? [{ label: "Close", icon: "x", run: () => void closeShell(target.id) }] : []),
    ]
  }
  /** The terminal page's dialog: which running container a shell opens in, when there is more than one. */
  function ServiceTerminalLayer(p: { target?: Ref }) {
    const id = p.target?.id
    const at = useCell(picking)
    const st = id ? shells.use(id) : undefined
    if (!id || at !== id || !st) return null
    return (
      <Dialog open size="sm" title="Open a shell" onClose={() => picking.set(undefined)}>
        <Form
          fields={[
            {
              key: "container",
              kind: "enum",
              title: "Container",
              required: true,
              options: [{ value: "", label: "First running" }, ...st.running.map((c) => ({ value: c }))],
            },
          ]}
          value={{ container: "" }}
          submit="Open"
          onSubmit={(v) => {
            picking.set(undefined)
            void openShell(id, String(v.container ?? ""))
          }}
        />
      </Dialog>
    )
  }

  function ServiceTerminalInner(p: { id: string }) {
    const id = p.id
    const status = useLoad(() => ctx.api.services.status(id).catch(() => undefined as ServiceStatus | undefined))
    const st = shells.use(id)
    const running = (status.value()?.containers ?? []).filter((c) => c.state === "running").map((c) => c.name)
    const key = running.join("\n")
    // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for the running containers.
    useEffect(() => putShell(id, { running }), [id, key])
    // The shell is closed when the page goes.
    useEffect(
      () => () => {
        const s = shells.get(id)?.session
        shells.set(id, undefined)
        void endSession(s)
      },
      [id],
    )
    const session = st?.session
    return (
      <Page label="Service terminal">
        {session ? (
          <Terminal
            key={`${session.host}:${session.id}`}
            ctx={ctx}
            host={session.host}
            session={session.id}
            lasting={session.lasting}
          />
        ) : (
          <Empty title="No shell open" />
        )}
      </Page>
    )
  }

  const ServiceOverview = guarded(ServiceOverviewInner)
  const ServiceSettings = guarded(ServiceSettingsInner)
  const ServiceLogs = guarded(ServiceLogsInner)

  return {
    ServiceOverview,
    ServiceSettings,
    ServiceLogs,
    terminal: { render: guarded(ServiceTerminalInner), actions: terminalActions, layer: ServiceTerminalLayer },
  }
}

/**
 * A service's revisions, newest first, as a collection `for` the service: which is deployed and which is the latest,
 * who saved each and what it changed; one deploys a newer revision or rolls back to an earlier one from its menu.
 */
export function serviceRevisionsPlace(ctx: Ctx) {
  const has = () => ctx.api.has("rookery.services")
  const people = peopleOf(ctx)
  const data = perThing(async (id) => {
    const [svc, revs] = await Promise.all([ctx.api.services.get(id), ctx.api.services.revisions(id)])
    return { svc, revs: [...revs].sort((a, b) => b.revision - a.revision) }
  })
  const deploying = cell<{ svc: Service; revision: number; mode: DeployMode } | undefined>(undefined)
  const items = (_q: unknown, target?: Ref): Item[] => {
    const d = data.value(target?.id)
    if (!d) return []
    const deployed = d.svc.deployed?.ok ? d.svc.deployed.revision : undefined
    const manage = atLeast(d.svc.level, "manage")
    return d.revs.map((r, i) => {
      const prev = d.revs[i + 1]
      const back = deployed !== undefined && r.revision < deployed
      const mode: DeployMode = back ? "rollback" : "deploy"
      return {
        id: String(r.revision),
        label: `r${r.revision}`,
        icon: "refresh",
        meta: ago(r.at),
        menu:
          r.revision === deployed
            ? []
            : [
                {
                  label: back ? "Roll back" : "Deploy",
                  icon: back ? "undo" : "refresh",
                  disabled: !manage,
                  run: () => deploying.set({ svc: d.svc, revision: r.revision, mode }),
                },
              ],
        fields: {
          revision: r.revision,
          mark: r.revision === deployed ? "deployed" : r.revision === d.svc.revision ? "latest" : "",
          at: r.at?.getTime() ?? 0,
          atAgo: ago(r.at),
          by: people(r.by),
          changes: r.note || (prev ? specChanges(prev.spec, r.spec) : r.revision === 1 ? "first" : ""),
        },
      }
    })
  }
  const field = (it: Item, key: string) => String(it.fields?.[key] ?? "")
  const columns: Column<Item>[] = [
    {
      key: "revision",
      title: "Revision",
      sortValue: (it) => Number(it.fields?.revision ?? 0),
      render: (it) => {
        const mark = field(it, "mark")
        return (
          <span>
            {it.label}
            {mark ? (
              <>
                {" "}
                <Badge tone={mark === "deployed" ? "ok" : "info"}>{mark}</Badge>
              </>
            ) : null}
          </span>
        )
      },
    },
    { key: "at", title: "Saved", value: (it) => field(it, "atAgo"), sortValue: (it) => Number(it.fields?.at ?? 0) },
    { key: "by", title: "By", value: (it) => field(it, "by") },
    { key: "changes", title: "Changes", sortable: false, value: (it) => field(it, "changes") },
  ]
  const error = (target?: Ref) => {
    const e = data.error(target)
    return e && target
      ? { title: "Could not load the revisions", detail: e, retry: () => void data.of(target.id).reload() }
      : undefined
  }
  function Layer(p: { target?: Ref }) {
    const id = p.target?.id
    const loaded = id ? data.of(id) : undefined
    useVersion(loaded ?? still)
    usePeople(ctx)
    const d = useCell(deploying)
    useEffect(() => {
      if (!id) return
      const l = data.of(id)
      void l.reload()
      const timer = setInterval(() => void l.reload(), SERVICES_EVERY_MS)
      return () => clearInterval(timer)
    }, [id])
    useNotifyCollection(ctx, Layer, undefined, p.target)
    if (!d) return null
    return (
      <DeployDialog
        key={`${d.revision}:${d.mode}`}
        ctx={ctx}
        service={d.svc}
        revision={d.revision}
        mode={d.mode}
        onClose={() => {
          deploying.set(undefined)
          void data.of(d.svc.id).reload()
        }}
      />
    )
  }
  return { items, columns, layer: Layer, has, loading: data.loading, error }
}

/** A store that never changes, for useVersion when there is nothing to subscribe to. */
const still = { subscribe: () => () => {}, version: () => 0 }

/** The container a log line names, from its fields. */
function container(l: LogItem): string {
  const f = l.fields
  if (!f) return ""
  const v = fromValue(f.container ?? f.service)
  return typeof v === "string" ? v : ""
}
