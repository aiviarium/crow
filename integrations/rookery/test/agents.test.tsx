import { afterEach, describe, expect, test } from "bun:test"
import type { FeatureUse } from "../src/api"
import { Api } from "../src/api"
import { toValueMap } from "../src/value"
import { AGENTS_FEATURE, agentRows, agentsView, enabledIn, installables, withAgents } from "../src/views/agents"
import { featureForm } from "../src/views/features"
import { facetBytes, parrotAgents, parrotService } from "./facets"
import { FakeRpc, HOST_HEX, HOST_ID } from "./fake"
import { button, type Drawn, draw, flush, menuItem, press, text, until } from "./render"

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

const SERVICE = `host.${HOST_HEX}.svc.parrot.service.parrot`
const target = { target: { kind: "rookery.console.host", id: HOST_ID, label: "web-1" } }

const use = (config: Record<string, boolean>): FeatureUse => ({ feature: AGENTS_FEATURE, config: toValueMap(config) })

/** A hub whose catalogue has the agents feature and whose host is a nest with these features and Parrot's service. */
function world(o: { features?: FeatureUse[]; type?: "nest" | "managed"; service?: boolean; level?: "view" | "manage" } = {}) {
  const fake = new FakeRpc()
  fake.w.catalogue.features.push({
    feature: AGENTS_FEATURE,
    plugin: "parrot",
    label: "Agent CLIs",
    facet: facetBytes(parrotAgents),
    types: ["workstation", "nest"],
    requires: [],
    offers: [],
  })
  fake.w.profiles[0] = {
    ...fake.w.profiles[0]!,
    type: o.type ?? "nest",
    features: o.features ?? [use({ claude: true, codex: false })],
  }
  fake.w.hosts[0]!.level = o.level ?? "manage"
  if (o.service !== false) {
    fake.facetNames.push(SERVICE)
    fake.w.schemas[SERVICE] = parrotService
    fake.handlers.set("host Providers.list", () => [
      {
        id: "claude",
        label: "Claude Code",
        status: "signedOut",
        version: "2.1.0",
        detail: "Not signed in.",
        features: [],
        models: [],
        efforts: [],
        modes: [],
      },
      {
        id: "codex",
        label: "Codex",
        status: "missing",
        detail: "codex is not installed.",
        features: [],
        models: [],
        efforts: [],
        modes: [],
      },
    ])
  }
  return fake
}

describe("the agents of a profile", () => {
  const form = featureForm(world().w.catalogue, [], AGENTS_FEATURE)
  const all = installables(form)
  test("the installable agents are the config's switches, with their defaults", () => {
    expect(all.map((a) => [a.key, a.title, a.default])).toEqual([
      ["claude", "Claude Code", true],
      ["codex", "Codex", true],
      ["opencode", "opencode", false],
      ["pi", "Pi", false],
      ["gemini", "Gemini CLI", false],
    ])
  })
  test("a profile without the feature installs none; with it, what it sets over the defaults", () => {
    expect([...enabledIn(all, [])]).toEqual([])
    expect([...enabledIn(all, [use({})])].sort()).toEqual(["claude", "codex"])
    expect([...enabledIn(all, [use({ codex: false, pi: true })])].sort()).toEqual(["claude", "pi"])
  })
  test("setting the agents makes every switch explicit and keeps the other features", () => {
    const cat = world().w.catalogue
    const other: FeatureUse = { feature: "incus/server", config: toValueMap({ pool_size: 40 }) }
    const out = withAgents(cat, [other], all, new Set(["opencode"]))
    expect(out.map((u) => u.feature)).toEqual(["incus/server", AGENTS_FEATURE])
    expect(out[0]).toEqual(other)
    expect(out[1]!.config).toEqual(toValueMap({ claude: false, codex: false, opencode: true, pi: false, gemini: false }))
  })
  test("rows are what the profile installs and what the service found, but not agents only reported missing", () => {
    const found = [
      { id: "claude", label: "Claude Code", status: "ready" },
      { id: "pi", label: "Pi", status: "missing" },
      { id: "gemini", label: "Gemini CLI", status: "ready" },
      { id: "fake", label: "Fake", status: "ready" },
    ]
    expect(agentRows(all, new Set(["claude", "codex"]), found).map((r) => [r.id, r.enabled])).toEqual([
      ["claude", true],
      ["codex", true],
      ["gemini", false],
      ["fake", false],
    ])
  })
})

describe("a host's agents page", () => {
  test("lists the agents with the status Parrot reports", async () => {
    const fake = world({ features: [use({ claude: true, codex: true })] })
    const d = keep(draw((c) => agentsView(c), target, fake))
    await until(() => text(d.el).includes("Signed out") && text(d.el).includes("Missing"), "the statuses")
    expect(text(d.el)).toContain("Claude Code")
    expect(text(d.el)).toContain("2.1.0")
    expect(text(d.el)).toContain("codex is not installed.")
    expect(fake.called("Providers.list")[0]?.facet).toBe(SERVICE)
  })
  test("adds an agent from those not installed, saves the profile and applies it", async () => {
    const fake = world()
    const d = keep(draw((c) => agentsView(c), target, fake))
    await until(() => text(d.el).includes("Signed out"), "the page")
    press(button(d.el, "Add an agent"))
    await until(() => document.body.querySelectorAll("[role=menuitem]").length > 0, "the agents to add")
    // Only the agents the host doesn't have yet are offered.
    const offered = [...document.body.querySelectorAll("[role=menuitem]")].map((x) => text(x))
    expect(offered).toEqual(["Codex", "opencode", "Pi", "Gemini CLI"])
    ;([...document.body.querySelectorAll("[role=menuitem]")].find((x) => text(x) === "opencode") as HTMLElement).click()
    await until(() => fake.called("Profiles.put").length === 1, "the profile saved")
    expect(fake.called("Profiles.put")[0]?.input).toMatchObject({
      host: HOST_ID,
      base: 1,
      profile: {
        type: "nest",
        features: [
          {
            feature: AGENTS_FEATURE,
            config: toValueMap({ claude: true, codex: false, opencode: true, pi: false, gemini: false }),
          },
        ],
      },
    })
    await until(() => fake.called("Actions.apply").length === 1, "the apply")
    await until(() => text(document.body).includes("Revision 2 is applied"), "the apply followed to its end")
    // The statuses are read again once it is done.
    await until(() => fake.called("Providers.list").length >= 2, "the statuses read again")
  })
  test("removes an agent from its own actions after a confirmation", async () => {
    const fake = world({ features: [use({ claude: true, codex: true })] })
    const d = keep(draw((c) => agentsView(c), target, fake))
    await until(() => text(d.el).includes("Signed out"), "the page")
    await menuItem(d.el, "Codex actions", "Remove")
    await until(() => fake.called("Profiles.put").length === 1, "the profile saved")
    expect(fake.w.profiles.at(-1)?.features[0]?.config).toEqual(
      toValueMap({ claude: true, codex: false, opencode: false, pi: false, gemini: false }),
    )
    await until(() => fake.called("Actions.apply").length === 1, "the apply")
  })
  test("a missing agent can be installed by applying the profile", async () => {
    const fake = world({ features: [use({ claude: true, codex: true })] })
    const d = keep(draw((c) => agentsView(c), target, fake))
    await until(() => text(d.el).includes("Missing"), "the page")
    button(d.el, "Install").click()
    await until(() => fake.called("Actions.apply").length === 1, "the apply")
    expect(fake.called("Profiles.put")).toHaveLength(0)
  })
  test("people who may only view see the status and no way to change it", async () => {
    const fake = world({ level: "view", features: [use({ claude: true, codex: true })] })
    const d = keep(draw((c) => agentsView(c), target, fake))
    await until(() => text(d.el).includes("Signed out"), "the page")
    await flush()
    expect(d.el.querySelector("[aria-label='Add an agent']")).toBeNull()
    expect(d.el.querySelector("[aria-label='Codex actions']")).toBeNull()
  })
  test("a host with no Parrot service lists what its profile installs", async () => {
    const fake = world({ service: false })
    const d = keep(draw((c) => agentsView(c), target, fake))
    await until(() => text(d.el).includes("Installs on apply"), "the page")
    expect(fake.called("Providers.list")).toHaveLength(0)
    expect(text(d.el)).toContain("Claude Code")
  })
  test("a managed host takes no agents", async () => {
    const fake = world({ type: "managed", features: [] })
    const d = keep(draw((c) => agentsView(c), target, fake))
    await until(() => text(d.el).includes("takes no agent CLIs"), "the note")
    expect(d.el.querySelector("[aria-label='Add an agent']")).toBeNull()
  })
  test("a failing status read shows beside the agents the profile installs", async () => {
    const fake = world()
    fake.handlers.set("host Providers.list", () => {
      throw new Error("the service is starting")
    })
    const d = keep(draw((c) => agentsView(c), target, fake))
    await until(() => text(d.el).includes("could not be read"), "the warning")
    expect(text(d.el)).toContain("Claude Code")
  })
})

void Api
