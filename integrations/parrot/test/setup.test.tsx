import { afterEach, describe, expect, test } from "bun:test"
import { schema } from "@aiviarium/sparrow"
import { Api, type FeatureUse } from "@crow/console/api"
import { hostHexOf } from "@crow/console/caps"
import type { Call } from "@crow/console/rpc"
import { Code, RpcError } from "@crow/console/rpc"
// The Rookery console's test doubles: its fake hub and how its pages are drawn.
import { type Facet, facetBytes, facetOf } from "@crow/console/test/facets"
import { FakeRpc, HOST_HEX, HOST_ID } from "@crow/console/test/fake"
import { button, type Drawn, draw, fill, flush, menuItem, NS, press, testUi, text, until } from "@crow/console/test/render"
import { toValueMap } from "@crow/console/value"
import { featureForm } from "@crow/rookery/console"
import { act } from "react"
import { OPEN_AGENTS, type OpenAgents, START_SESSION, type StartSession } from "../src/caps"
import { AGENTS_FEATURE, agentRows, agentsView, enabledIn, installables, withAgents } from "../src/setup/agents"
import { registerSetup } from "../src/setup/app"
import { safeUrl, signInReduce } from "../src/setup/signin"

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

const { T } = schema

/** parrot/agents' facet: one switch per agent CLI. */
const parrotAgents = facetOf("parrot.agents", {
  Config: [
    { name: "claude", type: T.bool, ann: { "rookery.ui.label": "Claude Code", "rookery.ui.default": true } },
    { name: "codex", type: T.bool, ann: { "rookery.ui.label": "Codex", "rookery.ui.default": true } },
    { name: "opencode", type: T.bool, ann: { "rookery.ui.label": "opencode", "rookery.ui.default": false } },
    { name: "pi", type: T.bool, ann: { "rookery.ui.label": "Pi", "rookery.ui.default": false } },
    { name: "gemini", type: T.bool, ann: { "rookery.ui.label": "Gemini CLI", "rookery.ui.default": false } },
  ],
})

function providers(...names: string[]): Facet {
  return {
    ...facetOf("parrot.agents", {}),
    services: [
      {
        id: 0,
        name: "Providers",
        annotations: {},
        methods: names.map((name, id) => ({ id, name, input: T.unit, output: T.string, errors: [], flags: 0, annotations: {} })),
      },
    ],
  }
}

/** The part of Parrot's service these tests read: its Providers service, as a service before sign-in has it. */
const parrotService: Facet = providers("list")

/** The same service with the sign-in methods of parrot.agents 1.1. */
const parrotServiceWithSignIn: Facet = providers("list", "signIn", "answerSignIn", "signOut")

const SERVICE = `host.${HOST_HEX}.svc.parrot.service.parrot`
const target = { target: { kind: "rookery.console.host", id: HOST_ID, label: "web-1" } }

const use = (config: Record<string, boolean>): FeatureUse => ({
  feature: AGENTS_FEATURE,
  config: toValueMap(config),
})

/** A hub whose catalogue has the agents feature and whose host is a nest with these features and Parrot's service. */
function world(
  o: { features?: FeatureUse[]; type?: "nest" | "managed"; service?: boolean; level?: "view" | "manage"; signIn?: boolean } = {},
) {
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
    fake.w.schemas[SERVICE] = o.signIn ? parrotServiceWithSignIn : parrotService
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
  test("a grouped switch is an option, not an agent", () => {
    const withOption = {
      fields: [
        { key: "claude", kind: "boolean", title: "Claude Code", default: true },
        { key: "statusHooks", kind: "boolean", title: "Agent status in terminals", default: true, group: "Options" },
      ],
      defaults: {},
    } as unknown as Parameters<typeof installables>[0]
    expect(installables(withOption).map((a) => a.key)).toEqual(["claude"])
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
  test("a plugin list that fails does not fail the page: the agents still list", async () => {
    const fake = world()
    fake.facetNames.push("rookery.plugins")
    fake.on("rookery.plugins", "Plugins.list", () => {
      throw new RpcError(Code.unavailable, "the plugin host is restarting")
    })
    const d = keep(draw((c) => agentsView(c), target, fake))
    await until(() => text(d.el).includes("Claude Code"), "the agents")
    expect(text(d.el)).not.toContain("Could not load")
    expect(text(d.el)).not.toContain("restarting")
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
  test("the page holds no API keys: they come with signing in", async () => {
    const fake = world()
    const d = keep(draw((c) => agentsView(c), target, fake))
    await until(() => text(d.el).includes("Signed out"), "the page")
    expect(() => button(d.el, "API keys")).toThrow()
  })
  test("people who may only view see the status and no way to change it", async () => {
    const fake = world({ level: "view", features: [use({ claude: true, codex: true })] })
    const d = keep(draw((c) => agentsView(c), target, fake))
    await until(() => text(d.el).includes("Signed out"), "the page")
    await flush()
    expect(d.el.querySelector("[aria-label='Add an agent']")).toBeNull()
    expect(d.el.querySelector("[aria-label='Codex actions']")).toBeNull()
    expect(() => button(d.el, "API keys")).toThrow()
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

/** A sign-in stream the test feeds: events pushed one by one, an end, or a failure. */
function scripted() {
  const queue: unknown[] = []
  let wake: (() => void) | undefined
  let ended = false
  let failure: Error | undefined
  let cancelled = false
  const call: Call = {
    async *[Symbol.asyncIterator]() {
      for (;;) {
        if (queue.length) {
          yield queue.shift()
          continue
        }
        if (failure) throw failure
        if (ended || cancelled) return
        await new Promise<void>((r) => {
          wake = r
        })
      }
    },
    result: async () => null,
    bytes: async () => new Uint8Array(),
    async *byteChunks() {},
    sendBytes: async () => {},
    cancel() {
      cancelled = true
      wake?.()
    },
  }
  const poke = () => wake?.()
  return {
    call,
    push: (ev: unknown) => {
      queue.push(ev)
      poke()
    },
    fail: (e: Error) => {
      failure = e
      poke()
    },
    end: () => {
      ended = true
      poke()
    },
    cancelled: () => cancelled,
  }
}

const provider = (id: string, status: string) => ({ id, label: id, status, features: [], models: [], efforts: [], modes: [] })
const step = (o: { expectsCode: boolean }) => ({
  variant: "step",
  value: {
    id: "s1",
    expectsCode: o.expectsCode,
    auth: { text: "Open the page and sign in.", url: "https://example.com/fake-agent/sign-in", code: "FAKE-1234" },
  },
})

describe("signing an agent in", () => {
  const withSignIn = () => world({ signIn: true, features: [use({ claude: true, codex: false })] })
  test("the page, a code to enter, a pasted code, and the agent ready", async () => {
    const fake = withSignIn()
    const s = scripted()
    fake.serverStreams.set("host Providers.signIn", () => s.call)
    const d = keep(draw((c) => agentsView(c), target, fake))
    await until(() => text(d.el).includes("Signed out"), "the page")
    button(d.el, "Sign in").click()
    await until(() => fake.called("Providers.signIn").length === 1, "the sign-in started")
    expect(fake.called("Providers.signIn")[0]).toEqual({
      facet: SERVICE,
      method: "Providers.signIn",
      input: { provider: "claude" },
    })
    s.push(step({ expectsCode: true }))
    await until(() => text(document.body).includes("FAKE-1234"), "the step")
    const link = document.body.querySelector("a[href='https://example.com/fake-agent/sign-in']")
    expect(link).not.toBeNull()
    expect(link?.getAttribute("target")).toBe("_blank")
    expect(text(document.body)).toContain("Copy")
    fill(document.body, "Code the page shows", "fake-code")
    button(document.body, "Continue").click()
    await until(() => fake.called("Providers.answerSignIn").length === 1, "the answer")
    expect(fake.called("Providers.answerSignIn")[0]?.input).toEqual({ provider: "claude", step: "s1", code: "fake-code" })
    // The pasted code is not kept in the field.
    expect((document.body.querySelector("#signin-code") as HTMLInputElement).value).toBe("")
    s.push({ variant: "finished", value: provider("claude", "ready") })
    await until(() => text(document.body).includes("Signed in to Claude Code"), "the end")
    await until(() => fake.called("Providers.list").length >= 2, "the statuses read again")
    expect(JSON.stringify(fake.calls.filter((c) => c.method !== "Providers.answerSignIn"))).not.toContain("fake-code")
  })
  test("an agent with several ways to sign in asks which before the first step", async () => {
    const fake = withSignIn()
    fake.handlers.set("host Providers.list", () => [
      {
        ...provider("claude", "signedOut"),
        signInMethods: [
          { id: "anthropic", label: "Anthropic", help: "A Claude account." },
          { id: "openrouter", label: "OpenRouter" },
        ],
      },
    ])
    const s = scripted()
    fake.serverStreams.set("host Providers.signIn", () => s.call)
    const d = keep(draw((c) => agentsView(c), target, fake))
    await until(() => text(d.el).includes("Signed out"), "the page")
    button(d.el, "Sign in").click()
    await until(() => text(document.body).includes("OpenRouter"), "the methods")
    expect(text(document.body)).toContain("A Claude account.")
    await flush()
    expect(fake.called("Providers.signIn")).toHaveLength(0)
    button(document.body, "OpenRouter").click()
    await until(() => fake.called("Providers.signIn").length === 1, "the sign-in started")
    expect(fake.called("Providers.signIn")[0]?.input).toEqual({ provider: "claude", method: "openrouter" })
    s.push(step({ expectsCode: false }))
    await until(() => text(document.body).includes("FAKE-1234"), "the step")
  })
  test("a step that expects no code shows no field; closing cancels the sign-in", async () => {
    const fake = withSignIn()
    const s = scripted()
    fake.serverStreams.set("host Providers.signIn", () => s.call)
    const d = keep(draw((c) => agentsView(c), target, fake))
    await until(() => text(d.el).includes("Signed out"), "the page")
    button(d.el, "Sign in").click()
    s.push(step({ expectsCode: false }))
    await until(() => text(document.body).includes("FAKE-1234"), "the step")
    expect(document.body.querySelector("#signin-code")).toBeNull()
    button(document.body, "Cancel").click()
    await until(() => s.cancelled(), "the call cancelled")
    expect(fake.called("Providers.answerSignIn")).toHaveLength(0)
  })
  test("a code shown in one step stays on the screen while the next asks for the paste", async () => {
    const fake = withSignIn()
    const s = scripted()
    fake.serverStreams.set("host Providers.signIn", () => s.call)
    const d = keep(draw((c) => agentsView(c), target, fake))
    await until(() => text(d.el).includes("Signed out"), "the page")
    button(d.el, "Sign in").click()
    s.push(step({ expectsCode: false }))
    await until(() => text(document.body).includes("FAKE-1234"), "the first step")
    s.push({ variant: "step", value: { id: "s2", expectsCode: true, auth: { text: "Paste the code the page shows." } } })
    await until(() => !!document.body.querySelector("#signin-code"), "the second step")
    expect(text(document.body)).toContain("FAKE-1234")
    expect(text(document.body)).toContain("Open the page and sign in.")
    expect(document.body.querySelectorAll("a[href^='https://example.com']")).toHaveLength(1)
  })
  test("a failed sign-in says why, with no code in it", async () => {
    const fake = withSignIn()
    const s = scripted()
    fake.serverStreams.set("host Providers.signIn", () => s.call)
    const d = keep(draw((c) => agentsView(c), target, fake))
    await until(() => text(d.el).includes("Signed out"), "the page")
    button(d.el, "Sign in").click()
    s.push(step({ expectsCode: true }))
    await until(() => text(document.body).includes("FAKE-1234"), "the step")
    s.fail(new Error("the code was refused: [code]"))
    await until(() => text(document.body).includes("The sign-in failed"), "the failure")
    expect(text(document.body)).toContain("the code was refused: [code]")
    expect(document.body.querySelector("#signin-code")).toBeNull()
  })
  test("an API key is taken in a password input, sent as the answer, and kept nowhere else", async () => {
    const fake = withSignIn()
    fake.handlers.set("host Providers.list", () => [
      {
        ...provider("claude", "signedOut"),
        signInMethods: [
          { id: "account", label: "Claude account" },
          { id: "key", label: "Anthropic API key" },
        ],
      },
    ])
    const s = scripted()
    fake.serverStreams.set("host Providers.signIn", () => s.call)
    const d = keep(draw((c) => agentsView(c), target, fake))
    await until(() => text(d.el).includes("Signed out"), "the page")
    button(d.el, "Sign in").click()
    await until(() => text(document.body).includes("Anthropic API key"), "the methods")
    button(document.body, "Anthropic API key").click()
    await until(() => fake.called("Providers.signIn").length === 1, "the sign-in started")
    expect(fake.called("Providers.signIn")[0]?.input).toEqual({ provider: "claude", method: "key" })
    s.push({
      variant: "step",
      value: { id: "k1", expectsCode: true, secret: true, auth: { text: "Paste an Anthropic API key." } },
    })
    await until(() => !!document.body.querySelector("#signin-code"), "the key step")
    const input = document.body.querySelector("#signin-code") as HTMLInputElement
    expect(input.type).toBe("password")
    expect(input.autocomplete).toBe("new-password")
    expect(text(document.body)).toContain("API key")
    expect(text(document.body)).not.toContain("Code the page shows")
    fill(document.body, "API key", "sk-test-made-up")
    expect((document.body.querySelector("#signin-code") as HTMLInputElement).type).toBe("password")
    button(document.body, "Continue").click()
    await until(() => fake.called("Providers.answerSignIn").length === 1, "the answer")
    expect(fake.called("Providers.answerSignIn")[0]?.input).toEqual({ provider: "claude", step: "k1", code: "sk-test-made-up" })
    // What was typed is gone from the field and appears nowhere on the page.
    expect((document.body.querySelector("#signin-code") as HTMLInputElement).value).toBe("")
    s.push({ variant: "finished", value: { ...provider("claude", "ready"), credential: "apiKey" } })
    await until(() => text(document.body).includes("Signed in to Claude Code"), "the end")
    expect(document.body.innerHTML).not.toContain("sk-test-made-up")
    expect(JSON.stringify(fake.calls.filter((c) => c.method !== "Providers.answerSignIn"))).not.toContain("sk-test-made-up")
  })
  test("a ready agent says it is signed in by key, and can be signed in again another way", async () => {
    const fake = withSignIn()
    fake.handlers.set("host Providers.list", () => [
      {
        ...provider("claude", "ready"),
        credential: "apiKey",
        signInMethods: [
          { id: "account", label: "Claude account" },
          { id: "key", label: "Anthropic API key" },
        ],
      },
    ])
    const d = keep(draw((c) => agentsView(c), target, fake))
    await until(() => text(d.el).includes("Ready"), "the page")
    expect(text(d.el)).toContain("API key")
    button(d.el, "Sign in").click()
    await until(() => text(document.body).includes("Claude account"), "the methods")
  })
  const ownedByAda = () => {
    const fake = withSignIn()
    fake.handlers.set("host Providers.list", () => [
      {
        ...provider("claude", "ready"),
        credential: "account",
        owner: "user:ada",
        signInMethods: [{ id: "account", label: "Claude account" }],
      },
    ])
    return fake
  }
  test("a ready agent on an account names the person whose it is", async () => {
    const d = keep(draw((c) => agentsView(c), target, ownedByAda()))
    await until(() => text(d.el).includes("Ready"), "the page")
    expect(text(d.el)).toContain("Account of Ada")
  })
  test("a sign-in over another person's account fails as written, and a manager may sign in anyway", async () => {
    const fake = ownedByAda()
    const refused = scripted()
    refused.fail(
      new RpcError(Code.failedPrecondition, "claude is signed in to the subscription of user:ada: they sign out first"),
    )
    const again = scripted()
    const calls = [refused.call, again.call]
    fake.serverStreams.set("host Providers.signIn", () => calls.shift() ?? again.call)
    const d = keep(draw((c) => agentsView(c), target, fake))
    await until(() => text(d.el).includes("Ready"), "the page")
    button(d.el, "Sign in").click()
    await until(() => text(document.body).includes("Claude account"), "the methods")
    button(document.body, "Claude account").click()
    await until(() => text(document.body).includes("The sign-in failed"), "the refusal")
    expect(text(document.body)).toContain("they sign out first")
    expect(fake.called("Providers.signIn")[0]?.input).toEqual({ provider: "claude", method: "account" })
    button(document.body, "Sign in anyway").click()
    await until(() => fake.called("Providers.signIn").length === 2, "the second sign-in")
    expect(fake.called("Providers.signIn")[1]?.input).toEqual({ provider: "claude", method: "account", replace: true })
    again.push(step({ expectsCode: false }))
    await until(() => text(document.body).includes("FAKE-1234"), "the step of the second sign-in")
    expect(text(document.body)).not.toContain("The sign-in failed")
  })
  test("no Sign in anyway for another refusal, or when no one owns the account", async () => {
    const fake = ownedByAda()
    const s = scripted()
    s.fail(new RpcError(Code.unavailable, "the host is gone"))
    fake.serverStreams.set("host Providers.signIn", () => s.call)
    const d = keep(draw((c) => agentsView(c), target, fake))
    await until(() => text(d.el).includes("Ready"), "the page")
    button(d.el, "Sign in").click()
    await until(() => text(document.body).includes("Claude account"), "the methods")
    button(document.body, "Claude account").click()
    await until(() => text(document.body).includes("The sign-in failed"), "the failure")
    expect(() => button(document.body, "Sign in anyway")).toThrow()

    const unowned = withSignIn()
    unowned.handlers.set("host Providers.list", () => [
      { ...provider("claude", "ready"), credential: "account", signInMethods: [{ id: "account", label: "Claude account" }] },
    ])
    const t = scripted()
    t.fail(new RpcError(Code.failedPrecondition, "claude is signed in elsewhere"))
    unowned.serverStreams.set("host Providers.signIn", () => t.call)
    const d2 = keep(draw((c) => agentsView(c), target, unowned))
    await until(() => text(d2.el).includes("Ready"), "the second page")
    button(d2.el, "Sign in").click()
    await until(
      () => document.body.querySelectorAll(".sp-dialog").length > 1 || text(document.body).includes("Claude account"),
      "the methods",
    )
    button(document.body, "Claude account").click()
    await until(() => text(document.body).includes("signed in elsewhere"), "the failure")
    expect(() => button(document.body, "Sign in anyway")).toThrow()
  })
  test("a ready agent can be signed out after a confirmation", async () => {
    const fake = withSignIn()
    fake.handlers.set("host Providers.list", () => [provider("claude", "ready")])
    fake.handlers.set("host Providers.signOut", () => provider("claude", "signedOut"))
    const d = keep(draw((c) => agentsView(c), target, fake))
    await until(() => text(d.el).includes("Ready"), "the page")
    button(d.el, "Sign out").click()
    await until(() => fake.called("Providers.signOut").length === 1, "the sign-out")
    expect(fake.called("Providers.signOut")[0]?.input).toBe("claude")
    await until(() => fake.called("Providers.list").length >= 2, "the statuses read again")
  })
  test("a service without the sign-in methods offers none", async () => {
    const fake = world({ features: [use({ claude: true, codex: false })] })
    const d = keep(draw((c) => agentsView(c), target, fake))
    await until(() => text(d.el).includes("Signed out"), "the page")
    expect(() => button(d.el, "Sign in")).toThrow()
  })
  test("people who may only view cannot sign in", async () => {
    const fake = world({ signIn: true, level: "view", features: [use({ claude: true, codex: false })] })
    const d = keep(draw((c) => agentsView(c), target, fake))
    await until(() => text(d.el).includes("Signed out"), "the page")
    expect(() => button(d.el, "Sign in")).toThrow()
  })
})

describe("the steps of a sign-in", () => {
  test("a step, then the end; an event it doesn't know changes nothing", () => {
    const s0 = { steps: [], answering: false }
    const a = signInReduce(s0, step({ expectsCode: true }) as never)
    expect(a.step?.id).toBe("s1")
    const next = signInReduce(a, { variant: "step", value: { id: "s2", expectsCode: true, auth: { text: "Paste it." } } })
    // The first step stays, and the last is the one that asks.
    expect(next.steps.map((x) => x.id)).toEqual(["s1", "s2"])
    expect(next.step?.id).toBe("s2")
    expect(signInReduce(a, { variant: "newer" })).toBe(a)
    const b = signInReduce(a, { variant: "finished", value: provider("claude", "signedOut") } as never)
    expect(b.step).toBeUndefined()
    expect(b.finished?.status).toBe("signedOut")
  })
  test("a page that is not a web address gets no link", () => {
    expect(safeUrl("https://example.com/a")).toBe("https://example.com/a")
    expect(safeUrl("javascript:alert(1)")).toBeUndefined()
    expect(safeUrl("not a url")).toBeUndefined()
    expect(safeUrl(undefined)).toBeUndefined()
  })
})

/** The client's capability bus, with what a module offers in it. */
function bus(offered: Record<string, unknown> = {}) {
  const have = new Map(Object.entries(offered))
  const listeners = new Map<string, Set<(v: unknown) => void>>()
  return {
    have,
    caps: {
      get: <T,>(key: string) => have.get(key) as T | undefined,
      on: <T,>(key: string, cb: (v: T | undefined) => void) => {
        const set = listeners.get(key) ?? new Set()
        listeners.set(key, set)
        set.add(cb as (v: unknown) => void)
        // As the hub's bus does: what is there is told at once.
        if (have.has(key)) cb(have.get(key) as T)
        return () => set.delete(cb as (v: unknown) => void)
      },
      provide: <T,>(key: string, v: T) => {
        have.set(key, v)
        for (const cb of listeners.get(key) ?? []) cb(v)
        return () => have.delete(key)
      },
    },
  }
}

describe("using an agent that is ready", () => {
  const ready = () => {
    const fake = world({ signIn: true, features: [use({ claude: true, codex: false })] })
    fake.handlers.set("host Providers.list", () => [provider("claude", "ready")])
    return fake
  }
  test("a ready agent can start a session on the host, with Parrot's dialog", async () => {
    const started: unknown[] = []
    const b = bus({ [START_SESSION]: ((o) => started.push(o)) as StartSession })
    const d = keep(draw((c) => agentsView(c), target, ready(), b.caps))
    await until(() => text(d.el).includes("Ready"), "the page")
    button(d.el, "Start a session").click()
    expect(started).toEqual([{ host: HOST_HEX, provider: "claude" }])
  })
  test("Parrot's side that comes after the page is picked up", async () => {
    const started: unknown[] = []
    const b = bus()
    const d = keep(draw((c) => agentsView(c), target, ready(), b.caps))
    await until(() => text(d.el).includes("Ready"), "the page")
    expect(() => button(d.el, "Start a session")).toThrow()
    act(() => {
      b.caps.provide(START_SESSION, ((o) => started.push(o)) as StartSession)
    })
    await until(() => !!button(d.el, "Start a session"), "the action")
  })
  test("without Parrot's side on the page there is no way to start", async () => {
    const d = keep(draw((c) => agentsView(c), target, ready(), bus().caps))
    await until(() => text(d.el).includes("Ready"), "the page")
    expect(() => button(d.el, "Start a session")).toThrow()
  })
  test("a person who may only use the host can start a session but not sign out", async () => {
    const fake = ready()
    fake.w.hosts[0]!.level = "use"
    const b = bus({ [START_SESSION]: (() => {}) as StartSession })
    const d = keep(draw((c) => agentsView(c), target, fake, b.caps))
    await until(() => text(d.el).includes("Ready"), "the page")
    expect(button(d.el, "Start a session")).toBeDefined()
    expect(() => button(d.el, "Sign out")).toThrow()
  })
  test("the setup offers a host's Agents page to the start dialog", async () => {
    const t = testUi()
    const opened: unknown[] = []
    // The navigation is shared by the tests: its open is put back at the end.
    const nav = t.ui.nav as unknown as { open: (...a: unknown[]) => void }
    const original = nav.open
    nav.open = (...a) => opened.push(a)
    const b = bus()
    const stop = registerSetup(t.ui, new Api(new FakeRpc()), NS, b.caps)
    ;(b.have.get(OPEN_AGENTS) as OpenAgents)(HOST_HEX)
    expect(opened).toEqual([
      [
        { kind: `${NS}.host`, id: HOST_ID },
        { from: `${NS}.hosts`, page: `${NS}.host.agents` },
      ],
    ])
    stop()
    nav.open = original
    expect(b.have.has(OPEN_AGENTS)).toBe(false)
    t.dispose()
  })
})

describe("hostHexOf", () => {
  const hex = "0f7c2a9e1b3d4c5e8f60123456789abc"
  test("reads a host's facets, on the hub or through a linked one as the desktop app names them", () => {
    expect(hostHexOf(`host.${hex}`)).toBe(hex)
    expect(hostHexOf(`host.${hex}.svc.parrot.service.parrot`)).toBe(hex)
    expect(hostHexOf(`hub.example.test-7443/host.${hex}.svc.parrot.service.parrot`)).toBe(hex)
  })
  test("is nothing for a facet that is not a host's", () => {
    expect(hostHexOf("rookery.console")).toBeUndefined()
    expect(hostHexOf(`a/b/host.${hex}`)).toBeUndefined()
    expect(hostHexOf("host.beta.parrot")).toBeUndefined()
  })
})
