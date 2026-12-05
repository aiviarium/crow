// Settings the hub keeps for the person on behalf of the client, such as the navigation's arrangement and the layouts
// of their dashboards, offered to the shell as the capability sparrow.hub.prefs. Rookery keeps a client's values as
// opaque JSON under keys the client picks behind its generic `client.` prefix; Crow's are `client.crow.<key>`. The
// person's own value is at user scope, theirs in a space at member scope, and a space's shared one at space scope. A
// hub that keeps no client values says so on the first read, and the shell keeps them on the device.

import type { SettingScope } from "@crow/console/api"
import { fromValue, toValue } from "@crow/console/value"
import { type HubPrefs, NAV_PREFS_KEY, type PrefsAt } from "@crow/kit"
import type { Ctx } from "../ctx"

const NS = "magpie"
/** Rookery's prefix for the values clients keep, which its Settings pages don't list. */
export const CLIENT_PREFIX = "client."
/** Crow's keys under it. */
export const CROW_PREFIX = `${CLIENT_PREFIX}crow.`

/** The scope a value lives at: the space's shared one, the person's in a space, or the person's own. */
const scopeOf = (at?: PrefsAt): SettingScope => (at?.shared ? "space" : at?.space ? "member" : "user")

/** The person's values for the client on this hub. A value in a space needs the space. */
export function hubPrefs(ctx: Ctx): HubPrefs {
  const has = (_key: string, at?: PrefsAt) => scopeOf(at) === "user" || !!at?.space
  const layer = (at?: PrefsAt) => ({ scope: scopeOf(at), ...(at?.space ? { space: at.space } : {}) })
  return {
    has,
    async get(key, at) {
      if (!has(key, at)) return undefined
      const s = await ctx.api.settings.get(NS, CROW_PREFIX + key, at?.space ? { space: at.space } : {})
      if (at?.shared) {
        const v = s.layers?.find((l) => l.scope === "space" && l.space === at.space && l.set)?.value
        return v === undefined ? undefined : fromValue(v)
      }
      return s.value === undefined ? undefined : fromValue(s.value)
    },
    async set(key, value, at) {
      if (!has(key, at)) throw new Error(`The hub keeps no ${key} there for you.`)
      await ctx.api.settings.set(NS, CROW_PREFIX + key, toValue(value), layer(at))
    },
    async reset(key, at) {
      if (!has(key, at)) return
      await ctx.api.settings.reset(NS, CROW_PREFIX + key, layer(at))
    },
  }
}

/**
 * Offers the person's values on the capability bus while the hub keeps them: a read of the navigation's key answers
 * (with nothing set, or a value) where Rookery has its client prefix, and fails where it doesn't. Asks again when told
 * (on reconnecting). Returns `refresh` and the disposer.
 */
export function provideHubPrefs(ctx: Ctx, provide: (prefs: HubPrefs) => () => void) {
  let withdraw: (() => void) | undefined
  let asked = 0
  const refresh = () => {
    if (!ctx.api.has("magpie.settings")) return
    const n = ++asked
    ctx.api.settings.get(NS, CROW_PREFIX + NAV_PREFS_KEY, {}).then(
      () => {
        if (n === asked && !withdraw) withdraw = provide(hubPrefs(ctx))
      },
      () => {
        if (n !== asked) return
        withdraw?.()
        withdraw = undefined
      },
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
