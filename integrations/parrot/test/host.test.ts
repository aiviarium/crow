import { describe, expect, it } from "bun:test"
import { Checkouts } from "../src/checkout"
import {
  ATTACH_BYTES,
  attachmentInputs,
  contextOf,
  MENTION_LIST,
  mentionItems,
  mentionsOf,
  promptOf,
  splitQuery,
  takes,
  withinLimit,
} from "../src/composer"
import { hostAccess, hostNodeOf, statusWord, type Wire } from "../src/host"
import { RATE_SAMPLES, Rate } from "../src/rate"
import { foldSide, SIDE_MIN_WIDTH } from "../src/widgets"
import { FakeVcs, hostOf, repo } from "./hosts"
import { TestHub } from "./machines"

describe("a machine's host", () => {
  it("is the node a Parrot facet runs under, with a linked hub's prefix", () => {
    expect(hostNodeOf("host.web-1.parrot")).toBe("host.web-1")
    expect(hostNodeOf("lab/host.web-1.parrot")).toBe("lab/host.web-1")
    // A feature's facet, under either name form a hub uses.
    expect(hostNodeOf("host.web-1.f.parrot.agents")).toBe("host.web-1")
    expect(hostNodeOf("lab/host.web-1.f2.parrot.agents")).toBe("lab/host.web-1")
    expect(hostNodeOf("host.web-1.f.parrot.agents")).toBe("host.web-1")
    expect(hostNodeOf("parrot.studio")).toBeUndefined()
  })

  it("offers terminals and version control only where the hub has them", () => {
    const services: Record<string, string[]> = {
      "host.web-1": ["Sessions", "Terminals", "Files"],
      "host.web-1.vcs": ["Repository", "WorkingCopy"],
    }
    const wire = (s: Record<string, string[]>): Wire => ({
      call: async () => null,
      services: (f) => s[f],
      open: () => {
        throw new Error("not used")
      },
    })
    const full = hostAccess(wire(services), "host.web-1.parrot")
    expect(full.terminals).toBeDefined()
    expect(full.vcs).toBeDefined()
    expect(hostAccess(wire({}), "host.web-1.parrot")).toEqual({})
    expect(hostAccess(wire({ "host.web-1": ["Sessions"] }), "host.web-1.parrot")).toEqual({})
    expect(hostAccess(wire(services), "parrot.studio")).toEqual({})
  })

  it("calls the host's methods with the inputs Rookery's interfaces take", async () => {
    const calls: { facet: string; method: string; input: unknown }[] = []
    const wire: Wire = {
      call: async (facet, method, input) => {
        calls.push({ facet, method, input })
        if (method === "Sessions.list")
          return [
            {
              id: "a",
              kind: "terminal",
              command: ["bash"],
              state: "running",
              labels: { "parrot.session": "s1" },
              agent: { state: "working" },
            },
            { id: "b", kind: "process", command: ["make"], state: "running" },
            { id: "c", kind: "terminal", command: [], state: "exited", title: "Old" },
          ]
        if (method === "Terminals.run")
          return {
            id: "n",
            kind: "terminal",
            command: [],
            state: "running",
            title: "game",
            labels: (input as { labels: object }).labels,
          }
        return null
      },
      services: () => ["Sessions", "Terminals", "Repository", "WorkingCopy"],
      open: () => {
        throw new Error("not used")
      },
    }
    const h = hostAccess(wire, "host.web-1.parrot")
    const list = await h.terminals!.list()
    expect(list.map((t) => [t.id, t.title, t.running, t.agent])).toEqual([
      ["a", "bash", true, "working"],
      ["c", "Old", false, undefined],
    ])
    const opened = await h.terminals!.open({ cwd: "/srv/game", title: "game", labels: { "parrot.session": "s1" } })
    expect(opened.labels).toEqual({ "parrot.session": "s1" })
    await h.vcs!.createBranch("/srv/game", "feature/x", { switchTo: true })
    expect(calls.at(-1)).toEqual({
      facet: "host.web-1.vcs",
      method: "WorkingCopy.createBranch",
      input: { repo: "/srv/game", name: "feature/x", from: undefined, switch: true },
    })
    await h.vcs!.addWorktree("/srv/game", { path: "/srv/game-x", branch: "feature/x", create: true })
    expect(calls.at(-1)).toEqual({
      facet: "host.web-1.vcs",
      method: "WorkingCopy.addWorktree",
      input: { repo: "/srv/game", path: "/srv/game-x", branch: "feature/x", create: true, from: undefined },
    })
    expect(calls.find((c) => c.method === "Terminals.run")?.input).toMatchObject({
      cwd: "/srv/game",
      labels: { "parrot.session": "s1" },
      command: [],
      keep: false,
    })
  })
})

describe("a checkout", () => {
  it("is read once through the provider, with its branch and changes, and again on request", async () => {
    const vcs = new FakeVcs()
    vcs.repos.set("/srv/game", repo({ changes: ["a.ts", "b.ts"] }))
    const hub = new TestHub([])
    hub.access.set("host.web-1.parrot", hostOf(undefined, vcs))
    const store = new Checkouts(hub)
    expect(store.of("host.web-1.parrot", "/srv/game").loading).toBe(true)
    await until(() => store.of("host.web-1.parrot", "/srv/game").branch === "main")
    expect(store.of("host.web-1.parrot", "/srv/game")).toMatchObject({ branch: "main", changes: 2, loading: false })
    vcs.repos.get("/srv/game")!.info.current = "dev"
    vcs.repos.get("/srv/game")!.changes = []
    store.refresh("host.web-1.parrot", "/srv/game")
    await until(() => store.of("host.web-1.parrot", "/srv/game").branch === "dev")
    expect(store.of("host.web-1.parrot", "/srv/game").changes).toBe(0)
  })

  it("is nothing known for a machine without a provider, or a folder it doesn't serve", async () => {
    const vcs = new FakeVcs()
    const hub = new TestHub([])
    const store = new Checkouts(hub)
    expect(store.of("host.web-1.parrot", "/srv/game")).toEqual({ loading: false })
    hub.access.set("host.web-1.parrot", hostOf(undefined, vcs))
    const fresh = new Checkouts(hub)
    fresh.of("host.web-1.parrot", "/srv/other")
    await until(() => !fresh.of("host.web-1.parrot", "/srv/other").loading)
    expect(fresh.of("host.web-1.parrot", "/srv/other")).toEqual({ loading: false })
    expect(fresh.of("host.web-1.parrot", undefined)).toEqual({ loading: false })
  })

  it("reads no working copy where the provider has none", async () => {
    const vcs = new FakeVcs()
    const r = repo({ current: "trunk" })
    r.info.abilities = ["serverCommits", "locks"]
    vcs.repos.set("/depot", r)
    const hub = new TestHub([])
    hub.access.set("host.web-1.parrot", hostOf(undefined, vcs))
    const store = new Checkouts(hub)
    store.of("host.web-1.parrot", "/depot")
    await until(() => !store.of("host.web-1.parrot", "/depot").loading)
    expect(store.of("host.web-1.parrot", "/depot")).toMatchObject({ branch: "trunk", changes: undefined })
  })
})

async function until(cond: () => boolean) {
  const end = Date.now() + 2000
  while (!cond()) {
    if (Date.now() > end) throw new Error("timed out")
    await new Promise((r) => setTimeout(r, 2))
  }
}

describe("the output rate", () => {
  it("is tokens per second between two readings, and starts over when the total goes back", () => {
    const r = new Rate()
    expect(r.push(100, 0)).toBe(false)
    expect(r.push(150, 100)).toBe(false) // too close to mean anything
    expect(r.push(300, 1000)).toBe(true)
    expect(r.now).toBe(200)
    expect(r.push(100, 2000)).toBe(false) // a new turn's total
    expect(r.push(160, 3000)).toBe(true)
    expect(r.values).toEqual([200, 60])
    expect(r.peak).toBe(200)
  })

  it("keeps the latest readings", () => {
    const r = new Rate()
    r.push(0, 0)
    for (let i = 1; i <= RATE_SAMPLES + 5; i++) r.push(i * 10, i * 1000)
    expect(r.values.length).toBe(RATE_SAMPLES)
  })
})

describe("the widgets' column", () => {
  it("folds into the bar when the chat is narrow", () => {
    expect(foldSide("side", SIDE_MIN_WIDTH)).toBe("side")
    expect(foldSide("side", SIDE_MIN_WIDTH - 1)).toBe("bar")
    expect(foldSide("bar", 100)).toBe("bar")
  })
})

describe("what a prompt carries", () => {
  const entries = [
    { path: "src", name: "src", kind: "folder" as const },
    { path: "README.md", name: "README.md", kind: "file" as const },
    { path: "main.go", name: "main.go", kind: "file" as const },
    { path: "link", name: "link", kind: "link" as const },
  ]

  it("splits a typed path into its folder and the name so far", () => {
    expect(splitQuery("src/ut")).toEqual({ dir: "src", name: "ut" })
    expect(splitQuery("a/b/")).toEqual({ dir: "a/b", name: "" })
    expect(splitQuery("read")).toEqual({ dir: "", name: "read" })
  })

  it("lists folders first, files and folders only, a limited number", () => {
    expect(mentionItems(entries).map((i) => i.label)).toEqual(["src/", "main.go", "README.md"])
    const many = Array.from({ length: MENTION_LIST + 10 }, (_, i) => ({ path: `f${i}`, name: `f${i}`, kind: "file" as const }))
    expect(mentionItems(many).length).toBe(MENTION_LIST)
  })

  it("reads a mentioned file or folder through the provider", async () => {
    const vcs = new FakeVcs()
    vcs.repos.set("/srv/game", repo({ files: { "src/a.ts": "export const a = 1", "src/b.ts": "x", "bin.dat": "ab\u0000cd" } }))
    expect(await contextOf(vcs, "/srv/game", "src/a.ts", "file")).toEqual({
      uri: "file:///srv/game/src/a.ts",
      title: "src/a.ts",
      text: "export const a = 1",
    })
    expect((await contextOf(vcs, "/srv/game", "src/", "folder"))?.text).toBe("a.ts\nb.ts")
    expect(await contextOf(vcs, "/srv/game", "bin.dat", "file")).toBeUndefined()
  })

  it("marks a file cut short", async () => {
    const vcs = new FakeVcs()
    vcs.repos.set("/srv/game", repo({ files: { "big.txt": "x".repeat(70_000) } }))
    const c = await contextOf(vcs, "/srv/game", "big.txt", "file")
    expect(c?.text.endsWith("\n…")).toBe(true)
  })

  it("finds each mention once, in order", () => {
    const chip = (id: string, kind: "file" | "folder" = "file") => ({
      type: "chip" as const,
      trigger: "@" as const,
      id,
      label: id,
      kind,
    })
    const value = [
      { type: "text" as const, text: "see " },
      chip("a.ts"),
      chip("src/", "folder"),
      chip("a.ts"),
      { type: "chip" as const, trigger: "/" as const, id: "review", label: "review" },
    ]
    expect(mentionsOf(value)).toEqual([
      { id: "a.ts", kind: "file" },
      { id: "src/", kind: "folder" },
    ])
  })

  it("takes a file only where the agent does, images and other files apart", () => {
    const p = { id: "x", label: "Claude Code", features: ["images"] } as never
    expect(takes(p, { type: "image/png", name: "a.png" })).toBeUndefined()
    expect(takes(p, { type: "text/plain", name: "a.txt" })).toContain("takes no files")
    expect(takes({ ...(p as object), features: [] } as never, { type: "image/png", name: "a.png" })).toContain("takes no images")
    expect(takes(undefined, { type: "image/png", name: "a.png" })).toContain("isn't known")
  })

  it("sends files as bytes, and limits their total", async () => {
    const file = new File([new Uint8Array([1, 2, 3])], "shot.png", { type: "image/png" })
    const [a] = await attachmentInputs([{ id: "1", file }])
    expect(a).toMatchObject({ name: "shot.png", contentType: "image/png" })
    expect([...a!.data]).toEqual([1, 2, 3])
    expect(withinLimit([{ file }])).toBe(true)
    expect(withinLimit([{ file: { size: ATTACH_BYTES + 1 } as File }])).toBe(false)
    expect(promptOf("hi", [], [])).toEqual({ text: "hi" })
    expect(promptOf("hi", [{ uri: "u", text: "t" }], [a!])).toEqual({
      text: "hi",
      context: [{ uri: "u", text: "t" }],
      attachments: [a!],
    })
  })
})

it("a terminal's program status is a word", () => {
  expect(statusWord({ state: "blocked", blockedOn: "permission" })).toBe("needs permission")
  expect(statusWord({ state: "blocked", blockedOn: "question" })).toBe("has a question")
  expect(statusWord({ state: "blocked", blockedOn: "auth" })).toBe("needs sign-in")
  expect(statusWord({ state: "blocked" })).toBe("blocked")
  expect(statusWord({ state: "working" })).toBe("working")
  expect(statusWord({ state: "done" })).toBe("done")
  expect(statusWord({ state: "error" })).toBe("error")
  expect(statusWord({ state: "unknown" })).toBe("idle")
})
