// Building and testing the package: .tsx through Solid's compiler (it keeps the types, which Bun then strips). The
// kit comes from its sources in ../kit through tsconfig.json's paths.

import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { transform } from "@solidjs/compiler"
import type { BunPlugin } from "bun"

export const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), "..")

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
