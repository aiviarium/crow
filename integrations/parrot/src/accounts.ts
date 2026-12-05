// Whose account an agent runs on, and what its provider's terms let unattended sessions do with it. Pure: the views
// read the agent as Providers.list reported it and say what the service said.

import type { Provider } from "@aiviarium/parrot-api"

/**
 * Whether the agent runs on a person's account (a subscription) as far as the service tells. A credential it doesn't
 * name counts as an account, and one that isn't named at all counts as one only when a sign-in recorded its owner.
 */
export function onAccount(p: Pick<Provider, "credential" | "owner"> | undefined): boolean {
  if (!p) return false
  if (p.credential) return p.credential !== "apiKey"
  return !!p.owner
}

/** Who signed in to the account the agent runs on, when the agent reports one. */
export const ownerOf = (p: Pick<Provider, "owner"> | undefined): string | undefined => p?.owner || undefined

/** The account as a short phrase: "your account", or "Ada's account" by the name the people give. */
export function accountOf(owner: string, me: string | undefined, name: (principal: string) => string): string {
  return me && owner === me ? "your account" : `${name(owner)}'s account`
}

/** What the person may do about an unattended session on an agent that runs on an account. */
export type Automation =
  /** The agent runs on an API key, or on nothing the terms care about. */
  | "free"
  /** The terms allow a subscription for its owner's own work, and the person is the owner: they may choose it. */
  | "choice"
  /** The start would fail: the terms keep automation to API keys, or the account is another person's. */
  | "blocked"

export function automationFor(p: Provider | undefined, me: string | undefined): Automation {
  if (!p || !onAccount(p)) return "free"
  if (p.automation === "accountWithConsent" && me && p.owner === me) return "choice"
  return "blocked"
}

/** The provider's terms for automation on a subscription, in words for the warning that comes before it. */
export function automationTerms(p: Pick<Provider, "label" | "automation">): string {
  return p.automation === "accountWithConsent"
    ? `${p.label}'s terms allow automation on a subscription only for its owner's own work, and only when its owner chooses it.`
    : `${p.label}'s terms keep automation to API keys, so an unattended session can't run on a subscription.`
}

/** Who chose that a session runs unattended on a subscription: "you", a name, or the host's own call when empty. */
export function chosenBy(by: string, me: string | undefined, name: (principal: string) => string): string {
  if (!by) return "the host"
  return me && by === me ? "you" : name(by)
}

/** A principal as a label when the people can't name it: `user:ada` is `ada`. */
export function principalLabel(p: string): string {
  const i = p.indexOf(":")
  return i < 0 ? p : p.slice(i + 1)
}
