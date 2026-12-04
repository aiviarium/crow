import { describe, expect, test } from "bun:test"
import type { HubPrefs } from "@crow/kit"
import { Api, type Setting } from "../src/api"
import type { Ctx } from "../src/views/common"
import { provideHubPrefs, uiKeys } from "../src/views/prefs"
import { listedSetting, settingsCategories } from "../src/views/settings"
import { FakeRpc } from "./fake"
import { NS, testUi } from "./render"

/** A hub whose Rookery declares rookery.ui.navigation for the person, and keeps what is set in memory. */
function hub(declared = true) {
  const fake = new FakeRpc()
  const kept = new Map<string, Setting["value"]>()
  const decl = (key: string, scopes: string[]) =>
    ({ namespace: "rookery", key, declaration: { title: key, type: "json", choices: [], scopes } }) as unknown as Setting
  const list = () => [
    decl("rookery.timezone", []),
    ...(declared
      ? [
          decl("rookery.ui.navigation", ["user"]),
          decl("rookery.ui.shared", ["space"]),
          decl("rookery.ui.project", ["space", "member"]),
        ]
      : []),
  ]
  // A value by key, scope and space; a read resolves the person's in the space, then theirs, then the space's.
  const at = (key: string, scope: string, space?: string) => `${key}|${scope}|${space ?? ""}`
  fake.on("rookery.settings", "Settings.list", (() => list()) as never)
  fake.on("rookery.settings", "Settings.get", ((r: { key: string; space?: string }) => {
    const member = r.space ? kept.get(at(r.key, "member", r.space)) : undefined
    const space = r.space ? kept.get(at(r.key, "space", r.space)) : undefined
    return {
      namespace: "rookery",
      key: r.key,
      value: member ?? kept.get(at(r.key, "user")) ?? space,
      layers: r.space ? [{ scope: "space", space: r.space, set: space !== undefined, value: space, locked: false }] : [],
    }
  }) as never)
  fake.on("rookery.settings", "Settings.set", ((r: { key: string; value: Setting["value"]; scope: string; space?: string }) => {
    kept.set(at(r.key, r.scope, r.space), r.value)
    return null
  }) as never)
  fake.on("rookery.settings", "Settings.reset", ((r: { key: string; scope: string; space?: string }) => {
    kept.delete(at(r.key, r.scope, r.space))
    return null
  }) as never)
  const ctx: Ctx = { api: new Api(fake), ui: testUi().ui, ns: NS }
  return { ctx, kept, fake }
}

const settled = () => new Promise<void>((r) => setTimeout(r, 0))

describe("the person's settings for the client", () => {
  test("offers the client's keys the hub declares for the person, and keeps values there", async () => {
    const { ctx, kept } = hub()
    let prefs: HubPrefs | undefined
    const p = provideHubPrefs(ctx, (x) => {
      prefs = x
      return () => (prefs = undefined)
    })
    await settled()
    expect(prefs?.has("navigation")).toBe(true)
    expect(prefs?.has("shared")).toBe(false)
    expect(await prefs!.get("navigation")).toBeUndefined()
    await prefs!.set("navigation", { pinned: ["acme.people"], hidden: [] })
    expect(kept.get("rookery.ui.navigation|user|")).toEqual({
      variant: "map",
      value: {
        pinned: { variant: "list", value: [{ variant: "text", value: "acme.people" }] },
        hidden: { variant: "list", value: [] },
      },
    })
    expect(await prefs!.get("navigation")).toEqual({ pinned: ["acme.people"], hidden: [] })
    await expect(prefs!.set("shared", 1)).rejects.toThrow()
    p.dispose()
    expect(prefs).toBeUndefined()
  })

  test("offers nothing on a hub that declares none, so the shell keeps the arrangement on the device", async () => {
    const { ctx } = hub(false)
    let offered = false
    provideHubPrefs(ctx, () => {
      offered = true
      return () => {}
    })
    await settled()
    expect(offered).toBe(false)
    expect(uiKeys([])).toEqual(new Map())
  })

  test("keeps a person's value in a space and the space's shared one, and takes the person's away", async () => {
    const { ctx, kept } = hub()
    let prefs: HubPrefs | undefined
    provideHubPrefs(ctx, (x) => {
      prefs = x
      return () => {}
    })
    await settled()
    const mine = { space: "s1" }
    const shared = { space: "s1", shared: true }
    expect([prefs!.has("project", mine), prefs!.has("project", shared), prefs!.has("project")]).toEqual([true, true, false])
    await prefs!.set("project", [{ id: "a", zone: "grid" }], shared)
    expect(kept.has("rookery.ui.project|space|s1")).toBe(true)
    // With nothing of their own, the person gets the space's.
    expect(await prefs!.get("project", mine)).toEqual([{ id: "a", zone: "grid" }])
    await prefs!.set("project", [], mine)
    expect(await prefs!.get("project", mine)).toEqual([])
    expect(await prefs!.get("project", shared)).toEqual([{ id: "a", zone: "grid" }])
    await prefs!.reset!("project", mine)
    expect(kept.has("rookery.ui.project|member|s1")).toBe(false)
    expect(await prefs!.get("project", mine)).toEqual([{ id: "a", zone: "grid" }])
  })

  test("leaves the client's settings out of Settings", () => {
    expect(listedSetting({ namespace: "rookery", key: "rookery.ui.navigation" })).toBe(false)
    expect(listedSetting({ namespace: "rookery", key: "rookery.timezone" })).toBe(true)
    const cats = settingsCategories(NS, [
      {
        namespace: "rookery",
        settings: [{ namespace: "rookery", key: "rookery.ui.navigation", declaration: { category: "Client" } }] as never,
      },
    ])
    expect(cats).toEqual([])
  })
})
