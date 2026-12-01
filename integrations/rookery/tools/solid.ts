// Building and testing the module: .tsx through Solid's compiler (it keeps the types, which Bun then strips).

import { existsSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { transform } from "@solidjs/compiler"
import type { BunPlugin } from "bun"

export const webDir = resolve(dirname(fileURLToPath(import.meta.url)), "..")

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
 * A Rookery checkout, for what needs Rookery's Go side: the end-to-end tests' dev hub (rookery/cmd/webdev) and the
 * test that checks the permission words against Rookery's. $ROOKERY_DIR, else the deps/rookery submodule. Undefined
 * when there is neither (the submodule not checked out).
 */
export function rookeryDir(): string | undefined {
  const isRookery = (dir: string) => existsSync(join(dir, "rookery", "cmd", "webdev"))
  const env = process.env.ROOKERY_DIR
  if (env) {
    if (!isRookery(env)) throw new Error(`ROOKERY_DIR=${env} is not a Rookery checkout (no rookery/cmd/webdev)`)
    return resolve(env)
  }
  const submodule = resolve(webDir, "..", "..", "deps", "rookery")
  return isRookery(submodule) ? submodule : undefined
}

/** A package's directory in the nearest node_modules up from here (the workspace hoists most to the root). */
export function nodeModule(name: string): string {
  for (let dir = webDir; dir !== dirname(dir); dir = dirname(dir)) {
    const p = join(dir, "node_modules", name)
    if (existsSync(join(p, "package.json"))) return p
  }
  throw new Error(`${name} is not installed: bun install at the repository root`)
}
