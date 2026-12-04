// Settings the hub keeps for the person on behalf of the client, such as the navigation's arrangement and the layouts
// of their dashboards: Rookery's settings `rookery.ui.<key>`, offered to the shell as the capability
// sparrow.hub.prefs. The person's own value is their user setting, theirs in a space their member setting, and a
// space's shared one its space setting; only what Rookery declares is offered, so the shell keeps the rest on the
// device.

import type { HubPrefs, PrefsAt } from "@crow/kit"
import type { Setting, SettingScope } from "../api"
import { fromValue, toValue } from "../value"
import type { Ctx } from "./common"

const NS = "rookery"
/** The settings of Rookery's namespace that are the client's. */
export const UI_PREFIX = "rookery.ui."

/** Where a setting may be set when its declaration names no scopes. */
const UNLISTED: SettingScope[] = ["global", "space", "user", "member"]

/** The client's keys a hub declares, with the scopes each may be set at. */
export function uiKeys(settings: readonly Setting[]): Map<string, SettingScope[]> {
  const out = new Map<string, SettingScope[]>()
  for (const s of settings) {
    if (!s.key.startsWith(UI_PREFIX)) continue
    const scopes = s.declaration?.scopes?.length ? s.declaration.scopes : UNLISTED
    out.set(s.key.slice(UI_PREFIX.length), scopes)
  }
  return out
}

/** The scope a value lives at: the space's shared one, the person's in a space, or the person's own. */
const scopeOf = (at?: PrefsAt): SettingScope => (at?.shared ? "space" : at?.space ? "member" : "user")

/** The person's settings for the client on this hub, for the keys it declares. */
export function hubPrefs(ctx: Ctx, keys: ReadonlyMap<string, readonly SettingScope[]>): HubPrefs {
  const has = (key: string, at?: PrefsAt) => !!keys.get(key)?.includes(scopeOf(at)) && (scopeOf(at) === "user" || !!at?.space)
  const layer = (at?: PrefsAt) => ({ scope: scopeOf(at), ...(at?.space ? { space: at.space } : {}) })
  return {
    has,
    async get(key, at) {
      if (!has(key, at)) return undefined
      const s = await ctx.api.settings.get(NS, UI_PREFIX + key, at?.space ? { space: at.space } : {})
      if (at?.shared) {
        const v = s.layers?.find((l) => l.scope === "space" && l.space === at.space && l.set)?.value
        return v === undefined ? undefined : fromValue(v)
      }
      return s.value === undefined ? undefined : fromValue(s.value)
    },
    async set(key, value, at) {
      if (!has(key, at)) throw new Error(`The hub keeps no ${key} there for you.`)
      await ctx.api.settings.set(NS, UI_PREFIX + key, toValue(value), layer(at))
    },
    async reset(key, at) {
      if (!has(key, at)) return
      await ctx.api.settings.reset(NS, UI_PREFIX + key, layer(at))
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
        const sig = JSON.stringify([...keys].sort())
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
