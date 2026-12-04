import { afterEach, describe, expect, test } from "bun:test"
import { act } from "react"
import { hostHexOf, OPEN_AGENTS, type OpenAgents, START_SESSION, type StartSession } from "../src/agentcaps"
import { Api, type FeatureUse } from "../src/api"
import { registerConsole } from "../src/app"
import type { Call } from "../src/rpc"
import { toValueMap } from "../src/value"
import { AGENTS_FEATURE, agentRows, agentsView, enabledIn, installables, withAgents } from "../src/views/agents"
import { featureForm } from "../src/views/features"
import { safeUrl, signInReduce } from "../src/views/signin"
import { facetBytes, parrotAgents, parrotService, parrotServiceWithSignIn } from "./facets"
import { FakeRpc, HOST_HEX, HOST_ID } from "./fake"
import { button, type Drawn, draw, fill, flush, menuItem, NS, press, testUi, text, until } from "./render"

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

const use = (config: Record<string, boolean>, secrets?: string[]): FeatureUse => ({
  feature: AGENTS_FEATURE,
  config: toValueMap(config),
  ...(secrets ? { secrets } : {}),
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
  test("secrets are written as given next to the switches", () => {
    const cat = world().w.catalogue
    const out = withAgents(cat, [], all, new Set(["claude"]), { anthropic_api_key: "sk-test-1", openai_api_key: "" })
    expect(out[0]!.config).toMatchObject(toValueMap({ claude: true, anthropic_api_key: "sk-test-1", openai_api_key: "" }))
    expect(withAgents(cat, [], all, new Set(["claude"]))[0]!.config).not.toHaveProperty("anthropic_api_key")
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

/** A key's row in the API keys dialog. */
const keyRow = (dialog: Element, name: string) =>
  [...dialog.querySelectorAll("[role=group]")].find((g) => g.getAttribute("aria-label") === name) as HTMLElement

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
  test("API keys show whether each is set, never a value, and save only what was changed", async () => {
    const fake = world({ features: [use({ claude: true, codex: false }, ["openai_api_key"])] })
    const d = keep(draw((c) => agentsView(c), target, fake))
    await until(() => text(d.el).includes("Signed out"), "the page")
    press(button(d.el, "API keys"))
    await until(() => text(document.body).includes("OpenAI API key"), "the dialog")
    const dialog = document.body.querySelector(".sp-dialog") as HTMLElement
    expect(text(dialog)).toContain("Anthropic API key")
    // The OpenAI key has a value, the Anthropic one has none; the dialog holds no input before Change or Set.
    expect(dialog.querySelectorAll("input")).toHaveLength(0)
    expect(text(dialog)).toContain("replaces a ChatGPT sign-in")
    expect(button(dialog, "Save and apply").disabled).toBe(true)
    press(button(keyRow(dialog, "Anthropic API key"), "Set"))
    await until(() => dialog.querySelectorAll("input").length === 1, "the input")
    expect((dialog.querySelector("input") as HTMLInputElement).value).toBe("")
    expect((dialog.querySelector("input") as HTMLInputElement).type).toBe("password")
    fill(dialog, "New Anthropic API key", "sk-test-aaa")
    await until(() => !button(dialog, "Save and apply").disabled, "Save enabled")
    press(button(dialog, "Save and apply"))
    await until(() => fake.called("Profiles.put").length === 1, "the profile saved")
    const written = (fake.called("Profiles.put")[0]!.input as { profile: { features: FeatureUse[] } }).profile.features[0]!.config
    // The typed key is sent; the key left alone is left out, which keeps it.
    expect(written.anthropic_api_key).toEqual({ variant: "text", value: "sk-test-aaa" })
    expect(written).not.toHaveProperty("openai_api_key")
    await until(() => fake.called("Actions.apply").length === 1, "the apply")
    await until(() => text(document.body).includes("Revision 2 is applied"), "the apply followed to its end")
    expect(text(document.body)).not.toContain("sk-test-aaa")
  })
  test("a key is cleared by writing an empty value, and the clear can be undone", async () => {
    const fake = world({ features: [use({ claude: true, codex: false }, ["openai_api_key"])] })
    const d = keep(draw((c) => agentsView(c), target, fake))
    await until(() => text(d.el).includes("Signed out"), "the page")
    press(button(d.el, "API keys"))
    await until(() => text(document.body).includes("OpenAI API key"), "the dialog")
    const dialog = document.body.querySelector(".sp-dialog") as HTMLElement
    // Only a key that has a value can be cleared.
    expect(() => button(keyRow(dialog, "Anthropic API key"), "Clear")).toThrow()
    press(button(keyRow(dialog, "OpenAI API key"), "Clear"))
    await until(() => text(dialog).includes("Will be cleared"), "the clear")
    press(button(dialog, "Undo"))
    await until(() => !text(dialog).includes("Will be cleared"), "the undo")
    expect(button(dialog, "Save and apply").disabled).toBe(true)
    press(button(keyRow(dialog, "OpenAI API key"), "Clear"))
    await until(() => !button(dialog, "Save and apply").disabled, "Save enabled")
    press(button(dialog, "Save and apply"))
    await until(() => fake.called("Profiles.put").length === 1, "the profile saved")
    const written = (fake.called("Profiles.put")[0]!.input as { profile: { features: FeatureUse[] } }).profile.features[0]!.config
    expect(written.openai_api_key).toEqual({ variant: "text", value: "" })
    expect(written).not.toHaveProperty("anthropic_api_key")
  })
  test("a failed save keeps the dialog and what was typed", async () => {
    const fake = world()
    fake.handlers.set("rookery.profiles Profiles.put", () => {
      throw new Error("the profile changed")
    })
    const d = keep(draw((c) => agentsView(c), target, fake))
    await until(() => text(d.el).includes("Signed out"), "the page")
    press(button(d.el, "API keys"))
    await until(() => text(document.body).includes("Anthropic API key"), "the dialog")
    const dialog = document.body.querySelector(".sp-dialog") as HTMLElement
    press(button(keyRow(dialog, "Anthropic API key"), "Set"))
    await until(() => dialog.querySelectorAll("input").length === 1, "the input")
    fill(dialog, "New Anthropic API key", "sk-test-bbb")
    await until(() => !button(dialog, "Save and apply").disabled, "Save enabled")
    press(button(dialog, "Save and apply"))
    await until(() => fake.called("Profiles.put").length === 1, "the save tried")
    await flush()
    expect(document.body.querySelector(".sp-dialog")).not.toBeNull()
    expect((document.body.querySelector(".sp-dialog input") as HTMLInputElement).value).toBe("sk-test-bbb")
    expect(fake.called("Actions.apply")).toHaveLength(0)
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
  test("the console offers its Agents page to Parrot's dialog", async () => {
    const t = testUi()
    const opened: unknown[] = []
    // The navigation is shared by the tests: its open is put back at the end.
    const nav = t.ui.nav as unknown as { open: (...a: unknown[]) => void }
    const original = nav.open
    nav.open = (...a) => opened.push(a)
    const b = bus()
    const stop = registerConsole(t.ui, new Api(new FakeRpc()), NS, undefined, b.caps)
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
