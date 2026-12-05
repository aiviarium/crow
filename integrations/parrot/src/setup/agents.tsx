// A host's coding agents: the agent CLIs its profile installs through the parrot/agents feature, each with the status
// Parrot's service on the host reports. People add an agent from those not installed and remove one from its own
// actions; the profile's feature config and the apply behind it stay out of sight but for the apply's progress.

import { type Catalogue, type FeatureUse, type HostInfo, hostFacet, type PluginInfo, type Profile } from "@crow/console/api"
import { type Ctx, Loading, Missing, Page, pluginsIfAny, Section, useAction, usePeople } from "@crow/console/common"
import { atLeast } from "@crow/console/format"
import { useLoad } from "@crow/console/load"
import { fromValueMap } from "@crow/console/value"
import { type ActionItem, Actions, Callout, Empty, Icon, Menu, State, Table, type Tone } from "@crow/kit"
import { ApplyDialog, type FormSchema, featureDraft, featureForm } from "@crow/rookery/console"
import { useEffect, useState } from "react"
import { START_SESSION, type StartSession } from "../caps"
import { SignInDialog } from "./signin"

/** The feature whose config says which agent CLIs a host has. */
export const AGENTS_FEATURE = "parrot/agents"

/** An agent CLI the feature can install: one switch of its config. */
export interface Installable {
  /** The config key, which is also the id of the agent in Parrot. */
  key: string
  title: string
  help?: string
  /** Whether the feature installs it when the profile doesn't say. */
  default: boolean
}

/** The agent CLIs a feature's config form offers: its ungrouped switches. A grouped switch is an option, not an agent. */
export function installables(form: FormSchema | undefined): Installable[] {
  return (form?.fields ?? [])
    .filter((f) => f.kind === "boolean" && f.group === undefined)
    .map((f) => ({ key: f.key, title: f.title ?? f.key, help: f.help, default: f.default === true }))
}

/** The agents a profile installs: none while it doesn't use the feature. */
export function enabledIn(all: readonly Installable[], features: readonly FeatureUse[]): Set<string> {
  const use = features.find((u) => u.feature === AGENTS_FEATURE)
  if (!use) return new Set()
  const set = fromValueMap(use.config)
  return new Set(all.filter((a) => (typeof set[a.key] === "boolean" ? set[a.key] === true : a.default)).map((a) => a.key))
}

/**
 * The profile's features with the agents set: every switch explicit, so a later default of the plugin changes nothing
 * on this host. The feature is added after what it needs when the profile doesn't use it yet.
 */
export function withAgents(
  catalogue: Catalogue,
  features: readonly FeatureUse[],
  all: readonly Installable[],
  enabled: ReadonlySet<string>,
): FeatureUse[] {
  const draft = featureDraft(catalogue, features)
  if (!draft.has(AGENTS_FEATURE)) draft.add(AGENTS_FEATURE)
  const entry = draft.entries().find((e) => e.feature === AGENTS_FEATURE)!
  draft.setConfig(entry.key, {
    ...draft.config(entry.key),
    ...Object.fromEntries(all.map((a) => [a.key, enabled.has(a.key)])),
  })
  return draft.uses()
}

/** What Parrot's service says of one agent (the Provider it lists, as far as this page reads it). */
export interface AgentStatus {
  id: string
  label: string
  status: string
  version?: string
  detail?: string
  /** What a ready agent is signed in with, when the service says: an account or an API key. */
  credential?: string
  /** The principal who signed in to the account a ready agent runs on; only they run sessions on it. */
  owner?: string
  /** The ways to sign in, when the agent has more than one to pick from. */
  signInMethods?: { id: string; label: string; help?: string }[]
}

const STATUS: Record<string, { text: string; tone: Tone }> = {
  ready: { text: "Ready", tone: "ok" },
  signedOut: { text: "Signed out", tone: "warn" },
  missing: { text: "Missing", tone: "danger" },
  unsupported: { text: "Not supported", tone: "danger" },
  error: { text: "Error", tone: "danger" },
}

/** How a status reads; one the page doesn't know is an error, as Parrot's readers treat it. */
export const statusOf = (s: string) => STATUS[s] ?? STATUS.error!

/**
 * A host's Parrot service, if it has one: the facet of one of its features that has Parrot's Providers service. It is
 * found by what it offers, not by the name of the plugin that runs it, which a host may give another.
 */
export function parrotFacet(ctx: Ctx, host: string): string | undefined {
  const prefix = `${hostFacet(host)}.svc.`
  return ctx.api.rpc
    .facets()
    .find((f) => f.startsWith(prefix) && ctx.api.rpc.schema(f)?.services.some((s) => s.name === "Providers"))
}

/** What the host's Parrot service said of its agents. */
export interface Found {
  /** The service's facet. */
  facet: string
  /** Whether it signs agents in and out. */
  signIn: boolean
  list: AgentStatus[]
  error?: string
}

/** The agents the host's Parrot service lists; nothing when the host has no service or it can't be reached. */
async function statuses(ctx: Ctx, host: string): Promise<Found | undefined> {
  const facet = parrotFacet(ctx, host)
  if (!facet) return undefined
  // A service older than the sign-in methods has none of them, and the page then offers no sign-in.
  const methods = ctx.api.rpc.schema(facet)?.services.find((s) => s.name === "Providers")?.methods ?? []
  const signIn = ["signIn", "answerSignIn", "signOut"].every((m) => methods.some((x) => x.name === m))
  try {
    const all = (await ctx.api.rpc.call(facet, "Providers.list", null)) as {
      id: string
      label: string
      status: unknown
      version?: string
      detail?: string
      credential?: unknown
      owner?: string
      signInMethods?: { id: string; label: string; help?: string }[]
    }[]
    return {
      facet,
      signIn,
      list: all.map((p) => ({
        id: p.id,
        label: p.label,
        status: typeof p.status === "string" ? p.status : "error",
        version: p.version,
        detail: p.detail,
        credential: typeof p.credential === "string" ? p.credential : undefined,
        owner: p.owner || undefined,
        signInMethods: p.signInMethods?.length ? p.signInMethods : undefined,
      })),
    }
  } catch (e) {
    return { facet, signIn, list: [], error: describeError(e) }
  }
}

const describeError = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** One line of the page. */
export interface AgentRow {
  id: string
  title: string
  /** In the host's profile: an apply installs it. */
  enabled: boolean
  status?: AgentStatus
}

/**
 * The agents to list: those the profile installs, and those the service finds that are there (a CLI put on the host
 * some other way), but not the ones it lists as missing that nobody asked for.
 */
export function agentRows(all: readonly Installable[], enabled: ReadonlySet<string>, found: readonly AgentStatus[]): AgentRow[] {
  const rows: AgentRow[] = []
  for (const a of all) {
    const status = found.find((s) => s.id === a.key)
    if (enabled.has(a.key) || (status && status.status !== "missing"))
      rows.push({ id: a.key, title: a.title, enabled: enabled.has(a.key), status })
  }
  for (const s of found) if (!all.some((a) => a.key === s.id)) rows.push({ id: s.id, title: s.label, enabled: false, status: s })
  return rows
}

interface Loaded {
  profile: Profile
  catalogue: Catalogue
  plugins: PluginInfo[]
  host: HostInfo
}

/** What another module offers on the client's bus, now and as it comes and goes. */
function useCapability<T>(ctx: Ctx, key: string): T | undefined {
  const [value, setValue] = useState<T | undefined>(() => ctx.caps?.get<T>(key))
  // The value is a function: a state setter would call it, so it is wrapped.
  useEffect(() => ctx.caps?.on<T>(key, (v) => setValue(() => v)), [ctx.caps, key])
  return value
}

function AgentsList(p: {
  ctx: Ctx
  host: string
  data: Loaded
  found?: Found
  reloadFound: () => void
  reload: () => Promise<void>
}) {
  const { ctx, data } = p
  const act = useAction(ctx)
  const person = usePeople(ctx)
  const [applying, setApplying] = useState<number | undefined>()
  const [signingIn, setSigningIn] = useState<AgentRow | undefined>()
  const form = featureForm(data.catalogue, data.plugins, AGENTS_FEATURE)
  const all = installables(form)
  const feature = data.catalogue.features.find((f) => f.feature === AGENTS_FEATURE)
  const fits = !!feature && feature.types.includes(data.profile.type)
  const manage = atLeast(data.host.level, "manage")
  const enabled = enabledIn(all, data.profile.features)
  const rows = agentRows(all, enabled, p.found?.list ?? [])
  const addable = all.filter((a) => !enabled.has(a.key))

  const change = (next: Set<string>) =>
    act.run("Saving the profile", async () => {
      const draft = {
        type: data.profile.type,
        features: withAgents(data.catalogue, data.profile.features, all, next),
        settings: data.profile.settings,
      }
      const found = await ctx.api.profiles.check(draft, p.host)
      if (found.length) throw new Error(found.map((x) => x.message).join("; "))
      const saved = await ctx.api.profiles.put(p.host, data.profile.revision, draft)
      setApplying(saved.revision)
    })
  const add = (key: string) => change(new Set([...enabled, key]))
  const remove = async (a: AgentRow) => {
    const ok = await ctx.ui.confirm({
      title: `Remove ${a.title}?`,
      body: "It is uninstalled from the host once the profile is applied.",
      confirm: "Remove",
      danger: true,
    })
    if (ok) await change(new Set([...enabled].filter((k) => k !== a.id)))
  }
  const apply = () => setApplying(data.profile.revision)

  const signOut = async (r: AgentRow) => {
    const ok = await ctx.ui.confirm({
      title: `Sign ${r.title} out?`,
      body: "Everyone who uses this host loses it until it is signed in again.",
      confirm: "Sign out",
      danger: true,
    })
    if (ok && p.found)
      await act.run("Signing out", () => ctx.api.rpc.call(p.found!.facet, "Providers.signOut", r.id), `${r.title} is signed out`)
    p.reloadFound()
  }
  const signing = p.found?.signIn ?? false
  const startSession = useCapability<StartSession>(ctx, START_SESSION)
  const hex = hostFacet(p.host).slice("host.".length)

  const rowActions = (r: AgentRow): ActionItem[] => {
    const status = r.status?.status
    // Anyone who may use the host may start a session on it; changing the agents needs manage.
    const start: ActionItem[] =
      startSession && status === "ready"
        ? [{ label: "Start a session", icon: "play", primary: true, run: () => startSession({ host: hex, provider: r.id }) }]
        : []
    if (!manage) return start
    return [
      ...start,
      ...(signing && status === "signedOut"
        ? [{ label: "Sign in", icon: "log-in", primary: true, run: () => setSigningIn(r) }]
        : []),
      ...(r.enabled && status === "missing" ? [{ label: "Install", icon: "download", primary: true, run: apply }] : []),
      // An agent that can be signed in to in several ways may be signed in again another way while it is ready.
      ...(signing && status === "ready" && r.status?.signInMethods
        ? [{ label: "Sign in", icon: "log-in", run: () => setSigningIn(r) }]
        : []),
      ...(signing && status === "ready" ? [{ label: "Sign out", icon: "log-out", run: () => void signOut(r) }] : []),
      ...(r.enabled ? [{ label: "Remove", icon: "trash", danger: true, run: () => void remove(r) }] : []),
    ]
  }
  const addMenu =
    manage && fits && addable.length ? (
      <Menu
        items={addable.map((a) => ({ label: a.title, run: () => void add(a.key) }))}
        label="Add an agent"
        className="sp-btn sp-btn--sm sp-btn--primary"
        align="end"
      >
        <Icon name="plus" size="sm" />
        <span>Add an agent</span>
      </Menu>
    ) : null

  return (
    <>
      <Section title="Agents" end={addMenu}>
        {!fits && feature ? <Callout tone="info">A {data.profile.type} host takes no agent CLIs.</Callout> : null}
        {!feature ? <Callout tone="info">The Parrot plugin's agent CLIs are not installed on this hub.</Callout> : null}
        {p.found?.error ? (
          <Callout tone="warn" title="Parrot's status could not be read">
            {p.found.error}
          </Callout>
        ) : null}
        <Table
          label="Agents"
          rows={rows}
          rowKey={(r) => r.id}
          empty={<Empty icon="bot" title="No agents" />}
          columns={[
            {
              key: "agent",
              title: "Agent",
              render: (r) => (
                <span>
                  {r.title}
                  {r.status?.detail && r.status.status !== "ready" ? (
                    <span className="sp-muted pa-agent-detail">{r.status.detail}</span>
                  ) : null}
                </span>
              ),
            },
            {
              key: "status",
              title: "Status",
              render: (r) =>
                r.status ? (
                  <span className="pa-inline pa-inline--tight">
                    <State tone={statusOf(r.status.status).tone}>{statusOf(r.status.status).text}</State>
                    {r.status.status === "ready" && r.status.credential === "apiKey" ? (
                      <span className="sp-muted">API key</span>
                    ) : null}
                    {r.status.status === "ready" && r.status.owner ? (
                      <span className="sp-muted" data-tip="Only they run sessions on this account">
                        Account of {person(r.status.owner)}
                      </span>
                    ) : null}
                  </span>
                ) : (
                  <State tone="neutral">{p.found ? "Not reported" : "Installs on apply"}</State>
                ),
            },
            { key: "version", title: "Version", render: (r) => r.status?.version ?? "" },
            {
              key: "actions",
              title: "",
              width: "56px",
              align: "end",
              render: (r) => {
                const items = rowActions(r)
                return items.length ? <Actions label={`${r.title} actions`} max={1} items={items} /> : null
              },
            },
          ]}
        />
      </Section>
      {signingIn && p.found ? (
        <SignInDialog
          ctx={ctx}
          facet={p.found.facet}
          provider={signingIn.id}
          label={signingIn.title}
          methods={signingIn.status?.signInMethods}
          owner={signingIn.status?.owner}
          onDone={p.reloadFound}
          onClose={() => setSigningIn(undefined)}
        />
      ) : null}
      {applying !== undefined ? (
        <ApplyDialog
          ctx={ctx}
          host={p.host}
          revision={applying}
          again={false}
          now
          onDone={p.reloadFound}
          onClose={() => {
            setApplying(undefined)
            void p.reload()
            p.reloadFound()
          }}
        />
      ) : null}
    </>
  )
}

export function agentsView(ctx: Ctx) {
  function HostAgentsInner(p: { target: { id: string } }) {
    const id = p.target.id
    const data = useLoad(async (): Promise<Loaded> => {
      const [profile, catalogue, plugins, host] = await Promise.all([
        ctx.api.profiles.get(id),
        ctx.api.profiles.catalogue(),
        pluginsIfAny(ctx.api),
        ctx.api.hosts.get(id),
      ])
      return { profile, catalogue, plugins, host }
    }, [id])
    const found = useLoad(() => statuses(ctx, id), [id])
    return (
      <Page label="Host agents">
        <Loading data={data} what="the agents">
          {(d) => (
            <AgentsList
              ctx={ctx}
              host={id}
              data={d}
              found={found.value() ?? undefined}
              reloadFound={() => void found.reload()}
              reload={data.reload}
            />
          )}
        </Loading>
      </Page>
    )
  }
  return function HostAgents(p: { target: { id: string } }) {
    if (!ctx.api.has("rookery.profiles")) return <Missing api={ctx.api} facet="rookery.profiles" what="Profiles" />
    return <HostAgentsInner target={p.target} />
  }
}
