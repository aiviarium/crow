// Crow's handle on the page's UI root, and the helper every part is defined with. Parts are named crow.<name>@1
// (spec/ui.md 2.1): a shell may override any of them, as it may the kit's.

import { root, UiHandle } from "@aiviarium/sparrow-client/ui"
import type { Component } from "solid-js"

/** The handle Crow's parts and playground pages are registered through. Its namespace is "crow". */
export const crow = new UiHandle(root, { owner: "@crow/ui", namespace: "crow" })

type PartName = `crow.${string}@${number}`

/**
 * Defines a Crow part: `impl` becomes the default layer of `name`, and the returned component draws whatever layer is
 * on top, so `ui.override(name, …)` replaces it everywhere.
 */
// biome-ignore lint/suspicious/noExplicitAny: props types are each part's own
export function part<P extends Record<string, any>>(name: PartName, impl: Component<P>): Component<P> {
  return crow.part<P>(name, impl)
}
