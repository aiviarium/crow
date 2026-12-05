import { afterEach, expect, describe as group, test } from "bun:test"
import { root } from "@crow/kit"
import { act } from "react"
import { Api, type HostInfo } from "../src/api"
import { registerConsole } from "../src/app"
import { principalLabel } from "../src/format"
import { load } from "../src/load"
import { Code, RpcError } from "../src/rpc"
import { accessPlace, GrantsEditor } from "../src/views/access"
import { Definition, Permissions } from "../src/views/definition"
import { hostViews } from "../src/views/host"
import { hostsPlace, hostsStore } from "../src/views/hosts"
import { auditPlace, jobsPlace, jobView } from "../src/views/jobs"
import { machinesPlace, provisionersPlace } from "../src/views/machines"
import { meshInvitesPlace, meshMembersPlace, meshPlace } from "../src/views/mesh"
import { FacetMethods } from "../src/views/methods"
import { overviewPlace } from "../src/views/overview"
import { pluginsPlace, pluginView } from "../src/views/plugins"
import { profileView } from "../src/views/profile"
import { projectsPlace, spaceResource } from "../src/views/projects"
import { ProcessOutput, sessionPage } from "../src/views/session"
import { SettingsPage, settingsCategories, settingsPages, settingsPlace } from "../src/views/settings"
import { facetOf as facetDoc } from "./facets"
import { FakeRpc, HOST_HEX, HOST_ID, hostFilesAsSchema, PROV_FACET } from "./fake"
import {
  button,
  choose,
  collected,
  type Drawn,
  draw,
  fakeHost,
  fill,
  fire,
  flush,
  isOn,
  menuItem,
  NS,
  namedSwitch,
  press,
  setValue,
  testUi,
  text,
  toggle,
  until,
} from "./render"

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

const places = { hosts: `${NS}.hosts`, jobs: `${NS}.jobs` }

function submit(scope: ParentNode, label?: string) {
  const forms = [...scope.querySelectorAll("form")]
  const form = label ? forms.find((f) => text(f).includes(label)) : forms.at(-1)
  if (!form) throw new Error(`no form${label ? ` with ${label}` : ""}`)
  fire(form, new Event("submit", { bubbles: true, cancelable: true }))
}

group("registration", () => {
  test("nodes, pages and panels under the module's namespace", () => {
    const h = fakeHost()
    const { ui, dispose } = testUi()
    registerConsole(ui, new Api(new FakeRpc()), NS)
    const nodes = root.contributions.nodes.list().filter((n) => n.id.startsWith(`${NS}.`))
    const ids = nodes.map((n) => n.id)
    expect(ids).toEqual(
      expect.arrayContaining(["overview", "hosts", "machines", "projects", "people", "jobs", "plugins"].map((x) => `${NS}.${x}`)),
    )
    expect(ids).toContain(`${NS}.host.sessions`)
    expect(ids).toContain(`${NS}.session.terminal`)
    // Settings are one page, at any level: no machine or space has a settings page of its own.
    expect(ids).not.toContain(`${NS}.space.settings`)
    expect(ids).not.toContain(`${NS}.host.settings`)
    // Every page of a thing is for one of the module's own kinds.
    for (const n of nodes) if (n.for) expect(n.for.startsWith(`${NS}.`)).toBe(true)
    // Its overview, hosts and settings join the hub's own screens.
    const at = (id: string) => nodes.find((n) => n.id === `${NS}.${id}`)!
    expect(at("overview").in).toBe("settings")
    expect(at("hosts").in).toBe("nodes")
    h.dispose()
    dispose()
  })
  test("the nav model: collections, sections, a host's page groups, panels, and no commands to go places", () => {
    const { ui, dispose: h } = testUi()
    registerConsole(ui, new Api(new FakeRpc()), NS)
    const nodes = () => root.contributions.nodes.list().filter((n) => n.id.startsWith(`${NS}.`))
    const inGroup = (g: string) =>
      nodes()
        .filter((n) => n.group === g && !n.for)
        .map((n) => n.label)
    // Who may use the hub, and what happened on it, are sections.
    expect(inGroup("Team")[0]).toBe("People")
    expect(inGroup("Activity")[0]).toBe("Jobs")
    // Hosts, machines and projects are collections whose items are things to be in.
    for (const id of ["hosts", "machines", "projects"]) {
      const n = nodes().find((x) => x.id === `${NS}.${id}`)!
      expect(n.kind).toBe("collection")
    }
    // Every host page is in one of its three groups, each group's pages together.
    const groups = nodes()
      .filter((n) => n.for === `${NS}.host`)
      .map((n) => n.group)
    expect(groups.every(Boolean)).toBe(true)
    expect([...new Set(groups)]).toEqual(["Use", "Run", "Set up"])
    expect(nodes().some((n) => n.for === `${NS}.folder`)).toBe(true)
    expect(root.contributions.panels.list().map((p) => p.id)).toEqual(expect.arrayContaining([`${NS}.file`, `${NS}.unit`]))
    // The palette lists destinations already.
    expect(root.contributions.commands.list().filter((c) => c.id.startsWith(`${NS}.go.`))).toEqual([])
    h()
  })
  test("a module may not register outside its namespace", () => {
    const { ui } = testUi()
    expect(() => registerConsole(ui, new Api(new FakeRpc()), "rookery.other")).toThrow()
  })
})

group("overview", () => {
  test("counts and failed jobs", async () => {
    const d = keep(draw((c) => overviewPlace(c, places)))
    await until(() => text(d.el).includes("web-1"), "the host")
    expect(text(d.el)).toContain("host.apply")
    expect(text(d.el)).toContain("Failed today")
  })
  test("says so without rookery.console", async () => {
    const d = keep(draw((c) => overviewPlace(c, places), {}, new FakeRpc(undefined, ["rookery.hosts"])))
    expect(text(d.el)).toContain("not available")
  })
  test("says what is wrong with the hub's interfaces: an error as danger, a warning quietly", async () => {
    const fake = new FakeRpc()
    fake.w.schemas["rookery.hosts"] = { ...facetDoc("rookery.hosts", {}), implements: Uint8Array.of(0x0c, 0x0c) }
    fake.w.schemas["rookery.jobs"] = { ...facetDoc("rookery.jobs", {}), implements: Uint8Array.of(0x0d, 0x0d) }
    fake.verified = { "0c0c": ["rookery.hosts", "1.0.0"], "0d0d": ["rookery.jobs", "2.0.0"] }
    const d = keep(draw((c) => overviewPlace(c, places), {}, fake))
    await until(() => text(d.el).includes("web-1"), "the host")
    const notes = [...d.el.querySelectorAll('[data-part="callout"]')].map((n) => [n.getAttribute("data-tone"), n.textContent])
    expect(notes).toEqual([
      ["neutral", expect.stringMatching(/^Rookery serves rookery\.hosts 1\.0\.0, older than the 1\.\d+\.\d+ Crow/)],
      [
        "danger",
        expect.stringMatching(/^Rookery serves rookery\.jobs 2\.0\.0, and Crow .* needs \^1\.\d+\.\d+\. Update Crow\.$/),
      ],
    ])
  })
  test("a view whose interface is of another major version says so instead of not available", async () => {
    const fake = new FakeRpc(undefined, ["aaa.console"])
    fake.w.schemas["aaa.console"] = { ...facetDoc("aaa.console", {}), implements: Uint8Array.of(0x0e, 0x0e) }
    fake.verified = { "0e0e": ["rookery.console", "0.1.0"] }
    const d = keep(draw((c) => overviewPlace(c, places), {}, fake))
    expect(text(d.el)).not.toContain("not available")
    expect(d.el.querySelector('[data-part="callout"][data-tone="danger"]')?.textContent).toMatch(
      /^Rookery serves rookery\.console 0\.1\.0, and Crow .* needs \^1\.\d+\.\d+\. Upgrade Rookery\.$/,
    )
  })
})

group("hosts", () => {
  test("lists hosts", async () => {
    const d = keep(draw((c) => collected(c, hostsPlace(c, hostsStore(c)))))
    await until(() => text(d.el).includes("web-1"), "the host list")
    expect(text(d.el)).toContain("online")
    expect(() => button(d.el, "Add host")).not.toThrow()
  })

  test("shows rookeryd out of date, updates all, and turns updating as hosts link off", async () => {
    const fake = new FakeRpc()
    Object.assign(fake.w.hosts[0]!, { version: "1.0.0", behind: true })
    const d = keep(draw((c) => collected(c, hostsPlace(c, hostsStore(c))), {}, fake))
    await until(() => text(d.el).includes("out of date"), "rookeryd out of date")
    expect(text(d.el)).toContain("1.0.0")
    await until(() => text(d.el).includes("Stop updating as hosts link"), "the release toggle")
    button(d.el, "Update rookeryd everywhere").click()
    await until(() => fake.called("Actions.updateRookeryd").length === 1, "the update")
    expect(fake.called("Actions.updateRookeryd")[0]?.input).toMatchObject({ hosts: [], force: false })
    button(d.el, "Stop updating as hosts link").click()
    await until(() => text(d.el).includes("Update as hosts link"), "updating as hosts link off")
    expect(fake.called("Release.setAutoUpdate")[0]?.input).toBe(false)
  })
})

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

group("mesh", () => {
  test("the network and its certificate authorities", async () => {
    const d = keep(draw((c) => meshPlace(c)))
    await until(() => text(d.el).includes("10.42.0.0/16"), "the network")
    expect(text(d.el)).toContain("Certificate authorities")
  })
  test("members, a collection the shell draws", async () => {
    const fake = new FakeRpc()
    const d = keep(draw((c) => collected(c, { layout: "table", ...meshMembersPlace(c) }), {}, fake))
    await until(() => text(d.el).includes("10.42.0.2"), "the member")
  })
  test("invites, made from the collection's action", async () => {
    const d = keep(draw((c) => collected(c, meshInvitesPlace(c))))
    button(d.el, "Invite a machine").click()
    await until(() => !!document.body.querySelector(".sp-dialog, .sp-flow"), "the invite flow")
  })
})

group("jobs and audit", () => {
  test("jobs with their state, a collection whose items open the job", async () => {
    const d = keep(draw((c) => collected(c, jobsPlace(c))))
    await until(() => text(d.el).includes("host.apply"), "the job")
    expect(text(d.el)).toContain("failed")
    const place = jobsPlace(d.ctx)
    await until(() => place.items().length > 0, "the items")
    expect(place.items()[0]?.ref?.kind).toBe(`${NS}.job`)
    // Running and Failed are folders the shell draws, not buttons on the page.
    expect(place.filters.filter((f) => f.kind === "folder").map((f) => f.label)).toEqual(["All", "Running", "Failed"])
  })
  test("a job's Retry is the page's action, read from what the page loaded", async () => {
    const fake = new FakeRpc()
    const failed = fake.w.jobs.find((j) => j.state === "failed")!
    const target = { kind: `${NS}.job`, id: failed.id, label: failed.kind }
    let view: ReturnType<typeof jobView> | undefined
    const d = keep(
      draw(
        (c) => {
          view = jobView(c)
          return view.render
        },
        { target },
        fake,
      ),
    )
    await until(() => text(d.el).includes("Attempt"), "the job")
    expect(view!.actions(target).map((a) => a.label)).toEqual(["Retry"])
  })
  test("the audit record", async () => {
    const d = keep(draw((c) => collected(c, auditPlace(c))))
    await until(() => text(d.el).includes("rookery.hosts.invite"), "the entry")
  })
})

group("machines", () => {
  test("making a machine asks where it runs when more than one host offers provisioners, then how", async () => {
    const fake = new FakeRpc()
    const other = "1a2b3c4d-0000-4000-8000-00000000d001"
    fake.w.hosts.push({ ...fake.w.hosts[0]!, id: other, name: "db-1", facet: `host.${other.replace(/-/g, "")}` })
    const facet = `host.${other.replace(/-/g, "")}.prov.docker.container`
    fake.w.provisioners.push({
      ...fake.w.provisioners[0]!,
      facet,
      node: other,
      type: "docker/container",
      label: "Docker containers",
    })
    fake.w.schemas[facet] = fake.w.schemas[PROV_FACET]!
    fake.facetNames.push(facet)
    const d = keep(draw((c) => collected(c, machinesPlace(c)), {}, fake))
    await until(() => text(d.el).includes("ct-1"), "the machines")
    button(d.el, "Make a machine").click()
    const flow = () => document.body.querySelector(".sp-flow") as HTMLElement
    await until(() => !!flow() && text(flow()).includes("db-1") && text(flow()).includes("web-1"), "the hosts")
    expect(text(flow())).toContain("Where should it run?")
    ;([...flow().querySelectorAll(".sp-flow__choice")].find((b) => text(b).includes("db-1")) as HTMLElement).click()
    await until(() => text(flow()).includes("How should it run on db-1?"), "the provisioner step")
    expect(text(flow())).toContain("Docker containers")
    expect(text(flow())).not.toContain("Incus containers")
  })

  test("making a machine reads the provisioners again, for a place made before the hub said what it offers", async () => {
    const fake = new FakeRpc()
    const all = [...fake.facetNames]
    fake.facetNames = all.filter((n) => n !== "rookery.provisioners")
    const d = keep(draw((c) => collected(c, machinesPlace(c)), {}, fake))
    // The place's first reads are done before the hub's facets arrive.
    await new Promise((r) => setTimeout(r, 20))
    fake.facetNames = all
    await until(() => text(d.el).includes("ct-1"), "the machines")
    button(d.el, "Make a machine").click()
    const flow = () => document.body.querySelector(".sp-flow") as HTMLElement
    await until(() => !!flow() && text(flow()).includes("Incus containers"), "the provisioners")
    expect(text(flow())).not.toContain("No provisioners")
  })

  test("the machines, and making one in its flow: provisioner, arguments, name, features, review", async () => {
    const fake = new FakeRpc()
    // A VM can host machines of its own, so it is the provisioner that offers a nest.
    const vm = `host.${HOST_HEX}.prov.incus.vm`
    fake.w.provisioners.push({ ...fake.w.provisioners[0]!, facet: vm, type: "incus/vm", label: "Incus VMs", machines: 0 })
    fake.w.schemas[vm] = fake.w.schemas[PROV_FACET]!
    fake.facetNames.push(vm)
    const d = keep(draw((c) => collected(c, machinesPlace(c)), {}, fake))
    await until(
      () => text(d.el).includes("ct-1") && text(d.el).includes("Incus containers (incus/container)"),
      "the machine and its provisioner",
    )
    expect(text(d.el)).toContain("10.77.0.5")
    button(d.el, "Make a machine").click()
    const flow = () => document.body.querySelector(".sp-flow") as HTMLElement
    await until(() => !!flow() && text(flow()).includes("Incus VMs"), "the provisioners")
    ;([...flow().querySelectorAll(".sp-flow__choice")].find((b) => text(b).includes("Incus VMs")) as HTMLElement).click()
    await until(() => text(flow()).includes("Image"), "the provisioner's arguments")
    button(flow(), "Next").click()
    await until(() => text(flow()).includes("Name it"), "the name step")
    // A bad name is caught here, not by the server.
    expect((flow().querySelector("#make-machine-name") as HTMLInputElement).value).toMatch(/^[a-z]+-[a-z]+$/)
    fill(flow(), "Name", "-bad")
    await flush()
    button(flow(), "Next").click()
    await until(() => text(flow()).includes("not starting with -"), "the name's problem")
    fill(flow(), "Name", "ct-2")
    ;([...flow().querySelectorAll(".sp-flow__choice")].find((b) => text(b).startsWith("Nest")) as HTMLElement).click()
    await flush()
    button(flow(), "Next").click()
    await until(() => !!namedSwitch(flow(), "Use Incus backups"), "the feature picker")
    // A feature brings what it needs before it.
    toggle(flow(), "Use Incus backups")
    await until(() => text(flow()).includes("Storage driver"), "incus/server's settings, added for the backups")
    expect(isOn(namedSwitch(flow(), "Use Incus server"))).toBe(true)
    fill(flow(), "Pool size", "5")
    button(flow(), "Next").click()
    await until(() => text(flow()).includes("at least 10 GB"), "the check's problem")
    fill(flow(), "Pool size", "40")
    button(flow(), "Next").click()
    await until(() => text(flow()).includes("Make it?"), "the review")
    expect(text(flow())).toContain("Incus server, Incus backups")
    button(flow(), "Make it").click()
    await until(() => fake.w.machines.length === 2, "the machine made")
    expect(fake.called("Machines.create")[0]?.input).toMatchObject({
      name: "ct-2",
      provisioner: vm,
      arguments: { image: { variant: "text", value: "rookery-machine" } },
      host: {
        name: "ct-2",
        type: "nest",
        featureUses: [
          { feature: "incus/server", config: { pool_size: { variant: "int", value: 40 } } },
          { feature: "incus/backup", config: {} },
        ],
      },
    })
    await until(() => text(flow()).includes("ct-2 is ready"), "the machine online")
    expect(() => button(flow(), "Open its host")).not.toThrow()
    button(flow(), "Close").click()
    await flush()
    expect(document.body.querySelector(".sp-flow")).toBeNull()
  })
  test("a container's host is a workstation, managed or none, never a nest", async () => {
    const fake = new FakeRpc()
    const d = keep(draw((c) => collected(c, machinesPlace(c)), {}, fake))
    await until(() => text(d.el).includes("ct-1"), "the machines")
    button(d.el, "Make a machine").click()
    const flow = () => document.body.querySelector(".sp-flow") as HTMLElement
    await until(() => !!flow() && text(flow()).includes("Incus containers"), "the provisioners")
    ;(flow().querySelector(".sp-flow__choice") as HTMLButtonElement).click()
    await until(() => text(flow()).includes("Image"), "the arguments")
    button(flow(), "Next").click()
    await until(() => text(flow()).includes("Name it"), "the name step")
    const choices = () => [...flow().querySelectorAll(".sp-flow__choice")] as HTMLElement[]
    expect(choices().map((c) => c.querySelector(".sp-flow__choice-title")?.textContent)).toEqual([
      "Workstation",
      "Managed",
      "None",
    ])
    // A workstation is the default.
    expect(choices()[0]!.getAttribute("aria-pressed")).toBe("true")
    fill(flow(), "Name", "ct-3")
    choices()[1]!.click()
    await flush()
    button(flow(), "Next").click()
    await until(() => text(flow()).includes("Make it?"), "the review, with no features for a managed host")
    button(flow(), "Make it").click()
    await until(() => fake.called("Machines.create").length === 1, "the machine made")
    expect(fake.called("Machines.create")[0]?.input).toMatchObject({ host: { name: "ct-3", type: "managed", featureUses: [] } })
  })
  test("Esc leaves the flow", async () => {
    const d = keep(draw((c) => collected(c, machinesPlace(c))))
    await until(() => text(d.el).includes("ct-1"), "the machines")
    button(d.el, "Make a machine").click()
    await until(() => !!document.body.querySelector(".sp-flow"), "the flow")
    document.body
      .querySelector(".sp-flow")!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
    await flush()
    expect(document.body.querySelector(".sp-flow")).toBeNull()
  })
  test("the provisioners nodes offer", async () => {
    const fake = new FakeRpc()
    const d = keep(draw((c) => collected(c, { noun: "provisioner", ...provisionersPlace(c) }), {}, fake))
    await until(() => text(d.el).includes(PROV_FACET) && text(d.el).includes("Incus containers"), "the provisioner")
  })
  test("without rookery.machines the collection is not shown", () => {
    let has: (() => boolean) | undefined
    keep(
      draw(
        (c) => {
          const place = machinesPlace(c)
          has = place.has
          return collected(c, place)
        },
        {},
        new FakeRpc(undefined, ["rookery.hosts"]),
      ),
    )
    expect(has?.()).toBe(false)
  })
})

group("plugins", () => {
  test("plugins and their sources, two collections, from the fake rookery.plugins", async () => {
    const fake = new FakeRpc()
    const d = keep(draw((c) => collected(c, pluginsPlace(c)), {}, fake))
    await until(() => text(d.el).includes("Incus"), "the plugins")
    const s = keep(draw((c) => collected(c, pluginsPlace(c).sources), {}, fake))
    await until(() => text(s.el).includes("https://git.example/plugins.git"), "the sources")
    expect(text(s.el)).toContain("bbbbbbbbbbbb")
    // Adding a source is the sources' action, not the plugins'.
    expect(text(d.el)).not.toContain("Add a source")
    button(s.el, "Add a source").click()
    await until(() => !!document.body.querySelector(".sp-dialog form"), "the source dialog")
    fill(document.body.querySelector(".sp-dialog") as Element, "Where", "/srv/plugins")
    submit(document.body.querySelector(".sp-dialog") as Element)
    await until(() => fake.w.sources.length === 3, "the source added")
    expect(fake.called("Sources.add")[0]?.input).toMatchObject({ kind: "git", location: "/srv/plugins" })
  })
  test("without rookery.plugins the collections are not listed", () => {
    const d = keep(draw(() => () => null, {}, new FakeRpc(undefined, ["rookery.hosts"])))
    expect(pluginsPlace(d.ctx).has()).toBe(false)
  })
  test("a plugin's Disable and Uninstall are the page's actions", async () => {
    const target = { kind: `${NS}.plugin`, id: "incus", label: "Incus" }
    let view: ReturnType<typeof pluginView> | undefined
    const d = keep(
      draw(
        (c) => {
          view = pluginView(c)
          return view.render
        },
        { target },
      ),
    )
    await until(() => text(d.el).includes("What it brings"), "the plugin")
    expect(view!.actions(target).map((a) => a.label)).toEqual(["Disable", "Uninstall"])
  })
  test("a plugin's settings", async () => {
    const fake = new FakeRpc()
    const d = keep(draw((c) => pluginView(c).render, { target: { kind: `${NS}.plugin`, id: "incus", label: "Incus" } }, fake))
    await until(() => text(d.el).includes("Storage pool"), "the settings")
    expect(text(d.el)).not.toContain("Webhooks")
    fill(d.el, "Storage pool", "fast")
    submit(d.el, "Storage pool")
    await until(() => fake.called("Settings.set").length === 1, "the setting saved")
    expect(fake.called("Settings.set")[0]?.input).toMatchObject({
      namespace: "incus",
      key: "incus.pool",
      value: { variant: "text", value: "fast" },
    })
  })
  test("a plugin that declares no settings shows an empty state, not an error", async () => {
    const fake = new FakeRpc()
    fake.on("rookery.settings", "Settings.list", () => {
      throw new RpcError(Code.notFound, "incus declares no settings")
    })
    const d = keep(draw((c) => pluginView(c).render, { target: { kind: `${NS}.plugin`, id: "incus", label: "Incus" } }, fake))
    await until(() => text(d.el).includes("No settings"), "the empty settings")
    expect(text(d.el)).not.toContain("Could not load the settings")
    expect(text(d.el)).not.toContain("declares no settings")
  })
})

group("host", () => {
  /** Opens the Location popover as a person does. */
  const openLocation = async (el: Element) => {
    const trigger = button(el, "Location")
    press(trigger)
    let where: HTMLElement | null = null
    await until(() => {
      where = document.body.querySelector<HTMLElement>(".rk-files__where")
      return !!where
    }, "the location popover")
    return where as unknown as HTMLElement
  }
  /** Picks an item of the Files head's menu. */
  async function filesMenu(el: Element, item: string) {
    press(button(el, "Files actions"))
    const find = () => [...document.body.querySelectorAll<HTMLElement>("[role=menuitem]")].find((x) => text(x).trim() === item)
    await until(() => !!find(), `the menu item ${item}`)
    find()!.click()
    await flush(5)
  }
  /** Goes to a typed path with the head's Go to a folder, the prompt answered with `path`. */
  const typePath = async (d: { el: HTMLElement; ctx: { ui: object } }, path: string) => {
    Object.assign(d.ctx.ui, { prompt: async () => path })
    await filesMenu(d.el, "Go to a folder")
  }
  test("files open the first root as a tree, and go to any path or root", async () => {
    const d = keep(draw((c) => hostViews(c, places).HostFiles, { target: { kind: `${NS}.host`, id: HOST_ID, label: "web-1" } }))
    await until(() => text(d.el).includes("README.txt"), "the root's files")
    // The root's name on the button is one word.
    expect(text(button(d.el, "Location"))).toBe("srv")
    expect(() => button(d.el, "Upload")).not.toThrow()
    expect(d.el.querySelector(".rk-path, input[aria-label=Path]")).toBeNull()
    const where = await openLocation(d.el)
    ;[...where.querySelectorAll<HTMLElement>(".rk-files__root")].find((x) => text(x).includes("The whole system"))!.click()
    await until(() => (d.fake.called("Files.list").at(-1)?.input as { path?: string })?.path === "/", "the root /")
    expect(text(button(d.el, "Location"))).toBe("System")
    expect(document.body.querySelector("[role=radiogroup]")).toBeNull()
    // A folder opens in place, its files read the first time.
    const etc = () => d.el.querySelector<HTMLElement>("[role=treeitem][aria-expanded] .sp-tree__row")
    await until(() => !!etc(), "the folder etc")
    press(etc()!)
    await until(() => text(d.el).includes("hostname"), "the files of etc")
    expect(d.fake.called("Files.list").at(-1)?.input).toMatchObject({ path: "/etc" })
    expect(d.el.querySelector("[role=treeitem][aria-expanded=true]")).not.toBeNull()
    // The search filters the tree by name, over the folders read so far.
    const search = () => d.el.querySelector<HTMLInputElement>("input[type=search]")!
    setValue(search(), "HOST")
    await until(() => text(d.el).includes("hostname"), "the match")
    setValue(search(), "nothing-like-it")
    await until(() => text(d.el).includes("No files match"), "no match")
    setValue(search(), "")
    await until(() => text(d.el).includes("hostname"), "the tree again")
    await typePath(d, "/etc/../etc/")
    await until(() => text(button(d.el, "Location")) === "etc", "a folder outside the first root")
    expect(d.fake.called("Files.list").at(-1)?.input).toMatchObject({ path: "/etc" })
    // Read only there: no upload.
    expect(() => button(d.el, "Upload")).toThrow()
    // A path that is not absolute is not gone to.
    const calls = d.fake.called("Files.list").length
    await typePath(d, "etc")
    expect(d.fake.called("Files.list")).toHaveLength(calls)
    // A rookeryd without the methods ending in As offers no other account.
    expect(d.fake.called("Files.accounts")).toHaveLength(0)
  })
  test("files act as root for a manager, and remember it per host", async () => {
    localStorage.clear()
    const fake = new FakeRpc()
    fake.w.schemas[`host.${HOST_HEX}`] = hostFilesAsSchema()
    const target = { target: { kind: `${NS}.host`, id: HOST_ID, label: "web-1" } }
    const d = keep(draw((c) => hostViews(c, places).HostFiles, target, fake))
    await until(() => text(d.el).includes("README.txt"), "the agent's home")
    const asRoot = () =>
      [...document.body.querySelectorAll<HTMLElement>("[role=radio]")].find((x) =>
        (x.closest("label")?.textContent ?? "").includes("root"),
      )
    await openLocation(d.el)
    await until(() => !!asRoot(), "the account choice")
    asRoot()!.click()
    await until(() => fake.called("Files.listAs").length === 1, "a listing as root")
    expect(fake.called("Files.listAs")[0]?.input).toMatchObject({ account: "root", path: "/" })
    await until(() => text(button(d.el, "Location")) === "System", "the root listing")
    expect(() => button(d.el, "Upload")).not.toThrow()
    d.dispose()
    drawn = drawn.filter((x) => x !== d)

    // Drawn again, the host's Files act as root from the start.
    keep(draw((c) => hostViews(c, places).HostFiles, target, fake))
    await until(() => fake.called("Files.listAs").length === 2, "a listing as root again")
    expect(fake.called("Files.list")).toHaveLength(1)
    localStorage.clear()
  })
  test("files offer no account to a caller with use", async () => {
    const fake = new FakeRpc()
    fake.w.schemas[`host.${HOST_HEX}`] = hostFilesAsSchema()
    fake.w.hosts[0]!.level = "use"
    const d = keep(
      draw((c) => hostViews(c, places).HostFiles, { target: { kind: `${NS}.host`, id: HOST_ID, label: "web-1" } }, fake),
    )
    await until(() => text(d.el).includes("README.txt"), "the agent's home")
    await openLocation(d.el)
    expect(document.body.querySelector("[role=radiogroup]")).toBeNull()
    expect(fake.called("Files.accounts")).toHaveLength(0)
  })
  test("a file row's Rename is one host call, allowed for folders, and a taken name says so", async () => {
    const fake = new FakeRpc()
    const t0 = new Date()
    fake.onHost("Files.list", (r) => ({
      path: r.path,
      entries:
        r.path === "/srv"
          ? [
              { path: "/srv/docs", kind: "directory" as const, size: 0, mode: 0o755, modifiedAt: t0 },
              { path: "/srv/README.txt", kind: "file" as const, size: 6, mode: 0o644, modifiedAt: t0 },
            ]
          : [],
    }))
    let taken = false
    fake.onHost("Files.rename", (r) => {
      if (taken) throw new RpcError(Code.alreadyExists, `${r.to} exists`)
      return { path: r.to, kind: "directory" as const, size: 0, mode: 0o755, modifiedAt: t0 }
    })
    const d = keep(
      draw((c) => hostViews(c, places).HostFiles, { target: { kind: `${NS}.host`, id: HOST_ID, label: "web-1" } }, fake),
    )
    await until(() => text(d.el).includes("docs"), "the folder row")
    let answer = "guides"
    Object.assign(d.ctx.ui, { prompt: async () => answer })
    const rename = async (name: string) => {
      const row = [...d.el.querySelectorAll<HTMLElement>("[role=treeitem] .sp-tree__row")].find((x) => text(x).includes(name))!
      act(() => {
        row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 }))
      })
      await flush(20)
      const item = [...document.body.querySelectorAll<HTMLElement>("[role=menuitem]")].find((x) => text(x).trim() === "Rename")!
      expect(item.hasAttribute("disabled") || item.getAttribute("aria-disabled") === "true").toBe(false)
      item.click()
      await flush(20)
    }
    await rename("docs")
    expect(fake.called("Files.rename")).toHaveLength(1)
    expect(fake.called("Files.rename")[0]?.input).toEqual({ from: "/srv/docs", to: "/srv/guides" })
    expect(fake.called("Files.write")).toHaveLength(0)
    expect(fake.called("Files.remove")).toHaveLength(0)
    taken = true
    answer = "notes"
    await rename("README.txt")
    expect(d.toasts.at(-1)).toMatchObject({ title: "Renaming failed", description: "notes is taken", tone: "danger" })
  })
  const hostRef = { kind: `${NS}.host`, id: HOST_ID, label: "web-1" }
  /** One of a host's collections, as the shell draws it for the host. */
  const hostList = (make: (v: ReturnType<typeof hostViews>) => Parameters<typeof collected>[1], fake = new FakeRpc()) =>
    keep(draw((c) => collected(c, make(hostViews(c, places)), "table", hostRef), {}, fake))
  /** Opens a row's menu and picks an item. */
  async function rowMenu(el: HTMLElement, row: number, item: string) {
    const trigger = [...el.querySelectorAll("button")].filter((x) => x.getAttribute("aria-label") === "Row actions")[row]!
    press(trigger)
    const find = () => [...document.body.querySelectorAll<HTMLElement>("[role=menuitem]")].find((x) => text(x).trim() === item)
    await until(() => !!find(), `the menu item ${item}`)
    find()!.click()
    await flush(5)
  }
  test("actions are the host's own: update runs as a session", async () => {
    const d = hostList((v) => v.HostActions)
    await until(() => text(d.el).includes("Update the system") && text(d.el).includes("Reboot"), "the built-in actions")
    // A manager may run them, once the host's record says so.
    await until(() => d.fake.called("Hosts.get").length > 0, "the host's record")
    await flush()
    await rowMenu(d.el, 0, "Run")
    await until(() => !!document.body.querySelector(".sp-dialog form"), "the run dialog")
    submit(document.body.querySelector(".sp-dialog") as Element)
    await until(() => d.fake.called("Host.update").length === 1, "Host.update called")
  })
  test("actions list the host's features and their methods", async () => {
    const d = hostList((v) => v.HostActions)
    await until(() => text(d.el).includes("docker/engine"), "the methods")
    const rows = [...d.el.querySelectorAll("button")].filter((x) => x.getAttribute("aria-label") === "Row actions")
    await rowMenu(d.el, rows.length - 1, "Run")
    await until(() => !!document.body.querySelector(".sp-dialog form"), "its run dialog")
    submit(document.body.querySelector(".sp-dialog") as Element)
    await until(() => text(document.body).includes("ran Actions.status"), "its output")
    expect(d.fake.calls.at(-1)).toMatchObject({ facet: `host.${HOST_HEX}.f.docker.engine`, input: null })
  })
  test("units list failed first, act through their menu, and open in the unit panel", async () => {
    const fake = new FakeRpc()
    const unit = (name: string, active: string) => ({
      name,
      description: name,
      load: "loaded",
      active,
      sub: "x",
      enabled: "enabled",
    })
    fake.onHost("Units.list", () => [unit("a.service", "active"), unit("b.service", "failed")])
    fake.onHost("Units.act", () => null)
    const d = hostList((v) => v.HostUnits, fake)
    await until(() => text(d.el).includes("b.service"), "the units")
    expect(text(d.el).indexOf("b.service")).toBeLessThan(text(d.el).indexOf("a.service"))
    await until(() => fake.called("Hosts.get").length > 0, "the host's record")
    await flush()
    await rowMenu(d.el, 0, "Restart")
    await until(() => fake.called("Units.act").length === 1, "the restart")
    expect(fake.called("Units.act")[0]!.input).toEqual({ unit: "b.service", verb: "restart" })
    expect(fake.called("Units.list").length).toBeGreaterThan(1)
    const panels: unknown[] = []
    const nav = d.ctx.ui.nav as unknown as { openPanel: (id: string, ref: unknown) => void }
    const was = nav.openPanel
    nav.openPanel = (id, ref) => panels.push([id, ref])
    try {
      await rowMenu(d.el, 1, "Details")
    } finally {
      nav.openPanel = was
    }
    expect(panels[0]).toMatchObject([`${NS}.unit`, { params: { host: HOST_ID, name: "a.service" } }])
  })
  test("access lists the host's grants and grants a level from its action", async () => {
    const fake = new FakeRpc()
    const d = hostList((v) => v.HostAccess, fake)
    await until(() => fake.called("Access.grants").length > 0, "the grants read")
    button(d.el, "Grant").click()
    await until(() => !!document.body.querySelector(".sp-dialog form"), "the grant dialog")
    fill(document.body.querySelector(".sp-dialog") as Element, "Who", "mo")
    submit(document.body.querySelector(".sp-dialog") as Element)
    await until(() => fake.w.grants.length === 1, "the grant")
    expect(fake.w.grants[0]).toMatchObject({ resource: `host://${HOST_HEX}`, principal: "user:mo", level: "use" })
    await until(() => text(d.el).includes("Mo"), "the grant listed")
  })
})

group("terminals", () => {
  test("lists a host's terminals live, with an agent's state, and starts an agent with a task", async () => {
    const fake = new FakeRpc()
    fake.w.sessions.push({
      id: "sess-1",
      kind: "terminal",
      title: "review",
      command: ["claude"],
      account: "agent",
      owner: "user:ada",
      participants: ["user:ada"],
      state: "running",
      startedAt: new Date(),
      outputBytes: 0,
      lasting: true,
      labels: { team: "blue" },
      agent: { state: "working" },
    })
    const hostRef = { kind: `${NS}.host`, id: HOST_ID, label: "web-1" }
    const d = keep(draw((c) => collected(c, hostViews(c, places).HostSessions, "table", hostRef), {}, fake))
    const opened: string[] = []
    const nav = d.ctx.ui.nav as unknown as { open: (ref: { id: string }) => void }
    const was = nav.open
    nav.open = (ref) => opened.push(ref.id)
    try {
      await until(() => text(d.el).includes("review") && text(d.el).includes("working"), "the terminal and its state")
      expect(text(d.el)).toContain("team=blue")
      expect(fake.called("Sessions.watch")).toHaveLength(1)
      expect(() => button(d.el, "New terminal")).not.toThrow()
      await until(() => [...d.el.querySelectorAll("button")].some((b) => text(b) === "Start an agent"), "Start an agent")
      button(d.el, "Start an agent").click()
      await until(() => !!document.body.querySelector(".sp-dialog form"), "the agent dialog")
      fill(document.body, "Task", "fix the test")
      submit(document.body.querySelector(".sp-dialog") as Element)
      await until(() => opened.length === 1, "the new terminal opened")
      expect(fake.called("Terminals.run")[0]?.input).toMatchObject({ command: ["claude"], task: "fix the test" })
    } finally {
      nav.open = was
    }
  })
})

group("session", () => {
  test("a session's page draws no head of its own: its actions are the node's", async () => {
    const fake = new FakeRpc()
    fake.w.sessions.push({
      id: "sess-2",
      kind: "terminal",
      title: "build",
      command: ["bash"],
      account: "agent",
      owner: "user:ada",
      participants: ["user:ada"],
      state: "running",
      startedAt: new Date(),
      outputBytes: 0,
      lasting: true,
      agent: { state: "blocked" },
    })
    const target = { kind: `${NS}.session`, id: "sess-2", label: "build", params: { host: HOST_ID } }
    let page: ReturnType<typeof sessionPage> | undefined
    const d = keep(
      draw(
        (c) => {
          page = sessionPage(c)
          return page.render
        },
        { target },
        fake,
      ),
    )
    await until(() => text(d.el).includes("blocked"), "the session's state")
    expect(d.el.querySelector(".sp-section__title")).toBeNull()
    expect(page!.actions(target).map((a) => a.label)).toEqual(expect.arrayContaining(["Send", "Interrupt", "Kill", "Close"]))
    expect(page!.actions({ ...target, id: "gone" })).toEqual([])
  })
})

group("profile", () => {
  const target = { target: { kind: `${NS}.host`, id: HOST_ID, label: "web-1" } }
  test("adds a feature, draws its config from the stored definition, checks and saves", async () => {
    const fake = new FakeRpc()
    const d = keep(draw((c) => profileView(c), target, fake))
    await until(() => text(d.el).includes("Revision 1"), "the profile")
    // A managed host takes no features: make it a nest first.
    const nest = [...d.el.querySelectorAll(".sp-segmented__item")].find((b) => text(b) === "Nest") as HTMLElement
    nest.click()
    await flush()
    await until(() => !!d.el.querySelector("[aria-label='Find a feature']"), "the feature picker")
    fill(d.el, "Find a feature", "backups")
    await until(() => !namedSwitch(d.el, "Use Incus server"), "the search")
    fill(d.el, "Find a feature", "server")
    await until(() => !!namedSwitch(d.el, "Use Incus server"), "the search")
    // A nest's recommended feature comes on with the type.
    expect(isOn(namedSwitch(d.el, "Use Incus server"))).toBe(true)
    await until(() => text(d.el).includes("Storage driver") && text(d.el).includes("Cluster"), "the feature's config")
    fill(d.el, "Pool size", "5")
    // Check is in the section's menu, beside Save.
    await menuItem(d.el, "Profile actions", "Check")
    await until(() => text(d.el).includes("at least 10 GB"), "the check's problem at its field")
    expect(fake.called("Profiles.check")[0]?.input).toMatchObject({
      host: HOST_ID,
      profile: { type: "nest", features: [{ feature: "incus/server", config: { pool_size: { variant: "int", value: 5 } } }] },
    })
    // Save checks first, and saves nothing while the draft is invalid.
    button(d.el, "Save").click()
    await until(() => fake.called("Profiles.check").length === 2, "the check before saving")
    await until(() => text(d.el).includes("at least 10 GB") && !button(d.el, "Save").disabled, "the problem again")
    expect(fake.called("Profiles.put")).toHaveLength(0)
    fill(d.el, "Pool size", "40")
    button(d.el, "Save").click()
    await until(() => text(d.el).includes("Revision 2"), "the new revision")
    expect(fake.w.profiles.at(-1)?.features[0]?.config).toEqual({
      driver: { variant: "text", value: "dir" },
      pool_size: { variant: "int", value: 40 },
    })
    // Saved: Save goes, and applying it is offered.
    expect(() => button(d.el, "Save")).toThrow()
    await until(() => text(document.body).includes("Saved revision 2. Apply it now?"), "the offer to apply")
    button(document.body, "Apply now").click()
    await until(() => fake.called("Actions.apply").length === 1, "the apply job")
    expect(fake.called("Actions.apply")[0]?.input).toMatchObject({ host: HOST_ID })
    await until(() => text(document.body).includes("Revision 2 is applied"), "the job followed to its end")
    button(document.body, "Close").click()
    await flush()
    expect(text(document.body)).not.toContain("Revision 2 is applied")
  })
  test("Later leaves the saved revision unapplied; Apply again in the menu offers it again", async () => {
    const fake = new FakeRpc()
    const d = keep(draw((c) => profileView(c), target, fake))
    await until(() => text(d.el).includes("Revision 1"), "the profile")
    expect(() => button(d.el, "Save")).toThrow()
    ;([...d.el.querySelectorAll(".sp-segmented__item")].find((b) => text(b) === "Workstation") as HTMLElement).click()
    await flush()
    button(d.el, "Save").click()
    await until(() => text(document.body).includes("Apply it now?"), "the offer")
    button(document.body, "Later").click()
    await flush()
    expect(fake.called("Actions.apply")).toHaveLength(0)
    await menuItem(d.el, "Profile actions", "Apply again")
    await until(() => text(document.body).includes("Apply revision 2 again?"), "the offer again")
    button(document.body, "Apply now").click()
    await until(() => fake.called("Actions.apply").length === 1, "the apply job")
  })
  test("edits a stored feature from its values", async () => {
    const fake = new FakeRpc()
    fake.w.profiles[0] = {
      ...fake.w.profiles[0]!,
      type: "nest",
      features: [{ feature: "incus/server", config: { pool_size: { variant: "int", value: 64 } } }],
    }
    const d = keep(draw((c) => profileView(c), target, fake))
    await until(() => text(d.el).includes("Storage driver"), "the config")
    const input = [...d.el.querySelectorAll("input")].find((i) => i.value === "64")
    expect(input).toBeDefined()
    toggle(d.el, "Use Incus server")
    await flush()
    expect(text(d.el)).not.toContain("Storage driver")
  })
})

group("plugin definition", () => {
  test("the plugin view shows its permissions in plain words and what it brings", async () => {
    const d = keep(draw((c) => pluginView(c).render, { target: { kind: `${NS}.plugin`, id: "incus", label: "Incus" } }))
    await until(() => text(d.el).includes("What it brings"), "the definition")
    const t = text(d.el)
    expect(t).toContain("run its features as root on the hosts whose profiles list them")
    expect(t).toContain("incus/server")
    expect(t).toContain("Storage driver, Pool size, Cluster token")
    expect(t).toContain("Restore a snapshot")
  })
  test("the install review draws the same parts", () => {
    const def = new FakeRpc().w.plugins[0]!.definition
    const r = keep(draw(() => () => <Definition plugin="caddy" definition={def} />))
    expect(text(r.el)).toContain("caddy/server")
    const p = keep(draw(() => () => <Permissions permissions={["machines:apply", "webhooks"]} />))
    expect(text(p.el)).toContain("run its features as root")
    expect(text(p.el)).toContain("a permission this console does not know")
  })
})

group("streams", () => {
  test("hosts come from Hosts.watch, not a re-read", async () => {
    const fake = new FakeRpc()
    let store: ReturnType<typeof hostsStore> | undefined
    const d = keep(
      draw(
        (c) => {
          store = hostsStore(c)
          return collected(c, hostsPlace(c, store))
        },
        {},
        fake,
      ),
    )
    await until(() => text(d.el).includes("web-1"), "the hosts")
    expect(fake.called("Hosts.watch").length).toBe(1)
    expect(fake.called("Hosts.list").length).toBe(0)
    store?.stop()
    expect(fake.watches.every((w) => w.cancelled())).toBe(true)
  })
  test("a hosts list waits for the schema instead of showing none, then lists them", async () => {
    const fake = new FakeRpc()
    const names = fake.facetNames
    fake.facetNames = [] // the schema has not arrived
    let store: ReturnType<typeof hostsStore> | undefined
    const d = keep(
      draw(
        (c) => {
          store = hostsStore(c)
          return collected(c, hostsPlace(c, store))
        },
        {},
        fake,
      ),
    )
    await flush()
    expect(store!.loading()).toBe(true)
    expect(store!.value()).toBeUndefined()
    expect(fake.called("Hosts.watch").length).toBe(0)
    fake.facetNames = names
    act(() => fake.changed())
    await until(() => text(d.el).includes("web-1"), "the hosts")
    expect(store!.loading()).toBe(false)
    store?.stop()
  })
  test("a connection that comes back cancels the hosts watch left on the one that ended", async () => {
    const fake = new FakeRpc()
    let store: ReturnType<typeof hostsStore> | undefined
    keep(
      draw(
        (c) => {
          store = hostsStore(c)
          return collected(c, hostsPlace(c, store))
        },
        {},
        fake,
      ),
    )
    await until(() => fake.watches.length === 1 && store!.value() !== undefined, "the first watch")
    act(() => fake.changed())
    await until(() => fake.watches.length === 2, "the watch on the new session")
    expect(fake.watches[0]!.cancelled()).toBe(true)
    expect(fake.watches[1]!.cancelled()).toBe(false)
    store?.stop()
  })
  test("a process's output streams from Sessions.attach", async () => {
    const fake = new FakeRpc()
    const s = {
      id: "sess-9",
      kind: "process" as const,
      command: ["apt"],
      account: "root",
      owner: "user:ada",
      participants: ["user:ada"],
      state: "exited" as const,
      startedAt: new Date(),
      outputBytes: 12,
    }
    fake.w.sessions.push(s)
    fake.w.output["sess-9"] = "line 1\nline 2\n"
    const d = keep(draw((c) => () => <ProcessOutput ctx={c} host={HOST_ID} session={s} />, {}, fake))
    await until(() => text(d.el).includes("line 2"), "the output")
    expect(fake.called("Sessions.attach")[0]?.input).toMatchObject({ session: "sess-9", readOnly: true })
    expect(fake.called("Sessions.output")[0]?.input).toMatchObject({ from: 14 })
  })
  test("a facet's methods: a form for the input, the output as it streams", async () => {
    const fake = new FakeRpc()
    const d = keep(draw((c) => () => <FacetMethods ctx={c} facet="incus.server" level="manage" />, {}, fake))
    expect(text(d.el)).toContain("Restore a snapshot")
    ;[...d.el.querySelectorAll("button")].find((b) => text(b) === "Run")?.click()
    await until(() => text(document.body).includes("Snapshot"), "the method's form")
    // The snapshot's choices come from the facet's ids method.
    await until(() => fake.calls.some((c) => c.method === "Actions.ids"), "the choices asked for")
    submit(document.body.querySelector(".sp-dialog") as Element)
    await until(() => text(document.body).includes("ran Actions.restore"), "the output")
    expect(fake.calls.at(-1)).toMatchObject({ facet: "incus.server", method: "Actions.restore", input: { snapshot: "latest" } })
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
        namespace: "rookery",
        key: "tz",
        value: text_("Europe/Berlin"),
        from: "user",
        declaration: decl("Time zone", "Region"),
        layers: tz,
        editable: tz,
      },
      {
        namespace: "rookery",
        key: "locale",
        declaration: decl("Language", "Region"),
        layers: [{ scope: "global", set: false }],
        editable: [{ scope: "global", set: false }],
      },
      {
        namespace: "rookery",
        key: "name",
        declaration: decl("Name", "Server"),
        layers: [{ scope: "global", set: false }],
        editable: [{ scope: "global", set: false }],
      },
    ]
  }
  const withSettings = () => {
    const fake = new FakeRpc()
    fake.on("rookery.settings", "Settings.namespaces", () => [{ namespace: "rookery" }] as never)
    fake.on("rookery.settings", "Settings.list", ((r: { host?: string }) => settingsAt(r.host)) as never)
    return fake
  }
  const region = (fake = withSettings()) =>
    keep(draw((c) => (p) => <SettingsPage ctx={c} namespace="rookery" category="Region" {...p} />, {}, fake))
  afterEach(() => settingsPlace({}))

  test("a page for each category, found by its settings' names", () => {
    const cats = settingsCategories(NS, [
      { namespace: "rookery", settings: settingsAt() as never },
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
      "rookery.settings",
      "Settings.namespaces",
      () => [{ namespace: "rookery" }, { namespace: "backup" }, { namespace: "incus" }] as never,
    )
    fake.on("rookery.settings", "Settings.list", ((r: { namespace: string }) => {
      if (r.namespace === "backup") throw new RpcError(Code.unavailable, "the plugin is restarting")
      if (r.namespace === "incus") throw new RpcError(Code.notFound, "incus declares no settings")
      return settingsAt()
    }) as never)
    const { ui, toasts, dispose } = testUi()
    const ctx = { api: new Api(fake), ui, ns: NS }
    const pages = settingsPages(
      ctx,
      load(async () => [] as HostInfo[]),
      "hub",
      10,
    )
    await pages.sync()
    const ids = root.contributions.nodes.list().map((n) => n.id)
    expect(ids).toEqual(expect.arrayContaining([`${NS}.settings.rookery.region`, `${NS}.settings.backup.general`]))
    // A namespace that declares nothing has nothing to show a page for.
    expect(ids.some((i) => i.includes(".settings.incus."))).toBe(false)
    expect(toasts).toEqual([])
    pages.dispose()
    dispose()
  })

  test("a list of namespaces that can't be read is said once, and the next read tries again", async () => {
    const fake = new FakeRpc()
    let failing = true
    fake.on("rookery.settings", "Settings.namespaces", (() => {
      if (failing) throw new RpcError(Code.unavailable, "the hub is restarting")
      return [{ namespace: "rookery" }]
    }) as never)
    fake.on("rookery.settings", "Settings.list", (() => settingsAt()) as never)
    const { ui, toasts, dispose } = testUi()
    const ctx = { api: new Api(fake), ui, ns: NS }
    const pages = settingsPages(
      ctx,
      load(async () => [] as HostInfo[]),
      "hub",
      10,
    )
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

  test("opens at the machine the person came from, and follows them", async () => {
    settingsPlace({ host: { id: HOST_HEX, label: "web-1" } })
    const fake = withSettings()
    const d = region(fake)
    await until(() => text(d.el).includes("Time zone"), "what a machine sets")
    expect(fake.called("Settings.list").at(-1)?.input).toMatchObject({ host: HOST_HEX })
    expect(fake.called("Settings.list").length).toBeGreaterThan(0)
    act(() => settingsPlace({}))
    await until(() => (fake.called("Settings.list").at(-1)?.input as { host?: string }).host === undefined, "the person's level")
  })
})
