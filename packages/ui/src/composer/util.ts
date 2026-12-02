// Small helpers of the composer's own.

import { useCallback, useRef, useState } from "react"

/**
 * A value that is controlled while `value` is not undefined and local otherwise. Returns the current value and a
 * setter that also calls `onChange`. The default is read once: a later change to it must not replace what the person
 * chose.
 */
export function useControllable<T>(options: {
  value: T | undefined
  defaultValue: T
  onChange?: (next: T) => void
}): [T, (next: T) => void] {
  const [local, setLocal] = useState<T>(() => options.defaultValue)
  const controlled = options.value !== undefined
  const controlledRef = useRef(controlled)
  controlledRef.current = controlled
  const onChangeRef = useRef(options.onChange)
  onChangeRef.current = options.onChange
  const current = controlled ? (options.value as T) : local
  const set = useCallback((next: T) => {
    if (!controlledRef.current) setLocal(next)
    onChangeRef.current?.(next)
  }, [])
  return [current, set]
}
