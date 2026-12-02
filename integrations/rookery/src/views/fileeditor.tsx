// A text file on a host in the code editor: opened through the host's file methods, saved with the SHA-256 it was
// read at (Files.write's ifMatch), so a file that changed on the host since is a conflict the person decides, not an
// overwrite. The file is watched with Files.stat while it is open: a clean editor follows a change on disk, a dirty
// one says so. A file bigger than one read opens read-only (labelled), never cut.

import { Badge, Button, Callout, IconButton } from "@crow/kit"
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import type { FileInfo } from "../api"
import { attachFor, type LspHost, type LspStatus } from "../lsp"
import { Code, describe } from "../rpc"
import { copyText } from "./clipboard"
import { CodeEditor } from "./code"
import type { Ctx } from "./common"

/** The calls a file editor makes, bound to one path and account. */
export interface FileStore {
  /** The file's content and its SHA-256. */
  read(): Promise<{ info: FileInfo; sha256: Uint8Array; data: Uint8Array }>
  /** What the path is now, without its content. */
  stat(): Promise<FileInfo | null>
  /** Writes the file: only while its SHA-256 is `ifMatch`, or over whatever is there when it is absent. */
  write(data: Uint8Array, ifMatch?: Uint8Array): Promise<FileInfo>
}

/** Whether a write was refused because the file changed since it was read (status Aborted, core section 8). */
export const isConflict = (e: unknown) => (e as { code?: number } | undefined)?.code === Code.aborted

export async function sha256(data: Uint8Array): Promise<Uint8Array | undefined> {
  try {
    return new Uint8Array(await crypto.subtle.digest("SHA-256", data as BufferSource))
  } catch {
    return undefined
  }
}

const same = (a: FileInfo | null, b: FileInfo) => !!a && a.size === b.size && +a.modifiedAt === +b.modifiedAt

export interface FileEditorProps {
  ctx: Ctx
  store: FileStore
  path: string
  /** Whether the host lets this account write the file. */
  writable: boolean
  /** How often the file is looked at on the host, in ms. 0: not at all. Default 5000. */
  watch?: number
  /** Language servers on the host: the file's own server runs in its workspace while it is open. */
  lsp?: { host: LspHost; key: string }
  /** More buttons in the toolbar, before Save. */
  actions?: ReactNode
  /** Called when the file has been read or saved, for the view's size and date. */
  onInfo?: (info: FileInfo) => void
}

type State = { text: string; saved: string; sha?: Uint8Array; info: FileInfo; partial: boolean }

const enc = new TextEncoder()

export function FileEditor(p: FileEditorProps): ReactNode {
  const [state, setState] = useState<State | undefined>()
  const [text, setText] = useState("")
  const [error, setError] = useState<string | undefined>()
  const [conflict, setConflict] = useState(false)
  const [changed, setChanged] = useState(false)
  const [busy, setBusy] = useState(false)
  const [lspStatus, setLspStatus] = useState<LspStatus | undefined>()
  const [wrap, setWrap] = useState(savedWrap)

  const dirty = !!state && text !== state.saved
  const stateRef = useRef(state)
  stateRef.current = state
  const textRef = useRef(text)
  textRef.current = text
  const busyRef = useRef(busy)
  busyRef.current = busy
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty
  const goneRef = useRef(false)
  const releaseLspRef = useRef<(() => void) | undefined>(undefined)
  // The store and onInfo as the async reads and the watch see them: a caller may pass new ones on every draw, and
  // that must not read the file again (which would drop unsaved changes). Another file is another FileEditor (key).
  const storeRef = useRef(p.store)
  storeRef.current = p.store
  const onInfoRef = useRef(p.onInfo)
  onInfoRef.current = p.onInfo

  const adopt = useCallback(async (info: FileInfo, data: Uint8Array, sha?: Uint8Array) => {
    const s = new TextDecoder().decode(data)
    const sum = sha ?? (await sha256(data))
    if (goneRef.current) return
    setState({ text: s, saved: s, sha: sum, info, partial: info.size > data.length })
    setText(s)
    setConflict(false)
    setChanged(false)
    onInfoRef.current?.(info)
  }, [])

  const open = useCallback(async () => {
    try {
      setError(undefined)
      const r = await storeRef.current.read()
      await adopt(r.info, r.data, r.sha256)
    } catch (e) {
      if (!goneRef.current) setError(describe(e))
    }
  }, [adopt])

  useEffect(() => {
    goneRef.current = false
    void open()
    return () => {
      goneRef.current = true
      releaseLspRef.current?.()
      releaseLspRef.current = undefined
    }
  }, [open])

  // Once Monaco is up, the host's server for this file's language (if installed) is attached to it.
  const startLsp = async () => {
    if (!p.lsp || !p.ctx.code || releaseLspRef.current) return
    try {
      const code = await p.ctx.code()
      const release = await attachFor(code, p.lsp.host, p.lsp.key, p.path, setLspStatus)
      if (goneRef.current) release?.()
      else releaseLspRef.current = release
    } catch {
      // No language server is no reason to stop editing; the badge simply isn't there.
    }
  }

  const save = async (force = false) => {
    const s = stateRef.current
    if (!s || busyRef.current || s.partial || !p.writable) return
    busyRef.current = true
    setBusy(true)
    try {
      const t = textRef.current
      const data = enc.encode(t)
      const info = await storeRef.current.write(data, force ? undefined : s.sha)
      const nextSha = await sha256(data)
      if (goneRef.current) return
      setState({ ...s, saved: t, sha: nextSha, info })
      setConflict(false)
      setChanged(false)
      setError(undefined)
      onInfoRef.current?.(info)
    } catch (e) {
      if (goneRef.current) return
      if (isConflict(e)) setConflict(true)
      else setError(describe(e))
    } finally {
      busyRef.current = false
      if (!goneRef.current) setBusy(false)
    }
  }

  // Watch the file: a clean editor takes what is on disk, a dirty one is told.
  const every = p.watch ?? 5000
  useEffect(() => {
    if (every <= 0) return
    const timer = setInterval(async () => {
      const s = stateRef.current
      if (!s || busyRef.current) return
      try {
        const now = await storeRef.current.stat()
        if (!now || same(now, s.info)) return
        if (dirtyRef.current) setChanged(true)
        else await open()
      } catch {
        // A host that doesn't answer is shown by the next save, not by the watch.
      }
    }, every)
    return () => clearInterval(timer)
  }, [every, open])

  const toggleWrap = () => {
    const w = !wrap
    setWrap(w)
    saveWrap(w)
  }
  const copy = async () =>
    p.ctx.ui.toast((await copyText(text)) ? { title: "Copied", tone: "ok" } : { title: "Could not copy", tone: "danger" })

  return (
    <div className="rk-file" data-file={dirty ? "dirty" : "clean"}>
      {error ? <Callout tone="danger">{error}</Callout> : null}
      {conflict ? (
        <Callout tone="warn" title="Changed on the host">
          <div className="rk-row rk-row--tight">
            <Button size="sm" variant="danger" onClick={() => void save(true)}>
              Overwrite
            </Button>
            <Button size="sm" onClick={() => void open()}>
              Reload
            </Button>
          </div>
        </Callout>
      ) : null}
      {changed && !conflict ? (
        <Callout tone="info" title="Changed on the host">
          <div className="rk-row rk-row--tight">
            <Button size="sm" onClick={() => void open()}>
              Reload
            </Button>
          </div>
        </Callout>
      ) : null}
      {state ? (
        <>
          <div className="rk-file__bar">
            {dirty ? <Badge tone="warn">Unsaved changes</Badge> : <Badge>Saved</Badge>}
            {!p.writable || state.partial ? <Badge>Read-only</Badge> : null}
            {lspStatus ? (
              <Badge tone={lspStatus.state === "ready" ? "ok" : "warn"}>
                {lspStatus.state === "ready" ? lspStatus.server : `${lspStatus.server}: ${lspStatus.state}`}
              </Badge>
            ) : null}
            <span className="rk-grow" />
            <IconButton icon="wrap-text" label="Wrap lines" size="sm" variant={wrap ? "primary" : "ghost"} onClick={toggleWrap} />
            <IconButton icon="copy" label="Copy contents" size="sm" variant="ghost" onClick={() => void copy()} />
            {p.actions}
            {dirty ? (
              <Button size="sm" onClick={() => setText(state.saved)}>
                Revert
              </Button>
            ) : null}
            {p.writable && !state.partial ? (
              <Button size="sm" variant="primary" icon="check" busy={busy} disabled={!dirty} onClick={() => void save()}>
                Save
              </Button>
            ) : null}
          </div>
          <div className="rk-file__body">
            <CodeEditor
              ctx={p.ctx}
              bare
              label={`Editing ${p.path}`}
              path={p.path}
              value={text}
              readOnly={!p.writable || state.partial}
              options={{ wordWrap: wrap ? "on" : "off" }}
              onChange={setText}
              onSave={() => void save()}
              onReady={() => void startLsp()}
            />
          </div>
        </>
      ) : null}
    </div>
  )
}

const wrapKey = "rookery.file.wrap"
function savedWrap(): boolean {
  try {
    return localStorage.getItem(wrapKey) === "1"
  } catch {
    return false
  }
}
function saveWrap(on: boolean): void {
  try {
    localStorage.setItem(wrapKey, on ? "1" : "0")
  } catch {
    // a per-viewer convenience only
  }
}
