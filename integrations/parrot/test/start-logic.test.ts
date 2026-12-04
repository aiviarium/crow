// The pure parts of starting a session, the composer's choices and the request cards.

import { describe, expect, it } from "bun:test"
import type { Approval, Provider, Questions } from "@aiviarium/parrot-api"
import { can, effortsFor, pick } from "../src/providers"
import { commandItems, deliveries } from "../src/views/chat"
import { answersOf, approvalButtons, subjectLines } from "../src/views/requests"
import { settingsFor, worktreePath } from "../src/views/start"

const provider = (more: Partial<Provider> = {}): Provider => ({
  id: "fake",
  label: "Fake",
  status: "ready",
  features: ["steer", "interrupt"],
  models: [
    { id: "small", label: "Small", efforts: ["low", "high"] },
    { id: "large", label: "Large", efforts: [] },
  ],
  efforts: [
    { id: "low", label: "Low", efforts: [] },
    { id: "medium", label: "Medium", efforts: [] },
    { id: "high", label: "High", efforts: [] },
  ],
  modes: [
    { id: "default", label: "Ask first", efforts: [] },
    { id: "plan", label: "Plan", efforts: [] },
  ],
  defaultModel: "large",
  defaultEffort: "medium",
  defaultMode: "default",
  commands: [
    { name: "compact", description: "Make room", kind: "command" },
    { name: "review", argumentHint: "[path]", kind: "skill" },
  ],
  ...more,
})

describe("an agent's settings", () => {
  it("offers a model's own efforts, else the agent's", () => {
    const p = provider()
    expect(effortsFor(p, "small").map((e) => e.id)).toEqual(["low", "high"])
    expect(effortsFor(p, "large").map((e) => e.id)).toEqual(["low", "medium", "high"])
    expect(effortsFor(p, undefined).map((e) => e.id)).toEqual(["low", "medium", "high"])
  })

  it("keeps what was picked where it is offered, else takes the default, else the first", () => {
    const p = provider()
    expect(pick(p.models, "small", p.defaultModel)).toBe("small")
    expect(pick(p.models, "gone", p.defaultModel)).toBe("large")
    expect(pick(p.models, undefined, "gone")).toBe("small")
    expect(pick([], "small")).toBeUndefined()
  })

  it("fits the effort to the model picked", () => {
    const p = provider()
    // Medium is the default, but the small model only takes low and high.
    expect(settingsFor(p, { model: "small" })).toEqual({ provider: "fake", model: "small", effort: "low", mode: "default" })
    expect(settingsFor(p, { model: "large", effort: "high", mode: "plan" })).toEqual({
      provider: "fake",
      model: "large",
      effort: "high",
      mode: "plan",
    })
    expect(settingsFor(p, {})).toMatchObject({ model: "large", effort: "medium" })
  })

  it("offers steering and interrupting only where the agent can", () => {
    expect(deliveries(provider()).map((d) => d.id)).toEqual(["steer", "queue", "interrupt"])
    expect(deliveries(provider({ features: [] })).map((d) => d.id)).toEqual(["queue"])
    expect(deliveries(undefined)).toEqual([])
    expect(can(provider(), "steer")).toBe(true)
    expect(can(undefined, "steer")).toBe(false)
  })

  it("puts commands and skills in the / menu", () => {
    expect(commandItems(provider())).toEqual([
      { id: "compact", label: "compact", description: "Make room", group: "Commands", icon: "terminal" },
      { id: "review", label: "review", description: "[path]", group: "Skills", icon: "sparkles" },
    ])
    expect(commandItems(undefined)).toEqual([])
  })
})

describe("requests", () => {
  const approval = (choices: Approval["choices"]): Approval => ({
    title: "Run a command",
    subject: { kind: "command", command: "make release", paths: [] },
    choices,
  })

  it("draws an approval's choices as allow once, allow for longer and deny", () => {
    const a = approval([
      { id: "deny", label: "Deny", intent: "deny", scope: "once" },
      { id: "always", label: "Always allow", intent: "allow", scope: "always" },
      { id: "session", label: "Allow for this session", intent: "allow", scope: "session" },
      { id: "once", label: "Allow", intent: "allow", scope: "once" },
    ])
    const b = approvalButtons(a)
    expect([b.allow?.id, b.longer?.id, b.deny?.id]).toEqual(["once", "session", "deny"])
    // One allow only: no third button.
    const one = approvalButtons(approval([{ id: "yes", label: "Yes", intent: "allow", scope: "always" }]))
    expect([one.allow?.id, one.longer, one.deny]).toEqual(["yes", undefined, undefined])
  })

  it("lists what an approval touches", () => {
    expect(subjectLines({ kind: "command", command: "make", paths: [] })).toEqual(["make"])
    expect(subjectLines({ kind: "files", paths: ["a.ts", "b.ts"] })).toEqual(["a.ts", "b.ts"])
    expect(subjectLines({ kind: "network", host: "example.test", paths: [] })).toEqual(["example.test"])
    expect(subjectLines({ kind: "tool", tool: "Search", paths: [] })).toEqual(["Search"])
  })

  it("answers questions with the options picked, or one's own answer", () => {
    const q: Questions = {
      questions: [
        { id: "colour", text: "Which colour?", options: [{ label: "red" }, { label: "blue" }], multiple: false, free: true },
        { id: "parts", text: "Which parts?", options: [{ label: "a" }, { label: "b" }], multiple: true, free: true },
      ],
    }
    expect(answersOf(q, {})).toEqual([
      { question: "colour", values: [] },
      { question: "parts", values: [] },
    ])
    expect(answersOf(q, { colour: { options: ["red"], own: " teal " }, parts: { options: ["a", "b"], own: "c" } })).toEqual([
      { question: "colour", values: ["teal"] },
      { question: "parts", values: ["a", "b", "c"] },
    ])
  })
})

describe("a new worktree's folder", () => {
  it("sits beside the checkout and is named after the branch", () => {
    expect(worktreePath("/srv/game", "feature/watering")).toBe("/srv/game-feature-watering")
    expect(worktreePath("/srv/game/", "Fix  Bug #3")).toBe("/srv/game-fix-bug-3")
  })

  it("is the checkout's own folder, for now, while the branch is empty", () => {
    expect(worktreePath("/srv/game", "")).toBe("/srv/game")
    expect(worktreePath("/srv/game", "///")).toBe("/srv/game")
  })
})
