// A Sparrow hub (the reference hub of the Sparrow release Crow pins) serving Crow's web build, with `parrot serve --provider fake` as a
// node on it, and a stand-in window.sparrowHost so a page connects as a person. Everything lives in a temporary
// folder that goes when it stops.
//
// SPARROW picks a built hub instead of building one.

import { type ChildProcess, spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { AgentsClient, agentsFacets } from "@aiviarium/parrot-api"
import { connectWebSocket, Session } from "@aiviarium/sparrow"
import type { BrowserContext } from "playwright-core"
import { buildIsStale } from "../../../packages/web/lib.mjs"

export const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), "..")
export const repo = join(pkgDir, "..", "..")
export const webDist = join(repo, "packages", "web", "dist")
// The Parrot service of the release Crow pins, from its package.
const parrotCli = join(repo, "node_modules", "@aiviarium", "parrot-service", "src", "cli.ts")

/** The node and the facet of the Parrot service. */
export const NODE = "host.studio.parrot"
// Made-up credentials for a hub that lives as long as the run.
const ADMIN = "e2e-admin-token"
const PERSON = "e2e-ada-token"
const LINK = "e2e-parrot-link"

const since = (t: number) => `${((Date.now() - t) / 1000).toFixed(1)} s`

async function run(cmd: string[], opts: { cwd?: string; stdin?: string; env?: Record<string, string | undefined> } = {}) {
  const p = Bun.spawn(cmd, {
    env: opts.env,
    cwd: opts.cwd,
    stdin: opts.stdin === undefined ? "ignore" : new Blob([opts.stdin]),
    stdout: "pipe",
    stderr: "pipe",
  })
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited])
  if (code !== 0) throw new Error(`${cmd.slice(0, 3).join(" ")} failed: ${err || out}`)
  return out
}

/** Waits for a condition, checking every 50 ms until the deadline. */
async function waitFor(cond: () => boolean | Promise<boolean>, what: string, ms = 20_000) {
  const end = Date.now() + ms
  while (!(await cond())) {
    if (Date.now() > end) throw new Error(`${what} within ${ms / 1000} s`)
    await new Promise((r) => setTimeout(r, 50))
  }
}

/** Builds Crow's web client when it has none or an old one, and the hub into `out`; returns the hub's binary. */
export async function build(out: string, log: (s: string) => void): Promise<string> {
  // A build older than its sources is made again, so a run after a pull tests what is checked out. CI builds before it
  // runs, so there it is only ever missing.
  if (!existsSync(join(webDist, "index.html")) || (!process.env.CI && buildIsStale())) {
    const t = Date.now()
    await run(["bun", "run", "build"], { cwd: repo })
    log(`built Crow's web client in ${since(t)}`)
  }
  if (process.env.SPARROW) return process.env.SPARROW
  mkdirSync(out, { recursive: true })
  const bin = join(out, "sparrow")
  const t = Date.now()
  await run(["go", "install", `github.com/aiviarium/sparrow/go/cmd/sparrow@v${sparrowVersion()}`], { cwd: repo, env: { ...process.env, GOBIN: out } })
  log(`built the hub in ${since(t)}`)
  return bin
}

export interface Hub {
  /** The page's address. */
  url: string
  /** A client of the Parrot service, as the person, for steps that set things up. */
  parrot: AgentsClient
  /** A folder for sessions to work in. */
  cwd: string
  /** What a desktop app's Go side would give the page: this hub, signed in as the person. */
  config: Record<string, unknown>
  logs: () => string
  stop: () => Promise<void>
}

/** Whether a folder or one of its parents is a git working copy. */
function inRepository(dir: string): boolean {
  for (let d = resolve(dir); ; d = dirname(d)) {
    if (existsSync(join(d, ".git"))) return true
    if (dirname(d) === d) return false
  }
}

/**
 * The folder the run's files go under. A session's folder inside a repository makes the chat draw the checkout widget
 * instead of the ones the steps look for, so a TMPDIR inside one is left for the system's.
 */
function scratchRoot(): string {
  const root = [tmpdir(), "/var/tmp", "/tmp"].find((d) => existsSync(d) && !inRepository(d))
  if (!root) throw new Error(`no temp folder outside a git repository (TMPDIR is ${tmpdir()})`)
  return root
}

/** Starts the hub with Crow's page, registers the Parrot service and starts it on the fake provider. */
export async function start(bin: string): Promise<Hub> {
  const dir = mkdtempSync(join(scratchRoot(), "crow-parrot-e2e-"))
  const cwd = join(dir, "work")
  mkdirSync(cwd)
  let logs = ""
  const procs: ChildProcess[] = []
  const keep = (p: ChildProcess, name: string) => {
    procs.push(p)
    p.stderr?.on("data", (b) => {
      logs += `${name}: ${b}`
    })
    return p
  }
  const addrs = join(dir, "addrs.json")
  writeFileSync(
    join(dir, "hub.json"),
    JSON.stringify({
      websocket: "127.0.0.1:0",
      websocketPlain: true,
      web: true,
      webDir: webDist,
      dataDir: join(dir, "data"),
      bootstrap: [{ principal: "user:admin", credential: ADMIN }],
      tokens: [{ token: PERSON, principal: "user:ada" }],
      connectTimeoutMs: 3000,
      log: "warn",
    }),
  )
  keep(spawn(bin, ["hub", "-config", join(dir, "hub.json"), "-addr-file", addrs], { stdio: ["ignore", "ignore", "pipe"] }), "hub")
  const stop = async () => {
    for (const p of procs) p.kill("SIGTERM")
    await Promise.all(procs.map((p) => (p.exitCode !== null ? undefined : new Promise((ok) => p.once("exit", ok)))))
    rmSync(dir, { recursive: true, force: true })
  }
  try {
    await waitFor(() => existsSync(addrs), "the hub did not start")
    const ws = JSON.parse(readFileSync(addrs, "utf8")).websocket as string
    const origin = ws.replace(/^ws/, "http").replace(/\/sparrow\/ws$/, "")

    const admin = [bin, "admin", "-url", ws, "-token", ADMIN]
    await run([...admin, "set-secret", "parrot-link", "-"], { stdin: LINK })
    writeFileSync(
      join(dir, "doc.json"),
      JSON.stringify({
        nodes: { [NODE]: { link: { credential: "parrot-link" } } },
        grants: [{ principal: "user:ada", target: NODE, level: "use" }],
      }),
    )
    await run([...admin, "commit", join(dir, "doc.json")])
    keep(
      spawn(process.execPath, [parrotCli, "serve", "--provider", "fake", "--memory", "--hub", ws, "--node", NODE], {
        cwd: repo,
        env: { ...process.env, PARROT_HUB_CREDENTIAL: LINK },
        stdio: ["ignore", "ignore", "pipe"],
      }),
      "parrot",
    )

    const session = await Session.connect(await connectWebSocket(ws), { auth: { scheme: "bearer", credentials: PERSON } })
    procs.push({ kill: () => void session.close(), exitCode: 0 } as unknown as ChildProcess)
    await waitFor(() => !!session.peerSchema && agentsFacets(session.peerSchema).length > 0, "the Parrot service did not link")
    const config = {
      local: { baseUrl: origin, principal: "user:local" },
      remote: { baseUrl: origin, token: PERSON, name: "parrot e2e", auth: "bearer" },
      savedProfiles: [{ id: "e2e", name: "parrot e2e", kind: "direct", baseUrl: origin, token: PERSON, auth: "bearer" }],
      peers: [],
      routes: ["direct"],
      activeProfileId: "e2e",
      configPath: "(e2e)",
    }
    return { url: `${origin}/`, parrot: new AgentsClient(session, NODE), cwd, config, logs: () => logs, stop }
  } catch (e) {
    await stop()
    throw new Error(`${e instanceof Error ? e.message : e}\n${logs}`)
  }
}

/**
 * Gives the context's pages a window.sparrowHost for this hub, as a desktop app's Go side would: every call that would
 * change the saved hubs returns the same configuration, and sign-in and the WebTransport bridge are absent, so the page
 * connects straight to the hub.
 */
export async function hostFor(ctx: BrowserContext, config: Record<string, unknown>) {
  await ctx.addInitScript((cfg: Record<string, unknown>) => {
    const same = async () => cfg
    const absent = (what: string) => async () => {
      throw new Error(`the e2e hub has no ${what}`)
    }
    ;(window as unknown as { sparrowHost: unknown }).sparrowHost = {
      on: () => () => {},
      HubConfig: same,
      SaveRemote: same,
      AddPeer: same,
      AddUserLink: same,
      RemovePeer: same,
      SelectProfile: same,
      DeleteProfile: same,
      RenameProfile: same,
      UpdateSettings: same,
      SignOut: same,
      ClearRemote: same,
      ParseConnectURI: async () => ({}),
      DiscoverAuth: async () => ({ modes: ["bearer"] }),
      BuildConnectURI: async () => "",
      PendingConnectURI: async () => "",
      EnterRecovery: () => {},
      LeaveRecovery: () => {},
      CancelOIDCLogin: () => {},
      ReopenOIDCLogin: () => {},
      ConsumeOIDCToken: async () => ({}),
      StartOIDCLogin: absent("OIDC sign-in"),
      WaitOIDCLogin: absent("OIDC sign-in"),
      EnsureWTBridge: absent("WebTransport bridge"),
      EscapeHotkey: () => {},
      UserLinkState: async () => ({}),
    }
  }, config)
}

/** The Sparrow release Crow pins: the version in the kit's @aiviarium/sparrow tarball URL. */
function sparrowVersion(): string {
  const pkg = JSON.parse(readFileSync(join(repo, "packages", "kit", "package.json"), "utf8")) as { dependencies: Record<string, string> }
  const m = /\/download\/v([^/]+)\//.exec(pkg.dependencies["@aiviarium/sparrow"] ?? "")
  if (!m) throw new Error("packages/kit/package.json names no Sparrow release")
  return m[1]
}
