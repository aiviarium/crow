// A host's files: a browser (folders as segments of the trail, a table with icons, a path bar, drop to upload), a file
// as a segment of its own with the editor filling the view, and a narrow panel for a quick look. Everything goes
// through the host's file methods, as the agent or, for a manager, as another account (Files.*As).

import type { Ref } from "@crow/kit"
import { Badge, Button, Empty, Icon, IconButton, Popover, RadioGroup, Switch, Table, useNav, usePhone } from "@crow/kit"
import { type DragEvent, Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import type { FileInfo, HostInfo, LocalAccount } from "../api"
import { atLeast, bytes, cleanPath, joinPath, looksLikeText, parentPath, pathSteps, rootOf, when } from "../format"
import { useLoad } from "../load"
import { describe } from "../rpc"
import { copyText } from "./clipboard"
import { CodeEditor } from "./code"
import { type Ctx, kinds, Loading, Page, useAction } from "./common"
import { FileEditor } from "./fileeditor"

// ---------- what a row shows ----------

const IMAGE = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif", "svg", "ico", "bmp"])
const ARCHIVE = new Set(["zip", "tar", "gz", "tgz", "xz", "bz2", "7z", "rar", "zst", "deb", "rpm", "iso", "img"])
const CODE = new Set([
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "go",
  "rs",
  "py",
  "rb",
  "c",
  "h",
  "cc",
  "cpp",
  "hpp",
  "java",
  "kt",
  "cs",
  "php",
  "lua",
  "sh",
  "bash",
  "zsh",
  "fish",
  "sql",
  "html",
  "css",
  "scss",
  "vue",
  "svelte",
  "json",
  "yaml",
  "yml",
  "toml",
  "xml",
  "nix",
])

export const extOf = (name: string): string => {
  const i = name.lastIndexOf(".")
  return i > 0 ? name.slice(i + 1).toLowerCase() : ""
}

export const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1) || "/"

/** The icon of a file by what it is: a folder, a link, a picture, an archive, code or plain text. */
export function iconFor(f: Pick<FileInfo, "kind" | "path">): string {
  if (f.kind === "directory") return "folder"
  if (f.kind === "symlink") return "link"
  const ext = extOf(nameOf(f.path))
  if (IMAGE.has(ext)) return "image"
  if (ARCHIVE.has(ext)) return "archive"
  if (CODE.has(ext)) return "code"
  if (f.kind === "file") return "file-text"
  return "file"
}

export const isImage = (path: string) => IMAGE.has(extOf(nameOf(path)))

/** Permission bits as ls shows them: rwxr-xr-x. */
export function perms(mode: number): string {
  let out = ""
  for (let i = 0; i < 3; i++) {
    const m = (mode >> (6 - 3 * i)) & 7
    out += (m & 4 ? "r" : "-") + (m & 2 ? "w" : "-") + (m & 1 ? "x" : "-")
  }
  return out
}

/** Logs and what the host writes into are shown, not edited. */
export const looksLikeLog = (path: string) =>
  /\.(log|out|err)$/i.test(path) || path.startsWith("/var/log/") || path.startsWith("/proc/")

export type SortKey = "name" | "size" | "modifiedAt" | "mode"
export interface Sorting {
  key: SortKey
  dir: "asc" | "desc"
}

/** Folders first, then by the column; names compare as a person reads them (file2 before file10). */
export function sortFiles(rows: readonly FileInfo[], sort: Sorting): FileInfo[] {
  const sign = sort.dir === "asc" ? 1 : -1
  const dirs = (f: FileInfo) => (f.kind === "directory" ? 0 : 1)
  const byName = (a: FileInfo, b: FileInfo) =>
    nameOf(a.path).localeCompare(nameOf(b.path), undefined, { numeric: true, sensitivity: "base" })
  const by = (a: FileInfo, b: FileInfo): number => {
    switch (sort.key) {
      case "size":
        return a.size - b.size || byName(a, b)
      case "modifiedAt":
        return +a.modifiedAt - +b.modifiedAt || byName(a, b)
      case "mode":
        return a.mode - b.mode || byName(a, b)
      default:
        return byName(a, b)
    }
  }
  return [...rows].sort((a, b) => dirs(a) - dirs(b) || sign * by(a, b))
}

// ---------- what is kept on the device ----------

interface Prefs {
  hidden: boolean
  columns: { size: boolean; modifiedAt: boolean; mode: boolean }
  sort: Sorting
}
const prefsKey = "rookery.files.prefs"
const defaults = (): Prefs => ({
  hidden: false,
  columns: { size: true, modifiedAt: true, mode: false },
  sort: { key: "name", dir: "asc" },
})

function savedPrefs(): Prefs {
  try {
    const raw = JSON.parse(localStorage.getItem(prefsKey) ?? "null") as Partial<Prefs> | null
    const d = defaults()
    return raw ? { hidden: !!raw.hidden, columns: { ...d.columns, ...raw.columns }, sort: raw.sort ?? d.sort } : d
  } catch {
    return defaults()
  }
}
function savePrefs(p: Prefs) {
  try {
    localStorage.setItem(prefsKey, JSON.stringify(p))
  } catch {
    // a per-viewer convenience only
  }
}

const accountKey = (host: string) => `rookery.files.account.${host}`

/** The account the Files view acted as last on a host, or the agent. */
function savedAccount(host: string): string {
  try {
    return localStorage.getItem(accountKey(host)) || "agent"
  } catch {
    return "agent"
  }
}
function saveAccount(host: string, account: string): void {
  try {
    if (account === "agent") localStorage.removeItem(accountKey(host))
    else localStorage.setItem(accountKey(host), account)
  } catch {
    // a per-viewer convenience only
  }
}

export interface FilesDeps {
  /** The host's own handle and whether it is reachable, as host.tsx has them. */
  useHost: (ctx: Ctx, id: string) => { host: { value: () => HostInfo | undefined }; h: ReturnType<Ctx["api"]["host"]> }
  WhenReachable: (p: { ctx: Ctx; id: string; children: () => ReactNode }) => ReactNode
  places: { hosts: string }
}

export function filesViews(ctx: Ctx, deps: FilesDeps) {
  const k = kinds(ctx.ns)
  const { useHost, WhenReachable } = deps

  /** A folder of a host, as a segment under the host: the trail shows the folders drilled through. */
  const folderRef = (host: string, path: string): Ref => ({
    kind: k.folder,
    id: `${host}:${path}`,
    label: path === "/" ? "/" : nameOf(path),
    params: { host, path },
  })
  /** A file of a host: a segment with the editor, or the panel's quick look. */
  const fileRef = (host: string, path: string, as?: string): Ref => ({
    kind: k.file,
    id: `${host}:${path}`,
    label: nameOf(path),
    params: { host, path, ...(as ? { as } : {}) },
  })

  /** The host's Files view: its roots, and the first one's folder; a folder opened from it drills in. */
  function HostFiles(p: { target: Ref }) {
    return <FilesBrowser key={p.target.id} host={p.target.id} />
  }

  /** A folder drilled into from Files, or from the folder above it. */
  function FolderFiles(p: { target: Ref }) {
    const host = p.target.params?.host
    return host ? <FilesBrowser key={host} host={host} dir={p.target.params?.path ?? "/"} /> : null
  }

  // ---------- the browser ----------

  function FilesBrowser(p: { host: string; dir?: string }) {
    const id = p.host
    const { h } = useHost(ctx, id)
    const isPhone = usePhone()
    // The host's view browses here until a folder is opened; a folder segment shows its own path.
    const [local, setLocal] = useState<string>()
    const dir = p.dir ?? local
    const dirRef = useRef(dir)
    dirRef.current = dir
    const [prefs, setPrefs] = useState(savedPrefs)
    const update = (f: (x: Prefs) => Prefs) => {
      setPrefs((cur) => {
        const next = f(cur)
        savePrefs(next)
        return next
      })
    }
    // Who the methods act as: the agent, or for a manager root or another of the host's accounts, through the
    // methods ending in As, which an older rookeryd lacks. The choice is kept per host.
    const [account, setAccount] = useState(() => savedAccount(id))
    const accountRef = useRef(account)
    accountRef.current = account
    const [accounts, setAccounts] = useState<LocalAccount[]>([])
    const find = (list: LocalAccount[], a: string) => (a === "agent" ? undefined : list.find((x) => x.name === a))
    const picked = find(accounts, account)
    const as = picked?.name
    const readAccounts = async () => {
      if (!h.filesAs()) return []
      try {
        const info = await ctx.api.hosts.get(id)
        return atLeast(info.level, "manage") ? await h.fileAccounts() : []
      } catch {
        return []
      }
    }
    const status = useLoad(async () => {
      const [s, list] = await Promise.all([h.status(), readAccounts()])
      setAccounts(list)
      const first = (find(list, accountRef.current)?.roots ?? s.roots)[0]
      if (!dirRef.current && first) queueMicrotask(() => browse(first.path))
      return s
    }, [id])
    const act = useAction(ctx)
    // Loaded again when the folder or the account it is read as changes.
    const listing = useLoad(async () => (dir ? h.list(dir, as) : null), [id, dir, as])
    /** Shows a folder here, without drilling: the host's own view picking a root. */
    const browse = (d: string) => {
      setLocal(d)
    }
    /** Opens a folder: in from the one shown, or in place of it when it is not under it (a root, a typed path). */
    const go = (d: string) => {
      const here = dirRef.current
      const under = !!here && d !== here && (here === "/" ? d.startsWith("/") : d.startsWith(`${here}/`))
      if (!p.dir && !under && d !== here) return browse(d)
      ctx.ui.nav.open(folderRef(id, d), { from: `${ctx.ns}.host.files`, as: under ? "push" : "replace" })
    }
    /** Goes to a typed path: in place of the folder shown, as a root is, in the host's own view. */
    const goTyped = (d: string) => (p.dir ? go(d) : browse(d))
    const roots = picked?.roots ?? status.value()?.roots ?? []
    const rootHere = dir ? rootOf(roots, dir) : undefined
    const writable = !!rootHere?.writable
    const pickAccount = (a: string) => {
      setAccount(a)
      saveAccount(id, a)
      const first = (find(accounts, a)?.roots ?? status.value()?.roots ?? [])[0]
      if (first) go(first.path)
      else void listing.reload()
    }

    // ---- opening, and what can be done to a file
    const openFile = (f: FileInfo) => ctx.ui.nav.open(fileRef(id, f.path, as), { from: `${ctx.ns}.host.files`, as: "push" })
    const preview = (f: FileInfo) => ctx.ui.nav.openPanel(`${ctx.ns}.file`, fileRef(id, f.path, as))
    /** Where a link points, as an absolute path: the host's read and list do not follow links themselves. */
    const linkTarget = (f: FileInfo) => {
      const t = f.target ?? ""
      return cleanPath(t.startsWith("/") ? t : joinPath(parentPath(f.path), t)) ?? f.path
    }
    const openEntry = async (f: FileInfo) => {
      if (f.kind === "directory") return go(f.path)
      if (f.kind === "symlink") {
        const to = linkTarget(f)
        const target = await h.stat(to, as).catch(() => null)
        return target?.kind === "directory" ? go(to) : openFile({ ...f, path: to })
      }
      openFile(f)
    }
    const upload = (files: File[]) =>
      act.run(
        "Uploading",
        async () => {
          for (const file of files) await h.write_(joinPath(dir!, file.name), new Uint8Array(await file.arrayBuffer()), true, as)
          await listing.reload()
        },
        files.length === 1 ? `Uploaded ${files[0]!.name}` : `Uploaded ${files.length} files`,
      )
    const download = (f: FileInfo) =>
      act.run("Downloading", async () => {
        const { data } = await h.read(f.path, Math.max(f.size, 1), as)
        const a = document.createElement("a")
        a.href = URL.createObjectURL(new Blob([data as BlobPart]))
        a.download = nameOf(f.path)
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
      })
    const rename = async (f: FileInfo) => {
      const to = await ctx.ui.prompt({
        title: "Rename",
        field: { key: "name", kind: "text", required: true },
        value: nameOf(f.path),
        confirm: "Rename",
      })
      if (typeof to !== "string" || !to || to === nameOf(f.path) || to.includes("/")) return
      await act.run("Renaming", async () => {
        const { data } = await h.read(f.path, Math.max(f.size, 1), as)
        // Written without overwrite: a name that is taken is an error, not a loss.
        await h.write_(joinPath(parentPath(f.path), to), data, false, as)
        await h.remove(f.path, false, as)
        await listing.reload()
      })
    }
    const copyPath = async (f: FileInfo) =>
      ctx.ui.toast((await copyText(f.path)) ? { title: "Path copied", tone: "ok" } : { title: "Could not copy", tone: "danger" })
    const remove = async (f: FileInfo) => {
      const ok = await ctx.ui.confirm({
        title: `Delete ${nameOf(f.path)}?`,
        body: f.kind === "directory" ? "The folder and everything in it go." : undefined,
        confirm: "Delete",
        danger: true,
      })
      if (ok)
        await act.run("Deleting", async () => {
          await h.remove(f.path, f.kind === "directory", as)
          await listing.reload()
        })
    }
    const menu = (f: FileInfo) => {
      const dirRow = f.kind === "directory"
      return [
        { label: "Open", icon: dirRow ? "folder-open" : "file-text", group: "open", run: () => void openEntry(f) },
        ...(dirRow ? [] : [{ label: "Preview", icon: "eye", group: "open", run: () => preview(f) }]),
        { label: "Download", icon: "download", group: "copy", disabled: dirRow, run: () => void download(f) },
        { label: "Copy path", icon: "copy", group: "copy", run: () => void copyPath(f) },
        { label: "Rename", icon: "pencil", group: "change", disabled: dirRow || !writable, run: () => void rename(f) },
        { label: "Delete", icon: "trash", danger: true, disabled: !writable, run: () => void remove(f) },
      ]
    }

    // ---- the rows
    const rows = () => {
      const all = listing.value()?.entries ?? []
      const shown = prefs.hidden ? all : all.filter((f) => !nameOf(f.path).startsWith("."))
      return sortFiles(shown, prefs.sort)
    }
    const byKey = (key: string) => (listing.value()?.entries ?? []).find((f) => f.path === key)
    const columns = () => {
      const c = prefs.columns
      return [
        {
          key: "name",
          title: "Name",
          sortable: true,
          render: (f: FileInfo) => (
            <span className="rk-files__name">
              <Icon name={iconFor(f)} size="sm" />
              <span className="rk-files__label">{nameOf(f.path)}</span>
              {f.kind === "symlink" && f.target ? <span className="rk-files__target">{f.target}</span> : null}
            </span>
          ),
        },
        ...(c.size
          ? [
              {
                key: "size",
                title: "Size",
                align: "end" as const,
                sortable: true,
                width: "96px",
                render: (f: FileInfo) => <span className="sp-muted">{f.kind === "file" ? bytes(f.size) : ""}</span>,
              },
            ]
          : []),
        ...(c.modifiedAt
          ? [
              {
                key: "modifiedAt",
                title: "Changed",
                sortable: true,
                width: "160px",
                render: (f: FileInfo) => <span className="sp-muted">{when(f.modifiedAt)}</span>,
              },
            ]
          : []),
        ...(c.mode
          ? [
              {
                key: "mode",
                title: "Mode",
                sortable: true,
                width: "110px",
                render: (f: FileInfo) => <span className="rk-files__mode">{perms(f.mode)}</span>,
              },
            ]
          : []),
      ]
    }

    // ---- drop to upload, the keys of a browser
    const [dropping, setDropping] = useState(false)
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes("Files")
    const root = useRef<HTMLDivElement | null>(null)
    const picker = useRef<HTMLInputElement | null>(null)
    const [editing, setEditing] = useState(false)
    const editingRef = useRef(editing)
    editingRef.current = editing
    useEffect(() => {
      const onWindowKey = (e: KeyboardEvent) => {
        const el = root.current
        if (!el?.isConnected || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "l" || e.shiftKey || e.altKey) return
        const at = document.activeElement
        if (at && at !== document.body && !el.contains(at)) return
        e.preventDefault()
        setEditing(true)
      }
      window.addEventListener("keydown", onWindowKey)
      return () => window.removeEventListener("keydown", onWindowKey)
    }, [])
    const rowOf = (el: EventTarget | null) => {
      const key = (el as HTMLElement | null)?.closest<HTMLElement>("tr[data-key]")?.dataset.key
      return key ? byKey(key) : undefined
    }

    return (
      <WhenReachable ctx={ctx} id={id}>
        {() => (
          <Page label="Host files">
            <Loading data={status} what="the file roots">
              {() => (
                // biome-ignore lint/a11y/noStaticElementInteractions: the rows are the table's; this takes their double-click, Enter and drops
                <div
                  className="rk-files"
                  data-dropping={dropping ? "" : undefined}
                  ref={root}
                  onDragOver={(e) => {
                    if (!writable || !hasFiles(e)) return
                    e.preventDefault()
                    setDropping(true)
                  }}
                  onDragLeave={(e) => {
                    if (e.relatedTarget && root.current?.contains(e.relatedTarget as Node)) return
                    setDropping(false)
                  }}
                  onDrop={(e) => {
                    setDropping(false)
                    if (!writable || !hasFiles(e)) return
                    e.preventDefault()
                    const files = [...(e.dataTransfer?.files ?? [])]
                    if (files.length) void upload(files)
                  }}
                  onDoubleClick={(e) => {
                    const f = rowOf(e.target)
                    if (f) void openEntry(f)
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" || editingRef.current) return
                    const f = (e.target as HTMLElement).matches("tr[data-key]") ? rowOf(e.target) : undefined
                    if (f) {
                      e.preventDefault()
                      void openEntry(f)
                    }
                  }}
                >
                  <div className="rk-files__bar">
                    <Location
                      roots={roots}
                      dir={dir}
                      accounts={accounts}
                      account={as ?? "agent"}
                      onRoot={go}
                      onAccount={pickAccount}
                    />
                    <PathBar dir={dir} editing={editing} onEditing={setEditing} onGo={goTyped} />
                    <Popover
                      title="View"
                      side="bottom"
                      trigger={(t) => (
                        <button
                          {...t}
                          type="button"
                          className="sp-icon-btn sp-icon-btn--sm"
                          data-variant="ghost"
                          aria-label="View"
                        >
                          <Icon name="sliders-horizontal" size="sm" />
                        </button>
                      )}
                    >
                      <div className="rk-files__view">
                        <Switch
                          label="Hidden files"
                          checked={prefs.hidden}
                          onChange={(v) => update((x) => ({ ...x, hidden: v }))}
                        />
                        <Switch
                          label="Size"
                          checked={prefs.columns.size}
                          onChange={(v) => update((x) => ({ ...x, columns: { ...x.columns, size: v } }))}
                        />
                        <Switch
                          label="Changed"
                          checked={prefs.columns.modifiedAt}
                          onChange={(v) => update((x) => ({ ...x, columns: { ...x.columns, modifiedAt: v } }))}
                        />
                        <Switch
                          label="Mode"
                          checked={prefs.columns.mode}
                          onChange={(v) => update((x) => ({ ...x, columns: { ...x.columns, mode: v } }))}
                        />
                      </div>
                    </Popover>
                    <IconButton icon="refresh" label="Refresh" size="sm" variant="ghost" onClick={() => void listing.reload()} />
                    {writable ? (
                      <>
                        <IconButton
                          icon="upload"
                          label="Upload"
                          size="sm"
                          busy={act.busy()}
                          onClick={() => picker.current?.click()}
                        />
                        <input
                          ref={picker}
                          type="file"
                          multiple
                          hidden
                          aria-label="Files to upload"
                          onChange={(ev) => {
                            const input = ev.currentTarget
                            const files = [...(input.files ?? [])]
                            input.value = ""
                            if (files.length) void upload(files)
                          }}
                        />
                      </>
                    ) : null}
                  </div>
                  {dir ? (
                    <Loading data={listing} what="the folder">
                      {() => (
                        <Table
                          rows={rows()}
                          rowKey={(f: FileInfo) => f.path}
                          label="Files"
                          columns={columns()}
                          sort={prefs.sort}
                          onSort={(s) => update((x) => ({ ...x, sort: (s as Sorting | undefined) ?? defaults().sort }))}
                          // A touch has no double-click: on a phone a tap opens.
                          onOpen={isPhone ? (f: FileInfo) => void openEntry(f) : undefined}
                          menu={menu}
                          empty={<Empty icon="folder-open" title="Empty folder" />}
                        />
                      )}
                    </Loading>
                  ) : (
                    <Empty title="Pick a root" />
                  )}
                  {dropping ? (
                    <div className="rk-files__drop">
                      <Icon name="upload" />
                      <span>Drop to upload</span>
                    </div>
                  ) : null}
                </div>
              )}
            </Loading>
          </Page>
        )}
      </WhenReachable>
    )
  }

  /** One switcher for where to browse and as whom: the roots, and for a manager the accounts. */
  function Location(p: {
    roots: { path: string; label?: string; writable?: boolean }[]
    dir?: string
    accounts: LocalAccount[]
    account: string
    onRoot: (path: string) => void
    onAccount: (account: string) => void
  }) {
    const [open, setOpen] = useState(false)
    const current = p.dir ? rootOf(p.roots, p.dir) : undefined
    const label = current ? current.label || nameOf(current.path) : "Location"
    return (
      <Popover
        title="Location"
        side="bottom"
        open={open}
        onOpenChange={setOpen}
        trigger={(t) => (
          <button {...t} type="button" className="sp-btn sp-btn--sm rk-files__where-btn" aria-label="Location">
            <Icon name="hard-drive" size="sm" />
            <span className="rk-files__label">{label}</span>
            <Icon name="chevron-down" size="sm" />
          </button>
        )}
      >
        <div className="rk-files__where">
          {p.roots.map((r) => (
            <button
              key={r.path}
              type="button"
              className="rk-files__root"
              data-current={current?.path === r.path ? "" : undefined}
              onClick={() => {
                setOpen(false)
                p.onRoot(r.path)
              }}
            >
              <Icon name="folder" size="sm" />
              <span className="rk-files__label">{r.label || nameOf(r.path)}</span>
              <span className="rk-files__target">{r.path}</span>
              {!r.writable ? <Badge>Read-only</Badge> : null}
            </button>
          ))}
          {p.accounts.length > 0 ? (
            <div className="rk-files__acts">
              <div className="rk-files__heading">Act as</div>
              <RadioGroup
                label="Act as"
                value={p.account}
                options={[
                  { value: "agent", label: "Agent" },
                  ...p.accounts
                    .filter((a) => a.name !== "agent")
                    .map((a) => ({ value: a.name, label: a.name === a.user ? a.name : `${a.name} (${a.user})` })),
                ]}
                onChange={(a) => {
                  setOpen(false)
                  p.onAccount(a)
                }}
              />
            </div>
          ) : null}
        </div>
      </Popover>
    )
  }

  /** The path as segments to click; a click on the rest of the bar, or Ctrl+L, makes it a field to type in. */
  function PathBar(p: { dir?: string; editing: boolean; onEditing: (on: boolean) => void; onGo: (path: string) => void }) {
    const input = useRef<HTMLInputElement | null>(null)
    const scroller = useRef<HTMLDivElement | null>(null)
    const [bad, setBad] = useState(false)
    useEffect(() => {
      if (p.editing)
        queueMicrotask(() => {
          input.current?.focus()
          input.current?.select()
        })
    }, [p.editing])
    // The end of a long path is the part that matters: scrolled to whenever the path changes.
    // biome-ignore lint/correctness/useExhaustiveDependencies: the effect reads the DOM the new path drew, not p.dir itself; it must run when p.dir changes.
    useEffect(() => {
      queueMicrotask(() => {
        const el = scroller.current
        if (el) el.scrollLeft = el.scrollWidth
      })
    }, [p.dir])
    const commit = () => {
      const d = cleanPath(input.current?.value ?? "")
      if (!d) return setBad(true)
      setBad(false)
      p.onEditing(false)
      if (d !== p.dir) p.onGo(d)
    }
    return (
      <div className="rk-path" data-editing={p.editing ? "" : undefined} data-bad={bad ? "" : undefined}>
        {p.editing ? (
          <input
            ref={input}
            className="rk-path__input"
            aria-label="Path"
            spellCheck={false}
            defaultValue={p.dir ?? ""}
            onInput={() => setBad(false)}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === "Enter") commit()
              else if (e.key === "Escape") p.onEditing(false)
            }}
            onBlur={() => p.onEditing(false)}
          />
        ) : (
          // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: a click on the empty bar starts typing; Ctrl+L is the key for it
          <div
            className="rk-path__segs"
            ref={scroller}
            onClick={(e) => {
              if (e.target === e.currentTarget) p.onEditing(true)
            }}
          >
            <nav className="rk-path__trail" aria-label="Path">
              {pathSteps(p.dir ?? "/").map((s, i) => (
                <Fragment key={s.path}>
                  {i > 1 ? <Icon name="chevron-right" size="sm" /> : null}
                  <button
                    type="button"
                    className="rk-path__seg"
                    data-here={s.path === p.dir ? "" : undefined}
                    onClick={() => p.onGo(s.path)}
                  >
                    {s.name}
                  </button>
                </Fragment>
              ))}
            </nav>
          </div>
        )}
      </div>
    )
  }

  // ---------- one file ----------

  /** The roots the file may be written in, for the account it is opened as. */
  function useWritable(host: string, account: string | undefined) {
    const { h } = useHost(ctx, host)
    return useLoad(
      async () => (account ? ((await h.fileAccounts()).find((a) => a.name === account)?.roots ?? []) : (await h.status()).roots),
      [host, account],
    )
  }

  /** An image's bytes as a URL, revoked when the image goes. */
  function BlobImage(p: { data: Uint8Array; alt: string }) {
    const src = useMemo(() => URL.createObjectURL(new Blob([p.data as BlobPart])), [p.data])
    useEffect(() => () => URL.revokeObjectURL(src), [src])
    return <img className="rk-file__image" alt={p.alt} src={src} />
  }

  /** What a file view needs of a host: its bytes, and where it may be written. */
  function FileBody(p: { target: Ref; panel?: boolean }) {
    const host = p.target.params!.host!
    const path = p.target.params!.path!
    const account = p.target.params?.as
    const { h } = useHost(ctx, host)
    const file = useLoad(async () => {
      const { info, data } = await h.read(path, undefined, account)
      return { info, data, text: looksLikeText(data) }
    }, [host, path, account])
    const roots = useWritable(host, account)
    const download = async (info: FileInfo) => {
      try {
        const { data } = await h.read(path, Math.max(info.size, 1), account)
        const a = document.createElement("a")
        a.href = URL.createObjectURL(new Blob([data as BlobPart]))
        a.download = nameOf(path)
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
      } catch (e) {
        ctx.ui.toast({ title: "Download failed", description: describe(e), tone: "danger" })
      }
    }
    return (
      <Loading data={file} what="the file">
        {(f) =>
          f.text ? (
            <Loading data={roots} what="where the file may be written">
              {(rs) => (
                <FileEditor
                  ctx={ctx}
                  path={f.info.path}
                  writable={!!rootOf(rs, f.info.path)?.writable && !looksLikeLog(f.info.path) && !p.panel}
                  store={{
                    read: () => h.read(path, undefined, account),
                    stat: () => h.stat(path, account),
                    write: (data, ifMatch) => h.write_(path, data, true, account, ifMatch),
                  }}
                  actions={
                    <IconButton
                      icon="download"
                      label="Download"
                      size="sm"
                      variant="ghost"
                      onClick={() => void download(f.info)}
                    />
                  }
                  // The servers run as the agent: for another account's files they would see other files.
                  lsp={
                    account || p.panel
                      ? undefined
                      : { key: host, host: { servers: h.lspServers, connect: h.lspConnect, stat: (x) => h.stat(x) } }
                  }
                />
              )}
            </Loading>
          ) : (
            <div className="rk-file__other">
              {isImage(path) ? (
                <BlobImage data={f.data} alt={nameOf(path)} />
              ) : (
                <Empty icon="file" title={nameOf(path)}>
                  <Button icon="download" onClick={() => void download(f.info)}>
                    Download
                  </Button>
                </Empty>
              )}
            </div>
          )
        }
      </Loading>
    )
  }

  /** A file as a segment of its own: the editor fills the view. */
  function FileView(p: { target: Ref }) {
    const t = p.target
    return (
      <Page label="File" fill>
        <div className="rk-file-view">
          <FileBody key={`${t.params?.host}:${t.params?.path}:${t.params?.as ?? ""}`} target={t} />
        </div>
      </Page>
    )
  }

  /** What a panel shows: the target it is given, else the one the panel has drilled to (docs/ui.md 5.13). */
  const panelTarget = (p: { target?: Ref }) => {
    const t = p.target ?? ctx.ui.nav.panelTarget()
    return t?.params?.host ? t : undefined
  }

  /** A quick look at a file beside the folder: read-only, with a way to open it whole. */
  function FilePanel(p: { target?: Ref }) {
    useNav(ctx.ui.nav)
    const t = panelTarget(p)
    if (!t) return <Empty icon="file-text" title="No file" />
    return (
      <div className="rk-filepanel">
        <div className="rk-filepanel__head">
          <Icon name={iconFor({ kind: "file", path: t.params!.path! })} size="sm" />
          <span className="rk-files__label" title={t.params!.path}>
            {nameOf(t.params!.path!)}
          </span>
          <IconButton
            icon="external-link"
            label="Open"
            size="sm"
            variant="ghost"
            onClick={() => ctx.ui.nav.open(t, { from: `${ctx.ns}.host.files`, as: "push" })}
          />
        </div>
        <div className="rk-filepanel__body">
          <FilePreview key={`${t.params?.host}:${t.params?.path}:${t.params?.as ?? ""}`} target={t} />
        </div>
      </div>
    )
  }

  function FilePreview(p: { target: Ref }) {
    const { h } = useHost(ctx, p.target.params!.host!)
    const path = p.target.params!.path!
    const file = useLoad(async () => {
      const { data } = await h.read(path, 256 << 10, p.target.params?.as)
      return looksLikeText(data) ? new TextDecoder().decode(data) : undefined
    })
    return (
      <Loading data={file} what="the file">
        {(text) =>
          text !== undefined ? (
            <CodeEditor
              ctx={ctx}
              bare
              view
              label={`Preview of ${path}`}
              path={path}
              value={text ?? ""}
              options={{ wordWrap: "on" }}
            />
          ) : (
            <Empty icon="file" title={nameOf(path)} />
          )
        }
      </Loading>
    )
  }

  return { HostFiles, FolderFiles, FileView, FilePanel }
}
