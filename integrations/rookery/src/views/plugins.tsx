// Plugins: the sources Rookery takes them from, the installed plugins, their settings and their webhooks.
// The screens are written against interfaces/rookery.plugins.sparrow and
// say so when a server does not offer it yet.

import type { Ref } from "@crow/kit"
import { Badge, Button, Callout, Control, Dialog, Empty, Field, Flow, Form, Props, Table, useSteps } from "@crow/kit"
import { useEffect, useEffectEvent, useMemo, useState } from "react"
import type { JobRef, PluginDefinition, PluginInfo, PluginReview, PluginSource, Setting, Webhook } from "../api"
import { ago, jobDone, when } from "../format"
import { useLoad } from "../load"
import { describe } from "../rpc"
import { decodeFacet, type FormSchema, formOf } from "../schema"
import { fromValue, show, toValue } from "../value"
import { type Ctx, kinds, Loading, Missing, Page, Section, useAction } from "./common"
import { Definition, Permissions } from "./definition"
import { JobProgress, useFollowJob } from "./flows"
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

export function pluginsPlace(ctx: Ctx) {
  const k = kinds(ctx.ns)
  function PluginsInner() {
    const sources = useLoad(() => ctx.api.plugins.sources(), [])
    const plugins = useLoad(() => ctx.api.plugins.list(), [])
    const act = useAction(ctx)
    const [adding, setAdding] = useState(false)
    const [installing, setInstalling] = useState<InstallTarget | undefined>()
    const started = (what: string, j: JobRef) =>
      ctx.ui.toast({
        title: what,
        tone: "info",
        action: { label: "Follow", run: () => ctx.ui.nav.open({ kind: k.job, id: j.id, label: j.kind }) },
      })
    const reload = async () => {
      await sources.reload()
      await plugins.reload()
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
    const uninstall = async (p: PluginInfo) => {
      const ok = await ctx.ui.confirm({
        title: `Uninstall ${p.label}?`,
        body: "Its facets and provisioners go away. What it made on hosts stays. Rookery refuses while a profile lists one of its features.",
        confirm: "Uninstall",
        danger: true,
      })
      if (ok)
        await act.run("Uninstalling", async () => {
          started(`Uninstalling ${p.label}`, await ctx.api.plugins.uninstall(p.id))
          await plugins.reload()
        })
    }
    return (
      <Page label="Plugins">
        <Section
          title="Sources"
          end={
            <>
              <Button
                size="sm"
                icon="refresh"
                busy={act.busy()}
                onClick={() =>
                  void act.run("Checking", async () => started("Checking every source", await ctx.api.plugins.check()))
                }
              >
                Check all
              </Button>
              <Button size="sm" variant="primary" icon="plus" onClick={() => setAdding(true)}>
                Add a source
              </Button>
            </>
          }
        >
          <Loading data={sources} what="the sources">
            {(list) => (
              <Table
                rows={list}
                rowKey={(s: PluginSource) => s.id}
                columns={[
                  {
                    key: "location",
                    title: "Source",
                    render: (s: PluginSource) => <span className="sp-mono">{s.location}</span>,
                  },
                  { key: "kind", title: "Kind" },
                  { key: "commit", title: "At", value: (s: PluginSource) => (s.commit ? s.commit.slice(0, 12) : "") },
                  {
                    key: "latest",
                    title: "Newer",
                    render: (s: PluginSource) =>
                      s.latest && s.latest !== s.commit ? <Badge tone="info">{s.latest.slice(0, 12)}</Badge> : <span />,
                  },
                  { key: "plugins", title: "Plugins", value: (s: PluginSource) => s.plugins.join(", ") },
                  {
                    key: "problem",
                    title: "",
                    render: (s: PluginSource) => (s.problem ? <Badge tone="danger">{s.problem.message}</Badge> : <span />),
                  },
                ]}
                menu={(s: PluginSource) => [
                  { label: "Install plugins", disabled: !s.plugins.length, run: () => setInstalling({ source: s }) },
                  {
                    label: "Check for changes",
                    run: () =>
                      void act.run("Checking", async () => started(`Checking ${s.location}`, await ctx.api.plugins.check(s.id))),
                  },
                  {
                    label: "Accept the newer commit",
                    disabled: !s.latest || s.latest === s.commit,
                    run: () =>
                      setInstalling({
                        source: s,
                        commit: s.latest,
                        plugins: (plugins.value() ?? []).filter((p) => p.source === s.id).map((p) => p.id),
                      }),
                  },
                  { label: "Trusted keys", disabled: s.kind === "builtin", run: () => void trust(s) },
                  { label: "Remove", danger: true, disabled: s.kind === "builtin", run: () => void removeSource(s) },
                ]}
                empty={<Empty title="No sources" />}
              />
            )}
          </Loading>
        </Section>
        <Section title="Installed">
          <Loading data={plugins} what="the plugins">
            {(list) => (
              <Table
                rows={list}
                rowKey={(p: PluginInfo) => p.id}
                onOpen={(p: PluginInfo) => ctx.ui.nav.open({ kind: k.plugin, id: p.id, label: p.label })}
                columns={[
                  { key: "label", title: "Plugin", sortable: true },
                  { key: "version", title: "Version" },
                  { key: "state", title: "State", render: (p: PluginInfo) => <Badge tone={stateTone(p.state)}>{p.state}</Badge> },
                  {
                    key: "provides",
                    title: "Provides",
                    value: (p: PluginInfo) => provides(p.id, p.definition).join(", "),
                  },
                  { key: "updatedAt", title: "Updated", value: (p: PluginInfo) => ago(p.updatedAt) },
                ]}
                menu={(p: PluginInfo) => [
                  { label: "Settings", run: () => ctx.ui.nav.open({ kind: k.plugin, id: p.id, label: p.label }) },
                  {
                    label: p.state === "disabled" ? "Enable" : "Disable",
                    disabled: p.state === "installing",
                    run: () =>
                      void act.run(p.state === "disabled" ? "Enabling" : "Disabling", async () => {
                        await ctx.api.plugins.setEnabled(p.id, p.state === "disabled")
                        await plugins.reload()
                      }),
                  },
                  { label: "Uninstall", danger: true, run: () => void uninstall(p) },
                ]}
                empty={<Empty title="No plugins installed" />}
              />
            )}
          </Loading>
        </Section>
        <Dialog open={adding} onClose={() => setAdding(false)} title="Add a source">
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
              setAdding(false)
              started("Reading the source", r.job)
              await sources.reload()
            }}
          />
        </Dialog>
        {installing ? (
          <InstallFlow
            key={`${installing.source.id}:${installing.commit ?? ""}`}
            ctx={ctx}
            target={installing}
            onClose={() => setInstalling(undefined)}
            onDone={() => void reload()}
          />
        ) : null}
      </Page>
    )
  }
  return function Plugins() {
    if (!ctx.api.has("rookery.plugins")) return <Missing facet="rookery.plugins" what="Plugins" />
    return <PluginsInner />
  }
}

/** A plugin: what it is, its settings from rookery.settings under its namespace, and its webhooks. */
export function pluginView(ctx: Ctx) {
  return function PluginView(p: { target: Ref }) {
    const id = p.target.id
    const info = useLoad(async () => (await ctx.api.plugins.list()).find((x) => x.id === id), [id])
    const settings = useLoad(
      () => (ctx.api.has("rookery.settings") ? ctx.api.settings.list(id) : Promise.resolve([] as Setting[])),
      [id],
    )
    const hooks = useLoad(async () => (await ctx.api.plugins.webhooks()).filter((w) => w.plugin === id), [id])
    const act = useAction(ctx)
    const [secretFor, setSecretFor] = useState<Webhook | undefined>()
    const current = (list: Setting[]) => {
      const out: Record<string, unknown> = {}
      // A plugin's setting is <plugin>.<field> of its definition's settings struct.
      for (const s of list) if (s.value) out[s.key.startsWith(`${id}.`) ? s.key.slice(id.length + 1) : s.key] = fromValue(s.value)
      return out
    }
    const piVal = info.value()
    const form = piVal ? settingsForm(piVal.definition) : undefined
    return (
      <Page label="Plugin">
        <Loading data={info} what="the plugin">
          {(x) =>
            x ? (
              <Section title={x.label} sub={<Badge tone={stateTone(x.state)}>{x.state}</Badge>}>
                {x.problem ? <Callout tone="danger">{x.problem.message}</Callout> : null}
                {x.description ? <p>{x.description}</p> : null}
                <Props
                  items={[
                    { label: "Id", value: x.id, mono: true },
                    { label: "Version", value: x.version },
                    { label: "Commit", value: x.commit.slice(0, 12), mono: true },
                    { label: "Facets", value: x.facets.join(", ") || "none" },
                    { label: "Installed", value: when(x.installedAt) },
                  ]}
                />
                <div className="sp-section__title">What it may do</div>
                <Permissions permissions={x.permissions} />
                <div className="sp-section__title">What it brings</div>
                <Definition plugin={x.id} definition={x.definition} />
              </Section>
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
}
