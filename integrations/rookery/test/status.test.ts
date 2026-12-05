import { expect, test } from "bun:test"
import type { host } from "@rookery/api"
import { sessionState, statusWord } from "../src/views/session"

type Agent = NonNullable<host.Session["agent"]>
const word = (state: string, blockedOn?: string) => statusWord({ state, blockedOn } as Agent)

test("a program's status is a word and a tone", () => {
  expect(word("working")).toEqual({ tone: "info", word: "working" })
  expect(word("blocked", "permission")).toEqual({ tone: "warn", word: "needs permission" })
  expect(word("blocked", "question")).toEqual({ tone: "warn", word: "has a question" })
  expect(word("blocked", "auth")).toEqual({ tone: "warn", word: "needs sign-in" })
  expect(word("blocked")).toEqual({ tone: "warn", word: "blocked" })
  expect(word("blocked", "other")).toEqual({ tone: "warn", word: "blocked" })
  expect(word("idle")).toEqual({ tone: "ok", word: "idle" })
  expect(word("done")).toEqual({ tone: "ok", word: "done" })
  expect(word("error")).toEqual({ tone: "danger", word: "error" })
  expect(word("running")).toEqual({ tone: "ok", word: "running" })
  expect(word("sleeping")).toEqual({ tone: "ok", word: "idle" })
})

test("a session without a report runs, and an ended one says so", () => {
  const s = { state: "running" } as host.Session
  expect(sessionState(s)).toEqual({ tone: "ok", word: "running" })
  expect(sessionState({ ...s, agent: { state: "working" } })).toEqual({ tone: "info", word: "working" })
  expect(sessionState({ ...s, state: "exited", exitCode: 2, agent: { state: "working" } })).toEqual({
    tone: "neutral",
    word: "exited 2",
  })
})
