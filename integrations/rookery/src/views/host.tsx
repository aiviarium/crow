// A host's views. All but the overview talk to the host's own facet, host.<id>, through the hub, not through Rookery.

import type { Column, Filter, Item, MenuItem, Ref } from "@crow/kit"
import {
  Badge,
  Callout,
  cell,
  Dialog,
  Empty,
  Form,
  LogViewer,
  Props,
  Rows,
  Stat,
  State,
  StoreHub,
  useCell,
  useNav,
} from "@crow/kit"
import { type ComponentType, type ReactNode, useCallback, useEffect, useMemo, useSyncExternalStore } from "react"
import type { GrantList, HostInfo, JournalEntry, Level, Session, SystemUnit, TerminalsStatus, UnitVerb } from "../api"
import {
  actionBlocked,
  ago,
  atLeast,
  bytes,
  duration,
  parsePrincipal,
  priorityLevel,
  priorityName,
  unitTone,
  when,
} from "../format"
import { useLoad } from "../load"
import { describe } from "../rpc"
import { type Ctx, createAction, kinds, Loading, Page, peopleOf, refreshCollections, Section, usePeople } from "./common"
import { filesViews } from "./files"
import { HostRecord } from "./hosts"
import { type MethodInfo, methodsOf, RunMethod } from "./methods"
import { hostSessions, labelsOf, StartAgent, sessionActions, sessionState, sessionTitle } from "./session"
import { SettingsPage } from "./settings"

type Target = { target: Ref }

/** The host a view draws, and whether its rookeryd is reachable through the hub. */
function useHost(ctx: Ctx, id: string) {
  const host = useLoad(() => ctx.api.hosts.get(id), [id])
  const h = useMemo(() => ctx.api.host(id), [ctx, id])
  const subscribe = useCallback((cb: () => void) => ctx.api.rpc.onChange(cb), [ctx])
  const reachable = useSyncExternalStore(subscribe, () => h.reachable())
  return { host, reachable, h }
}

function Offline(p: { host?: HostInfo }) {
  return (
    <Empty icon="nodes" title="The host is not connected">
      {p.host?.state !== "pending" && p.host?.lastSeenAt ? `Last seen ${ago(p.host.lastSeenAt)}` : undefined}
    </Empty>
  )
}

/** Draws children only while the host's facet is there. */
function WhenReachable(p: { ctx: Ctx; id: string; children: () => ReactNode }) {
  const { host, reachable } = useHost(p.ctx, p.id)
  return reachable ? p.children() : <Offline host={host.value()} />
}

/** What a collection or page of a host keeps of each host: loaded on demand, the last value kept while it loads again. */
function perHost<T>(fetch: (id: string) => Promise<T>) {
  const hub = new StoreHub()
  const m = new Map<string, { value?: T; error?: string; loading: boolean; seq: number }>()
  return {
    value: (id: string) => m.get(id)?.value,
    error: (id: string) => m.get(id)?.error,
    /** Whether the first load is on its way. */
    loading: (id: string) => {
      const e = m.get(id)
      return !e || (e.loading && e.value === undefined && e.error === undefined)
    },
    async reload(id: string) {
      const was = m.get(id)
      const seq = (was?.seq ?? 0) + 1
      m.set(id, { ...was, loading: true, seq })
      hub.notify()
      try {
        const value = await fetch(id)
        if (m.get(id)?.seq === seq) m.set(id, { value, loading: false, seq })
      } catch (e) {
        if (m.get(id)?.seq === seq) m.set(id, { value: was?.value, error: describe(e), loading: false, seq })
      }
      hub.notify()
    },
    subscribe: hub.subscribe,
    version: hub.version,
  }
}

type Sub = { subscribe: (f: () => void) => () => void }

/**
 * Drawn in a host collection's layer: tells the collections it is the layer of, for this host, when what they list
 * changed (its stores, or whether the host is reachable).
 */
function useFeed(ctx: Ctx, layer: ComponentType<{ target?: Ref }>, target: Ref | undefined, stores: readonly Sub[]) {
  const host = target?.id ?? ""
  // biome-ignore lint/correctness/useExhaustiveDependencies: the feed is per host; the rest stays the same for it.
  useEffect(() => {
    const poke = () => refreshCollections(ctx, layer, target)
    const offs = [...stores.map((x) => x.subscribe(poke)), ctx.api.rpc.onChange(poke)]
    poke()
    return () => {
      for (const off of offs) off()
    }
  }, [host])
  return host
}

export function hostViews(ctx: Ctx, places: { hosts: string }) {
  const k = kinds(ctx.ns)
  const sessionsId = `${ctx.ns}.host.sessions`
  const sessionRef = (host: string, s: Session): Ref => ({ kind: k.session, id: s.id, label: sessionTitle(s), params: { host } })
  const openSession = (host: string, s: Session, as: "push" | "side" = "push") =>
    ctx.ui.nav.open(sessionRef(host, s), { from: sessionsId, as })

  const files = filesViews(ctx, { useHost, WhenReachable, places })

  // What the host collections share: the host's record (its level, when it was last seen) and whether it is reachable.
  const info = perHost((id) => ctx.api.hosts.get(id))
  const reachable = (id: string) => ctx.api.host(id).reachable()
  const manage = (id: string) => atLeast(info.value(id)?.level, "manage")
  const offline = (id: string) => {
    const h = info.value(id)
    return {
      title: "The host is not connected",
      ...(h?.state !== "pending" && h?.lastSeenAt ? { detail: `Last seen ${ago(h.lastSeenAt)}` } : {}),
    }
  }
  const field = (it: Item, key: string) => String(it.fields?.[key] ?? "")

  function HostOverview(p: Target) {
    const id = p.target.id
    const { host, reachable, h } = useHost(ctx, id)
    const page = useLoad(() => (ctx.api.has("rookery.console") ? ctx.api.console.hostPage(id) : Promise.resolve(undefined)), [id])
    const status = useLoad(() => (reachable ? h.status() : Promise.resolve(undefined)), [id, reachable])
    const stats = useLoad(() => (reachable ? h.stats() : Promise.resolve(undefined)), [id, reachable])
    const st = stats.value()
    const sys = status.value()
    return (
      <Page label="Host overview">
        <Loading data={host} what="the host">
          {(x) => (
            <HostRecord ctx={ctx} host={x} onChanged={() => void host.reload()} onRemoved={() => ctx.ui.nav.go(places.hosts)} />
          )}
        </Loading>
        {reachable ? (
          <>
            {st ? (
              <div className="sp-stats">
                <Stat label="Load" value={st.load.map((l) => l.toFixed(2)).join(" ")} hint={`${st.cpus} CPUs`} />
                <Stat label="CPU" value={`${Math.round(st.cpu * 100)}%`} />
                <Stat label="Memory" value={bytes(st.memory.used)} hint={`of ${bytes(st.memory.total)}`} />
                <Stat label="Units failed" value={String(st.units.failed)} tone={st.units.failed > 0 ? "danger" : "ok"} />
                <Stat label="Up" value={duration(st.uptimeMs)} />
              </div>
            ) : null}
            {sys ? (
              <Section title="System">
                <Props
                  items={[
                    { label: "Hostname", value: sys.hostname, mono: true },
                    { label: "System", value: `${sys.os.name} ${sys.os.version} (${sys.os.arch})` },
                    { label: "Kernel", value: sys.os.kernel, mono: true },
                    { label: "rookeryd", value: sys.version },
                    { label: "Booted", value: when(sys.bootedAt) },
                    { label: "Sessions running", value: String(sys.sessions) },
                    { label: "Features", value: sys.features.join(", ") || "none" },
                    { label: "File roots", value: sys.roots.map((r) => r.path).join(", ") || "none", mono: true },
                  ]}
                />
              </Section>
            ) : null}
            {st?.filesystems.length ? (
              <Section title="Disks">
                <Props
                  items={st.filesystems.map((f) => ({
                    label: f.mount,
                    value: `${bytes(f.used)} of ${bytes(f.total)} (${f.fstype})`,
                  }))}
                />
              </Section>
            ) : null}
          </>
        ) : (
          <Offline host={host.value()} />
        )}
        {page.value()?.jobs.length ? (
          <Section title="Jobs on this host">
            <Rows
              items={page.value()!.jobs.map((j) => ({
                id: j.id,
                label: j.kind,
                end: <Badge tone="info">running</Badge>,
                onOpen: () => ctx.ui.nav.open({ kind: k.job, id: j.id, label: j.kind }),
              }))}
            />
          </Section>
        ) : null}
      </Page>
    )
  }

  // ---- Sessions: the host's terminals and processes, live, as a collection of the host.

  const sessions = hostSessions(ctx.api)
  const terminals = perHost<TerminalsStatus | undefined>((id) =>
    ctx.api
      .host(id)
      .terminals.status()
      .catch(() => undefined),
  )
  const sessionAct = createAction(ctx)
  const startingAgent = cell<string | undefined>(undefined)
  const warned = new Set<string>()
  const openTerminal = (host: string, root: boolean) =>
    sessionAct.run("Opening a terminal", async () => {
      const h = ctx.api.host(host)
      const size = { cols: 120, rows: 32 }
      const s = root ? await h.openAs({ account: "root", size, title: "root" }) : await h.open({ kind: "terminal", size })
      openSession(host, s)
    })
  const sessionItem = (host: string, s: Session): Item => {
    const st = sessionState(s)
    return {
      id: s.id,
      label: sessionTitle(s),
      icon: s.kind === "process" ? "activity" : "terminal",
      meta: st.word,
      ...(st.tone === "warn" || st.tone === "danger" ? { status: { tone: st.tone, label: st.word } } : {}),
      ref: sessionRef(host, s),
      menu: sessionActions(ctx, ctx.api.host(host), s, sessionAct, {
        open: () => openSession(host, s),
        openBeside: () => openSession(host, s, "side"),
      }),
      fields: {
        state: st.word,
        tone: st.tone,
        root: s.account === "root",
        labels: labelsOf(s).join("\n"),
        started: +new Date(s.startedAt),
        startedAgo: ago(s.startedAt),
      },
    }
  }
  function SessionsLayer(p: { target?: Ref }) {
    const host = p.target?.id ?? ""
    const at = useCell(startingAgent)
    useFeed(ctx, SessionsLayer, p.target, [sessions, terminals, info])
    useEffect(() => {
      if (!host) return
      void info.reload(host)
      if (reachable(host))
        void terminals.reload(host).then(() => {
          // What is wrong with the terminal core is said once a visit of the console.
          const st = terminals.value(host)
          if (!st || warned.has(host)) return
          warned.add(host)
          if (st.problem) ctx.ui.toast({ title: st.problem, tone: "warn" })
          if (st.missing.length)
            ctx.ui.toast({ title: `Terminal core ${st.version ?? ""} lacks ${st.missing.join(", ")}`, tone: "warn" })
        })
      return sessions.watch(host)
    }, [host])
    return host ? (
      <StartAgent
        ctx={ctx}
        host={host}
        open={at === host}
        onClose={() => startingAgent.set(undefined)}
        started={(s) => openSession(host, s)}
      />
    ) : null
  }
  const sessionColumns: Column<Item>[] = [
    {
      key: "title",
      title: "Terminal",
      value: (it) => it.label,
      render: (it) => (
        <span className="rk-row rk-row--tight">
          <span>{it.label}</span>
          {it.fields?.root ? <Badge tone="warn">root</Badge> : null}
          {field(it, "labels")
            .split("\n")
            .filter(Boolean)
            .map((l) => (
              <Badge key={l}>{l}</Badge>
            ))}
        </span>
      ),
    },
    {
      key: "state",
      title: "State",
      sortValue: (it) => field(it, "state"),
      render: (it) => <State tone={field(it, "tone") as never}>{field(it, "state")}</State>,
    },
    { key: "started", title: "Started", value: (it) => field(it, "startedAgo"), sortValue: (it) => it.fields?.started },
  ]
  const HostSessions = {
    noun: "terminal",
    search: { placeholder: "Find a terminal" },
    items: (_q: unknown, t?: Ref): Item[] => (t ? (sessions.list(t.id) ?? []).map((s) => sessionItem(t.id, s)) : []),
    columns: sessionColumns,
    filters: [{ kind: "facet", id: "state", label: "State", field: "state" }] as Filter[],
    ops: { create: (t?: Ref) => void (t && openTerminal(t.id, false)) },
    actions: (t?: Ref): MenuItem[] =>
      t
        ? [
            ...(terminals.value(t.id)?.available
              ? [{ label: "Start an agent", icon: "bot", primary: true, run: () => startingAgent.set(t.id) }]
              : []),
            ...(manage(t.id) ? [{ label: "Root terminal", icon: "shield", run: () => void openTerminal(t.id, true) }] : []),
          ]
        : [],
    layer: SessionsLayer,
    loading: (t?: Ref) => {
      const h = t?.id
      return !h || (reachable(h) && !sessions.list(h) && !sessions.error(h))
    },
    error: (t?: Ref) => {
      const h = t?.id
      if (!h) return undefined
      if (!reachable(h)) return offline(h)
      const e = sessions.error(h)
      return e && !sessions.list(h) ? { title: "Could not list the terminals", detail: e } : undefined
    },
  }

  // ---- Actions: the host's own operations and its features' methods, as a collection of the host.

  // The host's own operations, typed methods of rookery.host@1. A feature's actions come with its facet.
  type Builtin = {
    name: string
    label: string
    level: Level
    confirm?: string
    run: (h: ReturnType<typeof ctx.api.host>) => Promise<Session | undefined>
  }
  const builtins: Builtin[] = [
    {
      name: "update",
      label: "Update the system",
      level: "manage",
      run: (h) => h.update(),
    },
    {
      name: "reboot",
      label: "Reboot",
      level: "manage",
      confirm: "Reboot the host? Its sessions end.",
      run: async (h) => {
        await h.power("reboot", false)
        return undefined
      },
    },
  ]

  function RunAction(p: { host: string; action: Builtin; onClose: () => void }) {
    const run = async () => {
      const s = await p.action.run(ctx.api.host(p.host))
      p.onClose()
      if (s) openSession(p.host, s)
    }
    return (
      <Dialog open onClose={p.onClose} title={p.action.label}>
        {p.action.confirm ? <Callout tone="warn">{p.action.confirm}</Callout> : null}
        <Form fields={[]} value={{}} submit="Run" onSubmit={run} />
      </Dialog>
    )
  }

  type Running = { host: string; builtin: Builtin } | { host: string; facet: string; method: MethodInfo; all: MethodInfo[] }
  const running = cell<Running | undefined>(undefined)
  /** Runs an action, or says why it can't be. */
  const runIf = (blocked: string | undefined, r: Running) => () =>
    blocked ? void ctx.ui.toast({ title: blocked, tone: "warn" }) : running.set(r)
  const actionItems = (host: string): Item[] => {
    const level = info.value(host)?.level
    const own = builtins.map((a): Item => {
      const blocked = actionBlocked(a, level)
      const run = runIf(blocked, { host, builtin: a })
      return {
        id: `host:${a.name}`,
        label: a.label,
        icon: "zap",
        meta: "Host",
        open: run,
        menu: [{ label: "Run", icon: "play", disabled: !!blocked, run }],
        fields: { feature: "Host", method: `Host.${a.name}` },
      }
    })
    const features = reachable(host)
      ? ctx.api
          .host(host)
          .features()
          .flatMap((f) => {
            const schema = ctx.api.rpc.schema(f.facet)
            if (!schema) return []
            const all = methodsOf(schema)
            return all.map((m): Item => {
              const blocked = level && !atLeast(level, m.level) ? `needs ${m.level} on this host` : undefined
              const run = runIf(blocked, { host, facet: f.facet, method: m, all })
              return {
                id: `${f.facet}:${m.name}`,
                label: m.label,
                icon: "zap",
                meta: f.feature,
                open: run,
                menu: [{ label: "Run", icon: "play", disabled: !!blocked, run }],
                fields: { feature: f.feature, method: m.name },
              }
            })
          })
      : []
    return [...own, ...features]
  }
  function ActionsLayer(p: { target?: Ref }) {
    const host = p.target?.id ?? ""
    const r = useCell(running)
    useFeed(ctx, ActionsLayer, p.target, [info])
    useEffect(() => {
      if (host) void info.reload(host)
    }, [host])
    if (!r || r.host !== host) return null
    const close = () => running.set(undefined)
    return "builtin" in r ? (
      <RunAction host={host} action={r.builtin} onClose={close} />
    ) : (
      <RunMethod key={`${r.facet}:${r.method.name}`} ctx={ctx} facet={r.facet} method={r.method} all={r.all} onClose={close} />
    )
  }
  const HostActions = {
    noun: "action",
    search: { placeholder: "Find an action" },
    items: (_q: unknown, t?: Ref): Item[] => (t ? actionItems(t.id) : []),
    columns: [
      { key: "name", title: "Action", value: (it) => it.label },
      { key: "feature", title: "Feature", value: (it) => field(it, "feature") },
      {
        key: "method",
        title: "Method",
        sortValue: (it) => field(it, "method"),
        render: (it) => <span className="sp-mono">{field(it, "method")}</span>,
      },
    ] as Column<Item>[],
    filters: [{ kind: "facet", id: "feature", label: "Feature", field: "feature" }] as Filter[],
    layer: ActionsLayer,
    error: (t?: Ref) => {
      const h = t?.id
      return h && !reachable(h) ? offline(h) : undefined
    },
  }

  // ---- Units: systemd's units, failed first, as a collection of the host; a unit opens in the unit panel.

  /** A unit of a host, which the unit panel shows. */
  const unitRef = (host: string, name: string): Ref => ({
    kind: k.unit,
    id: `${host}:${name}`,
    label: name,
    params: { host, name },
  })
  const units = perHost((id) => ctx.api.host(id).units())
  const unitAct = createAction(ctx)
  const verb = (host: string, u: SystemUnit, v: UnitVerb) =>
    unitAct.run(
      `${v} ${u.name}`,
      async () => {
        await ctx.api.host(host).unitAct(u.name, v)
        await units.reload(host)
      },
      `${u.name}: ${v}`,
    )
  // A unit's detail and journal open in the unit panel beside the list.
  const showUnit = (host: string, name: string) => ctx.ui.nav.openPanel(`${ctx.ns}.unit`, unitRef(host, name))
  const unitItems = (host: string): Item[] =>
    [...(units.value(host) ?? [])]
      .sort((a, b) => Number(b.active === "failed") - Number(a.active === "failed") || a.name.localeCompare(b.name))
      .map((u) => ({
        id: u.name,
        label: u.name,
        icon: "list",
        meta: `${u.active} (${u.sub})`,
        ...(u.active === "failed" ? { status: { tone: "danger" as const, label: "failed" } } : {}),
        ref: unitRef(host, u.name),
        menu: [
          { label: "Details", icon: "info", run: () => showUnit(host, u.name) },
          ...(["start", "stop", "restart", "reload", "enable", "disable"] as UnitVerb[]).map((v) => ({
            label: v[0]!.toUpperCase() + v.slice(1),
            disabled: !manage(host),
            danger: v === "stop" || v === "disable",
            run: () => void verb(host, u, v),
          })),
        ],
        fields: {
          active: u.active,
          sub: u.sub,
          tone: unitTone(u),
          enabled: u.enabled ?? "",
          description: u.description,
        },
      }))
  function UnitsLayer(p: { target?: Ref }) {
    const host = p.target?.id ?? ""
    useFeed(ctx, UnitsLayer, p.target, [units, info])
    useEffect(() => {
      if (!host) return
      void info.reload(host)
      if (reachable(host)) void units.reload(host)
    }, [host])
    return null
  }
  const HostUnits = {
    noun: "unit",
    // A unit opens in the unit panel beside the host, so the units are a tool of the host, not a place in it.
    beside: `${ctx.ns}.unit`,
    search: { placeholder: "Find a unit" },
    items: (_q: unknown, t?: Ref): Item[] => (t ? unitItems(t.id) : []),
    columns: [
      { key: "name", title: "Unit", value: (it) => it.label },
      {
        key: "active",
        title: "State",
        sortValue: (it) => field(it, "active"),
        render: (it) => <State tone={field(it, "tone") as never}>{`${field(it, "active")} (${field(it, "sub")})`}</State>,
      },
      { key: "enabled", title: "At boot", value: (it) => field(it, "enabled") },
      { key: "description", title: "Description", value: (it) => field(it, "description") },
    ] as Column<Item>[],
    filters: [
      { kind: "facet", id: "active", label: "State", field: "active" },
      { kind: "facet", id: "enabled", label: "At boot", field: "enabled" },
    ] as Filter[],
    actions: (t?: Ref): MenuItem[] => (t ? [{ label: "Refresh", icon: "refresh", run: () => void units.reload(t.id) }] : []),
    layer: UnitsLayer,
    loading: (t?: Ref) => {
      const h = t?.id
      return !h || (reachable(h) && units.loading(h))
    },
    error: (t?: Ref) => {
      const h = t?.id
      if (!h) return undefined
      if (!reachable(h)) return offline(h)
      const e = units.error(h)
      return e ? { title: "Could not load the units", detail: e, retry: () => void units.reload(h) } : undefined
    },
  }

  /** What a panel shows: the target it is given, else the one the panel has drilled to. */
  const panelTarget = (p: { target?: Ref }) => {
    const t = p.target ?? ctx.ui.nav.panelTarget()
    return t?.params?.host ? t : undefined
  }

  /** The unit panel: a unit's state and its journal, beside the host's units. */
  function UnitPanel(p: { target?: Ref }) {
    useNav(ctx.ui.nav)
    const t = panelTarget(p)
    if (!t) return <Empty title="No unit" />
    return <UnitDetail key={`${t.params!.host}:${t.params!.name}`} host={t.params!.host!} name={t.params!.name!} />
  }

  function UnitDetail(p: { host: string; name: string }) {
    const { h } = useHost(ctx, p.host)
    const name = p.name
    const detail = useLoad(() => h.unit(name))
    const logs = useLoad(async () => (await h.logs({ unit: name, limit: 100 })).entries)
    const d = detail.value()
    return (
      <Section title={name}>
        {d ? (
          <Props
            items={["ActiveEnterTimestamp", "MainPID", "ExecMainStatus", "FragmentPath", "MemoryCurrent"]
              .filter((key) => d.properties[key])
              .map((key) => ({ label: key, value: d.properties[key]!, mono: true }))}
          />
        ) : null}
        <Journal entries={logs.value() ?? []} />
      </Section>
    )
  }

  function Journal(p: { entries: readonly JournalEntry[]; title?: string }) {
    return (
      <LogViewer
        title={p.title ?? "Journal"}
        entries={p.entries.map((e, id) => ({
          id,
          text: e.unit ? `${e.unit}: ${e.message}` : e.message,
          at: e.at,
          level: priorityLevel(e.priority),
        }))}
        timestamps
        follow={false}
        height="50vh"
        empty="No log lines."
      />
    )
  }

  // ---- Logs: the host's journal; which unit and how bad is the page's Filter action, its dialog in the layer.

  type LogFilter = { unit?: string; priority?: number }
  const logFilters = new Map<string, LogFilter>()
  const journal = perHost(async (id) => (await ctx.api.host(id).logs({ ...logFilters.get(id), limit: 300 })).entries)
  const filteringLogs = cell<string | undefined>(undefined)
  const filterText = (f: LogFilter | undefined) =>
    [f?.unit, f?.priority !== undefined ? `${priorityName(f.priority)} and worse` : undefined].filter(Boolean).join(", ")

  function HostLogsView(p: { id: string }) {
    const id = p.id
    const loaded = useMemo(
      () => ({
        value: () => journal.value(id),
        loading: () => journal.loading(id),
        error: () => journal.error(id),
        reload: () => journal.reload(id),
        set: () => {},
        subscribe: journal.subscribe,
        version: journal.version,
      }),
      [id],
    )
    useEffect(() => void journal.reload(id), [id])
    const f = filterText(logFilters.get(id))
    return (
      <Page label="Host logs">
        <Loading data={loaded} what="the journal">
          {(entries) => <Journal entries={entries} title={f ? `Journal: ${f}` : "Journal"} />}
        </Loading>
      </Page>
    )
  }
  function HostLogs(p: Target) {
    return (
      <WhenReachable ctx={ctx} id={p.target.id}>
        {() => <HostLogsView key={p.target.id} id={p.target.id} />}
      </WhenReachable>
    )
  }
  function LogsLayer(p: { target?: Ref }) {
    const at = useCell(filteringLogs)
    const host = p.target?.id ?? ""
    if (!host || at !== host) return null
    const f = logFilters.get(host) ?? {}
    const close = () => filteringLogs.set(undefined)
    return (
      <Dialog open onClose={close} title="Filter the journal">
        <Form
          fields={[
            { key: "unit", kind: "text", title: "Unit", placeholder: "all units", mono: true },
            {
              key: "priority",
              kind: "enum",
              title: "At least",
              options: [0, 1, 2, 3, 4, 5, 6, 7].map((n) => ({ value: String(n), label: priorityName(n) })),
            },
          ]}
          value={{ unit: f.unit ?? "", ...(f.priority !== undefined ? { priority: String(f.priority) } : {}) }}
          submit="Show"
          onSubmit={async (v) => {
            logFilters.set(host, {
              unit: String(v.unit ?? "") || undefined,
              priority: v.priority ? Number(v.priority) : undefined,
            })
            close()
            await journal.reload(host)
          }}
        />
      </Dialog>
    )
  }
  const hostLogs = {
    render: HostLogs,
    actions: (t?: Ref): MenuItem[] =>
      t
        ? [
            { label: "Filter", icon: "filter", primary: true, run: () => filteringLogs.set(t.id) },
            { label: "Refresh", icon: "refresh", run: () => void journal.reload(t.id) },
          ]
        : [],
    layer: LogsLayer,
  }

  // ---- Access: who may use the host, the grants on host://<id>, as a collection of the host.

  const resourceOf = (id: string) => `host://${id.replace(/-/g, "")}`
  const hasAccess = () => ctx.api.has("rookery.access")
  const grants = perHost<GrantList>((id) => ctx.api.access.grants(resourceOf(id)))
  const granting = cell<string | undefined>(undefined)
  const grantAct = createAction(ctx)
  const grantItems = (host: string): Item[] => {
    const gl = grants.value(host)
    if (!gl) return []
    const people = peopleOf(ctx)
    const resource = resourceOf(host)
    const revoke = async (principal: string, level: string) => {
      const ok = await ctx.ui.confirm({
        title: `Take ${level} away from ${people(principal)}?`,
        confirm: "Take away",
        danger: true,
      })
      if (ok)
        await grantAct.run("Taking the grant away", async () => {
          await ctx.api.access.revoke(resource, principal)
          await grants.reload(host)
        })
    }
    return [
      ...(gl.owner
        ? [
            {
              id: `owner:${gl.owner}`,
              label: people(gl.owner),
              icon: "user",
              meta: "owner",
              fields: { level: "owner", from: "here" },
            },
          ]
        : []),
      ...[...gl.grants, ...gl.inherited.map((g) => ({ ...g, inherited: true }))].map(
        (g: (typeof gl.grants)[number] & { inherited?: boolean }): Item => ({
          id: `${g.principal}@${g.resource}`,
          label: people(g.principal),
          icon: "user",
          meta: g.level,
          menu: [{ label: "Take away", danger: true, disabled: !!g.inherited, run: () => void revoke(g.principal, g.level) }],
          fields: {
            level: g.level,
            from: g.inherited ? `inherited from ${g.resource}` : "here",
            by: `${people(g.createdBy)}, ${ago(g.createdAt)}`,
          },
        }),
      ),
    ]
  }
  function AccessLayer(p: { target?: Ref }) {
    const host = p.target?.id ?? ""
    const at = useCell(granting)
    useFeed(ctx, AccessLayer, p.target, [grants])
    useEffect(() => {
      if (host && hasAccess()) void grants.reload(host)
    }, [host])
    // The people's names load once: the list is drawn again with them when they are in.
    usePeople(ctx)
    useEffect(() => refreshCollections(ctx, AccessLayer, p.target))
    if (!host) return null
    return (
      <Dialog open={at === host} onClose={() => granting.set(undefined)} title="Grant a level" description={resourceOf(host)}>
        <Form
          fields={[
            { key: "principal", kind: "text", title: "Who", required: true, mono: true },
            {
              key: "level",
              kind: "enum",
              title: "Level",
              required: true,
              segmented: true,
              options: [
                { value: "view", label: "View" },
                { value: "use", label: "Use" },
                { value: "manage", label: "Manage" },
              ],
            },
          ]}
          value={{ level: "use" }}
          submit="Grant"
          onSubmit={async (v) => {
            await ctx.api.access.grant(resourceOf(host), parsePrincipal(String(v.principal)), v.level as Level)
            granting.set(undefined)
            await grants.reload(host)
          }}
        />
      </Dialog>
    )
  }
  const HostAccess = {
    noun: "grant",
    search: { placeholder: "Find a person" },
    items: (_q: unknown, t?: Ref): Item[] => (t ? grantItems(t.id) : []),
    columns: [
      { key: "who", title: "Who", value: (it) => it.label },
      {
        key: "level",
        title: "Level",
        sortValue: (it) => field(it, "level"),
        render: (it) => <Badge tone={field(it, "level") === "manage" ? "warn" : "neutral"}>{field(it, "level")}</Badge>,
      },
      { key: "from", title: "From", value: (it) => field(it, "from") },
      { key: "by", title: "Granted by", value: (it) => field(it, "by") },
    ] as Column<Item>[],
    filters: [{ kind: "facet", id: "level", label: "Level", field: "level" }] as Filter[],
    actions: (t?: Ref): MenuItem[] =>
      t && hasAccess() ? [{ label: "Grant", icon: "plus", primary: true, run: () => granting.set(t.id) }] : [],
    layer: AccessLayer,
    loading: (t?: Ref) => {
      const h = t?.id
      return !h || (hasAccess() && grants.loading(h))
    },
    error: (t?: Ref) => {
      const h = t?.id
      if (!hasAccess()) return { title: "Grants are not available" }
      if (!h) return undefined
      const e = grants.error(h)
      return e ? { title: "Could not load the grants", detail: e, retry: () => void grants.reload(h) } : undefined
    },
  }

  /** The settings as they resolve on this machine, opened at its own level. */
  function HostSettings(p: Target) {
    return (
      <SettingsPage
        ctx={ctx}
        host={p.target.id.replace(/-/g, "")}
        hostName={p.target.label}
        initial="host"
        title={`Settings · ${p.target.label ?? "this machine"}`}
      />
    )
  }

  return {
    HostOverview,
    HostActions,
    HostSessions,
    ...files,
    HostUnits,
    UnitPanel,
    HostLogs: hostLogs,
    HostAccess,
    HostSettings,
    openSession,
  }
}
