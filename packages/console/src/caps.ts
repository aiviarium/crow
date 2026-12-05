// What the Rookery console offers other modules on the client's bus. A host is named by its id as hex, as in the
// host's facet name (`host.<hex>`).

/**
 * A host's id as hex from its facet's name, or nothing when the facet is not one of a host. A linked hub's host counts
 * too: the desktop app reaches the hub through its local hub, which names it "<link>/host.<id>...".
 */
export function hostHexOf(facet: string): string | undefined {
  return /^(?:[^/]+\/)?host\.([0-9a-f]{32})(?:\.|$)/.exec(facet)?.[1]
}

/** A host's id in its usual form from its hex. */
export const hostIdOf = (hex: string) => hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5")

/**
 * Offered by the Rookery console: a person's name from their principal, as far as the people are loaded, else the
 * principal's own label. Read when something is drawn, so a name that loads later shows on the next draw.
 */
export const PERSON_NAME = "crow.people.name"
export type PersonName = (principal: string) => string
