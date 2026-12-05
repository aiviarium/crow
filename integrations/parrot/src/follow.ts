// A watch kept going: started, started again a while after it ends, at once when kicked while it waits, and stopped.
// A watch that keeps failing waits longer each time, and one the service refuses for good is not started again.

/** How long a watch that ended waits before it starts again, and the most a failing one waits. */
export const RETRY_MS = 2_000
export const RETRY_MAX_MS = 30_000

/**
 * How a run ended: with news from the service ("progress", or nothing returned), without any ("failed", so the next
 * wait is longer), or refused in a way a retry won't change ("terminal").
 */
export type Ended = "progress" | "failed" | "terminal"

/** The status codes a retry won't change: the thing isn't there, or the person may not have it. */
const TERMINAL = new Set(["not_found", "permission_denied", "unauthenticated"])

/** Whether an error is one a retry won't change. `code` is a ParrotError's. */
export function isTerminal(code: string): boolean {
  return TERMINAL.has(code)
}

export interface FollowOptions {
  /** The longest a failing watch waits. Default 15 times the first wait, capped by RETRY_MAX_MS. */
  maxMs?: number
  /** Jitter, in [0, 1). Default Math.random. */
  random?: () => number
}

export class Follow {
  private ac: AbortController | undefined
  private timer: ReturnType<typeof setTimeout> | undefined
  private failures = 0
  private waiting: number | undefined
  private refused = false
  private readonly maxMs: number
  private readonly random: () => number

  constructor(
    /** One run of the watch, until it ends or the signal aborts. It handles its own errors and says how it ended. */
    private readonly run: (signal: AbortSignal) => Promise<Ended>,
    private readonly retryMs = RETRY_MS,
    opts: FollowOptions = {},
  ) {
    this.maxMs = opts.maxMs ?? Math.min(RETRY_MAX_MS, retryMs * 15)
    this.random = opts.random ?? Math.random
  }

  start() {
    if (!this.ac && !this.refused) this.loop()
  }

  /** Starts again now if it waits to, with the next wait back at the shortest. */
  kick() {
    if (!this.timer) return
    this.failures = 0
    this.loop()
  }

  /** What a person's Try again does: also starts a watch the service refused. */
  retry() {
    if (!this.timer && !this.refused) return
    this.refused = false
    this.failures = 0
    this.loop()
  }

  /** Whether the service refused the watch in a way a retry won't change. */
  get gaveUp(): boolean {
    return this.refused
  }

  /** How long the watch waits before it starts again, while it waits. */
  get delayMs(): number | undefined {
    return this.timer ? this.waiting : undefined
  }

  stop() {
    clearTimeout(this.timer)
    this.timer = undefined
    this.ac?.abort()
    this.ac = undefined
  }

  private loop() {
    clearTimeout(this.timer)
    this.timer = undefined
    const ac = new AbortController()
    this.ac = ac
    void this.run(ac.signal)
      .catch((): Ended => "failed")
      .then((ended) => {
        // Stopped, or started again in the meantime: that one goes on.
        if (this.ac !== ac) return
        if (ended === "terminal") {
          this.refused = true
          this.ac = undefined
          return
        }
        this.failures = ended === "failed" ? this.failures + 1 : 0
        this.waiting = this.wait()
        this.timer = setTimeout(() => this.loop(), this.waiting)
      })
  }

  /** Doubles with each failure up to the longest, each wait with jitter (half to all of the step). */
  private wait(): number {
    if (this.failures === 0) return this.retryMs
    const step = Math.min(this.maxMs, this.retryMs * 2 ** Math.min(this.failures - 1, 30))
    return Math.floor(step / 2 + this.random() * (step / 2))
  }
}
