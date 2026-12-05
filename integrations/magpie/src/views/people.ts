// People as a rich-text field's mention source, mentioned as user://<hex id>, the URI the documents' index reads.

import type { User } from "@crow/console/api"
import { avatarUrl } from "../avatar"
import type { Ctx } from "../ctx"
import type { Mentionable, MentionSource } from "../editor/api"

/** A person's entity URI. */
export const userUri = (id: string) => `user://${id.replace(/-/g, "").toLowerCase()}`

/** What a mention shows of a person. */
export function mentionable(u: User, picture?: (blob: string) => Promise<string | undefined>): Mentionable {
  return {
    uri: userUri(u.id),
    label: u.name || u.handle || u.login || "Someone",
    detail: u.handle ? `@${u.handle}` : u.email,
    picture: u.avatar && picture ? () => picture(u.avatar!) : undefined,
  }
}

/**
 * People the field may mention, as the hub finds them by handle, name or email. People who can't sign in are left
 * out. `picture` turns a person's avatar blob into a URL to draw; by default their picture is read from the hub's blobs.
 */
export function peopleSource(ctx: Ctx, picture?: (blob: string) => Promise<string | undefined>): MentionSource | undefined {
  if (!ctx.api.has("magpie.users")) return undefined
  picture ??= ctx.api.has("magpie.blobs") ? (blob) => avatarUrl(ctx.api, blob) : undefined
  return {
    name: "People",
    async search(query) {
      const q = query.trim()
      if (!q) return []
      const found = await ctx.api.users.search(q, 8)
      return found.filter((u) => !u.disabled).map((u) => mentionable(u, picture))
    },
  }
}
