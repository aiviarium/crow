// A module's lazy part (the editor stacks), loaded once, the first time a view needs it, and tried again after a
// failure.

import type { ModuleHost } from "@aiviarium/sparrow-client"

/** Loads the lazy module `id`, after `before`, and gives what it provides under `key`. */
export function lazyModule<T>(host: ModuleHost, id: string, key: string, before?: () => Promise<unknown>): () => Promise<T> {
  let p: Promise<T> | undefined
  return () => {
    if (!p) {
      p = (async () => {
        await before?.()
        await host.loadLazy(id)
        const m = host.get<T>(key)
        if (!m) throw new Error(`the module ${id} loaded but offers nothing under ${key}`)
        return m
      })()
      p.catch(() => {
        p = undefined
      })
    }
    return p
  }
}
