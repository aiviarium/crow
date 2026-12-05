import { describe, expect, it } from "bun:test"
import type { Item, ItemBody } from "@aiviarium/parrot-api"
import { isQueued, queuedIn } from "../src/conversation"
import { type Ended, Follow } from "../src/follow"
import { ago, stateMark } from "../src/format"
import { asParrotError, describe as describeError, machineLabel, machinesOf } from "../src/hub"
import { safeHref } from "../src/markdown"
import { kinds, sessionOf } from "../src/names"
import { initialLayout } from "../src/views/chat"
import { beforeIn, dropped } from "../src/views/queue"
import { blocksOf, childrenOf, diffCounts, patchOf, stepOf } from "../src/views/transcript"

let n = 0
function item(body: ItemBody, more: Partial<Item> = {}): Item {
  n++
  return { id: `i${n}`, session: "s", source: "native", at: new Date(0), streaming: false, seq: n, body, ...more }
}
const user = (text: string) => item({ variant: "user", value: { text, attachments: [], context: [], state: "sent" } })
const text = (t: string) => item({ variant: "assistant", value: { text: t } })
const command = (c: string, more: Partial<{ exitCode: number; status: string }> = {}) =>
  item({ variant: "command", value: { command: c, status: "completed", ...more } } as ItemBody)

describe("machines", () => {
  it("names a machine by its node, and the linked hub it is reached through", () => {
    expect(machineLabel("host.web-1.parrot")).toBe("web-1")
    expect(machineLabel("lab/host.web-1.parrot")).toBe("web-1 · lab")
    expect(machineLabel("parrot.studio")).toBe("parrot.studio")
    expect(machinesOf([{ name: "host.b.parrot" }, { name: "host.a.parrot" }]).map((m) => m.label)).toEqual(["a", "b"])
    // The service's version, where its facet names it.
    expect(machinesOf([{ name: "host.a.parrot", annotations: { "parrot.version": "0.13.0" } }])[0]!.version).toBe("0.13.0")
  })

  it("reads a Sparrow error's status and the service's words", () => {
    const e = asParrotError({ status: 9, message: "sparrow: failed_precondition: not ready", rawMessage: "not ready" })
    expect(e.code).toBe("failed_precondition")
    expect(e.message).toBe("not ready")
    expect(describeError({ status: 14, rawMessage: "gone" })).toBe("Not reachable right now: gone")
    expect(describeError(new Error("odd"))).toBe("odd")
  })
})

describe("names", () => {
  it("reads a session's ref back", () => {
    const k = kinds("parrot.agents")
    expect(sessionOf("parrot.agents", { kind: k.session, id: "ses_1", params: { facet: "host.a.parrot" } })).toEqual({
      facet: "host.a.parrot",
      id: "ses_1",
    })
    expect(sessionOf("parrot.agents", { kind: k.session, id: "ses_1" })).toBeUndefined()
    expect(sessionOf("parrot.agents", { kind: "other", id: "ses_1", params: { facet: "f" } })).toBeUndefined()
  })
})

describe("format", () => {
  it("marks only the states worth a look", () => {
    expect(stateMark({ state: "idle" })).toBeUndefined()
    expect(stateMark({ state: "stopped" })).toBeUndefined()
    expect(stateMark({ state: "stopped", error: "crashed" })?.tone).toBe("danger")
    expect(stateMark({ state: "waiting" })).toEqual({ tone: "warn", label: "Needs you" })
    expect(stateMark({ state: "running" })?.tone).toBe("info")
    // A state from a newer service.
    expect(stateMark({ state: 42 as never })).toBeUndefined()
  })

  it("says how long ago in a word", () => {
    const now = Date.UTC(2026, 0, 10)
    expect(ago(new Date(now - 10_000), now)).toBe("now")
    expect(ago(new Date(now - 5 * 60_000), now)).toBe("5m")
    expect(ago(new Date(now - 3 * 3_600_000), now)).toBe("3h")
    expect(ago(new Date(now - 2 * 86_400_000), now)).toBe("2d")
  })
})

describe("the transcript", () => {
  it("makes a bubble of each prompt and one reply of what follows", () => {
    const items = [user("hi"), text("Looking."), command("ls"), command("pwd"), text("Done."), user("again"), text("Sure.")]
    const blocks = blocksOf(items)
    expect(blocks.map((b) => b.kind)).toEqual(["user", "reply", "user", "reply"])
    const reply = blocks[1]!
    if (reply.kind !== "reply") throw new Error("not a reply")
    expect(reply.parts.map((p) => p.kind)).toEqual(["text", "steps", "text"])
    const steps = reply.parts[1]!
    expect(steps.kind === "steps" && steps.items.length).toBe(2)
  })

  it("shows changed files with diffs apart from the steps, and keeps a subagent's steps under it", () => {
    const sub = item({ variant: "subagent", value: { title: "Look around", status: "running" } } as ItemBody)
    const inner = command("ls")
    inner.parent = sub.id
    const change = item({
      variant: "fileChange",
      value: { status: "completed", changes: [{ path: "src/a.ts", op: "modify", diff: "@@ -1 +1 @@\n-old\n+new" }] },
    } as ItemBody)
    const blocks = blocksOf([user("go"), sub, inner, change])
    const reply = blocks[1]!
    if (reply.kind !== "reply") throw new Error("not a reply")
    expect(reply.parts.map((p) => p.kind)).toEqual(["steps", "change"])
    const under = childrenOf([sub, inner]).get(sub.id) ?? []
    expect(stepOf(sub, under)).toMatchObject({ verb: "Subagent", meta: "1 step", output: "Ran ls" })
  })

  it("gives a diff without headers its file's", () => {
    expect(patchOf({ path: "src/a.ts", op: "modify", diff: "@@ -1 +1 @@\n-a\n+b" })).toBe(
      "--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-a\n+b\n",
    )
    expect(patchOf({ path: "n.ts", op: "add", diff: "@@ -0,0 +1 @@\n+b\n" })).toStartWith("--- /dev/null\n+++ b/n.ts\n")
    const full = "--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n"
    expect(patchOf({ path: "x", op: "modify", diff: full })).toBe(full)
    expect(diffCounts(full)).toEqual({ added: 1, removed: 1 })
  })

  it("draws a command that failed as failed, and an unknown kind as a step", () => {
    expect(stepOf(command("make", { exitCode: 2 }))).toMatchObject({ verb: "Ran", status: "error", meta: "exit 2" })
    expect(stepOf(command("make", { status: "running" }))).toMatchObject({ verb: "Running", status: "running" })
    expect(stepOf(item({ variant: 99, value: {} } as never))).toMatchObject({ verb: "Step" })
  })
})

describe("markdown", () => {
  it("follows only web and mail links", () => {
    expect(safeHref("https://example.com")).toBe("https://example.com")
    expect(safeHref("mailto:ada@example.com")).toBe("mailto:ada@example.com")
    expect(safeHref("javascript:alert(1)")).toBeUndefined()
    expect(safeHref("file:///etc/passwd")).toBeUndefined()
    expect(safeHref(null)).toBeUndefined()
  })
})

/** Lets every promise that is resolved run its handlers: a macrotask comes after all of them. */
const settled = () => new Promise((ok) => setTimeout(ok, 0))

describe("follow", () => {
  it("runs again after a run ends, at once when kicked, and not after it stops", async () => {
    const runs: number[] = []
    let release: (() => void) | undefined
    const f = new Follow(
      () =>
        new Promise<"progress">((ok) => {
          runs.push(runs.length)
          release = () => ok("progress")
        }),
      60_000,
    )
    f.start()
    f.start()
    expect(runs.length).toBe(1)
    release!()
    await settled()
    // Waiting out the minute before it runs again: a kick starts it now.
    f.kick()
    expect(runs.length).toBe(2)
    f.stop()
    release!()
    await settled()
    f.kick()
    expect(runs.length).toBe(2)
  })
})

describe("follow when a watch keeps failing", () => {
  /** The waits of a watch that fails six times in a row, then runs on: each wait is let to pass before the next run. */
  async function waitsWith(random: () => number): Promise<{ waits: number[]; afterProgress: number }> {
    const ends: Array<(e: Ended) => void> = []
    const f = new Follow(() => new Promise<Ended>((ok) => ends.push(ok)), 4, { maxMs: 32, random })
    f.start()
    const waits: number[] = []
    for (let i = 0; i < 6; i++) {
      ends.at(-1)!("failed")
      await settled()
      waits.push(f.delayMs!)
      f.kick() // the next run now, with the count kept: kick is for a connection that came back
      await settled()
    }
    ends.at(-1)!("progress")
    await settled()
    const afterProgress = f.delayMs!
    f.stop()
    return { waits, afterProgress }
  }

  it("waits twice as long after each failure up to the longest, and starts over after progress", async () => {
    // kick() resets the count, so drive the doubling by the timer: the waits are short.
    const ends: Array<(e: Ended) => void> = []
    const f = new Follow(() => new Promise<Ended>((ok) => ends.push(ok)), 2, { maxMs: 16, random: () => 1 })
    f.start()
    const waits: number[] = []
    for (let i = 0; i < 6; i++) {
      const runs = ends.length
      ends.at(-1)!("failed")
      await settled()
      waits.push(f.delayMs!)
      while (ends.length === runs) await new Promise((r) => setTimeout(r, 1))
    }
    expect(waits).toEqual([2, 4, 8, 16, 16, 16])
    ends.at(-1)!("progress")
    await settled()
    expect(f.delayMs).toBe(2)
    f.stop()
  })

  it("puts each wait between half the step and the step", async () => {
    const ends: Array<(e: Ended) => void> = []
    const f = new Follow(() => new Promise<Ended>((ok) => ends.push(ok)), 8, { maxMs: 64, random: () => 0 })
    f.start()
    ends.at(-1)!("failed")
    await settled()
    expect(f.delayMs).toBe(4)
    f.stop()
  })

  it("a kick starts it now and back at the shortest wait", async () => {
    const { waits } = await waitsWith(() => 1)
    expect(waits).toEqual([4, 4, 4, 4, 4, 4])
  })

  it("does not start again after a terminal end, until a person retries", async () => {
    const ends: Array<(e: Ended) => void> = []
    const f = new Follow(() => new Promise<Ended>((ok) => ends.push(ok)), 1_000)
    f.start()
    ends.at(-1)!("terminal")
    await settled()
    expect(f.gaveUp).toBe(true)
    expect(f.delayMs).toBeUndefined()
    f.kick()
    f.start()
    expect(ends.length).toBe(1)
    f.retry()
    expect(ends.length).toBe(2)
    expect(f.gaveUp).toBe(false)
    f.stop()
  })
})

describe("the queue", () => {
  const waiting = (text: string) =>
    item({ variant: "user", value: { text, attachments: [], context: [], state: "queued" } }, { id: text })

  it("holds the queued prompts, in the session's order and else as they were written", () => {
    const items = [user("sent"), waiting("a"), waiting("b"), waiting("c")]
    expect(items.map(isQueued)).toEqual([false, true, true, true])
    expect(queuedIn(items, ["c", "a", "b"]).map((i) => i.id)).toEqual(["c", "a", "b"])
    expect(queuedIn(items, undefined).map((i) => i.id)).toEqual(["a", "b", "c"])
    // A prompt the order doesn't know yet comes last; a name in the order that isn't there is passed over.
    expect(queuedIn(items, ["b", "gone"]).map((i) => i.id)).toEqual(["b", "a", "c"])
  })

  it("says where a moved prompt goes as the prompt it goes before", () => {
    const order = ["a", "b", "c"]
    expect(beforeIn(["b", "a", "c"], "a")).toBe("c")
    expect(beforeIn(["b", "c", "a"], "a")).toBeUndefined()
    expect(dropped(order, "a", "c", true)).toEqual({ before: undefined })
    expect(dropped(order, "c", "a", false)).toEqual({ before: "a" })
    expect(dropped(order, "a", "b", true)).toEqual({ before: "c" })
    // Dropped where it already is: nothing to send.
    expect(dropped(order, "b", "a", true)).toBeUndefined()
    expect(dropped(order, "a", "a", false)).toBeUndefined()
  })
})

describe("the chat's starting layout", () => {
  it("has the numbers beside the conversation, and no widget for the queue that has its panel", () => {
    const layout = initialLayout("parrot.agents")
    expect(layout.map((w) => w.id)).toEqual([
      "parrot.agents.chat.context",
      "parrot.agents.chat.checkout",
      "parrot.agents.chat.usage",
      "parrot.agents.chat.rate",
    ])
    expect(layout.every((w) => w.zone === "side")).toBe(true)
  })
})
