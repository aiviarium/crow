// Small helpers of the code area.

import { useCallback, useRef, useState } from "react"

/**
 * A value the caller may control: `value` while it is defined, else the part's own state, started from `initial`.
 * `set` updates the own state and tells the caller.
 */
export function useControllable<T>(value: T | undefined, initial: T | (() => T), onChange?: (v: T) => void): [T, (v: T) => void] {
  const [own, setOwn] = useState<T>(initial)
  const controlled = value !== undefined
  const controlledRef = useRef(controlled)
  controlledRef.current = controlled
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const current = controlled ? value : own
  const set = useCallback((v: T) => {
    if (!controlledRef.current) setOwn(v)
    onChangeRef.current?.(v)
  }, [])
  return [current, set]
}

/** A file's path from a parsed patch: the new path, or the old one for a deleted file. */
export function pathOf(file: { oldPath?: string; newPath?: string }): string | undefined {
  return file.newPath && file.newPath !== "/dev/null" ? file.newPath : file.oldPath
}
