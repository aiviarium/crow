// Crow on Magpie's dev host, a hub with Sparrow and Magpie and no Rookery: Magpie's places are offered, Rookery's are
// not, and the page logs no error.
//
// MAGPIE_TEST_POSTGRES=postgres://… bun e2e/places.ts, after bun run build at the root.

import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { chromium } from "playwright-core"
import { webDir } from "../tools/shared"
import { build, hostFor, offeredPlaces, postgres, start } from "./devhub"

/** Magpie's places, each offered on a hub with Magpie. */
const MAGPIE = ["Inbox", "Projects", "Documents", "My issues", "Messages", "Team", "People", "Groups", "You"]
/** Rookery's, none of which a hub without Rookery offers. */
const ROOKERY = ["Hosts", "Machines", "Services", "Network", "Provisioners", "Jobs", "Audit"]

const pg = postgres()
if (!pg) {
  console.log("skipped: Magpie needs Postgres; set MAGPIE_TEST_POSTGRES (make pg-up in Magpie prints it)")
  process.exit(0)
}
const out = join(webDir, "e2e", "out")
mkdirSync(out, { recursive: true })
const t0 = Date.now()
const server = await start(await build(out, console.log), pg)
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined })
let code = 0
const errors: string[] = []
let page: import("playwright-core").Page | undefined
try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } })
  await hostFor(ctx, server.info)
  await ctx.addInitScript(() => localStorage.setItem("sparrow.ui.mode", "console"))
  page = await ctx.newPage()
  page.setDefaultTimeout(15_000)
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("console", (m) => m.type() === "error" && !m.location().url.endsWith("/codicon.ttf") && errors.push(`console: ${m.text().slice(0, 300)}`))
  await page.goto(server.info.url)
  await page.locator('.sp-bench__activity [aria-label="Inbox"]').waitFor()
  const places = await offeredPlaces(page)
  const missing = MAGPIE.filter((p) => !places.includes(p))
  if (missing.length) throw new Error(`Magpie's places not offered: ${missing}; the page offers ${places}`)
  const shown = ROOKERY.filter((p) => places.includes(p))
  if (shown.length) throw new Error(`Rookery's places offered on a hub without Rookery: ${shown}`)
  const once = places.filter((p, i) => MAGPIE.includes(p) && places.indexOf(p) !== i)
  if (once.length) throw new Error(`offered twice: ${once}`)
  if (errors.length) throw new Error(`errors on the page:\n${errors.join("\n")}`)
  await page.screenshot({ path: join(out, "places.png") })
  console.log(`ok   places: Magpie's offered, Rookery's not, no errors (${((Date.now() - t0) / 1000).toFixed(1)} s)`)
} catch (e) {
  code = 1
  await page?.screenshot({ path: join(out, "places-failed.png") }).catch(() => {})
  console.log(`FAIL ${e}\npage errors:\n${errors.join("\n")}\ndevhub's log:\n${server.stderr().slice(-3000)}`)
} finally {
  await browser.close()
  await server.stop()
}
process.exit(code)
