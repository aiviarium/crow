// Builds dist/: crow-ui.js (the parts) and crow-playground.js (the parts and their playground pages), each one
// minified ES module. Solid, @solidjs/web, Sparrow's client and kit, and ui-sdk stay imports: the page that loads a
// bundle serves one copy of each (Sparrow's spec/ui.md 1). ProseMirror is in neither; the assistant's plugin
// (./editor-assistant) is used from source by whoever has an editor.

import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { pkgDir, solidTsx, syncKit } from "./solid"

export const external = [
  "solid-js",
  "solid-js/*",
  "@solidjs/web",
  "@solidjs/web/*",
  "@aiviarium/sparrow-client",
  "@aiviarium/sparrow-client/*",
  "@ui-sdk/*",
  "prosemirror-*",
]

const ENTRIES = { "crow-ui.js": "src/index.ts", "crow-playground.js": "src/playground/index.ts" }

/** Builds both bundles into dist/ and returns their paths. */
export async function bundle(opts: { minify?: boolean } = {}): Promise<string[]> {
  syncKit()
  const out = join(pkgDir, "dist")
  mkdirSync(out, { recursive: true })
  const paths: string[] = []
  for (const [name, entry] of Object.entries(ENTRIES)) {
    const res = await Bun.build({
      entrypoints: [join(pkgDir, entry)],
      target: "browser",
      format: "esm",
      minify: opts.minify ?? true,
      external,
      plugins: [solidTsx()],
    })
    if (!res.success) {
      for (const l of res.logs) console.error(l)
      throw new Error(`building ${entry} failed`)
    }
    const [js] = res.outputs
    if (!js || res.outputs.length !== 1) throw new Error(`expected one output for ${entry}, got ${res.outputs.length}`)
    const code = await js.text()
    const path = join(out, name)
    writeFileSync(path, code.endsWith("\n") ? code : `${code}\n`)
    paths.push(path)
  }
  return paths
}

if (import.meta.main) {
  for (const p of await bundle()) console.log(`${p}: ${Bun.file(p).size} bytes`)
}
