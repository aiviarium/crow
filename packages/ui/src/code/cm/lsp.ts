// Language servers through @codemirror/lsp-client over an LspChannel; webSocketChannel makes one from a WebSocket.
// A server is attached to every editor of its languages that has a path, open now or later.

import { LSPClient, LSPPlugin, languageServerExtensions, type Transport } from "@codemirror/lsp-client"
import type { Compartment, Extension } from "@codemirror/state"
import type { EditorView } from "@codemirror/view"
import type { LanguageServer, LanguageServerConfig, LspChannel } from "./api"

/** Opens a WebSocket and resolves once it is open. Each frame is one JSON-RPC message. */
export function webSocketChannel(url: string): Promise<LspChannel> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    ws.addEventListener("error", () => reject(new Error(`the language server at ${url} didn't answer`)), { once: true })
    ws.addEventListener(
      "open",
      () =>
        resolve({
          send: (content) => ws.send(content),
          onMessage: (cb) => ws.addEventListener("message", (e) => cb(String(e.data))),
          onError: (cb) => ws.addEventListener("error", (e) => cb(e)),
          onClose: (cb) => ws.addEventListener("close", (e) => cb(e.code, e.reason)),
          dispose: () => ws.close(),
        }),
      { once: true },
    )
  })
}

/** An editor a server may be attached to. */
export interface Tracked {
  view: EditorView
  /** Holds the editor's language server extension. */
  slot: Compartment
  /** The file's path on its host. */
  path?: string
  /** The language id now. */
  language: () => string
}

interface Attached {
  config: LanguageServerConfig
  client?: LSPClient
}

const tracked = new Map<Tracked, LSPClient | undefined>()
const attached = new Set<Attached>()

const fileUri = (path: string) => `file://${encodeURI(path.startsWith("/") ? path : `/${path}`)}`

/** The extension for an editor: the plugin of the client of a server for its language, if there is one. */
function extensionFor(t: Tracked): { client?: LSPClient; extension: Extension } {
  if (!t.path) return { extension: [] }
  const language = t.language()
  for (const a of attached) {
    if (a.client && a.config.languages.includes(language))
      return { client: a.client, extension: a.client.plugin(fileUri(t.path), language) }
  }
  return { extension: [] }
}

/** Gives an editor the extension of its server. Called again when its language or the servers change. */
export function refresh(t: Tracked): void {
  const { client, extension } = extensionFor(t)
  if (tracked.get(t) === client) return
  tracked.set(t, client)
  t.view.dispatch({ effects: t.slot.reconfigure(extension) })
}

/** Starts attaching servers to an editor; the result stops it. */
export function track(t: Tracked): () => void {
  tracked.set(t, undefined)
  refresh(t)
  return () => void tracked.delete(t)
}

function refreshAll() {
  for (const t of tracked.keys()) refresh(t)
}

/** Whether the server an editor has offers a capability, such as renameProvider. */
export function offers(view: EditorView, capability: string): boolean {
  const caps = LSPPlugin.get(view)?.client.serverCapabilities as Record<string, unknown> | null | undefined
  return !!caps?.[capability]
}

interface Running {
  client: LSPClient
  /** Settles when this connection has closed. */
  closed: Promise<void>
  stop(): Promise<void>
}

/** One connection: a channel, and a client on it, initialized. */
async function connect(config: LanguageServerConfig): Promise<Running> {
  const channel = await config.open()
  const handlers = new Set<(m: string) => void>()
  let alive = true
  let closeIt: () => void = () => {}
  const closed = new Promise<void>((resolve) => {
    closeIt = resolve
  })
  channel.onMessage((m) => {
    for (const h of handlers) h(m)
  })
  channel.onClose(() => {
    alive = false
    closeIt()
  })
  // A client on a closed connection still says goodbye for the files it had open; those sends are dropped.
  const transport: Transport = {
    send: (m) => {
      if (alive) channel.send(m)
    },
    subscribe: (h) => void handlers.add(h),
    unsubscribe: (h) => void handlers.delete(h),
  }
  const client = new LSPClient({
    rootUri: config.workspace ? fileUri(config.workspace) : undefined,
    initializationOptions: config.options,
    extensions: languageServerExtensions(),
    timeout: 10_000,
  })
  client.connect(transport)
  try {
    await Promise.race([
      client.initializing,
      closed.then(() => Promise.reject(new Error(`${config.name} closed before it was ready`))),
    ])
  } catch (e) {
    client.disconnect()
    channel.dispose()
    throw e
  }
  return {
    client,
    closed,
    async stop() {
      alive = false
      client.disconnect()
      channel.dispose()
      closeIt()
    },
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Starts a client for `config.languages` on a channel, and resolves once the server has initialized. With
 * `reconnect`, a connection that drops is opened again (the client is made anew, and the open files are sent again).
 */
export async function attachLanguageServer(config: LanguageServerConfig): Promise<LanguageServer> {
  const policy = config.reconnect
  const entry: Attached = { config }
  let stopped = false
  let current = await connect(config)
  entry.client = current.client
  attached.add(entry)
  refreshAll()
  config.onState?.("ready")
  let over: () => void = () => {}
  const closed = new Promise<void>((resolve) => {
    over = resolve
  })
  const detach = () => {
    entry.client = undefined
    attached.delete(entry)
    refreshAll()
  }
  const finish = () => {
    if (!stopped) config.onState?.("stopped")
    stopped = true
    detach()
    over()
  }
  void (async () => {
    for (;;) {
      await current.closed
      if (stopped || !policy) return finish()
      entry.client = undefined
      refreshAll()
      config.onState?.("reconnecting")
      const max = policy.maxAttempts ?? 6
      let delay = policy.delayMs ?? 1000
      let next: Running | undefined
      for (let attempt = 0; attempt < max && !stopped && !next; attempt++) {
        await wait(delay)
        delay = Math.min(delay * 2, 15_000)
        if (stopped) break
        next = await connect(config).catch(() => undefined)
      }
      if (!next) return finish()
      if (stopped) {
        await next.stop()
        return
      }
      current = next
      entry.client = next.client
      refreshAll()
      config.onState?.("ready")
    }
  })()
  return {
    closed,
    async dispose() {
      stopped = true
      detach()
      await current.stop()
      over()
    },
  }
}
