// Machines and the provisioners that make them: rookery.machines and rookery.provisioners. A provisioner is a
// facet a nest publishes; the arguments a machine takes are its createMachine method's input, read from its
// schema. A machine made with a host joins the mesh by itself, through the engine, and is applied; no SSH.

import {
  Badge,
  Button,
  bytesText,
  Callout,
  CodeBlock,
  type Column,
  Control,
  cell,
  Dialog,
  Empty,
  Field,
  type Filter,
  Flow,
  type Item,
  Props,
  State,
  useCell,
  useSteps,
  useVersion,
  validate,
} from "@crow/kit"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type {
  Catalogue,
  Created,
  HostInfo,
  HostType,
  Machine,
  MachineState,
  PluginInfo,
  Problem,
  ProvisionerInfo,
  ProvisionerState,
  Tone,
} from "../api"
import { ago, atLeast, jobDone, validHostName } from "../format"
import { load, useLoad } from "../load"
import { newHostName } from "../names"
import { describe } from "../rpc"
import { createForm, parseSize, startValues, structValue } from "../schema"
import { show } from "../value"
import { type Ctx, createAction, kinds, Lines, Loading, jobStarted as started, useNotifyCollection } from "./common"
import { type FeatureDraft, FeaturePicker, featureDraft } from "./features"
import { Choice, JobProgress, useFollowJob, useWaitOnline } from "./flows"
import { HOST_TYPE_LABEL, NESTING_PROVISIONERS } from "./hosttypes"
import { SchemaForm } from "./schemaform"

/** How often the machine list is read again while it is shown: their jobs move it on. */
export const MACHINES_EVERY_MS = 5_000

export const machineTone = (s: MachineState) =>
  s === "running" ? "ok" : s === "pending" ? "info" : s === "failed" ? "danger" : s === "stopped" ? "neutral" : "warn"

export const healthTone = (s: ProvisionerState | undefined) =>
  s === "ready" ? "ok" : s === "degraded" ? "warn" : s === undefined ? "neutral" : "danger"

const text = (b: Uint8Array) => new TextDecoder().decode(b)

type Step = "where" | "provisioner" | "arguments" | "name" | "features" | "review" | "progress"

const STEP_LABELS: Record<Step, string> = {
  where: "Where",
  provisioner: "Provisioner",
  arguments: "Settings",
  name: "Name",
  features: "Features",
  review: "Review",
  progress: "Making it",
}

/** What a machine's host can be. A nest only on a provisioner whose machines can host machines (NESTING_PROVISIONERS). */
function hostChoices(provisioner?: string): { value: HostType | "none"; title: string }[] {
  const t = (x: HostType) => ({ value: x, title: HOST_TYPE_LABEL[x] })
  return [
    t("workstation"),
    t("managed"),
    ...(provisioner && NESTING_PROVISIONERS.has(provisioner) ? [t("nest")] : []),
    { value: "none", title: "None" },
  ]
}

/** The provisioners by the nest that offers them, in name order. */
function byNest(provs: readonly ProvisionerInfo[], hostName: (id: string) => string | undefined) {
  const groups = new Map<string, { key: string; title: string; items: ProvisionerInfo[] }>()
  for (const x of provs) {
    const key = x.node ?? ""
    const title = x.node ? (hostName(x.node) ?? `Host ${x.node.slice(0, 8)}`) : "The server"
    const g = groups.get(key) ?? { key, title, items: [] }
    g.items.push(x)
    groups.set(key, g)
  }
  return [...groups.values()]
    .sort((a, b) => a.title.localeCompare(b.title))
    .map((g) => ({ ...g, items: g.items.sort((a, b) => a.label.localeCompare(b.label)) }))
}

/** A store that never changes, for useVersion when there is nothing to subscribe to yet. */
const still = { subscribe: () => () => {}, version: () => 0 }

/**
 * Making a machine, as a flow of its own (sparrow.flow@1): the provisioner, its arguments, the name and the host it
 * becomes, that host's features, a review, then the job until the machine is online.
 */
function MakeMachine(p: {
  ctx: Ctx
  provisioners: ProvisionerInfo[]
  loading?: boolean
  loadError?: string
  open: boolean
  onClose: () => void
  onMade: () => void
}) {
  const k = kinds(p.ctx.ns)
  // The name is generated until someone types one.
  const named = useRef(false)
  const [name, setName] = useState("")
  const hosts = useLoad(async () => {
    const l = p.ctx.api.has("rookery.hosts") ? await p.ctx.api.hosts.list() : ([] as HostInfo[])
    if (!named.current) setName(newHostName(l.map((h) => h.name)))
    return l
  })
  const hasProfiles = p.ctx.api.has("rookery.profiles")
  const [chosen, setChosen] = useState<string>()
  // Where it runs: the host (nest) whose provisioners are offered. Asked only when more than one offers any.
  const [nest, setNest] = useState<string>()
  const [args, setArgs] = useState<Record<string, unknown>>({})
  const [argProblems, setArgProblems] = useState<Record<string, string>>({})
  const [nameError, setNameError] = useState<string>()
  const [hostType, setHostType] = useState<HostType | "none">("workstation")
  const [problems, setProblems] = useState<Problem[]>()
  const [made, setMade] = useState<{ name: string; made: Created }>()
  const job = useFollowJob(p.ctx)
  const online = useWaitOnline(p.ctx)
  const [features, setFeatures] = useState<FeatureDraft>()
  useVersion(features ?? still)
  const freshDraft = (c: Catalogue, t: HostType | "none" = hostType) => {
    const d = featureDraft(c, [], () => setProblems(undefined))
    if (t !== "none") d.recommend(t)
    return d
  }
  const chooseType = (t: HostType | "none") => {
    setHostType(t)
    if (t !== "none") features?.recommend(t)
  }
  const catalogue = useLoad(async () => {
    if (!hasProfiles) return undefined
    const [c, plugins] = await Promise.all([
      p.ctx.api.profiles.catalogue(),
      p.ctx.api.has("rookery.plugins") ? p.ctx.api.plugins.list() : Promise.resolve([] as PluginInfo[]),
    ])
    setFeatures(freshDraft(c))
    return { catalogue: c, plugins }
  })
  const hostList = hosts.value()
  const hostName = useCallback((id: string) => hostList?.find((h) => h.id === id)?.name, [hostList])
  const prov = p.provisioners.find((x) => x.facet === chosen)
  const groups = useMemo(() => byNest(p.provisioners, hostName), [p.provisioners, hostName])
  const asksWhere = groups.length > 1
  const here = asksWhere ? groups.find((g) => g.key === nest) : groups[0]
  const facet = prov?.facet
  const provisioners = p.ctx.api.provisioners
  const form = useMemo(() => (facet ? createForm(provisioners.schema(facet)) : undefined), [provisioners, facet])
  const takesFeatures = hasProfiles && (hostType === "nest" || hostType === "workstation")
  const steps: Step[] = [
    ...(asksWhere ? (["where"] as const) : []),
    "provisioner",
    "arguments",
    "name",
    ...(takesFeatures ? (["features"] as const) : []),
    "review",
    "progress",
  ]
  const s = useSteps<Step>({ steps: () => steps, label: (x) => STEP_LABELS[x], final: ["progress"], describe })
  const step = s.step()
  // The provisioners can arrive after the flow opened on how: once they ask where, start there.
  useEffect(() => {
    if (asksWhere && !nest && step === "provisioner") s.go("where")
  }, [asksWhere, nest, step, s])

  const reset = () => {
    job.stop()
    online.stop()
    setHostType("workstation")
    const c = catalogue.value()
    setFeatures(c ? freshDraft(c.catalogue, "workstation") : undefined)
    setChosen(undefined)
    setNest(undefined)
    setArgs({})
    setArgProblems({})
    named.current = false
    setName(newHostName((hosts.value() ?? []).map((h) => h.name)))
    void hosts.reload()
    setNameError(undefined)
    setProblems(undefined)
    setMade(undefined)
    s.reset()
  }
  const close = () => {
    const m = made
    const j = job.state()?.job
    if (m && !(j && jobDone(j.state))) started(p.ctx, `Making ${m.name}`, m.made.job)
    reset()
    p.onClose()
  }

  const pickWhere = (key: string) => {
    if (key !== nest) {
      setNest(key)
      setChosen(undefined)
      setArgs({})
      setArgProblems({})
    }
    void s.next()
  }
  const pick = (x: ProvisionerInfo) => {
    if (x.facet !== chosen) {
      setChosen(x.facet)
      setArgs({})
      setArgProblems({})
      if (hostType === "nest" && !NESTING_PROVISIONERS.has(x.type)) chooseType("workstation")
    }
    void s.next()
  }
  const nextFromArguments = () =>
    s.next(() => {
      const f = form
      if (!f) return false
      const bad = validate(f.fields, startValues(f, args))
      setArgProblems(bad)
      return Object.keys(bad).length === 0
    })
  const nextFromName = () =>
    s.next(() => {
      const n = name.trim()
      if (!validHostName(n)) {
        setNameError("1 to 63 letters, digits and -, not starting with -.")
        return false
      }
      setName(n)
      setNameError(undefined)
    })
  const nextFromFeatures = () =>
    s.next(async () => {
      const d = features
      if (!d || hostType === "none") return
      const found = await p.ctx.api.profiles.check({ type: hostType, features: d.uses(), settings: {} })
      setProblems(found)
      return found.length === 0
    })

  const create = () =>
    s.run(async () => {
      const x = prov
      if (!x) return
      const ht = hostType
      const n = name
      const m = await p.ctx.api.machines.create({
        name: n,
        provisioner: x.facet,
        arguments: args,
        host:
          ht === "none"
            ? undefined
            : {
                name: n,
                type: ht,
                features: [],
                featureUses: takesFeatures ? (features?.uses() ?? []) : [],
                labels: {},
              },
      })
      p.onMade()
      setMade({ name: n, made: m })
      s.go("progress")
      // Once the job is done, the host is asked until it is online.
      job.start(m.job.id, (j) => {
        if (j.state === "succeeded" && m.host) online.start(m.host)
      })
    })

  const done = (() => {
    const j = job.state()?.job
    if (!j) return false
    if (j.state !== "succeeded") return jobDone(j.state)
    return !made?.made.host || online.host()?.state === "online"
  })()
  const heading = (() => {
    switch (step) {
      case "where":
        return "Where should it run?"
      case "provisioner":
        return asksWhere ? `How should it run on ${here?.title ?? "it"}?` : "How should it run?"
      case "arguments":
        return `Set up the ${prov?.label ?? "machine"}`
      case "name":
        return "Name it"
      case "features":
        return `What should the ${hostType} run?`
      case "review":
        return "Make it?"
      case "progress": {
        const x = made
        const j = job.state()?.job
        if (!j || !jobDone(j.state)) return `Making ${x?.name ?? "the machine"}`
        if (j.state !== "succeeded") return `${x?.name} was not made`
        return done ? `${x?.name} is ready` : `Waiting for ${x?.name} to come online`
      }
    }
  })()
  const footer = (() => {
    switch (step) {
      case "where":
      case "provisioner":
        return undefined
      case "arguments":
        return (
          <Button variant="primary" onClick={() => void nextFromArguments()}>
            Next
          </Button>
        )
      case "name":
        return (
          <Button variant="primary" onClick={() => void nextFromName()}>
            Next
          </Button>
        )
      case "features":
        return (
          <Button variant="primary" busy={s.busy()} onClick={() => void nextFromFeatures()}>
            Next
          </Button>
        )
      case "review":
        return (
          <Button variant="primary" busy={s.busy()} onClick={() => void create()}>
            Make it
          </Button>
        )
      case "progress": {
        const x = made
        return (
          <>
            {x ? (
              <Button
                onClick={() => {
                  const id = x.made.job.id
                  close()
                  p.ctx.ui.nav.open({ kind: k.job, id, label: "machines.create" })
                }}
              >
                Open the job
              </Button>
            ) : null}
            {done && x?.made.host && online.host()?.state === "online" ? (
              <Button
                variant="primary"
                onClick={() => {
                  const id = x.made.host!
                  close()
                  p.ctx.ui.nav.open({ kind: k.host, id, label: x.name })
                }}
              >
                Open its host
              </Button>
            ) : null}
          </>
        )
      }
    }
  })()
  const usable = (x: ProvisionerInfo) => atLeast(x.level, "use")
  const general = problems?.filter((x) => x.path[0] !== "features" || x.path.length < 2)
  const err = s.error()

  const choosing = () => {
    if (!p.provisioners.length) {
      if (p.loading) return <Empty title="Looking for provisioners…" />
      return p.loadError ? null : <Empty title="No provisioners" />
    }
    if (step === "where")
      return groups.map((g) => (
        <button
          key={g.key}
          type="button"
          className="sp-flow__choice"
          aria-pressed={g.key === nest ? "true" : "false"}
          disabled={!g.items.some(usable)}
          onClick={() => pickWhere(g.key)}
        >
          <span className="sp-flow__choice-title">{g.title}</span>
          <span className="sp-flow__choice-text">{g.items.some(usable) ? g.items.map((x) => x.label).join(", ") : ""}</span>
        </button>
      ))
    return (here?.items ?? []).map((x) => (
      <button
        key={x.facet}
        type="button"
        className="sp-flow__choice"
        aria-pressed={x.facet === chosen ? "true" : "false"}
        disabled={!usable(x)}
        onClick={() => pick(x)}
      >
        <span className="sp-flow__choice-title">
          {x.label} <Badge>{x.type}</Badge>
        </span>
        <span className="sp-flow__choice-text">
          {usable(x) ? (x.machines === 1 ? "1 machine" : `${x.machines} machines`) : ""}
        </span>
      </button>
    ))
  }

  return (
    <Flow
      open={p.open}
      onClose={close}
      title="Make a machine"
      steps={s.flowSteps()}
      step={step}
      heading={heading}
      onBack={s.onBack()}
      closeLabel={s.closeLabel()}
      footer={footer}
      size={s.is("features") ? "lg" : "md"}
    >
      {err ? <Callout tone="danger">{err}</Callout> : null}
      {step === "where" || step === "provisioner" ? (
        <>
          {p.loadError ? <Callout tone="danger">{`Could not read the provisioners: ${p.loadError}`}</Callout> : null}
          {choosing()}
        </>
      ) : step === "arguments" ? (
        form ? (
          <SchemaForm key={prov?.facet} schema={form} value={args} problems={argProblems} onChange={(v) => setArgs(v)} />
        ) : (
          <Callout tone="warn">{prov?.label} makes no machines</Callout>
        )
      ) : step === "name" ? (
        <>
          <Field label="Name" required error={nameError} for="make-machine-name">
            <Control
              id="make-machine-name"
              spec={{ key: "name", kind: "text", title: "Name", required: true }}
              value={name}
              invalid={!!nameError}
              onChange={(v) => {
                named.current = true
                setName(String(v ?? ""))
              }}
            />
          </Field>
          <Field label="Host">
            <div className="rk-stack rk-stack--snug">
              {hostChoices(prov?.type).map((c) => (
                <Choice key={c.value} title={c.title} pressed={hostType === c.value} onPick={() => chooseType(c.value)} />
              ))}
            </div>
          </Field>
        </>
      ) : step === "features" ? (
        <>
          <Loading data={catalogue} what="the features">
            {(c) =>
              c && features ? (
                <FeaturePicker
                  draft={features}
                  catalogue={c.catalogue}
                  plugins={c.plugins}
                  type={hostType as HostType}
                  problems={problems}
                />
              ) : null
            }
          </Loading>
          {general?.length ? (
            <Callout tone="danger">
              <Lines items={general.map((x) => x.message)} />
            </Callout>
          ) : null}
        </>
      ) : step === "review" ? (
        <Props
          items={[
            { label: "Provisioner", value: `${prov?.label ?? ""} (${prov?.type ?? ""})` },
            { label: "On", value: (prov?.node && hostName(prov.node)) || "the server" },
            ...Object.entries(form ? structValue(form, args) : {}).map(([key, v]) => {
              const f = form?.fields.find((x) => x.key === key)
              const size = f?.kind === "bytes" && typeof v === "string" ? parseSize(v) : undefined
              return { label: f?.title ?? key, value: size !== undefined ? bytesText(size) : show(v) }
            }),
            { label: "Name", value: name },
            { label: "Host", value: hostType === "none" ? "none: the machine only" : hostType },
            ...(takesFeatures
              ? [
                  {
                    label: "Features",
                    value:
                      (features?.entries() ?? [])
                        .map(
                          (e) => catalogue.value()?.catalogue.features.find((f) => f.feature === e.feature)?.label ?? e.feature,
                        )
                        .join(", ") || "none",
                  },
                ]
              : []),
          ]}
        />
      ) : step === "progress" ? (
        <JobProgress
          job={job.state()}
          extra={
            made?.made.host && job.state()?.job?.state === "succeeded" ? (
              <State tone={online.host()?.state === "online" ? "ok" : "info"}>host {online.host()?.state ?? "joining"}</State>
            ) : null
          }
        />
      ) : null}
    </Flow>
  )
}

/**
 * The machines place: its view, its records with their actions, and the layer the making dialog lives in. The list
 * is read again every few seconds while the place is shown in either renderer.
 */
export function machinesPlace(ctx: Ctx) {
  const k = kinds(ctx.ns)
  const has = () => ctx.api.has("rookery.machines")
  const machines = load(() => (has() ? ctx.api.machines.list() : Promise.resolve([] as Machine[])))
  const provs = load(() => (ctx.api.has("rookery.provisioners") ? ctx.api.provisioners.list() : Promise.resolve([])))
  let watchers = 0
  let timer: ReturnType<typeof setInterval> | undefined
  const watch = () => {
    if (watchers++ === 0) {
      void machines.reload()
      void provs.reload()
      timer = setInterval(() => void machines.reload(), MACHINES_EVERY_MS)
    }
    return () => {
      if (--watchers === 0) clearInterval(timer)
    }
  }
  const act = createAction(ctx)
  const making = cell(false)
  const output = cell<{ name: string; text: string } | undefined>(undefined)
  const provName = (facet: string) => {
    const p = provs.value()?.find((x) => x.facet === facet)
    return p ? `${p.label} (${p.type})` : facet
  }
  const _openHost = (r: Machine) => r.host && ctx.ui.nav.open({ kind: k.host, id: r.host, label: r.name })
  const power = (r: Machine, state: "running" | "stopped") =>
    void act.run(state === "running" ? "Starting" : "Stopping", async () => {
      started(ctx, `${state === "running" ? "Starting" : "Stopping"} ${r.name}`, await ctx.api.machines.setPower(r.id, state))
      await machines.reload()
    })
  const destroy = async (r: Machine) => {
    const ok = await ctx.ui.confirm({
      title: `Delete ${r.name}?`,
      body: r.host
        ? "The machine is destroyed, and its host forgotten. What it holds is lost."
        : "The machine is destroyed. What it holds is lost.",
      confirm: "Delete",
      danger: true,
    })
    if (ok)
      await act.run("Deleting", async () => {
        started(ctx, `Deleting ${r.name}`, await ctx.api.machines.destroy(r.id))
        await machines.reload()
      })
  }
  const exec = async (r: Machine) => {
    const command = await ctx.ui.prompt<string>({
      title: `Run a command in ${r.name}`,
      field: { key: "command", kind: "text", title: "Command", required: true, mono: true },
      confirm: "Run",
    })
    if (!command) return
    await act.run("Running", async () => {
      const res = await ctx.api.machines.exec(r.id, ["sh", "-c", command])
      const out = `exit ${String(res.exit)}\n${text(res.stdout)}${text(res.stderr)}`
      output.set({ name: r.name, text: out })
      ctx.ui.toast({
        title: `${r.name}: exit ${String(res.exit)}`,
        description: out.slice(0, 600),
        tone: res.exit === 0 ? "ok" : "warn",
        duration: 15_000,
      })
    })
  }
  /** What can be done to a machine from its row, besides opening its host. */
  const menu = (r: Machine) => [
    { label: "Start", icon: "power", disabled: r.state === "running", run: () => power(r, "running") },
    { label: "Stop", icon: "x", disabled: r.state !== "running", run: () => power(r, "stopped") },
    { label: "Run a command", icon: "terminal", disabled: !atLeast(r.level, "manage"), run: () => void exec(r) },
    {
      label: "Refresh",
      icon: "refresh",
      run: () =>
        void act.run("Refreshing", async () => {
          await ctx.api.machines.refresh(r.id)
          await machines.reload()
        }),
    },
    { label: "Delete", icon: "trash", danger: true, disabled: !atLeast(r.level, "manage"), run: () => void destroy(r) },
  ]
  const items = (): Item[] =>
    (machines.value() ?? []).map((r) => {
      const tone = machineTone(r.state) as Tone
      return {
        id: r.id,
        label: r.name,
        icon: "overview",
        meta: [r.state, provName(r.provisioner), r.problem?.message].filter(Boolean).join(" · "),
        ...(tone === "danger" || tone === "warn" ? { status: { tone, label: r.state } } : {}),
        // A machine opens as its host; one with no host yet has nothing to open.
        ...(r.host ? { ref: { kind: k.host, id: r.host, label: r.name } } : {}),
        menu: menu(r),
        fields: {
          state: r.state,
          provisioner: provName(r.provisioner),
          address: r.address ?? "",
          host: r.host ? "yes" : "no",
          problem: r.problem?.message ?? "",
          made: r.createdAt?.getTime() ?? 0,
          madeAgo: ago(r.createdAt),
        },
      }
    })
  const field = (it: Item, key: string) => String(it.fields?.[key] ?? "")
  const columns: Column<Item>[] = [
    { key: "name", title: "Name", value: (it) => it.label },
    {
      key: "state",
      title: "State",
      sortValue: (it) => field(it, "state"),
      render: (it) => <State tone={machineTone(field(it, "state") as MachineState)}>{field(it, "state")}</State>,
    },
    { key: "provisioner", title: "Provisioner", value: (it) => field(it, "provisioner") },
    {
      key: "address",
      title: "Address",
      sortValue: (it) => field(it, "address"),
      render: (it) => <span className="sp-mono">{field(it, "address")}</span>,
    },
    { key: "host", title: "Host", value: (it) => field(it, "host") },
    {
      key: "problem",
      title: "",
      sortable: false,
      render: (it) => (it.fields?.problem ? <Badge tone="danger">{field(it, "problem")}</Badge> : <span />),
    },
    { key: "made", title: "Made", value: (it) => field(it, "madeAgo"), sortValue: (it) => it.fields?.made },
  ]
  const filters: Filter[] = [
    { kind: "facet", id: "state", label: "State", field: "state" },
    { kind: "facet", id: "provisioner", label: "Provisioner", field: "provisioner" },
  ]
  const error = () => {
    const e = machines.error()
    return e ? { title: "Could not load the machines", detail: e, retry: () => void machines.reload() } : undefined
  }
  // The provisioners are read when the flow opens: the collection is made before the hub has said what it offers.
  const make = () => {
    void provs.reload()
    making.set(true)
  }
  const actions = () => (has() ? [{ label: "Make a machine", icon: "plus", primary: true, run: make }] : [])
  function Layer() {
    const machinesVer = useVersion(machines)
    const provsVer = useVersion(provs)
    const isMaking = useCell(making)
    const out = useCell(output)
    // Drawn while the machines are shown: they are read again every few seconds.
    useEffect(watch, [])
    useNotifyCollection(ctx, Layer, [machinesVer, provsVer])
    return (
      <>
        <MakeMachine
          ctx={ctx}
          provisioners={provs.value() ?? []}
          loading={provs.loading()}
          loadError={provs.error()}
          open={isMaking}
          onClose={() => making.set(false)}
          onMade={() => void machines.reload()}
        />
        <Dialog open={!!out} onClose={() => output.set(undefined)} title={`Output of ${out?.name ?? ""}`} size="lg">
          <CodeBlock code={out?.text ?? ""} bare lineNumbers={false} wrap />
        </Dialog>
      </>
    )
  }
  return { items, columns, filters, actions, layer: Layer, has, loading: machines.loading, error }
}

/**
 * The provisioners nodes offer, as a navigation collection: each with its type, how many machines it holds and its
 * facet, and a check of its health from its menu.
 */
export function provisionersPlace(ctx: Ctx) {
  const has = () => ctx.api.has("rookery.provisioners")
  const provs = load(() => (has() ? ctx.api.provisioners.list() : Promise.resolve([] as ProvisionerInfo[])))
  const act = createAction(ctx)
  const check = (x: ProvisionerInfo) =>
    void act.run("Checking", async () => {
      const h = await ctx.api.provisioners.check(x.facet)
      ctx.ui.toast({ title: `${x.label}: ${h.state}`, description: h.message, tone: healthTone(h.state) })
    })
  const items = (): Item[] =>
    (provs.value() ?? []).map((x) => ({
      id: x.facet,
      label: x.label,
      icon: "server",
      meta: [x.type, `${x.machines} machine${x.machines === 1 ? "" : "s"}`].join(" · "),
      menu: [{ label: "Check", icon: "activity", run: () => check(x) }],
      fields: { type: x.type, machines: x.machines, facet: x.facet },
    }))
  const field = (it: Item, key: string) => String(it.fields?.[key] ?? "")
  const columns: Column<Item>[] = [
    { key: "label", title: "Provisioner", value: (it) => it.label },
    { key: "type", title: "Type", value: (it) => field(it, "type") },
    {
      key: "machines",
      title: "Machines",
      value: (it) => field(it, "machines"),
      sortValue: (it) => Number(it.fields?.machines ?? 0),
    },
    {
      key: "facet",
      title: "Facet",
      sortValue: (it) => field(it, "facet"),
      render: (it) => <span className="sp-mono">{field(it, "facet")}</span>,
    },
  ]
  const filters: Filter[] = [{ kind: "facet", id: "type", label: "Type", field: "type" }]
  const error = () => {
    const e = provs.error()
    return e ? { title: "Could not load the provisioners", detail: e, retry: () => void provs.reload() } : undefined
  }
  function Layer() {
    const ver = useVersion(provs)
    // Read again each time the provisioners are shown: the collection is made before the hub has said what it offers.
    useEffect(() => void provs.reload(), [])
    useNotifyCollection(ctx, Layer, [ver])
    return null
  }
  return { items, columns, filters, layer: Layer, has, loading: provs.loading, error }
}
