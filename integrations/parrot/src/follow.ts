// A watch kept going: started, started again a while after it ends, at once when kicked while it waits, and stopped.

/** How long a watch that ended waits before it starts again. */
export const RETRY_MS = 2_000

export class Follow {
  private ac: AbortController | undefined
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(
    /** One run of the watch, until it ends or the signal aborts. It handles its own errors. */
    private readonly run: (signal: AbortSignal) => Promise<void>,
    private readonly retryMs = RETRY_MS,
  ) {}

  start() {
    if (!this.ac) this.loop()
  }

  /** Starts again now if it waits to. */
  kick() {
    if (this.timer) this.loop()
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
      .catch(() => {})
      .finally(() => {
        // Stopped, or started again in the meantime: that one goes on.
        if (this.ac !== ac) return
        this.timer = setTimeout(() => this.loop(), this.retryMs)
      })
  }
}
