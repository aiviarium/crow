// A host's text file in the code editor. Saves carry the SHA-256 it was read at, so a change on the host is a
// conflict rather than an overwrite. A file bigger than one read opens read-only rather than cut.

import type { FileInfo } from "@crow/console/api"
import { copyText } from "@crow/console/clipboard"
import type { Ctx } from "@crow/console/common"
import { Code, describe } from "@crow/console/rpc"
import type { ActionItem } from "@crow/kit"
import { Badge, Button, Callout, PageHead } from "@crow/kit"
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import { attachFor, type LspHost, type LspStatus } from "../lsp"
import { CodeEditor } from "./code"

/** The calls a file editor makes, bound to one path and account. */
export interface FileStore {
  /** The file's content and its SHA-256. */
  read(): Promise<{ info: FileInfo; sha256: Uint8Array; data: Uint8Array }>
  /** What the path is now, without its content. */
  stat(): Promise<FileInfo | null>
  /** Writes the file: only while its SHA-256 is `ifMatch`, or over whatever is there when it is absent. */
  write(data: Uint8Array, ifMatch?: Uint8Array): Promise<FileInfo>
}

/** Whether a write was refused because the file changed since it was read (status Aborted). */
export const isConflict = (e: unknown) => (e as { code?: number } | undefined)?.code === Code.aborted

/** The host's digest of a file when it sent one, else the one this page can compute; nothing when neither is there. */
export async function digestOf(sha: Uint8Array | undefined, data: Uint8Array): Promise<Uint8Array | undefined> {
  return sha?.length ? sha : await sha256(data)
}

export async function sha256(data: Uint8Array): Promise<Uint8Array | undefined> {
  try {
    return new Uint8Array(await crypto.subtle.digest("SHA-256", data as BufferSource))
  } catch {
    return undefined
  }
}

/** Past the 20 s an Rpc call takes to time out, for a store that has no deadline of its own. */
const LOOK_DEADLINE_MS = 30_000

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
  /** More actions for the head's menu: a download. */
  more?: ActionItem[]
  /** Called when the file has been read or saved, for the view's size and date. */
  onInfo?: (info: FileInfo) => void
  /** The file as the caller has just read it, so the editor draws at once instead of reading it again. */
  initial?: { info: FileInfo; data: Uint8Array; sha256?: Uint8Array }
  /**
   * Names the file across editors: unsaved changes are kept under it while the editor is away (another tab shown)
   * and come back with the next editor of the same file.
   */
  keep?: string
}

type State = { text: string; saved: string; sha?: Uint8Array; info: FileInfo; partial: boolean }

const enc = new TextEncoder()

/** Unsaved changes of files whose editor is away, and the saved text they were made on, by `keep`. */
const drafts = new Map<string, { base: string; text: string }>()

function stateOf(info: FileInfo, data: Uint8Array, sha?: Uint8Array): State {
  const s = new TextDecoder().decode(data)
  return { text: s, saved: s, sha, info, partial: info.size > data.length }
}

export function FileEditor(p: FileEditorProps): ReactNode {
  const [state, setState] = useState<State | undefined>(() => (p.initial ? stateOf(p.initial.info, p.initial.data) : undefined))
  // A draft kept from the last editor of this file, on the text it was made on; on other text it is the host's change.
  const kept = p.keep ? drafts.get(p.keep) : undefined
  const [text, setText] = useState(() => kept?.text ?? state?.saved ?? "")
  const [error, setError] = useState<string | undefined>()
  const [conflict, setConflict] = useState(false)
  const [changed, setChanged] = useState(() => !!kept && !!state && kept.base !== state.saved)
  const [busy, setBusy] = useState(false)
  const [lspStatus, setLspStatus] = useState<LspStatus | undefined>()
  const [wrap, setWrap] = useState(savedWrap)

  const dirty = !!state && text !== state.saved
  // Unsaved changes outlive the editor, for the next one of this file; a clean editor leaves none.
  const keepKey = p.keep
  useEffect(() => {
    if (!keepKey || !state) return
    if (dirty) drafts.set(keepKey, { base: state.saved, text })
    else drafts.delete(keepKey)
  }, [keepKey, state, text, dirty])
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
  // The store and onInfo as the async reads and the watch see them: a caller may pass new ones on every draw, which
  // shouldn't read the file again (that would drop unsaved changes). Another file is another FileEditor (key).
  const storeRef = useRef(p.store)
  storeRef.current = p.store
  const onInfoRef = useRef(p.onInfo)
  onInfoRef.current = p.onInfo

  const adopt = useCallback(async (info: FileInfo, data: Uint8Array, sha?: Uint8Array) => {
    const sum = await digestOf(sha, data)
    if (goneRef.current) return
    const next = stateOf(info, data, sum)
    setState(next)
    setText(next.saved)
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

  // The file as given is drawn already: it needs its SHA-256 for the first save, which the host sent with it or this page
  // works out. Otherwise it is read now.
  const initialRef = useRef(p.initial)
  useEffect(() => {
    goneRef.current = false
    const given = initialRef.current
    if (given)
      void digestOf(given.sha256, given.data).then((sum) => {
        if (goneRef.current) return
        // A page that can't hash and a host that sent nothing: the save asks the host when it comes to it.
        setState((s) => (s && !s.sha && s.info === given.info ? { ...s, sha: sum } : s))
      })
    else void open()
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
      let sha = s.sha
      if (!force && !sha) {
        // Without the digest of what the editor read there is nothing to check a save against: it is never written
        // over whatever is there. The host is asked what the file is now, and a save goes on only when it is what the
        // editor started from.
        const now = await storeRef.current.read()
        if (goneRef.current) return
        if (new TextDecoder().decode(now.data) !== s.saved) {
          setConflict(true)
          return
        }
        sha = await digestOf(now.sha256, now.data)
        if (!sha) {
          setError("This file can't be saved safely: neither the host nor this page can tell a checksum of it.")
          return
        }
      }
      const info = await storeRef.current.write(data, force ? undefined : sha)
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
    // A look that hasn't been answered yet is not followed by another, and a hidden tab doesn't look at all.
    // One that never is gives up after LOOK_DEADLINE_MS, so a host that went quiet does not stop the watch for good.
    let looking = false
    const check = async () => {
      const s = stateRef.current
      if (!s || busyRef.current || looking || document.hidden) return
      looking = true
      let deadline: ReturnType<typeof setTimeout> | undefined
      try {
        const now = await Promise.race([
          storeRef.current.stat(),
          new Promise<never>((_, reject) => {
            deadline = setTimeout(() => reject(new Error("the host did not answer")), LOOK_DEADLINE_MS)
          }),
        ])
        if (!now || same(now, s.info)) return
        if (dirtyRef.current) setChanged(true)
        else await open()
      } catch {
        // A host that doesn't answer is shown by the next save, not by the watch.
      } finally {
        clearTimeout(deadline)
        looking = false
      }
    }
    // A file given from before may have changed since: looked at once now.
    if (initialRef.current) void check()
    const timer = setInterval(check, every)
    // A tab that comes back looks at once, not at the next tick.
    const shown = () => void check()
    document.addEventListener("visibilitychange", shown)
    return () => {
      clearInterval(timer)
      document.removeEventListener("visibilitychange", shown)
    }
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
          <PageHead
            actions={[
              { label: wrap ? "Stop wrapping lines" : "Wrap lines", icon: "wrap-text", primary: true, run: toggleWrap },
              { label: "Copy contents", icon: "copy", run: () => void copy() },
              ...(p.more ?? []),
              ...(dirty ? [{ label: "Revert", icon: "rotate-ccw", group: "change", run: () => setText(state.saved) }] : []),
            ]}
            label={`${p.path} actions`}
          >
            {dirty ? <Badge tone="warn">Unsaved changes</Badge> : null}
            {!p.writable || state.partial ? <Badge>Read-only</Badge> : null}
            {lspStatus && lspStatus.state !== "ready" ? (
              <Badge tone="warn">{`${lspStatus.server}: ${lspStatus.state}`}</Badge>
            ) : null}
            {p.writable && !state.partial ? (
              <Button size="sm" variant="primary" icon="check" busy={busy} disabled={!dirty} onClick={() => void save()}>
                Save
              </Button>
            ) : null}
          </PageHead>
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
