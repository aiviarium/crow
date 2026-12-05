import { afterEach, expect, describe as group, test } from "bun:test"
import { Api } from "@crow/console/api"
import { principalLabel } from "@crow/console/format"
import { Code, RpcError } from "@crow/console/rpc"
import { FakeRpc, HOST_HEX } from "@crow/console/test/fake"
import { button, choose, collected, type Drawn, draw, fill, fire, NS, testUi, text, until } from "@crow/console/test/render"
import { root } from "@crow/kit"
import { accessPlace, GrantsEditor } from "../src/views/access"
import { projectsPlace, spaceResource } from "../src/views/projects"
import { SettingsPage, settingsCategories, settingsPages, settingsPlace } from "../src/views/settings"

let drawn: Drawn[] = []
const keep = (d: Drawn) => {
  drawn.push(d)
  return d
}
afterEach(() => {
  for (const d of drawn) d.dispose()
  drawn = []
  document.body.innerHTML = ""
})

function submit(scope: ParentNode, label?: string) {
  const forms = [...scope.querySelectorAll("form")]
  const form = label ? forms.find((f) => text(f).includes(label)) : forms.at(-1)
  if (!form) throw new Error(`no form${label ? ` with ${label}` : ""}`)
  fire(form, new Event("submit", { bubbles: true, cancelable: true }))
}

group("access", () => {
  test("people and groups", async () => {
    const d = keep(draw((c) => collected(c, accessPlace(c).people)))
    await until(() => text(d.el).includes("Ada"), "the people")
    const g = keep(draw((c) => collected(c, { ...accessPlace(c).groups, noun: "group" })))
    await until(() => text(g.el).includes("ops"), "the groups")
    expect(text(g.el)).toContain("built in")
    expect(() => button(g.el, "New group")).not.toThrow()
  })
  test("people from the identity provider", async () => {
    const d = keep(draw((c) => collected(c, accessPlace(c).people)))
    await until(() => text(d.el).includes("eve@example.com"), "the accounts")
    expect(text(d.el)).toContain("invited")
    expect(text(d.el)).toContain("ada@example.com")
    expect(() => button(d.el, "Add person")).not.toThrow()
  })
  test("people with another OIDC provider", async () => {
    const fake = new FakeRpc()
    fake.w.accounts = null
    const d = keep(draw((c) => collected(c, accessPlace(c).people), {}, fake))
    await until(() => text(d.el).includes("Ada"), "the people")
    expect(text(d.el)).not.toContain("Add person")
  })
  test("a group's members, and adding someone", async () => {
    const fake = new FakeRpc()
    const target = { kind: `${NS}.group`, id: "g-admin", label: "admin" }
    const d = keep(draw((c) => collected(c, accessPlace(c).members, "table", target), {}, fake))
    await until(() => text(d.el).includes("Ada"), "the members")
    button(d.el, "Add someone").click()
    const dlg = () => document.body.querySelector(".sp-dialog") as HTMLElement
    await until(() => !!dlg()?.querySelector("form"), "the dialog")
    // The label reads "Person *": the field is required.
    await choose(dlg(), "Person *", `Mo (${principalLabel("user:mo")})`)
    submit(dlg())
    await until(() => fake.w.members["g-admin"]!.includes("u-mo"), "the member added")
    await until(() => text(d.el).includes("Mo"), "the member listed")
  })
  test("grants on a resource chosen on Grants", async () => {
    const fake = new FakeRpc()
    const resource = `host://${HOST_HEX}`
    fake.w.grants.push({ resource, principal: "user:mo", level: "use", createdBy: "user:ada", createdAt: new Date() } as never)
    const d = keep(draw((c) => collected(c, accessPlace(c).grants), {}, fake))
    expect(() => button(d.el, "Grant")).toThrow()
    Object.assign(d.ctx.ui, { prompt: async () => resource })
    button(d.el, "Show grants on…").click()
    await until(() => text(d.el).includes("Mo") && text(d.el).includes(resource), "the grants")
    expect(() => button(d.el, "Grant")).not.toThrow()
  })
  test("grants on a host", async () => {
    const fake = new FakeRpc()
    const resource = `host://${HOST_HEX}`
    const d = keep(draw((c) => () => <GrantsEditor ctx={c} resource={resource} />, {}, fake))
    await until(() => text(d.el).includes("No grants"), "the empty grants")
    button(d.el, "Grant").click()
    await until(() => !!document.body.querySelector(".sp-dialog form"), "the grant dialog")
    fill(document.body.querySelector(".sp-dialog") as Element, "Who", "mo")
    submit(document.body.querySelector(".sp-dialog") as Element)
    await until(() => fake.w.grants.length === 1, "the grant")
    expect(fake.w.grants[0]).toMatchObject({ resource, principal: "user:mo", level: "use" })
    await until(() => text(d.el).includes("Mo"), "the grant listed")
  })
  test("a space's members are the grants on it", async () => {
    const fake = new FakeRpc()
    const target = { kind: `${NS}.space`, id: "0000-1111", label: "Rook" }
    const d = keep(draw((c) => collected(c, projectsPlace(c).members, "table", target), {}, fake))
    button(d.el, "Grant").click()
    await until(() => !!document.body.querySelector(".sp-dialog form"), "the grant dialog")
    fill(document.body.querySelector(".sp-dialog") as Element, "Who", "mo")
    submit(document.body.querySelector(".sp-dialog") as Element)
    await until(() => fake.w.grants.length === 1, "the grant")
    expect(fake.w.grants[0]).toMatchObject({ resource: spaceResource(target.id), principal: "user:mo" })
    await until(() => text(d.el).includes("Mo"), "the member listed")
  })
})

group("settings", () => {
  const text_ = (value: string) => ({ variant: "text" as const, value })
  const decl = (title: string, category: string) => ({ title, type: "text", choices: [], scopes: [], category })
  /** A time zone a person and a machine may set (the person has), and a name only the server may. */
  const settingsAt = (host?: string) => {
    const tz = [
      { scope: "global", set: false },
      ...(host ? [{ scope: "host", host, set: false }] : []),
      { scope: "user", set: true, value: text_("Europe/Berlin") },
    ]
    return [
      {
        namespace: "magpie",
        key: "tz",
        value: text_("Europe/Berlin"),
        from: "user",
        declaration: decl("Time zone", "Region"),
        layers: tz,
        editable: tz,
      },
      {
        namespace: "magpie",
        key: "locale",
        declaration: decl("Language", "Region"),
        layers: [{ scope: "global", set: false }],
        editable: [{ scope: "global", set: false }],
      },
      {
        namespace: "magpie",
        key: "name",
        declaration: decl("Name", "Server"),
        layers: [{ scope: "global", set: false }],
        editable: [{ scope: "global", set: false }],
      },
    ]
  }
  const withSettings = () => {
    const fake = new FakeRpc()
    fake.on("magpie.settings", "Settings.namespaces", () => [{ namespace: "magpie" }] as never)
    fake.on("magpie.settings", "Settings.list", ((r: { host?: string }) => settingsAt(r.host)) as never)
    return fake
  }
  const region = (fake = withSettings()) =>
    keep(draw((c) => (p) => <SettingsPage ctx={c} namespace="magpie" category="Region" {...p} />, {}, fake))
  afterEach(() => settingsPlace({}))

  test("a page for each category, found by its settings' names", () => {
    const cats = settingsCategories(NS, [
      { namespace: "magpie", settings: settingsAt() as never },
      { namespace: "incus", settings: [{ namespace: "incus", key: "incus.pool" }] as never },
    ])
    expect(cats.map((c) => c.label)).toEqual(["Region", "Server", "incus"])
    expect(cats[0]!.keywords).toEqual(expect.arrayContaining(["Time zone", "tz", "Language"]))
    expect(cats[0]!.icon).toBe("globe")
    expect(new Set(cats.map((c) => c.id)).size).toBe(3)
  })

  test("a namespace that fails to list keeps its page, which says why; the others are not hidden", async () => {
    const fake = new FakeRpc()
    fake.on(
      "magpie.settings",
      "Settings.namespaces",
      () => [{ namespace: "magpie" }, { namespace: "backup" }, { namespace: "incus" }] as never,
    )
    fake.on("magpie.settings", "Settings.list", ((r: { namespace: string }) => {
      if (r.namespace === "backup") throw new RpcError(Code.unavailable, "the plugin is restarting")
      if (r.namespace === "incus") throw new RpcError(Code.notFound, "incus declares no settings")
      return settingsAt()
    }) as never)
    const { ui, toasts, dispose } = testUi()
    const ctx = { api: new Api(fake), ui, ns: NS }
    const pages = settingsPages(ctx, "hub", 10)
    await pages.sync()
    const ids = root.contributions.nodes.list().map((n) => n.id)
    expect(ids).toEqual(expect.arrayContaining([`${NS}.settings.magpie.region`, `${NS}.settings.backup.general`]))
    // A namespace that declares nothing has nothing to show a page for.
    expect(ids.some((i) => i.includes(".settings.incus."))).toBe(false)
    expect(toasts).toEqual([])
    pages.dispose()
    dispose()
  })

  test("a list of namespaces that can't be read is said once, and the next read tries again", async () => {
    const fake = new FakeRpc()
    let failing = true
    fake.on("magpie.settings", "Settings.namespaces", (() => {
      if (failing) throw new RpcError(Code.unavailable, "the hub is restarting")
      return [{ namespace: "magpie" }]
    }) as never)
    fake.on("magpie.settings", "Settings.list", (() => settingsAt()) as never)
    const { ui, toasts, dispose } = testUi()
    const ctx = { api: new Api(fake), ui, ns: NS }
    const pages = settingsPages(ctx, "hub", 10)
    await pages.sync()
    await pages.sync()
    expect(toasts.map((t) => t.title)).toEqual(["Settings could not be read"])
    failing = false
    await pages.sync()
    expect(pages.first()).toBeDefined()
    pages.dispose()
    dispose()
  })

  test("a category at the person's level: what it can set there, a bar on what is set", async () => {
    settingsPlace({})
    const d = region()
    await until(() => text(d.el).includes("Time zone"), "the settings")
    // Only what the level can set, and only this category: the language and the name are the server's.
    expect(text(d.el)).not.toContain("Language")
    expect(text(d.el)).not.toContain("Name")
    expect(d.el.querySelector(".sp-setting-row[data-modified]")?.textContent).toContain("Time zone")
    expect(d.el.querySelector(".rk-set__scope, .rk-set__toc")).toBeNull()
  })
})
