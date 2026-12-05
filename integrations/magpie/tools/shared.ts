// Build helpers and the shared ProseMirror plugin for Magpie's modules.

import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import type { BunPlugin } from "bun"

export const webDir = resolve(dirname(fileURLToPath(import.meta.url)), "..")

// A build plugin for the collab module: its prosemirror-* imports become reads of the editor module's copy
// (src/editor/shared.ts), so the module carries no ProseMirror of its own.

const PACKAGES = ["prosemirror-keymap", "prosemirror-model", "prosemirror-state", "prosemirror-view"]

export function sharedProsemirror(): BunPlugin {
  return {
    name: "magpie-shared-prosemirror",
    setup(build) {
      build.onResolve({ filter: /^prosemirror-(keymap|model|state|view)$/ }, (args) => ({
        path: args.path,
        namespace: "mp-shared",
      }))
      build.onLoad({ filter: /.*/, namespace: "mp-shared" }, async (args) => {
        if (!PACKAGES.includes(args.path)) throw new Error(`not shared: ${args.path}`)
        const names = Object.keys(await import(args.path)).filter((n) => n !== "default" && /^[A-Za-z_$][\w$]*$/.test(n))
        const lines = [
          `const pm = globalThis[Symbol.for("magpie.editor/prosemirror")]?.[${JSON.stringify(args.path)}]`,
          `if (!pm) throw new Error("the collab module needs the editor module loaded first")`,
          ...names.map((n) => `export const ${n} = pm.${n}`),
        ]
        return { contents: lines.join("\n"), loader: "js" }
      })
    },
  }
}
