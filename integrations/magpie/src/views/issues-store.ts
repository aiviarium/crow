// The issues the console follows: each space's, and the person's own, each kept by one Issues.watch that starts again
// when it ends or fails; with each space's workflow states, labels and cycles. A move shows at once and stays shown
// until the hub has taken it.

import type {
  Issue,
  IssueCycle,
  IssueEvent,
  IssueFilter,
  IssueLabel,
  IssuePriority,
  Space,
  StateCategory,
  WorkflowState,
} from "@crow/console/api"
import type { Call } from "@crow/console/rpc"
import { describe } from "@crow/console/rpc"
import { StoreHub } from "@crow/kit"
import type { Ctx } from "../ctx"

/** How long a watch that ended waits before it starts again, in ms. */
export const ISSUES_RETRY_MS = 3000

/** The priorities, most urgent first, as a list orders them; no priority last. */
export const PRIORITIES: readonly { value: IssuePriority; label: string; icon: string }[] = [
  { value: "urgent", label: "Urgent", icon: "triangle-alert" },
  { value: "high", label: "High", icon: "signal-high" },
  { value: "medium", label: "Medium", icon: "signal-medium" },
  { value: "low", label: "Low", icon: "signal-low" },
  { value: "none", label: "No priority", icon: "minus" },
]
export const priorityOf = (p: IssuePriority) => PRIORITIES.find((x) => x.value === p) ?? PRIORITIES[4]!

/** What each category of state means, in a workflow's order, with the icon and colour a state without its own takes. */
export const CATEGORIES: readonly { value: StateCategory; label: string; icon: string; color: string }[] = [
  { value: "backlog", label: "Backlog", icon: "circle-dashed", color: "var(--sp-text-4)" },
  { value: "unstarted", label: "Todo", icon: "circle", color: "var(--sp-text-3)" },
  { value: "started", label: "In progress", icon: "circle-dot", color: "var(--sp-warn)" },
  { value: "completed", label: "Done", icon: "circle-check", color: "var(--sp-accent-text)" },
  { value: "canceled", label: "Canceled", icon: "circle-x", color: "var(--sp-text-4)" },
]
export const categoryOf = (c: StateCategory) => CATEGORIES.find((x) => x.value === c) ?? CATEGORIES[1]!

/** A space's workflow and what its issues are tagged with. */
export interface SpaceIssues {
  space?: Space
  states?: WorkflowState[]
  labels?: IssueLabel[]
  cycles?: IssueCycle[]
  loading: boolean
  error?: string
}

/** Where a move puts an issue: a state, a priority or assignees, and its neighbours in the manual order. */
export interface IssueMove {
  state?: string
  priority?: IssuePriority
  assignees?: string[]
  after?: string
  before?: string
}

interface Follow {
  filter: Partial<IssueFilter>
  issues: Map<string, Issue>
  loaded: boolean
  error?: string
  call?: Call
  retry?: ReturnType<typeof setTimeout>
}

/** Issues in the manual order: by rank, compared byte by byte, as the hub sorts them. */
export const byRank = (a: Issue, b: Issue) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0)

/** `list` with the moves not taken yet applied: their fields at once, and each put between its new neighbours. */
export function withMoves(
  list: readonly Issue[],
  moves: ReadonlyMap<string, IssueMove>,
  stateCategory: (i: Issue, state: string) => StateCategory,
): Issue[] {
  if (!moves.size) return [...list]
  let out = list.map((i) => {
    const m = moves.get(i.id)
    if (!m) return i
    return {
      ...i,
      ...(m.state !== undefined ? { state: m.state, category: stateCategory(i, m.state) } : {}),
      ...(m.priority !== undefined ? { priority: m.priority } : {}),
      ...(m.assignees !== undefined ? { assignees: m.assignees } : {}),
    }
  })
  for (const [id, m] of moves) {
    if (!m.after && !m.before) continue
    const i = out.find((x) => x.id === id)
    if (!i) continue
    const rest = out.filter((x) => x.id !== id)
    const a = m.after ? rest.findIndex((x) => x.id === m.after) : -1
    const b = m.before ? rest.findIndex((x) => x.id === m.before) : -1
    if (a < 0 && b < 0) continue
    const at = a >= 0 ? a + 1 : b
    out = [...rest.slice(0, at), i, ...rest.slice(at)]
  }
  return out
}

export function issuesStore(ctx: Ctx, o: { retryMs?: number } = {}) {
  const hub = new StoreHub()
  const listeners = new Set<() => void>()
  const follows = new Map<string, Follow>()
  const spaces = new Map<string, SpaceIssues>()
  /** Every issue seen, by id: what an issue's page, its relations and sub-issues read. */
  const known = new Map<string, Issue>()
  const moves = new Map<string, IssueMove>()
  const has = () => ctx.api.has("magpie.issues")
  let stopped = false
  const changed = () => {
    hub.notify()
    for (const f of listeners) f()
  }

  /** An issue as the hub has it now: in every list that holds it. */
  const take = (i: Issue) => {
    known.set(i.id, i)
    for (const f of follows.values()) {
      if (f.issues.has(i.id) || f.filter.spaces?.includes(i.space)) f.issues.set(i.id, i)
    }
    changed()
  }

  const apply = (f: Follow, ev: IssueEvent) => {
    if (ev.variant === "snapshot") {
      f.issues = new Map(ev.value.issues.map((i) => [i.id, i]))
      for (const i of ev.value.issues) known.set(i.id, i)
      f.loaded = true
      f.error = undefined
    } else if (ev.variant === "changed") {
      f.issues.set(ev.value.id, ev.value)
      known.set(ev.value.id, ev.value)
    } else {
      f.issues.delete(ev.value)
    }
    changed()
  }

  const run = async (key: string) => {
    const f = follows.get(key)
    if (!f || f.call || stopped || !has()) return
    const c = ctx.api.issues.watch(f.filter)
    f.call = c
    try {
      for await (const ev of c as AsyncIterable<IssueEvent>) apply(f, ev)
    } catch (e) {
      // It starts again below; the list keeps what it has and says why it may be stale.
      if (f.call === c) {
        f.error = describe(e)
        changed()
      }
    }
    if (f.call !== c) return
    f.call = undefined
    if (!stopped) f.retry = setTimeout(() => void run(key), o.retryMs ?? ISSUES_RETRY_MS)
  }

  const follow = (key: string, filter: Partial<IssueFilter>) => {
    if (!follows.has(key)) follows.set(key, { filter, issues: new Map(), loaded: false })
    void run(key)
  }

  /** Reads a space, its workflow, labels and cycles. */
  async function loadSpace(id: string) {
    const was = spaces.get(id)
    spaces.set(id, { ...was, loading: !was?.states })
    changed()
    try {
      const [space, states, labels, cycles] = await Promise.all([
        ctx.api.spaces.get(id),
        ctx.api.issues.states(id),
        ctx.api.issues.labels(id),
        ctx.api.issues.cycles(id),
      ])
      spaces.set(id, { space, states, labels, cycles, loading: false })
    } catch (e) {
      spaces.set(id, { ...spaces.get(id), loading: false, error: describe(e) })
    }
    changed()
  }

  /** Follows a space's issues and reads its workflow, once. */
  const ensureSpace = (id: string) => {
    if (!has()) return
    if (!spaces.has(id)) void loadSpace(id)
    follow(`space:${id}`, { spaces: [id] })
  }

  /** Follows the issues assigned to the person, in every space. */
  const ensureMine = () => {
    if (has()) follow("mine", { assignees: ["user:me"] })
  }

  const stateCategory = (i: Issue, state: string): StateCategory =>
    spaces.get(i.space)?.states?.find((s) => s.id === state)?.category ?? i.category

  /** The issues of a follow, in the manual order, with the moves not taken yet. */
  const listOf = (key: string): Issue[] => {
    const f = follows.get(key)
    if (!f) return []
    return withMoves([...f.issues.values()].sort(byRank), moves, stateCategory)
  }

  // The watches start again when the connection comes back, and a watch left on the session that ended is cancelled
  // first: it would wait on that session for ever. The workflows are read again too.
  const off = ctx.api.rpc.onChange(() => {
    for (const [key, f] of follows) {
      clearTimeout(f.retry)
      f.retry = undefined
      const old = f.call
      f.call = undefined
      old?.cancel()
      void run(key)
    }
    for (const id of spaces.keys()) void loadSpace(id)
  })

  /** Moves an issue: shown at once, then on the hub; put back with a toast when the hub refuses. */
  async function move(i: Issue, to: IssueMove) {
    moves.set(i.id, to)
    changed()
    try {
      if (to.priority !== undefined || to.assignees !== undefined) {
        take(
          await ctx.api.issues.update({
            id: i.id,
            ...(to.priority !== undefined ? { priority: to.priority } : {}),
            ...(to.assignees !== undefined ? { assignees: to.assignees } : {}),
          }),
        )
      }
      if (to.state !== undefined || to.after || to.before) {
        take(
          await ctx.api.issues.move({
            id: i.id,
            ...(to.after ? { after: to.after } : {}),
            ...(to.before ? { before: to.before } : {}),
            ...(to.state !== undefined ? { state: to.state } : {}),
          }),
        )
      }
    } catch (e) {
      ctx.ui.toast({ title: `${i.key} wasn't moved`, description: describe(e), tone: "danger" })
    } finally {
      moves.delete(i.id)
      changed()
    }
  }

  /** Changes an issue on the hub and shows the result. */
  async function update(r: Parameters<typeof ctx.api.issues.update>[0]) {
    const got = await ctx.api.issues.update(r)
    take(got)
    return got
  }

  return {
    has,
    hub,
    ensureSpace,
    ensureMine,
    loadSpace,
    space: (id: string) => spaces.get(id),
    issues: listOf,
    loaded: (key: string) => !!follows.get(key)?.loaded,
    error: (key: string) => follows.get(key)?.error,
    get: (id: string) => known.get(id),
    /** The issues under an issue, of those its space's watch holds. */
    children: (parent: Issue) => listOf(`space:${parent.space}`).filter((i) => i.parent === parent.id),
    take,
    forget: (id: string) => {
      known.delete(id)
      for (const f of follows.values()) f.issues.delete(id)
      changed()
    },
    move,
    update,
    onChange(f: () => void) {
      listeners.add(f)
      return () => listeners.delete(f)
    },
    stop() {
      stopped = true
      off()
      for (const f of follows.values()) {
        if (f.retry) clearTimeout(f.retry)
        f.call?.cancel()
        f.call = undefined
      }
    },
  }
}

export type IssuesStore = ReturnType<typeof issuesStore>
