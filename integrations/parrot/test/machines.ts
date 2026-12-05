// Machines with a real Parrot service on the fake provider, each reached over Sparrow's in-memory binding as a hub
// reaches a node that dialled in, and a Hub over them that the integration takes as the page's.

import { mkdtempSync, realpathSync, rmSync } from "node:fs"
import { join } from "node:path"
import { AgentsClient, type Caller } from "@aiviarium/parrot-api"
import {
  type FakeOptions,
  FakeProvider,
  MemoryStore,
  type Provider,
  type ProviderInfo,
  Runtime,
  serveConn,
} from "@aiviarium/parrot-service"
import { type compat, MetaKeys, memPair, Session } from "@aiviarium/sparrow"
import type { HostAccess } from "../src/host"
import { type Hub, machinesOf, sessionCaller } from "../src/hub"
import { afterTest, tempRoot } from "./cleanup"

export interface TestMachine {
  facet: string
  runtime: Runtime
  /** A folder to work in, a git checkout on main as far as the service knows. */
  cwd: string
  /** The hub's end of the node's session. */
  session: Session
  client: AgentsClient
}

/** A new empty folder, removed after the test. */
export function folder(): string {
  const f = realpathSync(mkdtempSync(join(tempRoot(), "f-")))
  afterTest(() => rmSync(f, { recursive: true, force: true }))
  return f
}

/** A machine named `name`, whose service's facet is host.<name>.parrot. Closed after the test. */
export async function machine(
  name: string,
  extra: Provider[] = [],
  opts: { fake?: FakeOptions; principal?: string; maxTurns?: number } = {},
): Promise<TestMachine> {
  const principal = opts.principal ?? "user:ada"
  const facet = `host.${name}.parrot`
  const runtime = new Runtime({
    providers: [new FakeProvider(opts.fake), ...extra],
    store: new MemoryStore(),
    maxTurns: opts.maxTurns,
    workspace: async (path) => ({ path, root: path, branch: "main", worktree: false }),
  })
  const [nodeEnd, hubEnd] = memPair({ lingerMs: 10 })
  const accepted = Session.accept(hubEnd, { authenticate: () => `node:host.${name}` })
  const node = await serveConn(nodeEnd, runtime, facet, { scheme: "link", credentials: "test-link" })
  const session = await accepted
  afterTest(async () => {
    await node.close()
    await runtime.close()
  })
  const caller: Caller = {
    call: (f, method, input, opts) =>
      session.call(f, method, input, { ...opts, metadata: new Map([[MetaKeys.principal, principal]]) }),
    stream: (f, method, input, opts) =>
      session.stream(f, method, input, { ...opts, metadata: new Map([[MetaKeys.principal, principal]]) }),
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

/** The fake agent signed in to by a person, as the service records it: an account, or an API key where it takes one. */
export async function signInAs(m: TestMachine, principal: string, method: "account" | "key"): Promise<void> {
  for await (const e of m.runtime.signIn({ provider: "fake", method }, new AbortController().signal, principal))
    if (e.variant === "step" && e.value.expectsCode)
      await m.runtime.answerSignIn({
        provider: "fake",
        step: e.value.id,
        code: e.value.secret ? "sk-made-up-key" : "fake-code",
      })
}

/** The page's hub as the integration sees it: the machines given, which a test adds and takes away. */
export class TestHub implements Hub {
  private readonly listeners = new Set<() => void>()
  /** What each machine's Rookery host offers, by facet; a machine not named has no host. */
  access = new Map<string, HostAccess>()
  /** What is wrong with the hub's Parrot services, as findAgents says it. */
  wrong: compat.Problem[] = []
  constructor(public list: TestMachine[]) {}

  problems() {
    return this.wrong
  }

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

/** An agent that is on the machine but can't start sessions: signed out, or missing. */
export function unready(id: string, label: string, status: "signedOut" | "missing"): Provider {
  const base = new FakeProvider({ status })
  return {
    id,
    async info(): Promise<ProviderInfo> {
      return { ...(await base.info()), id, label, status }
    },
    start: () => Promise.reject(new Error(`${label} is not ready`)),
  }
}
