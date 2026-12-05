import { expect, describe as group, test } from "bun:test"
import type { Setting, SettingScope, Space } from "@crow/console/api"
import { avatarProblem } from "../src/avatar"
import { hubName } from "../src/views/hubname"
import { spaceResource, spaceTree } from "../src/views/projects"
import { fieldOf, layerChoices, layerName, spaceChain, winner } from "../src/views/settings"

group("hub name", () => {
  const ctx = (saved: string, calls: unknown[]) =>
    ({
      api: {
        has: () => true,
        settings: {
          get: async () => ({
            namespace: "magpie",
            key: "magpie.name",
            value: saved ? { variant: "text", value: saved } : undefined,
          }),
          set: async (...a: unknown[]) => void calls.push(["set", ...a]),
          reset: async (...a: unknown[]) => void calls.push(["reset", ...a]),
        },
      },
      ui: { prompt: async () => "  Cloud  ", toast: () => {} },
      ns: "magpie",
    }) as never

  test("gives the saved name to the hub, and reads it again on refresh", async () => {
    const names: string[] = []
    const calls: unknown[] = []
    const n = hubName(ctx("Home", calls), (x) => names.push(x))
    await Promise.resolve()
    await Promise.resolve()
    expect(names).toEqual(["Home"])
    n.refresh()
    await Promise.resolve()
    await Promise.resolve()
    expect(names).toEqual(["Home", "Home"])
  })

  test("behind a peer prefix reads nothing, since it names no hub", async () => {
    const calls: unknown[] = []
    hubName(ctx("Home", calls), undefined).refresh()
    await Promise.resolve()
    expect(calls).toEqual([])
  })
})

group("scoped settings", () => {
  const sp = (id: string, name: string, parent?: string) =>
    ({
      id,
      name,
      parent,
      slug: id,
      kind: "project",
      owner: "user:a",
      personal: false,
      createdAt: new Date(),
      level: "manage",
    }) as Space
  const spaces = [sp("t", "Team"), sp("p", "Project", "t"), sp("s", "Sub", "p"), sp("o", "Other")]

  test("a space's chain runs from the outermost in", () => {
    expect(spaceChain(spaces, "s").map((s) => s.id)).toEqual(["t", "p", "s"])
    expect(spaceChain(spaces, "nope")).toEqual([])
  })
  test("the picker lists the most personal layer first", () => {
    const c = layerChoices({ space: "s" }, spaceChain(spaces, "s"))
    expect(c.map((x) => x.label)).toEqual(["You in Sub", "You", "Sub", "Project", "Team", "Server"])
    expect(layerChoices({}, []).map((x) => x.scope)).toEqual(["user", "global"])
  })
  test("a value comes from the last layer set, unless a lock before it holds", () => {
    const l = (scope: SettingScope, set: boolean, locked = false, space?: string) => ({ scope, set, locked, space })
    const s = (layers: ReturnType<typeof l>[]) => ({ namespace: "n", key: "n.k", layers }) as Setting
    expect(winner(s([l("global", true), l("space", true, false, "p"), l("user", true)]))?.scope).toBe("user")
    expect(winner(s([l("global", true), l("space", true, true, "p"), l("user", true)]))?.space).toBe("p")
    expect(winner(s([l("global", false), l("user", false)]))).toBeUndefined()
    // The server's config fixes a value over every layer, and names itself.
    const fixed = winner(s([l("fixed", true, true), l("global", true), l("user", true)]))
    expect(fixed?.scope).toBe("fixed")
    expect(layerName(fixed!, [])).toBe("the server's config")
    expect(winner(s([l("deployment", true), l("user", false)]))?.scope).toBe("deployment")
  })
  test("each type gets its control", () => {
    const of = (type: string, choices: string[] = []) =>
      fieldOf({ namespace: "n", key: "n.k", declaration: { title: "K", type, choices, scopes: [] } } as Setting)
    expect(of("integer")).toMatchObject({ kind: "number", step: 1 })
    expect(of("enum", ["a", "b"]).options).toHaveLength(2)
    expect(of("text").kind).toBe("longtext")
    expect(of("secret").kind).toBe("secret")
  })
  test("spaces in tree order, with their depth", () => {
    expect(spaceTree(spaces).map((r) => `${r.depth}${r.space.id}`)).toEqual(["0o", "0t", "1p", "2s"])
    expect(spaceResource("0190-ab")).toBe("space://0190ab")
  })
})

test("avatarProblem allows the picture types the server takes, up to 1 MiB", () => {
  expect(avatarProblem({ type: "image/png", size: 1000 })).toBeUndefined()
  expect(avatarProblem({ type: "IMAGE/JPEG", size: 1 << 20 })).toBeUndefined()
  expect(avatarProblem({ type: "image/svg+xml", size: 10 })).toBeDefined()
  expect(avatarProblem({ type: "image/webp", size: (1 << 20) + 1 })).toBeDefined()
})
