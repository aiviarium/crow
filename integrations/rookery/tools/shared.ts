// Build helpers and shared ProseMirror plugin for the integration modules.

import { existsSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import type { BunPlugin } from "bun"

export const webDir = resolve(dirname(fileURLToPath(import.meta.url)), "..")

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

// A build plugin for the collab module: its prosemirror-* imports become reads of the editor module's copy
// (src/editor/shared.ts), so the module carries no ProseMirror of its own.

const PACKAGES = ["prosemirror-keymap", "prosemirror-model", "prosemirror-state", "prosemirror-view"]

export function sharedProsemirror(): BunPlugin {
  return {
    name: "rookery-shared-prosemirror",
    setup(build) {
      build.onResolve({ filter: /^prosemirror-(keymap|model|state|view)$/ }, (args) => ({
        path: args.path,
        namespace: "rk-shared",
      }))
      build.onLoad({ filter: /.*/, namespace: "rk-shared" }, async (args) => {
        if (!PACKAGES.includes(args.path)) throw new Error(`not shared: ${args.path}`)
        const names = Object.keys(await import(args.path)).filter((n) => n !== "default" && /^[A-Za-z_$][\w$]*$/.test(n))
        const lines = [
          `const pm = globalThis[Symbol.for("rookery.console.editor/prosemirror")]?.[${JSON.stringify(args.path)}]`,
          `if (!pm) throw new Error("the collab module needs the editor module loaded first")`,
          ...names.map((n) => `export const ${n} = pm.${n}`),
        ]
        return { contents: lines.join("\n"), loader: "js" }
      })
    },
  }
}
