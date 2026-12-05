// The integration's reach into the hub: calls that wait for the connection, and when it tells stores to look again.

import { describe, expect, it, setSystemTime } from "bun:test"
import type { Caller } from "@aiviarium/parrot-api"
import type { ModuleHost } from "@aiviarium/sparrow-client"
import { hostHub, ParrotError, sessionCaller } from "../src/hub"

const settled = () => new Promise((ok) => setTimeout(ok, 0))

/** A caller that records what it was asked and answers `value`. */
function recording(value: unknown = "ok") {
  const calls: unknown[][] = []
  const caller: Caller = {
    call: async (...args) => {
      calls.push(args)
      return value
    },
    stream: (...args) => {
      calls.push(args)
      return (async function* () {
        yield value
      })()
    },
  }
  return { caller, calls }
}

describe("sessionCaller", () => {
  it("fails at once without a session when it has no way to wait", async () => {
    const c = sessionCaller(() => undefined)
    await expect(c.call("f", "m")).rejects.toMatchObject({ code: "unavailable" })
  })

  it("waits for the session instead of failing, and then calls", async () => {
    const { caller, calls } = recording("answer")
    let session: Caller | undefined
    let come: ((c: Caller) => void) | undefined
    const c = sessionCaller(
      () => session,
      () => new Promise<Caller>((ok) => (come = ok)),
    )
    const answer = c.call("f", "m", { x: 1 })
    await settled()
    expect(calls).toEqual([])
    session = caller
    come!(caller)
    expect(await answer).toBe("answer")
    expect(calls).toHaveLength(1)
  })

  it("the wait spends the call's deadline: the call gets what is left, and none left means it is not sent", async () => {
    const { caller, calls } = recording("answer")
    let come: ((c: Caller) => void) | undefined
    const c = sessionCaller(
      () => undefined,
      () => new Promise<Caller>((ok) => (come = ok)),
    )
    setSystemTime(new Date(2_000_000))
    try {
      const p = c.call("f", "m", null, { timeoutMs: 1000 })
      await settled()
      setSystemTime(new Date(2_000_300))
      come!(caller)
      await p
      expect((calls[0]![3] as { timeoutMs: number }).timeoutMs).toBe(700)

      calls.length = 0
      const q = c.call("f", "m", null, { timeoutMs: 1000 }).catch((e: unknown) => e)
      await settled()
      setSystemTime(new Date(2_001_500))
      come!(caller)
      const e = (await q) as ParrotError
      expect(e.code).toBe("deadline_exceeded")
      expect(e.message).toContain("waiting for the session")
      expect(calls).toEqual([])
    } finally {
      setSystemTime()
    }
  })

  it("asks the wait for the call's deadline and signal, and says why it gave up", async () => {
    let seen: { signal?: AbortSignal; timeoutMs?: number } | undefined
    const c = sessionCaller(
      () => undefined,
      (o) => {
        seen = o
        return Promise.reject({ status: 14, rawMessage: "timed out after 50 ms waiting for the hub (connecting)" })
      },
    )
    const ac = new AbortController()
    const e = await c.call("f", "m", undefined, { timeoutMs: 50, signal: ac.signal }).catch((x: unknown) => x)
    expect(e).toBeInstanceOf(ParrotError)
    expect((e as ParrotError).code).toBe("unavailable")
    expect((e as ParrotError).message).toContain("waiting for the hub")
    expect(seen).toEqual({ signal: ac.signal, timeoutMs: 50 })
  })

  it("a stream waits for the session too, and maps what goes wrong in it", async () => {
    const { caller } = recording("event")
    let ready = false
    let come: ((c: Caller) => void) | undefined
    const c = sessionCaller(
      () => (ready ? caller : undefined),
      () => new Promise<Caller>((ok) => (come = ok)),
    )
    const got: unknown[] = []
    const reading = (async () => {
      for await (const v of c.stream("f", "m")) got.push(v)
    })()
    await settled()
    expect(got).toEqual([])
    ready = true
    come!(caller)
    await reading
    expect(got).toEqual(["event"])

    const failing: Caller = {
      call: async () => null,
      stream: () =>
        // biome-ignore lint/correctness/useYield: a stream that fails at once
        (async function* () {
          throw { status: 5, rawMessage: "no such session" }
        })(),
    }
    const e = await (async () => {
      for await (const _ of sessionCaller(() => failing).stream("f", "m")) void _
    })().catch((x: unknown) => x)
    expect(e).toBeInstanceOf(ParrotError)
    expect((e as ParrotError).code).toBe("not_found")
  })
})

describe("hostHub's onChange", () => {
  /** A module host with the facets given, which a test changes and whose connection it moves. */
  function fakeHost(names: string[]) {
    let facets = names
    const schema = new Set<() => void>()
    const conn = new Set<(s: { status: string }) => void>()
    const host = {
      session: undefined,
      facets: () => facets.map((name) => ({ name })),
      implementationsOf: () => facets.map((name) => ({ name })),
      onSchemaChange: (cb: () => void) => {
        schema.add(cb)
        return () => schema.delete(cb)
      },
      onConnectionChange: (cb: (s: { status: string }) => void) => {
        conn.add(cb)
        return () => conn.delete(cb)
      },
      onDispose: () => () => {},
      waitReady: () => new Promise(() => {}),
    } as unknown as ModuleHost
    return {
      host,
      setFacets(n: string[]) {
        facets = n
        for (const cb of [...schema]) cb()
      },
      status(status: string) {
        for (const cb of [...conn]) cb({ status })
      },
    }
  }

  it("tells of a connection that is ready and of a changed set of facets, and of nothing in between", () => {
    const f = fakeHost(["host.a.parrot"])
    const hub = hostHub(f.host)
    let n = 0
    const off = hub.onChange(() => n++)
    f.status("connecting")
    f.status("disconnected")
    f.status("offline")
    expect(n).toBe(0)
    f.setFacets(["host.a.parrot"]) // a schema that moved without changing the facets
    expect(n).toBe(0)
    f.status("connected")
    expect(n).toBe(1)
    f.setFacets(["host.a.parrot", "host.b.parrot"])
    expect(n).toBe(2)
    off()
    f.status("connected")
    expect(n).toBe(2)
  })
})
