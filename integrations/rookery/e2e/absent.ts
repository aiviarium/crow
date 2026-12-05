// A suite of the console against Rookery's dev hub that checks places the hub cannot back are not offered: the page
// mounts, none of `absent` is in the activity bar or the side bar, and the page logs no error.

import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { chromium } from "playwright-core"
import { webDir } from "../tools/shared"
import { build, hostFor, offeredPlaces, start } from "./devhub"

export async function absentSuite(name: string, absent: string[]): Promise<never> {
  const out = join(webDir, "e2e", "out")
  mkdirSync(out, { recursive: true })
  const t0 = Date.now()
  const bin = await build(out, console.log)
  const server = await start(bin)
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined })
  let code = 0
  try {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } })
    await hostFor(ctx, server.info)
    await ctx.addInitScript(() => localStorage.setItem("sparrow.ui.mode", "console"))
    const page = await ctx.newPage()
    page.setDefaultTimeout(15_000)
    const errors: string[] = []
    page.on("pageerror", (e) => errors.push(e.message))
    page.on("console", (m) => m.type() === "error" && !m.location().url.endsWith("/codicon.ttf") && errors.push(`console: ${m.text().slice(0, 300)}`))
    await page.goto(server.info.url)
    await page.locator('.sp-bench__activity [aria-label="Mesh"]').waitFor()
    // Give the views time to settle: a missing facet is found out on the first load.
    await page.waitForTimeout(1500)
    const places = await offeredPlaces(page)
    const shown = absent.filter((p) => places.includes(p))
    if (shown.length) throw new Error(`${name}: offered although the hub lacks their facets: ${shown}; the console offers ${places}`)
    if (errors.length) throw new Error(`${name}: errors on the page:\n${errors.join("\n")}`)
    console.log(`ok   ${name}: ${absent.join(", ")} are not offered, no errors (${((Date.now() - t0) / 1000).toFixed(1)} s)`)
  } catch (e) {
    code = 1
    console.log(`FAIL ${e}\nwebdev's log:\n${server.stderr().slice(-3000)}`)
  } finally {
    await browser.close()
    await server.stop()
  }
  process.exit(code)
}
