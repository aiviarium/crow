// What a page of a thing shares with its node's actions: the thing as last loaded, by id, so `actions(target)` can say
// what can be done with it, and a way to have the shell read those actions again after the thing changed.

import { cell } from "@crow/kit"
import { useSyncExternalStore } from "react"
import type { Ctx } from "./common"

/** Things by id, as the page last loaded them. */
export function thingCell<T>() {
  const c = cell<ReadonlyMap<string, T>>(new Map())
  return {
    get: (id: string) => c.get().get(id),
    set: (id: string, v: T | undefined) => {
      const m = new Map(c.peek())
      if (v === undefined) m.delete(id)
      else m.set(id, v)
      c.set(m)
    },
    /** Subscribes a component to one thing. */
    use: (id: string) => {
      const get = () => c.peek().get(id)
      return useSyncExternalStore(c.subscribe, get, get)
    },
  }
}

/** Has the shell read the shown page's actions again, after the thing they are about changed. */
export function redrawHead(ctx: Ctx) {
  ctx.ui.nav.refresh()
}
