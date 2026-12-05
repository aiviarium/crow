// docConnection: a replica that stays silent or a message that can't be sent ends the connection, which is what
// lets the provider try again after a wait instead of sitting on one that is not working.

import { afterEach, beforeEach, expect, describe as group, jest, test } from "bun:test"
import type { Api } from "@crow/console/api"
import { type Call, Code, RpcError } from "@crow/console/rpc"
import { docConnection, frame } from "../src/docsync"

/** A sync call the test drives: chunks it pushes come out of byteChunks; cancel ends them with an error. */
function fakeCall(opts: { sendFails?: boolean } = {}) {
  const queue: (Uint8Array | Error | "end")[] = []
  let wake: (() => void) | undefined
  const push = (x: Uint8Array | Error | "end") => {
    queue.push(x)
    wake?.()
  }
  const sent: { data: Uint8Array; fin: boolean }[] = []
  let cancelled = 0
  const call: Call = {
    async *[Symbol.asyncIterator]() {},
    result: async () => {
      throw new RpcError(Code.cancelled, "cancelled")
    },
    bytes: async () => new Uint8Array(),
    async *byteChunks() {
      for (;;) {
        while (!queue.length) await new Promise<void>((r) => (wake = r))
        const next = queue.shift()!
        if (next === "end") return
        if (next instanceof Error) throw next
        yield next
      }
    },
    sendBytes: async (_t, data, fin) => {
      if (opts.sendFails) throw new RpcError(Code.unavailable, "the link is down")
      sent.push({ data, fin: !!fin })
    },
    cancel: () => {
      cancelled++
      push(new RpcError(Code.cancelled, "cancelled"))
    },
  }
  const api = { documents: { sync: () => call } } as unknown as Api
  return { api, push, sent, cancelled: () => cancelled }
}

/** What the connection's messages end with: the error it threw, or undefined at a clean end. */
async function ending(c: ReturnType<typeof docConnection>): Promise<unknown> {
  try {
    for await (const _ of c.messages);
    return undefined
  } catch (e) {
    return e
  }
}

group("docConnection", () => {
  beforeEach(() => {
    jest.useFakeTimers()
  })
  afterEach(() => {
    jest.useRealTimers()
  })

  test("a replica that says nothing in time ends the connection with deadline_exceeded", async () => {
    const f = fakeCall()
    const c = docConnection(f.api, "d1", { firstMessageMs: 5000 })
    const done = ending(c)
    jest.advanceTimersByTime(4999)
    expect(f.cancelled()).toBe(0)
    jest.advanceTimersByTime(1)
    const e = await done
    expect(e).toBeInstanceOf(RpcError)
    expect((e as RpcError).code).toBe(Code.deadlineExceeded)
    expect(f.cancelled()).toBe(1)
    await expect(c.ready).rejects.toMatchObject({ code: Code.deadlineExceeded })
  })

  test("the first message opens the connection and ends the wait", async () => {
    const f = fakeCall()
    const c = docConnection(f.api, "d1", { firstMessageMs: 5000 })
    const got: Uint8Array[] = []
    void (async () => {
      for await (const m of c.messages) got.push(m)
    })()
    f.push(frame(new Uint8Array([7, 8])))
    await expect(c.ready).resolves.toEqual({ readOnly: false })
    jest.advanceTimersByTime(60_000)
    expect(f.cancelled()).toBe(0)
    expect(got).toEqual([new Uint8Array([7, 8])])
  })

  test("a message that can't be sent ends the connection", async () => {
    const f = fakeCall({ sendFails: true })
    const c = docConnection(f.api, "d1", { firstMessageMs: 5000 })
    f.push(frame(new Uint8Array([1])))
    const done = ending(c)
    await c.ready
    c.send(new Uint8Array([2, 3]))
    const e = await done
    expect((e as RpcError).code).toBe(Code.unavailable)
    expect(f.cancelled()).toBe(1)
  })

  test("a message sent after the connection ended is dropped, and a closed one doesn't fail it", async () => {
    const f = fakeCall()
    const c = docConnection(f.api, "d1")
    c.close()
    c.send(new Uint8Array([1]))
    // The queue and the end of our half take a few turns of the microtask queue; timers are fake here.
    for (let i = 0; i < 10; i++) await Promise.resolve()
    expect(f.sent.map((s) => s.fin)).toEqual([true])
    jest.advanceTimersByTime(2000)
    expect(f.cancelled()).toBe(1)
  })
})
