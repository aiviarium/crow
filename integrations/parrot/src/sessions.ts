// The sessions of every machine, kept current: one Sessions.watchList stream per machine, started again a while after
// it ends, and at once when the hub's facets or connection change.

import type { Session } from "@aiviarium/parrot-api"
import type { compat } from "@aiviarium/sparrow"
import { StoreHub } from "@crow/kit"
import { type Ended, Follow, isTerminal, RETRY_MS } from "./follow"
import { asParrotError, describe, type Hub, type Machine } from "./hub"

export interface Listed {
  machine: Machine
  session: Session
}

/** How long a machine that left the hub's list keeps its sessions: the list is briefly empty while a hub restarts. */
export const GONE_MS = 30_000

/** The sessions of every machine with a Parrot service. Subscribe to it as to a StoreHub. */
export class Directory {
  private readonly hub = new StoreHub()
  private readonly watches = new Map<string, MachineWatch>()
  /** The machines that left the list, with the timer that forgets them if they don't come back. */
  private readonly gone = new Map<string, ReturnType<typeof setTimeout>>()
  private machinesNow: Machine[] = []
  private problemsNow: compat.Problem[] = []
  private stopChange: (() => void) | undefined

  constructor(
    readonly source: Hub,
    private readonly retryMs = RETRY_MS,
    private readonly goneMs = GONE_MS,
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
    for (const t of this.gone.values()) clearTimeout(t)
    this.gone.clear()
    this.watches.clear()
  }

  /** Follows the machines the hub has now; with `kick`, watches that wait to start again start now. */
  private sync(kick: boolean) {
    this.machinesNow = this.source.machines()
    this.problemsNow = this.source.problems()
    const want = new Set(this.machinesNow.map((m) => m.facet))
    // A machine that leaves the list keeps its watch and its sessions for a while: the list is briefly empty while a
    // hub restarts, and what a person was looking at should not go with it. Its watch rests until it comes back.
    for (const [facet, w] of this.watches) {
      if (want.has(facet) || this.gone.has(facet)) continue
      w.follow.stop()
      this.gone.set(
        facet,
        setTimeout(() => {
          this.gone.delete(facet)
          this.watches.delete(facet)
          this.hub.notify()
        }, this.goneMs),
      )
    }
    for (const m of this.machinesNow) {
      const w = this.watches.get(m.facet)
      if (w) {
        w.machine = m
        const back = this.gone.get(m.facet)
        if (back) {
          clearTimeout(back)
          this.gone.delete(m.facet)
          w.follow.start()
        } else if (kick) w.follow.kick()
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

  /** What is wrong with the hub's Parrot services, as the hub had them when the machines were last read. */
  problems(): compat.Problem[] {
    return this.problemsNow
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
    return this.present().some((w) => !w.synced && !w.error)
  }

  /** The machines whose sessions could not be listed, and why. */
  errors(): { machine: Machine; error: string }[] {
    return this.present().flatMap((w) => (w.error ? [{ machine: w.machine, error: w.error }] : []))
  }

  /** Starts every watch that waits to start again, also one the service refused. */
  retry() {
    for (const w of this.present()) w.follow.retry()
  }

  /** The watches of the machines the hub lists now. */
  private present(): MachineWatch[] {
    return [...this.watches].filter(([facet]) => !this.gone.has(facet)).map(([, w]) => w)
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

  private async run(signal: AbortSignal): Promise<Ended> {
    // Until synced, what comes is the whole list: it replaces the one before only then, so a view keeps showing the
    // last list while a watch starts again.
    let fresh: Map<string, Session> | undefined = new Map()
    let progressed = false
    try {
      for await (const ev of this.source.client(this.machine.facet).stream("Sessions.watchList", {}, { signal })) {
        if (signal.aborted) return "progress"
        progressed = true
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
      return progressed ? "progress" : "failed"
    } catch (e) {
      if (signal.aborted) return "progress"
      this.error = describe(e)
      this.changed()
      if (isTerminal(asParrotError(e).code)) return "terminal"
      return progressed ? "progress" : "failed"
    }
  }
}
