// How the agents' module and their setup module (setup/, which mounts with the Rookery console) reach each other on a
// page that has both: each offers capabilities on the client's bus, and the other uses them when they are there. A
// host is named by its id as hex, as in the host's facet name (`host.<hex>`).

/** Offered by the agents' module: starts a session on a host with an agent, in the dialog the sessions list opens. */
export const START_SESSION = "crow.agents.start"
export type StartSession = (o: { host: string; provider: string }) => void

/** Offered by the setup module: opens a host's Agents page, where its agents are installed and signed in. */
export const OPEN_AGENTS = "crow.agents.manage"
export type OpenAgents = (host: string) => void

/**
 * Offered by the setup module: whether the person may manage a host, which is who may set up an API key for its
 * agents or replace an account they run on. Asked when a refusal could be fixed that way; false when it can't be told.
 */
export const MANAGES_HOST = "crow.agents.manages"
export type ManagesHost = (host: string) => Promise<boolean>
