// Machines with a real Parrot service on the fake provider, each reached over Sparrow's in-memory binding as a hub
// reaches a node that dialled in, and a Hub over them that the integration takes as the page's.

import { afterEach } from "bun:test"
import { mkdtempSync, realpathSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { AgentsClient, type Caller } from "@aiviarium/parrot-api"
import { FakeProvider, MemoryStore, Runtime, serveConn } from "@aiviarium/parrot-service"
import { MetaKeys, memPair, Session } from "@aiviarium/sparrow"
import type { HostAccess } from "../src/host"
import { type Hub, machinesOf, sessionCaller } from "../src/hub"

export interface TestMachine {
  facet: string
  runtime: Runtime
  /** A folder to work in, a git checkout on main as far as the service knows. */
  cwd: string
  /** The hub's end of the node's session. */
  session: Session
  client: AgentsClient
}

const cleanups: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const f of cleanups.splice(0).reverse()) await f()
})

/** A new empty folder, removed after the test. */
export function folder(): string {
  const f = realpathSync(mkdtempSync(join(tmpdir(), "crow-parrot-")))
  cleanups.push(() => rmSync(f, { recursive: true, force: true }))
  return f
}

/** A machine named `name`, whose service's facet is host.<name>.parrot. Closed after the test. */
export async function machine(name: string): Promise<TestMachine> {
  const facet = `host.${name}.parrot`
  const runtime = new Runtime({
    providers: [new FakeProvider()],
    store: new MemoryStore(),
    workspace: async (path) => ({ path, root: path, branch: "main", worktree: false }),
  })
  const [nodeEnd, hubEnd] = memPair({ lingerMs: 10 })
  const accepted = Session.accept(hubEnd, { authenticate: () => `node:host.${name}` })
  const node = await serveConn(nodeEnd, runtime, facet, { scheme: "link", credentials: "test-link" })
  const session = await accepted
  cleanups.push(async () => {
    await node.close()
    await runtime.close()
  })
  const caller: Caller = {
    call: (f, method, input, opts) =>
      session.call(f, method, input, { ...opts, metadata: new Map([[MetaKeys.principal, "user:ada"]]) }),
    stream: (f, method, input, opts) =>
      session.stream(f, method, input, { ...opts, metadata: new Map([[MetaKeys.principal, "user:ada"]]) }),
  }
  return {
    facet,
    runtime,
    cwd: folder(),
    session,
    client: new AgentsClient(
      sessionCaller(() => caller),
      facet,
    ),
  }
}

/** The page's hub as the integration sees it: the machines given, which a test adds and takes away. */
export class TestHub implements Hub {
  private readonly listeners = new Set<() => void>()
  /** What each machine's Rookery host offers, by facet; a machine not named has no host. */
  access = new Map<string, HostAccess>()
  constructor(public list: TestMachine[]) {}

  host(facet: string): HostAccess {
    return this.access.get(facet) ?? {}
  }

  machines() {
    return machinesOf(this.list.map((m) => ({ name: m.facet })))
  }

  client(facet: string): AgentsClient {
    const m = this.list.find((x) => x.facet === facet)
    if (!m) throw new Error(`no machine ${facet}`)
    return m.client
  }

  onChange(cb: () => void) {
    this.listeners.add(cb)
    return () => {
      this.listeners.delete(cb)
    }
  }

  set(list: TestMachine[]) {
    this.list = list
    for (const cb of [...this.listeners]) cb()
  }
}

/** Waits for a condition, checking every few milliseconds until the deadline. */
export async function until(cond: () => boolean, what: string, ms = 3000): Promise<void> {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 5))
  }
}
