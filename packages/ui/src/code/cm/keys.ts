// The shell listens for its keys on the window in the bubble phase, and an editor that handles a key prevents its
// default, which the shell reads as taken: so the editor gives these up.
//   - Ctrl/Cmd+Shift+P and F1: the shell's palette
//   - Ctrl/Cmd+K: the shell's palette key too

import type { KeyBinding } from "@codemirror/view"

const RESERVED = new Set(["Mod-Shift-p", "Mod-Shift-P", "F1", "Mod-k", "Ctrl-k"])

/** The bindings without the keys the shell owns. */
export function withoutReserved(bindings: readonly KeyBinding[]): KeyBinding[] {
  return bindings.filter((b) => ![b.key, b.mac, b.win, b.linux].some((k) => k !== undefined && RESERVED.has(k)))
}
