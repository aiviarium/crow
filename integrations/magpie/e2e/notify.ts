// Notifications end to end: Crow's page in headless Chromium against Magpie's dev host, as the owner. A session of the
// test's own sends the owner notifications through magpie.notify; the page shows each as a toast and counts the unread
// on the inbox's icon, a notification's page answers it, and the inbox marks them all read.
//
// MAGPIE_TEST_POSTGRES=postgres://… bun e2e/notify.ts [--keep] [--shots], after bun run build at the root.

import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { connectWebSocket, Session } from "@aiviarium/sparrow"
import { type Browser, chromium, type Page } from "playwright-core"
import { webDir } from "../tools/shared"
import { build, hostFor, type Info, postgres, start } from "./devhub"

const out = join(webDir, "e2e", "out")
mkdirSync(out, { recursive: true })
const STEP_MS = 20_000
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
    if (shots) await page.screenshot({ path: join(out, `notify-${n}.png`) })
    log(`ok   ${name} (${since(t)})`)
  } catch (e) {
    const file = join(out, `notify-${name.replace(/\W+/g, "-")}.png`)
    await page.screenshot({ path: file }).catch(() => {})
    log(`FAIL ${name} (${since(t)}): ${e}\n     screenshot: ${file}`)
    throw e
  }
}

/** Sends the owner (user:ada) a notification, as a plugin or another person would. */
async function send(s: Session, n: { kind: string; title: string; body?: string; link?: string; actions?: { id: string; label: string }[] }) {
  await s.call("magpie.notify", "Notify.send", { to: "user:ada", data: {}, actions: [], ...n })
}

const inbox = (page: Page) => page.locator('.sp-bench__activity [aria-label="Inbox"]')
const badge = (page: Page) => inbox(page).locator(".sp-bench__act-badge")

async function run(browser: Browser, info: Info, s: Session) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } })
  await hostFor(ctx, info)
  await ctx.addInitScript(() => localStorage.setItem("sparrow.ui.mode", "console"))
  const page = await ctx.newPage()
  page.setDefaultTimeout(STEP_MS)
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  if (process.env.E2E_LOG) page.on("console", (m) => log(`page ${m.type()}: ${m.text().slice(0, 400)}`))

  await step(page, "the inbox is a view, with nothing unread", async () => {
    await page.goto(info.url)
    await inbox(page).waitFor()
    if (await badge(page).count()) throw new Error("a badge on an empty inbox")
  })

  await step(page, "a new notification is a toast, and the inbox counts it", async () => {
    await send(s, { kind: "notes.mention", title: "Grace mentioned you", body: "in Launch notes" })
    await page.locator('[data-part="toast"]', { hasText: "Grace mentioned you" }).first().waitFor()
    await badge(page).filter({ hasText: "1" }).waitFor()
  })

  await step(page, "one that asks something is answered from its page", async () => {
    await send(s, {
      kind: "deploys.approval",
      title: "Approve the rollout to web-1?",
      body: "rookeryd 0.32.0, from Grace",
      actions: [
        { id: "approve", label: "Approve" },
        { id: "decline", label: "Decline" },
      ],
    })
    await badge(page).filter({ hasText: "2" }).waitFor()
    // The inbox leads the views, so its side bar may show already; picking it then would hide it.
    if ((await inbox(page).getAttribute("aria-pressed")) !== "true") await inbox(page).click()
    await page.locator(".sp-bench__side .sp-side__label", { hasText: "Approve the rollout to web-1?" }).first().click()
    const answers = page.locator('.sp-egroup[data-focused] [aria-label="Answers"]')
    await answers.getByRole("button", { name: "Approve" }).click()
    await page.locator(".sp-egroup[data-focused]").getByText("Answered: Approve").waitFor()
    // Opening it read it.
    await badge(page).filter({ hasText: "1" }).waitFor()
  })

  await step(page, "mark all read empties the count", async () => {
    await page.locator(".sp-bench__side").getByRole("button", { name: "Mark all read" }).first().click()
    await badge(page).waitFor({ state: "detached" })
  })

  await step(page, "Settings lists the kinds to mute", async () => {
    await page.locator('.sp-bench__activity [aria-label="Settings"]').click()
    await page.locator(".sp-settings-win").getByText("Notifications", { exact: true }).first().click()
    const win = page.locator(".sp-settings-win")
    await win.getByText("Deploys · approval").waitFor()
    await win.getByText("Notes · mention").waitFor()
    await page.keyboard.press("Escape")
  })

  if (errors.length) throw new Error(`errors in the page:\n${errors.join("\n")}`)
  await ctx.close()
}

/** The inbox on a phone, in dark and light: for the screenshots. */
async function phone(browser: Browser, info: Info) {
  for (const scheme of ["dark", "light"] as const) {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, colorScheme: scheme, hasTouch: true, isMobile: true })
    await hostFor(ctx, info)
    await ctx.addInitScript((theme) => localStorage.setItem("sparrow.ui.appearance", JSON.stringify({ theme })), scheme)
    const page = await ctx.newPage()
    page.setDefaultTimeout(STEP_MS)
    await step(page, `the inbox on a phone (${scheme})`, async () => {
      await page.goto(info.url)
      await page.waitForTimeout(1500)
      await page.keyboard.press("Control+k")
      await page.keyboard.type("Inbox")
      await page.getByRole("option", { name: /Inbox/ }).first().click()
      await page.getByText("Approve the rollout to web-1?").first().waitFor()
      // The sheet's entrance, before the screenshot.
      await page.waitForTimeout(400)
    })
    await ctx.close()
  }
}

let code = 0
const bin = await build(out, log)
const pg = postgres()
if (!pg) {
  console.log("skipped: notifications need Magpie, on Postgres; set MAGPIE_TEST_POSTGRES (make pg-up in Magpie prints it)")
  process.exit(0)
}
const server = await start(bin, pg)
// As the page does: the owner's token buys a ticket at the hub's connect endpoint, and the session signs in with it.
const origin = server.info.url.replace(/\/$/, "")
const res = await fetch(`${origin}/sparrow/connect`, {
  method: "POST",
  headers: { Authorization: `Bearer ${server.info.owner}`, "Content-Type": "application/json" },
  body: JSON.stringify({ client: { name: "notify e2e", hostApi: "1" } }),
})
if (!res.ok) throw new Error(`the hub's connect endpoint said ${res.status}: ${await res.text()}`)
const { ticket } = (await res.json()) as { ticket: string }
const session = await Session.connect(await connectWebSocket(`${origin.replace(/^http/, "ws")}/sparrow/ws`), {
  auth: { scheme: "bearer", credentials: ticket },
})
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined })
try {
  await run(browser, server.info, session)
  await phone(browser, server.info)
  log(`\nall ${n} steps passed in ${since(t0)}`)
} catch (e) {
  code = 1
  log(`\n${e}`)
  log(`\ndevhub's log:\n${server.stderr().slice(-3000)}`)
} finally {
  await browser.close()
  await session.close().catch(() => {})
  if (!process.argv.includes("--keep")) await server.stop()
}
process.exit(code)
