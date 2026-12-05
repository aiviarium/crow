import { describe, expect, setSystemTime, test } from "bun:test"
import type { ModuleHost } from "@aiviarium/sparrow-client"
import { Code, hostRpc, RpcError, SPACE_KEY } from "../src/rpc"

describe("the current space", () => {
  test("calls to plugins carry it while a page of the space is open; other calls never do", async () => {
    const sent: { facet: string; metadata?: Record<string, string> }[] = []
    const session = {
      call: async (facet: string, _m: string, _i: unknown, o: { metadata?: Record<string, string> }) => {
        sent.push({ facet, metadata: o.metadata })
        return null
      },
      open: (facet: string, _m: string, _i: unknown, o: { metadata?: Record<string, string> }) => {
        sent.push({ facet, metadata: o.metadata })
        return {}
      },
    }
    const rpc = hostRpc({ module: { facet: "rookery.console" }, session } as unknown as ModuleHost)
    await rpc.call("rookery.p.tasks", "list", null)
    const leaveA = rpc.enterSpace!("a")
    await rpc.call("rookery.p.tasks", "list", null)
    rpc.open("rookery.p.tasks", "watch", null)
    await rpc.call("rookery.settings", "list", {})
    const leaveB = rpc.enterSpace!("b")
    leaveA()
    await rpc.call("rookery.p.tasks", "list", null)
    leaveB()
    await rpc.call("rookery.p.tasks", "list", null)
    expect(sent.map((s) => s.metadata?.[SPACE_KEY])).toEqual([undefined, "a", "a", undefined, "b", undefined])
  })
})

/** A module host whose session comes later: waitReady resolves it when the test says. */
function lateHost(facets: string[] = ["rookery.hosts"]) {
  let session: Record<string, unknown> | undefined
  let facetNames = facets
  const waiting: Array<{
    ok: (s: unknown) => void
    fail: (e: unknown) => void
    opts: { signal?: AbortSignal; timeoutMs?: number } | undefined
  }> = []
  const schema = new Set<() => void>()
  const conn = new Set<(s: { status: string }) => void>()
  const host = {
    module: { facet: "rookery.console" },
    get session() {
      return session
    },
    waitReady: (opts?: { signal?: AbortSignal; timeoutMs?: number }) =>
      new Promise((ok, fail) => {
        waiting.push({ ok, fail, opts })
        opts?.signal?.addEventListener("abort", () => fail(new Error("gave up waiting for the hub: aborted")), { once: true })
      }),
    facets: () => facetNames.map((name) => ({ name })),
    facet: (n: string) => (facetNames.includes(n) ? { name: n } : undefined),
    onSchemaChange: (cb: () => void) => {
      schema.add(cb)
      return () => schema.delete(cb)
    },
    onConnectionChange: (cb: (s: { status: string }) => void) => {
      conn.add(cb)
      return () => conn.delete(cb)
    },
  } as unknown as ModuleHost
  return {
    host,
    waiting,
    come(s: Record<string, unknown>) {
      session = s
      for (const w of waiting.splice(0)) w.ok(s)
    },
    setFacets(n: string[]) {
      facetNames = n
      for (const cb of [...schema]) cb()
    },
    status(status: string) {
      for (const cb of [...conn]) cb({ status })
    },
  }
}

const echo = (log: unknown[][] = []) => ({
  call: async (...a: unknown[]) => {
    log.push(a)
    return "done"
  },
  open: (...a: unknown[]) => {
    log.push(a)
    return {
      result: async () => "result",
      bytes: async () => new Uint8Array(),
      async *byteChunks() {
        yield new Uint8Array([1])
      },
      sendBytes: async () => {},
      cancel: () => log.push(["cancel"]),
      async *[Symbol.asyncIterator]() {
        yield "item"
      },
    }
  },
})

describe("calls while the link comes up", () => {
  test("a call waits for the session, with the call's deadline, instead of failing", async () => {
    const h = lateHost()
    const rpc = hostRpc(h.host)
    const log: unknown[][] = []
    const p = rpc.call("rookery.hosts", "Hosts.list", null, { timeoutMs: 500 })
    await Promise.resolve()
    expect(h.waiting).toHaveLength(1)
    expect(h.waiting[0]!.opts?.timeoutMs).toBe(500)
    h.come(echo(log))
    expect(await p).toBe("done")
    expect(log).toHaveLength(1)
  })

  test("the wait spends the call's deadline: the call gets what is left, and none left means it is not sent", async () => {
    const h = lateHost()
    const rpc = hostRpc(h.host)
    const log: unknown[][] = []
    setSystemTime(new Date(1_000_000))
    try {
      const p = rpc.call("rookery.hosts", "Hosts.list", null, { timeoutMs: 1000 })
      await Promise.resolve()
      setSystemTime(new Date(1_000_400)) // 400 ms pass waiting for the session
      h.come(echo(log))
      await p
      expect((log[0]![3] as { timeoutMs: number }).timeoutMs).toBe(600)

      const h2 = lateHost()
      const late: unknown[][] = []
      const q = hostRpc(h2.host)
        .call("rookery.hosts", "Hosts.list", null, { timeoutMs: 1000 })
        .catch((e: unknown) => e)
      await Promise.resolve()
      setSystemTime(new Date(1_001_400)) // the whole deadline passes, and the session comes at that moment
      h2.come(echo(late))
      const e = (await q) as RpcError
      expect(e.code).toBe(Code.deadlineExceeded)
      expect(e.message).toContain("waiting for the session")
      expect(late).toEqual([]) // nothing was sent
    } finally {
      setSystemTime()
    }
  })

  test("a call that waits too long fails as unavailable with what it waited for", async () => {
    const h = lateHost()
    const rpc = hostRpc(h.host)
    const p = rpc.call("rookery.hosts", "Hosts.list", null).catch((e: unknown) => e)
    await Promise.resolve()
    h.waiting[0]!.fail({ status: 14, rawMessage: "timed out after 20000 ms waiting for the hub (connecting)" })
    const e = (await p) as RpcError
    expect(e).toBeInstanceOf(RpcError)
    expect(e.code).toBe(Code.unavailable)
    expect(e.message).toContain("waiting for the hub")
  })

  test("a stream opened early starts once the session is there, and cancelling it first ends the wait", async () => {
    const h = lateHost()
    const rpc = hostRpc(h.host)
    const log: unknown[][] = []
    const call = rpc.open("rookery.hosts", "Hosts.watch", null)
    const got: unknown[] = []
    const reading = (async () => {
      for await (const v of call) got.push(v)
    })()
    await Promise.resolve()
    expect(got).toEqual([])
    h.come(echo(log))
    await reading
    expect(got).toEqual(["item"])

    const h2 = lateHost()
    const cancelled = hostRpc(h2.host).open("rookery.hosts", "Hosts.watch", null)
    await Promise.resolve()
    const reading2 = (async () => {
      for await (const _ of cancelled) void _
    })().catch((e: unknown) => e)
    cancelled.cancel()
    expect(((await reading2) as Error).message).toContain("gave up waiting")
  })

  test("no wait when the session is there", async () => {
    const h = lateHost()
    h.come(echo())
    await hostRpc(h.host).call("rookery.hosts", "Hosts.list", null)
    expect(h.waiting).toEqual([])
  })
})

describe("what tells stores to look again", () => {
  test("a connection that is ready, or a changed set of facets: not each step of a reconnect, nor a schema that only moved", () => {
    const h = lateHost(["rookery.hosts"])
    const rpc = hostRpc(h.host)
    let n = 0
    const off = rpc.onChange(() => n++)
    for (const st of ["connecting", "disconnected", "offline", "connecting"]) h.status(st)
    h.setFacets(["rookery.hosts"])
    expect(n).toBe(0)
    h.status("connected")
    expect(n).toBe(1)
    h.setFacets(["rookery.hosts", "rookery.issues"])
    expect(n).toBe(2)
    off()
    h.status("connected")
    expect(n).toBe(2)
  })
})
