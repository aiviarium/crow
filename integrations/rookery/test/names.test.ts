// What a link's tab is called before its page is known.

import { expect, describe as group, test } from "bun:test"
import type { Ref } from "@crow/kit"
import type { Api, Conversation } from "../src/api"
import { kinds } from "../src/views/common"
import { type NameSources, refLabels } from "../src/views/names"
import { flush, NS } from "./render"

const k = kinds(NS)

function setup(more: { spaces?: (id: string) => Promise<{ name: string }>; conversations?: Conversation[] } = {}) {
  let changes = 0
  const fetched: string[] = []
  const conversations = new Map((more.conversations ?? []).map((c) => [c.id, c]))
  const spaceReads: string[] = []
  const s = {
    api: {
      spaces: {
        get: (id: string) => {
          spaceReads.push(id)
          return (more.spaces ?? (async () => ({ name: "Launch" })))(id)
        },
      },
      documents: { get: async () => ({ title: "Plan" }) },
      issues: { get: async () => ({ key: "ROOK-4", title: "Restart" }) },
    } as unknown as Api,
    ns: NS,
    person: (p: string) => p.replace(/^user:/, "").replace(/^./, (c) => c.toUpperCase()),
    hosts: { byId: (id: string) => (id === "h1" ? { name: "studio-7" } : undefined) },
    messages: {
      get: (id: string) => conversations.get(id),
      fetch: async (id: string) => void fetched.push(id),
      me: () => "user:ada",
    },
    sources: { repoState: () => undefined, change: () => undefined },
    changed: () => void changes++,
  } as unknown as NameSources
  const labels = refLabels(s)
  const nameOf = (ref: Ref) => {
    for (const r of labels.filter((l) => l.for === ref.kind)) {
      const n = r.name?.(ref)
      if (n) return n
    }
    return labels.find((l) => l.for === ref.kind)?.noun
  }
  return { nameOf, changes: () => changes, fetched, spaceReads }
}

const conversation = (id: string, members: string[]): Conversation =>
  ({ id, kind: "direct", name: "", members, createdBy: members[0] ?? "user:ada" }) as unknown as Conversation

group("names of things opened by a link", () => {
  test("each kind has a noun until it has a name", () => {
    const { nameOf } = setup()
    expect(nameOf({ kind: k.host, id: "h2" })).toBe("Host")
    expect(nameOf({ kind: k.job, id: "j" })).toBe("Job")
    expect(nameOf({ kind: k.change, id: "c" })).toBe("Change request")
  })

  test("a host is named by its record", () => {
    expect(setup().nameOf({ kind: k.host, id: "h1" })).toBe("studio-7")
  })

  test("a direct conversation is named after the other person, and read from the hub when the list lacks it", () => {
    const { nameOf, fetched } = setup({ conversations: [conversation("c1", ["user:ada", "user:mo"])] })
    expect(nameOf({ kind: k.conversation, id: "c1" })).toBe("Mo")
    expect(nameOf({ kind: k.conversation, id: "c9" })).toBe("Conversation")
    // Asked again before the read is back, it isn't read again.
    expect(nameOf({ kind: k.conversation, id: "c9" })).toBe("Conversation")
    expect(fetched).toEqual(["c9"])
  })

  test("a project's name is read once, and shown when it has come", async () => {
    const { nameOf, changes, spaceReads } = setup()
    const space = { kind: k.space, id: "s1" }
    expect(nameOf(space)).toBe("Project")
    expect(nameOf(space)).toBe("Project")
    await flush(5)
    expect(nameOf(space)).toBe("Launch")
    expect(spaceReads).toEqual(["s1"])
    expect(changes()).toBe(1)
  })

  test("a name that can't be read is not asked for again", async () => {
    const { nameOf, spaceReads } = setup({
      spaces: async () => {
        throw new Error("no access")
      },
    })
    const space = { kind: k.space, id: "s2" }
    expect(nameOf(space)).toBe("Project")
    await flush(5)
    expect(nameOf(space)).toBe("Project")
    expect(spaceReads).toEqual(["s2"])
  })
})
