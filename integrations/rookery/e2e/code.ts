// The code editor stack (CodeMirror 6, @crow/ui/code) in headless Chromium: typing, highlighting, the theme, the
// shell's keys, language servers and diffs.
//
// bun e2e/code.ts [--shots]. PLAYWRIGHT_CHROMIUM names Chromium.

import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { chromium, type Page } from "playwright-core"
import { webDir } from "../tools/shared"

const out = join(webDir, "e2e", "out")
mkdirSync(out, { recursive: true })
const shots = process.argv.includes("--shots")

// The module as the client's host registers it, bundled on its own: the stack has no imports the page would have to serve.
const built = await Bun.build({
  entrypoints: [join(webDir, "..", "..", "packages", "console", "src", "code-module.ts")],
  target: "browser",
  format: "esm",
  plugins: [
    {
      name: "code-stack",
      setup(build) {
        build.onResolve({ filter: /^@crow\/ui\/code$/ }, () => ({
          path: join(webDir, "..", "..", "packages", "ui", "src", "code", "cm", "index.ts"),
        }))
      },
    },
  ],
})
if (!built.success || !built.outputs[0]) throw new Error(built.logs.join("\n"))
const bundle = await built.outputs[0].text()
const tokens = await Bun.file(join(webDir, "..", "..", "packages", "kit", "src", "tokens.css")).text()

const source = [
  "import { join } from 'node:path'",
  "export const answer: number = 42",
  "// a comment",
  'const s = "text"',
  "function f(x) { return x + 1 }",
].join("\n")

// The page stands in for the shell: it registers the module as the client's host would, and listens on the window
// in the bubble phase for the keys the shell owns, counting what reaches it.
const page = `<!doctype html><html><head><meta charset="utf-8">
<style>
${tokens}
body { margin:0; background:var(--sp-bg); color:var(--sp-text); font-family:var(--sp-font); font-size:var(--sp-fs-body); }
#mount { height: 360px; margin: 16px; border: 1px solid var(--sp-line); }
</style></head><body class="sp-ui"><div id="mount"></div>
<script type="module">
  const log = (window.__shell = [])
  window.addEventListener("keydown", (e) => {
    if (e.defaultPrevented) return
    const mod = e.ctrlKey || e.metaKey
    if (mod && e.shiftKey && e.key.toLowerCase() === "p") log.push("palette")
    else if (mod && !e.shiftKey && e.key.toLowerCase() === "k") log.push("k")
    else if (mod && !e.shiftKey && e.key.toLowerCase() === "s") log.push("save-leaked")
  })
  // What a context-menu trigger around the editor sees: the event, reaching it unclaimed.
  window.__menu = []
  document.getElementById("mount").parentElement.addEventListener("contextmenu", (e) => window.__menu.push(e.defaultPrevented ? "claimed" : "open"))
  window.__saved = []
  window.__changes = []
  try {
    let module
    const { default: register } = await import("/code.js")
    register({ module: { facet: "e2e" }, provide: (_key, m) => (module = m) })
    window.__module = module
    window.__editor = await module.createEditor(document.getElementById("mount"), {
      value: ${JSON.stringify(source)},
      path: "/src/answer.ts",
      label: "Code",
      onChange: (v) => window.__changes.push(v),
      onSave: (v) => window.__saved.push(v),
    })
    window.__ready = true
  } catch (e) {
    window.__failed = String(e && e.stack || e)
  }
</script></body></html>`

// A language server that is only a script: it answers initialize, hover and completion, and flags every "BAD" in
// the text it is shown. It talks as a server behind a WebSocket does, one JSON-RPC message in each frame.
const documents = new Map<string, string>()
function flagged(uri: string) {
  const diagnostics: unknown[] = []
  for (const [line, text] of (documents.get(uri) ?? "").split("\n").entries()) {
    for (const m of text.matchAll(/BAD/g)) {
      diagnostics.push({
        range: { start: { line, character: m.index }, end: { line, character: m.index + 3 } },
        severity: 1,
        message: "no BAD here",
        source: "fake",
      })
    }
  }
  return diagnostics
}
const sockets = new Set<{ close(): void }>()
const stats = { initialize: 0, didOpen: 0 }
const serverSocket = {
  open(ws: { close(): void }) {
    sockets.add(ws)
  },
  close(ws: { close(): void }) {
    sockets.delete(ws)
  },
  message(ws: { send(s: string): void }, raw: string | Buffer) {
    const msg = JSON.parse(String(raw)) as { id?: number; method?: string; params?: any }
    const reply = (result: unknown) => ws.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }))
    const notify = (method: string, params: unknown) => ws.send(JSON.stringify({ jsonrpc: "2.0", method, params }))
    switch (msg.method) {
      case "initialize":
        stats.initialize++
        return reply({
          capabilities: { textDocumentSync: 1, hoverProvider: true, completionProvider: { triggerCharacters: ["."] } },
          serverInfo: { name: "fake" },
        })
      case "textDocument/didOpen": {
        stats.didOpen++
        const d = msg.params.textDocument
        documents.set(d.uri, d.text)
        return notify("textDocument/publishDiagnostics", { uri: d.uri, diagnostics: flagged(d.uri) })
      }
      case "textDocument/didChange": {
        const uri = msg.params.textDocument.uri
        documents.set(uri, msg.params.contentChanges.at(-1).text)
        return notify("textDocument/publishDiagnostics", { uri, diagnostics: flagged(uri) })
      }
      case "textDocument/hover":
        return reply({ contents: { kind: "markdown", value: "**answer** from the fake server" } })
      case "textDocument/completion":
        return reply({ isIncomplete: false, items: [{ label: "fakeCompletion", kind: 3, insertText: "fakeCompletion" }] })
      case "shutdown":
        return reply(null)
      default:
        if (msg.id !== undefined) reply(null)
    }
  },
}
const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch(req, srv) {
    const path = new URL(req.url).pathname
    if (path === "/drop") {
      for (const ws of sockets) ws.close()
      return new Response(JSON.stringify(stats))
    }
    if (path === "/stats") return new Response(JSON.stringify(stats))
    if (path === "/lsp") return srv.upgrade(req) ? undefined : new Response("upgrade", { status: 400 })
    if (path === "/code.js") return new Response(bundle, { headers: { "content-type": "text/javascript" } })
    return new Response(page, { headers: { "content-type": "text/html" } })
  },
  websocket: serverSocket,
})

const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined })
const p = await browser.newPage({ viewport: { width: 1000, height: 600 } })
const errors: string[] = []
if (process.env.STACK) p.on("console", (m) => console.log("page:", m.text().slice(0, 300)))
p.on("pageerror", (e) => errors.push(process.env.STACK ? String(e.stack).slice(0, 700) : e.message))
p.setDefaultTimeout(30000)

type Case = { name: string; run: (p: Page) => Promise<void> }
const expect = (cond: unknown, what: string) => {
  if (!cond) throw new Error(what)
}
const shell = (p: Page) => p.evaluate(() => (window as any).__shell as string[])
const css = (p: Page, expr: string) =>
  p.evaluate((expr) => {
    const el = document.createElement("span")
    el.style.color = expr
    document.getElementById("mount")!.append(el)
    const c = getComputedStyle(el).color
    el.remove()
    return c
  }, expr)
/** The colour of the token span whose text is `text`. */
const tokenColor = (p: Page, text: string) =>
  p.evaluate((text) => {
    const spans = [...document.querySelectorAll<HTMLElement>(".cm-line span")]
    const s = spans.find((x) => (x.textContent ?? "").startsWith(text))
    return s ? getComputedStyle(s).color : null
  }, text)
const editorContent = "#mount .cm-content"
const cases: Case[] = [
  {
    name: "opens the file with its text",
    async run(p) {
      await p.waitForFunction(() => (window as any).__ready || (window as any).__failed)
      const failed = await p.evaluate(() => (window as any).__failed)
      expect(!failed, `the editor didn't start: ${failed}`)
      await p.locator(editorContent).waitFor()
      expect((await p.locator(editorContent).innerText()).includes("export const answer"), "the text is not shown")
      expect((await p.evaluate(() => (window as any).__editor.value())) === source, "value() differs")
    },
  },
  {
    name: "highlights from the language, in the syntax tokens",
    async run(p) {
      for (const [start, token] of [
        ["export", "var(--sp-syn-k)"],
        ["// a comment", "var(--sp-syn-c)"],
        ['"text"', "var(--sp-syn-s)"],
      ] as const) {
        await p.waitForFunction(
          ([start, want]) =>
            [...document.querySelectorAll<HTMLElement>(".cm-line span")].some(
              (s) => (s.textContent ?? "").startsWith(start) && getComputedStyle(s).color === want,
            ),
          [start, await css(p, token)] as const,
          { timeout: 15000 },
        )
      }
      expect((await tokenColor(p, "export")) === (await css(p, "var(--sp-syn-k)")), "keyword colour")
    },
  },
  {
    name: "the editor takes the surface from the tokens",
    async run(p) {
      const want = await css(p, "var(--sp-layer-field)")
      const got = await p.evaluate(() => getComputedStyle(document.querySelector(".cm-editor")!).backgroundColor)
      expect(got === want, `background ${got}, want ${want}`)
    },
  },
  {
    name: "typing changes the text and reports it",
    async run(p) {
      await p.locator(editorContent).click()
      await p.keyboard.press("Control+End")
      await p.keyboard.type("\nlet typed = 1")
      const v = await p.evaluate(() => (window as any).__editor.value() as string)
      expect(v.endsWith("let typed = 1"), `value is ${JSON.stringify(v.slice(-30))}`)
      const changes = await p.evaluate(() => (window as any).__changes as string[])
      expect(changes.at(-1) === v, "onChange didn't report the last text")
    },
  },
  {
    name: "light theme follows data-theme, with no script watching it",
    async run(p) {
      await p.evaluate(() => document.documentElement.setAttribute("data-theme", "light"))
      const want = await css(p, "var(--sp-layer-field)")
      await p.waitForFunction((want) => getComputedStyle(document.querySelector(".cm-editor")!).backgroundColor === want, want)
      await p.waitForFunction(
        (want) =>
          [...document.querySelectorAll(".cm-line span")].some(
            (s) => (s.textContent ?? "").startsWith("export") && getComputedStyle(s).color === want,
          ),
        await css(p, "var(--sp-syn-k)"),
      )
      if (shots) await p.screenshot({ path: join(out, "code-light.png") })
      await p.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"))
      await p.waitForFunction(
        (want) => getComputedStyle(document.querySelector(".cm-editor")!).backgroundColor === want,
        await css(p, "var(--sp-layer-field)"),
      )
    },
  },
  {
    name: "nothing in the editor is drawn light in the dark theme: gutters, panels, tooltips",
    async run(p) {
      await p.locator(editorContent).click()
      await p.keyboard.press("Control+F")
      await p.locator(".cm-panel.cm-search").waitFor()
      if (shots) await p.screenshot({ path: join(out, "code-dark-widgets.png") })
      const light = await p.evaluate(() => {
        const lum = (c: string) => {
          const m = /rgba?\(([^)]+)\)/.exec(c)
          if (!m) return { l: 0, a: 0 }
          const [r, g, b, a] = m[1]!.split(/[\s,/]+/).map(Number)
          const grey = Math.max(r!, g!, b!) - Math.min(r!, g!, b!) < 24
          return { l: grey ? (0.2126 * r! + 0.7152 * g! + 0.0722 * b!) / 255 : 0, a: a ?? 1 }
        }
        const out: string[] = []
        for (const el of document.querySelectorAll<HTMLElement>("#mount *")) {
          const r = el.getBoundingClientRect()
          if (r.width < 2 || r.height < 2) continue
          const cs = getComputedStyle(el)
          if (cs.visibility === "hidden" || cs.display === "none") continue
          const { l, a } = lum(cs.backgroundColor)
          if (l > 0.55 && a > 0.25) out.push(`${el.className || el.tagName} ${cs.backgroundColor}`)
        }
        return [...new Set(out)]
      })
      await p.keyboard.press("Escape")
      expect(light.length === 0, `drawn light in the dark theme: ${light.join("; ")}`)
    },
  },
  {
    name: "Ctrl+Shift+P and Ctrl+K reach the shell",
    async run(p) {
      await p.locator(editorContent).click()
      await p.keyboard.press("Control+Shift+P")
      await p.keyboard.press("F1")
      await p.keyboard.press("Control+K")
      const seen = await shell(p)
      expect(seen.join() === "palette,k", `the shell saw ${seen.join() || "nothing"}`)
    },
  },
  {
    name: "Ctrl+S is claimed by the editor and saves",
    async run(p) {
      await p.locator(editorContent).click()
      await p.keyboard.press("Control+S")
      const saved = await p.evaluate(() => (window as any).__saved as string[])
      expect(
        saved.length === 1 && saved[0] === (await p.evaluate(() => (window as any).__editor.value())),
        "onSave wasn't called with the text",
      )
      expect(!(await shell(p)).includes("save-leaked"), "Ctrl+S reached the shell")
    },
  },
  {
    name: "a language server over a WebSocket gives diagnostics, hover and completion",
    async run(p) {
      await p.evaluate(async (port) => {
        const m = (window as any).__module
        ;(window as any).__server = await m.attachLanguageServer({
          name: "fake",
          languages: ["typescript"],
          open: () => m.webSocketChannel(`ws://127.0.0.1:${port}/lsp`),
        })
      }, server.port)
      await p.locator(editorContent).click()
      await p.keyboard.press("Control+End")
      await p.keyboard.type("\nconst BAD = 1")
      await p.locator(".cm-lintRange-error").first().waitFor()
      // Hover over the first word.
      const box = (await p.locator(".cm-line").first().boundingBox())!
      await p.mouse.move(box.x + 20, box.y + box.height / 2)
      await p.locator(".cm-tooltip", { hasText: "answer from the fake server" }).first().waitFor()
      await p.keyboard.press("Escape")
      await p.keyboard.press("End")
      await p.keyboard.press("Enter")
      await p.keyboard.press("Control+Space")
      await p.locator(".cm-tooltip-autocomplete", { hasText: "fakeCompletion" }).waitFor()
      await p.keyboard.press("Escape")
      await p.evaluate(() => (window as any).__server.dispose())
    },
  },
  {
    name: "a view of code is read-only and sized to its text",
    async run(p) {
      const text = Array.from({ length: 6 }, (_, i) => `const line${i} = ${i}`).join("\n")
      const info = await p.evaluate(async (text) => {
        const el = document.createElement("div")
        el.id = "view"
        el.style.cssText = "margin:16px;border:1px solid var(--sp-line)"
        document.body.append(el)
        const e = await (window as any).__module.createEditor(el, {
          value: text,
          path: "/view.ts",
          label: "View",
          view: true,
          maxHeight: 400,
        })
        ;(window as any).__view = e
        return { height: el.getBoundingClientRect().height }
      }, text)
      // Six lines at the editor's line height, with its padding: a few hundred pixels at most, more than one line.
      expect(info.height > 80 && info.height < 300, `the view is ${info.height}px tall`)
      await p.locator("#view .cm-content").click()
      await p.keyboard.type("typed")
      expect((await p.evaluate(() => (window as any).__view.value())) === text, "a view was edited")
      await p.evaluate(() => {
        ;(window as any).__view.destroy()
        document.getElementById("view")!.remove()
      })
    },
  },
  {
    name: "a diff shows the changes, side by side and inline, in the tokens' colours",
    async run(p) {
      const before = `${["export const a = 1", "export const b = 2", "export const c = 3"].join("\n")}\n`
      const after = `${["export const a = 1", "export const b = 20", "export const c = 3", "export const d = 4"].join("\n")}\n`
      await p.evaluate(
        async ([before, after]) => {
          const el = document.createElement("div")
          el.id = "diff"
          el.style.cssText = "height:240px;margin:16px;border:1px solid var(--sp-line)"
          document.body.append(el)
          ;(window as any).__diff = await (window as any).__module.createDiffEditor(el, {
            original: before,
            modified: after,
            path: "/d.ts",
            label: "Diff",
          })
        },
        [before, after],
      )
      await p.locator("#diff .cm-mergeView").waitFor()
      expect((await p.evaluate(() => (window as any).__diff.changes())) === 2, "two changes")
      expect((await p.locator("#diff .cm-mergeViewEditor").count()) === 2, "not two sides")
      const bg = await p.evaluate(() => {
        const el = document.querySelector<HTMLElement>("#diff .cm-merge-b .cm-changedLine")
        return el ? getComputedStyle(el).backgroundColor : ""
      })
      expect(bg !== "" && bg !== "rgba(0, 0, 0, 0)", `a changed line has no colour: ${bg}`)
      if (shots) await p.screenshot({ path: join(out, "code-diff.png") })
      await p.evaluate(() => (window as any).__diff.setSideBySide(false))
      await p.locator("#diff .cm-mergeView").waitFor({ state: "detached" })
      await p.locator("#diff .cm-deletedChunk").first().waitFor()
      await p.evaluate(() => (window as any).__diff.setSides("x\n", "x\ny\n"))
      expect((await p.evaluate(() => (window as any).__diff.changes())) === 1, "one change")
      expect((await p.evaluate(() => (window as any).__diff.value())) === "x\ny\n", "the modified side is not the new text")
      await p.evaluate(() => {
        ;(window as any).__diff.destroy()
        document.getElementById("diff")!.remove()
      })
    },
  },
  {
    name: "a dropped connection to the language server is opened again, with the documents sent again",
    async run(p) {
      const before = { ...stats }
      await p.evaluate(async (port) => {
        const m = (window as any).__module
        ;(window as any).__states = []
        ;(window as any).__server = await m.attachLanguageServer({
          name: "fake",
          languages: ["typescript"],
          open: () => m.webSocketChannel(`ws://127.0.0.1:${port}/lsp`),
          reconnect: { delayMs: 50 },
          onState: (s: string) => (window as any).__states.push(s),
        })
      }, server.port)
      await p.waitForFunction(() => (window as any).__states.includes("ready"))
      expect(
        stats.initialize === before.initialize + 1 && stats.didOpen > before.didOpen,
        "the server was not started with the open file",
      )
      const opened = stats.didOpen
      for (const ws of sockets) ws.close()
      await p.waitForFunction(() => (window as any).__states.join() === "ready,reconnecting,ready", null, { timeout: 15000 })
      expect(stats.initialize === before.initialize + 2, `initialize ran ${stats.initialize - before.initialize} times`)
      expect(stats.didOpen > opened, "the open file was not sent again")
      await p.evaluate(() => (window as any).__server.dispose())
    },
  },
  {
    name: "the context menu has the editor's actions and the browser's own is left to the trigger",
    async run(p) {
      await p.locator(editorContent).click({ button: "right" })
      expect(
        (await p.evaluate(() => (window as any).__menu as string[])).join() === "open",
        "the context menu event didn't reach a trigger around the editor",
      )
      await p.keyboard.press("Control+A")
      const items = await p.evaluate(() => (window as any).__editor.menu().map((i: any) => i.label) as string[])
      expect(
        items.includes("Copy") && items.includes("Cut") && items.includes("Paste") && items.includes("Format document"),
        `menu: ${items.join()}`,
      )
    },
  },
]

let failed = 0
await p.goto(`http://127.0.0.1:${server.port}/`)
for (const c of cases.filter((c) => !process.env.ONLY || c.name.includes(process.env.ONLY) || c === cases[0])) {
  try {
    await c.run(p)
    console.log(`ok   ${c.name}`)
  } catch (e) {
    failed++
    console.log(`FAIL ${c.name}: ${e}`)
    await p.screenshot({ path: join(out, `code-${c.name.replace(/\W+/g, "-")}.png`) }).catch(() => {})
  }
}
if (shots) await p.screenshot({ path: join(out, "code-dark.png") })
if (errors.length) {
  failed++
  console.log(`FAIL errors on the page:\n${errors.join("\n")}`)
}
await browser.close()
server.stop(true)
process.exit(failed ? 1 : 0)
