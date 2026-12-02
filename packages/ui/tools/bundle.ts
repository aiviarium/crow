// Builds dist/crow-ui.js and dist/crow-playground.js. React, Base UI, Sparrow's client and @crow/kit stay imports so
// the page serves one copy of each; ProseMirror is left out.

import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

export const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), "..")

export const external = [
  "react",
  "react/*",
  "react-dom",
  "react-dom/*",
  "@base-ui/react",
  "@base-ui/react/*",
  "cmdk",
  "react-resizable-panels",
  "@crow/kit",
  "@crow/kit/*",
  "@aiviarium/sparrow",
  "@aiviarium/sparrow/*",
  "@aiviarium/sparrow-client",
  "@aiviarium/sparrow-client/*",
  "prosemirror-*",
]

const ENTRIES = { "crow-ui.js": "src/index.ts", "crow-playground.js": "src/playground/index.ts" }

/** Builds both bundles into dist/ and returns their paths. */
export async function bundle(opts: { minify?: boolean } = {}): Promise<string[]> {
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
      // The page's import map serves react/jsx-runtime only, never the development runtime.
      jsx: { runtime: "automatic", importSource: "react", development: false },
      define: { "process.env.NODE_ENV": '"production"' },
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

const PM = ["model", "state", "view"] as const

/**
 * Builds prosemirror-model, -state and -view into dist/pm/ as ES modules sharing their chunks, one copy of each, for
 * the playground's import map: the writing assistant's page draws a real editor with them.
 */
export async function bundleProsemirror(): Promise<string> {
  const out = join(pkgDir, "dist", "pm")
  const src = join(out, "src")
  mkdirSync(src, { recursive: true })
  const entries = PM.map((n) => {
    const f = join(src, `${n}.ts`)
    writeFileSync(f, `export * from "prosemirror-${n}"\n`)
    return f
  })
  const res = await Bun.build({
    entrypoints: entries,
    target: "browser",
    format: "esm",
    splitting: true,
    outdir: out,
    naming: "[name].[ext]",
  })
  if (!res.success) throw new Error(`building ProseMirror failed: ${res.logs.join("\n")}`)
  return out
}

/** The import map entries for dist/pm/ served at `base`. */
export const prosemirrorImports = (base: string): Record<string, string> =>
  Object.fromEntries(PM.map((n) => [`prosemirror-${n}`, `${base}${n}.js`]))

if (import.meta.main) {
  for (const p of await bundle()) console.log(`${p}: ${Bun.file(p).size} bytes`)
}
