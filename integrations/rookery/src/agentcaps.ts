// How the Rookery console and the Parrot integration reach each other on a page that has both: each offers one
// capability on the client's bus, and the other uses it when it is there. A host is named by its id as hex, as in the
// host's facet name (`host.<hex>`).

/** Offered by the Parrot integration: starts a session on a host with an agent, in the dialog the sessions list opens. */
export const START_SESSION = "crow.agents.start"
export type StartSession = (o: { host: string; provider: string }) => void

/** Offered by the Rookery console: opens a host's Agents page, where its agents are installed and signed in. */
export const OPEN_AGENTS = "crow.agents.manage"
export type OpenAgents = (host: string) => void

/**
 * Offered by the Rookery console: whether the person may manage a host, which is who may set up an API key for its
 * agents or replace an account they run on. Asked when a refusal could be fixed that way; false when it can't be told.
 */
export const MANAGES_HOST = "crow.agents.manages"
export type ManagesHost = (host: string) => Promise<boolean>

/**
 * A host's id as hex from its facet's name, or nothing when the facet is not one of a host. A linked hub's host counts
 * too: the desktop app reaches the hub through its local hub, which names it "<link>/host.<id>...".
 */
export function hostHexOf(facet: string): string | undefined {
  return /^(?:[^/]+\/)?host\.([0-9a-f]{32})(?:\.|$)/.exec(facet)?.[1]
}

/**
 * Offered by the Rookery console: a person's name from their principal, as far as the people are loaded, else the
 * principal's own label. Read when something is drawn, so a name that loads later shows on the next draw.
 */
export const PERSON_NAME = "crow.people.name"
export type PersonName = (principal: string) => string
