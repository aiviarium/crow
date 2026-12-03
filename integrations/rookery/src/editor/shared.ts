// The editor module's ProseMirror, shared with the collab module: y-prosemirror has to use the field's copy, so the
// collab module is built without one (tools/bundle.ts points its prosemirror-* imports here) and reads it from a global.

import * as keymap from "prosemirror-keymap"
import * as model from "prosemirror-model"
import * as state from "prosemirror-state"
import * as view from "prosemirror-view"

/** Where the editor module leaves its ProseMirror for the collab module. */
export const SHARED_PROSEMIRROR = Symbol.for("rookery.console.editor/prosemirror")

/** The packages shared, by import specifier. */
export const sharedPackages = ["prosemirror-keymap", "prosemirror-model", "prosemirror-state", "prosemirror-view"] as const

/** Leaves this module's ProseMirror where the collab module looks for it. */
export function shareProsemirror(): void {
  const g = globalThis as Record<symbol, unknown>
  g[SHARED_PROSEMIRROR] ??= {
    "prosemirror-keymap": keymap,
    "prosemirror-model": model,
    "prosemirror-state": state,
    "prosemirror-view": view,
  }
}
