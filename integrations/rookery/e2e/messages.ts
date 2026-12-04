// Messages end to end: Crow's page in headless Chromium against Rookery's dev hub on Postgres, which keeps the
// conversations. The page is the owner (user:ada), in a conversation with herself: she writes, sees a message posted by
// another session live, reacts, answers in a thread with a mention, and a mention's notification opens the message in
// its thread. Then the dev hub's member (user:mo) writes to her from a session of his own and mentions her: she sees the
// unread badge and the hub's own notification, and Mark as read clears the badge. A phone shows the conversation and
// its thread.
//
// ROOKERY_TEST_POSTGRES=postgres://… bun e2e/messages.ts [--keep] [--shots], after bun run build at the root.

import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { connectWebSocket, Session } from "@aiviarium/sparrow"
import { type Browser, chromium, type Locator, type Page } from "playwright-core"
import { webDir } from "../tools/shared"
import { build, hostFor, type Info, start } from "./devhub"

const pg = process.env.ROOKERY_TEST_POSTGRES
if (!pg) {
  console.log("skipped: messages need Postgres; set ROOKERY_TEST_POSTGRES (make pg-up in Rookery prints it)")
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

async function step(page: Page, name: string, f: () => Promise<void>) {
  const t = Date.now()
  n++
  try {
    await f()
    if (shots) await page.screenshot({ path: join(out, `messages-${n}.png`) })
    log(`ok   ${name} (${since(t)})`)
  } catch (e) {
    const file = join(out, `messages-${name.replace(/\W+/g, "-")}.png`)
    await page.screenshot({ path: file }).catch(() => {})
    log(`FAIL ${name} (${since(t)}): ${e}\n     screenshot: ${file}`)
    throw e
  }
}

/** A session of a person's own, as the page signs in: the token buys a ticket at the hub's connect endpoint. */
async function connect(info: Info, token: string, name: string) {
  const origin = info.url.replace(/\/$/, "")
  const res = await fetch(`${origin}/sparrow/connect`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ client: { name, hostApi: "1" } }),
  })
  if (!res.ok) throw new Error(`the hub's connect endpoint said ${res.status}: ${await res.text()}`)
  const { ticket } = (await res.json()) as { ticket: string }
  return Session.connect(await connectWebSocket(`${origin.replace(/^http/, "ws")}/sparrow/ws`), {
    auth: { scheme: "bearer", credentials: ticket },
  })
}

interface Msg {
  id: string
  uri: string
  conversation: string
}
interface Notice {
  id: string
  kind: string
  title: string
  link?: string
  read?: boolean
}

const messages = (s: Session, method: string, input: unknown) => s.call("rookery.messages", method, input) as Promise<never>
const post = (s: Session, conversation: string, body: string, thread?: string) =>
  messages(s, "Messages.post", { conversation, body, attachments: [], ...(thread ? { thread } : {}) }) as Promise<Msg>

const activity = (page: Page) => page.locator('.sp-bench__activity [aria-label="Messages"]')
const unreadBadge = (page: Page) => activity(page).locator(".sp-bench__act-badge")
const message = (page: Page, text: string) => page.locator("[data-message]", { hasText: text })
/** The open thread: the panel that holds the last composer on the page. */
const threadPanel = (page: Page) => composer(page).last().locator('xpath=ancestor::*[.//*[@role="log"]][1]')
const composer = (page: Page) => page.locator('[role="textbox"][aria-label="Message"]')

/** Types into a composer and sends with Enter. */
async function write(box: Locator, text: string) {
  await box.click()
  await box.pressSequentially(text)
  await box.press("Enter")
}

/** Opens the command palette with some text typed. */
async function palette(page: Page, text: string) {
  await page.keyboard.press("Control+k")
  const input = page.locator('[data-part="command-palette"] input')
  await input.waitFor()
  await input.fill(text)
}

async function run(browser: Browser, info: Info, ada: Session) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } })
  await hostFor(ctx, info)
  await ctx.addInitScript(() => localStorage.setItem("sparrow.ui.mode", "console"))
  const page = await ctx.newPage()
  page.setDefaultTimeout(STEP_MS)
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  if (process.env.E2E_LOG) page.on("console", (m) => log(`page ${m.type()}: ${m.text().slice(0, 400)}`))

  // The owner starts in a conversation with herself; the notification of her own mention is sent as Rookery would
  // make it, and the member's part comes at the end, through a session of his own.
  const dm = ((await messages(ada, "Conversations.open", { members: [] })) as { id: string }).id
  const hex = (id: string) => id.replaceAll("-", "")
  let first!: Msg
  let reply!: Msg

  await step(page, "the Messages place lists the conversation with oneself", async () => {
    first = await post(ada, dm, "Launch notes are ready for a look")
    await page.goto(info.url)
    await activity(page).click()
    await page.locator(".sp-bench__side .sp-side__item", { hasText: "(you)" }).first().click()
    await message(page, "Launch notes are ready for a look").waitFor()
    if (await unreadBadge(page).count()) throw new Error("a badge for one's own message")
  })

  await step(page, "a message written in the composer joins the timeline", async () => {
    await write(composer(page).first(), "Thanks, reading them now")
    await message(page, "Thanks, reading them now").waitFor()
  })

  await step(page, "a message posted elsewhere arrives live", async () => {
    await post(ada, dm, "Seen from another session")
    await message(page, "Seen from another session").waitFor()
  })

  await step(page, "a reaction shows on the message, and is taken back", async () => {
    const m = message(page, "Launch notes are ready for a look")
    await m.hover()
    await m.getByRole("button", { name: "Message actions" }).click()
    await page.getByRole("menuitem", { name: "React" }).click()
    await page.getByRole("menuitem", { name: "👍" }).click()
    const mine = m.locator('[data-part="reaction-bar"]').getByRole("button", { name: /👍 1, you reacted/ })
    await mine.waitFor()
    await mine.click()
    await m.locator('[data-part="reaction-bar"]').waitFor({ state: "detached" })
  })

  await step(page, "a thread opens in a panel and takes an answer with a mention", async () => {
    const m = message(page, "Launch notes are ready for a look")
    await m.hover()
    await m.getByRole("button", { name: "Message actions" }).click()
    await page.getByRole("menuitem", { name: "Reply in thread" }).click()
    const thread = threadPanel(page)
    const box = composer(page).last()
    await box.click()
    await box.pressSequentially("Looks good, @ada")
    await page.getByRole("option", { name: /ada/i }).first().click()
    await box.pressSequentially(" ship it")
    await box.press("Enter")
    await thread.getByText("ship it").waitFor()
    await thread.locator(".rk-mention", { hasText: "@ada" }).waitFor()
    await message(page, "Launch notes are ready for a look").getByRole("button", { name: /1 repl/ }).waitFor()
    const list = (await messages(ada, "Messages.messages", { conversation: dm, thread: first.id, limit: 10 })) as unknown as { messages: Msg[] }
    reply = list.messages[0]!
  })

  await step(page, "a notification of a mention is a toast that opens the message in its thread", async () => {
    await page.keyboard.press("Escape")
    await page.locator('.sp-bench__activity [aria-label="Inbox"]').click()
    await ada.call("rookery.notify", "Notify.send", {
      to: "user:ada",
      kind: "rookery.messages.mention",
      title: "Grace mentioned you in a direct conversation",
      body: "Shipped, the notes are live",
      link: `conversation://${hex(dm)}`,
      actions: [],
      data: {
        conversation: { variant: "text", value: `conversation://${hex(dm)}` },
        message: { variant: "text", value: `message://${hex(reply.id)}` },
        thread: { variant: "text", value: `message://${hex(first.id)}` },
      },
    })
    const toast = page.locator('[data-part="toast"]', { hasText: "mentioned you" }).first()
    await toast.waitFor()
    await toast.getByRole("button", { name: "Open" }).click()
    await threadPanel(page).getByText("ship it").waitFor()
    await threadPanel(page).locator(".rk-mention").waitFor()
  })

  const mo = await connect(info, info.member, "messages e2e (member)")
  try {
    let withMo!: string
    let ownerHex = ""
    await step(page, "a member sees only the public fields of other people", async () => {
      const list = (await mo.call("rookery.users", "Users.list", { includeDisabled: true, limit: 50 })) as unknown as {
        users: { principal: string; email?: string | null; login?: string | null; lastSeenAt?: unknown; groups: string[] }[]
      }
      const owner = list.users.find((u) => u.principal === "user:ada")
      if (!owner) throw new Error("the member can't find the owner among the people")
      if (owner.email || owner.login || owner.lastSeenAt || owner.groups.length) throw new Error(`the member sees more than the public fields: ${JSON.stringify(owner)}`)
    })

    await step(page, "a member's message that mentions the owner is unread, with the hub's notification for it", async () => {
      const list = (await mo.call("rookery.users", "Users.list", { includeDisabled: false, limit: 50 })) as unknown as { users: { id: string; principal: string }[] }
      const owner = list.users.find((u) => u.principal === "user:ada")
      if (!owner) throw new Error("the member can't find the owner among the people")
      ownerHex = hex(owner.id)
      withMo = ((await messages(mo, "Conversations.open", { members: ["user:ada"] })) as { id: string }).id
      await post(mo, withMo, `Hello [Ada](user://${hex(owner.id)}), the studio opens at nine`)
      await unreadBadge(page).getByText("1", { exact: true }).waitFor()
      const toast = page.locator('[data-part="toast"]', { hasText: "mentioned you" }).last()
      await toast.waitFor()
      await toast.getByRole("button", { name: "Open" }).waitFor()
      // Its body is the message as plain text, the mention as @Ada.
      const body = (await toast.textContent()) ?? ""
      if (!body.includes("Hello @Ada, the studio opens at nine") || body.includes("user://")) throw new Error(`the notification reads: ${body}`)
      await page.keyboard.press("Escape")
    })

    await step(page, "Mark as read in the conversation's menu clears the badge", async () => {
      await activity(page).click()
      const row = page.locator(".sp-bench__side .sp-side__item", { hasText: /mo/i })
      await row.first().click({ button: "right" })
      await page.getByRole("menuitem", { name: "Mark as read" }).click()
      await unreadBadge(page).waitFor({ state: "detached" })
    })

    await step(page, "a tab opened from a notification is named after the other person", async () => {
      await post(mo, withMo, `Hello again [Ada](user://${ownerHex}), the keys are under the mat`)
      const toast = page.locator('[data-part="toast"]', { hasText: "keys are under the mat" }).last()
      await toast.getByRole("button", { name: "Open" }).click()
      await page.locator(".sp-editors").getByText("mo", { exact: true }).first().waitFor()
    })

  } finally {
    await mo.close().catch(() => {})
  }

  if (errors.length) throw new Error(`errors in the page:\n${errors.join("\n")}`)
  await ctx.close()
}

/** The member's own console: People shows what anyone may read of a person, with no email, sign-in, groups or last visit. */
async function asMember(browser: Browser, info: Info) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } })
  const profile = (info.config.savedProfiles as Record<string, unknown>[])[0]!
  await hostFor(ctx, info, {
    remote: { ...(info.config.remote as object), token: info.member },
    savedProfiles: [{ ...profile, token: info.member }],
  })
  await ctx.addInitScript(() => localStorage.setItem("sparrow.ui.mode", "console"))
  const page = await ctx.newPage()
  page.setDefaultTimeout(STEP_MS)
  await step(page, "the member's People shows names, handles and since when, and nothing only an administrator reads", async () => {
    await page.goto(info.url)
    await page.locator(".sp-bench__activity").first().waitFor()
    await palette(page, "People")
    await page.getByRole("option", { name: /^People/ }).first().click()
    const heads = page.locator("thead th[data-col]")
    await heads.first().waitFor()
    const cols = await heads.evaluateAll((hs) => hs.map((h) => h.getAttribute("data-col")))
    if (cols.join() !== "name,handle,since") throw new Error(`the member sees the columns ${cols.join()}`)
    await page.getByText("ada", { exact: true }).first().waitFor()
    for (const gone of ["Groups", "Grants"]) if (await page.getByRole("button", { name: gone, exact: true }).count()) throw new Error(`${gone} is offered to a member`)
  })
  await ctx.close()
}

/** The conversation on a phone, in dark and light, with its thread as a sheet: for the screenshots. */
async function phone(browser: Browser, info: Info) {
  for (const scheme of ["dark", "light"] as const) {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, colorScheme: scheme, hasTouch: true, isMobile: true })
    await hostFor(ctx, info)
    await ctx.addInitScript((theme) => localStorage.setItem("sparrow.ui.appearance", JSON.stringify({ theme })), scheme)
    const page = await ctx.newPage()
    page.setDefaultTimeout(STEP_MS)
    await step(page, `the conversation and its thread on a phone (${scheme})`, async () => {
      await page.goto(info.url)
      await page.waitForTimeout(1500)
      await page.keyboard.press("Control+k")
      await page.keyboard.type("you")
      await page.getByRole("option", { name: /\(you\)/ }).first().click()
      await message(page, "Launch notes are ready for a look").waitFor()
      await page.waitForTimeout(300)
      if (shots) await page.screenshot({ path: join(out, `messages-phone-${scheme}.png`) })
      await message(page, "Launch notes are ready for a look").getByRole("button", { name: /repl/ }).click()
      await page.getByText("ship it").first().waitFor()
      await page.waitForTimeout(400)
    })
    await ctx.close()
  }
}

let code = 0
const bin = await build(out, log)
const server = await start(bin, ["-postgres", pg], 60_000)
const ada = await connect(server.info, server.info.owner, "messages e2e")
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined })
try {
  await run(browser, server.info, ada)
  await asMember(browser, server.info)
  await phone(browser, server.info)
  log(`\nall ${n} steps passed in ${since(t0)}`)
} catch (e) {
  code = 1
  log(`\n${e}`)
  log(`\nwebdev's log:\n${server.stderr().slice(-3000)}`)
} finally {
  await browser.close()
  await ada.close().catch(() => {})
  if (!process.argv.includes("--keep")) await server.stop()
}
process.exit(code)
