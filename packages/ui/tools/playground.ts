// bun run playground: Sparrow's UI playground with Crow's parts and pages loaded. It serves Sparrow's built client
// (client/dist and ts/dist of SPARROW_DIR, building the client once if it has no playground yet) the way Sparrow's
// own `npm run playground` does, plus dist/crow-playground.js, imported before the playground mounts, and
// ProseMirror (dist/pm) for the writing assistant's editor. Crow's pages
// are listed under Modules. Rebuilds Crow's bundle when a source changes and reloads the page.
// Options: --port <n> (default 7947), --no-watch.

import { existsSync, readFileSync, statSync, watch } from "node:fs"
import { extname, join, normalize, sep } from "node:path"
import { bundle, bundleProsemirror, prosemirrorImports } from "./bundle"
import { pkgDir, sparrowDir } from "./solid"

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".png": "image/png",
}

/** A file under `base` for a URL path, or undefined for anything outside it. */
function fileIn(base: string, rel: string): string | undefined {
  const p = normalize(join(base, decodeURIComponent(rel)))
  return p.startsWith(base + sep) && existsSync(p) && statSync(p).isFile() ? p : undefined
}

async function ensureSparrow(sparrow: string): Promise<{ dist: string; tsDist: string }> {
  const client = join(sparrow, "client")
  const dist = join(client, "dist")
  const tsDist = join(sparrow, "ts", "dist")
  if (!existsSync(join(tsDist, "index.js"))) throw new Error(`${tsDist} is not built: npm run build in Sparrow's ts/`)
  if (!existsSync(join(dist, "ui", "playground", "index.html"))) {
    console.log(`building Sparrow's client in ${client}`)
    const p = Bun.spawn(["npm", "run", "-s", "build"], { cwd: client, stdout: "inherit", stderr: "inherit" })
    if ((await p.exited) !== 0) throw new Error("building Sparrow's client failed")
  }
  return { dist, tsDist }
}

function page(dist: string, watching: boolean): string {
  const runtime = JSON.parse(readFileSync(join(dist, "runtime", "importmap.json"), "utf8")).imports as Record<string, string>
  const imports: Record<string, string> = {
    "@aiviarium/sparrow": "/lib/sparrow/index.js",
    "@aiviarium/sparrow/websocket": "/lib/sparrow/transport/websocket.js",
    "@aiviarium/sparrow/webtransport": "/lib/sparrow/transport/webtransport.js",
    "@aiviarium/sparrow-client": "/lib/sparrow-client/index.js",
    "@aiviarium/sparrow-client/ui": "/lib/sparrow-client/ui/hub-ui.js",
    ...prosemirrorImports("/crow/pm/"),
  }
  for (const [spec, rel] of Object.entries(runtime)) imports[spec] = `/lib/sparrow-client/runtime/${rel.replace(/^\.\//, "")}`
  const reload = watching ? `<script>new EventSource('/__reload').onmessage = () => location.reload();</script>` : ""
  return readFileSync(join(dist, "ui", "playground", "index.html"), "utf8")
    .replace(/(<script type="importmap">)[\s\S]*?(<\/script>)/, `$1${JSON.stringify({ imports })}$2`)
    .replace("<title>Sparrow UI playground</title>", "<title>Crow UI playground</title>")
    .replace(/import \{ mountPlayground \}/, "await import('/crow/crow-playground.js');\n      import { mountPlayground }")
    .replace("</body>", `${reload}</body>`)
}

export interface Playground {
  url: string
  stop: () => void
}

/** Builds Crow's bundle and serves the playground on 127.0.0.1:`port` (0 picks a free port). */
export async function startPlayground(opts: { port?: number; watch?: boolean } = {}): Promise<Playground> {
  const watching = opts.watch ?? false
  const { dist, tsDist } = await ensureSparrow(sparrowDir())
  await bundle({ minify: false })
  await bundleProsemirror()
  const crowDist = join(pkgDir, "dist")
  const clients = new Set<ReadableStreamDefaultController<Uint8Array>>()
  const enc = new TextEncoder()

  const server = Bun.serve({
    port: opts.port ?? 7947,
    hostname: "127.0.0.1",
    fetch(req) {
      const path = new URL(req.url).pathname
      if (path === "/" || path === "/playground") return Response.redirect("/playground/", 302)
      if (path === "/playground/" || path === "/playground/index.html")
        return new Response(page(dist, watching), {
          headers: { "Content-Type": TYPES[".html"] ?? "", "Cache-Control": "no-cache" },
        })
      if (path === "/__reload" && watching) {
        let me: ReadableStreamDefaultController<Uint8Array>
        const body = new ReadableStream<Uint8Array>({
          start(c) {
            me = c
            clients.add(c)
            c.enqueue(enc.encode(": hello\n\n"))
          },
          cancel() {
            clients.delete(me)
          },
        })
        return new Response(body, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" } })
      }
      const file = path.startsWith("/lib/sparrow-client/")
        ? fileIn(dist, path.slice("/lib/sparrow-client/".length))
        : path.startsWith("/lib/sparrow/")
          ? fileIn(tsDist, path.slice("/lib/sparrow/".length))
          : path.startsWith("/crow/")
            ? fileIn(crowDist, path.slice("/crow/".length))
            : undefined
      if (!file) return new Response("not found", { status: 404 })
      return new Response(Bun.file(file), {
        headers: { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream", "Cache-Control": "no-cache" },
      })
    },
  })

  let watcher: ReturnType<typeof watch> | undefined
  if (watching) {
    let timer: ReturnType<typeof setTimeout> | undefined
    watcher = watch(join(pkgDir, "src"), { recursive: true }, () => {
      clearTimeout(timer)
      timer = setTimeout(async () => {
        try {
          await bundle({ minify: false })
          for (const c of clients) c.enqueue(enc.encode("data: reload\n\n"))
        } catch (e) {
          console.error(e)
        }
      }, 150)
    })
  }
  return {
    url: `http://127.0.0.1:${server.port}/playground/`,
    stop: () => {
      watcher?.close()
      server.stop(true)
    },
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const i = args.indexOf("--port")
  const port = i >= 0 ? Number(args[i + 1]) : Number(process.env.PORT) || 7947
  const watching = !args.includes("--no-watch")
  const pg = await startPlayground({ port, watch: watching })
  console.log(`crow playground: ${pg.url}${watching ? " (rebuilds on change)" : ""}`)
}
