// The sessions of every machine, kept current: one Sessions.watchList stream per machine, started again a while after
// it ends, and at once when the hub's facets or connection change.

import type { Session } from "@aiviarium/parrot-api"
import { StoreHub } from "@crow/kit"
import { Follow, RETRY_MS } from "./follow"
import { describe, type Hub, type Machine } from "./hub"

export interface Listed {
  machine: Machine
  session: Session
}

/** The sessions of every machine with a Parrot service. Subscribe to it as to a StoreHub. */
export class Directory {
  private readonly hub = new StoreHub()
  private readonly watches = new Map<string, MachineWatch>()
  private machinesNow: Machine[] = []
  private stopChange: (() => void) | undefined

  constructor(
    readonly source: Hub,
    private readonly retryMs = RETRY_MS,
  ) {}

  readonly subscribe = this.hub.subscribe
  readonly version = this.hub.version

  start() {
    if (this.stopChange) return
    this.stopChange = this.source.onChange(() => this.sync(true))
    this.sync(false)
  }

  stop() {
    this.stopChange?.()
    this.stopChange = undefined
    for (const w of this.watches.values()) w.follow.stop()
    this.watches.clear()
  }

  /** Follows the machines the hub has now; with `kick`, watches that wait to start again start now. */
  private sync(kick: boolean) {
    this.machinesNow = this.source.machines()
    const want = new Set(this.machinesNow.map((m) => m.facet))
    for (const [facet, w] of this.watches) {
      if (want.has(facet)) continue
      w.follow.stop()
      this.watches.delete(facet)
    }
    for (const m of this.machinesNow) {
      const w = this.watches.get(m.facet)
      if (w) {
        w.machine = m
        if (kick) w.follow.kick()
        continue
      }
      const nw = new MachineWatch(this.source, m, this.retryMs, this.hub.notify)
      this.watches.set(m.facet, nw)
      nw.follow.start()
    }
    this.hub.notify()
  }

  machines(): Machine[] {
    return this.machinesNow
  }

  /** Every session, the most recently changed first. */
  all(): Listed[] {
    const out: Listed[] = []
    for (const w of this.watches.values()) for (const s of w.sessions.values()) out.push({ machine: w.machine, session: s })
    return out.sort((a, b) => +b.session.updatedAt - +a.session.updatedAt)
  }

  find(facet: string, id: string): Listed | undefined {
    const w = this.watches.get(facet)
    const s = w?.sessions.get(id)
    return w && s ? { machine: w.machine, session: s } : undefined
  }

  /** Whether some machine's sessions are still on their way for the first time. */
  loading(): boolean {
    return [...this.watches.values()].some((w) => !w.synced && !w.error)
  }

  /** The machines whose sessions could not be listed, and why. */
  errors(): { machine: Machine; error: string }[] {
    return [...this.watches.values()].flatMap((w) => (w.error ? [{ machine: w.machine, error: w.error }] : []))
  }

  /** Starts every watch that waits to start again. */
  retry() {
    for (const w of this.watches.values()) w.follow.kick()
  }
}

class MachineWatch {
  readonly sessions = new Map<string, Session>()
  readonly follow: Follow
  synced = false
  error: string | undefined

  constructor(
    private readonly source: Hub,
    public machine: Machine,
    retryMs: number,
    private readonly changed: () => void,
  ) {
    this.follow = new Follow((signal) => this.run(signal), retryMs)
  }

  private async run(signal: AbortSignal) {
    // Until synced, what comes is the whole list: it replaces the one before only then, so a view keeps showing the
    // last list while a watch starts again.
    let fresh: Map<string, Session> | undefined = new Map()
    try {
      for await (const ev of this.source.client(this.machine.facet).stream("Sessions.watchList", {}, { signal })) {
        if (signal.aborted) return
        const target = fresh ?? this.sessions
        if (ev.variant === "session") target.set(ev.value.id, ev.value)
        else if (ev.variant === "removed") target.delete(ev.value)
        else if (ev.variant === "synced" && fresh) {
          this.sessions.clear()
          for (const [k, v] of fresh) this.sessions.set(k, v)
          fresh = undefined
          this.synced = true
          this.error = undefined
        } else continue
        if (!fresh) this.changed()
      }
    } catch (e) {
      if (signal.aborted) return
      this.error = describe(e)
      this.changed()
    }
  }
}
