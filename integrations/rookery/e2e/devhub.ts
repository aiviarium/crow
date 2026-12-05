// Rookery's dev hub (cmd/webdev) serving Crow's web build, with a stand-in window.sparrowHost so the page connects as owner.
//
// ROOKERY_DIR picks the checkout (else the deps/rookery submodule), WEBDEV a built webdev instead of building one.

import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { connectWebSocket, Session } from "@aiviarium/sparrow"
import type { BrowserContext, Page } from "playwright-core"
import { buildIsStale } from "../../../packages/web/lib.mjs"
import { rookeryDir, webDir } from "../tools/shared"

/** The owner of the dev hub, as the hub names people: user:<name>@<issuer ID>. */
export const OWNER = "user:ada@login.invalid"

export const repo = join(webDir, "..", "..")
export const webDist = join(repo, "packages", "web", "dist")

export interface Info {
  url: string
  owner: string
  member: string
  rootKey: string
  host: string
  root: string
  plugins: string
  config: Record<string, unknown>
}

const since = (t: number) => `${((Date.now() - t) / 1000).toFixed(1)} s`

/** Builds webdev from the Rookery checkout into `out`, and Crow's web client when it has no build or an old one. */
export async function build(out: string, log: (s: string) => void): Promise<string> {
  // A build older than its sources is made again, so a run after a pull tests what is checked out. CI builds before it
  // runs, so there it is only ever missing.
  if (!existsSync(join(webDist, "index.html")) || (!process.env.CI && buildIsStale())) {
    const t = Date.now()
    const p = Bun.spawn(["bun", "run", "build"], { cwd: repo, stderr: "inherit", stdout: "inherit" })
    if ((await p.exited) !== 0) throw new Error("bun run build failed")
    log(`built Crow's web client in ${since(t)}`)
  }
  if (process.env.WEBDEV) return process.env.WEBDEV
  const rookery = rookeryDir()
  if (!rookery) throw new Error("no Rookery checkout: run git submodule update --init, or set ROOKERY_DIR")
  const bin = join(out, "webdev")
  const t = Date.now()
  const p = Bun.spawn(["go", "build", "-o", bin, "./rookery/cmd/webdev"], { cwd: rookery, stderr: "inherit", stdout: "inherit" })
  if ((await p.exited) !== 0) throw new Error(`go build ./rookery/cmd/webdev failed in ${rookery}`)
  log(`built webdev in ${since(t)}`)
  return bin
}

/** Starts webdev with Crow's web client; resolves with what it printed. */
export async function start(bin: string, args: string[] = [], startMs = 30_000) {
  const child = spawn(bin, ["-frontend", webDist, ...args], { stdio: ["ignore", "pipe", "pipe"] })
  let err = ""
  child.stderr.on("data", (b) => {
    err += String(b)
  })
  const info = await new Promise<Info>((ok, fail) => {
    let buf = ""
    const timer = setTimeout(() => fail(new Error(`webdev did not start within ${startMs / 1000} s:\n${err}`)), startMs)
    child.stdout.on("data", (b) => {
      buf += String(b)
      const nl = buf.indexOf("\n")
      if (nl >= 0) {
        clearTimeout(timer)
        ok(JSON.parse(buf.slice(0, nl)))
      }
    })
    child.on("exit", (c) => fail(new Error(`webdev exited (${c}):\n${err}`)))
  })
  // webdev removes its state directory once everything in it has stopped: wait for that, up to 10 s.
  const stop = () =>
    new Promise<void>((ok) => {
      if (child.exitCode !== null) return ok()
      const timer = setTimeout(() => {
        child.kill("SIGKILL")
        ok()
      }, 10_000)
      child.on("exit", () => {
        clearTimeout(timer)
        ok()
      })
      child.kill("SIGTERM")
    })
  return { info, stop, stderr: () => err }
}

/**
 * Gives the context's pages a window.sparrowHost for this hub, as a desktop app's Go side would: every call that
 * would change the saved hubs returns the same configuration, and sign-in and the WebTransport bridge are absent,
 * so the page connects straight to the hub. `override` changes the configuration, such as its root keys.
 */
export async function hostFor(ctx: BrowserContext, info: Info, override: Record<string, unknown> = {}) {
  await ctx.addInitScript((cfg: Record<string, unknown>) => {
    const same = async () => cfg
    const absent = (what: string) => async () => {
      throw new Error(`the dev hub has no ${what}`)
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
      // No Go bridge: a browser without WebTransport (WebKit) then connects straight to the hub.
      EnsureWTBridge: absent("WebTransport bridge"),
      EscapeHotkey: () => {},
      UserLinkState: async () => ({}),
    }
  }, { ...info.config, ...override })
}

/** A session of a person's own, as the page signs in: the token buys a ticket at the hub's connect endpoint. */
export async function connect(info: Info, token: string, name: string) {
  const origin = info.url.replace(/\/$/, "")
  const res = await fetch(`${origin}/sparrow/connect`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ client: { name, hostApi: "1" } }),
  })
  if (!res.ok) throw new Error(`the hub's connect endpoint said ${res.status}: ${await res.text()}`)
  const { ticket } = (await res.json()) as { ticket: string }
  return Session.connect(await connectWebSocket(`${origin.replace(/^http/, "ws")}/sparrow/ws`), {
    auth: { scheme: "bearer", credentials: ticket },
  })
}

/**
 * Every place the console offers: the views of its activity bar, and each view's entries in the side bar. The dev hub
 * runs none of the platform's parts until mono#136, so the views that need their facets are not among them.
 */
export async function offeredPlaces(page: Page): Promise<string[]> {
  const act = ".sp-bench__activity:not(.sp-bench__activity--right) .sp-bench__act"
  const views = (await page.locator(act).evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? ""))).filter((n) => n && n !== "Settings")
  const places = [...views]
  for (const v of views) {
    await page.locator(`${act}[aria-label="${v}"]`).first().click()
    places.push(...(await page.locator(".sp-bench__side .sp-side__label").allTextContents()).map((t) => t.trim()))
  }
  return places
}

/** What the platform's facets would add to the console: its places, which a hub without them does not offer. */
export const PLATFORM_PLACES = [
  "Team",
  "People",
  "Groups",
  "You",
  "Projects",
  "Documents",
  "My issues",
  "Issues",
  "Messages",
  "Channels",
  "Inbox",
  "Notifications",
  "Sources",
]
