// Settings the hub keeps for the person on behalf of the client, such as the navigation's arrangement: Rookery's
// user-scoped settings `rookery.ui.<key>`, offered to the shell as the capability sparrow.hub.prefs. Only the keys
// the hub declares are offered, so the shell keeps the rest on the device.

import type { HubPrefs } from "@crow/kit"
import type { Setting } from "../api"
import { fromValue, toValue } from "../value"
import type { Ctx } from "./common"

const NS = "rookery"
/** The settings of Rookery's namespace that are the client's. */
export const UI_PREFIX = "rookery.ui."

/** The client's keys a hub declares, for the person: those of `settings` under `UI_PREFIX` they may set. */
export function uiKeys(settings: readonly Setting[]): Set<string> {
  const out = new Set<string>()
  for (const s of settings) {
    if (!s.key.startsWith(UI_PREFIX)) continue
    const scopes = s.declaration?.scopes
    if (!scopes?.length || scopes.includes("user")) out.add(s.key.slice(UI_PREFIX.length))
  }
  return out
}

/** The person's settings for the client on this hub, for the keys it declares. */
export function hubPrefs(ctx: Ctx, keys: ReadonlySet<string>): HubPrefs {
  return {
    has: (key) => keys.has(key),
    async get(key) {
      if (!keys.has(key)) return undefined
      const s = await ctx.api.settings.get(NS, UI_PREFIX + key)
      return s.value === undefined ? undefined : fromValue(s.value)
    },
    async set(key, value) {
      if (!keys.has(key)) throw new Error(`The hub keeps no ${key} for you.`)
      await ctx.api.settings.set(NS, UI_PREFIX + key, toValue(value), { scope: "user" })
    },
  }
}

/**
 * Offers the person's settings on the capability bus while the hub declares any, reading what it declares again
 * when asked (on reconnecting). Returns `refresh` and the disposer.
 */
export function provideHubPrefs(ctx: Ctx, provide: (prefs: HubPrefs) => () => void) {
  let withdraw: (() => void) | undefined
  let asked = 0
  let shown = ""
  const refresh = () => {
    if (!ctx.api.has("rookery.settings")) return
    const n = ++asked
    ctx.api.settings.list(NS).then(
      (list) => {
        if (n !== asked) return
        const keys = uiKeys(list)
        const sig = [...keys].sort().join(",")
        if (sig === shown) return
        shown = sig
        withdraw?.()
        withdraw = keys.size ? provide(hubPrefs(ctx, keys)) : undefined
      },
      () => {},
    )
  }
  refresh()
  return {
    refresh,
    dispose() {
      asked++
      withdraw?.()
      withdraw = undefined
    },
  }
}
