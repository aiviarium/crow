// The repositories the console follows: each space's, a repository's provider and what it can do, its change requests,
// the statuses and actions on its targets, and its timeline, kept by one Timeline.watchEvents that starts again where
// it left off. A run of an action is shown pending until the timeline says the plugin answered.

import type {
  Ability,
  ChangeRequest,
  Invocation,
  RepoInfo,
  Repository,
  SourceAction,
  SourceEvent,
  SourceStatus,
  SourceTarget,
  SpaceSource,
} from "@crow/console/api"
import type { Call } from "@crow/console/rpc"
import { describe } from "@crow/console/rpc"
import { StoreHub } from "@crow/kit"
import type { Ctx } from "../ctx"
import { actionApplies, hexOf, runOf, targetKey } from "./vcs"

/** How long a watch that ended waits before it starts again, in ms. */
export const SOURCES_RETRY_MS = 3000
/** How long changes to what is shown wait for each other before it is read again, in ms. */
export const SOURCES_SETTLE_MS = 120
/** How many events of a timeline are kept. */
export const TIMELINE_KEPT = 500

/** A repository as the console holds it: what Rookery records, and what its provider says it is. */
export interface RepoState {
  repository?: Repository
  info?: RepoInfo
  changes?: ChangeRequest[]
  /** Oldest first. */
  events: SourceEvent[]
  loading: boolean
  error?: string
  /** Counts up whenever what the provider holds may have changed, for views that read it to read it again. */
  rev: number
  /** Why its provider could not be reached; the repository itself is known. */
  providerError?: string
}

interface Follow {
  count: number
  call?: Call
  retry?: ReturnType<typeof setTimeout>
  after: number
  live: boolean
}

/** A run of an action this console asked for, and what became of it. */
export interface Run extends Invocation {
  /** The action's label, for the toast and the list. */
  label: string
}

/** A space's list of sources, in the space's order. */
export interface SpaceSources {
  list: SpaceSource[]
  loading: boolean
  error?: string
}

export function sourcesStore(ctx: Ctx, o: { retryMs?: number; settleMs?: number } = {}) {
  const hub = new StoreHub()
  const listeners = new Set<() => void>()
  const repos = new Map<string, RepoState>()
  const spaces = new Map<string, SpaceSources>()
  const follows = new Map<string, Follow>()
  const statuses = new Map<string, SourceStatus[]>()
  const actions = new Map<string, SourceAction[]>()
  const known = new Map<string, ChangeRequest>()
  const runs = new Map<string, Run>()
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const has = () => ctx.api.has("magpie.sources")
  let stopped = false
  const changed = () => {
    hub.notify()
    for (const f of listeners) f()
  }

  const state = (id: string): RepoState => {
    let r = repos.get(id)
    if (!r) {
      r = { events: [], loading: false, rev: 0 }
      repos.set(id, r)
    }
    return r
  }

  /** Does something once after what it follows has settled: a burst of events is one read. */
  const settle = (key: string, f: () => void) => {
    clearTimeout(timers.get(key))
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key)
        if (!stopped) f()
      }, o.settleMs ?? SOURCES_SETTLE_MS),
    )
  }

  // ---------- repositories ----------

  const takeRepository = (r: Repository) => {
    state(r.id).repository = r
  }

  /** Reads a space's sources in its order, and the repositories among them that the person may reach. */
  async function loadSpace(id: string) {
    const was = spaces.get(id)
    spaces.set(id, { list: was?.list ?? [], loading: !was })
    changed()
    try {
      const list = await ctx.api.sources.spaceSources(id)
      const known = new Set(repos.keys())
      await Promise.all(
        list
          .filter((x) => x.kind === "repository" && x.visible && x.repository && !known.has(x.repository))
          .map((x) =>
            ctx.api.sources
              .repository(x.repository as string)
              .then(takeRepository)
              .catch(() => {}),
          ),
      )
      spaces.set(id, { list, loading: false })
    } catch (e) {
      spaces.set(id, { list: was?.list ?? [], loading: false, error: describe(e) })
    }
    changed()
  }

  const ensureSpace = (id: string) => {
    if (has() && !spaces.has(id)) void loadSpace(id)
  }

  /** Reads a repository and what its provider says about it. */
  async function loadRepo(id: string) {
    const r = state(id)
    r.loading = !r.repository
    changed()
    try {
      r.repository = await ctx.api.sources.repository(id)
      r.error = undefined
    } catch (e) {
      r.error = describe(e)
      r.loading = false
      changed()
      return
    }
    await loadInfo(id)
    r.loading = false
    changed()
  }

  async function loadInfo(id: string) {
    const r = state(id)
    if (!r.repository) return
    try {
      r.info = await ctx.api.vcs(r.repository.provider, r.repository.locator).info()
      r.providerError = undefined
    } catch (e) {
      r.providerError = describe(e)
    }
    changed()
  }

  /** Tells the views of a repository that its provider's state changed: they read it again. */
  async function refresh(id: string) {
    state(id).rev++
    changed()
    await Promise.all([loadInfo(id), loadChanges(id)])
  }

  const ensureRepo = (id: string) => {
    if (!has()) return
    const r = repos.get(id)
    if (!r || (!r.repository && !r.loading && !r.error)) void loadRepo(id)
    else if (r.repository && !r.info && !r.providerError) void loadInfo(id)
  }

  /** The repository's provider, as calls on it; undefined until the repository is known. */
  const provider = (id: string) => {
    const r = repos.get(id)?.repository
    return r ? ctx.api.vcs(r.provider, r.locator) : undefined
  }

  // ---------- change requests ----------

  const takeChange = (c: ChangeRequest) => {
    known.set(c.id, c)
    const r = state(c.repository)
    if (r.changes) {
      const at = r.changes.findIndex((x) => x.id === c.id)
      r.changes = at < 0 ? [c, ...r.changes] : r.changes.map((x) => (x.id === c.id ? c : x))
    }
    changed()
  }

  async function loadChanges(id: string) {
    try {
      const list = await ctx.api.sources.changes(id)
      state(id).changes = list
      for (const c of list) known.set(c.id, c)
    } catch (e) {
      state(id).error = describe(e)
    }
    changed()
  }

  async function loadChange(id: string) {
    try {
      takeChange(await ctx.api.sources.change(id))
    } catch (e) {
      ctx.ui.toast({ title: "Couldn't read the change request", description: describe(e), tone: "danger" })
    }
  }

  // ---------- statuses and actions ----------

  async function loadStatuses(t: SourceTarget) {
    try {
      statuses.set(targetKey(t), await ctx.api.sources.statuses(t))
    } catch {
      statuses.set(targetKey(t), statuses.get(targetKey(t)) ?? [])
    }
    changed()
  }

  const ensureStatuses = (t: SourceTarget) => {
    if (has() && !statuses.has(targetKey(t))) {
      statuses.set(targetKey(t), [])
      void loadStatuses(t)
    }
  }

  async function loadActions(t: SourceTarget) {
    try {
      actions.set(targetKey(t), await ctx.api.sources.actions(t))
    } catch {
      actions.set(targetKey(t), actions.get(targetKey(t)) ?? [])
    }
    changed()
  }

  const ensureActions = (t: SourceTarget) => {
    if (has() && !actions.has(targetKey(t))) {
      actions.set(targetKey(t), [])
      void loadActions(t)
    }
  }

  /** The actions offered on a target that its provider's abilities allow. */
  const actionsOn = (t: SourceTarget, category?: ChangeRequest["category"]): SourceAction[] => {
    const abilities: Ability[] = repos.get(t.repository)?.info?.abilities ?? []
    return (actions.get(targetKey(t)) ?? []).filter((a) => actionApplies(a, t, { abilities, category }))
  }

  // ---------- the timeline ----------

  /** Marks a run of this console's as answered, with what its plugin said, which the run itself holds. */
  const settleRun = async (mine: Run, ok: boolean, at: Date) => {
    const said = await ctx.api.sources.run(mine.id).catch(() => undefined)
    const message = said?.message
    runs.set(mine.id, {
      ...mine,
      state: said?.state ?? (ok ? "succeeded" : "failed"),
      ...(message ? { message } : {}),
      resolvedAt: said?.resolvedAt ?? at,
    })
    ctx.ui.toast({
      title: `${mine.label} ${ok ? "done" : "failed"}`,
      ...(message ? { description: message } : {}),
      tone: ok ? "ok" : "danger",
    })
    changed()
  }

  const apply = (id: string, ev: SourceEvent) => {
    const r = state(id)
    if (r.events.some((e) => e.seq === ev.seq)) return
    r.events = [...r.events, ev].slice(-TIMELINE_KEPT)
    const f = follows.get(id)
    if (f) f.after = Math.max(f.after, ev.seq)
    if (ev.kind.startsWith("magpie.change")) {
      settle(`changes:${id}`, () => void loadChanges(id))
      if (ev.target.change) {
        const c = ev.target.change
        settle(`change:${c}`, () => void loadChange(c))
        settle(`status:${targetKey(ev.target)}`, () => void loadStatuses(ev.target))
      }
    } else if (ev.kind === "magpie.status") {
      if (statuses.has(targetKey(ev.target))) settle(`status:${targetKey(ev.target)}`, () => void loadStatuses(ev.target))
    } else if (ev.kind === "magpie.action.resolved") {
      const run = runOf(ev)
      const mine = run && runs.get(run.id)
      if (mine && mine.state === "pending") void settleRun(mine, run.state === "succeeded", ev.at)
    }
    changed()
  }

  const watch = async (id: string) => {
    const f = follows.get(id)
    if (!f || f.call || stopped || !has()) return
    const c = ctx.api.sources.watchEvents({ repository: id, after: f.after })
    f.call = c
    try {
      for await (const ev of c as AsyncIterable<SourceEvent>) apply(id, ev)
    } catch {
      // It starts again below, from the last event seen.
    }
    if (f.call !== c) return
    f.call = undefined
    if (!stopped && f.count > 0) f.retry = setTimeout(() => void watch(id), o.retryMs ?? SOURCES_RETRY_MS)
  }

  /** Follows a repository's timeline while a view shows it; the result stops following. */
  const follow = (id: string): (() => void) => {
    let f = follows.get(id)
    if (!f) {
      f = { count: 0, after: 0, live: false }
      follows.set(id, f)
    }
    f.count++
    if (f.count === 1) void watch(id)
    let done = false
    return () => {
      if (done) return
      done = true
      const g = follows.get(id)
      if (!g || --g.count > 0) return
      clearTimeout(g.retry)
      g.call?.cancel()
      g.call = undefined
    }
  }

  // ---------- running an action ----------

  /** Runs an action on a target; the run is pending until its plugin answers. */
  async function invoke(a: SourceAction, t: SourceTarget, input: Record<string, unknown>): Promise<Run> {
    const inv = await ctx.api.sources.invoke(a.namespace, a.id, t, input)
    const run: Run = { ...inv, id: hexOf(inv.id), label: a.label }
    runs.set(run.id, run)
    changed()
    return run
  }

  // The watches start again when the connection comes back.
  const off = ctx.api.rpc.onChange(() => {
    for (const [id, f] of follows) if (f.count > 0) void watch(id)
    for (const id of repos.keys()) void loadInfo(id)
  })

  return {
    has,
    hub,
    ensureSpace,
    loadSpace,
    ensureRepo,
    loadRepo,
    loadInfo,
    refresh,
    provider,
    repoState: (id: string) => repos.get(id),
    /** A space's sources, in the space's order. */
    sources: (space: string): SpaceSource[] => spaces.get(space)?.list ?? [],
    spaceState: (space: string) => spaces.get(space),
    /** A repository of a space's source, when the person may reach it. */
    repositoryOf: (s: SpaceSource): Repository | undefined => (s.repository ? repos.get(s.repository)?.repository : undefined),
    /** Puts a source where the space's order has it, shown at once and then read back. */
    async moveSource(space: string, id: string, position: number) {
      const cur = spaces.get(space)
      if (cur) {
        const from = cur.list.findIndex((x) => x.id === id)
        if (from >= 0) {
          const list = [...cur.list]
          const [item] = list.splice(from, 1)
          list.splice(position, 0, item as SpaceSource)
          spaces.set(space, { ...cur, list })
          changed()
        }
      }
      try {
        await ctx.api.sources.updateSource({ id, position })
      } finally {
        await loadSpace(space)
      }
    },
    takeRepository: (r: Repository) => {
      takeRepository(r)
      changed()
    },
    forgetRepository: (id: string) => {
      repos.delete(id)
      for (const s of spaces.values()) s.list = s.list.filter((x) => x.repository !== id)
      changed()
    },
    loadChanges,
    loadChange,
    takeChange,
    change: (id: string) => known.get(id),
    statuses: (t: SourceTarget) => statuses.get(targetKey(t)) ?? [],
    ensureStatuses,
    loadStatuses,
    actionsOn,
    ensureActions,
    follow,
    events: (id: string) => repos.get(id)?.events ?? [],
    invoke,
    /** The runs this console asked for, newest first. */
    runs: (): Run[] => [...runs.values()].sort((a, b) => +b.at - +a.at),
    onChange(f: () => void) {
      listeners.add(f)
      return () => listeners.delete(f)
    },
    stop() {
      stopped = true
      off()
      for (const t of timers.values()) clearTimeout(t)
      for (const f of follows.values()) {
        clearTimeout(f.retry)
        f.call?.cancel()
        f.call = undefined
      }
    },
  }
}

export type SourcesStore = ReturnType<typeof sourcesStore>
