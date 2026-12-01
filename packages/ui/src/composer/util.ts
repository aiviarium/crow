// Small helpers of the composer's own.

import { type Accessor, createSignal, untrack } from "solid-js"

/**
 * A value that is controlled while `value()` is not undefined and local otherwise. Returns the current value and a
 * setter that also calls `onChange`. The default is read once: a later change to it must not replace what the person
 * chose.
 */
export function createControllable<T>(options: {
  value: Accessor<T | undefined>
  defaultValue: T
  onChange?: (next: T) => void
}): [Accessor<T>, (next: T) => void] {
  // biome-ignore lint/complexity/noBannedTypes: the signature of createSignal excludes callables
  type Plain = Exclude<T, Function>
  const [local, setLocal] = createSignal<T>(untrack(() => options.defaultValue) as Plain)
  const current = () => {
    const controlled = options.value()
    return controlled === undefined ? local() : controlled
  }
  const set = (next: T) => {
    if (untrack(options.value) === undefined) setLocal(() => next as Plain)
    options.onChange?.(next)
  }
  return [current, set]
}
