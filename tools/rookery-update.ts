// bun run rookery-update: packs Rookery's client API (@rookery/api, the types of every interface it publishes) from
// a checkout into vendor/rookery, which the Rookery integration installs from, and notes the commit in SOURCE.
//
//   bun tools/rookery-update.ts            from $ROOKERY_DIR, else ../rookery
//
// Then commit vendor/rookery and bun.lock.
import { existsSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const rookery = resolve(process.env.ROOKERY_DIR || join(repo, "..", "rookery"))
const api = join(rookery, "api")
if (!existsSync(join(api, "package.json"))) throw new Error(`No Rookery checkout with api/ at ${rookery}; set ROOKERY_DIR`)

async function run(cmd: string[], cwd: string): Promise<string> {
  const p = Bun.spawn(cmd, { cwd, stdout: "pipe", stderr: "inherit" })
  const out = await new Response(p.stdout).text()
  if ((await p.exited) !== 0) throw new Error(`${cmd.join(" ")} failed in ${cwd}`)
  return out
}

const dest = join(repo, "vendor", "rookery")
for (const f of readdirSync(dest)) if (f.endsWith(".tgz")) rmSync(join(dest, f))
await run(["bun", "pm", "pack", "--destination", dest], api)
const commit = (await run(["git", "rev-parse", "HEAD"], rookery)).trim()
const dirty = (await run(["git", "status", "--porcelain", "--", "api"], rookery)).trim() !== ""
writeFileSync(join(dest, "SOURCE"), `rookery ${commit}${dirty ? " (api/ had uncommitted changes)" : ""}\n`)
// The tarball keeps its name across Rookery commits, so the lockfile has to be told to read it again.
await run(["bun", "install", "--force"], repo)
console.log(await Bun.file(join(dest, "SOURCE")).text())
