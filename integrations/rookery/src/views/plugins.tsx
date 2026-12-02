// Plugins: the sources Rookery takes them from, the installed plugins, their settings and their webhooks.
// The screens are written against interfaces/rookery.plugins.sparrow and
// say so when a server does not offer it yet.

import type { Column, Filter, Item, MenuItem, Ref } from "@crow/kit"
import {
  Badge,
  Button,
  Callout,
  Control,
  cell,
  Dialog,
  Empty,
  Field,
  Flow,
  Form,
  Props,
  Table,
  useCell,
  useSteps,
  useVersion,
} from "@crow/kit"
import { useEffect, useEffectEvent, useMemo, useState } from "react"
import type { JobRef, PluginDefinition, PluginInfo, PluginReview, PluginSource, Setting, Webhook } from "../api"
import { ago, jobDone, when } from "../format"
import { load, useLoad } from "../load"
import { describe } from "../rpc"
import { decodeFacet, type FormSchema, formOf } from "../schema"
import { fromValue, show, toValue } from "../value"
import { type Ctx, createAction, kinds, Loading, Page, Section, useNotifyCollection } from "./common"
import { Definition, Permissions } from "./definition"
import { JobProgress, useFollowJob } from "./flows"
import { redrawHead, thingCell } from "./head"
import { SchemaForm } from "./schemaform"

const stateTone = (s: PluginInfo["state"]) =>
  s === "active" ? "ok" : s === "failed" ? "danger" : s === "installing" ? "info" : "neutral"

/** What a definition provides: its features and the provisioner types they offer, as plugin/name. */
const provides = (id: string, d: PluginDefinition) => [
  ...d.features.map((f) => `${id}/${f.id}`),
  ...d.features.flatMap((f) => f.offers.map((o) => `${id}/${o.type}`)),
]

/** A plugin's review: its manifest's identity and permissions with what its definition contributes. */
function Review(p: { r: PluginReview }) {
  const r = p.r
  return (
    <div className="rk-stack">
      <strong>
        {r.label} {r.version}
        {r.installed ? ` (installed: ${r.installed})` : ""}
      </strong>
      {r.description ? <p>{r.description}</p> : null}
      {r.refused ? <Callout tone="danger">{r.refused}</Callout> : null}
      <Props
        items={[
          {
            label: "Requires",
            value:
              Object.entries(r.requires)
                .map(([k, v]) => `${k} ${v}`)
                .join(", ") || "nothing",
          },
          { label: "License", value: r.license ?? "not given" },
          { label: "Signed by", value: r.signer ?? "not signed" },
        ]}
      />
      <div className="sp-section__title">What it may do</div>
      <Permissions permissions={r.permissions} />
      <div className="sp-section__title">What it brings</div>
      <Definition plugin={r.plugin} definition={r.definition} />
    </div>
  )
}

/** The form of a plugin's settings, from the struct its definition names, or undefined. */
export function settingsForm(d: PluginDefinition): FormSchema | undefined {
  if (!d.settings || !d.types?.length) return undefined
  try {
    return formOf(decodeFacet(d.types), d.settings)
  } catch {
    return undefined
  }
}

type InstallStep = "plugins" | "review" | "progress"

/** What the install flow works on: a source, and for accepting a newer commit, that commit and its plugins. */
export interface InstallTarget {
  source: PluginSource
  /** A newer commit to accept: the review covers the plugins installed from the source. */
  commit?: string
  plugins?: string[]
}

/**
 * Installing plugins from a source, or accepting a newer commit of one, as a flow: which plugins, what each may do
 * and brings (the review Rookery accepts by digest), then the job.
 */
export function InstallFlow(p: { ctx: Ctx; target: InstallTarget; onClose: () => void; onDone: () => void }) {
  const k = kinds(p.ctx.ns)
  const accepting = !!p.target.commit
  const [chosen, setChosen] = useState<string[] | undefined>()
  const [reviews, setReviews] = useState<PluginReview[] | undefined>()
  const [jobRef, setJobRef] = useState<JobRef | undefined>()
  const job = useFollowJob(p.ctx)
  const steps = useMemo<InstallStep[]>(
    () => (accepting ? ["review", "progress"] : ["plugins", "review", "progress"]),
    [accepting],
  )
  const s = useSteps<InstallStep>({
    steps: () => steps,
    label: (x) => ({ plugins: "Plugins", review: "Review", progress: accepting ? "Updating" : "Installing" })[x],
    final: ["progress"],
    describe,
  })
  const picked = chosen ?? p.target.source.plugins ?? []
  const review = async (plugins: string[]) => {
    const t = p.target
    setReviews(plugins.length ? await p.ctx.api.plugins.review(t.source.id, plugins, t.commit) : [])
  }
  // Accepting starts at the review: it is read as the flow opens.
  const readReview = useEffectEvent(() => void s.run(() => review(p.target.plugins ?? [])))
  const commit = p.target.commit
  useEffect(() => {
    if (commit) readReview()
  }, [commit])

  const reset = () => {
    job.stop()
    setChosen(undefined)
    setReviews(undefined)
    setJobRef(undefined)
    s.reset()
  }
  const close = () => {
    const st = job.state()?.job?.state
    if (jobRef && !(st && jobDone(st)))
      p.ctx.ui.toast({
        title: accepting ? "Updating plugins" : "Installing plugins",
        tone: "info",
        action: { label: "Follow", run: () => p.ctx.ui.nav.open({ kind: k.job, id: jobRef.id, label: jobRef.kind }) },
      })
    const done = !!jobRef
    reset()
    p.onClose()
    if (done) p.onDone()
  }
  const toReview = () =>
    s.next(async () => {
      if (!picked.length) throw new Error("Choose a plugin.")
      await review(picked)
    })
  const install = () =>
    s.run(async () => {
      const t = p.target
      const accepted = (reviews ?? []).map((r) => ({ plugin: r.plugin, digest: r.digest }))
      const j = t.commit
        ? await p.ctx.api.plugins.accept(t.source.id, t.commit, accepted)
        : await p.ctx.api.plugins.install(t.source.id, accepted)
      setJobRef(j)
      s.go("progress")
      job.start(j.id)
    })
  const refused = (reviews ?? []).some((r) => r.refused)
  const heading = (() => {
    switch (s.step()) {
      case "plugins":
        return "Which plugins?"
      case "review":
        return accepting ? `Accept ${p.target.commit?.slice(0, 12) ?? ""}?` : "Install them?"
      case "progress": {
        const st = job.state()?.job?.state
        if (!st || !jobDone(st)) return accepting ? "Updating" : "Installing"
        return st === "succeeded" ? (accepting ? "Updated" : "Installed") : "It did not work"
      }
    }
  })()

  const footer = (() => {
    if (s.is("plugins")) {
      return (
        <Button variant="primary" busy={s.busy()} onClick={() => void toReview()}>
          Review
        </Button>
      )
    }
    if (s.is("review")) {
      return (
        <Button variant="primary" busy={s.busy()} disabled={!reviews || refused} onClick={() => void install()}>
          {accepting ? "Accept" : "Install"}
        </Button>
      )
    }
    if (s.is("progress") && jobRef) {
      return (
        <Button
          onClick={() => {
            const j = jobRef
            close()
            p.ctx.ui.nav.open({ kind: k.job, id: j.id, label: j.kind })
          }}
        >
          Open the job
        </Button>
      )
    }
    return undefined
  })()

  return (
    <Flow
      open
      onClose={close}
      title={accepting ? "Accept the newer commit" : "Install plugins"}
      steps={s.flowSteps()}
      step={s.step()}
      heading={heading}
      onBack={s.onBack()}
      closeLabel={s.closeLabel()}
      size="lg"
      footer={footer}
    >
      {s.error() ? <Callout tone="danger">{s.error()}</Callout> : null}
      {s.is("plugins")
        ? (p.target.source.plugins ?? []).map((id) => (
            <Field key={id} label={id} for={`install-${id}`} inline>
              <Control
                id={`install-${id}`}
                spec={{ key: id, kind: "boolean", title: id }}
                value={picked.includes(id)}
                onChange={(v) => setChosen(v === true ? [...picked, id] : picked.filter((x) => x !== id))}
              />
            </Field>
          ))
        : null}
      {s.is("review") ? (
        reviews ? (
          <div className="rk-stack">
            {reviews.map((r) => (
              <Review key={r.plugin} r={r} />
            ))}
            {!reviews.length ? <div className="sp-muted">No plugins</div> : null}
          </div>
        ) : (
          <div className="sp-muted">Reviewing…</div>
        )
      ) : null}
      {s.is("progress") ? <JobProgress job={job.state()} /> : null}
    </Flow>
  )
}

/** Starts a job and says so, with a way to follow it. */
function startedJob(ctx: Ctx, what: string, j: JobRef) {
  const k = kinds(ctx.ns)
  ctx.ui.toast({
    title: what,
    tone: "info",
    action: { label: "Follow", run: () => ctx.ui.nav.open({ kind: k.job, id: j.id, label: j.kind }) },
  })
}

/** Asks first, then uninstalls a plugin; true once it started. */
async function uninstallPlugin(ctx: Ctx, act: ReturnType<typeof createAction>, p: PluginInfo, then: () => Promise<void>) {
  const ok = await ctx.ui.confirm({
    title: `Uninstall ${p.label}?`,
    body: "Its facets and provisioners go away. What it made on hosts stays. Rookery refuses while a profile lists one of its features.",
    confirm: "Uninstall",
    danger: true,
  })
  if (!ok) return false
  let done = false
  await act.run("Uninstalling", async () => {
    startedJob(ctx, `Uninstalling ${p.label}`, await ctx.api.plugins.uninstall(p.id))
    done = true
    await then()
  })
  return done
}

/** Enables a disabled plugin, or disables it. */
function setEnabled(ctx: Ctx, act: ReturnType<typeof createAction>, p: PluginInfo, then: () => Promise<void>) {
  return act.run(p.state === "disabled" ? "Enabling" : "Disabling", async () => {
    await ctx.api.plugins.setEnabled(p.id, p.state === "disabled")
    await then()
  })
}

/**
 * The installed plugins and the sources they come from, as two navigation collections: a plugin opens as a thing of
 * its own; installing, adding a source and checking them are the collections' actions, and their flows live in the
 * layers.
 */
export function pluginsPlace(ctx: Ctx) {
  const k = kinds(ctx.ns)
  const has = () => ctx.api.has("rookery.plugins")
  const sources = load(() => (has() ? ctx.api.plugins.sources() : Promise.resolve([] as PluginSource[])))
  const plugins = load(() => (has() ? ctx.api.plugins.list() : Promise.resolve([] as PluginInfo[])))
  const act = createAction(ctx)
  const adding = cell(false)
  const installing = cell<InstallTarget | undefined>(undefined)
  const reload = async () => {
    await sources.reload()
    await plugins.reload()
  }
  const open = (p: PluginInfo) => ctx.ui.nav.open({ kind: k.plugin, id: p.id, label: p.label })

  // Installing asks which source when more than one holds plugins.
  const install = async () => {
    await sources.reload()
    const from = (sources.value() ?? []).filter((s) => s.plugins.length)
    if (!from.length) {
      ctx.ui.toast({ title: "No source holds plugins", tone: "warn" })
      return
    }
    const id =
      from.length === 1
        ? from[0]!.id
        : await ctx.ui.prompt<string>({
            title: "Install from which source?",
            field: {
              key: "source",
              kind: "enum",
              title: "Source",
              required: true,
              options: from.map((s) => ({ value: s.id, label: s.location })),
            },
            value: from[0]!.id,
            confirm: "Next",
          })
    const source = from.find((s) => s.id === id)
    if (source) installing.set({ source })
  }
  const checkAll = () =>
    void act.run("Checking", async () => startedJob(ctx, "Checking every source", await ctx.api.plugins.check()))
  // Installing is the plugins' action; adding and checking sources are the sources'.
  const actions = () => (has() ? [{ label: "Install plugins", icon: "download", primary: true, run: () => void install() }] : [])
  const sourceActions = () =>
    has()
      ? [
          { label: "Add a source", icon: "plus", primary: true, run: () => adding.set(true) },
          { label: "Check all sources", icon: "refresh", run: checkAll },
        ]
      : []

  const pluginItems = (): Item[] =>
    (plugins.value() ?? []).map((p) => ({
      id: p.id,
      label: p.label,
      icon: "box",
      meta: [p.version, p.state].join(" · "),
      ...(p.state === "failed" ? { status: { tone: "danger" as const, label: p.state } } : {}),
      ref: { kind: k.plugin, id: p.id, label: p.label },
      menu: [
        { label: "Settings", run: () => open(p) },
        {
          label: p.state === "disabled" ? "Enable" : "Disable",
          disabled: p.state === "installing",
          run: () => void setEnabled(ctx, act, p, plugins.reload),
        },
        { label: "Uninstall", danger: true, run: () => void uninstallPlugin(ctx, act, p, plugins.reload) },
      ],
      fields: {
        version: p.version,
        state: p.state,
        provides: provides(p.id, p.definition).join(", "),
        updated: p.updatedAt?.getTime() ?? 0,
        updatedAgo: ago(p.updatedAt),
      },
    }))
  const field = (it: Item, key: string) => String(it.fields?.[key] ?? "")
  const pluginColumns: Column<Item>[] = [
    { key: "label", title: "Plugin", value: (it) => it.label },
    { key: "version", title: "Version", value: (it) => field(it, "version") },
    {
      key: "state",
      title: "State",
      sortValue: (it) => field(it, "state"),
      render: (it) => <Badge tone={stateTone(field(it, "state") as PluginInfo["state"])}>{field(it, "state")}</Badge>,
    },
    { key: "provides", title: "Provides", value: (it) => field(it, "provides") },
    { key: "updated", title: "Updated", value: (it) => field(it, "updatedAgo"), sortValue: (it) => it.fields?.updated },
  ]
  const pluginFilters: Filter[] = [{ kind: "facet", id: "state", label: "State", field: "state" }]

  const trust = async (s: PluginSource) => {
    const text = await ctx.ui.prompt<string>({
      title: `Keys ${s.location} trusts`,
      field: { key: "keys", kind: "longtext", title: "Keys", mono: true, placeholder: "ed25519:<base64>" },
      value: (s.keys ?? []).join("\n"),
      confirm: "Save",
    })
    if (text === undefined) return
    const keys = text
      .split(/\s+/)
      .map((k) => k.trim())
      .filter(Boolean)
    await act.run(
      "Saving the keys",
      async () => {
        await ctx.api.plugins.trust(s.id, keys)
        await sources.reload()
      },
      "Saved",
    )
  }
  const removeSource = async (s: PluginSource) => {
    const ok = await ctx.ui.confirm({
      title: `Remove the source ${s.location}?`,
      body: "Rookery stops following it. Uninstall its plugins first.",
      confirm: "Remove",
      danger: true,
    })
    if (ok)
      await act.run("Removing the source", async () => {
        await ctx.api.plugins.removeSource(s.id)
        await reload()
      })
  }
  const newer = (s: PluginSource) => !!s.latest && s.latest !== s.commit
  const sourceItems = (): Item[] =>
    (sources.value() ?? []).map((s) => ({
      id: s.id,
      label: s.location,
      icon: s.kind === "git" ? "download" : "folder",
      meta: [s.kind, s.commit ? s.commit.slice(0, 12) : ""].filter(Boolean).join(" · "),
      ...(s.problem
        ? { status: { tone: "danger" as const, label: s.problem.message } }
        : newer(s)
          ? { status: { tone: "info" as const, label: "newer commit" } }
          : {}),
      menu: [
        { label: "Install plugins", disabled: !s.plugins.length, run: () => installing.set({ source: s }) },
        {
          label: "Check for changes",
          run: () =>
            void act.run("Checking", async () => startedJob(ctx, `Checking ${s.location}`, await ctx.api.plugins.check(s.id))),
        },
        {
          label: "Accept the newer commit",
          disabled: !newer(s),
          run: () =>
            installing.set({
              source: s,
              commit: s.latest,
              plugins: (plugins.value() ?? []).filter((p) => p.source === s.id).map((p) => p.id),
            }),
        },
        { label: "Trusted keys", disabled: s.kind === "builtin", run: () => void trust(s) },
        { label: "Remove", danger: true, disabled: s.kind === "builtin", run: () => void removeSource(s) },
      ],
      fields: {
        kind: s.kind,
        commit: s.commit ? s.commit.slice(0, 12) : "",
        latest: newer(s) ? (s.latest ?? "").slice(0, 12) : "",
        plugins: s.plugins.join(", "),
        problem: s.problem?.message ?? "",
      },
    }))
  const sourceColumns: Column<Item>[] = [
    {
      key: "location",
      title: "Source",
      sortValue: (it) => it.label,
      render: (it) => <span className="sp-mono">{it.label}</span>,
    },
    { key: "kind", title: "Kind", value: (it) => field(it, "kind") },
    { key: "commit", title: "At", value: (it) => field(it, "commit") },
    {
      key: "latest",
      title: "Newer",
      sortValue: (it) => field(it, "latest"),
      render: (it) => (it.fields?.latest ? <Badge tone="info">{field(it, "latest")}</Badge> : <span />),
    },
    { key: "plugins", title: "Plugins", value: (it) => field(it, "plugins") },
    {
      key: "problem",
      title: "",
      sortable: false,
      render: (it) => (it.fields?.problem ? <Badge tone="danger">{field(it, "problem")}</Badge> : <span />),
    },
  ]
  const sourceFilters: Filter[] = [{ kind: "facet", id: "kind", label: "Kind", field: "kind" }]

  const errorOf = (data: typeof plugins | typeof sources, what: string) => () => {
    const e = data.error()
    return e ? { title: `Could not load ${what}`, detail: e, retry: () => void data.reload() } : undefined
  }

  /** The dialogs both collections' actions open. */
  function Dialogs() {
    const isAdding = useCell(adding)
    const target = useCell(installing)
    return (
      <>
        <Dialog open={isAdding} onClose={() => adding.set(false)} title="Add a source">
          <Form
            fields={[
              {
                key: "kind",
                kind: "enum",
                title: "Kind",
                required: true,
                segmented: true,
                options: [
                  { value: "git", label: "Git repository" },
                  { value: "folder", label: "Folder on the server" },
                ],
              },
              {
                key: "location",
                kind: "text",
                title: "Where",
                required: true,
                mono: true,
                placeholder: "https://… or /srv/plugins",
              },
              { key: "ref", kind: "text", title: "Branch or tag (git)", mono: true },
            ]}
            value={{ kind: "git" }}
            submit="Add"
            onSubmit={async (v) => {
              const r = await ctx.api.plugins.addSource(
                v.kind as "git" | "folder",
                String(v.location).trim(),
                v.ref ? String(v.ref).trim() : undefined,
              )
              adding.set(false)
              startedJob(ctx, "Reading the source", r.job)
              await sources.reload()
            }}
          />
        </Dialog>
        {target ? (
          <InstallFlow
            key={`${target.source.id}:${target.commit ?? ""}`}
            ctx={ctx}
            target={target}
            onClose={() => installing.set(undefined)}
            onDone={() => void reload()}
          />
        ) : null}
      </>
    )
  }
  function PluginsLayer() {
    const ver = useVersion(plugins)
    useEffect(() => void reload(), [])
    useNotifyCollection(ctx, PluginsLayer, [ver])
    return <Dialogs />
  }
  function SourcesLayer() {
    const ver = useVersion(sources)
    const pluginsVer = useVersion(plugins)
    useEffect(() => void reload(), [])
    useNotifyCollection(ctx, SourcesLayer, [ver, pluginsVer])
    return <Dialogs />
  }
  return {
    has,
    items: pluginItems,
    columns: pluginColumns,
    filters: pluginFilters,
    actions,
    layer: PluginsLayer,
    loading: plugins.loading,
    error: errorOf(plugins, "the plugins"),
    sources: {
      has,
      items: sourceItems,
      columns: sourceColumns,
      filters: sourceFilters,
      actions: sourceActions,
      layer: SourcesLayer,
      loading: sources.loading,
      error: errorOf(sources, "the sources"),
    },
  }
}

/**
 * A plugin: what it is, its settings from rookery.settings under its namespace, and its webhooks. Enabling,
 * disabling and uninstalling it are the page's actions, which the shell draws.
 */
export function pluginView(ctx: Ctx) {
  const shown = thingCell<PluginInfo>()
  const act = createAction(ctx)
  const put = (id: string, p: PluginInfo | undefined) => {
    shown.set(id, p)
    redrawHead(ctx)
  }
  const refresh = (id: string) => async () =>
    put(
      id,
      (await ctx.api.plugins.list()).find((x) => x.id === id),
    )
  const actions = (target?: Ref): MenuItem[] => {
    const p = target && shown.get(target.id)
    if (!p) return []
    return [
      {
        label: p.state === "disabled" ? "Enable" : "Disable",
        icon: "power",
        disabled: p.state === "installing",
        run: () => void setEnabled(ctx, act, p, refresh(p.id)),
      },
      {
        label: "Uninstall",
        icon: "trash",
        danger: true,
        run: () =>
          void uninstallPlugin(ctx, act, p, async () => {
            put(p.id, undefined)
          }).then((done) => {
            if (done) ctx.ui.nav.up()
          }),
      },
    ]
  }
  function PluginView(p: { target: Ref }) {
    const id = p.target.id
    const info = useLoad(async () => (await ctx.api.plugins.list()).find((x) => x.id === id), [id])
    const settings = useLoad(
      () => (ctx.api.has("rookery.settings") ? ctx.api.settings.list(id) : Promise.resolve([] as Setting[])),
      [id],
    )
    const hooks = useLoad(async () => (await ctx.api.plugins.webhooks()).filter((w) => w.plugin === id), [id])
    const [secretFor, setSecretFor] = useState<Webhook | undefined>()
    const kept = shown.use(id)
    const piVal = info.value()
    // What the page loads is what its actions read; their answers come back the other way.
    useEffect(() => {
      if (piVal) put(id, piVal)
    }, [id, piVal])
    useEffect(() => {
      if (kept && piVal && kept !== piVal) info.set(kept)
    }, [kept, piVal, info])
    const current = (list: Setting[]) => {
      const out: Record<string, unknown> = {}
      // A plugin's setting is <plugin>.<field> of its definition's settings struct.
      for (const s of list) if (s.value) out[s.key.startsWith(`${id}.`) ? s.key.slice(id.length + 1) : s.key] = fromValue(s.value)
      return out
    }
    const form = piVal ? settingsForm(piVal.definition) : undefined
    return (
      <Page label="Plugin">
        <Loading data={info} what="the plugin">
          {(x) =>
            x ? (
              <>
                {x.problem ? <Callout tone="danger">{x.problem.message}</Callout> : null}
                {x.description ? <p>{x.description}</p> : null}
                <Props
                  items={[
                    { label: "State", value: <Badge tone={stateTone(x.state)}>{x.state}</Badge> },
                    { label: "Id", value: x.id, mono: true },
                    { label: "Version", value: x.version },
                    { label: "Commit", value: x.commit.slice(0, 12), mono: true },
                    { label: "Facets", value: x.facets.join(", ") || "none" },
                    { label: "Installed", value: when(x.installedAt) },
                  ]}
                />
                <Section title="What it may do">
                  <Permissions permissions={x.permissions} />
                </Section>
                <Section title="What it brings">
                  <Definition plugin={x.id} definition={x.definition} />
                </Section>
              </>
            ) : (
              <Empty title="Not installed" />
            )
          }
        </Loading>
        <Section title="Settings" sub={<span className="sp-mono">{id}</span>}>
          <Loading data={settings} what="the settings">
            {(list) =>
              form ? (
                <SchemaForm
                  key={id}
                  schema={form}
                  value={current(list)}
                  submit="Save"
                  onSubmit={async (v) => {
                    const was = current(list)
                    for (const f of form.fields) {
                      const x = v[f.key]
                      if (show(x) === show(was[f.key])) continue
                      if (x === undefined || x === "") await ctx.api.settings.reset(id, `${id}.${f.key}`)
                      else await ctx.api.settings.set(id, `${id}.${f.key}`, toValue(x))
                    }
                    ctx.ui.toast({ title: "Saved", tone: "ok" })
                    await settings.reload()
                  }}
                />
              ) : (
                <Empty title="No settings" />
              )
            }
          </Loading>
        </Section>
        <Section title="Webhooks">
          <Loading data={hooks} what="the webhooks">
            {(list) => (
              <Table
                rows={list}
                rowKey={(w: Webhook) => w.name}
                columns={[
                  { key: "name", title: "Webhook" },
                  { key: "path", title: "Address", render: (w: Webhook) => <span className="sp-mono">{w.path}</span> },
                  {
                    key: "ready",
                    title: "",
                    render: (w: Webhook) =>
                      w.ready ? (
                        <Badge tone="ok">ready</Badge>
                      ) : (
                        <Badge tone="warn">{w.hasSecret ? "not ready" : "needs a secret"}</Badge>
                      ),
                  },
                  {
                    key: "deliveries",
                    title: "Last call",
                    value: (w: Webhook) => (w.deliveries[0] ? `${w.deliveries[0].status}, ${ago(w.deliveries[0].at)}` : "never"),
                  },
                ]}
                menu={(w: Webhook) => [
                  { label: w.hasSecret ? "Change the secret" : "Set the secret", run: () => setSecretFor(w) },
                ]}
                empty={<Empty title="No webhooks" />}
              />
            )}
          </Loading>
        </Section>
        <Dialog open={!!secretFor} onClose={() => setSecretFor(undefined)} title={`The secret for ${secretFor?.name ?? ""}`}>
          <Form
            fields={[{ key: "secret", kind: "secret", title: "Secret", required: true }]}
            submit="Set"
            onSubmit={async (v) => {
              const w = secretFor
              if (!w) return
              await act.run(
                "Setting the secret",
                async () => {
                  await ctx.api.plugins.setWebhookSecret(w.plugin, w.name, new TextEncoder().encode(String(v.secret)))
                  setSecretFor(undefined)
                  await hooks.reload()
                },
                "Saved",
              )
            }}
          />
        </Dialog>
      </Page>
    )
  }
  return { render: PluginView, actions }
}
