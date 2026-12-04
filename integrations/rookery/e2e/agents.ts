// A machine's agents end to end: Crow's page in headless Chromium against Rookery's dev hub (cmd/webdev) with the Parrot
// plugin loaded (-plugin) and Parrot's own service running on web-1 as a feature's service (-service, with its fake
// agent signed out). On web-1's Agents page: Claude Code is added and the profile applied, with the apply's progress;
// the fake agent, which the service finds on the host, is signed in with the fake flow (a code to enter, then a code to
// paste back), and a session is started on it from the page and runs in the chat. The same pages on a phone.
//
// bun e2e/agents.ts [--keep] [--shots], after bun run build at the root, with Bun 1.4.3 on the PATH (webdev's plugin
// sandbox).

import { mkdirSync } from "node:fs"
import { join } from "node:path"
import type { Session } from "@aiviarium/sparrow"
import { type Browser, chromium, type Page } from "playwright-core"
import { webDir } from "../tools/shared"
import { build, connect, hostFor, type Info, repo, start } from "./devhub"

const out = join(webDir, "e2e", "out")
mkdirSync(out, { recursive: true })
const STEP_MS = 20_000
/** A made-up key. */
const KEY = "sk-test-0000-not-a-real-key"
const shots = process.argv.includes("--shots")
const log = (s: string) => console.log(s)
const t0 = Date.now()
const since = (t: number) => `${((Date.now() - t) / 1000).toFixed(1)} s`
let n = 0

async function step(page: Page, name: string, f: () => Promise<void>) {
  const t = Date.now()
  n++
  try {
    await f()
    if (shots) await page.screenshot({ path: join(out, `agents-${n}-${name.replace(/\W+/g, "-").slice(0, 40)}.png`) })
    log(`ok   ${name} (${since(t)})`)
  } catch (e) {
    const file = join(out, `agents-${name.replace(/\W+/g, "-").slice(0, 60)}.png`)
    await page.screenshot({ path: file }).catch(() => {})
    log(`     screenshot: ${file}`)
    log(`FAIL ${name} (${since(t)}): ${e}`)
    throw e
  }
}

async function palette(page: Page, text: string) {
  await page.keyboard.press("Control+k")
  const input = page.locator('[data-part="command-palette"] input')
  await input.waitFor()
  await input.fill(text)
}

async function overflows(page: Page) {
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) throw new Error("the page is wider than the screen")
}

/** Waits until an element has stopped moving (a sheet sliding in), so a screenshot shows it where it rests. */
async function settled(page: Page, selector: string) {
  await page.waitForFunction(
    (sel) => {
      const el = document.querySelector(sel)
      if (!el) return false
      const w = window as unknown as { __rect?: string; __still?: number }
      const r = JSON.stringify(el.getBoundingClientRect())
      w.__still = r === w.__rect ? (w.__still ?? 0) + 1 : 0
      w.__rect = r
      return w.__still >= 5
    },
    selector,
    { polling: "raf" },
  )
}

/** Closes an open menu and waits until no item of it is left. */
async function closeMenu(page: Page) {
  await page.keyboard.press("Escape")
  await page.waitForFunction(() => !document.querySelector("[role=menuitem]"))
}

/** The agents table's row for an agent, by its name. */
const row = (page: Page, name: string) => page.locator("tr", { has: page.getByText(name, { exact: false }) }).first()

/** web-1 starts as a managed host, which takes no features: the setup makes it a workstation, as its owner would. */
async function makeWorkstation(s: Session, hostHex: string) {
  const hosts = (await s.call("rookery.hosts", "Hosts.list", { types: [], states: [], labels: {}, limit: 50 })) as {
    hosts: { id: string; name: string }[]
  }
  const web = hosts.hosts.find((h) => h.name === "web-1")
  if (!web || web.id.replace(/-/g, "") !== hostHex) throw new Error("the hub has no host web-1")
  const cur = (await s.call("rookery.profiles", "Profiles.get", web.id)) as { revision: number; settings: unknown }
  await s.call("rookery.profiles", "Profiles.put", {
    host: web.id,
    base: cur.revision,
    profile: { type: "workstation", features: [], settings: cur.settings },
  })
}

async function run(browser: Browser, info: Info) {
  const owner = await connect(info, info.owner, "agents e2e (owner)")
  try {
    await makeWorkstation(owner, info.host)
  } finally {
    await owner.close()
  }
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } })
  await hostFor(ctx, info)
  await ctx.addInitScript(() => localStorage.setItem("sparrow.ui.mode", "console"))
  const page = await ctx.newPage()
  page.setDefaultTimeout(STEP_MS)
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  if (process.env.E2E_LOG) page.on("console", (m) => log(`page ${m.type()}: ${m.text().slice(0, 400)}`))
  await page.goto(info.url)

  await step(page, "web-1's Agents page lists what Parrot's service finds there, and offers more to add", async () => {
    await page.locator('.sp-bench__activity [aria-label="Mesh"]').waitFor()
    await palette(page, "web-1")
    await page.getByRole("option", { name: /^Agents — web-1/ }).first().click()
    await row(page, "Fake agent").getByText("Signed out", { exact: true }).waitFor()
    await page.getByRole("button", { name: "Add an agent" }).click()
    await page.getByRole("menuitem").first().waitFor()
    const offered = await page.getByRole("menuitem").allTextContents()
    if (offered.map((t) => t.trim()).join(",") !== "Claude Code,Codex,opencode,Pi,Gemini CLI") throw new Error(`offered: ${offered}`)
    await closeMenu(page)
  })

  await step(page, "Claude Code is added: the profile is saved and applied, with the apply's progress", async () => {
    await page.getByRole("button", { name: "Add an agent" }).click()
    await page.getByRole("menuitem", { name: "Claude Code" }).click()
    const dialog = page.locator(".sp-dialog")
    await dialog.getByText("Revision 3 is applied").waitFor()
    await dialog.locator(".sp-dialog__foot").getByRole("button", { name: "Close" }).click()
    await dialog.waitFor({ state: "detached" })
    // The profile holds it, and the menu no longer offers it.
    await row(page, "Claude Code").waitFor()
    await page.getByRole("button", { name: "Add an agent" }).click()
    await page.getByRole("menuitem").first().waitFor()
    const offered = await page.getByRole("menuitem").allTextContents()
    if (offered.some((t) => t.trim() === "Claude Code")) throw new Error(`still offered: ${offered}`)
    await closeMenu(page)
  })

  await step(page, "an API key is set: the hub seals it, the apply follows, and the dialog shows it as set, never its value", async () => {
    await page.getByRole("button", { name: "API keys" }).click()
    const dialog = page.locator(".sp-dialog")
    const anthropic = dialog.getByRole("group", { name: "Anthropic API key" })
    await anthropic.getByText("Not set", { exact: true }).waitFor()
    await anthropic.getByRole("button", { name: "Set", exact: true }).click()
    await dialog.getByLabel("New Anthropic API key").fill(KEY)
    if (shots) await page.screenshot({ path: join(out, "agents-api-keys-dialog.png") })
    await dialog.getByRole("button", { name: "Save and apply" }).click()
    await dialog.getByText("Revision 4 is applied").waitFor()
    await dialog.locator(".sp-dialog__foot").getByRole("button", { name: "Close" }).click()
    await dialog.waitFor({ state: "detached" })
    // Read back from the hub: it has a value, and the page holds nothing of it.
    await page.getByRole("button", { name: "API keys" }).click()
    await dialog.getByRole("group", { name: "Anthropic API key" }).getByText("Set", { exact: true }).waitFor()
    await dialog.getByRole("group", { name: "OpenAI API key" }).getByText("Not set", { exact: true }).waitFor()
    if ((await page.content()).includes(KEY)) throw new Error("the page holds the key")
    await dialog.getByRole("button", { name: "Cancel" }).click()
    await dialog.waitFor({ state: "detached" })
  })

  await step(page, "the fake agent signs in: a code to enter, a code to paste back, then it is ready", async () => {
    await row(page, "Fake agent").getByRole("button", { name: "Sign in" }).click()
    const dialog = page.locator(".sp-dialog")
    await dialog.getByText("FAKE-1234").waitFor()
    const href = await dialog.getByRole("link", { name: /Open the sign-in page/ }).getAttribute("href")
    if (href !== "https://example.com/fake-agent/sign-in") throw new Error(`the page to open is ${href}`)
    await dialog.getByRole("button", { name: "Copy" }).waitFor()
    if (shots) await page.screenshot({ path: join(out, "agents-sign-in-dialog.png") })
    // A wrong code fails the sign-in and says so; the dialog shows why and nothing of the code.
    await dialog.getByLabel("Code the page shows").fill("fake-code")
    await dialog.getByRole("button", { name: "Continue" }).click()
    await dialog.getByText("Signed in to Fake agent").waitFor()
    await dialog.locator(".sp-dialog__foot").getByRole("button", { name: "Close" }).click()
    await dialog.waitFor({ state: "detached" })
    await row(page, "Fake agent").getByText("Ready", { exact: true }).waitFor()
  })

  await step(page, "a session is started on the ready agent from the page, and runs in the chat", async () => {
    await row(page, "Fake agent").getByRole("button", { name: "Start a session" }).click()
    const dialog = page.locator(".sp-dialog")
    await dialog.getByText("New session").first().waitFor()
    await dialog.getByLabel(/^Folder/).fill(info.root)
    await dialog.getByLabel("First message").fill("[[text:Hello from the fake agent]]")
    await dialog.getByRole("button", { name: "Start", exact: true }).waitFor()
    if (await dialog.getByRole("button", { name: "Start", exact: true }).isDisabled()) throw new Error("Start stays disabled with a folder and a ready agent")
    await settled(page, ".sp-dialog")
    if (shots) await page.screenshot({ path: join(out, "agents-start-dialog.png") })
    await dialog.getByRole("button", { name: "Start", exact: true }).click()
    await dialog.waitFor({ state: "detached" })
    await page.locator(".pa-chat").getByText("Hello from the fake agent").first().waitFor()
  })

  await step(page, "Agents lists the session, as it lists every session", async () => {
    await page.getByRole("tab", { name: "Agents" }).click()
    await page.getByText("Hello from the fake agent").first().waitFor({ state: "visible" })
    await page.getByRole("tab", { name: /Hello from the fake/ }).waitFor()
  })

  if (errors.length) throw new Error(`the page raised errors:\n${errors.join("\n")}`)
  await ctx.close()
}

/** The same pages on a phone, in light and dark: for the screenshots and to see they fit. */
async function phone(browser: Browser, info: Info) {
  for (const scheme of ["dark", "light"] as const) {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, colorScheme: scheme, hasTouch: true, isMobile: true })
    await hostFor(ctx, info)
    await ctx.addInitScript((theme) => localStorage.setItem("sparrow.ui.appearance", JSON.stringify({ theme })), scheme)
    const page = await ctx.newPage()
    page.setDefaultTimeout(STEP_MS)
    const shot = (name: string) => page.screenshot({ path: join(out, `agents-phone-${name}-${scheme}.png`) })
    await step(page, `the Agents page on a phone (${scheme})`, async () => {
      await page.goto(info.url)
      await page.waitForTimeout(1500)
      await palette(page, "web-1")
      await page.getByRole("option", { name: /^Agents — web-1/ }).first().click()
      await page.getByText("Claude Code").first().waitFor()
      await overflows(page)
      await shot("agents")
    })
    await step(page, `the sign-in dialog fits a phone (${scheme})`, async () => {
      // Signed out again, to sign in as a person would.
      await page.getByRole("button", { name: "Fake agent actions" }).click()
      await page.getByRole("menuitem", { name: "Sign out" }).click()
      await page.locator(".sp-confirm, .sp-dialog").getByRole("button", { name: "Sign out" }).click()
      await page.getByRole("button", { name: "Sign in" }).click()
      const dialog = page.locator(".sp-dialog")
      await dialog.getByText("FAKE-1234").waitFor()
      // The sign-out's toast covers the sheet's footer on a phone until it goes; the shot is taken without it.
      const toast = page.locator(".sp-toast", { hasText: "Fake agent is signed out" })
      await toast.waitFor({ state: "detached" })
      await overflows(page)
      await settled(page, ".sp-dialog")
      await shot("sign-in")
      await dialog.getByLabel("Code the page shows").fill("fake-code")
      await dialog.getByRole("button", { name: "Continue" }).click()
      await dialog.getByText("Signed in to Fake agent").waitFor()
      await dialog.locator(".sp-dialog__foot").getByRole("button", { name: "Close" }).click()
      await dialog.waitFor({ state: "detached" })
    })
    await step(page, `the API keys dialog fits a phone (${scheme})`, async () => {
      await page.getByRole("button", { name: "API keys" }).click()
      const dialog = page.locator(".sp-dialog")
      await dialog.getByRole("group", { name: "OpenAI API key" }).getByRole("button", { name: "Set", exact: true }).click()
      await dialog.getByLabel("New OpenAI API key").waitFor()
      await overflows(page)
      await settled(page, ".sp-dialog")
      await shot("api-keys")
      await dialog.getByRole("button", { name: "Cancel" }).last().click()
      await dialog.waitFor({ state: "detached" })
    })
    await step(page, `the start dialog fits a phone (${scheme})`, async () => {
      await page.getByRole("button", { name: "Start a session" }).click()
      const dialog = page.locator(".sp-dialog")
      await dialog.getByLabel("First message").waitFor()
      await overflows(page)
      await settled(page, ".sp-dialog")
      await shot("start")
      await dialog.getByRole("button", { name: "Cancel" }).click()
      await dialog.waitFor({ state: "detached" })
    })
    await ctx.close()
  }
}

let code = 0
const bin = await build(out, log)
const plugin = join(repo, "deps", "parrot", "rookery-plugin")
const cli = join(repo, "deps", "parrot", "packages", "parrot-service", "src", "cli.ts")
const server = await start(
  bin,
  ["-plugin", plugin, "-service", `${process.execPath} ${cli} serve --stdio --memory --fake --fake-sign-in`, "-service-facets", "parrot"],
  60_000,
)
const off = /webdev: .*(Bun|bun).*/.exec(server.stderr())
if (off) log(off[0])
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
