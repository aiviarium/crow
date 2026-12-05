// Keeps a Yjs document in step with the hub's replica over y-protocols messages (sync, awareness, auth), through a
// connection the console opens. The document stays in memory across connections, so a dropped one loses nothing: on
// reconnecting, the replica's state vector asks for what it lacks. Edits the replica hasn't confirmed are kept in a
// cache on the device too, so closing the page offline loses nothing either.

import * as decoding from "lib0/decoding"
import * as encoding from "lib0/encoding"
import * as awarenessProtocol from "y-protocols/awareness"
import * as syncProtocol from "y-protocols/sync"
import * as Y from "yjs"

const MSG = { sync: 0, awareness: 1, auth: 2, queryAwareness: 3 } as const

/** One connection to the replica: whole messages both ways. */
export interface SyncConnection {
  /** Resolves once the hub has opened the document; fails when it refuses. */
  ready: Promise<{ readOnly: boolean }>
  /** The replica's messages until the connection ends; it throws when it fails. */
  messages: AsyncIterable<Uint8Array>
  send(msg: Uint8Array): void
  close(): void
}

/** Where a document's unconfirmed state is kept between visits. */
export interface DocCache {
  load(key: string): Promise<Uint8Array | undefined>
  save(key: string, state: Uint8Array): Promise<void>
  drop(key: string): Promise<void>
}

/** How the document stands with the hub. */
export interface SyncState {
  /** connecting: not in step yet; synced: in step, nothing unconfirmed; saving: in step, edits on their way; offline. */
  status: "connecting" | "synced" | "saving" | "offline"
  /** The hub refuses this person's edits. */
  readOnly: boolean
  /** Edits the replica hasn't confirmed, kept on the device. */
  unsaved: boolean
  /** Why the last connection ended, when it failed. */
  error?: string
  /** The hub refused the document itself (gone, or not allowed): it doesn't try again. */
  refused?: boolean
}

export interface ProviderOptions {
  doc: Y.Doc
  awareness: awarenessProtocol.Awareness
  connect: () => SyncConnection
  /** The key of the document in the cache. */
  key: string
  cache?: DocCache
  /** Whether an error ends the tries, such as the document being gone. */
  fatal?: (e: unknown) => boolean
  /** Waits between tries, in ms: the first, then doubling up to the most. */
  retry?: { first: number; most: number }
  /** How long after an edit the replica is asked to confirm it, and the cache written. */
  settleMs?: number
}

const message = (type: number, write: (e: encoding.Encoder) => void): Uint8Array => {
  const e = encoding.createEncoder()
  encoding.writeVarUint(e, type)
  write(e)
  return encoding.toUint8Array(e)
}

/** The provider of one document; `destroy` ends it, telling the others this person left. */
export class DocProvider {
  readonly doc: Y.Doc
  readonly awareness: awarenessProtocol.Awareness
  private o: ProviderOptions
  private conn: SyncConnection | undefined
  private st: SyncState = { status: "connecting", readOnly: false, unsaved: false }
  private subs = new Set<(s: SyncState) => void>()
  private synced = false
  private everSynced = false
  private gone = false
  private wait: number
  private timer: ReturnType<typeof setTimeout> | undefined
  private settle: ReturnType<typeof setTimeout> | undefined
  /** Counts local edits; `sent` is the count everything was sent at on this connection, -1 when unknown. */
  private seq = 0
  private sent = -1
  /** The `sent` each confirming step 1 was asked at, oldest first: the replica answers each with a step 2. */
  private asked: number[] = []
  private confirmed = 0
  private loaded: Promise<void>
  private hadCache = false
  private readyOk!: () => void
  /** Resolves once the document has content to show: in step with the replica, or what the cache kept when offline. */
  readonly ready: Promise<void> = new Promise((ok) => {
    this.readyOk = ok
  })

  constructor(o: ProviderOptions) {
    this.o = o
    this.doc = o.doc
    this.awareness = o.awareness
    this.wait = o.retry?.first ?? 500
    this.doc.on("update", this.onUpdate)
    this.awareness.on("update", this.onAwareness)
    this.loaded = this.load()
    void this.loaded.then(() => this.connect())
    if (typeof window !== "undefined") {
      window.addEventListener("online", this.reconnect)
      window.addEventListener("offline", this.offline)
    }
  }

  /** The browser says it is offline: the connection goes now rather than when it times out, until it is back. */
  private offline = () => {
    if (this.gone || !this.conn) return
    this.lost(new Error("This device is offline"))
  }

  /** Whether the browser says it is offline: no try until it is back. */
  private get deviceOffline() {
    return typeof navigator !== "undefined" && navigator.onLine === false
  }

  state(): SyncState {
    return this.st
  }

  /** Calls `cb` with each new state; returns the unsubscriber. */
  subscribe(cb: (s: SyncState) => void): () => void {
    this.subs.add(cb)
    return () => this.subs.delete(cb)
  }

  /** Tries again now, as when the connection came back. */
  reconnect = () => {
    if (this.gone || this.st.refused) return
    if (this.conn && this.st.status !== "offline") return
    clearTimeout(this.timer)
    this.wait = this.o.retry?.first ?? 500
    this.connect()
  }

  destroy() {
    if (this.gone) return
    this.gone = true
    clearTimeout(this.timer)
    clearTimeout(this.settle)
    if (typeof window !== "undefined") {
      window.removeEventListener("online", this.reconnect)
      window.removeEventListener("offline", this.offline)
    }
    this.doc.off("update", this.onUpdate)
    this.awareness.off("update", this.onAwareness)
    // The others see this person go at once rather than when their presence times out.
    awarenessProtocol.removeAwarenessStates(this.awareness, [this.doc.clientID], "local")
    if (this.st.unsaved) void this.saveCache()
    this.conn?.close()
    this.conn = undefined
  }

  private set(next: Partial<SyncState>) {
    const s = { ...this.st, ...next }
    if (!("error" in next) && next.status && next.status !== "offline") delete s.error
    const same =
      (Object.keys(s) as (keyof SyncState)[]).every((k) => s[k] === this.st[k]) &&
      Object.keys(this.st).length === Object.keys(s).length
    if (same) return
    this.st = s
    for (const cb of this.subs) cb(s)
  }

  private async load() {
    const c = this.o.cache
    if (!c) return
    const kept = await c.load(this.o.key).catch(() => undefined)
    if (!kept || this.gone) return
    // Applied as a local edit: it waits to be confirmed like one.
    Y.applyUpdate(this.doc, kept, "cache")
    this.hadCache = true
  }

  private connect() {
    if (this.gone) return
    clearTimeout(this.timer)
    this.synced = false
    this.sent = -1
    this.asked = []
    this.set({ status: this.everSynced ? "offline" : "connecting" })
    let conn: SyncConnection
    try {
      conn = this.o.connect()
    } catch (e) {
      this.lost(e)
      return
    }
    this.conn = conn
    conn.ready.then(
      ({ readOnly }) => {
        if (this.conn !== conn) return
        this.set({ readOnly })
        // Our state vector, so the replica sends what we lack, then who we are.
        conn.send(message(MSG.sync, (e) => syncProtocol.writeSyncStep1(e, this.doc)))
        this.asked.push(-1)
        // Set again rather than sent as it is: the others dropped this person when the connection went, and y-protocols
        // ignores a state whose clock they have seen.
        const mine = this.awareness.getLocalState()
        if (mine !== null) this.awareness.setLocalState(mine)
      },
      (e) => {
        if (this.conn === conn) this.lost(e)
      },
    )
    void (async () => {
      try {
        for await (const m of conn.messages) {
          if (this.conn !== conn) return
          this.receive(conn, m)
        }
        if (this.conn === conn) this.lost(undefined)
      } catch (e) {
        if (this.conn === conn) this.lost(e)
      }
    })()
  }

  private lost(e: unknown) {
    if (this.gone) return
    this.conn?.close()
    this.conn = undefined
    this.synced = false
    // Nobody else is known to be here while we can't see them.
    const others = [...this.awareness.getStates().keys()].filter((c) => c !== this.doc.clientID)
    if (others.length) awarenessProtocol.removeAwarenessStates(this.awareness, others, this)
    const refused = e !== undefined && !!this.o.fatal?.(e)
    this.set({
      status: this.everSynced ? "offline" : refused ? "offline" : "connecting",
      ...(e !== undefined ? { error: e instanceof Error ? e.message : String(e) } : {}),
      ...(refused ? { refused: true } : {}),
    })
    if (this.st.unsaved) void this.saveCache()
    if (this.hadCache) this.readyOk()
    if (refused || this.deviceOffline) return
    this.timer = setTimeout(() => this.connect(), this.wait)
    this.wait = Math.min(this.o.retry?.most ?? 10_000, this.wait * 2)
  }

  private receive(conn: SyncConnection, m: Uint8Array) {
    const d = decoding.createDecoder(m)
    const type = decoding.readVarUint(d)
    switch (type) {
      case MSG.sync: {
        const e = encoding.createEncoder()
        encoding.writeVarUint(e, MSG.sync)
        const kind = syncProtocol.readSyncMessage(d, e, this.doc, this)
        if (kind === syncProtocol.messageYjsSyncStep1) {
          // Our answer carries everything the replica lacks: all is sent now.
          if (encoding.length(e) > 1) conn.send(encoding.toUint8Array(e))
          this.sent = this.seq
          this.askConfirm()
        } else if (kind === syncProtocol.messageYjsSyncStep2) {
          const at = this.asked.shift()
          if (!this.synced) {
            this.synced = true
            this.everSynced = true
            this.wait = this.o.retry?.first ?? 500
            this.readyOk()
          }
          if (at !== undefined && at > this.confirmed) this.confirmed = at
          this.refresh()
        }
        break
      }
      case MSG.awareness:
        awarenessProtocol.applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(d), this)
        break
      case MSG.auth:
        // y-protocols' auth: 0 is permission denied, which the replica sends to a viewer.
        if (decoding.readVarUint(d) === 0) this.set({ readOnly: true })
        break
      case MSG.queryAwareness:
        this.sendAwareness([...this.awareness.getStates().keys()])
        break
    }
  }

  /** The status from what is confirmed. */
  private refresh() {
    // A viewer's own changes (none, but for the binding's own fixes) go nowhere and wait for nothing.
    const unsaved = !this.st.readOnly && this.confirmed < this.seq
    if (!unsaved) void this.o.cache?.drop(this.o.key).catch(() => {})
    this.set({ status: !this.synced ? (this.everSynced ? "offline" : "connecting") : unsaved ? "saving" : "synced", unsaved })
  }

  private onUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === this) return
    this.seq++
    const conn = this.conn
    // Before the replica's step 1 is answered, the answer carries this edit too.
    if (conn && !this.st.readOnly && this.sent >= 0) {
      conn.send(message(MSG.sync, (e) => syncProtocol.writeUpdate(e, update)))
      this.sent = this.seq
    }
    this.refresh()
    clearTimeout(this.settle)
    this.settle = setTimeout(() => {
      if (this.st.unsaved) void this.saveCache()
      this.askConfirm()
    }, this.o.settleMs ?? 600)
  }

  /** Asks the replica for a step 2, which it sends after everything sent before: then all sent so far is there. */
  private askConfirm() {
    const conn = this.conn
    if (!conn || this.sent < 0 || this.confirmed >= this.seq) return
    conn.send(message(MSG.sync, (e) => syncProtocol.writeSyncStep1(e, this.doc)))
    this.asked.push(this.sent)
  }

  private async saveCache() {
    const c = this.o.cache
    if (!c) return
    await c.save(this.o.key, Y.encodeStateAsUpdate(this.doc)).catch(() => {})
  }

  private onAwareness = (
    { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ) => {
    if (origin === this) return
    const changed = [...added, ...updated, ...removed]
    if (changed.length) this.sendAwareness(changed)
  }

  private sendAwareness(clients: number[]) {
    const conn = this.conn
    if (!conn) return
    conn.send(
      message(MSG.awareness, (e) =>
        encoding.writeVarUint8Array(e, awarenessProtocol.encodeAwarenessUpdate(this.awareness, clients)),
      ),
    )
  }
}

/** A cache of documents' states in the browser's IndexedDB; none where it isn't there. */
export function browserCache(name = "rookery-documents"): DocCache | undefined {
  if (typeof indexedDB === "undefined") return undefined
  let db: Promise<IDBDatabase> | undefined
  const open = () =>
    (db ??= new Promise<IDBDatabase>((ok, fail) => {
      const r = indexedDB.open(name, 1)
      r.onupgradeneeded = () => r.result.createObjectStore("states")
      r.onsuccess = () => ok(r.result)
      r.onerror = () => fail(r.error)
    }))
  const run = <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> =>
    open().then(
      (d) =>
        new Promise<T>((ok, fail) => {
          const r = f(d.transaction("states", mode).objectStore("states"))
          r.onsuccess = () => ok(r.result as T)
          r.onerror = () => fail(r.error)
        }),
    )
  return {
    load: (key) => run<Uint8Array | undefined>("readonly", (s) => s.get(key)),
    save: (key, state) => run<void>("readwrite", (s) => s.put(state, key)),
    drop: (key) => run<void>("readwrite", (s) => s.delete(key)),
  }
}
