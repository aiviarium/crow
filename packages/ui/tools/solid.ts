// Building and testing the package: .tsx through Solid's compiler (it keeps the types, which Bun then strips), and a
// copy of the UI kit's sources from Sparrow's client for tests and the type check, as Rookery's web module does.

import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { transform } from "@solidjs/compiler"
import type { BunPlugin } from "bun"

export const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), "..")

const hasKit = (dir: string) => existsSync(join(dir, "client", "src", "ui", "kit", "index.ts"))

/**
 * Sparrow's checkout: $SPARROW_DIR, else a `sparrow` directory next to the Crow checkout, found by walking up (so it
 * works from a worktree under .claude/worktrees too).
 */
export function sparrowDir(): string {
  const env = process.env.SPARROW_DIR
  if (env) {
    if (!hasKit(env)) throw new Error(`SPARROW_DIR=${env} has no client/src/ui/kit`)
    return realpathSync(env)
  }
  for (let dir = pkgDir; dir !== dirname(dir); dir = dirname(dir)) {
    const candidate = join(dirname(dir), "sparrow")
    if (hasKit(candidate)) return realpathSync(candidate)
  }
  throw new Error("Sparrow's checkout is not next to Crow's; check it out as ../sparrow or set SPARROW_DIR")
}

/** Compiles .tsx with Solid 2's compiler for @solidjs/web; dev adds Solid's development checks. */
export function solidTsx(opts: { dev?: boolean } = {}): BunPlugin {
  return {
    name: "solid-tsx",
    setup(build) {
      build.onLoad({ filter: /\.tsx$/ }, async ({ path }) => {
        const source = await Bun.file(path).text()
        const out = transform(source, { filename: path, generate: "dom", moduleName: "@solidjs/web", dev: !!opts.dev })
        return { contents: out.code, loader: "ts" }
      })
    },
  }
}

/**
 * Copies the UI kit's sources (spec/ui.md) from Sparrow's client into .kit, where tests and tsc resolve
 * @aiviarium/sparrow-client/ui. A copy, not a path, so the kit imports this package's Solid and ui-sdk: a page serves
 * one copy of each (spec/ui.md 1), and two in a test would not share their reactivity. It also writes
 * .kit/tsconfig.json with the paths to Sparrow's client and protocol package, which tsconfig.json extends. Written
 * again only when Sparrow's sources change.
 */
export function syncKit(): string {
  const sparrow = sparrowDir()
  const src = join(sparrow, "client", "src", "ui")
  const kitDir = join(pkgDir, ".kit")
  const dst = join(kitDir, "ui")
  const stamp = join(kitDir, "from")
  const files = ["kit", "common.ts", "icon-data.ts", "sparrow-ui.css", "tokens.css"]
  const sig = files
    .flatMap((f) => {
      const p = join(src, f)
      if (!/\.(ts|css)$/.test(f)) return [...new Bun.Glob("**/*").scanSync(p)].sort().map((x) => join(p, x))
      return [p]
    })
    .map((p) => `${p}:${Bun.hash(readFileSync(p)).toString(16)}`)
    .join("\n")
    .concat("\nshim 2")
  if (existsSync(stamp) && readFileSync(stamp, "utf8") === sig) return dst
  rmSync(kitDir, { recursive: true, force: true })
  mkdirSync(dst, { recursive: true })
  for (const f of files) cpSync(join(src, f), join(dst, f), { recursive: true })
  // The kit names the client's hull for a type only.
  writeFileSync(join(kitDir, "hull.ts"), 'export type { ModuleHost } from "@aiviarium/sparrow-client"\n')
  writeFileSync(
    join(kitDir, "tsconfig.json"),
    `${JSON.stringify(
      {
        compilerOptions: {
          paths: {
            "@aiviarium/sparrow-client": [join(sparrow, "client", "src", "index.ts")],
            "@aiviarium/sparrow-client/ui": [join(dst, "kit", "index.ts")],
            "@aiviarium/sparrow": [join(sparrow, "ts", "src", "index.ts")],
          },
        },
      },
      null,
      2,
    )}\n`,
  )
  writeFileSync(stamp, sig)
  return dst
}
