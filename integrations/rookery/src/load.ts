// Loading data into a view on @crow/kit's StoreHub: Loading draws the loading state, the failure with a retry, or
// the content.

import { cell, StoreHub, useVersion } from "@crow/kit"
import { useEffect, useRef } from "react"
import { describe } from "./rpc"

export interface Loaded<T> {
  /** The value when it is there, without waiting: undefined while it first loads or after a failed load. */
  value: () => T | undefined
  /** Whether the first load is on its way. */
  loading: () => boolean
  /** Why the last load failed. */
  error: () => string | undefined
  /** Loads again; done once the new value or failure is in. */
  reload: () => Promise<void>
  /** Sets the value without loading, after a change the view made itself. */
  set: (v: T) => void
  /** Subscribes a React component to state transitions. */
  subscribe: (listener: () => void) => () => void
  /** Monotonic version for useSyncExternalStore. */
  version: () => number
}

/**
 * Starts loading at once. A newer load wins over an older one still on its way. With `initial`, that is the value
 * until the load is in, so a view kept from before draws at once.
 */
export function load<T>(fetch: () => Promise<T>, initial?: T): Loaded<T> {
  const hub = new StoreHub()
  const val = cell<T | undefined>(initial, hub.notify)
  const err = cell<string | undefined>(undefined, hub.notify)
  const wait = cell<boolean>(initial === undefined, hub.notify)
  let seq = 0
  let hasValue = initial !== undefined

  const reload = async (): Promise<void> => {
    const n = ++seq
    if (!hasValue) wait.set(true)
    try {
      const v = await fetch()
      if (n !== seq) return
      hasValue = true
      err.set(undefined)
      val.set(v)
      wait.set(false)
    } catch (e) {
      if (n !== seq) return
      hasValue = false
      val.set(undefined)
      err.set(describe(e))
      wait.set(false)
    }
  }
  void reload()

  return {
    value: () => val.get(),
    loading: () => wait.get(),
    error: () => err.get(),
    reload,
    set: (v: T) => {
      seq++
      hasValue = true
      err.set(undefined)
      val.set(v)
      wait.set(false)
    },
    subscribe: hub.subscribe,
    version: hub.version,
  }
}

/**
 * Creates and subscribes to a Loaded store in a React component, reloading when `deps` change. `initial` is the value
 * it starts with while the first load is on its way (see `load`).
 */
export function useLoad<T>(fetch: () => Promise<T>, deps: readonly unknown[] = [], initial?: T): Loaded<T> {
  const fetchRef = useRef(fetch)
  fetchRef.current = fetch
  const storeRef = useRef<Loaded<T> | undefined>(undefined)
  if (!storeRef.current) storeRef.current = load(() => fetchRef.current(), initial)
  const store = storeRef.current
  useVersion(store)

  const prevDepsRef = useRef<readonly unknown[]>(deps)
  // Runs after every render and compares the caller's deps itself, as useEffect would; fetch is read from a ref.
  useEffect(() => {
    const prev = prevDepsRef.current
    const changed = prev.length !== deps.length || deps.some((d, i) => !Object.is(d, prev[i]))
    if (changed) {
      prevDepsRef.current = deps
      void store.reload()
    }
  })

  return store
}

/** Runs an action and says how it went, for buttons: the error as text, or undefined. */
export async function attempt(f: () => Promise<unknown>): Promise<string | undefined> {
  try {
    await f()
    return undefined
  } catch (e) {
    return describe(e)
  }
}
