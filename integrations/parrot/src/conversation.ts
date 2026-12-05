// One session as a chat shows it: its items, turns and open requests from Sessions.watch, kept current and
// resumed from the last change seen when the watch ends.

import type {
  AgentsClient,
  AnswerInput,
  ConfigureInput,
  Delivery,
  Event,
  Item,
  Prompt,
  PromptResult,
  Request,
  Session,
  Turn,
} from "@aiviarium/parrot-api"
import { StoreHub } from "@crow/kit"
import { type Ended, Follow, isTerminal, RETRY_MS } from "./follow"
import { asParrotError, describe } from "./hub"

/** Whether an item is a prompt that waits in the session's queue. */
export const isQueued = (i: Item): boolean => i.body.variant === "user" && i.body.value.state === "queued"

/**
 * The queued prompts in the order they run, the first next: the session's `queue` says it. A service that sends
 * no order gets them as they were written.
 */
export function queuedIn(items: readonly Item[], order: readonly string[] | undefined): Item[] {
  const waiting = items.filter(isQueued)
  if (!order) return waiting
  const rank = new Map(order.map((id, i) => [id, i]))
  return waiting.sort((a, b) => (rank.get(a.id) ?? order.length) - (rank.get(b.id) ?? order.length))
}

export class Conversation {
  private readonly hub = new StoreHub()
  private readonly follow: Follow
  session: Session | undefined
  /** Items in the order they started; a change keeps an item's place. */
  readonly items = new Map<string, Item>()
  readonly turns = new Map<string, Turn>()
  readonly requests = new Map<string, Request>()
  /** Everything up to now has arrived. */
  synced = false
  /** Why the watch failed, while it waits to start again. */
  error: string | undefined
  /** The status of that failure, as `asParrotError` names it: "not_found" for a session that is not there. */
  errorCode: string | undefined
  private lastSeq = 0
  /**
   * What a `reset` starts: the transcript is replayed, and until the replay is in the one on screen stays. A watch that
   * ends in the middle drops it and asks again from where it was.
   */
  private replay: { items: Map<string, Item>; turns: Map<string, Turn>; requests: Map<string, Request>; was: number } | undefined

  constructor(
    readonly client: AgentsClient,
    readonly id: string,
    retryMs = RETRY_MS,
  ) {
    this.follow = new Follow((signal) => this.run(signal), retryMs)
  }

  readonly subscribe = this.hub.subscribe
  readonly version = this.hub.version

  start() {
    this.follow.start()
  }

  stop() {
    this.follow.stop()
  }

  /** Starts again now if it waits to, also a watch the service refused. */
  retry() {
    this.follow.retry()
  }

  /** Whether the service refused the watch for good, as for a session that is not there. */
  get refused(): boolean {
    return this.follow.gaveUp
  }

  /** The items, in order. */
  list(): Item[] {
    return [...this.items.values()]
  }

  /** The turn that runs now, if any. */
  runningTurn(): Turn | undefined {
    const id = this.session?.turn
    return id ? this.turns.get(id) : undefined
  }

  openRequests(): Request[] {
    return [...this.requests.values()].filter((r) => r.status === "open")
  }

  /**
   * Sends a prompt, text alone or with the context and files it carries; while a turn runs, `delivery` says whether it
   * steers the turn, waits in the queue or interrupts.
   */
  prompt(prompt: string | Prompt, delivery?: Delivery): Promise<PromptResult> {
    return this.client.call("Sessions.prompt", {
      session: this.id,
      prompt: typeof prompt === "string" ? { text: prompt } : prompt,
      delivery,
    })
  }

  /** Takes a queued prompt out of the queue. */
  unqueue(item: string): Promise<null> {
    return this.client.call("Sessions.unqueue", { session: this.id, item })
  }

  /** The queued prompts in the order they run. */
  queued(): Item[] {
    return queuedIn(this.list(), this.session?.queue)
  }

  /**
   * Replaces a queued prompt's text, which keeps its place and the context it carried. Its files can't be sent again,
   * so a prompt that has them isn't edited.
   */
  edit(item: string, text: string): Promise<null> {
    const b = this.items.get(item)?.body
    const context = b?.variant === "user" ? b.value.context : []
    return this.client.call("Sessions.edit", { session: this.id, item, prompt: { text, context } })
  }

  /** Puts a queued prompt before another queued one, or last without one. */
  move(item: string, before?: string): Promise<null> {
    return this.client.call("Sessions.move", { session: this.id, item, before })
  }

  /** Sends a queued prompt now, ahead of the queue. */
  promote(item: string): Promise<PromptResult> {
    return this.client.call("Sessions.promote", { session: this.id, item })
  }

  /** Runs a paused queue: starts the CLI again if it doesn't run and sends the first queued prompt. */
  async resume(): Promise<void> {
    this.session = await this.client.call("Sessions.resume", this.id)
    this.hub.notify()
  }

  /** Changes the session's model, effort or mode. */
  async configure(change: Omit<ConfigureInput, "session">): Promise<void> {
    this.session = await this.client.call("Sessions.configure", { session: this.id, ...change })
    this.hub.notify()
  }

  /** Answers an open request; the watch brings the answered request and the turn going on. */
  async answer(a: Omit<AnswerInput, "session">): Promise<void> {
    const r = await this.client.call("Requests.answer", { session: this.id, ...a })
    this.requests.set(r.id, r)
    this.hub.notify()
  }

  interrupt(): Promise<null> {
    return this.client.call("Sessions.interrupt", this.id)
  }

  /** Applies one event as the watch delivers it. */
  apply(ev: Event) {
    const seen = this.lastSeq
    if (ev.seq > this.lastSeq) this.lastSeq = ev.seq
    const b = ev.body
    if (b.variant === "reset") {
      // The service replays from the start. What is on screen stays until the replay has arrived.
      this.replay = { items: new Map(), turns: new Map(), requests: new Map(), was: this.replay?.was ?? seen }
      this.lastSeq = 0
      return
    }
    // Into the replay while there is one, else into the transcript.
    const into = this.replay ?? this
    switch (b.variant) {
      case "session":
        this.session = b.value
        break
      case "item":
        into.items.set(b.value.id, b.value)
        break
      case "delta": {
        const it = into.items.get(b.value.item)
        if (!it) return
        const value = it.body.value as Record<string, unknown>
        const before = typeof value[b.value.field] === "string" ? (value[b.value.field] as string) : ""
        into.items.set(it.id, {
          ...it,
          body: { ...it.body, value: { ...value, [b.value.field]: before + b.value.text } } as Item["body"],
        })
        break
      }
      case "removed":
        into.items.delete(b.value)
        break
      case "turn":
        into.turns.set(b.value.id, b.value)
        break
      case "request":
        into.requests.set(b.value.id, b.value)
        break
      case "synced":
        if (this.replay) this.landReplay()
        this.synced = true
        this.error = undefined
        this.errorCode = undefined
        break
      default:
        // An event a newer service sends and this client doesn't know.
        return
    }
    this.hub.notify()
  }

  /** Puts a finished replay in the transcript's place. */
  private landReplay() {
    const r = this.replay
    if (!r) return
    this.replay = undefined
    this.items.clear()
    this.turns.clear()
    this.requests.clear()
    for (const [k, v] of r.items) this.items.set(k, v)
    for (const [k, v] of r.turns) this.turns.set(k, v)
    for (const [k, v] of r.requests) this.requests.set(k, v)
  }

  private async run(signal: AbortSignal): Promise<Ended> {
    let progressed = false
    this.dropReplay()
    try {
      const input = this.lastSeq ? { session: this.id, after: this.lastSeq } : { session: this.id }
      for await (const ev of this.client.stream("Sessions.watch", input, { signal })) {
        if (signal.aborted) return "progress"
        progressed = true
        this.apply(ev)
      }
      this.dropReplay()
      return progressed ? "progress" : "failed"
    } catch (e) {
      if (signal.aborted) return "progress"
      this.dropReplay()
      this.error = describe(e)
      this.errorCode = asParrotError(e).code
      this.hub.notify()
      if (isTerminal(this.errorCode)) return "terminal"
      return progressed ? "progress" : "failed"
    }
  }

  /** A watch ended before its replay did: the replay is no use, and the next one starts from where the screen is. */
  private dropReplay() {
    if (!this.replay) return
    this.lastSeq = this.replay.was
    this.replay = undefined
  }
}
