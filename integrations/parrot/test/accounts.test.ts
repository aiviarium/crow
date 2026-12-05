// Whose account an agent runs on and what its terms let unattended sessions do, as the views read it.

import { describe, expect, it } from "bun:test"
import type { Provider } from "@aiviarium/parrot-api"
import { accountOf, automationFor, automationTerms, chosenBy, onAccount, ownerOf, principalLabel } from "../src/accounts"
import { stateMark } from "../src/format"

const provider = (o: Partial<Provider>): Provider => ({ id: "x", label: "Codex", ...o }) as Provider
const name = (p: string) => (p === "user:bob" ? "Bob" : principalLabel(p))

describe("whose account", () => {
  it("counts a credential that is not a key as an account, and an unnamed one only when it has an owner", () => {
    expect(onAccount(undefined)).toBe(false)
    expect(onAccount(provider({ credential: "apiKey" }))).toBe(false)
    expect(onAccount(provider({ credential: "account" }))).toBe(true)
    // A kind a newer service has is read as an account.
    expect(onAccount(provider({ credential: "token" as never }))).toBe(true)
    expect(onAccount(provider({}))).toBe(false)
    expect(onAccount(provider({ owner: "user:bob" }))).toBe(true)
  })

  it("reports the owner whenever the agent has one", () => {
    expect(ownerOf(provider({ owner: "user:bob" }))).toBe("user:bob")
    expect(ownerOf(provider({ owner: "" }))).toBeUndefined()
    expect(ownerOf(undefined)).toBeUndefined()
  })

  it("calls an account yours, or the person's by name", () => {
    expect(accountOf("user:ada", "user:ada", name)).toBe("your account")
    expect(accountOf("user:bob", "user:ada", name)).toBe("Bob's account")
    expect(accountOf("user:bob", undefined, name)).toBe("Bob's account")
    expect(accountOf("user:cy", "user:ada", name)).toBe("cy's account")
  })
})

describe("what automation may do on an account", () => {
  const consent = (o: Partial<Provider> = {}) =>
    provider({ credential: "account", owner: "user:ada", automation: "accountWithConsent", ...o })

  it("asks nothing where the agent runs on a key", () => {
    expect(automationFor(provider({ credential: "apiKey" }), "user:ada")).toBe("free")
    expect(automationFor(undefined, "user:ada")).toBe("free")
    expect(automationFor(provider({}), "user:ada")).toBe("free")
  })

  it("offers the choice to the owner only, and only where the terms give it", () => {
    expect(automationFor(consent(), "user:ada")).toBe("choice")
    expect(automationFor(consent(), "user:bob")).toBe("blocked")
    // Without knowing who the person is, no one is offered it.
    expect(automationFor(consent(), undefined)).toBe("blocked")
    expect(automationFor(consent({ owner: undefined }), "user:ada")).toBe("blocked")
    expect(automationFor(consent({ automation: "apiKey" }), "user:ada")).toBe("blocked")
    expect(automationFor(consent({ automation: undefined }), "user:ada")).toBe("blocked")
  })

  it("tells the terms of the provider", () => {
    expect(automationTerms(consent())).toContain("only for its owner's own work")
    expect(automationTerms(provider({ label: "Claude Code" }))).toContain("keep automation to API keys")
  })

  it("names who chose a subscription: you, a person, or the host's own call", () => {
    expect(chosenBy("user:ada", "user:ada", name)).toBe("you")
    expect(chosenBy("user:bob", "user:ada", name)).toBe("Bob")
    expect(chosenBy("", "user:ada", name)).toBe("the host")
  })
})

describe("a session that waits for a turn", () => {
  it("is marked as waiting for a free turn, unless it waits for a person", () => {
    expect(stateMark({ state: "idle", waiting: true })).toEqual({ tone: "info", label: "Waiting for a free turn" })
    expect(stateMark({ state: "waiting", waiting: true })?.label).toBe("Needs you")
    expect(stateMark({ state: "idle" })).toBeUndefined()
  })
})
