// Test preload: a DOM (happy-dom) and .tsx through Solid's compiler. The kit comes from its sources in
// packages/kit (tsconfig.json's paths), compiled the same way.
// Run with Bun's browser conditions (bun run test), so Solid resolves to its browser build.

import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { plugin } from "bun"
import { solidTsx } from "../tools/solid"

GlobalRegistrator.register({ url: "http://localhost/", width: 1280, height: 800 })
plugin(solidTsx({ dev: true }))
