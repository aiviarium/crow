// Magpie's dev host (cmd/devhub: a hub with Sparrow and Magpie, no Rookery) serving Crow's web build, with a stand-in
// window.sparrowHost so the page connects as the owner.
//
// MAGPIE_DIR picks the checkout (else the deps/magpie submodule), DEVHUB a built devhub instead of building one.
// MAGPIE_TEST_POSTGRES names the Postgres server Magpie runs on (a fresh database, dropped on exit).

import { existsSync } from "node:fs"
import { join, resolve } from "node:path"
import { buildWeb, type HubInfo, since, startHub } from "@crow/console/test/devhost"
import { webDir } from "../tools/shared"

export { connect, hostFor, offeredPlaces, repo, webDist } from "@crow/console/test/devhost"
export type Info = HubInfo

/** The owner of the dev host, as Magpie names people (user:ada in group:admin). */
export const OWNER = "user:ada"

/** A Magpie checkout: $MAGPIE_DIR, else the deps/magpie submodule; undefined when neither is there. */
export function magpieDir(): string | undefined {
  const isMagpie = (dir: string) => existsSync(join(dir, "cmd", "devhub"))
  const env = process.env.MAGPIE_DIR
  if (env) {
    if (!isMagpie(env)) throw new Error(`MAGPIE_DIR=${env} is not a Magpie checkout (no cmd/devhub)`)
    return resolve(env)
  }
  const submodule = resolve(webDir, "..", "..", "deps", "magpie")
  return isMagpie(submodule) ? submodule : undefined
}

/** Builds devhub from the Magpie checkout into `out`, and Crow's web client when it has no build or an old one. */
export async function build(out: string, log: (s: string) => void): Promise<string> {
  await buildWeb(log)
  if (process.env.DEVHUB) return process.env.DEVHUB
  const magpie = magpieDir()
  if (!magpie) throw new Error("no Magpie checkout: run git submodule update --init, or set MAGPIE_DIR")
  const bin = join(out, "devhub")
  const t = Date.now()
  const p = Bun.spawn(["go", "build", "-o", bin, "./cmd/devhub"], { cwd: magpie, stderr: "inherit", stdout: "inherit" })
  if ((await p.exited) !== 0) throw new Error(`go build ./cmd/devhub failed in ${magpie}`)
  log(`built devhub in ${since(t)}`)
  return bin
}

/** The Postgres server the suites run Magpie on, or undefined: they say they are skipped without one. */
export const postgres = () => process.env.MAGPIE_TEST_POSTGRES || undefined

/**
 * Starts devhub on Postgres with Crow's web client; resolves with what it printed. The live documents' replica runs on
 * the Bun on the PATH, or $MAGPIE_BUN.
 */
export const start = (bin: string, pg: string, args: string[] = [], startMs = 60_000) =>
  startHub<Info>("devhub", bin, ["-postgres", pg, ...args], startMs)
