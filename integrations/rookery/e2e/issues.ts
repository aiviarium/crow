// Issues end to end: Crow's page in headless Chromium against Rookery's dev hub on Postgres, which keeps issues. A
// project with a key gets issues from its New issue; its board shows them by state, moves a card only while arranged,
// and keeps the move after a reload; an issue's page changes its priority, takes a comment, and edits its description.
//
// ROOKERY_TEST_POSTGRES=postgres://… bun e2e/issues.ts [--keep] [--shots], after bun run build at the root, with
// Bun 1.4.3 on the PATH: webdev runs the extension host, which keeps the live documents descriptions are, with it.

import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { type Browser, chromium, type Page } from "playwright-core"
import { webDir } from "../tools/shared"
import { build, hostFor, type Info, start } from "./devhub"

const pg = process.env.ROOKERY_TEST_POSTGRES
if (!pg) {
  console.log("skipped: issues need Postgres; set ROOKERY_TEST_POSTGRES (make pg-up in Rookery prints it)")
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
// The database outlives a run: a key of its own each time.
const KEY = `T${String(Date.now() % 100000).padStart(5, "0")}`.slice(0, 6)
const PROJECT = `Launch ${KEY}`

async function step(page: Page, name: string, f: () => Promise<void>) {
  const t = Date.now()
  n++
  try {
    await f()
    if (shots) await page.screenshot({ path: join(out, `issues-${n}.png`) })
    log(`ok   ${name} (${since(t)})`)
  } catch (e) {
    const file = join(out, `issues-${name.replace(/\W+/g, "-")}.png`)
    await page.screenshot({ path: file }).catch(() => {})
    log(`     screenshot: ${file}`)
    if (process.env.E2E_DOM) log(await page.evaluate(() => [...document.querySelectorAll(".sp-dialog")].map((d) => `${d.className} [${d.getAttribute("role")}] ${d.textContent?.slice(0, 80)} buttons=${d.querySelectorAll("button").length}`).join("\n")))
    log(`FAIL ${name} (${since(t)}): ${e}`)
    throw e
  }
}

/** One of these, however many places show what draws it. */
async function expectOne(l: import("playwright-core").Locator) {
  await l.first().waitFor()
  const count = await l.count()
  if (count !== 1) throw new Error(`${count} of ${l} are drawn`)
}

const column = (page: Page, name: string) => page.locator(`[data-part="board"] [data-column][aria-label^="${name},"]`)
const card = (page: Page, title: string) => page.locator('[data-part="board"] [data-card]', { hasText: title })

/** Drags a card by the mouse onto a column, holding it at the board's edge until the column scrolls into view. */
async function drag(page: Page, title: string, to: string) {
  const from = (await card(page, title).boundingBox())!
  const board = (await page.locator('[data-part="board"]').boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2 + 10, { steps: 3 })
  const inView = async () => {
    const c = await column(page, to).boundingBox()
    return c && c.x >= board.x && c.x + c.width / 2 < board.x + board.width - 60 ? c : undefined
  }
  let into = await inView()
  if (!into) {
    await page.mouse.move(board.x + board.width - 8, from.y + from.height / 2, { steps: 8 })
    for (let i = 0; i < 100 && !into; i++) {
      await page.waitForTimeout(30)
      into = await inView()
    }
  }
  if (!into) throw new Error(`${to} didn't scroll into view`)
  await page.mouse.move(into.x + into.width / 2, into.y + into.height - 20, { steps: 8 })
  await page.mouse.up()
}

async function run(browser: Browser, info: Info) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } })
  await hostFor(ctx, info)
  await ctx.addInitScript(() => localStorage.setItem("sparrow.ui.mode", "console"))
  const page = await ctx.newPage()
  page.setDefaultTimeout(STEP_MS)
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  if (process.env.E2E_LOG) page.on("console", (m) => log(`page ${m.type()}: ${m.text().slice(0, 400)}`))
  await page.goto(info.url)

  await step(page, "a project with a key is made from the palette", async () => {
    await page.locator('.sp-bench__activity [aria-label="Documents"]').waitFor()
    await page.keyboard.press("Control+k")
    await page.keyboard.type("Projects")
    await page.getByRole("option", { name: /^Projects/ }).first().click()
    await page.getByRole("button", { name: "New project" }).first().click()
    const dialog = page.locator(".sp-dialog")
    await expectOne(dialog)
    await dialog.locator("input").first().fill(PROJECT)
    await dialog.getByPlaceholder("ROOK").fill(KEY)
    await dialog.getByRole("button", { name: "Make it" }).click()
    await page.locator(".sp-dialog").first().waitFor({ state: "detached" })
  })

  await step(page, "the project's Issues says it has none, and New issue makes two", async () => {
    // A new project opens as a workspace, its Issues in its activity bar.
    await page.locator('.sp-bench__activity [aria-label="Issues"]').click()
    await page.getByText("No issues yet").first().waitFor()
    for (const title of ["Restart a stuck host", "Name backups by date"]) {
      await page.getByRole("button", { name: "New issue" }).first().click()
      const dialog = page.locator(".sp-dialog")
      await expectOne(dialog)
      await dialog.locator("input").first().fill(title)
      await dialog.getByRole("button", { name: "Make it" }).click()
      await dialog.waitFor({ state: "detached" })
      await page.getByText(title).first().waitFor()
    }
    await page.getByText(`${KEY}-1`).first().waitFor()
  })

  await step(page, "the palette opens a project's Issues from anywhere", async () => {
    // Away from the project, its pages are still found: by their name and by the project's.
    const palette = async (text: string) => {
      await page.keyboard.press("Control+k")
      const input = page.locator('[data-part="command-palette"] input')
      await input.waitFor()
      await input.fill(text)
    }
    await palette("Projects")
    await page.getByRole("option", { name: /^Projects/ }).first().click()
    await page.locator('.sp-bench__activity [aria-label="Issues"]').waitFor({ state: "detached" })
    await palette(`${PROJECT} issues`)
    const options = page.getByRole("option", { name: `Issues — ${PROJECT}` })
    await expectOne(options)
    await options.click()
    await page.locator('.sp-bench__activity [aria-label="Issues"]').waitFor()
    await page.getByText("Restart a stuck host").first().waitFor()
  })

  await step(page, "the board shows them by state, and nothing moves until it is arranged", async () => {
    // The side lists them; the activity's menu opens them as a tab, where they can be a board.
    await page.locator('.sp-bench__activity [aria-label="Issues"]').click({ button: "right" })
    await page.getByRole("menuitem", { name: "Open Issues as a tab" }).click()
    // The tab's head keeps the view options in its menu.
    await page.locator(".sp-editors").getByRole("button", { name: /actions|More/i }).first().click()
    await page.getByRole("menuitem", { name: "Show as board" }).click()
    await column(page, "Backlog").waitFor()
    await column(page, "In Progress").waitFor()
    await card(page, "Restart a stuck host").waitFor()
    await page.locator('[data-part="board"][data-arranging]').waitFor({ state: "detached" })
    await drag(page, "Restart a stuck host", "Todo")
    await page.waitForTimeout(500)
    if (await column(page, "Todo").locator("[data-card]", { hasText: "Restart a stuck host" }).count())
      throw new Error("a card moved while the board wasn't arranged")
  })

  await step(page, "arranged, a card dragged to In Progress goes there and stays after a reload", async () => {
    await page.getByRole("button", { name: "Arrange" }).click()
    await page.locator('[data-part="board"][data-arranging]').waitFor()
    await drag(page, "Restart a stuck host", "In Progress")
    await column(page, "In Progress").locator("[data-card]", { hasText: "Restart a stuck host" }).waitFor()
    await page.getByRole("button", { name: "Done", exact: true }).click()
    await page.reload()
    await column(page, "In Progress").locator("[data-card]", { hasText: "Restart a stuck host" }).waitFor({ timeout: 30_000 })
  })

  await step(page, "Alt and an arrow moves a card while arranged", async () => {
    await page.getByRole("button", { name: "Arrange" }).click()
    await card(page, "Name backups by date").focus()
    await page.keyboard.press("Alt+ArrowRight")
    await column(page, "Todo").locator("[data-card]", { hasText: "Name backups by date" }).waitFor()
    await page.getByRole("button", { name: "Done", exact: true }).click()
  })

  await step(page, "an issue's page changes its priority, takes a comment and a description", async () => {
    await card(page, "Restart a stuck host").click()
    await page.locator(".rk-issue").waitFor()
    await page.locator(".rk-issue__props").getByRole("combobox", { name: "Priority" }).click()
    await page.getByRole("option", { name: "Urgent" }).click()
    await page.locator(".rk-issue__activity", { hasText: "set the priority to Urgent" }).waitFor({ timeout: 30_000 })
    const comment = page.locator('.rk-issue__composer [contenteditable="true"]').last()
    await comment.click()
    await page.keyboard.type("Seen on the studio host too.")
    await page.locator(".rk-issue__composer").getByRole("button", { name: "Comment" }).click()
    await page.locator(".rk-issue__comment", { hasText: "Seen on the studio host too." }).waitFor()
    const desc = page.locator('.rk-issue__desc [contenteditable="true"]').first()
    await desc.waitFor({ timeout: 30_000 })
    await desc.click()
    await page.keyboard.type("It stops answering after an update.")
    await page.waitForFunction(() => !document.querySelector('.rk-issue__desc [data-status="saving"]'), null, { timeout: STEP_MS })
    // Assigned to the owner, it is among their issues.
    await page.locator(".rk-issue__props").getByRole("button", { name: "Assign" }).click()
    await page.getByRole("menuitem", { name: /ada/i }).first().click()
    await page.locator(".rk-issue__activity", { hasText: "assigned it to" }).waitFor({ timeout: 30_000 })
  })

  if (errors.length) throw new Error(`page errors: ${errors.slice(0, 5).join("; ")}`)
  await ctx.close()
}

/** The board on a phone, in the immersive shell, in light and dark: for the screenshots. */
async function phone(browser: Browser, info: Info) {
  for (const scheme of ["dark", "light"] as const) {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, colorScheme: scheme, hasTouch: true, isMobile: true })
    await hostFor(ctx, info)
    await ctx.addInitScript((theme) => localStorage.setItem("sparrow.ui.appearance", JSON.stringify({ theme })), scheme)
    const page = await ctx.newPage()
    page.setDefaultTimeout(STEP_MS)
    await step(page, `my issues on a phone (${scheme})`, async () => {
      await page.goto(info.url)
      await page.waitForTimeout(1500)
      await page.keyboard.press("Control+k")
      await page.keyboard.type("My issues")
      await page.getByRole("option", { name: /^My issues/ }).first().click()
      await page.getByText("Restart a stuck host").first().waitFor()
      if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) throw new Error("the page is wider than the phone")
    })
    await step(page, `my issues as a board on a phone (${scheme})`, async () => {
      await page.getByRole("radio", { name: "Board" }).first().click()
      const shown = page.locator('[data-part="board"] [data-card]', { hasText: "Restart a stuck host" })
      await shown.waitFor()
      // The board opens on the first column with cards, one column wide.
      await page.waitForTimeout(400)
      const box = (await shown.boundingBox())!
      if (box.x < 0 || box.x + box.width > 375) throw new Error("the board opened away from its cards")
      if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) throw new Error("the page is wider than the phone")
    })
    await ctx.close()
  }
}

let code = 0
const bin = await build(out, log)
const server = await start(bin, ["-postgres", pg], 60_000)
const off = /webdev: live documents are off: .*/.exec(server.stderr())
if (off) {
  await server.stop()
  console.log(`${off[0]}\nPut Bun 1.4.3 on the PATH (mise: PATH="$(mise where bun@1.4.3)/bin:$PATH").`)
  process.exit(1)
}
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
