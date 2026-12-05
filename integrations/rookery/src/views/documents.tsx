// Documents: pages people write together, per project and personal. A space's pages are the documents attached to
// it, and a page's subpages the documents attached to the page, so each space has a tree of pages. A page is edited
// live through the collab module, with the others' carets, an outline, the pages that link to it, and its versions.

import {
  AvatarStack,
  Button,
  Callout,
  type CollectionState,
  cell,
  cx,
  Empty,
  type FieldOption,
  type HubPrefs,
  Icon,
  IconButton,
  type Item,
  type MenuItem,
  type Query,
  type Ref,
  StoreHub,
  Tree,
  type TreeDrop,
  type TreeNode,
  useCell,
  useVersion,
} from "@crow/kit"
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import type { DocumentInfo, DocumentVersion, Reference, SearchHit } from "../api"
import { docConnection, syncRefused } from "../docsync"
import type { DocProvider, Field, Heading, MentionSource, SyncState } from "../editor/api"
import { ago, atLeast } from "../format"
import { useLoad } from "../load"
import { describe } from "../rpc"
import { toValue } from "../value"
import { type Ctx, kinds, Loading, Page, spaceResource, usePeople } from "./common"
import { imageSource } from "./images"
import { pageTree } from "./pagetree"
import { peopleSource } from "./people"
import { RichText } from "./richtext"

/** The scheme of a document's URI. */
export const DOC_SCHEME = "document://"

/** A document's id (a UUID) from its URI (document://<hex>), or undefined for another URI. */
export function docIdOf(uri: string): string | undefined {
  if (!uri.startsWith(DOC_SCHEME)) return undefined
  const hex = uri.slice(DOC_SCHEME.length).replace(/-/g, "").toLowerCase()
  if (!/^[0-9a-f]{32}$/.test(hex)) return undefined
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** A document's URI from its id. */
export const docUri = (id: string) => `${DOC_SCHEME}${id.replace(/-/g, "").toLowerCase()}`

/** How often a page's links back are read again, in ms. */
const BACKLINKS_MS = 10_000
/** How long after its last edit a page's record is read again, for the title the hub took from its first line, in ms. */
const RETITLE_MS = 2500

/** What a page is called where it has no title yet. */
export const UNTITLED = "Untitled"
const titleOf = (d: { title: string }) => d.title.trim() || UNTITLED

/** A page kept in the person's favourites or recent pages: enough to list and open it without loading it. */
export interface PageMark {
  id: string
  title: string
  space?: string
}

/** The key the person's favourite pages are kept under, in their settings on the hub (client.crow.<key>). */
export const FAVOURITES_KEY = "documents.favourites"
const RECENT_MAX = 12

/** A level of the tree: the pages attached to one parent. */
interface Level {
  docs?: DocumentInfo[]
  error?: string
  loading: boolean
}

/** A new page's first content: an empty first heading, which is its title until it is given one. */
const FIRST_CONTENT = {
  variant: "prosemirror" as const,
  value: toValue({ type: "doc", content: [{ type: "heading", attrs: { level: 1 } }] }),
}

const readJson = <T,>(key: string, fallback: T): T => {
  try {
    const v = localStorage.getItem(key)
    return v ? (JSON.parse(v) as T) : fallback
  } catch {
    return fallback
  }
}
const writeJson = (key: string, v: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(v))
  } catch {
    // Kept for this page only.
  }
}

const marksOf = (v: unknown): PageMark[] =>
  Array.isArray(v)
    ? v
        .filter((m): m is PageMark => !!m && typeof m === "object" && typeof (m as PageMark).id === "string")
        .map((m) => ({
          id: m.id,
          title: typeof m.title === "string" ? m.title : "",
          ...(typeof m.space === "string" ? { space: m.space } : {}),
        }))
    : []

/** `list` with `d` put after `to.after`, else before `to.before`, else last. */
export function placed<T extends { id: string }>(list: readonly T[], d: T, to: { after?: string; before?: string }): T[] {
  const a = to.after ? list.findIndex((x) => x.id === to.after) : -1
  const b = to.before ? list.findIndex((x) => x.id === to.before) : -1
  const at = a >= 0 ? a + 1 : b >= 0 ? b : list.length
  return [...list.slice(0, at), d, ...list.slice(at)]
}

/** The documents the console has read: each level of each tree, the person's favourites and recent pages. */
export function documentsStore(ctx: Ctx) {
  const hub = new StoreHub()
  const levels = new Map<string, Level>()
  const byId = new Map<string, DocumentInfo>()
  const has = () => ctx.api.has("rookery.documents")
  const listeners = new Set<() => void>()
  const changed = () => {
    hub.notify()
    for (const f of listeners) f()
  }

  /** Reads the pages attached to a parent; the subpages of each are read after, so the tree knows which have any. */
  async function load(parent: string, ahead = true): Promise<DocumentInfo[]> {
    const before = levels.get(parent)
    levels.set(parent, { ...before, loading: !before?.docs })
    changed()
    try {
      const docs = await ctx.api.documents.list(parent)
      for (const d of docs) byId.set(d.id, d)
      levels.set(parent, { docs, loading: false })
      changed()
      if (ahead) void prefetch(docs)
      return docs
    } catch (e) {
      levels.set(parent, { ...levels.get(parent), error: describe(e), loading: false })
      changed()
      return []
    }
  }

  /** Reads the subpages of pages not read yet, a few at a time. */
  async function prefetch(docs: readonly DocumentInfo[]) {
    const todo = docs.filter((d) => !levels.has(d.uri))
    const next = async (): Promise<void> => {
      const d = todo.shift()
      if (!d) return
      await load(d.uri, false)
      return next()
    }
    await Promise.all([next(), next(), next(), next()])
  }

  const ensure = (parent: string) => {
    if (has() && !levels.has(parent)) void load(parent)
  }

  // Favourites: in the person's settings on the hub where it keeps them for the client, else on this device.
  const favKey = `crow.${ctx.ns}.${FAVOURITES_KEY}`
  const favourites = cell<PageMark[]>(marksOf(readJson(favKey, [])))
  const prefs = () => ctx.caps?.get<HubPrefs>("sparrow.hub.prefs")
  const readFavourites = async () => {
    const p = prefs()
    if (!p?.has(FAVOURITES_KEY)) return
    const v = await p.get(FAVOURITES_KEY).catch(() => undefined)
    if (v !== undefined) {
      favourites.set(marksOf(v))
      changed()
    }
  }
  void readFavourites()
  const unwatchPrefs = ctx.caps?.on("sparrow.hub.prefs", () => void readFavourites())
  const saveFavourites = (next: PageMark[]) => {
    favourites.set(next)
    writeJson(favKey, next)
    const p = prefs()
    if (p?.has(FAVOURITES_KEY)) void p.set(FAVOURITES_KEY, next).catch(() => {})
    changed()
  }
  const isFavourite = (id: string) => favourites.peek().some((m) => m.id === id)
  const setFavourite = (d: PageMark, on: boolean) => {
    const rest = favourites.peek().filter((m) => m.id !== d.id)
    saveFavourites(on ? [...rest, { id: d.id, title: d.title, ...(d.space ? { space: d.space } : {}) }] : rest)
  }

  // Recent pages, on this device.
  const recentKey = `crow.${ctx.ns}.documents.recent`
  const recent = cell<PageMark[]>(marksOf(readJson(recentKey, [])))
  const visited = (d: DocumentInfo) => {
    const mark: PageMark = { id: d.id, title: d.title, ...(d.space ? { space: d.space } : {}) }
    const next = [mark, ...recent.peek().filter((m) => m.id !== d.id)].slice(0, RECENT_MAX)
    recent.set(next)
    writeJson(recentKey, next)
    changed()
  }

  /** Takes in a page's record read elsewhere (its own page), so the trees and the marks show its new title. */
  const learn = (d: DocumentInfo) => {
    const old = byId.get(d.id)
    byId.set(d.id, d)
    let moved = false
    const level = levels.get(d.parent)
    if (level?.docs) {
      const i = level.docs.findIndex((x) => x.id === d.id)
      if (i >= 0) level.docs = level.docs.map((x) => (x.id === d.id ? d : x))
      else {
        level.docs = [...level.docs, d]
        moved = true
      }
    }
    const retitle = (list: PageMark[]) => list.map((m) => (m.id === d.id ? { ...m, title: d.title } : m))
    if (favourites.peek().some((m) => m.id === d.id && m.title !== d.title)) saveFavourites(retitle(favourites.peek()))
    if (recent.peek().some((m) => m.id === d.id && m.title !== d.title)) {
      recent.set(retitle(recent.peek()))
      writeJson(recentKey, recent.peek())
    }
    if (moved || !old || old.title !== d.title || old.updatedAt?.getTime() !== d.updatedAt?.getTime()) changed()
  }

  /** Makes a page in a parent (a space, or another page) and reads that level again. */
  async function create(
    parent: string,
    space?: string,
    title = "",
    content?: Parameters<typeof ctx.api.documents.create>[0]["content"],
  ) {
    const d = await ctx.api.documents.create({ parent, ...(space ? { space } : {}), title, content: content ?? FIRST_CONTENT })
    byId.set(d.id, d)
    // A parent page now has a subpage.
    if (!levels.get(parent)?.docs) levels.set(parent, { docs: [], loading: false })
    await load(parent, false)
    if (!levels.has(d.uri)) levels.set(d.uri, { docs: [], loading: false })
    changed()
    return d
  }

  async function remove(d: DocumentInfo) {
    await ctx.api.documents.remove(d.id)
    byId.delete(d.id)
    const level = levels.get(d.parent)
    if (level?.docs) level.docs = level.docs.filter((x) => x.id !== d.id)
    if (isFavourite(d.id)) setFavourite(d, false)
    recent.set(recent.peek().filter((m) => m.id !== d.id))
    writeJson(recentKey, recent.peek())
    changed()
  }

  async function rename(d: DocumentInfo, title: string) {
    learn(await ctx.api.documents.rename(d.id, title))
  }

  /**
   * Moves a page next to a sibling or under another parent (a space's or a page's URI). It is drawn there at once; the
   * levels it left and joined are read again after, for the ranks the hub gave them.
   */
  async function move(d: DocumentInfo, to: { parent?: string; after?: string; before?: string }) {
    const from = d.parent
    const parent = to.parent ?? from
    const moved = { ...d, parent }
    const old = levels.get(from)
    if (old?.docs) levels.set(from, { ...old, docs: old.docs.filter((x) => x.id !== d.id) })
    const into = levels.get(parent)
    if (into?.docs)
      levels.set(parent, {
        ...into,
        docs: placed(
          into.docs.filter((x) => x.id !== d.id),
          moved,
          to,
        ),
      })
    byId.set(d.id, moved)
    changed()
    try {
      const out = await ctx.api.documents.move(d.id, {
        ...(parent !== from ? { parent } : {}),
        ...(to.after ? { after: to.after } : {}),
        ...(to.before ? { before: to.before } : {}),
      })
      byId.set(out.id, out)
    } finally {
      await Promise.all([load(from, false), ...(parent !== from ? [load(parent, false)] : [])])
    }
  }

  /** Reads every level read so far again, as after the connection came back. */
  const reload = () => {
    searches.clear()
    if (!has()) return
    for (const parent of [...levels.keys()]) void load(parent, false)
  }
  const unwatch = ctx.api.rpc.onChange(reload)

  /** The hub's search for pages, by space ("" for every space) and words; each answer is kept for the session. */
  const searches = new Map<string, { hits?: SearchHit[]; error?: string }>()
  /**
   * The pages that match words, in a space or (without one) in every space the person sees: from the hub's index,
   * which has their text too. Undefined hits until it answers; it calls the change listeners then.
   */
  function search(text: string, space?: string): { hits?: SearchHit[]; error?: string } {
    const key = `${space ?? ""}\n${text}`
    const got = searches.get(key)
    if (got) return got
    const entry: { hits?: SearchHit[]; error?: string } = {}
    searches.set(key, entry)
    if (searches.size > 40) searches.delete(searches.keys().next().value as string)
    if (!ctx.api.has("rookery.entities")) {
      entry.hits = []
      return entry
    }
    ctx.api.entities
      .search(text, { schemes: ["document"], ...(space ? { spaces: [space] } : {}), limit: 30 })
      .then((r) => {
        entry.hits = r.hits.filter((h) => docIdOf(h.entity.uri))
      })
      .catch((e) => {
        entry.error = describe(e)
        // Asked again next time.
        searches.delete(key)
      })
      .finally(changed)
    return entry
  }

  /** Every page read so far whose title holds the words typed, best first, for the [[ picker and search. */
  function find(text: string, limit = 12): DocumentInfo[] {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean)
    const all = [...byId.values()]
    const hits = all.filter((d) => words.every((w) => titleOf(d).toLowerCase().includes(w)))
    const score = (d: DocumentInfo) =>
      titleOf(d)
        .toLowerCase()
        .startsWith(words[0] ?? "")
        ? 0
        : 1
    return hits.sort((a, b) => score(a) - score(b) || b.updatedAt.getTime() - a.updatedAt.getTime()).slice(0, limit)
  }

  return {
    has,
    hub,
    level: (parent: string) => levels.get(parent),
    children: (parent: string) => levels.get(parent)?.docs,
    ensure,
    load,
    get: (id: string) => byId.get(id),
    learn,
    create,
    remove,
    rename,
    move,
    find,
    search,
    favourites: () => favourites.get(),
    favouritesCell: favourites,
    isFavourite,
    setFavourite,
    recent: () => recent.get(),
    recentCell: recent,
    visited,
    reload,
    /** Calls `f` after each change, for the collections that list the pages. */
    onChange(f: () => void) {
      listeners.add(f)
      return () => listeners.delete(f)
    },
    stop() {
      unwatch()
      unwatchPrefs?.()
    },
  }
}

export type DocumentsStore = ReturnType<typeof documentsStore>

/** Saves text as a file the browser downloads. */
function download(name: string, text: string, type = "text/markdown") {
  const a = document.createElement("a")
  a.href = URL.createObjectURL(new Blob([text], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}

/** A file name for a page's title. */
export const fileNameOf = (title: string, ext = "md") =>
  `${(title.trim() || UNTITLED).replace(/[\\/:*?"<>|]+/g, "-").slice(0, 80)}.${ext}`

/** Asks for Markdown files with the browser's chooser. */
function chooseMarkdown(): Promise<File[]> {
  return new Promise((done) => {
    const input = document.createElement("input")
    input.type = "file"
    input.accept = ".md,.markdown,.txt,text/markdown,text/plain"
    input.multiple = true
    input.addEventListener("change", () => done([...(input.files ?? [])]), { once: true })
    input.addEventListener("cancel", () => done([]), { once: true })
    input.click()
  })
}

/** The title a Markdown file gives a page: its first heading, else its name. */
export function markdownTitle(text: string, fileName: string): string {
  const h = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/m.exec(text)
  return (h?.[1] ?? fileName.replace(/\.(md|markdown|txt)$/i, "")).trim()
}

/** The console's documents: the collections of pages, the page itself, and the person's marks. */
export function documentsPlace(ctx: Ctx, store: DocumentsStore) {
  const k = kinds(ctx.ns)
  // A page with no title yet carries none, so its tab and trail read the title its item takes once the hub has it.
  const ref = (d: { id: string; title: string }): Ref => ({
    kind: k.document,
    id: d.id,
    ...(d.title.trim() ? { label: d.title.trim() } : {}),
  })
  const open = (d: { id: string; title: string }) => ctx.ui.nav.open(ref(d))
  const openUri = (uri: string) => {
    const id = docIdOf(uri)
    if (!id) return
    const known = store.get(id)
    open({ id, title: known?.title ?? "" })
  }

  const exportMarkdown = async (d: { id: string; title: string }) => {
    try {
      const out = await ctx.api.documents.read(d.id, "markdown")
      if (out.content.variant !== "markdown") throw new Error("the hub sent no Markdown")
      download(fileNameOf(out.title || d.title), out.content.value)
    } catch (e) {
      ctx.ui.toast({ title: "The page wasn't exported", description: describe(e), tone: "danger" })
    }
  }

  const importMarkdown = async (parent: string, space?: string) => {
    const files = await chooseMarkdown()
    let last: DocumentInfo | undefined
    for (const f of files) {
      try {
        const text = await f.text()
        last = await store.create(parent, space, markdownTitle(text, f.name), { variant: "markdown", value: text })
      } catch (e) {
        ctx.ui.toast({ title: `${f.name} wasn't imported`, description: describe(e), tone: "danger" })
      }
    }
    if (last) open(last)
  }

  const newPage = async (parent: string, space?: string) => {
    try {
      open(await store.create(parent, space))
    } catch (e) {
      ctx.ui.toast({ title: "The page wasn't made", description: describe(e), tone: "danger" })
    }
  }

  const removePage = async (d: DocumentInfo) => {
    const kids = store.children(d.uri)?.length ?? 0
    const ok = await ctx.ui.confirm({
      title: `Delete ${titleOf(d)}?`,
      body: kids
        ? `Its ${kids === 1 ? "subpage stays, at" : `${kids} subpages stay, at`} the top of its space's pages.`
        : undefined,
      confirm: "Delete",
      danger: true,
    })
    if (!ok) return
    try {
      await store.remove(d)
    } catch (e) {
      ctx.ui.toast({ title: "The page wasn't deleted", description: describe(e), tone: "danger" })
    }
  }

  const renamePage = async (d: DocumentInfo) => {
    const title = await ctx.ui.prompt<string>({
      title: "Rename page",
      body: "Empty, the page takes the first line of its text.",
      field: { key: "title", kind: "text", title: "Title" },
      value: d.title,
      confirm: "Rename",
    })
    if (title === undefined) return
    try {
      await store.rename(d, title)
    } catch (e) {
      ctx.ui.toast({ title: "The page wasn't renamed", description: describe(e), tone: "danger" })
    }
  }

  const moveFailed = (e: unknown) => ctx.ui.toast({ title: "The page wasn't moved", description: describe(e), tone: "danger" })

  /** Moves a page under another page of its space, to its space's top, or (managing it) to another space's top. */
  const moveTo = async (d: DocumentInfo) => {
    const spaces = ctx.api.has("rookery.spaces") ? await ctx.api.spaces.list().catch(() => []) : []
    const root = d.space ? spaceResource(d.space) : undefined
    const options: FieldOption[] = []
    if (root && d.parent !== root)
      options.push({ value: root, label: spaces.find((x) => x.id === d.space)?.name ?? "The top of the space" })
    const walk = (parent: string, path: string[], depth: number) => {
      if (depth > 8) return
      for (const x of store.children(parent) ?? []) {
        if (x.id === d.id) continue
        const at = [...path, titleOf(x)]
        if (x.uri !== d.parent && atLeast(x.level, "use")) options.push({ value: x.uri, label: at.join(" › ") })
        walk(x.uri, at, depth + 1)
      }
    }
    if (root) walk(root, [], 0)
    // Another space's people reach a page moved there, so that takes managing it.
    if (atLeast(d.level, "manage"))
      for (const sp of spaces) if (sp.id !== d.space) options.push({ value: spaceResource(sp.id), label: sp.name })
    if (!options.length) {
      ctx.ui.toast({ title: "There's nowhere else to move it" })
      return
    }
    const parent = await ctx.ui.prompt<string>({
      title: `Move ${titleOf(d)}`,
      field: { key: "parent", kind: "enum", title: "To", required: true, options },
      confirm: "Move",
    })
    if (!parent) return
    await store.move(d, { parent }).catch(moveFailed)
  }

  /** What can be done with a page, wherever it is listed. */
  const pageMenu = (d: DocumentInfo): MenuItem[] => {
    const fav = store.isFavourite(d.id)
    const use = atLeast(d.level, "use")
    return [
      { label: "Open", icon: "file-text", run: () => open(d) },
      { label: "New subpage", icon: "plus", disabled: !use, run: () => void newPage(d.uri, d.space) },
      {
        label: fav ? "Remove from favourites" : "Add to favourites",
        icon: "star",
        run: () => store.setFavourite({ ...d, title: titleOf(d) }, !fav),
      },
      { label: "Rename", icon: "pencil", disabled: !use, run: () => void renamePage(d) },
      { label: "Move to…", icon: "move", disabled: !use, run: () => void moveTo(d) },
      { label: "Export as Markdown", icon: "download", run: () => void exportMarkdown(d) },
      { label: "Delete", icon: "trash", danger: true, disabled: !atLeast(d.level, "manage"), run: () => void removePage(d) },
    ]
  }

  /** The pages under a parent as collection items, each with the subpages read so far. */
  const itemsOf = (parent: string, depth = 0): Item[] => {
    store.ensure(parent)
    return (store.children(parent) ?? []).map((d) => {
      const kids = depth < 4 ? store.children(d.uri) : undefined
      return {
        id: d.id,
        label: titleOf(d),
        icon: "file-text",
        ref: ref(d),
        pinned: store.isFavourite(d.id),
        menu: pageMenu(d).slice(1),
        fields: { updated: d.updatedAt.getTime(), updatedAgo: ago(d.updatedAt) },
        ...(kids?.length ? { children: itemsOf(d.uri, depth + 1) } : {}),
      }
    })
  }

  /** The pages that match words, as items: the hub's hits with what matched, else the pages read so far. */
  const hitsOf = (text: string, space?: string): Item[] => {
    const r = store.search(text, space)
    if (r.error || !r.hits) {
      // Until the hub answers, or where it can't: the titles read so far.
      return store
        .find(text, 30)
        .filter((d) => !space || d.space === space)
        .map((d) => ({ id: d.id, label: titleOf(d), icon: "file-text", ref: ref(d), menu: pageMenu(d).slice(1) }))
    }
    return r.hits.map((h) => {
      const id = docIdOf(h.entity.uri) as string
      const known = store.get(id)
      const title = known?.title ?? h.entity.title
      return {
        id,
        label: title.trim() || UNTITLED,
        icon: "file-text",
        ref: ref({ id, title }),
        ...(h.snippet ? { description: h.snippet } : h.entity.subtitle ? { description: h.entity.subtitle } : {}),
        ...(known ? { menu: pageMenu(known).slice(1) } : {}),
        fields: { updated: h.entity.updatedAt.getTime(), updatedAgo: ago(h.entity.updatedAt) },
      }
    })
  }

  /** The tree of a parent's pages for the kit's tree: a page whose subpages aren't read yet is a branch to open. */
  const treeOf = (parent: string): TreeNode[] =>
    pageTree<DocumentInfo>((uri) => store.children(uri), parent, { label: titleOf, meta: (d) => ago(d.updatedAt) })

  /** A list of marked pages (favourites, recent) that open them. */
  function Marks(p: { title: string; marks: readonly PageMark[]; label: string }) {
    if (!p.marks.length) return null
    return (
      <section className="rk-docs__marks" aria-label={p.label}>
        <h3 className="rk-docs__heading">{p.title}</h3>
        <ul className="rk-docs__mark-list">
          {p.marks.map((m) => (
            <li key={m.id}>
              <button type="button" className="rk-docs__mark" onClick={() => open(m)}>
                <Icon name="file-text" size="sm" />
                <span className="rk-docs__mark-label">{m.title.trim() || UNTITLED}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    )
  }

  /** Whether the page trees are being arranged: their pages move with a drag or Alt and the arrows. */
  const arranging = cell(false)

  /** A space's or the person's pages as a tree, with the person's favourites and recent pages above. */
  function Pages(p: { parent: string; space?: string; label: string; marks?: boolean }) {
    useVersion(store.hub)
    const favs = useCell(store.favouritesCell)
    const recent = useCell(store.recentCell)
    const on = useCell(arranging)
    const [expanded, setExpanded] = useState<string[]>([])
    useEffect(() => () => arranging.set(false), [])
    /** A page's parent URI for the tree's: the top is the space's. */
    const parentUri = (id: string | null) => (id === null ? p.parent : store.get(id)?.uri)
    const canMove = (id: string, to: TreeDrop): boolean | string => {
      const d = store.get(id)
      if (!d) return false
      if (!atLeast(d.level, "use")) return "You can't move this page"
      const np = to.parent === null ? undefined : store.get(to.parent)
      if (np && !atLeast(np.level, "use")) return `You can't add pages to ${titleOf(np)}`
      return true
    }
    const onMove = (id: string, to: TreeDrop) => {
      const d = store.get(id)
      const parent = parentUri(to.parent)
      if (!d || !parent) return
      void store
        .move(d, {
          ...(parent !== d.parent ? { parent } : {}),
          ...(to.after ? { after: to.after } : {}),
          ...(to.before ? { before: to.before } : {}),
        })
        .catch(moveFailed)
    }
    useEffect(() => store.ensure(p.parent), [p.parent])
    const level = store.level(p.parent)
    const nodes = treeOf(p.parent)
    const find = (id: string) => store.get(id)
    return (
      <div className="rk-docs">
        {p.marks ? (
          <>
            <Marks title="Favourites" label="Favourite pages" marks={favs} />
            <Marks title="Recent" label="Recent pages" marks={recent.slice(0, 6)} />
          </>
        ) : null}
        <section className="rk-docs__tree" aria-label={p.label}>
          {nodes.length > 0 || (p.marks && (favs.length > 0 || recent.length > 0)) ? (
            <div className="rk-docs__tree-head">
              <h3 className="rk-docs__heading">Pages</h3>
              {nodes.length > 0 && store.has() ? (
                on ? (
                  <Button size="sm" variant="primary" onClick={() => arranging.set(false)}>
                    Done
                  </Button>
                ) : (
                  <Button size="sm" icon="move" onClick={() => arranging.set(true)}>
                    Arrange
                  </Button>
                )
              ) : null}
            </div>
          ) : null}
          {level?.error ? (
            <Callout
              tone="danger"
              title="Could not load the pages"
              actions={<IconButton icon="refresh" label="Try again" size="sm" onClick={() => void store.load(p.parent)} />}
            >
              {level.error}
            </Callout>
          ) : !level || level.loading ? (
            <div className="sp-muted sp-pad" role="status">
              Loading the pages…
            </div>
          ) : nodes.length === 0 ? (
            <Empty icon="file-text" title="No pages yet">
              <Button variant="primary" icon="plus" onClick={() => void newPage(p.parent, p.space)}>
                New page
              </Button>
            </Empty>
          ) : (
            <Tree
              label={p.label}
              items={nodes}
              expanded={expanded}
              onExpandedChange={setExpanded}
              onLoad={async (id) => {
                const d = find(id)
                if (d) await store.load(d.uri)
              }}
              onOpen={(id) => {
                const d = find(id)
                if (d) open(d)
              }}
              menu={(n) => {
                const d = find(n.id)
                return d ? pageMenu(d) : []
              }}
              arranging={on}
              onMove={onMove}
              canMove={canMove}
            />
          )}
        </section>
      </div>
    )
  }

  const spaceParent = (target?: Ref) => (target ? spaceResource(target.id) : "")
  /** The spaces whose pages a collection has listed, to tell it when they change. */
  const targets = new Map<string, Ref>()

  /** A space's pages, for the space's collection. */
  const spaceCollection = {
    has: store.has,
    items: (q: Query, target?: Ref) => {
      if (!target) return []
      targets.set(target.id, target)
      const text = q.text?.trim()
      return text ? hitsOf(text, target.id) : itemsOf(spaceParent(target))
    },
    loading: (target?: Ref) => (target ? !!store.level(spaceParent(target))?.loading : false),
    error: (target?: Ref) => {
      const e = target ? store.level(spaceParent(target))?.error : undefined
      return e ? { title: "Could not load the pages", detail: e, retry: () => void store.load(spaceParent(target)) } : undefined
    },
    actions: (target?: Ref) =>
      target && store.has()
        ? [
            { label: "New page", icon: "plus", primary: true, run: () => void newPage(spaceParent(target), target.id) },
            { label: "Import Markdown", icon: "upload", run: () => void importMarkdown(spaceParent(target), target.id) },
          ]
        : [],
    ops: {
      rename: async (item: Item, label: string) => {
        const d = store.get(item.id)
        if (d) await store.rename(d, label)
      },
      pin: (item: Item, on: boolean) => {
        const d = store.get(item.id)
        if (d) store.setFavourite({ ...d, title: titleOf(d) }, on)
      },
    },
    page: (p: { collection: CollectionState; target?: Ref }) =>
      p.target ? (
        <Pages parent={spaceParent(p.target)} space={p.target.id} label={`Pages of ${p.target.label ?? "the space"}`} />
      ) : null,
  }

  // The person's own pages are their personal space's, found once the hub answers.
  const personal = cell<{ id: string } | undefined>(undefined)
  const findPersonal = () => {
    if (!ctx.api.has("rookery.spaces") || !store.has()) return
    ctx.api.spaces
      .personal()
      .then((s) => {
        if (personal.peek()?.id === s.id) return
        personal.set({ id: s.id })
        store.ensure(spaceResource(s.id))
      })
      .catch(() => {})
  }
  findPersonal()
  const unwatch = ctx.api.rpc.onChange(findPersonal)
  const ownParent = () => {
    const s = personal.get()
    return s ? spaceResource(s.id) : undefined
  }

  /** The person's pages: their favourites first (pinned), then their personal space's pages. */
  const ownCollection = {
    has: () => store.has() && ctx.api.has("rookery.spaces"),
    items: (q: Query): Item[] => {
      const text = q.text?.trim()
      if (text) return hitsOf(text)
      const own = ownParent()
      const mine = own ? itemsOf(own) : []
      const ids = new Set(mine.map((i) => i.id))
      const favs = store
        .favourites()
        .filter((m) => !ids.has(m.id))
        .map((m) => ({ id: m.id, label: m.title.trim() || UNTITLED, icon: "star", ref: ref(m), pinned: true }))
      return [...favs, ...mine]
    },
    loading: () => {
      const own = ownParent()
      return own ? !!store.level(own)?.loading : store.has()
    },
    actions: () => {
      const own = ownParent()
      const s = personal.get()
      return own && s
        ? [
            { label: "New page", icon: "plus", primary: true, run: () => void newPage(own, s.id) },
            { label: "Import Markdown", icon: "upload", run: () => void importMarkdown(own, s.id) },
          ]
        : []
    },
    ops: {
      pin: (item: Item, on: boolean) => {
        const d = store.get(item.id)
        if (d) store.setFavourite({ ...d, title: titleOf(d) }, on)
        else if (!on) store.setFavourite({ id: item.id, title: item.label }, false)
      },
    },
    page: () => {
      const s = useCell(personal)
      return s ? <Pages parent={spaceResource(s.id)} space={s.id} label="Your pages" marks /> : null
    },
  }

  return {
    spaceCollection,
    ownCollection,
    /** The spaces whose pages were listed. */
    targets: () => [...targets.values()],
    open,
    openUri,
    pageMenu,
    newPage,
    exportMarkdown,
    stop: unwatch,
    page: documentPage(ctx, store, { open, openUri, pageMenu, newPage }),
  }
}

/** The person's name and colour for their caret and presence. */
function useMe(ctx: Ctx): { name: string } {
  const me = ctx.caps?.get<{ name?: string; handle?: string; principal?: string }>("sparrow.hub.user")
  return { name: me?.name || me?.handle || "Someone" }
}

/** What the others on a page are: their name and colour, from the awareness. */
interface Presence {
  client: number
  name: string
  color: string
}

function presenceOf(provider: DocProvider): Presence[] {
  const out: Presence[] = []
  for (const [client, s] of provider.awareness.getStates()) {
    if (client === provider.doc.clientID) continue
    const u = (s as { user?: { name?: string; color?: string } }).user
    if (u?.name) out.push({ client, name: u.name, color: u.color ?? "" })
  }
  return out
}

const STATUS: Record<SyncState["status"], string> = {
  connecting: "Connecting…",
  synced: "Saved",
  saving: "Saving…",
  offline: "Offline",
}

/** What the page says of how it stands with the hub. */
export function statusText(s: SyncState): string {
  if (s.refused) return s.error ?? "Can't open"
  if (s.status === "offline") return s.unsaved ? "Offline · edits kept on this device" : "Offline"
  if (s.readOnly && s.status === "synced") return "View only"
  return STATUS[s.status]
}

function documentPage(
  ctx: Ctx,
  store: DocumentsStore,
  nav: {
    open: (d: { id: string; title: string }) => void
    openUri: (uri: string) => void
    pageMenu: (d: DocumentInfo) => MenuItem[]
    newPage: (parent: string, space?: string) => Promise<void>
  },
) {
  const versionsOpen = cell<string | undefined>(undefined)

  /** The pages [[ offers: those read so far, then the hub's search where it indexes them. */
  const links: MentionSource = {
    name: "Pages",
    hint: "Type a page's title",
    async search(query) {
      const local = store.find(query, 10)
      const seen = new Set(local.map((d) => d.id))
      let more: { uri: string; label: string; detail?: string }[] = []
      if (query.trim() && ctx.api.has("rookery.entities")) {
        try {
          const r = await ctx.api.entities.search(query, { schemes: ["document"], limit: 8 })
          more = r.hits
            .filter((h) => {
              const id = docIdOf(h.entity.uri)
              return id && !seen.has(id)
            })
            .map((h) => ({
              uri: h.entity.uri,
              label: h.entity.title || UNTITLED,
              ...(h.entity.subtitle ? { detail: h.entity.subtitle } : {}),
            }))
        } catch {
          // The pages read so far are enough.
        }
      }
      return [...local.map((d) => ({ uri: d.uri, label: titleOf(d), detail: ago(d.updatedAt) })), ...more]
    },
  }

  /** The pages that link here, where the hub tracks references to documents. */
  function Backlinks(p: { doc: DocumentInfo }) {
    const refs = useLoad(
      async (): Promise<Reference[]> => (ctx.api.has("rookery.entities") ? ctx.api.entities.references(p.doc.uri, "to") : []),
      [p.doc.uri],
      [],
    )
    // The hub takes a page's links in a while after they are saved, so the list is read again now and then.
    useEffect(() => {
      const t = setInterval(() => {
        if (document.visibilityState === "visible") void refs.reload()
      }, BACKLINKS_MS)
      return () => clearInterval(t)
    }, [refs])
    const list = (refs.value() ?? []).filter((r) => !r.dangling && r.entity)
    if (!list.length) return null
    return (
      <section className="rk-doc__side-sec" aria-label="Linked from">
        <h3 className="rk-docs__heading">Linked from</h3>
        <ul className="rk-docs__mark-list">
          {list.map((r) => (
            <li key={r.from}>
              <button type="button" className="rk-docs__mark" onClick={() => nav.openUri(r.from)}>
                <Icon name="file-text" size="sm" />
                <span className="rk-docs__mark-label">{r.entity?.title || UNTITLED}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    )
  }

  /** The page's headings, which scroll to them. */
  function Outline(p: { headings: Heading[]; onGo: (pos: number) => void }) {
    if (p.headings.length < 2) return null
    const top = Math.min(...p.headings.map((h) => h.level))
    return (
      <nav className="rk-doc__side-sec" aria-label="Outline">
        <h3 className="rk-docs__heading">Outline</h3>
        <ul className="rk-doc__outline">
          {p.headings.map((h) => (
            <li key={`${h.pos}`} style={{ paddingLeft: `${(h.level - top) * 12}px` }}>
              <button type="button" className="rk-doc__outline-item" onClick={() => p.onGo(h.pos)}>
                {h.text}
              </button>
            </li>
          ))}
        </ul>
      </nav>
    )
  }

  /** A page's saved versions: preview one, go back to it, or save the page as it is now under a name. */
  function Versions(p: { doc: DocumentInfo; onClose: () => void }) {
    const people = usePeople(ctx)
    const list = useLoad(() => ctx.api.documents.versions(p.doc.id), [p.doc.id])
    const [shown, setShown] = useState<DocumentVersion | undefined>()
    const preview = useLoad(async () => (shown ? ctx.api.documents.read(p.doc.id, "markdown", shown.id) : undefined), [shown?.id])
    const canEdit = atLeast(p.doc.level, "use")
    const save = async () => {
      const name = await ctx.ui.prompt<string>({
        title: "Save a version",
        field: { key: "name", kind: "text", title: "Name", required: true, placeholder: "Before the review" },
        confirm: "Save",
      })
      if (!name?.trim()) return
      try {
        await ctx.api.documents.saveVersion(p.doc.id, name.trim())
        await list.reload()
        ctx.ui.toast({ title: "Version saved", tone: "ok" })
      } catch (e) {
        ctx.ui.toast({ title: "The version wasn't saved", description: describe(e), tone: "danger" })
      }
    }
    const restore = async (v: DocumentVersion) => {
      const ok = await ctx.ui.confirm({
        title: `Go back to ${v.name || ago(v.createdAt)}?`,
        body: "The page as it is now is saved as a version first.",
        confirm: "Restore",
      })
      if (!ok) return
      try {
        await ctx.api.documents.restore(p.doc.id, v.id)
        setShown(undefined)
        await list.reload()
        ctx.ui.toast({ title: "Restored", tone: "ok" })
      } catch (e) {
        ctx.ui.toast({ title: "The version wasn't restored", description: describe(e), tone: "danger" })
      }
    }
    const kindText = (v: DocumentVersion) =>
      v.kind === "auto" ? "Saved by itself" : v.kind === "restore" ? "Before a restore" : "Named"
    return (
      <aside className="rk-doc__versions" aria-label="Versions">
        <div className="rk-doc__versions-head">
          <h3 className="rk-docs__heading">Versions</h3>
          {canEdit ? (
            <Button size="sm" icon="plus" onClick={() => void save()}>
              Save version
            </Button>
          ) : null}
          <IconButton icon="x" label="Close versions" size="sm" onClick={p.onClose} />
        </div>
        <Loading data={list} what="the versions">
          {(vs) =>
            vs.length === 0 ? (
              <div className="sp-muted sp-small">No versions yet. One is saved by itself as the page changes.</div>
            ) : (
              <ul className="rk-doc__version-list">
                {vs.map((v) => (
                  <li key={v.id}>
                    <button
                      type="button"
                      className={cx("rk-doc__version", { "rk-doc__version--on": shown?.id === v.id })}
                      aria-pressed={shown?.id === v.id ? "true" : "false"}
                      onClick={() => setShown(shown?.id === v.id ? undefined : v)}
                    >
                      <span className="rk-doc__version-name">{v.name || ago(v.createdAt)}</span>
                      <span className="rk-doc__version-meta">
                        {kindText(v)} · {v.createdBy ? people(v.createdBy) : "the hub"} · {ago(v.createdAt)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          }
        </Loading>
        {shown ? (
          <div className="rk-doc__preview">
            <div className="rk-row">
              <span className="rk-grow rk-strong">{shown.name || ago(shown.createdAt)}</span>
              {canEdit ? (
                <Button size="sm" variant="primary" icon="history" onClick={() => void restore(shown)}>
                  Restore
                </Button>
              ) : null}
            </div>
            <Loading data={preview} what="the version">
              {(c) =>
                c?.content.variant === "markdown" ? (
                  <RichText
                    key={shown.id}
                    ctx={ctx}
                    label={`${shown.name || "Version"}, as it was`}
                    value={c.content.value}
                    readOnly
                    features={{ formatting: true, markdown: true, mentions: true, blocks: true, code: true }}
                    images={imageSource(ctx)}
                  />
                ) : (
                  <span />
                )
              }
            </Loading>
          </div>
        ) : null}
      </aside>
    )
  }

  /** The live page: the provider, the field once it has content, and the page's side. */
  function Editor(p: { doc: DocumentInfo; onRetitle: () => void }) {
    const me = useMe(ctx)
    const [session, setSession] = useState<{ provider: DocProvider; colorFor: (n: string) => string } | undefined>()
    const [failed, setFailed] = useState<string | undefined>()
    const [shown, setShown] = useState(false)
    const fieldRef = useRef<Field | undefined>(undefined)
    const [headings, setHeadings] = useState<Heading[]>([])
    const outlineTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    const retitle = useRef(p.onRetitle)
    retitle.current = p.onRetitle
    const edited = useRef(false)

    useEffect(() => {
      if (!ctx.collab) {
        setFailed("This client can't edit pages together.")
        return
      }
      let gone = false
      let provider: DocProvider | undefined
      let destroy = () => {}
      ctx
        .collab()
        .then((m) => {
          if (gone) return
          const { Y, awarenessProtocol } = m.yjs
          const doc = new Y.Doc()
          const awareness = new awarenessProtocol.Awareness(doc)
          provider = m.provider({
            doc,
            awareness,
            key: p.doc.id,
            connect: () => docConnection(ctx.api, p.doc.id),
            fatal: syncRefused,
          })
          const pr = provider
          destroy = () => {
            pr.destroy()
            awareness.destroy()
            doc.destroy()
          }
          setSession({ provider: pr, colorFor: m.colorFor })
          void pr.ready.then(() => {
            if (!gone) setShown(true)
          })
        })
        .catch((e) => {
          if (!gone) setFailed(describe(e))
        })
      return () => {
        gone = true
        destroy()
        setSession(undefined)
        setShown(false)
        // A page left soon after an edit still takes the title the hub gives it, in the tree and the marks.
        if (edited.current) {
          edited.current = false
          const id = p.doc.id
          setTimeout(() => {
            ctx.api.documents
              .get(id)
              .then((d) => store.learn(d))
              .catch(() => {})
          }, RETITLE_MS)
        }
      }
    }, [p.doc.id])

    const presenceKey = useRef<{ key: string; list: Presence[] }>({ key: "", list: [] })
    // These functions change only with the session: new ones every render would make React detach and attach again.
    const subscribeState = useCallback((cb: () => void) => session?.provider.subscribe(cb) ?? (() => {}), [session])
    const readState = useCallback(() => session?.provider.state(), [session])
    const state = useSyncExternalStore(subscribeState, readState)
    const subscribePresence = useCallback(
      (cb: () => void) => {
        const a = session?.provider.awareness
        if (!a) return () => {}
        a.on("change", cb)
        return () => a.off("change", cb)
      },
      [session],
    )
    const readPresence = useCallback(() => {
      // A new list only when someone came, went or was renamed, so React draws it only then.
      const now = session ? presenceOf(session.provider) : []
      const key = now.map((x) => `${x.client}:${x.name}:${x.color}`).join("|")
      if (key !== presenceKey.current.key) presenceKey.current = { key, list: now }
      return presenceKey.current.list
    }, [session])
    const presence = useSyncExternalStore(subscribePresence, readPresence)
    // The title in the tree follows the first line once the hub has indexed it: read the record again a while after
    // the edits are confirmed.
    const wasSaving = useRef(false)
    useEffect(() => {
      if (!state) return
      if (state.status === "saving") {
        wasSaving.current = true
        edited.current = true
      }
      if (state.status === "synced" && wasSaving.current) {
        wasSaving.current = false
        const t = setTimeout(() => retitle.current(), RETITLE_MS)
        return () => clearTimeout(t)
      }
    }, [state])

    const collab = useMemo(
      () =>
        session
          ? {
              fragment: session.provider.doc.getXmlFragment("prosemirror"),
              awareness: session.provider.awareness,
              user: { name: me.name },
            }
          : undefined,
      [session, me.name],
    )
    const onDocChange = () => {
      clearTimeout(outlineTimer.current)
      outlineTimer.current = setTimeout(() => setHeadings(fieldRef.current?.headings() ?? []), 250)
    }
    useEffect(() => () => clearTimeout(outlineTimer.current), [])

    const readOnly = !atLeast(p.doc.level, "use") || !!state?.readOnly
    const images = useMemo(() => imageSource(ctx, { files: true }), [])
    const mentions = useMemo(() => peopleSource(ctx), [])

    if (failed)
      return (
        <Callout tone="danger" title="This page can't be opened">
          {failed}
        </Callout>
      )
    return (
      <div className="rk-doc__body">
        <div className="rk-doc__bar">
          {state ? (
            <span className={cx("rk-doc__status", `rk-doc__status--${state.status}`)} role="status" data-status={state.status}>
              {statusText(state)}
            </span>
          ) : null}
          {presence.length ? (
            <span className="rk-doc__presence" role="group" aria-label={`Here: ${presence.map((x) => x.name).join(", ")}`}>
              <AvatarStack people={presence.map((x) => ({ name: x.name }))} size="sm" max={5} />
            </span>
          ) : null}
        </div>
        <div className="rk-doc__main">
          <div className="rk-doc__column">
            {state?.refused ? (
              <Callout tone="danger" title="This page can't be opened">
                {state.error}
              </Callout>
            ) : shown && collab ? (
              <RichText
                ctx={ctx}
                label={titleOf(p.doc)}
                value=""
                placeholder="Write, or type / for blocks and [[ for a link to a page"
                readOnly={readOnly}
                collab={collab}
                features={{
                  formatting: true,
                  shortcuts: true,
                  mentions: true,
                  blocks: true,
                  slash: true,
                  drag: true,
                  links: true,
                  code: true,
                }}
                mentions={mentions}
                links={links}
                openLink={nav.openUri}
                images={images}
                onField={(f) => {
                  fieldRef.current = f
                  setHeadings(f?.headings() ?? [])
                }}
                onDocChange={onDocChange}
              />
            ) : (
              <div className="sp-muted sp-pad" role="status">
                {state?.status === "offline" ? statusText(state) : "Opening the page…"}
              </div>
            )}
          </div>
          <div className="rk-doc__side">
            <Outline headings={headings} onGo={(pos) => fieldRef.current?.goTo(pos)} />
            <Backlinks doc={p.doc} />
          </div>
        </div>
      </div>
    )
  }

  function DocumentView(p: { target: Ref }) {
    const id = p.target.id
    const info = useLoad(() => ctx.api.documents.get(id), [id])
    useVersion(store.hub)
    const versions = useCell(versionsOpen)
    const d = info.value()
    // The title follows the first line: the record is read quietly and set in place, so the page, its live editor and
    // its connection stay as they are.
    const retitle = useCallback(() => {
      ctx.api.documents
        .get(id)
        .then((next) => {
          store.learn(next)
          info.set(next)
        })
        .catch(() => {})
    }, [id, info])
    useEffect(() => {
      if (!d) return
      store.learn(d)
      store.visited(d)
      // Its siblings in the tree, so the [[ picker and the tree know where it is.
      store.ensure(d.parent)
      store.ensure(d.uri)
    }, [d])
    return (
      <Loading data={info} what="the page">
        {(doc) => (
          <Page label={titleOf(doc)} fill>
            <div className={cx("rk-doc", { "rk-doc--versions": versions === doc.id })}>
              <Editor key={doc.id} doc={doc} onRetitle={retitle} />
              {versions === doc.id ? <Versions doc={doc} onClose={() => versionsOpen.set(undefined)} /> : null}
            </div>
          </Page>
        )}
      </Loading>
    )
  }

  /** What can be done on the page: the shell draws them. */
  const actions = (target?: Ref): MenuItem[] => {
    if (!target) return []
    const d = store.get(target.id)
    if (!d)
      return [
        {
          label: "Versions",
          icon: "history",
          run: () => versionsOpen.set(versionsOpen.peek() === target.id ? undefined : target.id),
        },
      ]
    return [
      {
        label: "Versions",
        icon: "history",
        run: () => versionsOpen.set(versionsOpen.peek() === target.id ? undefined : target.id),
      },
      ...nav.pageMenu(d).slice(1),
    ]
  }

  return { render: DocumentView, actions }
}
