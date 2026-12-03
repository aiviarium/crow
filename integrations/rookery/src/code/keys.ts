// The shell listens for its keys on the window in the bubble phase, and Monaco stops each key it handles, so these
// bindings are removed from Monaco's table:
//   - Ctrl/Cmd+Shift+P and F1, Monaco's command palette: the shell's palette opens instead
//   - Ctrl/Cmd+K, which starts Monaco's chords and is the shell's palette key

interface Mods {
  CtrlCmd: number
  Shift: number
}
interface Codes {
  KeyP: number
  KeyK: number
  F1: number
}

/** Keybindings, in Monaco's numbers, that the editor gives up to the shell. */
export function reservedKeys(mod: Mods, code: Codes): number[] {
  return [mod.CtrlCmd | mod.Shift | code.KeyP, code.F1, mod.CtrlCmd | code.KeyK]
}
