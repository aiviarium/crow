// Crow's handle on the page's UI root, and the helper every crow.<name>@1 part is defined with.

import { root, UiHandle } from "@crow/kit"
import type { ComponentType } from "react"

/** The handle Crow's parts and playground pages are registered through. Its namespace is "crow". */
export const crow = new UiHandle(root, { owner: "@crow/ui", namespace: "crow" })

type PartName = `crow.${string}@${number}`

/**
 * Defines a Crow part: `impl` becomes the default layer of `name`, and the returned component draws whatever layer is
 * on top, so `ui.override(name, …)` replaces it everywhere.
 */
// biome-ignore lint/suspicious/noExplicitAny: props types are each part's own
export function part<P extends Record<string, any>>(name: PartName, impl: ComponentType<P>): ComponentType<P> {
  return crow.part<P>(name, impl)
}
