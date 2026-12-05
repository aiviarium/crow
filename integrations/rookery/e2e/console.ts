// The console end to end: Crow's page in headless Chromium against Rookery's dev hub (e2e/devhub.ts), as the owner.
//
// bun e2e/console.ts [--keep], after bun run build at the root.

import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { type Browser, chromium, type Page } from "playwright-core"
import { webDir } from "../tools/shared"
import { build, hostFor, type Info, offeredPlaces, PLATFORM_PLACES, start } from "./devhub"

const out = join(webDir, "e2e", "out")
mkdirSync(out, { recursive: true })
const STEP_MS = 15_000

const log = (s: string) => console.log(s)
const t0 = Date.now()
const since = (t: number) => `${((Date.now() - t) / 1000).toFixed(1)} s`

/** Waits until the page's text has all of these. */
async function sees(page: Page, scope: string, ...texts: string[]) {
  const end = Date.now() + STEP_MS
  for (;;) {
    const text = await page
      .locator(scope)
      .first()
      .innerText()
      .catch(() => "")
    const missing = texts.filter((t) => !text.includes(t))
    if (missing.length === 0) return
    if (Date.now() > end) throw new Error(`"${missing.join('", "')}" not shown in ${scope}; it shows:\n${text.slice(0, 1500)}`)
    await page.waitForTimeout(100)
  }
}

const results: { name: string; ms: number; ok: boolean; error?: string }[] = []

async function step(page: Page, name: string, f: () => Promise<void>) {
  const t = Date.now()
  try {
    await f()
    results.push({ name, ms: Date.now() - t, ok: true })
    if (process.argv.includes("--shots")) await page.screenshot({ path: join(out, `ok-${results.length}.png`) })
    log(`ok   ${name} (${since(t)})`)
  } catch (e) {
    const file = join(out, `${name.replace(/\W+/g, "-")}.png`)
    await page.screenshot({ path: file, fullPage: true }).catch(() => {})
    results.push({ name, ms: Date.now() - t, ok: false, error: String(e) })
    log(`FAIL ${name} (${since(t)}): ${e}\n     screenshot: ${file}`)
    throw e
  }
}

/** A row of the Files tree, by the file's name. */
const fileRow = (page: Page, name: string) =>
  page.locator("[role=treeitem] > .sp-tree__row", { has: page.locator(".sp-tree__label", { hasText: new RegExp(`^${name.replace(/\./g, "\\.")}$`) }) }).first()

/** The console sidebar's row for a place, by its label. */
const sideRow = (page: Page, label: string) =>
  page.locator(".sp-side__open", { has: page.locator(".sp-side__label", { hasText: new RegExp(`^${label}$`) }) }).first()

/** The hub's own screen each place that extends one is a page of. Mesh's places are rows of its view, found like any. */
const SCREEN: Record<string, string> = {
  Rookery: "Settings",
  Hub: "Settings",
  Plugins: "Settings",
  "Plugin sources": "Settings",
}

/**
 * Shows the side bar's row for a place: Settings' window from the gear, anything else from the view on the activity bar that
 * lists it, going up to the view's own entries from its name in the head when the side bar is inside a thing. For a
 * collection with a view of its own, the head's button that opens its table.
 */
async function reveal(page: Page, label: string) {
  const row = sideRow(page, label)
  // Settings is a window over the workbench: the gear opens it, anything else is under it.
  const win = page.locator(".sp-settings-win")
  if (label === "Settings") {
    if (!(await win.isVisible())) await page.locator('.sp-bench__activity [aria-label="Settings"]').click()
    return
  }
  if (await win.isVisible()) {
    await page.locator('.sp-dialog [aria-label="Close"]').click()
    await win.waitFor({ state: "hidden" })
  }
  // A workspace has the activity bar to itself: the trail's leading slash leaves it for the hub's own views.
  const out = page.locator('.sp-bench [data-part="app-bar"] [aria-label="Go to Home"]')
  if (await out.count()) await out.first().click()
  // A top-level collection is a view of its own: its icon shows its list, and its head opens its table.
  // The activity bar's views.
  const own = page.locator(`.sp-bench__activity:not(.sp-bench__activity--right) .sp-bench__act[aria-label="${label}"]`)
  if (await own.count()) {
    if ((await own.getAttribute("aria-pressed")) !== "true") await own.click()
    // A section's view (Mesh) is its rows; only a collection's has a table to open.
    const options = page.locator(".sp-bench__side").getByRole("button", { name: `${label} view options` })
    if (!(await options.count())) return row
    const top = page.locator(".sp-bench__side .sp-bench__vhead .sp-trail__link").first()
    if (await top.isVisible()) await top.click()
    // Open as a tab is in the head's view options.
    await page.locator(".sp-bench__side").getByRole("button", { name: `${label} view options` }).click()
    return page.getByRole("menuitem", { name: `Open ${label} as a tab` })
  }
  // The app bar's mark opens the app's menu, not a view.
  const acts = page.locator(".sp-bench__activity:not(.sp-bench__activity--right) .sp-bench__act")
  const n = await acts.count()
  for (let i = 0; i < n && !(await row.isVisible()); i++) {
    const a = acts.nth(i)
    const name = await a.getAttribute("aria-label")
    if (name === "Settings") continue
    if ((await a.getAttribute("aria-pressed")) !== "true") await a.click()
    const top = page.locator(".sp-bench__side .sp-bench__vhead .sp-trail__link").first()
    if (!(await row.isVisible()) && (await top.isVisible())) await top.click()
  }
  return row
}

/** Opens a place: its row in the view that lists it, or its page in the screen it extends. */
async function place(page: Page, label: string) {
  const screen = SCREEN[label] ?? label
  const row = await reveal(page, screen)
  if (row) await row.click()
  if (SCREEN[label]) await sideRow(page, label).click()
}

/**
 * A view of the workspace entered (a host): its home and what there is to browse on the activity bar, what runs on it
 * and sets it up on the right rail; either opens it.
 */
async function thingView(page: Page, view: string) {
  const act = page.locator(`.sp-bench__activity .sp-bench__act[aria-label="${view}"]`).first()
  // A side bar's view shown already would hide on a press.
  if ((await act.getAttribute("aria-pressed")) !== "true") await act.click()
}

const area = "main, body"

/** Picks an item from the menu of the table row with a cell of exactly this text. */
async function rowMenu(page: Page, row: string, item: string) {
  const cell = page.getByRole("cell", { name: row, exact: true })
  // A table's row has its menu button; a list's item (a collection drawn as a list) its context menu.
  if (await cell.count()) await page.locator("tr", { has: cell }).first().getByRole("button", { name: "Row actions" }).click()
  else {
    // In Settings' window, or the editors under it.
    const win = page.locator(".sp-settings-win")
    const scope = (await win.isVisible()) ? win : page.locator(".sp-egroup[data-focused]")
    await scope.getByText(row, { exact: true }).first().click({ button: "right" })
  }
  await page.getByRole("menuitem", { name: item }).click()
}

async function run(browser: Browser, info: Info) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } })
  await hostFor(ctx, info)
  // The console, the dense renderer these steps drive; a wide screen opens on the immersive one by default.
  await ctx.addInitScript(() => localStorage.setItem("sparrow.ui.mode", "console"))
  const page = await ctx.newPage()
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  // webdev does not serve the editor's icon font; that 404 is not what this checks.
  page.on("console", (m) => m.type() === "error" && !m.location().url.endsWith("/codicon.ttf") && errors.push(`console: ${m.text().slice(0, 300)}`))
  if (process.env.E2E_LOG) page.on("console", (m) => log(`page ${m.type()}: ${m.text().slice(0, 400)}`))
  page.setDefaultTimeout(STEP_MS)

  await step(page, "the page mounts the integration for rookery.console", async () => {
    await page.goto(info.url)
    // The console opens on Home, with Mesh among the views on the activity bar.
    await page.locator('.sp-bench__activity [aria-label="Mesh"]').waitFor()
    const local = await page.evaluate(() =>
      (window as any).__sparrowHull.localModules().map((m: { id: string; facet: string }) => `${m.id} ${m.facet}`),
    )
    if (!local.includes("rookery.console.web rookery.console")) throw new Error(`mounted: ${local}`)
    for (const p of ["Machines", "Jobs", "Audit"]) {
      const at = (await reveal(page, p))!
      await at.waitFor()
      if ((await at.getAttribute("role")) === "menuitem") await page.keyboard.press("Escape")
    }
    await place(page, "Rookery")
    // Mesh is flat: the hub's peers and Rookery's lists side by side.
    await reveal(page, "Mesh")
    for (const p of ["Peers", "Hosts", "Services", "Network", "Mesh members", "Mesh invites", "Provisioners", "Machines"]) await sideRow(page, p).waitFor()
  })

  await step(page, "the overview counts web-1 online", async () => {
    await place(page, "Rookery")
    await sees(page, area, "Online", "web-1")
  })

  await step(page, "hosts lists web-1 online", async () => {
    await place(page, "Hosts")
    await sees(page, area, "web-1", "online", "env=dev")
  })

  await step(page, "a terminal on web-1 runs a command", async () => {
    await page.getByRole("cell", { name: "web-1" }).first().click()
    await thingView(page, "Sessions")
    // Sessions are what a host is browsed by: the side bar lists them, and New terminal is in its head.
    await page.locator(".sp-bench__side").getByRole("button", { name: "New terminal" }).click()
    // The emulator's rows (headless Chromium draws with xterm's DOM renderer): the shell's prompt, whatever it is.
    const rows = "[data-terminal] .xterm-rows"
    await page.locator(rows).first().waitFor()
    await page.waitForFunction((sel) => (document.querySelector(sel)?.textContent ?? "").trim().length > 0, rows)
    await page.locator("[data-terminal]").first().click()
    await page.keyboard.type("echo rk6-$((6*7))")
    await page.keyboard.press("Enter")
    await sees(page, rows, "rk6-42")
  })

  await step(page, "web-1's head: one button, the rest in its menu, Remove last", async () => {
    await place(page, "Hosts")
    await page.getByRole("cell", { name: "web-1" }).first().click()
    await thingView(page, "Overview")
    // webdev's rookeryd has no build, so updating it is the one button.
    // The overview can show in the right side bar and the editors at once: either head's menu will do.
    await page.getByRole("button", { name: "Update rookeryd" }).first().waitFor()
    await page.getByRole("button", { name: "web-1 actions" }).first().click()
    await page.getByRole("menuitem").first().waitFor()
    const items = await page.getByRole("menuitem").allTextContents()
    if (items.map((t) => t.trim()).join(",") !== "Rename,Labels,Remove") throw new Error(`the menu is ${items}`)
    await page.keyboard.press("Escape")
    await page.getByRole("menu").waitFor({ state: "hidden" })
  })

  await step(page, "files on web-1", async () => {
    await place(page, "Hosts")
    await page.getByRole("cell", { name: "web-1" }).first().click()
    await thingView(page, "Files")
    await sees(page, area, "README.txt")
    // A press on a file in the tree opens it as a segment of its own, the code editor (Monaco) filling its editor
    // group; its text has no-break spaces.
    await fileRow(page, "README.txt").click()
    await page.locator(".rk-file .monaco-editor .view-lines").waitFor({ timeout: 60_000 })
    await page.waitForFunction(() =>
      document
        .querySelector(".rk-file .monaco-editor .view-lines")
        ?.textContent?.includes("a\u00a0host\u00a0of\u00a0rookery\u00a0webdev"),
    )
    // The editor fills its editor group to the edges: not a box of a few lines, and no page margins.
    const box = await page.locator(".rk-file .monaco-editor").boundingBox()
    const group = await page.locator(".sp-egroup[data-focused] .sp-egroup__body").boundingBox()
    if (!box || !group || box.height < 400 || Math.abs(box.x - group.x) > 2 || Math.abs(box.x + box.width - group.x - group.width) > 2)
      throw new Error(`the editor is ${box?.width}x${box?.height} at ${box?.x} in a group ${group?.width} wide at ${group?.x}`)
    await page.locator(".rk-file .monaco-editor .view-lines").click()
    await page.keyboard.press("Control+End")
    await page.keyboard.type(" Edited.")
    // Its head is the group's: Save and the unsaved mark at the end of the tab bar.
    const head = ".sp-egroup[data-focused] .sp-egroup__bar"
    await sees(page, head, "Unsaved changes")
    // Ctrl+S saves it through the host, and the editor is clean again.
    await page.keyboard.press("Control+S")
    await page.waitForFunction((sel) => {
      const bar = document.querySelector(sel)
      const save = [...(bar?.querySelectorAll<HTMLButtonElement>("button") ?? [])].find((b) => b.textContent?.trim() === "Save")
      return save?.disabled === true && !bar?.textContent?.includes("Unsaved changes")
    }, head)
    // Back to the host's files from the side bar; Preview opens the file in the panel region.
    await thingView(page, "Files")
    await fileRow(page, "README.txt").click({ button: "right" })
    await page.getByRole("menuitem", { name: "Preview" }).click()
    await page.locator(".sp-bench__aux .monaco-editor .view-lines").waitFor({ timeout: 60_000 })
    await page.locator(".sp-bench__aux").getByRole("button", { name: "Close" }).click()
  })

  await step(page, "a folder opens in place in the tree", async () => {
    await fileRow(page, "notes").click()
    await fileRow(page, "todo.txt").waitFor()
    await sees(page, "[role=tree]", "README.txt")
  })

  // The host's gopls, through rookeryd and the hub: a type error in a Go file shows as a squiggle, with the server
  // named in the editor's row. webdev declares the gopls on this machine's PATH; without one the step is skipped.
  const gopls = Bun.spawnSync(["sh", "-c", 'command -v gopls >/dev/null || test -x "$(go env GOPATH)/bin/gopls"']).exitCode === 0
  if (!gopls) log("skip a Go file's diagnostics from gopls: gopls is not installed")
  else {
    await step(page, "a Go file shows gopls's diagnostics", async () => {
      // Go to a folder, from the Files head's menu, takes a typed path.
      await page.getByRole("button", { name: "Files view options" }).click()
      await page.getByRole("menuitem", { name: "Go to a folder" }).click()
      await page.getByRole("textbox", { name: "Path" }).fill(`${info.root}/proj`)
      await page.getByRole("button", { name: "Go", exact: true }).click()
      await sees(page, "[role=tree]", "go.mod", "main.go")
      await fileRow(page, "main.go").click()
      await page.locator(".monaco-editor .view-lines").waitFor({ timeout: 60_000 })
      // The server's state shows only until it is ready; its diagnostics say it is.
      await page.locator(".monaco-editor .squiggly-error").first().waitFor({ timeout: 90_000 })
      await thingView(page, "Files")
    })
  }

  await step(page, "the profile editor: a feature's config from its stored definition, checked and saved", async () => {
    await thingView(page, "Profile")
    // webdev stores web-1's profile (docker/engine) as revision 1.
    await sees(page, area, "Revision 1")
    await page.getByRole("radio", { name: "Workstation" }).click()
    await page.getByRole("searchbox", { name: "Find a feature" }).fill("restic")
    await page.getByRole("switch", { name: "Use Backups" }).click()
    // The form is backup/restic's Config, with its labels and defaults.
    await sees(page, area, "Repository", "System paths", "Daily snapshots kept")
    await page.getByLabel("Repository").fill("rclone:b2:rk-console/web-1")
    await page.getByRole("button", { name: "Profile actions" }).click()
    await page.getByRole("menuitem", { name: "Check" }).click()
    await sees(page, area, "The profile is valid")
    await page.getByRole("button", { name: "Save", exact: true }).click()
    await sees(page, '[role="dialog"]', "Saved revision 2. Apply it now?")
    await page.getByRole("dialog").getByRole("button", { name: "Later" }).click()
    await sees(page, area, "Revision 2")
  })

  await step(page, "a grant on web-1", async () => {
    await thingView(page, "Access")
    // The head's Grant opens the dialog, unless it is already open (the dialog's own button is Grant too).
    const dlg = page.getByRole("dialog", { name: "Grant a level" }).first()
    if (!(await dlg.isVisible())) await page.getByRole("button", { name: "Grant", exact: true }).first().click()
    await dlg.getByLabel("Who").fill("mo")
    await dlg.getByRole("button", { name: "Grant", exact: true }).click()
    await sees(page, area, "mo", "use")
  })

  await step(page, "add a host: the invite and its join command", async () => {
    await place(page, "Hosts")
    await page.getByRole("button", { name: "Add host" }).click()
    const dlg = page.getByRole("dialog")
    await dlg.getByText("Run a command on it").click()
    await dlg.getByRole("textbox", { name: "Name", exact: true }).fill("db-2")
    await dlg.getByText("Managed", { exact: true }).click()
    await dlg.getByRole("button", { name: "Next" }).click()
    await dlg.getByRole("button", { name: "Make the invite" }).click()
    await sees(page, "[role=dialog]", "Waiting for db-2 to join", "host join")
    await dlg.getByRole("button", { name: "Close" }).click()
    await sees(page, area, "db-2", "pending")
  })

  // `rookery serve` runs none of the platform's parts until mono#136, so the platform views (people, groups, projects,
  // documents, issues, messages, notifications, sources) find their facets missing and the console hides them. Their
  // journeys come back here against Magpie under #136; the views' unit tests stay.
  await step(page, "the platform's views are not offered: no nav entry, no error", async () => {
    await reveal(page, "Machines")
    const places = await offeredPlaces(page)
    const shown = PLATFORM_PLACES.filter((p) => places.includes(p))
    if (shown.length) throw new Error(`views of facets the hub lacks are offered: ${shown}; the console offers ${places}`)
    await page.screenshot({ path: join(out, "nav.png") })
  })

  await step(page, "the mesh: a person's invite", async () => {
    await place(page, "Network")
    await sees(page, area, "10.42.0.0/16", "Certificate authorities")
    // Invites are a collection of their own beside the mesh: inviting is its action.
    await place(page, "Mesh invites")
    await page.locator(".sp-egroup[data-focused] .sp-egroup__bar").getByRole("button", { name: "Invite a machine" }).click()
    const dlg = page.getByRole("dialog")
    await dlg.getByPlaceholder("Ada's laptop").fill("Mo's laptop")
    await dlg.getByRole("button", { name: "Make the invite" }).click()
    await sees(page, "[role=dialog]", "Run this on the machine", "rookery mesh join")
    await dlg.getByRole("button", { name: "Close" }).click()
    await sees(page, area, "Mo's laptop")
  })

  await step(page, "plugins: sources, install and disable", async () => {
    await place(page, "Plugins")
    await sees(page, area, "Incus", "active")
    // The sources are a collection of their own: adding one is its action, and each has its actions in its row menu.
    await place(page, "Plugin sources")
    await page.locator(".sp-settings-win__head").getByRole("button", { name: "Add a source" }).click()
    const dlg = page.getByRole("dialog").last()
    await dlg.getByText("Folder on the server", { exact: true }).click()
    await dlg.getByLabel("Where").fill("/srv/rk6-plugins")
    await dlg.getByRole("button", { name: "Add", exact: true }).click()
    await sees(page, area, info.plugins, "/srv/rk6-plugins")
    // Install caddy from its folder source, then turn Incus off.
    await rowMenu(page, info.plugins, "Install plugins")
    await page.getByRole("dialog").last().getByRole("button", { name: "Review", exact: true }).click()
    await sees(page, '[role="dialog"] >> nth=-1', "machines:apply")
    await page.getByRole("dialog").last().getByRole("button", { name: "Install", exact: true }).click()
    await sees(page, '[role="dialog"] >> nth=-1', "Installed", "caddy 1.0.0 installed")
    await page.getByRole("dialog").last().getByRole("button", { name: "Close" }).click()
    await place(page, "Plugins")
    await sees(page, area, "Caddy")
    await rowMenu(page, "Incus", "Disable")
    await sees(page, area, "disabled")
  })

  await step(page, "machines: forge-1's provisioners make one, and delete it", async () => {
    await place(page, "Provisioners")
    await sees(page, area, "Docker container", "Incus container", ".prov.docker.container")
    await place(page, "Machines")
    await sees(page, area, "No machines yet")
    await page.locator(".sp-egroup[data-focused] .sp-egroup__bar").getByRole("button", { name: "Make a machine" }).click()
    const dlg = page.getByRole("dialog").last()
    await dlg.getByRole("button", { name: /^Docker container/ }).click()
    await dlg.getByRole("button", { name: "Next" }).click()
    await dlg.getByLabel(/^Name/).fill("box-1")
    await dlg.getByText("None", { exact: true }).click()
    await dlg.getByRole("button", { name: "Next" }).click()
    await dlg.getByRole("button", { name: "Make it" }).click()
    await sees(page, area, "box-1 is ready")
    await page.getByRole("button", { name: "Close", exact: true }).last().click()
    await sees(page, area, "box-1", "running")
    await rowMenu(page, "box-1", "Delete")
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click()
    await sees(page, area, "No machines yet")
  })

  await step(page, "jobs show what the plugins did", async () => {
    await place(page, "Jobs")
    await sees(page, area, "plugins.read")
  })

  await step(page, "audit records the changes", async () => {
    await place(page, "Audit")
    await sees(page, area, "rookery.")
  })

  if (errors.length) throw new Error(`errors on the page:\n${errors.join("\n")}`)
  await ctx.close()
}

/** The same page trusting another root: the console is the page's own, not a module the hub serves, so it stays. */
async function otherRoot(browser: Browser, info: Info) {
  const ctx = await browser.newContext()
  await hostFor(ctx, info, { rootKeys: ["ab".repeat(32)] })
  await ctx.addInitScript(() => localStorage.setItem("sparrow.ui.mode", "console"))
  const page = await ctx.newPage()
  await step(page, "under another root key the console is still there", async () => {
    await page.goto(info.url)
    // The console's own places are in the views: Machines, in Mesh, is Rookery's. The inbox leads the views, so Mesh
    // is picked once the activity bar has it.
    await page.locator('.sp-bench__activity [aria-label="Mesh"]').waitFor()
    await reveal(page, "Mesh")
    await sideRow(page, "Machines").waitFor()
    const loaded = await page.evaluate(
      () => (window as any).__sparrowHull.loadedModules().filter((m: { source: string }) => m.source === "hub").length,
    )
    if (loaded !== 0) throw new Error(`${loaded} hub modules loaded under a root the page doesn't trust`)
  })
  await ctx.close()
}

const bin = await build(out, log)
const server = await start(bin)
let code = 0
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined })
const tb = Date.now()
try {
  await run(browser, server.info)
  await otherRoot(browser, server.info)
  log(`\nall ${results.length} steps passed; the browser part took ${since(tb)}, everything ${since(t0)}`)
} catch {
  code = 1
  log(`\nwebdev's log:\n${server.stderr().slice(-3000)}`)
} finally {
  await browser.close()
  if (!process.argv.includes("--keep")) await server.stop()
}
process.exit(code)
