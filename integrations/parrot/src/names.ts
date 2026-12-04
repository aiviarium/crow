// The integration's ids and ref kinds, all under its namespace, and the refs of the things it opens.

import type { Session } from "@aiviarium/parrot-api"
import type { Ref } from "@crow/kit"

/** Rookery's projects: the agents of one show in its workbench. Rookery's console names its kinds under its facet. */
export const PROJECT_KIND = "rookery.console.space"

/** The label that ties a session to a project: the project's id. */
export const PROJECT_LABEL = "project"

/**
 * The label on a Rookery terminal that ties it to a Parrot session: the session's id. The chat shows the terminal that
 * has it beside the conversation, and a terminal it opens itself gets it.
 */
export const TERMINAL_LABEL = "parrot.session"

export const kinds = (ns: string) => ({
  /** A session, by its id on its machine, with the machine's facet in `params.facet`. */
  session: `${ns}.session`,
})

export const nodeIds = (ns: string) => ({
  /** Every session of every machine. */
  sessions: `${ns}.sessions`,
  /** A project's sessions. */
  projectSessions: `${ns}.project.sessions`,
  /** A session's chat. */
  chat: `${ns}.session.chat`,
})

/** What people call a session: its title, or what it works in while it has none. */
export function sessionLabel(s: Session): string {
  return s.title.trim() || `New session in ${folderName(s.workspace.path)}`
}

/** The last part of a path. */
export function folderName(path: string): string {
  return path.replace(/\/+$/, "").split("/").pop() || path
}

/** A collection item's id for a session: unique across machines. */
export const sessionItemId = (facet: string, id: string) => `${id}@${facet}`

export function sessionRef(ns: string, facet: string, s: Session): Ref {
  return { kind: kinds(ns).session, id: s.id, label: sessionLabel(s), params: { facet } }
}

/** The machine's facet and the session's id a ref points at, or nothing when it is not a session's. */
export function sessionOf(ns: string, ref: Ref | undefined): { facet: string; id: string } | undefined {
  const facet = ref?.params?.facet
  return ref && ref.kind === kinds(ns).session && facet ? { facet, id: ref.id } : undefined
}
