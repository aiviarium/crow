// Documents end to end: Crow's page in headless Chromium against Rookery's dev hub on Postgres, which keeps documents.
// Two windows edit one page together: each sees the other's text and caret, a window offline keeps its edits and
// sends them when it is back, and a named version goes back to what it was.
//
// ROOKERY_TEST_POSTGRES=postgres://… bun e2e/documents.ts [--keep] [--shots], after bun run build at the root.

import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { type Browser, type BrowserContext, chromium, type Page } from "playwright-core"
import { webDir } from "../tools/shared"
import { build, hostFor, type Info, start } from "./devhub"

const pg = process.env.ROOKERY_TEST_POSTGRES
if (!pg) {
  console.log("skipped: documents need Postgres; set ROOKERY_TEST_POSTGRES (make pg-up in Rookery prints it)")
  process.exit(0)
}

const out = join(webDir, "e2e", "out")
mkdirSync(out, { recursive: true })
const STEP_MS = 20_000
const shots = process.argv.includes("--shots")
const log = (s: string) => console.log(s)
const t0 = Date.now()
const since = (t: number) => `${((Date.now() - t) / 1000).toFixed(1)} s`
let n = 0

async function step(pages: Page[], name: string, f: () => Promise<void>) {
  const t = Date.now()
  n++
  try {
    await f()
    if (shots) for (const [i, p] of pages.entries()) await p.screenshot({ path: join(out, `docs-${n}-${i}.png`) })
    log(`ok   ${name} (${since(t)})`)
  } catch (e) {
    for (const [i, p] of pages.entries()) {
      const file = join(out, `docs-${name.replace(/\W+/g, "-")}-${i}.png`)
      await p.screenshot({ path: file }).catch(() => {})
      log(`     screenshot: ${file}`)
    }
    log(`FAIL ${name} (${since(t)}): ${e}`)
    throw e
  }
}

/** A window on the hub, as the owner, in the workbench. */
async function window_(browser: Browser, info: Info, size = { width: 1400, height: 900 }): Promise<{ ctx: BrowserContext; page: Page; errors: string[] }> {
  const ctx = await browser.newContext({ viewport: size })
  await hostFor(ctx, info)
  await ctx.addInitScript(() => localStorage.setItem("sparrow.ui.mode", "console"))
  const page = await ctx.newPage()
  page.setDefaultTimeout(STEP_MS)
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(process.env.E2E_STACK ? (e.stack ?? e.message) : e.message))
  if (process.env.E2E_LOG) page.on("console", (m) => log(`page ${m.type()}: ${m.text().slice(0, 400)}`))
  await page.goto(info.url)
  await page.locator('.sp-bench__activity [aria-label="Documents"]').waitFor()
  return { ctx, page, errors }
}

const editor = (page: Page) => page.locator(".rk-doc__column .rk-editor")
const status = (page: Page) => page.locator(".rk-doc__status")

/** Waits until a page's editor holds the text. */
async function holds(page: Page, text: string) {
  await page.waitForFunction(
    (t) => (document.querySelector(".rk-doc__column .rk-editor")?.textContent ?? "").includes(t),
    text,
    { timeout: STEP_MS },
  )
}

async function saved(page: Page) {
  await page.waitForFunction(() => document.querySelector(".rk-doc__status")?.getAttribute("data-status") === "synced", null, {
    timeout: STEP_MS,
  })
}

async function run(browser: Browser, info: Info) {
  const a = await window_(browser, info)
  const pages = [a.page]

  await step(pages, "a new page opens from Documents and takes text", async () => {
    await a.page.locator('.sp-bench__activity [aria-label="Documents"]').click()
    await a.page.locator(".sp-bench__side").getByRole("button", { name: "New page" }).first().click()
    await editor(a.page).waitFor()
    await saved(a.page)
    await editor(a.page).click()
    await a.page.keyboard.type("Launch notes")
    await a.page.keyboard.press("Enter")
    await a.page.keyboard.type("The first line is the title.")
    await saved(a.page)
  })

  const b = await window_(browser, info)
  pages.push(b.page)

  await step(pages, "a second window opens the same page and sees the text", async () => {
    await b.page.locator('.sp-bench__activity [aria-label="Documents"]').click()
    await b.page.locator(".sp-bench__side .sp-side__label", { hasText: "Launch notes" }).first().click({ timeout: 30_000 })
    await editor(b.page).waitFor()
    await holds(b.page, "The first line is the title.")
  })

  await step(pages, "each window sees the other's edits and caret", async () => {
    await editor(b.page).click()
    await b.page.keyboard.press("Control+End")
    await b.page.keyboard.press("Enter")
    await b.page.keyboard.type("From the second window.")
    await holds(a.page, "From the second window.")
    await editor(a.page).click()
    await a.page.keyboard.press("Control+End")
    await a.page.keyboard.press("Enter")
    await a.page.keyboard.type("From the first window.")
    await holds(b.page, "From the first window.")
    await b.page.locator(".rk-doc__column .rk-collab-caret").first().waitFor()
    await a.page.locator(".rk-doc__presence").waitFor()
  })

  await step(pages, "a window offline keeps its edits and sends them when it is back", async () => {
    await b.ctx.setOffline(true)
    // The hub's connection goes when the network does; the page says so once it notices.
    await b.page.waitForFunction(() => document.querySelector(".rk-doc__status")?.getAttribute("data-status") === "offline", null, {
      timeout: 30_000,
    })
    await editor(b.page).click()
    await b.page.keyboard.press("Control+End")
    await b.page.keyboard.press("Enter")
    await b.page.keyboard.type("Written offline.")
    await status(b.page).filter({ hasText: "edits kept on this device" }).waitFor()
    await b.ctx.setOffline(false)
    await holds(a.page, "Written offline.")
    await saved(b.page)
  })

  await step(pages, "a named version goes back to what the page was", async () => {
    await a.page.locator(".sp-bench").getByRole("button", { name: "Versions" }).first().click()
    await a.page.locator(".rk-doc__versions").getByRole("button", { name: "Save version" }).click()
    await a.page.locator(".sp-dialog input").first().fill("Before the cut")
    await a.page.locator(".sp-dialog").getByRole("button", { name: "Save" }).click()
    await a.page.locator(".rk-doc__version", { hasText: "Before the cut" }).waitFor()
    await editor(a.page).click()
    await a.page.keyboard.press("Control+End")
    await a.page.keyboard.press("Enter")
    await a.page.keyboard.type("A line to undo.")
    await holds(b.page, "A line to undo.")
    await saved(a.page)
    await a.page.locator(".rk-doc__version", { hasText: "Before the cut" }).click()
    await a.page.locator(".rk-doc__preview").getByRole("button", { name: "Restore" }).click()
    await a.page.locator(".sp-dialog").getByRole("button", { name: "Restore" }).click()
    await b.page.waitForFunction(
      () => !(document.querySelector(".rk-doc__column .rk-editor")?.textContent ?? "").includes("A line to undo."),
      null,
      { timeout: STEP_MS },
    )
    await holds(b.page, "Written offline.")
  })

  await step(pages, "the page is in the tree under its title", async () => {
    const view = a.page.locator('.sp-bench__activity [aria-label="Documents"]')
    if ((await view.getAttribute("aria-pressed")) !== "true") await view.click()
    await a.page.locator(".sp-bench__side .sp-side__label", { hasText: "Launch notes" }).first().waitFor({ timeout: 30_000 })
  })

  await step(pages, "[[ links to another page, and the link opens it", async () => {
    // A second page, then a link to the first from it.
    await a.page.locator(".sp-bench__side").getByRole("button", { name: "New page" }).first().click()
    await editor(a.page).waitFor()
    await saved(a.page)
    await editor(a.page).click()
    await a.page.keyboard.type("Retro")
    await a.page.keyboard.press("Enter")
    await a.page.keyboard.type("See [[Launch")
    await a.page.getByRole("option", { name: /Launch notes/ }).first().waitFor()
    await a.page.keyboard.press("Enter")
    await a.page.locator(".rk-doc__column .rk-mention--doc", { hasText: "Launch notes" }).waitFor()
    await saved(a.page)
    await a.page.locator(".rk-doc__column .rk-mention--doc", { hasText: "Launch notes" }).click()
    await holds(a.page, "The first line is the title.")
  })

  await step(pages, "a page exports as Markdown", async () => {
    const got = a.page.waitForEvent("download")
    await a.page.locator(".sp-bench").getByRole("button", { name: /actions|More/i }).last().click()
    await a.page.getByRole("menuitem", { name: "Export as Markdown" }).click()
    const file = await got
    if (!file.suggestedFilename().endsWith(".md")) throw new Error(`downloaded ${file.suggestedFilename()}`)
  })

  for (const [w, e] of [a.errors, b.errors].entries()) if (e.length) throw new Error(`errors in window ${w + 1}:\n${e.join("\n")}`)
  await a.ctx.close()
  await b.ctx.close()
}

/** The page on a phone, in the immersive shell, in light and dark: for the screenshots. */
async function phone(browser: Browser, info: Info) {
  for (const scheme of ["dark", "light"] as const) {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, colorScheme: scheme, hasTouch: true, isMobile: true })
    await hostFor(ctx, info)
    await ctx.addInitScript((theme) => localStorage.setItem("sparrow.ui.appearance", JSON.stringify({ theme })), scheme)
    const page = await ctx.newPage()
    page.setDefaultTimeout(STEP_MS)
    await step([page], `a page on a phone (${scheme})`, async () => {
      await page.goto(info.url)
      // Search finds the page by its title (the palette searches the Documents collection's items).
      await page.waitForTimeout(1500)
      await page.keyboard.press("Control+k")
      await page.keyboard.type("Launch notes")
      await page.getByRole("option", { name: /Launch notes/ }).first().click()
      await editor(page).waitFor()
      await holds(page, "The first line is the title.")
    })
    await ctx.close()
  }
}

let code = 0
const bin = await build(out, log)
const server = await start(bin, ["-postgres", pg], 60_000)
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined })
try {
  await run(browser, server.info)
  await phone(browser, server.info)
  log(`\nall ${n} steps passed in ${since(t0)}`)
} catch (e) {
  code = 1
  log(`\n${e}`)
  log(`\nwebdev's log:\n${server.stderr().slice(-3000)}`)
} finally {
  await browser.close()
  if (!process.argv.includes("--keep")) await server.stop()
}
process.exit(code)
