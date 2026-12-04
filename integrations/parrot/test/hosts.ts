// A machine's Rookery host as the integration sees it, scripted in memory: terminals that are listed, opened and
// joined, and a version control provider over a few folders. The wire itself is the Rookery console's to test.

import { mkdirSync } from "node:fs"
import type { TerminalStream } from "@crow/kit"
import type { Branch, HostAccess, HostTerminal, HostTerminals, Joined, RepoInfo, TreeEntry, Vcs, WorkingState } from "../src/host"

/** A terminal stream that records what the viewer typed and can end. */
export function fakeStream(): TerminalStream & { typed: string[]; close(): void } {
  const typed: string[] = []
  const closes = new Set<(r?: string) => void>()
  return {
    typed,
    onData: () => () => {},
    onClose: (fn: (reason?: string) => void) => {
      closes.add(fn)
      return () => void closes.delete(fn)
    },
    input: (b: Uint8Array) => void typed.push(new TextDecoder().decode(b)),
    credit() {},
    resize() {},
    focus() {},
    close: () => {
      for (const f of closes) f()
    },
  }
}

export class FakeTerminals implements HostTerminals {
  list_: HostTerminal[] = []
  joined: string[] = []
  left: string[] = []
  opened: { cwd: string; title?: string; labels: Record<string, string> }[] = []
  failList: string | undefined

  async list() {
    if (this.failList) throw new Error(this.failList)
    return [...this.list_]
  }

  async open(o: { cwd: string; title?: string; labels: Record<string, string> }) {
    this.opened.push(o)
    const t: HostTerminal = {
      id: `t${this.list_.length + 1}`,
      title: o.title ?? "Terminal",
      cwd: o.cwd,
      labels: o.labels,
      running: true,
    }
    this.list_.push(t)
    return t
  }

  join(id: string): Joined {
    this.joined.push(id)
    return { stream: fakeStream(), leave: () => void this.left.push(id) }
  }
}

export interface FakeRepo {
  info: RepoInfo
  branches: Branch[]
  changes: string[]
  files: Record<string, string>
}

export class FakeVcs implements Vcs {
  repos = new Map<string, FakeRepo>()
  created: { repo: string; name: string; switchTo: boolean }[] = []
  worktrees: { repo: string; path: string; branch: string; create: boolean }[] = []
  reads: string[] = []

  private repo(r: string): FakeRepo {
    const x = this.repos.get(r)
    if (!x) throw Object.assign(new Error(`${r} is not a repository`), { code: "not_found" })
    return x
  }

  async info(repo: string) {
    return this.repo(repo).info
  }

  async branches(repo: string) {
    return this.repo(repo).branches
  }

  async status(repo: string): Promise<WorkingState> {
    const r = this.repo(repo)
    return {
      branch: r.info.current,
      changes: r.changes.map((path) => ({ path, kind: "modified" as const, binary: false })),
      groups: [],
    }
  }

  async createBranch(repo: string, name: string, o: { from?: string; switchTo: boolean }) {
    const r = this.repo(repo)
    this.created.push({ repo, name, switchTo: o.switchTo })
    const b: Branch = { name, label: name, head: "abc", current: o.switchTo }
    r.branches.push(b)
    if (o.switchTo) r.info = { ...r.info, current: name }
    return b
  }

  async addWorktree(repo: string, o: { path: string; branch: string; create: boolean }) {
    this.repo(repo)
    this.worktrees.push({ repo, ...o })
    // A real provider leaves a folder behind, which is where the session then works.
    mkdirSync(o.path, { recursive: true })
    return { path: o.path, branch: o.branch, head: "abc", main: false }
  }

  async tree(repo: string, path?: string): Promise<TreeEntry[]> {
    const r = this.repo(repo)
    const dir = path ? `${path}/` : ""
    const seen = new Map<string, TreeEntry>()
    for (const [p, body] of Object.entries(r.files)) {
      if (!p.startsWith(dir)) continue
      const rest = p.slice(dir.length)
      const name = rest.split("/")[0]!
      if (rest.includes("/")) seen.set(name, { path: `${dir}${name}`, name, kind: "folder" })
      else seen.set(name, { path: p, name, kind: "file", size: body.length })
    }
    return [...seen.values()]
  }

  async read(repo: string, path: string, limit: number) {
    this.reads.push(path)
    const body = this.repo(repo).files[path]
    if (body === undefined) throw Object.assign(new Error(`${path} not found`), { code: "not_found" })
    const data = new TextEncoder().encode(body)
    return { data: data.slice(0, limit), binary: body.includes("\u0000"), truncated: data.length > limit }
  }
}

/** A repository as the git provider of a host declares it. */
export function repo(o: Partial<FakeRepo> & { current?: string } = {}): FakeRepo {
  const current = o.current ?? "main"
  return {
    info: {
      label: "game",
      defaultBranch: "main",
      current,
      abilities: ["workingCopy", "staging", "localCommits", "branches", "merge", "tags"],
      sparse: [],
    },
    branches: [{ name: "main", label: "main", head: "abc", current: current === "main" }],
    changes: [],
    files: {},
    ...o,
  }
}

export function hostOf(terminals?: HostTerminals, vcs?: Vcs): HostAccess {
  return { terminals, vcs }
}
