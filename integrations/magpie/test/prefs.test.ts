import { describe, expect, test } from "bun:test"
import { Api, type Setting } from "@crow/console/api"
import { Code, RpcError } from "@crow/console/rpc"
import { FakeRpc } from "@crow/console/test/fake"
import { NS, testUi } from "@crow/console/test/render"
import type { HubPrefs } from "@crow/kit"
import type { Ctx } from "../src/ctx"
import { provideHubPrefs } from "../src/views/prefs"
import { listedSetting, settingsCategories } from "../src/views/settings"

/** A hub whose Rookery keeps clients' values under its client prefix (or doesn't), in memory. */
function hub(clients = true) {
  const fake = new FakeRpc()
  const kept = new Map<string, Setting["value"]>()
  const known = (key: string) => {
    if (!(clients && key.startsWith("client."))) throw new RpcError(Code.notFound, `rookery declares no setting ${key}`)
  }
  // A value by key, scope and space; a read resolves the person's in the space, then theirs, then the space's.
  const at = (key: string, scope: string, space?: string) => `${key}|${scope}|${space ?? ""}`
  fake.on("magpie.settings", "Settings.get", ((r: { key: string; space?: string }) => {
    known(r.key)
    const member = r.space ? kept.get(at(r.key, "member", r.space)) : undefined
    const space = r.space ? kept.get(at(r.key, "space", r.space)) : undefined
    return {
      namespace: "magpie",
      key: r.key,
      value: member ?? kept.get(at(r.key, "user")) ?? space,
      layers: r.space ? [{ scope: "space", space: r.space, set: space !== undefined, value: space, locked: false }] : [],
    }
  }) as never)
  fake.on("magpie.settings", "Settings.set", ((r: { key: string; value: Setting["value"]; scope: string; space?: string }) => {
    known(r.key)
    kept.set(at(r.key, r.scope, r.space), r.value)
    return null
  }) as never)
  fake.on("magpie.settings", "Settings.reset", ((r: { key: string; scope: string; space?: string }) => {
    known(r.key)
    kept.delete(at(r.key, r.scope, r.space))
    return null
  }) as never)
  const ctx: Ctx = { api: new Api(fake), ui: testUi().ui, ns: NS }
  return { ctx, kept, fake }
}

const settled = () => new Promise<void>((r) => setTimeout(r, 0))

describe("the person's settings for the client", () => {
  test("keeps the person's values under client.crow. on a hub with the client prefix", async () => {
    const { ctx, kept } = hub()
    let prefs: HubPrefs | undefined
    const p = provideHubPrefs(ctx, (x) => {
      prefs = x
      return () => (prefs = undefined)
    })
    await settled()
    expect(prefs?.has("navigation")).toBe(true)
    expect(prefs?.has("home")).toBe(true)
    expect(await prefs!.get("navigation")).toBeUndefined()
    await prefs!.set("navigation", { pinned: ["acme.people"], hidden: [] })
    expect(kept.get("client.crow.navigation|user|")).toEqual({
      variant: "map",
      value: {
        pinned: { variant: "list", value: [{ variant: "text", value: "acme.people" }] },
        hidden: { variant: "list", value: [] },
      },
    })
    expect(await prefs!.get("navigation")).toEqual({ pinned: ["acme.people"], hidden: [] })
    // A space's value needs the space.
    await expect(prefs!.set("project", 1, { shared: true })).rejects.toThrow()
    p.dispose()
    expect(prefs).toBeUndefined()
  })

  test("offers nothing on a hub without the client prefix, so the shell keeps the arrangement on the device", async () => {
    const { ctx } = hub(false)
    let offered = false
    provideHubPrefs(ctx, () => {
      offered = true
      return () => {}
    })
    await settled()
    expect(offered).toBe(false)
  })

  test("offers nothing, and asks nothing, on a hub that has no magpie.settings facet", async () => {
    const fake = new FakeRpc()
    const ctx: Ctx = { api: new Api(fake), ui: testUi().ui, ns: NS }
    let offered = false
    const p = provideHubPrefs(ctx, () => {
      offered = true
      return () => {}
    })
    await settled()
    p.refresh()
    await settled()
    expect(offered).toBe(false)
    p.dispose()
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
    expect([prefs!.has("project", mine), prefs!.has("project", shared), prefs!.has("project", { shared: true })]).toEqual([
      true,
      true,
      false,
    ])
    await prefs!.set("project", [{ id: "a", zone: "grid" }], shared)
    expect(kept.has("client.crow.project|space|s1")).toBe(true)
    // With nothing of their own, the person gets the space's.
    expect(await prefs!.get("project", mine)).toEqual([{ id: "a", zone: "grid" }])
    await prefs!.set("project", [], mine)
    expect(await prefs!.get("project", mine)).toEqual([])
    expect(await prefs!.get("project", shared)).toEqual([{ id: "a", zone: "grid" }])
    await prefs!.reset!("project", mine)
    expect(kept.has("client.crow.project|member|s1")).toBe(false)
    expect(await prefs!.get("project", mine)).toEqual([{ id: "a", zone: "grid" }])
  })

  test("leaves what clients keep out of Settings", () => {
    expect(listedSetting({ namespace: "magpie", key: "client.crow.navigation" })).toBe(false)
    expect(listedSetting({ namespace: "magpie", key: "magpie.timezone" })).toBe(true)
    const cats = settingsCategories(NS, [
      {
        namespace: "magpie",
        settings: [{ namespace: "magpie", key: "client.crow.home", declaration: { category: "Client" } }] as never,
      },
    ])
    expect(cats).toEqual([])
  })
})
