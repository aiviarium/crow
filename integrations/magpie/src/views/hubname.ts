// The hub's name, kept in the setting magpie.name; the shell shows it in place of "Sparrow". It is edited with the
// other settings of Magpie's namespace.

import type { Value } from "@crow/console/api"
import type { Ctx } from "../ctx"

const NS = "magpie"
const KEY = "magpie.name"

/** The text of a setting's value, or "". */
function text(v: Value | undefined): string {
  return v && v.variant === "text" && typeof v.value === "string" ? v.value.trim() : ""
}

/**
 * Reads the name and gives it to nameHub, now and on refresh. Without nameHub (Magpie runs behind a peer prefix, in
 * another hub) there is nothing to name.
 */
export function hubName(ctx: Ctx, nameHub?: (name: string) => void) {
  const refresh = () => {
    if (!nameHub || !ctx.api.has("magpie.settings")) return
    ctx.api.settings.get(NS, KEY).then(
      (s) => nameHub(text(s.value)),
      () => {},
    )
  }
  refresh()
  return { refresh }
}
