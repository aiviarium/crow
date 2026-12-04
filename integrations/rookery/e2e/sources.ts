// A project's sources end to end: Crow's page in headless Chromium against Rookery's dev hub on Postgres. A git
// checkout made in web-1's files root is registered from the project's Sources, which then lists it; its page shows the
// files at a revision, the history with a revision's diff, the branches and tags, and the working copy's changes; a
// change request is opened on a branch and gets a comment, and a check set on it from a session of its own (the
// namespace of a person, as a plugin's is its id) is listed with where it stands, and moves with it; the dev hub's demo
// plugin's action is run on it, passing and failing. The same on a phone.
//
// ROOKERY_TEST_POSTGRES=postgres://… bun e2e/sources.ts [--keep] [--shots], after bun run build at the root, with
// Bun 1.4.3 on the PATH (webdev's extension host) and git on it (web-1's version control).

import { execFileSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Session } from "@aiviarium/sparrow"
import { type Browser, chromium, type Locator, type Page } from "playwright-core"
import { webDir } from "../tools/shared"
import { build, connect, hostFor, type Info, start } from "./devhub"

const pg = process.env.ROOKERY_TEST_POSTGRES
if (!pg) {
  console.log("skipped: sources need Postgres; set ROOKERY_TEST_POSTGRES (make pg-up in Rookery prints it)")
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
function checkout(root: string): string {
  const dir = join(root, `garden-${TAG}`)
  mkdirSync(join(dir, "src"), { recursive: true })
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Ada", "-c", "user.email=ada@example.test", "-c", "commit.gpgsign=false", ...args], {
      cwd: dir,
      stdio: "pipe",
      env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
    })
  git("init", "-b", "main")
  writeFileSync(join(dir, "README.md"), "# Garden\n\nPlants and their water.\n")
  writeFileSync(join(dir, "src", "water.txt"), "Water the ferns on Monday.\n")
  git("add", ".")
  git("commit", "-m", "Start the garden")
  writeFileSync(join(dir, "src", "water.txt"), "Water the ferns on Monday.\nWater the herbs on Friday.\n")
  git("commit", "-am", "Water the herbs on Fridays")
  git("tag", "v1.0")
  git("switch", "-c", "orchard")
  writeFileSync(join(dir, "src", "trees.txt"), "Plant two pear trees.\n")
  git("add", ".")
  git("commit", "-m", "Plan the orchard")
  git("switch", "main")
  // Left uncommitted: the working copy's changes.
  writeFileSync(join(dir, "README.md"), "# Garden\n\nPlants and their water, and the weather.\n")
  writeFileSync(join(dir, "src", "notes.txt"), "Frost is due on Thursday.\n")
  return dir
}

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

const sources = (s: Session, method: string, input: unknown) => s.call("rookery.sources", method, input) as Promise<never>

/** The change request opened by the steps, as the hub has it. */
async function planned(s: Session) {
  const repos = (await sources(s, "Repositories.repositories", { spaces: [] })) as { id: string; name: string }[]
  const repo = repos.find((r) => r.name === REPO)
  if (!repo) throw new Error(`the hub has no repository ${REPO}`)
  const page = (await sources(s, "Changes.changes", { repository: repo.id, categories: [], limit: 20 })) as {
    changes: { id: string; title: string }[]
  }
  const change = page.changes.find((c) => c.title === "Plan the orchard")
  if (!change) throw new Error("the hub has no change request Plan the orchard")
  return { repository: repo.id, kind: "change", change: change.id }
}

async function run(browser: Browser, info: Info) {
  const dir = checkout(info.root)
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

  await step(page, "its Sources start empty, and the checkout is registered from there", async () => {
    await page.locator('.sp-bench__activity [aria-label="Sources"]').click()
    await page.getByText("No sources yet").first().waitFor()
    // The side's head keeps the actions of the collection in its menu.
    await page.getByRole("button", { name: "Sources view options" }).click()
    await page.getByRole("menuitem", { name: "Register a repository" }).click()
    const dialog = page.locator(".sp-dialog")
    await expectOne(dialog)
    await dialog.getByLabel("Name").fill(REPO)
    // Every host is offered, by name; the checkout is on web-1.
    await dialog.getByRole("combobox", { name: /^Where it is kept/ }).click()
    await page.getByRole("option", { name: "web-1" }).click()
    await dialog.getByLabel(/^Folder/).fill(dir)
    await dialog.getByRole("button", { name: "Register it" }).click()
    await dialog.waitFor({ state: "detached" })
    await page.getByText(REPO).first().waitFor()
  })

  await step(page, "the repository opens on its files at the current branch", async () => {
    await page.getByText(REPO).first().click()
    await tab(page, "Files").waitFor()
    await page.getByText("README.md").first().waitFor()
    await page.getByRole("treeitem", { name: /^src/ }).first().click()
    await page.getByText("water.txt").first().waitFor()
    await page.getByText("water.txt").first().click()
    await page.getByText("Water the herbs on Friday.").first().waitFor()
  })

  await step(page, "its history lists the commits, and a revision shows its diff", async () => {
    await tab(page, /^(History|Commits)/).click()
    await page.getByText("Water the herbs on Fridays").first().waitFor()
    await page.getByText("Start the garden").first().waitFor()
    await page.getByText("Water the herbs on Fridays").first().click()
    await page.getByText("1 changed").waitFor()
    await page.getByText("Water the herbs on Friday.").first().waitFor()
  })

  await step(page, "the branches and the tag are listed", async () => {
    // The revision opened beside the repository.
    await page.locator(".sp-editors").getByText(REPO).first().click()
    await tab(page, /^Branches/).click()
    await page.getByText("orchard").first().waitFor()
    await page.getByText("v1.0").first().waitFor()
  })

  await step(page, "the working copy's changes are grouped, and one shows its diff", async () => {
    await tab(page, /^(Changes|Pending changes)/).click()
    await page.getByText("notes.txt").first().waitFor()
    await page.getByText("README.md").first().click()
    await page.getByText("and the weather.").first().waitFor()
  })

  await step(page, "a change request on a branch is opened, and takes a comment", async () => {
    await tab(page, /^(Requests|Change requests)/).click()
    await page.getByRole("button", { name: "New", exact: true }).click()
    const dialog = page.locator(".sp-dialog")
    await expectOne(dialog)
    await dialog.getByLabel("Title").fill("Plan the orchard")
    await dialog.getByRole("combobox", { name: "From" }).click()
    await page.getByRole("option", { name: "orchard" }).click()
    await dialog.getByRole("button", { name: /^(Open it|Make it|Create)/ }).click()
    await dialog.waitFor({ state: "detached" })
    await page.getByText("Plan the orchard").first().click()
    // Its changes are the branch's: what main lacks.
    await page.getByText("Plant two pear trees.").first().waitFor()
    await page.getByPlaceholder("Leave a comment").fill("The pears need a sunny corner.")
    await page.getByRole("button", { name: "Comment", exact: true }).click()
    await page.locator(".rk-src-comment", { hasText: "The pears need a sunny corner." }).waitFor()
  })

  // The owner's own session posts what a plugin would: a status in her namespace (user.ada), which the page draws as
  // it draws a plugin's, and which it follows as it moves.
  const ada = await connect(info, info.owner, "sources e2e (owner)")
  try {
    const target = await planned(ada)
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
    await page.getByRole("button", { name: "Change request actions" }).click()
    // The action's group is a submenu of the menu.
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
    await step(page, `the repository on a phone (${scheme})`, async () => {
      await page.goto(info.url)
      await page.waitForTimeout(1500)
      await palette(page, `${PROJECT} sources`)
      await page.getByRole("option", { name: `Sources — ${PROJECT}` }).first().click()
      await page.getByText(REPO).first().click()
      await page.getByText("README.md").first().waitFor()
      await overflows(page)
    })
    await step(page, `a revision's diff fits a phone (${scheme})`, async () => {
      await tab(page, /^(History|Commits)/).click()
      await page.getByText("Water the herbs on Fridays").first().click()
      await page.getByText("Water the herbs on Friday.").first().waitFor()
      await overflows(page)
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
