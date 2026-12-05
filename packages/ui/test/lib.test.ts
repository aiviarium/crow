// @crow/ui as the page serves it (dist/lib): one module per entry the integrations import, sharing one copy of the
// parts.

import { afterAll, describe, expect, test } from "bun:test"
import { readdirSync, readFileSync, rmSync } from "node:fs"
import { join, relative } from "node:path"
import { bundleLib, LIB_ENTRIES, pkgDir } from "../tools/bundle"

const out = join(pkgDir, "dist", "lib-test")
afterAll(() => rmSync(out, { recursive: true, force: true }))

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith(".js") ? [join(dir, e.name)] : [],
  )

/** Every @crow/ui specifier the integrations' sources import. */
function imported(): Set<string> {
  const found = new Set<string>()
  const root = join(pkgDir, "..", "..", "integrations")
  for (const integration of readdirSync(root)) {
    const src = join(root, integration, "src")
    let all: string[]
    try {
      all = readdirSync(src, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile() && /\.tsx?$/.test(e.name))
        .map((e) => join(e.parentPath, e.name))
    } catch {
      continue
    }
    for (const f of all) for (const m of readFileSync(f, "utf8").matchAll(/from "(@crow\/ui(?:\/[^"]+)?)"/g)) found.add(m[1]!)
  }
  return found
}

describe("@crow/ui as the page serves it", () => {
  test("names every entry the integrations import, since they leave @crow/ui to the page", () => {
    const named = new Set(Object.keys(LIB_ENTRIES).map((n) => (n === "index" ? "@crow/ui" : `@crow/ui/${n}`)))
    const missing = [...imported()].filter((s) => !named.has(s))
    expect(missing).toEqual([])
  })

  test("the entries share their chunks: each part is defined once", async () => {
    await bundleLib(out)
    const map = JSON.parse(readFileSync(join(out, "importmap.json"), "utf8")).imports as Record<string, string>
    expect(Object.keys(map).sort()).toEqual(["@crow/ui", "@crow/ui/chat", "@crow/ui/code", "@crow/ui/composer"])
    for (const rel of Object.values(map)) expect(files(out).map((f) => `./${relative(out, f)}`)).toContain(rel)
    // The handle every part registers through, and one part of each subpath.
    for (const needle of ['"@crow/ui"', '"crow.chat-message@1"', '"crow.diff-view@1"']) {
      const holding = files(out).filter((f) => readFileSync(f, "utf8").includes(needle))
      expect({ needle, count: holding.length }).toEqual({ needle, count: 1 })
    }
  })
})
