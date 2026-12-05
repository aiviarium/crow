// A host's files: the browser, a file as a segment of its own with the editor, and a panel for a quick look.

import type { FileInfo, FileRoot, HostInfo, LocalAccount } from "@crow/console/api"
import { copyText } from "@crow/console/clipboard"
import { type Ctx, kinds, Loading, Page, useAction } from "@crow/console/common"
import { atLeast, bytes, cleanPath, joinPath, looksLikeText, parentPath, rootOf, when } from "@crow/console/format"
import { useLoad } from "@crow/console/load"
import { asRpcError, Code, describe, RpcError } from "@crow/console/rpc"
import type { ActionItem, Ref, TreeNode } from "@crow/kit"
import { Badge, Button, Empty, Icon, IconButton, PageHead, Popover, RadioGroup, Tree, useNav } from "@crow/kit"
import { type DragEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { CodeEditor } from "./code"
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

/** A root's name on the Location button: one word, the folder's own name, "System" for the whole of it. */
export function shortName(r: { path: string; label?: string }): string {
  if (r.label && !/\s/.test(r.label)) return r.label
  return r.path === "/" ? "System" : nameOf(r.path)
}

/** What the files can be sorted by, for the View menu (a narrow list has no column heads to click). */
const SORTS: { value: SortKey; label: string }[] = [
  { value: "name", label: "Name" },
  { value: "size", label: "Size" },
  { value: "modifiedAt", label: "Changed" },
  { value: "mode", label: "Mode" },
]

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
  const k = kinds
  const { useHost, WhenReachable } = deps

  /** A folder of a host, as a segment under the host: an older link to a folder, shown as that folder's tree. */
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

  /** The host's Files view: its roots, and the first one's folder as a tree. */
  function HostFiles(p: { target: Ref }) {
    return <FilesBrowser key={p.target.id} host={p.target.id} />
  }

  /** A folder linked to as a segment of its own: its tree. */
  function FolderFiles(p: { target: Ref }) {
    const host = p.target.params?.host
    return host ? <FilesBrowser key={host} host={host} dir={p.target.params?.path ?? "/"} /> : null
  }

  // ---------- the browser ----------

  function FilesBrowser(p: { host: string; dir?: string }) {
    const id = p.host
    const { h } = useHost(ctx, id)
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
    /** Shows a folder here as the tree's root: the host's own view picking a root or a typed path. */
    const browse = (d: string) => {
      setLocal(d)
    }
    /** Shows another folder as the tree's root (a root, a typed path, a link to a folder): in place, never drilled into. */
    const go = (d: string) => {
      if (!p.dir) return browse(d)
      if (d !== dirRef.current) ctx.ui.nav.open(folderRef(id, d), { from: `${ctx.ns}.host.files`, as: "replace" })
    }
    const goTyped = go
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
      if (f.kind === "directory") return toggle(f.path)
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
          const into = uploadDir()
          for (const file of files) await h.write_(joinPath(into, file.name), new Uint8Array(await file.arrayBuffer()), true, as)
          await reloadAt(into)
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
        try {
          await h.rename(f.path, joinPath(parentPath(f.path), to), as)
        } catch (e) {
          if (asRpcError(e).code === Code.alreadyExists) throw new RpcError(Code.alreadyExists, `${to} is taken`)
          throw e
        }
        await reloadAt(parentPath(f.path))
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
          await reloadAt(parentPath(f.path))
        })
    }
    const menu = (f: FileInfo) => {
      const dirRow = f.kind === "directory"
      return [
        { label: "Open", icon: dirRow ? "folder-open" : "file-text", group: "open", run: () => void openEntry(f) },
        ...(dirRow ? [] : [{ label: "Preview", icon: "eye", group: "open", run: () => preview(f) }]),
        { label: "Download", icon: "download", group: "copy", disabled: dirRow, run: () => void download(f) },
        { label: "Copy path", icon: "copy", group: "copy", run: () => void copyPath(f) },
        { label: "Rename", icon: "pencil", group: "change", disabled: !writable, run: () => void rename(f) },
        { label: "Delete", icon: "trash", danger: true, disabled: !writable, run: () => void remove(f) },
      ]
    }

    // ---- the tree: the folder shown, its folders opened in place and read the first time they open
    const [kids, setKids] = useState<Record<string, FileInfo[]>>({})
    const [expanded, setExpanded] = useState<string[]>([])
    const [selected, setSelected] = useState<string | null>(null)
    // A search filters the tree by name, over the folders read so far, and opens the folders that hold a match.
    const [query, setQuery] = useState("")
    const expandedRef = useRef(expanded)
    expandedRef.current = expanded
    // biome-ignore lint/correctness/useExhaustiveDependencies: what is open belongs to the folder shown and who reads it
    useEffect(() => {
      setKids({})
      setExpanded([])
      setSelected(null)
      setQuery("")
    }, [id, dir, as])
    const loadDir = async (path: string) => {
      const l = await h.list(path, as)
      setKids((k) => ({ ...k, [path]: l.entries }))
    }
    /** Reads a folder again after a change in it: the one shown, or one open in the tree. */
    async function reloadAt(path: string) {
      if (path === dir) await listing.reload()
      else if (kids[path]) await loadDir(path)
    }
    const refresh = async () => {
      await Promise.all([listing.reload(), ...Object.keys(kids).map((k) => loadDir(k).catch(() => undefined))])
    }
    function toggle(path: string) {
      const open = expandedRef.current
      setExpanded(open.includes(path) ? open.filter((x) => x !== path) : [...open, path])
      if (!kids[path]) void loadDir(path).catch(() => undefined)
    }
    const top = listing.value()?.entries
    const index = useMemo(() => {
      const m = new Map<string, FileInfo>()
      for (const f of top ?? []) m.set(f.path, f)
      for (const list of Object.values(kids)) for (const f of list) m.set(f.path, f)
      return m
    }, [top, kids])
    /** Uploads go into the folder picked in the tree, the folder of the file picked, or the folder shown. */
    function uploadDir(): string {
      const f = selected ? index.get(selected) : undefined
      if (!f) return dir!
      return f.kind === "directory" ? f.path : parentPath(f.path)
    }
    const shown = (list: readonly FileInfo[]) =>
      sortFiles(prefs.hidden ? list : list.filter((f) => !nameOf(f.path).startsWith(".")), prefs.sort)
    const detail = (f: FileInfo) => {
      const c = prefs.columns
      return [
        c.size && f.kind === "file" ? bytes(f.size) : "",
        c.modifiedAt ? when(f.modifiedAt) : "",
        c.mode ? perms(f.mode) : "",
      ]
        .filter(Boolean)
        .join("  ·  ")
    }
    const toNode = (f: FileInfo): TreeNode => ({
      id: f.path,
      label: nameOf(f.path),
      icon: iconFor(f),
      ...(detail(f) ? { meta: detail(f) } : {}),
      ...(f.kind === "directory" ? { children: kids[f.path] ? shown(kids[f.path]!).map(toNode) : [] } : {}),
    })

    /** The tree while searching: the matches and the folders that lead to them, those folders open. */
    const found = (list: readonly FileInfo[], q: string, open: string[]): TreeNode[] =>
      shown(list).flatMap((f): TreeNode[] => {
        const mine = nameOf(f.path).toLowerCase().includes(q)
        if (f.kind !== "directory") return mine ? [toNode(f)] : []
        const inner = kids[f.path] ? found(kids[f.path]!, q, open) : []
        if (inner.length) {
          open.push(f.path)
          return [{ ...toNode(f), children: inner }]
        }
        return mine ? [toNode(f)] : []
      })

    // ---- the head: refresh and upload where there is room, the rest in its menu
    const goToFolder = async () => {
      const to = await ctx.ui.prompt({
        title: "Go to a folder",
        field: { key: "path", kind: "text", required: true },
        value: dir ?? "/",
        confirm: "Go",
      })
      const path = typeof to === "string" ? cleanPath(to) : undefined
      if (path) goTyped(path)
    }
    const check = (on: boolean) => (on ? { icon: "check" } : {})
    const column = (key: keyof Prefs["columns"], label: string): ActionItem => ({
      label,
      group: "details",
      ...check(prefs.columns[key]),
      run: () => update((x) => ({ ...x, columns: { ...x.columns, [key]: !x.columns[key] } })),
    })
    const headActions: ActionItem[] = [
      ...(writable
        ? [{ label: "Upload", icon: "upload", primary: true, busy: act.busy(), run: () => picker.current?.click() }]
        : []),
      { label: "Refresh", icon: "refresh", primary: true, run: () => void refresh() },
      { label: "Go to a folder", icon: "folder-open", group: "go", run: () => void goToFolder() },
      {
        label: "Hidden files",
        group: "show",
        ...check(prefs.hidden),
        run: () => update((x) => ({ ...x, hidden: !x.hidden })),
      },
      column("size", "Size"),
      column("modifiedAt", "Changed"),
      column("mode", "Mode"),
      ...SORTS.map((o) => {
        const on = prefs.sort.key === o.value
        return {
          label: on
            ? `Sort by ${o.label.toLowerCase()} (${prefs.sort.dir === "asc" ? "ascending" : "descending"})`
            : `Sort by ${o.label.toLowerCase()}`,
          group: "sort",
          ...check(on),
          run: () => update((x) => ({ ...x, sort: { key: o.value, dir: on && x.sort.dir === "asc" ? "desc" : "asc" } })),
        }
      }),
    ]

    // ---- drop to upload
    const [dropping, setDropping] = useState(false)
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes("Files")
    const root = useRef<HTMLDivElement | null>(null)
    const picker = useRef<HTMLInputElement | null>(null)

    return (
      <WhenReachable ctx={ctx} id={id}>
        {() => (
          <Page label="Host files">
            <Loading data={status} what="the file roots">
              {() => (
                // biome-ignore lint/a11y/noStaticElementInteractions: the drop target; the rows are the tree's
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
                >
                  <PageHead
                    title={
                      <Location
                        roots={roots}
                        dir={dir}
                        accounts={accounts}
                        account={as ?? "agent"}
                        onRoot={go}
                        onAccount={pickAccount}
                      />
                    }
                    actions={headActions}
                    label="Files actions"
                    search={{ value: query, onChange: setQuery, placeholder: "Find a file" }}
                  />
                  {writable ? (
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
                  ) : null}
                  {dir ? (
                    <Loading data={listing} what="the folder">
                      {() => {
                        const q = query.trim().toLowerCase()
                        const opened: string[] = []
                        const items = q
                          ? found(listing.value()?.entries ?? [], q, opened)
                          : shown(listing.value()?.entries ?? []).map(toNode)
                        if (q && !items.length) return <Empty icon="search" title="No files match" />
                        return items.length ? (
                          <Tree
                            items={items}
                            label="Files"
                            selected={selected}
                            onSelect={setSelected}
                            expanded={q ? [...new Set([...expanded, ...opened])] : expanded}
                            onExpandedChange={setExpanded}
                            onLoad={(path) => loadDir(path)}
                            onOpen={(path) => {
                              const f = index.get(path)
                              if (f) void openEntry(f)
                            }}
                            menu={(n) => {
                              const f = index.get(n.id)
                              return f ? menu(f) : []
                            }}
                          />
                        ) : (
                          <Empty icon="folder-open" title="Empty folder" />
                        )
                      }}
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
    const label = !p.dir ? "Location" : current && p.dir === current.path ? shortName(current) : nameOf(p.dir)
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

  // ---------- one file ----------

  // What the last file views read, so a file shown again (its tab, or the tree) draws at once while it is read again.
  // A few files and their hosts' roots, the oldest dropped first.
  type Read = { info: FileInfo; data: Uint8Array; sha256?: Uint8Array; text: boolean }
  const reads = new Map<string, Read>()
  const rootsSeen = new Map<string, FileRoot[]>()
  const remember = <V,>(m: Map<string, V>, key: string, v: V, max = 16) => {
    m.delete(key)
    m.set(key, v)
    if (m.size > max) m.delete(m.keys().next().value as string)
    return v
  }

  /** The roots the file may be written in, for the account it is opened as. */
  function useWritable(host: string, account: string | undefined) {
    const { h } = useHost(ctx, host)
    const key = `${host}|${account ?? ""}`
    return useLoad(
      async () =>
        remember(
          rootsSeen,
          key,
          account ? ((await h.fileAccounts()).find((a) => a.name === account)?.roots ?? []) : (await h.status()).roots,
        ),
      [host, account],
      rootsSeen.get(key),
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
    const key = `${host}|${account ?? ""}|${path}`
    const file = useLoad(
      async () => {
        const { info, data, sha256 } = await h.read(path, undefined, account)
        return remember(reads, key, { info, data, sha256, text: looksLikeText(data) })
      },
      [host, path, account],
      reads.get(key),
    )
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
                  initial={f}
                  keep={p.panel ? undefined : key}
                  writable={!!rootOf(rs, f.info.path)?.writable && !looksLikeLog(f.info.path) && !p.panel}
                  store={{
                    read: () => h.read(path, undefined, account),
                    stat: () => h.stat(path, account),
                    write: (data, ifMatch) => h.write_(path, data, true, account, ifMatch),
                  }}
                  more={[{ label: "Download", icon: "download", run: () => void download(f.info) }]}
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

  /** What a panel shows: the target it is given, else the one the panel has drilled to. */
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
          <span className="rk-files__label" data-tip={t.params!.path}>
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
