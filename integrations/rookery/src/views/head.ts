// A thing's last-loaded value by id, so a node's `actions(target)` can read it, and a way to redraw those actions.

import type { Ctx } from "@crow/console/common"
import { cell } from "@crow/kit"
import { useSyncExternalStore } from "react"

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
