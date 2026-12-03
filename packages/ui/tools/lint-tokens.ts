// bun run lint:tokens: the kit's token lint over src/.

import { join } from "node:path"
import { pkgDir } from "./bundle"

const script = join(pkgDir, "..", "kit", "scripts", "lint-tokens.mjs")
const p = Bun.spawn(["node", script, join(pkgDir, "src")], { stdout: "inherit", stderr: "inherit" })
process.exit(await p.exited)
