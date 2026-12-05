// The sessions as collection items: every machine's in the Agents view, and a project's in its workbench.

import type { Session } from "@aiviarium/parrot-api"
import type { Column, Filter, Grouping, Item, MenuItem, Ref, SortKey, Ui } from "@crow/kit"
import { State } from "@crow/kit"
import { ago, stateMark, stateWord } from "../format"
import { asParrotError, describe, type Hub } from "../hub"
import { folderName, PROJECT_LABEL, sessionItemId, sessionLabel, sessionRef } from "../names"
import type { Directory, Listed } from "../sessions"

export interface SessionsCtx {
  ui: Ui
  ns: string
  hub: Hub
  directory: Directory
  /**
   * What the machine's agent is called and whose account it runs on, once its agents are read. The account is a short
   * phrase such as "Ada's account".
   */
  agent?(machine: string, provider: string): { label: string; account?: string } | undefined
  /**
   * What fixes a refusal that comes from an account: opens where a manager sets up an API key for the machine's
   * agents. Nothing for a person who may not, or where the console that has the page is not on the screen.
   */
  fixAccount?(machine: string): Promise<(() => void) | undefined>
}

/** How long a failure waits to learn whether the person may set up a key. */
const FIX_LOOKUP_MS = 1500

/**
 * Runs a call on a session, telling the person when it fails: in the words the service wrote. Where the failure is an
 * account that is another person's, a manager is offered to set up an API key, which everyone can use. It takes the
 * machine the call went to for that.
 */
export async function attempt(ctx: SessionsCtx, what: string, f: () => Promise<unknown>, machine?: string): Promise<boolean> {
  try {
    await f()
    return true
  } catch (e) {
    const err = asParrotError(e)
    // The service says whose account it is; it is shown as written, without a prefix of ours.
    const description = err.code === "permission_denied" ? err.message : describe(e)
    // Whether the person may set up a key is read first, so the failure is told once. The lookup is a call to the
    // host, so it gets a short deadline: a host that does not answer must not hold the failure back, and the toast
    // cannot be given its action later.
    const fix =
      err.code === "permission_denied" && machine && ctx.fixAccount
        ? await Promise.race([
            ctx.fixAccount(machine).catch(() => undefined),
            new Promise<undefined>((resolve) => setTimeout(resolve, FIX_LOOKUP_MS, undefined)),
          ])
        : undefined
    ctx.ui.toast({
      title: `${what} failed`,
      description,
      tone: "danger",
      duration: 10_000,
      ...(fix ? { action: { label: "Set up an API key", run: fix } } : {}),
    })
    return false
  }
}

export const renameSession = (ctx: SessionsCtx, facet: string, id: string, title: string) =>
  attempt(ctx, "Renaming", () => ctx.hub.client(facet).call("Sessions.configure", { session: id, title: title.trim() }))

/** What can be done to a session, from its row, its menu and its chat's head. */
export function sessionActions(ctx: SessionsCtx, facet: string, s: Session): MenuItem[] {
  const client = ctx.hub.client(facet)
  const label = sessionLabel(s)
  const out: MenuItem[] = [
    {
      label: "Rename",
      icon: "pencil",
      run: async () => {
        const title = await ctx.ui.prompt<string>({
          title: `Rename ${label}`,
          field: { key: "title", kind: "text", title: "Title", required: true },
          value: s.title,
          confirm: "Rename",
        })
        if (!title || title.trim() === s.title) return
        await renameSession(ctx, facet, s.id, title)
      },
    },
  ]
  if (s.live)
    out.push({
      label: "Stop",
      icon: "square",
      run: () => void attempt(ctx, "Stopping", () => client.call("Sessions.stop", s.id)),
    })
  out.push({
    label: "Remove",
    icon: "trash",
    danger: true,
    run: async () => {
      const ok = await ctx.ui.confirm({
        title: `Remove ${label}?`,
        body: "Its history here goes. The agent's own transcript stays.",
        confirm: "Remove",
        danger: true,
      })
      if (ok) await attempt(ctx, "Removing", () => client.call("Sessions.remove", s.id))
    },
  })
  return out
}

/** A session as an item: its title, its state, where it works, and what opens it. */
export function sessionItem(ctx: SessionsCtx, l: Listed): Item {
  const s = l.session
  const where = s.workspace.branch
    ? `${folderName(s.workspace.root ?? s.workspace.path)} · ${s.workspace.branch}`
    : folderName(s.workspace.path)
  const agent = ctx.agent?.(l.machine.facet, String(s.provider))
  return {
    id: sessionItemId(l.machine.facet, s.id),
    label: sessionLabel(s),
    icon: s.parent ? "bot" : "message-square",
    meta: ago(s.updatedAt),
    description: where,
    status: stateMark(s),
    marks: s.queued ? [{ icon: "list", value: s.queued, label: `${s.queued} queued` }] : undefined,
    ref: sessionRef(ctx.ns, l.machine.facet, s),
    menu: sessionActions(ctx, l.machine.facet, s),
    facts: [
      { label: "Machine", value: l.machine.label },
      { label: "Folder", value: s.workspace.path },
      ...(s.workspace.branch ? [{ label: "Branch", value: s.workspace.branch }] : []),
      { label: "Agent", value: agent ? (agent.account ? `${agent.label} · ${agent.account}` : agent.label) : s.provider },
    ],
    fields: {
      state: stateWord(s.state),
      provider: s.provider,
      machine: l.machine.label,
      folder: s.workspace.root ?? s.workspace.path,
      branch: s.workspace.branch,
      updated: s.updatedAt.getTime(),
    },
  }
}

const field = (it: Item, key: string) => String(it.fields?.[key] ?? "")

export const sessionColumns: Column<Item>[] = [
  { key: "name", title: "Session", value: (it) => it.label },
  {
    key: "state",
    title: "State",
    sortValue: (it) => field(it, "state"),
    render: (it) => (it.status ? <State tone={it.status.tone}>{it.status.label}</State> : field(it, "state")),
  },
  { key: "folder", title: "Folder", value: (it) => it.description ?? "" },
  { key: "machine", title: "Machine", value: (it) => field(it, "machine") },
  { key: "provider", title: "Agent", value: (it) => field(it, "provider") },
  { key: "updated", title: "Changed", value: (it) => it.meta ?? "", sortValue: (it) => it.fields?.updated },
]

export const sessionFilters: Filter[] = [
  { kind: "facet", id: "state", label: "State", field: "state" },
  { kind: "facet", id: "provider", label: "Agent", field: "provider" },
  { kind: "facet", id: "machine", label: "Machine", field: "machine" },
]

export const sessionSort: SortKey[] = [
  { key: "updated", label: "Changed", compare: (a, b) => Number(b.fields?.updated ?? 0) - Number(a.fields?.updated ?? 0) },
  { key: "name", label: "Title" },
]

export const sessionGroups: Grouping[] = [
  { id: "folder", label: "Folder", by: (it) => folderName(field(it, "folder")) },
  { id: "machine", label: "Machine", by: (it) => field(it, "machine") },
]

/** The sessions that belong to a project, by their project label. */
export const inProject = (project: Ref) => (l: Listed) => l.session.labels[PROJECT_LABEL] === project.id
