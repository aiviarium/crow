// The Server page end to end: Crow's page in headless Chromium against Sparrow's reference hub (built from
// the Sparrow release Crow pins) with a stand-in for Rookery's rookery.server and rookery.web as a node on it (e2e/server-service.ts):
// a release that would break an installed plugin, upgrading anyway, the web build, and the source dialog that follows
// releases. At desktop width and on a phone, in dark and light, with screenshots in e2e/out. The dev hub would not do:
// its own rookery.server has no release to offer.
//
// bun e2e/server.ts [--keep], after bun run build at the root.

import { type ChildProcess, spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { connectWebSocket, Session } from "@aiviarium/sparrow"
import { type Browser, chromium, type Page } from "playwright-core"
import { buildIsStale } from "../../../packages/web/lib.mjs"
import { rookeryDir, webDir } from "../tools/shared"
import { hostFor, type Info, repo, webDist } from "./devhub"
import { BLOCKER } from "./server-blocker"

const out = join(webDir, "e2e", "out")
const docs = join(out, "server-docs")
mkdirSync(docs, { recursive: true })
const STEP_MS = 15_000
const log = (s: string) => console.log(s)
const t0 = Date.now()
const since = (t: number) => `${((Date.now() - t) / 1000).toFixed(1)} s`
let n = 0

async function step(page: Page, name: string, f: () => Promise<void>) {
  const t = Date.now()
  try {
    await f()
    n++
    log(`ok   ${name} (${since(t)})`)
  } catch (e) {
    const file = join(out, `server-${name.replace(/\W+/g, "-")}.png`)
    await page.screenshot({ path: file, fullPage: true }).catch(() => {})
    log(`FAIL ${name} (${since(t)}): ${e}\n     screenshot: ${file}`)
    throw e
  }
}

/** The interface documents the stand-in implements, from Rookery's vectors, for webdev's -interface and the service. */
async function writeDocs(): Promise<string[]> {
  const rookery = rookeryDir()
  if (!rookery) throw new Error("no Rookery checkout")
  const files: string[] = []
  for (const [name, major] of [["rookery.console", 1], ["rookery.server", 1], ["rookery.web", 1], ["rookery.plugins", 2]] as const) {
    const v = (await Bun.file(join(rookery, "interfaces", "vectors", `${name}@${major}.json`)).json()) as {
      vectors: { type: string; canonical_cbor: string }[]
    }
    const hex = v.vectors.find((x) => x.type === "interface")?.canonical_cbor
    if (!hex) throw new Error(`${name}: no interface document in the vectors`)
    const file = join(docs, `${name}.cbor`)
    writeFileSync(file, Buffer.from(hex, "hex"))
    files.push(file)
  }
  return files
}

/** Waits until an element has stopped moving (a dialog opening), so a screenshot shows it where it rests. */
async function settled(page: Page, selector: string) {
  await page.waitForFunction(
    (sel) => {
      const el = document.querySelector(sel)
      if (!el) return false
      const w = window as unknown as { __rect?: string; __still?: number }
      const r = JSON.stringify(el.getBoundingClientRect()) + getComputedStyle(el).opacity
      w.__still = r === w.__rect ? (w.__still ?? 0) + 1 : 0
      w.__rect = r
      return w.__still >= 5
    },
    selector,
    { polling: "raf" },
  )
}

async function overflows(page: Page) {
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) throw new Error("the page is wider than the screen")
}

/** Opens a page from the command palette, by the start of its entry. */
async function go(page: Page, text: string, option: RegExp) {
  await page.keyboard.press("Control+k")
  const input = page.locator('[data-part="command-palette"] input')
  await input.waitFor()
  await input.fill(text)
  await page.getByRole("option", { name: option }).first().click()
}

async function desktop(browser: Browser, info: Info, scheme: "dark" | "light", drive: boolean) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: scheme })
  await hostFor(ctx, info)
  await ctx.addInitScript((theme) => {
    localStorage.setItem("sparrow.ui.mode", "console")
    localStorage.setItem("sparrow.ui.appearance", JSON.stringify({ theme }))
  }, scheme)
  const page = await ctx.newPage()
  page.setDefaultTimeout(STEP_MS)
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("console", (m) => m.type() === "error" && !m.location().url.endsWith("/codicon.ttf") && errors.push(`console: ${m.text().slice(0, 300)}`))
  const shot = (name: string) => page.screenshot({ path: join(out, `server-${name}-desktop-${scheme}.png`) })
  await page.goto(info.url)
  await page.locator('.sp-bench__activity [aria-label="Settings"]').waitFor()

  await step(page, `the Server page says what stops the upgrade (${scheme})`, async () => {
    await go(page, "Server", /^Server/)
    await page.getByText(BLOCKER).waitFor()
    await page.getByText("Rookery 0.4.0 would break an installed plugin").waitFor()
    await page.getByText("Crow 0.1.0").first().waitFor()
    if (await page.getByRole("button", { name: "Upgrade to 0.4.0" }).count()) throw new Error("a plain Upgrade is offered despite a blocker")
    await shot("blocked")
  })
  if (drive) {
    await step(page, "Upgrade anyway asks first, then the upgrade runs", async () => {
      await page.getByRole("button", { name: "Upgrade anyway" }).click()
      const confirm = page.locator(".sp-confirm, .sp-dialog")
      await confirm.getByText("Upgrade to 0.4.0 anyway?").waitFor()
      await settled(page, ".sp-confirm, .sp-dialog")
      await shot("force-confirm")
      await confirm.getByRole("button", { name: "Upgrade anyway" }).click()
      await page.getByText("Last upgrade").waitFor()
      await page.getByText("0.3.0 to 0.4.0").waitFor()
    })
    await step(page, "a fetched web build is served", async () => {
      await page.getByText("A newer build was fetched").waitFor()
      await page.getByRole("button", { name: "Serve it" }).click()
      await page.getByText("Crow 0.2.0").first().waitFor()
    })
  }
  await step(page, `the source dialog follows releases by default (${scheme})`, async () => {
    // Beside the Server page in Settings' window.
    await page.locator(".sp-settings-win").getByText("Plugin sources", { exact: true }).click()
    await page.locator(".sp-settings-win").getByRole("button", { name: "Add a source" }).first().click()
    const dialog = page.locator(".sp-dialog")
    await dialog.getByText("Release mirror").waitFor()
    await settled(page, ".sp-dialog")
    await shot("add-source")
    await dialog.getByText("Follow releases").click()
    await dialog.getByText("Branch or tag").waitFor()
    await dialog.getByRole("button", { name: "Cancel" }).or(dialog.getByRole("button", { name: "Close" })).first().click()
  })
  if (errors.length) throw new Error(`the page raised errors:\n${errors.join("\n")}`)
  await ctx.close()
}

async function phone(browser: Browser, info: Info, scheme: "dark" | "light") {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, colorScheme: scheme, hasTouch: true, isMobile: true })
  await hostFor(ctx, info)
  await ctx.addInitScript((theme) => localStorage.setItem("sparrow.ui.appearance", JSON.stringify({ theme })), scheme)
  const page = await ctx.newPage()
  page.setDefaultTimeout(STEP_MS)
  await page.goto(info.url)
  await step(page, `the Server page fits a phone (${scheme})`, async () => {
    // The home's search finds the page, as Ctrl+K does at a desk.
    await page.getByPlaceholder("Go to or search").fill("Server")
    await page.getByRole("option", { name: /^Server/ }).first().click()
    await page.getByText("Rookery 0.4.0").first().waitFor()
    await overflows(page)
    await settled(page, 'section[aria-label="Server"]')
    await page.screenshot({ path: join(out, `server-page-phone-${scheme}.png`), fullPage: true })
  })
  await ctx.close()
}

// Made-up credentials for a hub that lives as long as the run.
const ADMIN = "e2e-admin-token"
const PERSON = "e2e-ada-token"
const LINK = "e2e-standin-link"
const NODE = "rookery"

async function run(cmd: string[], opts: { cwd?: string; stdin?: string; env?: Record<string, string | undefined> } = {}) {
  const p = Bun.spawn(cmd, {
    env: opts.env, cwd: opts.cwd, stdin: opts.stdin === undefined ? "ignore" : new Blob([opts.stdin]), stdout: "pipe", stderr: "pipe" })
  const [o, err, c] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited])
  if (c !== 0) throw new Error(`${cmd.slice(0, 3).join(" ")} failed: ${err || o}`)
  return o
}

/** Builds Crow's web client when it is missing or old, and the reference hub. */
async function buildHub(): Promise<string> {
  if (!existsSync(join(webDist, "index.html")) || (!process.env.CI && buildIsStale())) await run(["bun", "run", "build"], { cwd: repo })
  if (process.env.SPARROW) return process.env.SPARROW
  const bin = join(out, "sparrow")
  await run(["go", "install", `github.com/aiviarium/sparrow/go/cmd/sparrow@v${sparrowVersion()}`], { cwd: repo, env: { ...process.env, GOBIN: out } })
  return bin
}

/** The hub with Crow's page, and the stand-in linked to it as a node the person may manage. */
async function startHub(bin: string) {
  const dir = mkdtempSync(join(out, "server-hub-"))
  const procs: ChildProcess[] = []
  let logs = ""
  const keep = (p: ChildProcess, name: string) => {
    procs.push(p)
    p.stderr?.on("data", (b) => {
      logs += `${name}: ${b}`
    })
  }
  const stop = async () => {
    for (const p of procs) p.kill("SIGTERM")
    await Promise.all(procs.map((p) => (p.exitCode !== null ? undefined : new Promise((ok) => p.once("exit", ok)))))
    rmSync(dir, { recursive: true, force: true })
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
  const hub = spawn(bin, ["hub", "-config", join(dir, "hub.json"), "-addr-file", addrs], { stdio: ["ignore", "ignore", "pipe"] })
  keep(hub, "hub")
  try {
    // The hub writes its addresses once it listens.
    await new Promise<void>((ok, fail) => {
      const timer = setInterval(() => {
        if (existsSync(addrs) && readFileSync(addrs, "utf8").trim()) {
          clearInterval(timer)
          ok()
        }
      }, 50)
      hub.once("exit", (c) => {
        clearInterval(timer)
        fail(new Error(`the hub exited (${c}): ${logs}`))
      })
    })
    const ws = JSON.parse(readFileSync(addrs, "utf8")).websocket as string
    const origin = ws.replace(/^ws/, "http").replace(/\/sparrow\/ws$/, "")
    const admin = [bin, "admin", "-url", ws, "-token", ADMIN]
    await run([...admin, "set-secret", "standin-link", "-"], { stdin: LINK })
    writeFileSync(
      join(dir, "doc.json"),
      JSON.stringify({ nodes: { [NODE]: { link: { credential: "standin-link" } } }, grants: [{ principal: "user:ada", target: `${NODE}.*`, level: "manage" }] }),
    )
    await run([...admin, "commit", join(dir, "doc.json")])
    keep(
      spawn(process.execPath, [join(webDir, "e2e", "server-service.ts"), docs, ws, NODE], {
        env: { ...process.env, ROOKERY_STANDIN_LINK: LINK },
        stdio: ["ignore", "ignore", "pipe"],
      }),
      "stand-in",
    )
    // Linked once the person's session sees the console's facet.
    const session = await Session.connect(await connectWebSocket(ws), { auth: { scheme: "bearer", credentials: PERSON } })
    try {
      const end = Date.now() + 20_000
      while (!session.peerSchema?.facets.some((f) => f.name === "rookery.server")) {
        if (Date.now() > end) throw new Error(`the stand-in did not link: ${logs}`)
        await new Promise((r) => setTimeout(r, 50))
      }
    } finally {
      await session.close()
    }
    const config = {
      local: { baseUrl: origin, principal: "user:local" },
      remote: { baseUrl: origin, token: PERSON, name: "server e2e", auth: "bearer" },
      savedProfiles: [{ id: "e2e", name: "server e2e", kind: "direct", baseUrl: origin, token: PERSON, auth: "bearer" }],
      peers: [],
      routes: ["direct"],
      activeProfileId: "e2e",
      configPath: "(e2e)",
    }
    return { info: { url: `${origin}/`, config } as unknown as Info, logs: () => logs, stop }
  } catch (e) {
    await stop()
    throw e
  }
}

let code = 0
const bin = await buildHub()
await writeDocs()
const server = await startHub(bin)
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined })
try {
  // The phone first, while the release is still blocked; the desktop then upgrades anyway.
  await phone(browser, server.info, "dark")
  await phone(browser, server.info, "light")
  await desktop(browser, server.info, "dark", true)
  await desktop(browser, server.info, "light", false)
  log(`\nall ${n} steps passed in ${since(t0)}`)
} catch (e) {
  code = 1
  log(`\n${e}`)
  log(`\nthe hub's log:\n${server.logs().slice(-3000)}`)
} finally {
  await browser.close()
  if (!process.argv.includes("--keep")) await server.stop()
}
process.exit(code)

/** The Sparrow release Crow pins: the version in the kit's @aiviarium/sparrow tarball URL. */
function sparrowVersion(): string {
  const pkg = JSON.parse(readFileSync(join(repo, "packages", "kit", "package.json"), "utf8")) as { dependencies: Record<string, string> }
  const m = /\/download\/v([^/]+)\//.exec(pkg.dependencies["@aiviarium/sparrow"] ?? "")
  if (!m) throw new Error("packages/kit/package.json names no Sparrow release")
  return m[1]
}
