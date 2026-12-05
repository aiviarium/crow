// The code module, loaded lazily: the console provides the editor stack of @crow/ui/code under its facet.

import type { ModuleHost } from "@aiviarium/sparrow-client"
import { codeModule } from "@crow/ui/code"
import { codeKey } from "./code"

export default function register(host: ModuleHost): void {
  host.provide(codeKey(host.module.facet), codeModule)
}
