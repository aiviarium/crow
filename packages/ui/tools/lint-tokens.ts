// bun run lint:tokens: Sparrow's token lint over src/, so Crow's CSS and parts use --sp-* tokens, never literal
// colours, radii or font sizes.

import { join } from "node:path"
import { pkgDir, sparrowDir } from "./solid"

const script = join(sparrowDir(), "client", "scripts", "lint-tokens.mjs")
const p = Bun.spawn(["node", script, join(pkgDir, "src")], { stdout: "inherit", stderr: "inherit" })
process.exit(await p.exited)
