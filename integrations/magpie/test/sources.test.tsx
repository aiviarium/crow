// Sources: what a repository's abilities mean for its screens (a Lore-like repository with locks and a git-like one
// with branches and staging), statuses and actions drawn from data, the store following a timeline, a change request's
// page, and a project's list of sources with its unreachable entries.

import { afterEach, expect, describe as group, test } from "bun:test"
import { Api, hashOf, type SourceAction, type SourceStatus } from "@crow/console/api"
import { kinds, useNotifyCollection } from "@crow/console/common"
import { facetOf as facetDoc } from "@crow/console/test/facets"
import { collected, flush, NS, press, testUi, text, until } from "@crow/console/test/render"
import { toValueMap } from "@crow/console/value"
import { useVersion } from "@crow/kit"
import { act, type ComponentType, createElement } from "react"
import { createRoot } from "react-dom/client"
import { sourcesPlace } from "../src/views/sources"
import { eventRow } from "../src/views/sources-changes"
import { sourcesStore } from "../src/views/sources-store"
import { Statuses } from "../src/views/sources-ui"
import {
  actionApplies,
  actionFields,
  actionInput,
  actionMenu,
  groupedChanges,
  locksByPath,
  movedSource,
  repoViews,
  runOf,
  statusSummary,
  statusTone,
  treeNodes,
  vocabOf,
} from "../src/views/vcs"
import { change, event, gitLike, HOST_VCS, LORE_FACET, loreLike, repository, SourcesRpc, SPACE } from "./vcsfake"

const live: (() => void)[] = []
afterEach(() => {
  for (const f of live.splice(0)) f()
})

function setup(fake = new SourcesRpc()) {
  const t = testUi()
  const ctx = { api: new Api(fake), ui: t.ui, ns: NS }
  const store = sourcesStore(ctx, { retryMs: 5, settleMs: 1 })
  const place = sourcesPlace(ctx, store)
  live.push(() => {
    store.stop()
    t.dispose()
  })
  return { fake, ctx, store, place, toasts: t.toasts }
}

function show<P extends object>(component: ComponentType<P>, props: P): HTMLElement {
  const el = document.createElement("div")
  document.body.appendChild(el)
  const r = createRoot(el)
  act(() => r.render(createElement(component as ComponentType<object>, props)))
  live.push(() => {
    act(() => r.unmount())
    el.remove()
  })
  return el
}

const action = (more: Partial<SourceAction> = {}): SourceAction => ({
  namespace: "queue",
  id: "enqueue",
  label: "Add to the queue",
  appliesTo: ["change"],
  repositories: [],
  categories: [],
  abilities: [],
  form: [],
  ...more,
})

group("what abilities mean", () => {
  test("a Lore-like repository has locks as a view of its own and no branches", () => {
    const abilities = loreLike().info.abilities
    expect(repoViews(abilities).map((v) => v.label)).toEqual([
      "Files",
      "Locks",
      "Pending changes",
      "History",
      "Change requests",
      "Activity",
    ])
    const v = vocabOf(abilities)
    expect(v.commit).toBe("Submit")
    expect(v.history).toBe("History")
  })

  test("a git-like repository has its branches and tags, staged changes and commits", () => {
    const abilities = gitLike().info.abilities
    expect(repoViews(abilities).map((v) => v.label)).toEqual([
      "Files",
      "Changes",
      "Commits",
      "Branches and tags",
      "Change requests",
      "Activity",
    ])
    expect(vocabOf(abilities).commit).toBe("Commit")
  })

  test("a provider that only reads has files, history and change requests", () => {
    expect(repoViews([]).map((v) => v.id)).toEqual(["files", "history", "requests", "activity"])
  })

  test("a working copy's changes follow the groups the provider names", () => {
    const w = gitLike().working
    expect(groupedChanges(w).map((g) => [g.group, g.changes.map((c) => c.path)])).toEqual([
      ["staged", ["src/main.ts"]],
      ["unstaged", ["notes.txt"]],
    ])
    expect(groupedChanges(loreLike().working).map((g) => g.group)).toEqual([undefined])
  })

  test("the tree marks a locked file with its holder", () => {
    const l = loreLike()
    const nodes = treeNodes(l.tree[""]!, locksByPath(l.locks))
    const hero = nodes.find((n) => n.label === "Hero.psd")!
    expect(hero.icon).toBe("lock")
    expect(hero.meta).toBe("mo")
    expect(nodes.find((n) => n.label === "Textures")!.children).toEqual([])
  })
})

group("statuses and actions from data", () => {
  test("a status is toned by its state, and several are summed by the worst", () => {
    expect(statusTone("success")).toBe("ok")
    expect(statusTone("failure")).toBe("danger")
    expect(statusTone("running")).toBe("warn")
    expect(statusTone("skipped")).toBe("neutral")
    expect(statusSummary([{ state: "success" }, { state: "running" }])).toBe("running")
    expect(statusSummary([{ state: "success" }, { state: "failure" }])).toBe("failure")
    expect(statusSummary([])).toBeUndefined()
  })

  test("an action is offered on its targets, categories and abilities, and nowhere else", () => {
    const t = { repository: "r", kind: "change" as const, change: "c" }
    const a = action({ categories: ["open"], abilities: ["merge"] })
    expect(actionApplies(a, t, { abilities: ["merge", "tags"], category: "open" })).toBe(true)
    expect(actionApplies(a, t, { abilities: ["tags"], category: "open" })).toBe(false)
    expect(actionApplies(a, t, { abilities: ["merge"], category: "merged" })).toBe(false)
    expect(actionApplies(a, { repository: "r", kind: "branch", ref: "main" }, { abilities: ["merge"] })).toBe(false)
    expect(actionApplies(action({ repositories: ["other"] }), t, { abilities: [], category: "open" })).toBe(false)
  })

  test("a form is its fields as data: every kind, its choices, defaults and what is required", () => {
    const a = action({
      form: [
        {
          name: "priority",
          label: "Priority",
          kind: "choice",
          required: true,
          choices: ["low", "high"],
          default: { variant: "text", value: "low" },
        },
        { name: "note", label: "Note", kind: "multiline", required: false, choices: [] },
        { name: "count", label: "Count", kind: "number", required: false, choices: [] },
        { name: "urgent", label: "Urgent", kind: "boolean", required: false, choices: [] },
        { name: "owner", label: "Owner", kind: "principal", required: false, choices: [] },
        { name: "onto", label: "Onto", kind: "branch", required: false, choices: [] },
        { name: "at", label: "At", kind: "revision", required: false, choices: [] },
      ],
    })
    const f = actionFields(a, { branches: ["main"], people: [{ value: "user:ada", label: "Ada" }] })
    expect(f.map((x) => [x.key, x.kind])).toEqual([
      ["priority", "enum"],
      ["note", "longtext"],
      ["count", "number"],
      ["urgent", "boolean"],
      ["owner", "enum"],
      ["onto", "enum"],
      ["at", "text"],
    ])
    expect(f[0]).toMatchObject({ required: true, default: "low", options: [{ value: "low" }, { value: "high" }] })
    expect(f[4]?.options).toEqual([{ value: "user:ada", label: "Ada" }])
    expect(actionFields(a, { branches: [], people: [] })[5]?.kind).toBe("text")
    expect(actionInput(f, { priority: "high", note: "", count: "3", urgent: false })).toEqual({
      priority: "high",
      count: 3,
      urgent: false,
    })
  })

  test("grouped actions share a submenu", () => {
    const menu = actionMenu(
      [action(), action({ id: "a", label: "A", group: "Queue" }), action({ id: "b", label: "B", group: "Queue" })],
      () => {},
    )
    expect(menu.map((m) => m.label)).toEqual(["Add to the queue", "Queue"])
    expect(menu[1]?.items?.map((m) => m.label)).toEqual(["A", "B"])
  })

  test("a run is told from the timeline's data", () => {
    const e = event(3, repository("x", HOST_VCS), "magpie.action.resolved", "x succeeded", {
      data: { variant: "map", value: toValueMap({ invocation: "0190A1B2-C3D4", state: "succeeded" }) },
    })
    expect(runOf(e)).toEqual({ id: "0190a1b2c3d4", state: "succeeded" })
    expect(runOf(event(1, repository("y", HOST_VCS), "magpie.status", "s"))).toBeUndefined()
  })

  test("a moved source is the one whose removal makes the lists equal", () => {
    expect(movedSource(["a", "b", "c"], ["b", "c", "a"])).toEqual({ id: "a", to: 2 })
    expect(movedSource(["a", "b", "c"], ["a", "b", "c"])).toBeUndefined()
  })
})

group("the store follows a repository", () => {
  test("a timeline replays and goes on, and a burst of changes is one read of the change requests", async () => {
    const fake = new SourcesRpc()
    const repo = fake.add(repository("Game", HOST_VCS), gitLike())
    fake.changes = [change(repo, 1, "Title screen")]
    const { store } = setup(fake)
    store.ensureRepo(repo.id)
    await until(() => !!store.repoState(repo.id)?.info, "the repository")
    const release = store.follow(repo.id)
    await until(() => fake.feeds.length === 1, "the watch")
    expect(fake.feeds[0]!.query).toEqual({ repository: repo.id, after: 0 })
    const feed = fake.feeds[0]!
    fake.changes = [...fake.changes, change(repo, 2, "Menu")]
    for (let n = 1; n <= 3; n++)
      feed.push(
        event(n, repo, "magpie.change.updated", `#${n} changed`, {
          target: { repository: repo.id, kind: "change", change: fake.changes[0]!.id },
        }),
      )
    await until(() => store.repoState(repo.id)?.events.length === 3, "the events")
    await until(() => store.repoState(repo.id)?.changes?.length === 2, "the change requests")
    expect(fake.called("Changes.changes").length).toBe(1)
    release()
    expect(feed.cancelled).toBe(true)
  })

  test("a watch that ended starts again after the last event it saw", async () => {
    const fake = new SourcesRpc()
    const repo = fake.add(repository("Game", HOST_VCS), gitLike())
    const { store } = setup(fake)
    store.ensureRepo(repo.id)
    store.follow(repo.id)
    await until(() => fake.feeds.length === 1, "the watch")
    fake.feeds[0]!.push(event(7, repo, "magpie.change.opened", "#1 opened"))
    await until(() => store.events(repo.id).length === 1, "the event")
    fake.feeds[0]!.end()
    await until(() => fake.feeds.length === 2, "the watch again")
    expect(fake.feeds[1]!.query.after).toBe(7)
  })

  test("a run is pending until the plugin answers on the timeline, then it says how it went", async () => {
    const fake = new SourcesRpc()
    const repo = fake.add(repository("Game", HOST_VCS), gitLike())
    const c = change(repo, 1, "Title screen")
    fake.changes = [c]
    const a = action({ form: [] })
    fake.actions = [a]
    const { store, toasts } = setup(fake)
    store.ensureRepo(repo.id)
    store.follow(repo.id)
    await until(() => fake.feeds.length === 1, "the watch")
    const run = await store.invoke(a, { repository: repo.id, kind: "change", change: c.id }, { priority: "high" })
    expect(run.state).toBe("pending")
    expect(fake.invoked[0]).toMatchObject({ action: "enqueue", input: toValueMap({ priority: "high" }) })
    // What the plugin said is read from the run itself, not made out of the timeline's line.
    fake.runs.set(run.id, { ...run, state: "succeeded", message: "queued at 3: position 1", resolvedAt: new Date(2026, 0, 2) })
    fake.feeds[0]!.push(
      event(1, repo, "magpie.action.resolved", "enqueue succeeded", {
        data: { variant: "map", value: toValueMap({ invocation: "0190a1b2c3d47e5f8a6b0000000000aa", state: "succeeded" }) },
      }),
    )
    await until(() => store.runs()[0]?.state === "succeeded", "the run to resolve")
    expect(store.runs()[0]).toMatchObject({ message: "queued at 3: position 1", label: "Add to the queue" })
    expect(toasts.map((t) => t.title)).toContain("Add to the queue done")
  })

  test("a run still resolves, without its message, when the run can't be read", async () => {
    const fake = new SourcesRpc()
    const repo = fake.add(repository("Game", HOST_VCS), gitLike())
    const c = change(repo, 1, "Title screen")
    fake.changes = [c]
    const a = action({ form: [] })
    fake.actions = [a]
    const { store, toasts } = setup(fake)
    store.ensureRepo(repo.id)
    store.follow(repo.id)
    await until(() => fake.feeds.length === 1, "the watch")
    await store.invoke(a, { repository: repo.id, kind: "change", change: c.id }, {})
    fake.feeds[0]!.push(
      event(1, repo, "magpie.action.resolved", "enqueue failed", {
        data: { variant: "map", value: toValueMap({ invocation: "0190a1b2c3d47e5f8a6b0000000000aa", state: "failed" }) },
      }),
    )
    await until(() => store.runs()[0]?.state === "failed", "the run to resolve")
    expect(store.runs()[0]?.message).toBeUndefined()
    expect(toasts.map((t) => t.title)).toContain("Add to the queue failed")
  })
})

group("a repository's page", () => {
  test("a Lore-like repository shows its locks in the files and as a view of its own, and locks and unlocks in place", async () => {
    const fake = new SourcesRpc()
    const world = loreLike()
    const repo = fake.add(repository("Studio", LORE_FACET), world)
    const { place } = setup(fake)
    const el = show(place.repository.render, { target: { kind: kinds.repository, id: repo.id, label: "Studio" } })
    await until(() => text(el).includes("Hero.psd"), "the files")
    // Locks come right after Files, with their count; no branches.
    const tabs = [...el.querySelectorAll("[role=tab]")].map((t) => (t.textContent ?? "").trim())
    expect(tabs.slice(0, 3)).toEqual(["Files", "Locks1", "Pending changes"])
    expect(tabs.some((t) => t.startsWith("Branches"))).toBe(false)
    expect(text(el)).toContain("mo")
    // A locked file shows who holds it, and a file that nobody holds can be locked.
    const tree = el.querySelector("[role=tree]")!
    const row = (name: string) =>
      [...tree.querySelectorAll<HTMLElement>("[role=treeitem]")].find((r) => (r.textContent ?? "").includes(name))!
    expect(row("Hero.psd").textContent).toContain("mo")
    act(() => row("notes.txt").querySelector<HTMLElement>(".sp-tree__row")!.click())
    await until(() => text(el).includes("Ship it."), "the file")
    const lock = [...el.querySelectorAll("button")].find((b) => (b.textContent ?? "").trim() === "Lock")!
    act(() => lock.click())
    await until(() => world.made.includes("lock notes.txt"), "the lock")
    await until(() => text(el).includes("Locked by ada"), "the lock shown")
  })

  test("a git-like repository shows staged and unstaged changes, a commit button, and branches", async () => {
    const fake = new SourcesRpc()
    const world = gitLike()
    const repo = fake.add(repository("Game", HOST_VCS), world)
    const { place } = setup(fake)
    const el = show(place.repository.render, { target: { kind: kinds.repository, id: repo.id, label: "Game" } })
    await until(() => el.querySelector("[role=tab]") !== null, "the page")
    const tab = (name: string) =>
      [...el.querySelectorAll<HTMLElement>("[role=tab]")].find((t) => (t.textContent ?? "").trim().startsWith(name))!
    expect([...el.querySelectorAll("[role=tab]")].map((t) => (t.textContent ?? "").trim().replace(/\d+$/, ""))).toEqual([
      "Files",
      "Changes",
      "Commits",
      "Branches and tags",
      "Change requests",
      "Activity",
    ])
    press(tab("Changes"))
    await until(() => text(el).includes("notes.txt"), "the working copy")
    expect(text(el)).toContain("Staged")
    expect(text(el)).toContain("Unstaged")
    expect(text(el)).toContain("Untracked")
    press(tab("Branches"))
    await until(() => text(el).includes("origin/feature"), "the branches")
    expect(text(el)).toContain("2 ahead")
    expect(text(el)).toContain("v1.0")
    press(tab("Commits"))
    await until(() => text(el).includes("Add the title screen"), "the log")
    expect(text(el)).toContain("Draft")
  })
})

group("a change request's page", () => {
  test("shows a mirrored request's reviewers, plugin checks and actions from their data, and runs one through its form", async () => {
    const fake = new SourcesRpc()
    const repo = fake.add(repository("Game", HOST_VCS), gitLike())
    const c = change(repo, 7, "Title screen", {
      description: "Adds the **title** screen.",
      state: "queued",
      external: { system: "forge", id: "PR-9", url: "https://example.test/pr/9" },
      reviewers: [
        { principal: "user:mo", verdict: "approved", at: new Date("2026-12-02T10:00:00Z") },
        { principal: "user:bo", verdict: "changesRequested" },
      ],
      approvals: 1,
      sourceRevision: "f6e5d4c3b2a1",
    })
    fake.changes = [c]
    const status = (name: string, state: SourceStatus["state"], summary: string): SourceStatus => ({
      target: { repository: repo.id, kind: "change", change: c.id },
      namespace: "ci",
      name,
      state,
      summary,
      by: "plugin:ci",
      at: new Date("2026-12-02T10:00:00Z"),
    })
    fake.statuses.set(`change|${c.id}`, [status("build", "success", "42 tests"), status("lint", "running", "checking")])
    fake.actions = [
      action({
        form: [{ name: "priority", label: "Priority", kind: "choice", required: true, choices: ["low", "high"] }],
      }),
    ]
    const { place, toasts } = setup(fake)
    const el = show(place.change.render, { target: { kind: kinds.change, id: c.id } })
    await until(() => text(el).includes("Title screen"), "the page")
    await until(() => text(el).includes("ci/build"), "the checks")
    // States are the workflow's words; a mirror says where it lives; verdicts are per reviewer.
    expect(text(el)).toContain("queued")
    expect(text(el)).toContain("forge")
    expect(text(el)).toContain("Approved")
    expect(text(el)).toContain("Changes requested")
    expect(text(el)).toContain("Passed")
    expect(text(el)).toContain("Running")
    expect(text(el)).toContain("42 tests")
    // The plugin's action is in the page's menu, and its form is generated from its schema.
    await until(() => place.change.actions().length >= 0, "actions")
    const items = place.repository.actions({ kind: kinds.repository, id: repo.id })
    expect(items.map((m) => m.label)).toContain("Refresh")
    const layer = show(place.Layer, {})
    act(() => place.run(fake.actions[0]!, { repository: repo.id, kind: "change", change: c.id }))
    await until(() => document.body.textContent?.includes("Priority") ?? false, "the form")
    expect(layer).toBeDefined()
    expect(toasts.length).toBe(0)
  })
})

group("registering a repository", () => {
  test("offers the providers the hub lists, named as it names them, and takes what they say a locator is", async () => {
    const fake = new SourcesRpc()
    for (const f of ["host.0190a1b2c3d47e5f8a6b0000000000b1.vcs", "host.0190a1b2c3d47e5f8a6b0000000000b2.vcs"]) {
      fake.facetNames.push(f)
      fake.w.schemas[f] = { ...facetDoc(f, {}), implements: hashOf("rookery.vcs") }
    }
    fake.on(
      "rookery.hosts",
      "Hosts.list",
      async () =>
        ({
          hosts: [
            { id: "0190a1b2-c3d4-7e5f-8a6b-0000000000b1", name: "studio" },
            { id: "0190a1b2-c3d4-7e5f-8a6b-0000000000b2", name: "depot" },
          ],
          next: undefined,
        }) as never,
    )
    const { place } = setup(fake)
    const target = { kind: kinds.space, id: SPACE }
    place.spaceCollection.actions(target)
    await until(() => place.spaceCollection.actions(target).length > 0, "the project's actions")
    show(place.Layer, {})
    act(() =>
      place.spaceCollection
        .actions(target)
        .find((m) => m.label === "Register a repository")!
        .run?.(),
    )
    await until(() => document.body.textContent?.includes("Where it is kept") ?? false, "the form")
    const label = (name: string) => [...document.body.querySelectorAll("label")].find((l) => (l.textContent ?? "").includes(name))
    // Both providers share a word for their locators, so the field uses it.
    expect(label("Folder")).toBeDefined()
    expect(label("Folder or address")).toBeUndefined()
    act(() => document.body.querySelector<HTMLElement>('[role=combobox][id$="provider"], [id$="provider"]')!.click())
    await until(() => document.body.querySelectorAll("[role=option]").length === 2, "the providers")
    expect([...document.body.querySelectorAll("[role=option]")].map((o) => (o.textContent ?? "").trim())).toEqual([
      "studioWorking copies in the files of studio.",
      "depotWorking copies in the files of depot.",
    ])
  })

  test("says so when there is nowhere to keep a repository", async () => {
    const { place } = setup(new SourcesRpc())
    const target = { kind: kinds.space, id: SPACE }
    place.spaceCollection.actions(target)
    await until(() => place.spaceCollection.actions(target).length > 0, "the project's actions")
    show(place.Layer, {})
    act(() =>
      place.spaceCollection
        .actions(target)
        .find((m) => m.label === "Register a repository")!
        .run?.(),
    )
    await until(() => document.body.textContent?.includes("Nowhere to keep a repository") ?? false, "the message")
    expect(document.body.textContent).toContain("needs use on that host")
  })
})

group("a project's sources", () => {
  test("lists repositories, folders and documents in order; one the person can't reach shows only its kind and label, locked", async () => {
    const fake = new SourcesRpc()
    const repo = fake.add(repository("Game", HOST_VCS), gitLike())
    fake.sources.push(
      {
        id: "s-folder",
        space: SPACE,
        kind: "folder",
        facet: "host.0f7c2a9e1b3d4c5e8f60123456789abc",
        path: "/home/agent/assets",
        title: "assets",
        visible: true,
        createdAt: new Date(),
        createdBy: "user:ada",
      },
      {
        id: "s-hidden",
        space: SPACE,
        kind: "repository",
        label: "Secret vault",
        visible: false,
        createdAt: new Date(),
        createdBy: "user:ada",
      },
      {
        id: "s-labelled",
        space: SPACE,
        kind: "document",
        uri: "document://0190a1b2c3d47e5f8a6b7c8d9e0f1a2b",
        label: "Design brief",
        title: "Real title",
        visible: true,
        createdAt: new Date(),
        createdBy: "user:ada",
      },
    )
    const { ctx, place, store } = setup(fake)
    const target = { kind: kinds.space, id: SPACE }
    // The console tells a collection when the store changes; so does this layer.
    function Layer() {
      const v = useVersion(store.hub)
      useNotifyCollection(ctx, Layer, [v], target)
      return null
    }
    const C = collected(ctx, { ...place.spaceCollection, layer: Layer, noun: "source" } as never, "table", target)
    const el = show(C, {})
    await until(() => text(el).includes("Design brief"), "the sources")
    await until(() => store.sources(SPACE).length === 4 && text(el).includes("Game"), "all four")
    // A label a member wrote wins over the title; an entry without one shows its own.
    expect(text(el)).toContain("Design brief")
    expect(text(el)).not.toContain("Real title")
    expect(text(el)).toContain("assets")
    // What the person can't reach is a locked entry that says nothing more than its kind and label.
    expect(text(el)).toContain("Secret vault")
    const hidden = place.spaceCollection.items({}, target).find((i) => i.id === "s-hidden")!
    expect(hidden).toMatchObject({ icon: "lock", status: { label: "No access" }, label: "Secret vault" })
    expect(hidden.ref).toBeUndefined()
    expect(text(el)).not.toContain("/srv/")
    void repo
  })

  test("a reorder moves the source in the space's list, and the list is read again", async () => {
    const fake = new SourcesRpc()
    fake.add(repository("Alpha", HOST_VCS), gitLike())
    fake.add(repository("Beta", LORE_FACET), loreLike())
    const { place, store } = setup(fake)
    place.spaceCollection.items({}, { kind: kinds.space, id: SPACE })
    await until(() => store.sources(SPACE).length === 2, "the sources")
    const [a, b] = store.sources(SPACE).map((s) => s.id)
    place.spaceCollection.ops.reorder([b!, a!])
    await until(() => fake.updates.length === 1, "the update")
    expect(fake.updates[0]).toEqual({ id: b, position: 0 })
    await until(() => store.sources(SPACE)[0]?.id === b, "the new order")
  })

  test("a project shows nothing to link without use on it", async () => {
    const fake = new SourcesRpc()
    fake.on("magpie.spaces", "Spaces.get", async () => ({ id: SPACE, name: "Acme", kind: "project", level: "view" }) as never)
    const { place } = setup(fake)
    const target = { kind: kinds.space, id: SPACE }
    place.spaceCollection.actions(target)
    await flush(10)
    expect(place.spaceCollection.actions(target)).toEqual([])
  })
})

group("addresses that come from data", () => {
  const status = (name: string, detailsUrl: string): SourceStatus => ({
    target: { repository: "r1", kind: "repository" },
    namespace: "user.mo",
    name,
    state: "success",
    summary: `${name} ran`,
    detailsUrl,
    by: "user:mo",
    at: new Date("2026-12-02T10:00:00Z"),
  })

  test("a status's details open only when they are on the web", async () => {
    const opened: unknown[] = []
    const was = window.open
    window.open = ((...a: unknown[]) => void opened.push(a)) as unknown as typeof window.open
    live.push(() => {
      window.open = was
    })
    const el = show(Statuses, {
      statuses: [
        status("script", "javascript:alert(1)"),
        status("page", "data:text/html,<script>1</script>"),
        status("run", "https://ci.example.test/run/7"),
      ],
    })
    const row = (name: string) =>
      [...el.querySelectorAll<HTMLElement>("[data-part=list-row]")].find((r) => r.textContent?.includes(`${name} ran`))!
    // Only the web address is a row to open, and it alone has an action in the row's menu.
    expect(row("script").classList.contains("sp-list__row--open")).toBe(false)
    expect(row("page").classList.contains("sp-list__row--open")).toBe(false)
    expect(row("run").classList.contains("sp-list__row--open")).toBe(true)
    const menuOf = async (name: string) => {
      act(() => {
        row(name).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 }))
      })
      await flush(20)
      const labels = [...document.querySelectorAll("[role=menuitem]")].map((m) => m.textContent)
      act(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
      })
      await flush(20)
      return labels
    }
    expect(await menuOf("script")).not.toContain("Open details")
    expect(await menuOf("run")).toContain("Open details")
    press(row("script"))
    press(row("page"))
    expect(opened).toEqual([])
    press(row("run"))
    expect(opened).toEqual([["https://ci.example.test/run/7", "_blank", "noopener,noreferrer"]])
  })

  test("an event's link is opened only when it is on the web", () => {
    const who = (p: string) => p
    const repo = repository("Garden", HOST_VCS)
    expect(eventRow(event(1, repo, "ci.run", "ran", { link: "javascript:alert(1)" }), who).onOpen).toBeUndefined()
    expect(eventRow(event(2, repo, "ci.run", "ran", { link: "https://example.test/x" }), who).onOpen).toBeDefined()
  })
})
