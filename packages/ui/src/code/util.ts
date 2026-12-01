// Small helpers of the code area.

import { createSignal, untrack } from "solid-js"

/**
 * A value the caller may control: `value()` while it is defined, else the part's own state, started from `initial`.
 * `set` updates the own state and tells the caller.
 */
export function controllable<T>(
  value: () => T | undefined,
  initial: () => T,
  onChange?: () => ((v: T) => void) | undefined,
): [() => T, (v: T) => void] {
  // biome-ignore lint/complexity/noBannedTypes: the type createSignal asks for, so a function is not taken as a compute
  const [own, setOwn] = createSignal<T>(untrack(() => value() ?? initial()) as Exclude<T, Function>)
  const get = () => value() ?? own()
  const set = (v: T) => {
    setOwn(() => v)
    onChange?.()?.(v)
  }
  return [get, set]
}

/** A file's path from a parsed patch: the new path, or the old one for a deleted file. */
export function pathOf(file: { oldPath?: string; newPath?: string }): string | undefined {
  return file.newPath && file.newPath !== "/dev/null" ? file.newPath : file.oldPath
}
