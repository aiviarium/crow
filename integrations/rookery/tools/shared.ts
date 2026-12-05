// Build helpers for the integration modules.

import { existsSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

export const webDir = resolve(dirname(fileURLToPath(import.meta.url)), "..")

/**
 * A Rookery checkout, for the e2e dev hub and the permission-words test: $ROOKERY_DIR, else the deps/rookery
 * submodule; undefined when neither is there.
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
