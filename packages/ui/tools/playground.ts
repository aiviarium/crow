// bun run playground: the kit's playground (packages/shell) with Crow's parts and pages loaded. It serves the /lib
// tree of packages/web/lib.mjs, building the kit and the shell once if they have no build yet, plus
// dist/crow-playground.js, imported before the playground mounts, and
// ProseMirror (dist/pm) for the writing assistant's editor. Crow's pages
// are listed under Modules. Rebuilds Crow's bundle when a source changes and reloads the page.
// Options: --port <n> (default 7947), --no-watch.

import { existsSync, readFileSync, statSync, watch } from "node:fs"
import { extname, join, normalize, sep } from "node:path"
import { importMap, libTree, withImportMap } from "../../web/lib.mjs"
import { bundle, bundleProsemirror, prosemirrorImports } from "./bundle"
import { pkgDir } from "./solid"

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

async function ensureBuilt(): Promise<void> {
  for (const pkg of ["kit", "shell"]) {
    const dir = join(pkgDir, "..", pkg)
    if (existsSync(join(dir, "dist", pkg === "kit" ? "index.js" : "playground/index.html"))) continue
    console.log(`building ${dir}`)
    const p = Bun.spawn(["bun", "run", "build"], { cwd: dir, stdout: "inherit", stderr: "inherit" })
    if ((await p.exited) !== 0) throw new Error(`building packages/${pkg} failed`)
  }
}

function page(watching: boolean): string {
  const map = importMap()
  Object.assign(map.imports, prosemirrorImports("/crow/pm/"))
  const reload = watching ? `<script>new EventSource('/__reload').onmessage = () => location.reload();</script>` : ""
  return withImportMap(readFileSync(join(pkgDir, "..", "shell", "dist", "playground", "index.html"), "utf8"), map)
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
  await ensureBuilt()
  const tree = libTree() as [string, string][]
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
        return new Response(page(watching), {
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
      const file = path.startsWith("/crow/")
        ? fileIn(crowDist, path.slice("/crow/".length))
        : tree.reduce<string | undefined>(
            (found, [prefix, dir]) => found ?? (path.startsWith(prefix) ? fileIn(dir, path.slice(prefix.length)) : undefined),
            undefined,
          )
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
