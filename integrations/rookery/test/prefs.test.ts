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
    ...(declared ? [decl("rookery.ui.navigation", ["user"]), decl("rookery.ui.shared", ["space"])] : []),
  ]
  fake.on("rookery.settings", "Settings.list", (() => list()) as never)
  fake.on("rookery.settings", "Settings.get", ((r: { key: string }) => ({
    namespace: "rookery",
    key: r.key,
    value: kept.get(r.key),
  })) as never)
  fake.on("rookery.settings", "Settings.set", ((r: { key: string; value: Setting["value"]; scope: string }) => {
    if (r.scope !== "user") throw new Error("only the person's")
    kept.set(r.key, r.value)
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
    expect(kept.get("rookery.ui.navigation")).toEqual({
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
    expect(uiKeys([])).toEqual(new Set())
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
