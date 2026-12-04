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
import { Follow, RETRY_MS } from "./follow"
import { describe } from "./hub"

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
  private lastSeq = 0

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

  /** Starts again now if it waits to. */
  retry() {
    this.follow.kick()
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
    if (ev.seq > this.lastSeq) this.lastSeq = ev.seq
    const b = ev.body
    switch (b.variant) {
      case "session":
        this.session = b.value
        break
      case "item":
        this.items.set(b.value.id, b.value)
        break
      case "delta": {
        const it = this.items.get(b.value.item)
        if (!it) return
        const value = it.body.value as Record<string, unknown>
        const before = typeof value[b.value.field] === "string" ? (value[b.value.field] as string) : ""
        this.items.set(it.id, {
          ...it,
          body: { ...it.body, value: { ...value, [b.value.field]: before + b.value.text } } as Item["body"],
        })
        break
      }
      case "removed":
        this.items.delete(b.value)
        break
      case "turn":
        this.turns.set(b.value.id, b.value)
        break
      case "request":
        this.requests.set(b.value.id, b.value)
        break
      case "synced":
        this.synced = true
        this.error = undefined
        break
      case "reset":
        this.items.clear()
        this.turns.clear()
        this.requests.clear()
        this.lastSeq = 0
        break
      default:
        // An event a newer service sends and this client doesn't know.
        return
    }
    this.hub.notify()
  }

  private async run(signal: AbortSignal) {
    try {
      const input = this.lastSeq ? { session: this.id, after: this.lastSeq } : { session: this.id }
      for await (const ev of this.client.stream("Sessions.watch", input, { signal })) {
        if (signal.aborted) return
        this.apply(ev)
      }
    } catch (e) {
      if (signal.aborted) return
      this.error = describe(e)
      this.hub.notify()
    }
  }
}
