// Rookery's dev hub (cmd/webdev) serving Crow's web build, with a stand-in window.sparrowHost so the page connects as owner.
//
// ROOKERY_DIR picks the checkout (else the deps/rookery submodule), WEBDEV a built webdev instead of building one.

import { join } from "node:path"
import { buildWeb, type HubInfo, since, startHub } from "@crow/console/test/devhost"
import { rookeryDir } from "../tools/shared"

export { connect, hostFor, offeredPlaces, repo, webDist } from "@crow/console/test/devhost"

/** The owner of the dev hub, as the hub names people: user:<name>@<issuer ID>. */
export const OWNER = "user:ada@login.invalid"

export interface Info extends HubInfo {
  host: string
  root: string
  plugins: string
}

/** Builds webdev from the Rookery checkout into `out`, and Crow's web client when it has no build or an old one. */
export async function build(out: string, log: (s: string) => void): Promise<string> {
  await buildWeb(log)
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
export const start = (bin: string, args: string[] = [], startMs = 30_000) => startHub<Info>("webdev", bin, args, startMs)

/** What Magpie's integration adds: its places, which a hub without Magpie does not offer. */
export const MAGPIE_PLACES = [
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
