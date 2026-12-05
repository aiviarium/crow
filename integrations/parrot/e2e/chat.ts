// The integration end to end: Crow's page in headless Chromium against a Sparrow hub with `parrot serve --fake` on it
// (e2e/hub.ts), as a person.
//
// bun e2e/chat.ts [--keep] [--shots], after bun run build at the root.

import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { type Browser, chromium, type Page } from "playwright-core"
import { build, type Hub, hostFor, pkgDir, start } from "./hub"

const out = join(pkgDir, "e2e", "out")
mkdirSync(out, { recursive: true })
const STEP_MS = 15_000

const log = (s: string) => console.log(s)
const t0 = Date.now()
const since = (t: number) => `${((Date.now() - t) / 1000).toFixed(1)} s`
const results: { name: string; ok: boolean }[] = []

async function step(page: Page, name: string, f: () => Promise<void>) {
  const t = Date.now()
  try {
    await f()
    results.push({ name, ok: true })
    if (process.argv.includes("--shots")) await page.screenshot({ path: join(out, `ok-${results.length}.png`) })
    log(`ok   ${name} (${since(t)})`)
  } catch (e) {
    const file = join(out, `${name.replace(/\W+/g, "-")}.png`)
    await page.screenshot({ path: file, fullPage: true }).catch(() => {})
    results.push({ name, ok: false })
    log(`FAIL ${name} (${since(t)}): ${e}\n     screenshot: ${file}`)
    throw e
  }
}

/** With --shots, a screenshot of what a step shows halfway, such as a card before it is answered. */
async function shot(page: Page, name: string) {
  if (process.argv.includes("--shots")) await page.screenshot({ path: join(out, `at-${name}.png`) })
}

/** Opens the hub's About page from the palette and checks that its web modules list the integration, from this app. */
async function aboutLists(page: Page, name: string) {
  await page.keyboard.press("Control+Shift+P")
  const input = page.locator('[data-part="command-palette"] input')
  await input.waitFor()
  await input.fill("About")
  await page.keyboard.press("Enter")
  const about = page.locator('[data-screen="overview"]')
  await about.waitFor()
  // A table row on a desktop, a list row on a phone.
  const row = about
    .getByText("parrot.agents.web", { exact: true })
    .first()
    .locator("xpath=ancestor::*[self::tr or @role='row' or @role='listitem'][1]")
  await row.waitFor()
  const text = (await row.textContent()) ?? ""
  if (!text.includes("This app") || !/parrot\.agents \^\d/.test(text)) throw new Error(`the module's row: ${text}`)
  if (await about.getByText("No web modules").count()) throw new Error("About says there are no web modules")
  for (const scheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme: scheme })
    await page.evaluate((s) => document.documentElement.setAttribute("data-theme", s), scheme)
    await row.scrollIntoViewIfNeeded()
    await shot(page, `${name}-about-${scheme}`)
  }
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"))
  await page.keyboard.press("Escape")
}

/** The Agents view's row for a session, by its title. */
const sessionRow = (page: Page, title: string) =>
  page.locator(".sp-side__open", { has: page.locator(".sp-side__label", { hasText: title }) }).first()

/** The chat shown in the focused editor group. */
const chat = (page: Page) => page.locator(".sp-egroup[data-focused] .pa-chat, .pa-chat").first()

/** Opens the Agents view on the activity bar, unless it shows already. */
async function agentsView(page: Page) {
  const act = page.locator('.sp-bench__activity .sp-bench__act[aria-label="Agents"]').first()
  await act.waitFor()
  if ((await act.getAttribute("aria-pressed")) !== "true") await act.click()
}

/** Types into the chat's composer as a person does, and sends it with Enter. */
async function write(page: Page, text: string) {
  const input = chat(page).locator("[data-part=composer-input]")
  await input.click()
  await page.keyboard.type(text)
  await page.keyboard.press("Enter")
}

async function desktop(browser: Browser, hub: Hub) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } })
  await hostFor(ctx, hub.config)
  await ctx.addInitScript(() => localStorage.setItem("sparrow.ui.mode", "console"))
  const page = await ctx.newPage()
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  if (process.env.E2E_LOG) page.on("console", (m) => log(`page ${m.type()}: ${m.text().slice(0, 400)}`))
  page.setDefaultTimeout(STEP_MS)

  await step(page, "the page mounts the integration for the machine's parrot.agents facet", async () => {
    await page.goto(hub.url)
    await agentsView(page)
    const local = await page.evaluate(() =>
      (window as any).__sparrowHull.localModules().map((m: { id: string; facet: string }) => `${m.id} ${m.facet}`),
    )
    if (!local.includes("parrot.agents.web parrot.agents")) throw new Error(`mounted: ${local}`)
    await page.locator(".sp-bench__side").getByText(/^No (agent )?sessions/).first().waitFor()
  })

  await step(page, "the hub's About lists the integration with the interface it mounts on, from this app", async () => {
    await aboutLists(page, "desktop")
  })

  const first = await hub.parrot.call("Sessions.start", {
    provider: "fake",
    cwd: hub.cwd,
    title: "Tidy the notes",
    prompt: { text: "[[think:Where to begin]] [[command:ls]] [[edit:notes.md]] [[text:The notes are **tidy** now.]]" },
  })

  await step(page, "a session started on the machine shows in Agents, and its chat streams what the agent did", async () => {
    await sessionRow(page, "Tidy the notes").click()
    await chat(page).getByText("The notes are tidy now.").waitFor()
    await chat(page).locator("strong", { hasText: "tidy" }).waitFor()
    await chat(page).locator("[data-part=tool-step]", { hasText: "ls" }).waitFor()
    await chat(page).locator("[data-part=diff-files]").waitFor()
    // Where it works is in the head the shell draws for the chat.
    await page.locator(".pa-where").getByText("studio").first().waitFor()
  })

  await step(page, "what the person writes goes to the agent, and its answer comes back", async () => {
    await write(page, "And the todo list?")
    await chat(page).getByText("You said: And the todo list?").waitFor()
  })

  await step(page, "the chat's widgets are arranged in place, take only what fits a chat, and the layout is kept", async () => {
    // The fake agent reports no usage, so none of the chat's widgets has anything to say yet: they only show while
    // the layout is edited, where every one of them can be moved and set up.
    if (await chat(page).locator(".pa-chat__side .sp-widget").count()) throw new Error("a widget with nothing to say is drawn")
    await page.getByRole("button", { name: "More actions" }).click()
    await page.getByRole("menuitem", { name: "Edit widgets" }).click()
    await page.getByRole("button", { name: "Done", exact: true }).first().waitFor()
    await shot(page, "widgets-editing")
    // The queue has its panel over the composer, so a new layout has no widget for it: Add offers it, and nothing but a
    // chat's widgets. Take it out again from its own menu, and Add offers it back.
    const addQueue = async () => {
      // A click that lands while a menu is still dismissing can be taken as that dismissal: press Add again.
      for (let attempt = 1; ; attempt++) {
        await chat(page).getByRole("button", { name: /^Add/ }).first().click()
        if (await page.getByRole("menuitem").first().waitFor({ timeout: 2000 }).then(() => true, () => false)) break
        if (attempt === 3) throw new Error("Add opened no menu")
      }
      const offered = (await page.getByRole("menuitem").allTextContents()).map((t) => t.trim())
      if (offered.length !== 1 || !offered[0]!.startsWith("Queue")) throw new Error(`Add offers ${JSON.stringify(offered)}`)
      await page.getByRole("menuitem", { name: /^Queue/ }).click()
      await chat(page).getByRole("button", { name: "Queue widget" }).waitFor()
    }
    if (await chat(page).getByRole("button", { name: "Queue widget" }).count()) throw new Error("a new layout has the queue widget")
    await addQueue()
    await chat(page).getByRole("button", { name: "Queue widget" }).click()
    await page.getByRole("menuitem", { name: "Remove" }).click()
    // The widget's menu is gone before Add opens its own: reading the items of a menu that hasn't drawn yet finds none.
    await page.getByRole("menuitem").first().waitFor({ state: "detached" })
    await chat(page).getByRole("button", { name: "Queue widget" }).waitFor({ state: "detached" })
    await addQueue()
    await page.getByRole("button", { name: "Done", exact: true }).first().click()
    await page.getByRole("button", { name: "Done", exact: true }).first().waitFor({ state: "detached" })
    // The arrangement is the person's, kept on the device.
    const kept = await page.evaluate(() => localStorage.getItem("parrot.agents.chat"))
    if (!kept?.includes("parrot.agents.chat.queue")) throw new Error(`the layout was not kept: ${kept}`)
  })

  await step(page, "Stop interrupts a turn that runs", async () => {
    await write(page, "[[hold]]")
    await chat(page).locator('[data-state="running"]').or(page.locator('.pa-chat[data-state="running"]')).first().waitFor()
    await chat(page).getByRole("button", { name: "Stop" }).click()
    await page.locator('.pa-chat[data-state="idle"]').waitFor()
    const s = await hub.parrot.call("Sessions.get", first.id)
    if (s.state !== "idle") throw new Error(`the session is ${s.state}`)
  })

  await step(page, "a session that needs someone is marked in Agents", async () => {
    await hub.parrot.call("Sessions.start", { provider: "fake", cwd: hub.cwd, title: "Ship it", prompt: { text: "[[approve:make release]]" } })
    await sessionRow(page, "Ship it").locator(".sp-side__status").waitFor()
    if (await sessionRow(page, "Tidy the notes").locator(".sp-side__status").count()) throw new Error("an idle session is marked")
  })

  await step(page, "an approval is answered from the chat", async () => {
    await sessionRow(page, "Ship it").click()
    await chat(page).locator("[data-part=approval-card]", { hasText: "make release" }).waitFor()
    await shot(page, "approval")
    await chat(page).getByRole("button", { name: "Allow", exact: true }).click()
    await chat(page).getByText("Approved.").waitFor()
    await chat(page).locator("[data-part=approval-card]").waitFor({ state: "detached" })
    await page.locator('.pa-chat[data-state="idle"]').waitFor()
  })

  await step(page, "a question is answered from the chat", async () => {
    await write(page, "[[ask:Which colour?|red|blue]]")
    const form = chat(page).locator("[data-kind=question]")
    await form.waitFor()
    await shot(page, "question")
    await form.getByText("blue", { exact: true }).click()
    await form.getByRole("button", { name: "Answer" }).click()
    await chat(page).getByText("You answered: blue").waitFor()
  })

  await step(page, "while a turn runs, a message steers it, or waits in the queue and is taken out", async () => {
    await page.locator('.pa-chat[data-state="idle"]').waitFor()
    await write(page, "[[hold]]")
    await page.locator('.pa-chat[data-state="running"]').waitFor()
    // The agent's ways show once its features are read.
    await chat(page).locator('[data-part=composer-choice][aria-label="While it works: Steer"]').waitFor()
    await write(page, "go on")
    await chat(page).getByText("Steered: go on").waitFor()
    await page.locator('.pa-chat[data-state="idle"]').waitFor()

    await write(page, "[[hold]]")
    await page.locator('.pa-chat[data-state="running"]').waitFor()
    await chat(page).locator('[data-part=composer-choice][aria-label^="While it works"]').click()
    await page.getByRole("menuitemradio", { name: /Queue/ }).click()
    await write(page, "after that")
    const queued = chat(page).locator(".pa-queue__row", { hasText: "after that" })
    await queued.waitFor()
    // Edited where it stands, then taken out.
    await queued.getByRole("button", { name: "Edit", exact: true }).click()
    await chat(page).locator(".pa-queue__edit textarea").fill("after that, please")
    await chat(page).getByRole("button", { name: "Save" }).click()
    await chat(page).locator(".pa-queue__row", { hasText: "after that, please" }).waitFor()
    await chat(page).getByRole("button", { name: "Take out of the queue" }).click()
    await chat(page).locator(".pa-queue__row").waitFor({ state: "detached" })
    // An interrupt pauses the queue, and Resume runs it.
    await write(page, "once more")
    await chat(page).locator(".pa-queue__row", { hasText: "once more" }).waitFor()
    await chat(page).getByRole("button", { name: "Stop" }).click()
    await page.locator('.pa-chat[data-state="idle"]').waitFor()
    await chat(page).locator(".pa-queue__head").getByText("Paused").waitFor()
    await chat(page).getByRole("button", { name: "Resume" }).click()
    await chat(page).getByText("You said: once more").waitFor()
    await chat(page).locator(".pa-queue__row").waitFor({ state: "detached" })
  })

  await step(page, "New session starts one with the model picked, and opens its chat", async () => {
    await agentsView(page)
    await page.getByRole("button", { name: "New session" }).first().click()
    const dialog = page.locator("[data-part=dialog]")
    await dialog.waitFor()
    // The folder sessions worked in on the machine is where the next starts.
    const folder = dialog.locator('input[id$="-folder"]')
    if ((await folder.inputValue()) !== hub.cwd) throw new Error(`the folder is ${await folder.inputValue()}`)
    await dialog.locator('[id$="-model"]').click()
    await page.getByRole("option", { name: "Fake large" }).click()
    await dialog.locator("textarea").fill("Plan the garden")
    await shot(page, "start")
    await dialog.getByRole("button", { name: "Start" }).click()
    await dialog.waitFor({ state: "detached" })
    await chat(page).getByText("You said: Plan the garden").waitFor()
    const all = await hub.parrot.call("Sessions.list", {})
    const s = all.find((x) => x.title === "Plan the garden")
    // The large model takes every effort: the agent's default comes back.
    if (s?.model !== "fake-large" || s.effort !== "medium") throw new Error(`started with ${s?.model} ${s?.effort}`)
  })

  await step(page, "an unattended session starts from the dialog and says so in its head", async () => {
    await agentsView(page)
    await page.getByRole("button", { name: "New session" }).first().click()
    const dialog = page.locator("[data-part=dialog]")
    await dialog.waitFor()
    await dialog.getByRole("switch", { name: /Unattended/ }).click()
    await dialog.locator("textarea").fill("Check the beds overnight")
    await shot(page, "start-unattended")
    await dialog.getByRole("button", { name: "Start" }).click()
    await dialog.waitFor({ state: "detached" })
    await page.getByText("Unattended", { exact: true }).waitFor()
    const all = await hub.parrot.call("Sessions.list", {})
    if (all.find((x) => x.title === "Check the beds overnight")?.unattended !== true) throw new Error("it did not start unattended")
    // The next steps go on in the session they started.
    await agentsView(page)
    await page.getByText("Plan the garden").first().click()
    await chat(page).getByText("You said: Plan the garden").waitFor()
  })

  await step(page, "the composer changes the session's mode", async () => {
    await chat(page).locator('[data-part=composer-choice][aria-label^="Mode:"]').click()
    await page.getByRole("menuitemradio", { name: /Plan/ }).click()
    await chat(page).locator('[data-part=composer-choice][aria-label="Mode: Plan"]').waitFor()
    const all = await hub.parrot.call("Sessions.list", {})
    if (all.find((x) => x.title === "Plan the garden")?.mode !== "plan") throw new Error("the mode did not change")
  })

  if (errors.length) throw new Error(`errors on the page:\n${errors.join("\n")}`)
  await ctx.close()
}

async function phone(browser: Browser, hub: Hub) {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true })
  await hostFor(ctx, hub.config)
  const page = await ctx.newPage()
  page.setDefaultTimeout(STEP_MS)
  await step(page, "on a phone the chat fits the screen, with its composer", async () => {
    await page.goto(hub.url)
    // A phone opens on its home: the session is a tile there, or a row of the Agents shelf.
    await page.getByText("Tidy the notes").first().click()
    await chat(page).getByText("The notes are tidy now.").waitFor()
    const composer = chat(page).locator("[data-part=composer]")
    await composer.waitFor()
    const box = await composer.boundingBox()
    if (!box || box.y + box.height > 812) throw new Error(`the composer is off the screen: ${JSON.stringify(box)}`)
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
    if (wide) throw new Error("the page scrolls sideways")
  })
  await step(page, "while a turn runs, the composer's bar fits a phone in light and dark, its controls apart", async () => {
    await write(page, "[[hold]]")
    await chat(page).locator('.pa-chat[data-state="running"]').or(page.locator('.pa-chat[data-state="running"]')).first().waitFor()
    for (const scheme of ["dark", "light"] as const) {
      await page.emulateMedia({ colorScheme: scheme })
      await page.evaluate((s) => document.documentElement.setAttribute("data-theme", s), scheme)
      // The page slides in when it opens: look once it has settled.
      await page.waitForTimeout(800)
      await shot(page, `phone-running-${scheme}`)
      // What sits in the bar: each control keeps its own place, inside the bar.
      const boxes = await page.evaluate(() => {
        const bar = document.querySelector(".cr-composer__bar")!
        const own = bar.getBoundingClientRect()
        const kids = [...bar.querySelectorAll<HTMLElement>("button")]
          .map((e) => {
            const r = e.getBoundingClientRect()
            return { name: e.getAttribute("aria-label") ?? e.getAttribute("data-part") ?? "", x: r.x, right: r.right, w: r.width }
          })
          .filter((b) => b.w > 0)
        return { bar: { x: own.x, right: own.right }, kids }
      })
      for (const b of boxes.kids)
        if (b.x < boxes.bar.x - 1 || b.right > boxes.bar.right + 1) throw new Error(`${scheme}: ${b.name} leaves the bar: ${JSON.stringify(boxes)}`)
      for (let i = 0; i < boxes.kids.length; i++)
        for (let j = i + 1; j < boxes.kids.length; j++) {
          const a = boxes.kids[i]!
          const c = boxes.kids[j]!
          if (a.x < c.right - 1 && c.x < a.right - 1) throw new Error(`${scheme}: ${a.name} and ${c.name} overlap: ${JSON.stringify(boxes)}`)
        }
    }
  })
  await step(page, "on a phone too, About lists the integration", async () => {
    await aboutLists(page, "phone")
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
    if (wide) throw new Error("the page scrolls sideways")
  })
  await ctx.close()
}

const bin = await build(join(out, "bin"), log)
const hub = await start(bin)
let code = 0
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined })
const tb = Date.now()
try {
  await desktop(browser, hub)
  await phone(browser, hub)
  log(`\nall ${results.length} steps passed; the browser part took ${since(tb)}, everything ${since(t0)}`)
} catch {
  code = 1
  log(`\nthe hub's and the service's log:\n${hub.logs().slice(-3000)}`)
} finally {
  await browser.close()
  if (!process.argv.includes("--keep")) await hub.stop()
}
process.exit(code)
