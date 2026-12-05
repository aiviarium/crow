// The machines with a Parrot service, and a client for each. A Parrot service is a facet that implements
// parrot.agents@1, one per machine, under whatever name its node gave it, here or under a linked hub's peer prefix.
// They are found by the interface's name and range (findAgents, on Sparrow's compat), so a service one minor version
// older or newer is a machine too, and one of another major version is a problem to show, never silently left out.

import { AgentsClient, type Caller, findAgents } from "@aiviarium/parrot-api"
import { compat } from "@aiviarium/sparrow"
import type { ModuleHost } from "@aiviarium/sparrow-client"
import { type HostAccess, hostAccess, sessionWire } from "./host"

export interface Machine {
  /** The facet's name, as the page's session reaches it: "host.web-1.parrot", "lab/host.web-1.parrot". */
  facet: string
  /** What people call it. */
  label: string
  /** The service's version, from the facet's parrot.version annotation, where the service names it. */
  version?: string
}

/** What the integration needs of the page. Tests give it one on an in-memory session. */
export interface Hub {
  machines(): Machine[]
  /**
   * What is wrong with the Parrot services the hub has: one of another major version (an error), or only older minor
   * versions (a warning, as some actions fail). No service at all is no problem: it means no machines.
   */
  problems(): compat.Problem[]
  client(facet: string): AgentsClient
  /** What the Rookery host of a machine offers beside the service: terminals and version control. */
  host(facet: string): HostAccess
  /** Calls cb when the facets change or the connection comes back. */
  onChange(cb: () => void): () => void
}

/** Crow, as a compatibility message names it: the build stamps its version into the bundle (tools/bundle.ts). */
export const crow: compat.Self = { name: "crow", version: process.env.CROW_VERSION || "0.0.0-dev" }

/** A problem in Sparrow's own words, and how a callout shows it: danger for an error, quiet for a warning. */
export function compatNote(p: compat.Problem): { tone: "danger" | "neutral"; text: string } {
  return { tone: p.severity === "error" ? "danger" : "neutral", text: compat.message(crow, p) }
}

/** The deadline every unary call gets, so a view doesn't wait forever. */
export const CALL_TIMEOUT_MS = 20_000

/**
 * A machine's name from its facet's: the node's id without the "host." and ".parrot" a hub may put around it,
 * and the linked hub it is reached through after it.
 */
export function machineLabel(facet: string): string {
  const slash = facet.indexOf("/")
  const peer = slash < 0 ? "" : facet.slice(0, slash)
  const name =
    facet
      .slice(slash + 1)
      .replace(/^host\./, "")
      .replace(/\.parrot$/, "") || facet
  return peer ? `${name} · ${peer}` : name
}

/** The machines of a schema, in name order. */
export function machinesOf(facets: { name: string; annotations?: Record<string, unknown> }[]): Machine[] {
  return facets
    .map((f) => {
      const v = f.annotations?.["parrot.version"]
      return { facet: f.name, label: machineLabel(f.name), ...(typeof v === "string" ? { version: v } : {}) }
    })
    .sort((a, b) => a.label.localeCompare(b.label))
}

/** What `sessionCaller` waits under for a session that is not there yet. */
export interface ReadyOptions {
  signal?: AbortSignal
  timeoutMs?: number
}

/**
 * A Caller on whatever session the page has now: a reconnect gives it another. With `ready`, a call or stream that
 * starts while the link is coming up waits for it instead of failing, up to its deadline; without, it fails at once.
 * Nothing is retried here: a call that was sent and failed is the caller's to decide.
 */
export function sessionCaller(session: () => Caller | undefined, ready?: (opts: ReadyOptions) => Promise<Caller>): Caller {
  const current = async (opts: ReadyOptions): Promise<Caller> => {
    const s = session()
    if (s) return s
    if (!ready) throw new ParrotError("unavailable", "Not connected to the hub")
    try {
      return await ready(opts)
    } catch (e) {
      throw asParrotError(e)
    }
  }
  return {
    call: async (facet, method, input, opts) => {
      const timeoutMs = opts?.timeoutMs ?? CALL_TIMEOUT_MS
      // The deadline is the caller's total: the wait for the session spends from it, and the call gets the rest.
      const began = Date.now()
      const s = await current({ signal: opts?.signal, timeoutMs })
      const left = timeoutMs - (Date.now() - began)
      if (left <= 0)
        throw new ParrotError(
          "deadline_exceeded",
          `The ${timeoutMs} ms of the call went on waiting for the session; it was not sent`,
        )
      try {
        return await s.call(facet, method, input, { timeoutMs: left, signal: opts?.signal })
      } catch (e) {
        throw asParrotError(e)
      }
    },
    // A stream runs as long as it is read; only a deadline the caller asks for applies, and a wait for the link
    // ends with the readiness deadline.
    stream: (facet, method, input, opts) => ({
      async *[Symbol.asyncIterator]() {
        const s = await current({ signal: opts?.signal })
        try {
          yield* s.stream(facet, method, input, opts)
        } catch (e) {
          throw asParrotError(e)
        }
      },
    }),
  }
}

/** What a hub's facets are, for telling a changed set from a schema that only moved. */
const facetKey = (host: ModuleHost) =>
  host
    .facets()
    .map((f) => f.name)
    .sort()
    .join("\n")

/** The page's hub, through the module's host. */
export function hostHub(host: ModuleHost): Hub {
  const caller = sessionCaller(
    () => host.session,
    (o) => host.waitReady(o),
  )
  const wire = sessionWire(host)
  // What a machine's host offers follows the schema the hub gave, so it is kept until the schema changes.
  const access = new Map<string, HostAccess>()
  host.onDispose(host.onSchemaChange(() => access.clear()))
  return {
    machines: () => machinesOf(findAgents(host.schema).facets),
    problems: () => findAgents(host.schema).problems.filter((p) => p.kind !== "missing"),
    client: (facet) => new AgentsClient(caller, facet),
    host(facet) {
      let a = access.get(facet)
      if (!a) {
        a = hostAccess(wire, facet)
        access.set(facet, a)
      }
      return a
    },
    onChange(cb) {
      // Not on every step of a reconnect: a watch that starts while the link is down only gets an error. It hears of
      // a connection once it is ready (schema included), and of a schema that changed which facets exist.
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

/** An error as a view shows it: the status's name and what to tell the person. */
export class ParrotError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = "ParrotError"
  }
}

const CODES: Record<number, string> = {
  1: "cancelled",
  3: "invalid_argument",
  4: "deadline_exceeded",
  5: "not_found",
  7: "permission_denied",
  8: "resource_exhausted",
  9: "failed_precondition",
  10: "aborted",
  12: "unimplemented",
  14: "unavailable",
  16: "unauthenticated",
}

export function asParrotError(e: unknown): ParrotError {
  if (e instanceof ParrotError) return e
  const o = e as { status?: unknown; message?: unknown; rawMessage?: unknown }
  const code = typeof o?.status === "number" ? (CODES[o.status] ?? "unknown") : "unknown"
  // A Sparrow error's message starts "sparrow: <code>: "; people get the service's own words.
  const message =
    typeof o?.rawMessage === "string" && o.rawMessage
      ? o.rawMessage
      : typeof o?.message === "string" && o.message
        ? o.message
        : String(e)
  return new ParrotError(code, message)
}

/** What to tell a person about an error. */
export function describe(e: unknown): string {
  const err = asParrotError(e)
  switch (err.code) {
    case "permission_denied":
      return `You may not do this: ${err.message}`
    case "unavailable":
      return `Not reachable right now: ${err.message}`
    case "deadline_exceeded":
      return `No answer in time: ${err.message}`
  }
  return err.message
}
