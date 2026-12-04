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
 * A host's id as hex from its facet's name, or nothing when the facet is not one of a host. A linked hub's host counts
 * too: the desktop app reaches the hub through its local hub, which names it "<link>/host.<id>...".
 */
export function hostHexOf(facet: string): string | undefined {
  return /^(?:[^/]+\/)?host\.([0-9a-f]{32})(?:\.|$)/.exec(facet)?.[1]
}
