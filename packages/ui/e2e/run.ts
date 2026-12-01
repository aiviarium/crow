// Browser tests: Crow's playground in headless Chromium, at desktop and phone size, for what happy-dom can't see
// (carets, selections, drags, sheets). Each file in e2e/specs exports `specs`; each spec opens its page itself.
//
// bun run e2e [filter]   (from packages/ui; SPARROW_DIR as for the tests). CHROMIUM=path picks the browser.

import { mkdirSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { type Browser, type BrowserContextOptions, chromium } from "playwright-core"
import { startPlayground } from "../tools/playground"
import { pkgDir } from "../tools/solid"
import type { Spec } from "./spec"

const out = join(pkgDir, "e2e", "out")
mkdirSync(out, { recursive: true })
const filter = process.argv[2]

const SIZES: Record<string, BrowserContextOptions> = {
  desktop: { viewport: { width: 1280, height: 800 } },
  phone: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
}

const specs: Spec[] = []
for (const f of readdirSync(join(pkgDir, "e2e", "specs")).sort()) {
  if (!f.endsWith(".ts")) continue
  const mod = (await import(join(pkgDir, "e2e", "specs", f))) as { specs: Spec[] }
  specs.push(...mod.specs)
}

const pg = await startPlayground({ port: 0 })
let browser: Browser | undefined
let failed = 0
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM || undefined })
  for (const [size, opts] of Object.entries(SIZES)) {
    for (const spec of specs) {
      if (spec.sizes && !spec.sizes.includes(size as "desktop" | "phone")) continue
      const name = `${size} ${spec.name}`
      if (filter && !name.includes(filter)) continue
      const ctx = await browser.newContext(opts)
      const page = await ctx.newPage()
      const errors: string[] = []
      page.on("pageerror", (e) => errors.push(String(e)))
      const t = Date.now()
      try {
        await spec.run({ page, base: pg.url, size: size as "desktop" | "phone" })
        if (errors.length) throw new Error(`page errors:\n${errors.join("\n")}`)
        console.log(`ok   ${name} (${Date.now() - t} ms)`)
      } catch (e) {
        failed++
        const shot = join(out, `${name.replace(/[^a-z0-9]+/gi, "-")}.png`)
        await page.screenshot({ path: shot }).catch(() => {})
        console.log(`FAIL ${name}\n     ${String(e).split("\n").join("\n     ")}\n     screenshot: ${shot}`)
      } finally {
        await ctx.close()
      }
    }
  }
} finally {
  await browser?.close()
  pg.stop()
}
if (failed) {
  console.log(`${failed} failed`)
  process.exit(1)
}
console.log("all passed")
