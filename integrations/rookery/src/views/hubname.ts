// The hub's name in Sparrow, kept in the setting rookery.name. Sparrow shows it in place of "Sparrow" (docs/ui.md 5.4).

import { cell } from "@crow/kit"
import type { Value } from "../api"
import type { Ctx } from "./common"

const NS = "rookery"
const KEY = "rookery.name"

/** The text of a setting's value, or "". */
function text(v: Value | undefined): string {
  return v && v.variant === "text" && typeof v.value === "string" ? v.value.trim() : ""
}

/**
 * Reads the name, gives it to nameHub and offers to change it. Without nameHub (the console runs behind a peer
 * prefix, in another hub) the name can still be changed, but it names only this Rookery's own hub.
 */
export function hubName(ctx: Ctx, nameHub?: (name: string) => void) {
  const current = cell("")
  const set = (name: string) => {
    current.set(name)
    nameHub?.(name)
  }
  // The facets may not be known yet when the console registers; the overview reads the name again when shown.
  const refresh = () => {
    if (!ctx.api.has("rookery.settings")) return
    ctx.api.settings.get(NS, KEY).then(
      (s) => set(text(s.value)),
      () => {},
    )
  }
  refresh()
  return {
    refresh,
    /** The saved name, or "" for none. */
    name: () => current.get(),
    subscribe: current.subscribe,
    peek: current.peek,
    async rename() {
      const name = await ctx.ui.prompt<string>({
        title: "Name this hub",
        field: { key: "name", kind: "text", title: "Name" },
        value: current.peek(),
        confirm: "Save",
      })
      if (name === undefined) return
      const next = name.trim()
      try {
        if (next) await ctx.api.settings.set(NS, KEY, { variant: "text", value: next })
        else await ctx.api.settings.reset(NS, KEY)
        set(next)
      } catch (e) {
        ctx.ui.toast({ title: "Could not rename the hub", description: String((e as Error).message ?? e), tone: "danger" })
      }
    },
  }
}
