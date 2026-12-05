// Calls to Rookery by facet and method through the client host's session. Facets reached through a federating hub
// carry its peer prefix (`<peer>/rookery.hosts`); the console names them without it and adds its own facet's prefix.

import type { Facet } from "@aiviarium/sparrow"
import type { ModuleHost } from "@aiviarium/sparrow-client"

type Session = NonNullable<ModuleHost["session"]>

/** Core status codes the console tells apart. */
export const Code = {
  cancelled: 1,
  invalidArgument: 3,
  deadlineExceeded: 4,
  notFound: 5,
  alreadyExists: 6,
  aborted: 10,
  permissionDenied: 7,
  failedPrecondition: 9,
  unimplemented: 12,
  unavailable: 14,
  unauthenticated: 16,
} as const

/** A call in flight: its output items, its byte tokens and its result. */
export interface Call extends AsyncIterable<unknown> {
  result(): Promise<unknown>
  bytes(token: number): Promise<Uint8Array>
  /** An output byte token's data chunk by chunk, as it comes. */
  byteChunks(token: number): AsyncIterable<Uint8Array>
  sendBytes(token: number, data: Uint8Array, fin?: boolean): Promise<void>
  cancel(): void
}

export interface CallOptions {
  timeoutMs?: number
  signal?: AbortSignal
}

/** What the console needs from a session. Tests give it a fake. */
export interface Rpc {
  call(facet: string, method: string, input?: unknown, opts?: CallOptions): Promise<unknown>
  open(facet: string, method: string, input?: unknown, opts?: CallOptions): Call
  /** Whether the hub offers a facet to this session. */
  has(facet: string): boolean
  /** The facets the session sees, without the peer prefix. */
  facets(): string[]
  /** A facet's schema as the hub gave it, or undefined. */
  schema(facet: string): Facet | undefined
  /** The hub schema's annotations, among them what the hub verified of each interface (sparrow.interfaces). */
  annotations?(): Record<string, unknown>
  /** Calls cb when the facets change or the connection comes back. */
  onChange(cb: () => void): () => void
  /**
   * Makes a space the current one while a page of it is open: calls to plugins carry it (rookery.space), so a
   * plugin's ctx.space and ctx.settings are that space's. The result leaves it again.
   */
  enterSpace?(id: string): () => void
}

/** The request metadata key of the current space (platform/exthost SpaceKey). */
export const SPACE_KEY = "rookery.space"

/** An error as the console shows it: a status code and what to tell the person. */
export class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message)
    this.name = "RpcError"
  }
}

/** The deadline every unary call gets, so a page doesn't wait forever. */
export const DEFAULT_TIMEOUT_MS = 20_000

export function asRpcError(e: unknown): RpcError {
  if (e instanceof RpcError) return e
  const o = e as { status?: unknown; message?: unknown; rawMessage?: unknown; details?: unknown }
  const code = typeof o?.status === "number" ? o.status : 2
  // A Sparrow error's message starts "sparrow: <code>: "; people get the peer's own words.
  const msg =
    typeof o?.rawMessage === "string" && o.rawMessage
      ? o.rawMessage
      : typeof o?.message === "string" && o.message
        ? o.message
        : String(e)
  return new RpcError(code, msg, o?.details)
}

/** A read of something that may not exist, as `none` when the server says it doesn't ("a plugin declares no settings"): an empty state, not an error. */
export async function orNone<T>(read: Promise<T>, none: T): Promise<T> {
  try {
    return await read
  } catch (e) {
    if (asRpcError(e).code === Code.notFound) return none
    throw e
  }
}

/** What to tell a person about an error, with the next step where there is one. */
export function describe(e: unknown): string {
  const err = asRpcError(e)
  const detail = err.details as { variant?: string; value?: { message?: string; fix?: string } } | undefined
  const fix = detail?.value?.fix
  let text = err.message
  switch (err.code) {
    case Code.permissionDenied:
      text = `You may not do this: ${err.message}`
      break
    case Code.unimplemented:
      text = `This server does not offer it yet: ${err.message}`
      break
    case Code.unavailable:
      text = `Not reachable right now: ${err.message}`
      break
    case Code.deadlineExceeded:
      text = `No answer in time: ${err.message}`
      break
  }
  return fix ? `${text} (${fix})` : text
}

/** The peer prefix of a facet name ("peer/" or ""). */
export function prefixOf(facet: string): string {
  const i = facet.indexOf("/")
  return i < 0 ? "" : facet.slice(0, i + 1)
}

/**
 * A call that waits for the session: what `open` returns while the link is coming up. It starts once the session is
 * ready, and fails like any call if that doesn't happen in time. Cancelling it first stops the wait.
 */
function callWhenReady(ready: Promise<Session>, begin: (s: Session) => Call, stop: () => void): Call {
  const inner = ready.then((s) => begin(s))
  // A call nobody reads (cancelled while it waited) must not leave an unhandled rejection behind.
  inner.catch(() => {})
  const through = async <T>(use: (c: Call) => Promise<T>): Promise<T> => {
    try {
      return await use(await inner)
    } catch (e) {
      throw asRpcError(e)
    }
  }
  return {
    result: () => through((c) => c.result()),
    bytes: (token) => through((c) => c.bytes(token)),
    sendBytes: (token, data, fin) => through((c) => c.sendBytes(token, data, fin)),
    async *byteChunks(token) {
      const c = await through(async (c) => c)
      yield* c.byteChunks(token)
    },
    async *[Symbol.asyncIterator]() {
      const c = await through(async (c) => c)
      yield* c
    },
    cancel() {
      stop()
      void inner.then(
        (c) => c.cancel(),
        () => {},
      )
    },
  }
}

/** What a set of facets is, for telling a changed set from a schema that only moved. */
const facetKey = (host: ModuleHost) =>
  host
    .facets()
    .map((f) => f.name)
    .sort()
    .join("\n")

/** An Rpc on the client host's session, for the module whose facet is `host.module.facet`. */
export function hostRpc(host: ModuleHost): Rpc {
  const prefix = prefixOf(host.module.facet)
  // Calls wait for the connection and its schema instead of failing while a link comes up: the session is there
  // already in the common case, so nothing waits then.
  const ready = (opts?: { signal?: AbortSignal; timeoutMs?: number }): Promise<Session> => {
    if (host.session) return Promise.resolve(host.session)
    return host.waitReady({ signal: opts?.signal, timeoutMs: opts?.timeoutMs })
  }
  // The latest page of a space to open wins; leaving an older one keeps it.
  let space: { id: string } | undefined
  const metadata = (facet: string) => (space && facet.startsWith("rookery.p.") ? { [SPACE_KEY]: space.id } : undefined)
  const withDefaults = (facet: string, opts?: CallOptions) => ({
    timeoutMs: opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    signal: opts?.signal,
    metadata: metadata(facet),
  })
  return {
    async call(facet, method, input, opts) {
      try {
        const o = withDefaults(facet, opts)
        // The deadline is the caller's total: the wait for the session spends from it, and the call gets the rest.
        const began = Date.now()
        const session = await ready({ signal: o.signal, timeoutMs: o.timeoutMs })
        const left = o.timeoutMs - (Date.now() - began)
        if (left <= 0)
          throw new RpcError(
            Code.deadlineExceeded,
            `the ${o.timeoutMs} ms of the call went on waiting for the session; it was not sent`,
          )
        return await session.call(prefix + facet, method, input, { ...o, timeoutMs: left })
      } catch (e) {
        throw asRpcError(e)
      }
    },
    open(facet, method, input, opts) {
      // Streams run as long as the caller reads them; only a deadline the caller asks for applies.
      const o = { signal: opts?.signal, timeoutMs: opts?.timeoutMs, metadata: metadata(facet) }
      const begin = (s: Session) => s.open(prefix + facet, method, input, o) as Call
      if (host.session) return begin(host.session)
      const waiting = new AbortController()
      opts?.signal?.addEventListener("abort", () => waiting.abort(), { once: true })
      return callWhenReady(ready({ signal: waiting.signal, timeoutMs: DEFAULT_TIMEOUT_MS }), begin, () => waiting.abort())
    },
    enterSpace(id) {
      const mine = { id }
      space = mine
      return () => {
        if (space === mine) space = undefined
      }
    },
    has(facet) {
      return host.facet(prefix + facet) !== undefined
    },
    schema(facet) {
      return host.facet(prefix + facet)
    },
    annotations() {
      return host.schema.annotations
    },
    facets() {
      return host
        .facets()
        .map((f) => f.name)
        .filter((n) => n.startsWith(prefix))
        .map((n) => n.slice(prefix.length))
    },
    onChange(cb) {
      // Not on every step of a reconnect: a store that reloads while the link is down only gets an error. It hears
      // of a connection once it is ready (schema included), and of a schema that changed which facets exist.
      let key = facetKey(host)
      const a = host.onSchemaChange(() => {
        const now = facetKey(host)
        if (now === key) return
        key = now
        cb()
      })
      const b = host.onConnectionChange((st) => {
        if (st.status === "connected") {
          key = facetKey(host)
          cb()
        }
      })
      return () => {
        a()
        b()
      }
    },
  }
}
