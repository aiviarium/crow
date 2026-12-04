// The checkout a session works in, as its host's version control provider tells it: the branch it is on now, and
// whether the working copy has changes. A session's own workspace has the branch it started on; this follows it.

import { StoreHub } from "@crow/kit"
import type { Ability, Branch, RepoInfo } from "./host"
import { describe, type Hub } from "./hub"

/** What is known of one checkout. */
export interface CheckoutState {
  loading: boolean
  info?: RepoInfo
  /** The paths of the working copy that changed, when the provider has a working copy. */
  changes?: number
  /** The branch the working copy is on, else what the provider calls the default one. */
  branch?: string
  /** Why it could not be read, when the host has a provider and it failed. */
  error?: string
}

const NONE: CheckoutState = { loading: false }

const key = (facet: string, root: string) => `${facet}\u0000${root}`

/** Whether the provider declared an ability: the only reason to offer what needs it. */
export const hasAbility = (info: RepoInfo | undefined, a: Ability) => !!info?.abilities.includes(a)

/**
 * The checkouts views show, read through each machine's host provider when first asked for and again on request. A
 * machine without a provider, or a folder it doesn't serve, is a checkout with nothing known.
 */
export class Checkouts {
  private readonly hub = new StoreHub()
  private readonly states = new Map<string, CheckoutState>()

  constructor(private readonly source: Hub) {}

  readonly subscribe = this.hub.subscribe
  readonly version = this.hub.version

  /** A checkout's state, read the first time it is asked for. */
  of(facet: string, root: string | undefined): CheckoutState {
    if (!root || !this.source.host(facet).vcs) return NONE
    const k = key(facet, root)
    let s = this.states.get(k)
    if (!s) {
      s = { loading: true }
      this.states.set(k, s)
      void this.load(facet, root)
    }
    return s
  }

  /** Reads a checkout again: after a turn changed files, or the branch moved. */
  refresh(facet: string, root: string | undefined) {
    if (!root || !this.source.host(facet).vcs) return
    void this.load(facet, root)
  }

  /** A machine's branches of a checkout, newest data. */
  branches(facet: string, root: string): Promise<Branch[]> {
    const vcs = this.source.host(facet).vcs
    return vcs ? vcs.branches(root) : Promise.resolve([])
  }

  private async load(facet: string, root: string) {
    const vcs = this.source.host(facet).vcs
    const k = key(facet, root)
    if (!vcs) return
    try {
      const info = await vcs.info(root)
      let changes: number | undefined
      let branch = info.current ?? info.defaultBranch
      if (hasAbility(info, "workingCopy")) {
        const w = await vcs.status(root)
        // A path in two groups (staged and unstaged) is one changed path.
        changes = new Set(w.changes.map((c) => c.path)).size
        branch = w.branch ?? branch
      }
      this.states.set(k, { loading: false, info, changes, branch })
    } catch (e) {
      const code = (e as { code?: string }).code
      // A folder the provider doesn't serve is no checkout, which is not worth an error.
      this.states.set(k, code === "not_found" ? NONE : { loading: false, error: describe(e) })
    }
    this.hub.notify()
  }
}
