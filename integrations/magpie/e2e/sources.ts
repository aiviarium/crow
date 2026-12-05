// A project's sources end to end: Crow's page in headless Chromium against Magpie's dev host on Postgres, a hub without
// version control (Rookery's hosts hold that). A repository registered from a session of the owner's is listed in the
// project's Sources, whose page says its provider can't be reached; a change request opened on it from that session
// opens from the notification that links to it and takes a comment, a check set on it from the
// session (the namespace of a person, as a plugin's is its id) is listed with where it stands and moves with it, and
// the dev host's demo plugin's action is run on it, passing and failing. The change request on a phone.
//
// MAGPIE_TEST_POSTGRES=postgres://… bun e2e/sources.ts [--keep] [--shots], after bun run build at the root.

import { mkdirSync } from "node:fs"
import { join } from "node:path"
import type { Session } from "@aiviarium/sparrow"
import { type Browser, chromium, type Locator, type Page } from "playwright-core"
import { webDir } from "../tools/shared"
import { build, connect, hostFor, type Info, postgres, start } from "./devhub"

const pg = postgres()
if (!pg) {
  console.log("skipped: sources need Postgres; set MAGPIE_TEST_POSTGRES (make pg-up in Magpie prints it)")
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
// The database outlives a run: names of their own each time.
const TAG = String(Date.now() % 100000).padStart(5, "0")
const PROJECT = `Studio ${TAG}`
const REPO = `Garden ${TAG}`

async function step(page: Page, name: string, f: () => Promise<void>) {
  const t = Date.now()
  n++
  try {
    await f()
    if (shots) await page.screenshot({ path: join(out, `sources-${n}.png`) })
    log(`ok   ${name} (${since(t)})`)
  } catch (e) {
    const file = join(out, `sources-${name.replace(/\W+/g, "-")}.png`)
    await page.screenshot({ path: file }).catch(() => {})
    log(`     screenshot: ${file}`)
    log(`FAIL ${name} (${since(t)}): ${e}`)
    throw e
  }
}

/** One of these, however many places show what draws it. */
async function expectOne(l: Locator) {
  await l.first().waitFor()
  const count = await l.count()
  if (count !== 1) throw new Error(`${count} of ${l} are drawn`)
}

/** A git checkout in the host's files root: two commits on main, a tag, a branch with one more, and a change not yet committed. */

const tab = (page: Page, name: string | RegExp) => page.getByRole("tab", { name })

async function palette(page: Page, text: string) {
  await page.keyboard.press("Control+k")
  const input = page.locator('[data-part="command-palette"] input')
  await input.waitFor()
  await input.fill(text)
}

async function overflows(page: Page) {
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) throw new Error("the page is wider than the screen")
}

const sources = (s: Session, method: string, input: unknown) => s.call("magpie.sources", method, input) as Promise<never>

/** Registers the repository in the project and opens the change request on it, as a client of the hub's would. */
async function seed(s: Session) {
  const spaces = (await s.call("magpie.spaces", "Spaces.list", null)) as { id: string; name: string }[]
  const space = spaces.find((x) => x.name === PROJECT)
  if (!space) throw new Error(`the hub has no project ${PROJECT}`)
  // No provider answers for it: Magpie keeps the facet's name and never calls it.
  const repo = (await sources(s, "Repositories.register", {
    name: REPO,
    space: space.id,
    provider: "host.0123456789abcdef0123456789abcdef.vcs",
    locator: "/srv/orchard",
  })) as { id: string }
  const change = (await sources(s, "Changes.createChange", {
    repository: repo.id,
    title: "Plan the orchard",
    description: "Plant two pear trees.",
    source: "orchard",
    target: "main",
    reviewers: [],
    draft: false,
  })) as { id: string }
  // The page opens it from a notification that links to it, as Magpie tells a reviewer: the repository's own page
  // needs its provider, which a hub without Rookery lacks.
  await s.call("magpie.notify", "Notify.send", {
    to: "user:ada",
    kind: "review",
    title: `Review ${REPO}`,
    body: "Plan the orchard",
    link: `change://${change.id.replace(/-/g, "")}`,
    data: {},
    actions: [],
  })
  return { repository: repo.id, kind: "change", change: change.id }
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

  await step(page, "a project is made from the palette", async () => {
    await page.locator('.sp-bench__activity [aria-label="Documents"]').waitFor()
    await palette(page, "Projects")
    await page.getByRole("option", { name: /^Projects/ }).first().click()
    await page.getByRole("button", { name: "New project" }).first().click()
    const dialog = page.locator(".sp-dialog")
    await expectOne(dialog)
    await dialog.locator("input").first().fill(PROJECT)
    await dialog.getByRole("button", { name: "Make it" }).click()
    await dialog.waitFor({ state: "detached" })
  })

  const ada = await connect(info, info.owner, "sources e2e (owner)")
  try {
    const target = await seed(ada)

    await step(page, "the project's Sources list the repository, and say when its provider can't be reached", async () => {
      // Registered from a session, the repository is read with the project's sources when the page opens them.
      await page.reload()
      await page.locator('.sp-bench__activity [aria-label="Sources"]').click()
      await page.getByText(REPO).first().click()
      await page.getByText("The repository's provider can't be reached").first().waitFor()
    })

    await step(page, "the change request opens from the notification that links to it", async () => {
      await palette(page, "Inbox")
      await page.getByRole("option", { name: /^Inbox/ }).first().click()
      await page.getByText(`Review ${REPO}`).first().click()
      await page.getByRole("button", { name: "Open the change request" }).last().click()
      await page.getByText("Plant two pear trees.").first().waitFor()
    })

    await step(page, "the change request takes a comment", async () => {
      await page.getByPlaceholder("Leave a comment").fill("The pears need a sunny corner.")
      await page.getByRole("button", { name: "Comment", exact: true }).click()
      await page.locator(".rk-src-comment", { hasText: "The pears need a sunny corner." }).waitFor()
    })

    // The owner's own session posts what a plugin would: a status in her namespace (user.ada), which the page draws as
    // it draws a plugin's, and which it follows as it moves.
    const post = (state: string, summary: string, log?: string) =>
      sources(ada, "Statuses.postStatus", { target, name: "watering", state, summary, ...(log ? { log } : {}) })
    const check = () => page.getByText("user.ada/watering").first()

    await step(page, "a check set from a session is listed on the change request, with where it stands", async () => {
      await post("pending", "Waiting for the can")
      await check().waitFor()
      await page.getByText("Waiting for the can").first().waitFor()
      await page.getByText("Pending", { exact: true }).first().waitFor()
    })

    await step(page, "the check moves to the state it is set to, and shows its output", async () => {
      await post("failure", "The ferns are dry", "Ferns: dry\nHerbs: dry\n")
      await page.getByText("The ferns are dry").first().waitFor()
      await page.getByText("Failed", { exact: true }).first().waitFor()
      await check().click()
      await page.getByText("Herbs: dry").first().waitFor()
      await page.keyboard.press("Escape")
      await post("success", "Everything is watered")
      await page.getByText("Passed", { exact: true }).first().waitFor()
      await page.getByText("Everything is watered").first().waitFor()
    })
  } finally {
    await ada.close()
  }

  // The dev hub's demo plugin offers an action on change requests and answers its runs: passing or failing as the
  // form asks, with the note as its output.
  const runDemo = async (outcome: "pass" | "fail", note: string) => {
    // The plugin's actions are a submenu of the change request's menu.
    await page.getByRole("button", { name: "Change request actions" }).click()
    await page.getByRole("menuitem", { name: "Demo" }).click()
    await page.getByRole("menuitem", { name: "Run the demo check" }).click()
    const dialog = page.locator(".sp-dialog")
    await expectOne(dialog)
    if (outcome === "fail") {
      await dialog.getByRole("combobox", { name: "Outcome" }).click()
      await page.getByRole("option", { name: "fail" }).click()
    }
    await dialog.getByLabel("Note").fill(note)
    await dialog.getByRole("button", { name: "Run the demo check" }).click()
    await dialog.waitFor({ state: "detached" })
  }

  await step(page, "the demo's action is run from the change request, and the run finishes as done", async () => {
    await runDemo("pass", "all green")
    await page.getByText("The demo check passed: all green").first().waitFor()
    await page.getByText("Done", { exact: true }).first().waitFor()
  })

  await step(page, "a run that fails finishes as failed, with what the plugin said", async () => {
    await runDemo("fail", "a red light")
    await page.getByText("The demo check failed: a red light").first().waitFor()
    await page.getByText("Failed", { exact: true }).first().waitFor()
  })

  if (errors.length) throw new Error(`page errors: ${errors.slice(0, 5).join("; ")}`)
  await ctx.close()
}

/** The same on a phone, in the immersive shell, in light and dark: for the screenshots. */
async function phone(browser: Browser, info: Info) {
  for (const scheme of ["dark", "light"] as const) {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, colorScheme: scheme, hasTouch: true, isMobile: true })
    await hostFor(ctx, info)
    await ctx.addInitScript((theme) => localStorage.setItem("sparrow.ui.appearance", JSON.stringify({ theme })), scheme)
    const page = await ctx.newPage()
    page.setDefaultTimeout(STEP_MS)
    await step(page, `a change request on a phone (${scheme})`, async () => {
      await page.goto(info.url)
      await page.getByText("Inbox", { exact: true }).first().click()
      await page.getByText(`Review ${REPO}`).first().click()
      await page.getByRole("button", { name: "Open the change request" }).last().click()
      await page.getByText("Plant two pear trees.").first().waitFor()
      await overflows(page)
    })
    await ctx.close()
  }
}

let code = 0
const bin = await build(out, log)
const server = await start(bin, pg)
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined })
try {
  await run(browser, server.info)
  await phone(browser, server.info)
  log(`\nall ${n} steps passed in ${since(t0)}`)
} catch (e) {
  code = 1
  log(`\n${e}`)
  log(`\ndevhub's log:\n${server.stderr().slice(-3000)}`)
} finally {
  await browser.close()
  if (!process.argv.includes("--keep")) await server.stop()
}
process.exit(code)
