// Fakes of rookery.sources and of two kinds of version control provider: a Lore-like one (a central server, revisions
// numbered as changelists, file locks, no branches) and a git-like one (a checkout with staging, local commits, branches
// and tags). Both speak rookery.vcs@1 and declare only what they can do, so the screens are held to the abilities.

import type {
  Ability,
  ChangeRequest,
  Invocation,
  RepoInfo,
  RepoProvider,
  Repository,
  SourceAction,
  SourceEvent,
  SourceStatus,
  SourceTarget,
  SpaceSource,
  VcsBranch,
  VcsFileDiff,
  VcsLock,
  VcsRevision,
  VcsTag,
  VcsTreeEntry,
  WorkingState,
} from "../src/api"
import type { Call } from "../src/rpc"
import { Code, RpcError } from "../src/rpc"
import { FakeRpc } from "./fake"

export const SPACE = "0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b"
export const HOST_VCS = "host.0f7c2a9e1b3d4c5e8f60123456789abc.vcs"
export const LORE_FACET = "plugin.lore.vcs"
const T0 = new Date("2026-12-01T10:00:00Z")

/** A repository's state at its provider, and the mutating calls made on it. */
export interface ProviderWorld {
  info: RepoInfo
  branches: VcsBranch[]
  tags: VcsTag[]
  /** Newest first. */
  revisions: VcsRevision[]
  /** Folder entries by folder path ("" is the root). */
  tree: Record<string, VcsTreeEntry[]>
  files: Record<string, string>
  diff: VcsFileDiff[]
  working: WorkingState
  locks: VcsLock[]
  stack: VcsRevision[]
  /** The mutating calls, as "method arg". */
  made: string[]
}

const rev = (id: string, label: string, message: string, more: Partial<VcsRevision> = {}): VcsRevision => ({
  id,
  label,
  parents: [],
  author: { name: "Ada" },
  at: T0,
  message,
  draft: false,
  ...more,
})

const PATCH = "--- a/src/main.ts\n+++ b/src/main.ts\n@@ -1,3 +1,3 @@\n const a = 1\n-const b = 2\n+const b = 3\n const c = 4\n"

/** A central server's repository: changelists, locks, a workspace with pending changes, and no branches. */
export function loreLike(): ProviderWorld {
  const abilities: Ability[] = ["workingCopy", "serverCommits", "locks", "sparse", "stacks"]
  return {
    info: { label: "Studio assets", abilities, sparse: [] },
    branches: [],
    tags: [],
    revisions: [
      rev("cl:1042", "CL 1042", "Rework the hero texture\n\nThe old one tiled badly."),
      rev("cl:1041", "CL 1041", "Add the hero"),
    ],
    tree: {
      "": [
        { path: "Textures", name: "Textures", kind: "folder" },
        { path: "Hero.psd", name: "Hero.psd", kind: "file", size: 52_000_000, locked: "mo" },
        { path: "notes.txt", name: "notes.txt", kind: "file", size: 12 },
      ],
      Textures: [{ path: "Textures/grass.png", name: "grass.png", kind: "file", size: 2048 }],
    },
    files: { "notes.txt": "Ship it.\n" },
    diff: [{ path: "src/main.ts", kind: "modified", binary: false, truncated: false, patch: PATCH }],
    working: { changes: [{ path: "Hero.psd", kind: "modified", binary: true }], groups: [] },
    locks: [{ path: "Hero.psd", holder: "mo", since: T0 }],
    stack: [rev("cl:1043", "CL 1043", "A pending change", { draft: true })],
    made: [],
  }
}

/** A checkout: staging, local commits that are drafts until pushed, branches and tags. */
export function gitLike(): ProviderWorld {
  const abilities: Ability[] = ["workingCopy", "staging", "localCommits", "rewrite", "branches", "merge", "tags"]
  return {
    info: {
      label: "game",
      abilities,
      defaultBranch: "main",
      current: "feature",
      sparse: [],
      webUrl: "https://example.test/game",
    },
    branches: [
      { name: "main", label: "main", head: "a1b2c3d4e5f6", current: false },
      { name: "feature", label: "feature", head: "f6e5d4c3b2a1", current: true, upstream: "origin/feature", ahead: 2, behind: 1 },
    ],
    tags: [{ name: "v1.0", revision: "a1b2c3d4e5f6", message: "First release" }],
    revisions: [
      rev("f6e5d4c3b2a1", "f6e5d4c", "Add the title screen", { draft: true, parents: ["a1b2c3d4e5f6"] }),
      rev("a1b2c3d4e5f6", "a1b2c3d", "Start the game"),
    ],
    tree: {
      "": [
        { path: "src", name: "src", kind: "folder" },
        { path: "README.md", name: "README.md", kind: "file", size: 20 },
      ],
      src: [{ path: "src/main.ts", name: "main.ts", kind: "file", size: 40 }],
    },
    files: { "README.md": "# Game\n", "src/main.ts": "const a = 1\nconst b = 3\nconst c = 4\n" },
    diff: [{ path: "src/main.ts", kind: "modified", binary: false, truncated: false, patch: PATCH }],
    working: {
      branch: "feature",
      head: "f6e5d4c3b2a1",
      groups: ["staged", "unstaged"],
      changes: [
        { path: "src/main.ts", kind: "modified", group: "staged", binary: false },
        { path: "notes.txt", kind: "untracked", group: "unstaged", binary: false },
      ],
    },
    locks: [],
    stack: [],
    made: [],
  }
}

const NEEDS: Record<string, Ability> = {
  "Repository.tags": "tags",
  "WorkingCopy.status": "workingCopy",
  "WorkingCopy.stage": "staging",
  "WorkingCopy.unstage": "staging",
  "WorkingCopy.push": "localCommits",
  "WorkingCopy.switchBranch": "workingCopy",
  "WorkingCopy.createBranch": "branches",
  "WorkingCopy.deleteBranch": "branches",
  "WorkingCopy.merge": "merge",
  "WorkingCopy.amend": "rewrite",
  "WorkingCopy.stack": "stacks",
  "WorkingCopy.locks": "locks",
  "WorkingCopy.lock": "locks",
  "WorkingCopy.unlock": "locks",
  "WorkingCopy.setSparse": "sparse",
}

/** What a provider answers: a method whose ability it doesn't declare is a failed precondition, as the interface says. */
export function provide(w: ProviderWorld, method: string, input: unknown): unknown {
  const need = NEEDS[method]
  if (need && !w.info.abilities.includes(need)) throw new RpcError(Code.failedPrecondition, `no ${need}`)
  const i = input as Record<string, unknown>
  const made = (what: string) => w.made.push(what)
  switch (method) {
    case "Repository.info":
      return w.info
    case "Repository.branches":
      return w.branches
    case "Repository.tags":
      return w.tags
    case "Repository.log":
      return { revisions: w.revisions }
    case "Repository.revision": {
      const r = w.revisions.find((x) => x.id === i.revision) ?? w.stack.find((x) => x.id === i.revision)
      if (!r) throw new RpcError(Code.notFound, "no such revision")
      return { ...r, changes: [{ path: "src/main.ts", kind: "modified", binary: false }, ...w.working.changes.slice(0, 1)] }
    }
    case "Repository.diff":
      return w.diff
    case "Repository.tree":
      return w.tree[(i.path as string | undefined) ?? ""] ?? []
    case "Repository.read": {
      const text = w.files[i.path as string]
      if (text === undefined) throw new RpcError(Code.notFound, "no such file")
      const data = new TextEncoder().encode(text)
      return { path: i.path, size: data.length, data, binary: false, truncated: false }
    }
    case "WorkingCopy.status":
      return w.working
    case "WorkingCopy.stage":
    case "WorkingCopy.unstage": {
      const to = method === "WorkingCopy.stage" ? "staged" : "unstaged"
      const paths = (i.paths as string[]).length ? (i.paths as string[]) : w.working.changes.map((c) => c.path)
      for (const c of w.working.changes) if (paths.includes(c.path)) c.group = to
      made(`${method.split(".")[1]} ${paths.join(",")}`)
      return w.working
    }
    case "WorkingCopy.commit": {
      made(`commit ${i.message}`)
      const staged = w.working.groups.length ? w.working.changes.filter((c) => c.group !== "staged") : []
      w.working.changes = staged
      const r = rev(`new${w.revisions.length}`, `n${w.revisions.length}`, String(i.message), {
        draft: w.info.abilities.includes("localCommits"),
      })
      w.revisions.unshift(r)
      return r
    }
    case "WorkingCopy.push":
      made("push")
      return null
    case "WorkingCopy.lock":
      for (const p of i.paths as string[]) w.locks.push({ path: p, holder: "ada", since: T0 })
      made(`lock ${(i.paths as string[]).join(",")}`)
      return w.locks
    case "WorkingCopy.unlock":
      w.locks = w.locks.filter((l) => !(i.paths as string[]).includes(l.path))
      for (const [, list] of Object.entries(w.tree))
        for (const e of list) if ((i.paths as string[]).includes(e.path)) delete e.locked
      made(`unlock ${(i.paths as string[]).join(",")}`)
      return null
    case "WorkingCopy.locks":
      return w.locks
    case "WorkingCopy.stack":
      return w.stack
    case "WorkingCopy.createBranch":
      w.branches.push({ name: String(i.name), label: String(i.name), head: "x", current: !!i.switch })
      made(`createBranch ${i.name}`)
      return w.branches.at(-1)
    case "WorkingCopy.merge": {
      made(`merge ${i.source} ${i.target}`)
      return rev("merged1", "m1", `Merge ${i.source}`)
    }
    default:
      made(method)
      return null
  }
}

/** A watch the test pushes events into, and ends. */
export class Feed implements Call {
  private queue: SourceEvent[] = []
  private wake: (() => void) | undefined
  private done: unknown
  cancelled = false
  constructor(readonly query: { repository: string; after?: number }) {}
  push(e: SourceEvent) {
    this.queue.push(e)
    this.wake?.()
  }
  end(e: unknown = new RpcError(Code.unavailable, "the hub went")) {
    this.done = e
    this.wake?.()
  }
  async *[Symbol.asyncIterator]() {
    for (;;) {
      const n = this.queue.shift()
      if (n) {
        yield n
        continue
      }
      if (this.done) throw this.done
      await new Promise<void>((ok) => {
        this.wake = ok
      })
      this.wake = undefined
    }
  }
  result = async () => null
  bytes = async () => new Uint8Array()
  async *byteChunks() {}
  sendBytes = async () => {}
  cancel() {
    this.cancelled = true
    this.end(new RpcError(Code.cancelled, "cancelled"))
  }
}

let seq = 0
export const repository = (name: string, provider: string, more: Partial<Repository> = {}): Repository => {
  const n = ++seq
  const id = `0190a1b2-c3d4-7e5f-8a6b-${String(n).padStart(12, "0")}`
  return {
    id,
    uri: `repository://${id.replace(/-/g, "")}`,
    name,
    space: SPACE,
    provider,
    locator: `/srv/${name.toLowerCase()}`,
    description: "",
    createdAt: T0,
    createdBy: "user:ada",
    level: "manage",
    ...more,
  }
}

export const change = (repo: Repository, number: number, title: string, more: Partial<ChangeRequest> = {}): ChangeRequest => {
  const id = `0190a1b2-c3d4-7e5f-8a6b-9${String(number).padStart(11, "0")}`
  return {
    id,
    uri: `change://${id.replace(/-/g, "")}`,
    repository: repo.id,
    number,
    title,
    description: "",
    author: "user:ada",
    source: "feature",
    target: "main",
    state: "open",
    category: "open",
    draft: false,
    reviewers: [],
    approvals: 0,
    createdAt: T0,
    updatedAt: T0,
    ...more,
  }
}

export const event = (
  n: number,
  repo: Repository,
  kind: string,
  summary: string,
  more: Partial<SourceEvent> = {},
): SourceEvent => ({
  seq: n,
  target: { repository: repo.id, kind: "repository" },
  kind,
  namespace: kind.startsWith("rookery.") ? "rookery" : "ci",
  actor: "user:ada",
  at: T0,
  summary,
  ...more,
})

/** The fake hub: rookery.sources with a project's repositories, and each repository's provider. */
export class SourcesRpc extends FakeRpc {
  repos: Repository[] = []
  providers = new Map<string, Map<string, ProviderWorld>>()
  sources: SpaceSource[] = []
  changes: ChangeRequest[] = []
  statuses = new Map<string, SourceStatus[]>()
  actions: SourceAction[] = []
  invoked: { action: string; target: SourceTarget; input: unknown }[] = []
  /** What Actions.get answers, by run id; a run not here is not found. */
  runs = new Map<string, Invocation>()
  /** What Repositories.providers answers. */
  providerList: RepoProvider[] = []
  /** Whether Repositories.providers fails. */
  providersFail = false
  feeds: Feed[] = []
  comments: { id: string; change: string; author: string; body: string; createdAt: Date; verdict?: string }[] = []
  updates: unknown[] = []

  constructor() {
    super()
    this.facetNames.push("rookery.sources", "rookery.spaces", "rookery.hosts")
    this.on("rookery.spaces", "Spaces.get", async () => ({ id: SPACE, name: "Acme", kind: "project", level: "manage" }) as never)
    this.on("rookery.sources", "Repositories.repositories", async () => this.repos.map((r) => ({ ...r })))
    this.on("rookery.sources", "Repositories.repository", async (id) => {
      const r = this.repos.find((x) => x.id === id)
      if (!r) throw new RpcError(Code.notFound, "no such repository")
      return { ...r }
    })
    this.on("rookery.sources", "Spaces.sources", async () => this.sources.map((s) => ({ ...s })))
    this.on("rookery.sources", "Spaces.updateSource", async (r) => {
      this.updates.push(r)
      const at = this.sources.findIndex((s) => s.id === r.id)
      const s = this.sources[at]
      if (!s) throw new RpcError(Code.notFound, "no such source")
      if (r.label !== undefined) s.label = r.label || undefined
      if (r.position !== undefined) {
        this.sources.splice(at, 1)
        this.sources.splice(r.position, 0, s)
      }
      return { ...s }
    })
    this.on("rookery.sources", "Spaces.removeSource", async (id) => {
      this.sources = this.sources.filter((s) => s.id !== id)
      return null
    })
    this.on("rookery.sources", "Changes.changes", async (q) => ({
      changes: this.changes.filter(
        (c) => c.repository === q.repository && (!q.categories.length || q.categories.includes(c.category)),
      ),
    }))
    this.on("rookery.sources", "Changes.change", async (id) => {
      const c = this.changes.find((x) => x.id === id)
      if (!c) throw new RpcError(Code.notFound, "no such change request")
      return { ...c }
    })
    this.on("rookery.sources", "Changes.review", async (r) => {
      const c = this.changes.find((x) => x.id === r.change)!
      c.reviewers = [{ principal: "user:me", verdict: r.verdict, at: T0 }]
      c.approvals = r.verdict === "approved" ? 1 : 0
      this.comments.push({
        id: `c${this.comments.length}`,
        change: c.id,
        author: "user:me",
        body: r.body ?? "",
        createdAt: T0,
        verdict: r.verdict,
      })
      return { ...c }
    })
    this.on("rookery.sources", "Changes.comment", async (r) => {
      const c = { id: `c${this.comments.length}`, change: r.change, author: "user:me", body: r.body, createdAt: T0 }
      this.comments.push(c)
      return c as never
    })
    this.on("rookery.sources", "Changes.comments", async (id) => this.comments.filter((c) => c.change === id) as never)
    this.on("rookery.sources", "Changes.updateChange", async (r) => {
      const c = this.changes.find((x) => x.id === r.id)!
      Object.assign(c, Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined)))
      return { ...c }
    })
    this.on("rookery.sources", "Statuses.statuses", async (t) => this.statuses.get(`${t.kind}|${t.change ?? t.ref ?? ""}`) ?? [])
    this.on("rookery.sources", "Actions.actions", async () => this.actions)
    this.on("rookery.sources", "Actions.invoke", async (r) => {
      this.invoked.push({ action: r.action, target: r.target, input: r.input })
      return {
        id: "0190a1b2c3d47e5f8a6b0000000000aa",
        namespace: r.namespace,
        action: r.action,
        target: r.target,
        input: r.input,
        by: "user:ada",
        state: "pending",
        at: T0,
      } satisfies Invocation
    })
    this.on("rookery.sources", "Actions.get", async (id) => {
      const run = this.runs.get(String(id))
      if (!run) throw new Error("no such run of an action")
      return run
    })
    this.on("rookery.sources", "Repositories.providers", async () => {
      if (this.providersFail) throw new Error("the hub could not say")
      return this.providerList
    })
    this.on("rookery.hosts", "Hosts.list", async () => ({ hosts: [], next: undefined }) as never)
  }

  /** Registers a repository with its provider, and lists it in the project. */
  add(r: Repository, w: ProviderWorld, source = true): Repository {
    this.repos.push(r)
    if (!this.facetNames.includes(r.provider)) this.facetNames.push(r.provider)
    const m = this.providers.get(r.provider) ?? new Map<string, ProviderWorld>()
    m.set(r.locator, w)
    this.providers.set(r.provider, m)
    if (source)
      this.sources.push({
        id: `src-${this.sources.length + 1}`,
        space: SPACE,
        kind: "repository",
        repository: r.id,
        title: r.name,
        uri: r.uri,
        visible: true,
        createdAt: T0,
        createdBy: "user:ada",
      })
    return r
  }

  override async call(facet: string, method: string, input?: unknown, opts?: Parameters<FakeRpc["call"]>[3]): Promise<unknown> {
    const world = this.providers.get(facet)?.get((input as { repo?: string } | undefined)?.repo ?? "")
    if (world) {
      this.calls.push({ facet, method, input })
      return structuredClone(provide(world, method, input))
    }
    return super.call(facet, method, input, opts)
  }

  override open(facet: string, method: string, input?: unknown, opts?: Parameters<FakeRpc["open"]>[3]): Call {
    if (method !== "Timeline.watchEvents") return super.open(facet, method, input, opts)
    this.calls.push({ facet, method, input })
    const f = new Feed(input as { repository: string; after?: number })
    this.feeds.push(f)
    return f
  }
}
