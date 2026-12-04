// The agents each machine can run, from Providers.list: read once per machine when first asked for, and again on
// request (a machine whose CLIs changed) or when the hub comes back.

import type { Choice, Feature, Provider } from "@aiviarium/parrot-api"
import { StoreHub } from "@crow/kit"
import { describe, type Hub } from "./hub"

interface Entry {
  list?: Provider[]
  error?: string
  loading: boolean
}

export class Providers {
  private readonly hub = new StoreHub()
  private readonly entries = new Map<string, Entry>()
  private readonly stopChange: () => void

  constructor(private readonly source: Hub) {
    // A connection that came back may reach CLIs that were missing: read again what was read.
    this.stopChange = source.onChange(() => {
      for (const facet of this.entries.keys()) void this.reload(facet)
    })
  }

  readonly subscribe = this.hub.subscribe
  readonly version = this.hub.version

  stop() {
    this.stopChange()
  }

  /** A machine's agents, read the first time they are asked for. */
  of(facet: string): Entry {
    let e = this.entries.get(facet)
    if (!e) {
      e = { loading: true }
      this.entries.set(facet, e)
      void this.reload(facet)
    }
    return e
  }

  /** One agent of a machine, once read. */
  find(facet: string, id: string): Provider | undefined {
    return this.of(facet).list?.find((p) => p.id === id)
  }

  async reload(facet: string): Promise<void> {
    const before = this.entries.get(facet)
    this.entries.set(facet, { ...before, loading: true })
    this.hub.notify()
    try {
      const list = await this.source.client(facet).call("Providers.list", null)
      this.entries.set(facet, { list, loading: false })
    } catch (e) {
      this.entries.set(facet, { list: before?.list, error: describe(e), loading: false })
    }
    this.hub.notify()
  }
}

/** Whether an agent can do something; a client offers only what it lists. */
export const can = (p: Provider | undefined, f: Feature) => !!p?.features.includes(f)

/** The efforts a model takes: its own list, else the agent's. */
export function effortsFor(p: Provider, model: string | undefined): Choice[] {
  const m = p.models.find((x) => x.id === model)
  if (!m?.efforts.length) return p.efforts
  return p.efforts.filter((e) => m.efforts.includes(e.id))
}

/** A choice kept if it is offered, else the agent's default, else the first offered. */
export function pick(choices: readonly Choice[], want: string | undefined, fallback?: string): string | undefined {
  if (want && choices.some((c) => c.id === want)) return want
  if (fallback && choices.some((c) => c.id === fallback)) return fallback
  return choices[0]?.id
}
