// What a machine's Rookery host offers beside its Parrot service: terminals to show next to the chat, and the host's
// version control provider (rookery.vcs@1) for the checkout a session works in. Both are optional: a machine that runs
// only Parrot has neither, and the views then leave out what needs them.

import type { ModuleHost } from "@aiviarium/sparrow-client"
import type { TerminalStream } from "@crow/kit"
import { sessionStream } from "@crow/rookery/terminal"
import type { host as rkhost, vcs } from "@rookery/api"
import { asParrotError } from "./hub"

export type RepoInfo = vcs.RepoInfo
export type Branch = vcs.Branch
export type WorkingState = vcs.WorkingState
export type TreeEntry = vcs.TreeEntry
export type Ability = vcs.Ability
export type Worktree = vcs.Worktree

/** A terminal of the host, as the chat needs it. */
export interface HostTerminal {
  id: string
  title: string
  /** The folder it started in. */
  cwd?: string
  labels: Record<string, string>
  running: boolean
  /** What a coding agent in its foreground is doing, when Rookery sees one. */
  agent?: string
}

/** A joined terminal: the stream for the kit's Terminal, and the way to let go of it. */
export interface Joined {
  stream: TerminalStream
  leave(): void
}

export interface HostTerminals {
  /** The host's terminals. */
  list(): Promise<HostTerminal[]>
  /** Starts a shell in a folder, with labels that find it again. */
  open(o: { cwd: string; title?: string; labels: Record<string, string> }): Promise<HostTerminal>
  /** Joins a terminal, as a viewer who types. */
  join(id: string): Joined
}

/** A checkout's version control, through the host's provider: what it declares is all there is to rely on. */
export interface Vcs {
  info(repo: string): Promise<RepoInfo>
  branches(repo: string): Promise<Branch[]>
  status(repo: string): Promise<WorkingState>
  /** Makes a branch; `switchTo` moves the working copy onto it. */
  createBranch(repo: string, name: string, o: { from?: string; switchTo: boolean }): Promise<Branch>
  /** Adds a linked working copy at `path` on a new branch (or an existing one): a checkout of its own to work in. */
  addWorktree(repo: string, o: { path: string; branch: string; create: boolean; from?: string }): Promise<Worktree>
  tree(repo: string, path?: string): Promise<TreeEntry[]>
  /** A file of the working copy, at most `limit` bytes. */
  read(repo: string, path: string, limit: number): Promise<{ data: Uint8Array; binary: boolean; truncated: boolean }>
}

/** What a machine's Rookery host gives the integration. */
export interface HostAccess {
  terminals?: HostTerminals
  vcs?: Vcs
}

/** The raw calls on the page's session that the host views need; the session of a page gives them. */
export interface Wire {
  call(facet: string, method: string, input: unknown): Promise<unknown>
  /** Whether the hub offers the facet, and its services' names. */
  services(facet: string): string[] | undefined
  /** A call with byte tokens: the output on token 1, input 2 and control 3 are the attach's. */
  open(facet: string, method: string, input: unknown): WireCall
}

export interface WireCall {
  byteChunks(token: number): AsyncIterable<Uint8Array>
  sendBytes(token: number, data: Uint8Array, fin?: boolean): Promise<void>
  cancel(): void
}

/**
 * The Rookery host node a Parrot facet runs under: `host.web-1` for `host.web-1.parrot` and for the facets of its
 * features (`host.web-1.f.<plugin>.<feature>`, or `f2` on newer hubs), with a linked hub's peer prefix kept.
 */
export function hostNodeOf(facet: string): string | undefined {
  const m = /^((?:[^/]+\/)?host\.[^./]+)(?:\.|$)/.exec(facet)
  return m?.[1]
}

/** The facet of the host's version control provider. */
export const vcsFacetOf = (node: string) => `${node}.vcs`

/** The size a terminal is joined at until its view measures it. */
const DEFAULT_SIZE = { cols: 100, rows: 30 }

/** What the machine at `facet` offers of its Rookery host, read from the schema the hub gave: nothing if it has none. */
export function hostAccess(wire: Wire, facet: string): HostAccess {
  const node = hostNodeOf(facet)
  if (!node) return {}
  const out: HostAccess = {}
  const has = wire.services(node)
  if (has?.includes("Sessions") && has.includes("Terminals")) out.terminals = terminalsOf(wire, node)
  if (wire.services(vcsFacetOf(node))?.includes("Repository")) out.vcs = vcsOf(wire, vcsFacetOf(node))
  return out
}

/** What a terminal's program reports, as a word: blocked says what on, other words count as idle. */
export function statusWord(a: { state: string; blockedOn?: string }): string {
  switch (a.state) {
    case "working":
    case "done":
    case "error":
    case "running":
      return a.state
    case "blocked":
      return { permission: "needs permission", question: "has a question", auth: "needs sign-in" }[a.blockedOn ?? ""] ?? "blocked"
    default:
      return "idle"
  }
}

function terminalsOf(wire: Wire, node: string): HostTerminals {
  const of = (s: rkhost.Session): HostTerminal => ({
    id: s.id,
    title: s.title || s.command.join(" ") || "Terminal",
    cwd: s.cwd,
    labels: s.labels ?? {},
    running: s.state !== "exited",
    agent: s.agent?.state ? statusWord(s.agent) : undefined,
  })
  return {
    async list() {
      const all = (await wire.call(node, "Sessions.list", null)) as rkhost.Session[]
      return all.filter((s) => s.kind === "terminal").map(of)
    },
    async open(o) {
      const s = (await wire.call(node, "Terminals.run", {
        command: [],
        title: o.title,
        cwd: o.cwd,
        env: {},
        labels: o.labels,
        keep: false,
        size: DEFAULT_SIZE,
      })) as rkhost.Session
      return of(s)
    },
    join(id) {
      const call = wire.open(node, "Sessions.attach", { session: id, readOnly: false, input: 2, control: 3, size: DEFAULT_SIZE })
      return { stream: sessionStream(call), leave: () => call.cancel() }
    },
  }
}

function vcsOf(wire: Wire, facet: string): Vcs {
  const call = <T>(method: string, input: unknown) => wire.call(facet, method, input) as Promise<T>
  return {
    info: (repo) => call("Repository.info", { repo }),
    branches: (repo) => call("Repository.branches", { repo }),
    status: (repo) => call("WorkingCopy.status", { repo }),
    createBranch: (repo, name, o) => call("WorkingCopy.createBranch", { repo, name, from: o.from, switch: o.switchTo }),
    addWorktree: (repo, o) =>
      call("WorkingCopy.addWorktree", { repo, path: o.path, branch: o.branch, create: o.create, from: o.from }),
    tree: (repo, path) => call("Repository.tree", { repo, path }),
    read: (repo, path, limit) => call("Repository.read", { repo, path, limit }),
  }
}

/** A Wire on the page's session, under the peer prefix of the module's own facet where it has one. */
export function sessionWire(host: ModuleHost): Wire {
  const session = () => {
    const s = host.session
    if (!s) throw asParrotError(new Error("Not connected to the hub"))
    return s
  }
  return {
    call: (facet, method, input) =>
      session()
        .call(facet, method, input, { timeoutMs: 20_000 })
        .catch((e: unknown) => {
          throw asParrotError(e)
        }),
    services: (facet) => host.facet(facet)?.services.map((s) => s.name),
    open: (facet, method, input) => session().open(facet, method, input) as unknown as WireCall,
  }
}
