// A document's live connection: Documents.sync, with Yjs messages framed by a varuint length both ways (the
// documents facet's framing). The collab module's provider speaks y-protocols over it.

import type { Api } from "@crow/console/api"
import { asRpcError, Code, RpcError } from "@crow/console/rpc"
import type { SyncConnection } from "./editor/api"

/** The largest message the facet takes or sends. */
const MAX_MESSAGE = 16 << 20

/** A message with its varuint length in front. */
export function frame(msg: Uint8Array): Uint8Array {
  const head: number[] = []
  let n = msg.length
  while (n >= 0x80) {
    head.push((n & 0x7f) | 0x80)
    n = Math.floor(n / 128)
  }
  head.push(n)
  const out = new Uint8Array(head.length + msg.length)
  out.set(head, 0)
  out.set(msg, head.length)
  return out
}

/** Splits a byte stream into the messages framed in it, keeping a message cut between chunks for the next. */
export class Unframer {
  private buf = new Uint8Array(0)

  push(chunk: Uint8Array): Uint8Array[] {
    const joined = new Uint8Array(this.buf.length + chunk.length)
    joined.set(this.buf, 0)
    joined.set(chunk, this.buf.length)
    const out: Uint8Array[] = []
    let at = 0
    for (;;) {
      let n = 0
      let mul = 1
      let i = at
      let whole = false
      while (i < joined.length) {
        const b = joined[i++]!
        n += (b & 0x7f) * mul
        mul *= 128
        if (!(b & 0x80)) {
          whole = true
          break
        }
        if (mul > 2 ** 35) throw new Error("a sync message's length is too long")
      }
      if (!whole) break
      if (n > MAX_MESSAGE) throw new Error(`a sync message of ${n} bytes`)
      if (joined.length - i < n) break
      out.push(joined.slice(i, i + n))
      at = i + n
    }
    this.buf = joined.slice(at)
    return out
  }
}

/** Whether a sync error means trying again won't help: the document is gone, or the person may not see it. */
export const syncRefused = (e: unknown) => {
  const code = asRpcError(e).code
  return (
    code === Code.notFound || code === Code.permissionDenied || code === Code.invalidArgument || code === Code.unauthenticated
  )
}

/** The output token the replica's messages come on (the facet's syncToken). */
const SYNC_TOKEN = 1

/** How long the replica has to open the document, from the call: its first message. */
export const FIRST_MESSAGE_MS = 15_000

export interface DocConnectionOptions {
  /** How long the replica has for its first message before the connection fails. Default FIRST_MESSAGE_MS. */
  firstMessageMs?: number
}

/**
 * Opens one connection to a document's replica. A call whose output carries a byte token resolves its result only
 * when it ends, so the connection is ready at the replica's first message; a viewer learns so from the auth message
 * that comes first. A replica that says nothing in time fails the connection, and so does a message that can't be
 * sent: the provider ends the connection and tries again after a wait, instead of sitting on one that is not working.
 */
export function docConnection(api: Api, id: string, opts: DocConnectionOptions = {}): SyncConnection {
  const call = api.documents.sync(id)
  let sending: Promise<unknown> = Promise.resolve()
  let closed = false
  /** Why the connection was ended from here, which `messages` throws in place of the cancellation. */
  let broken: unknown
  let opened!: (v: { readOnly: boolean }) => void
  let refused!: (e: unknown) => void
  const ready = new Promise<{ readOnly: boolean }>((ok, fail) => {
    opened = ok
    refused = fail
  })
  // Not left unhandled when nobody waits for it.
  ready.catch(() => {})
  const breakWith = (e: unknown) => {
    if (broken !== undefined || closed) return
    broken = e
    refused(e)
    call.cancel()
  }
  const limit = opts.firstMessageMs ?? FIRST_MESSAGE_MS
  const firstMessage = setTimeout(
    () => breakWith(new RpcError(Code.deadlineExceeded, `No answer in time: the document did not open within ${limit} ms`)),
    limit,
  )
  async function* messages(): AsyncGenerator<Uint8Array> {
    const reader = new Unframer()
    try {
      for await (const chunk of call.byteChunks(SYNC_TOKEN)) {
        clearTimeout(firstMessage)
        opened({ readOnly: false })
        for (const m of reader.push(chunk)) yield m
      }
      // The call's own end says why: a refusal (gone, not allowed) is its error.
      await call.result()
    } catch (e) {
      clearTimeout(firstMessage)
      const err = broken !== undefined ? asRpcError(broken) : asRpcError(e)
      refused(err)
      throw err
    }
    clearTimeout(firstMessage)
    refused(new Error("the document's connection ended"))
  }
  return {
    ready,
    messages: messages(),
    send(msg) {
      if (closed || broken !== undefined) return
      const bytes = frame(msg)
      // A message that can't go leaves the replica without it: the connection ends, so the provider starts a new
      // one and asks for what each side lacks.
      sending = sending.then(() => call.sendBytes(1, bytes, false)).catch((e) => breakWith(e))
    },
    close() {
      if (closed) return
      closed = true
      clearTimeout(firstMessage)
      // What is queued goes first, then the end of our half; a call that won't end is cancelled.
      void sending
        .then(() => call.sendBytes(1, new Uint8Array(0), true))
        .catch(() => {})
        .finally(() => setTimeout(() => call.cancel(), 2000))
    },
  }
}
