// How fast a session's agent writes, from the output tokens its usage reports while it works: the service reports a
// running total, so a rate is the difference between two readings over the time between them.

/** How many readings the chart keeps. */
export const RATE_SAMPLES = 30

/** Readings closer than this are joined to the next one: a rate over a few milliseconds is noise. */
export const RATE_MIN_MS = 500

export class Rate {
  private lastTokens: number | undefined
  private lastAt = 0
  /** Tokens per second, oldest first. */
  readonly values: number[] = []

  /** Takes the output total as of `at` (ms). Returns whether a reading was added. */
  push(outputTokens: number, at: number): boolean {
    if (this.lastTokens === undefined || outputTokens < this.lastTokens) {
      // The first reading, or a total that went back: a new turn's, or a session that began again.
      this.lastTokens = outputTokens
      this.lastAt = at
      return false
    }
    const ms = at - this.lastAt
    if (ms < RATE_MIN_MS) return false
    this.values.push(Math.round(((outputTokens - this.lastTokens) * 1000) / ms))
    if (this.values.length > RATE_SAMPLES) this.values.shift()
    this.lastTokens = outputTokens
    this.lastAt = at
    return true
  }

  /** The latest rate. */
  get now(): number {
    return this.values.at(-1) ?? 0
  }

  /** The highest of the readings kept. */
  get peak(): number {
    return this.values.reduce((a, b) => Math.max(a, b), 0)
  }
}
