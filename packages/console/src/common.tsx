// What the console's screens share: the context, sections, and loaded data with its states.

import { compat } from "@aiviarium/sparrow"
import { Callout, type Cell, cell, cx, Empty, type Ref, type Ui, useCell, useRenderer } from "@crow/kit"

import { type ComponentType, createElement, type ReactNode, useEffect, useRef, useState } from "react"
import { type Api, descriptors, type Iface, type JobRef, type PluginInfo } from "./api"
import type { CodeModule } from "./code"
import { principalLabel } from "./format"
import { describe } from "./rpc"

/** Loading, empty, failed with a retry, or the content: the kit's one pattern for what a view fetches. */
export { Loading } from "@crow/kit"

/**
 * The plugins, for a view that only decorates what it draws with them (their names and what they bring): a hub
 * without the facet, or one that fails to answer, gives none, and the view draws without.
 */
export async function pluginsIfAny(api: Api): Promise<PluginInfo[]> {
  if (!api.has("rookery.plugins")) return []
  try {
    return await api.plugins.list()
  } catch {
    return []
  }
}

/** What the console's screens work with. */
export interface Ctx {
  api: Api
  ui: Ui
  /** The namespace of every id the console registers: its facet's name. */
  ns: string
  /** The client's capability bus, when the console runs in one. */
  caps?: Caps
  /** Tells the shell again who the person is, after they changed their profile. */
  describeMe?: () => void
  /** Loads the code editor's module (Monaco), which is lazy; absent where the client can't load it. */
  code?: () => Promise<CodeModule>
}

/** What the console uses of the client's capability bus. */
export interface Caps {
  get<T>(key: string): T | undefined
  on<T>(key: string, cb: (v: T | undefined) => void): () => void
  provide<T>(key: string, v: T): () => void
}

/**
 * Whether Sparrow's immersive renderer draws the views now: they fill the stage and leave out the console's detail.
 * A hub whose kit has no renderer() is the console.
 */
export const immersive = (ctx: Ctx) => (ctx.ui as { renderer?: () => string }).renderer?.() === "immersive"

/** Reactive check for immersive renderer inside React components. */
export function useImmersive(ctx: Ctx): boolean {
  const renderer = useRenderer()
  return (ctx.ui as { renderer?: () => string }).renderer ? renderer === "immersive" : false
}

/** A space as a resource of access grants. */
export const spaceResource = (id: string) => `space://${id.replace(/-/g, "")}`

/** The namespaces of what the integrations register: Rookery's console's (its facet's name) and Magpie's. */
export const ROOKERY_NS = "rookery.console"
export const MAGPIE_NS = "magpie"

const rk = (k: string) => `${ROOKERY_NS}.${k}`
const mp = (k: string) => `${MAGPIE_NS}.${k}`

/**
 * The kinds of things the integrations open, each in the namespace of the integration that draws its pages, so a
 * view of one opens the other's things: a notification a host, a source a host's folder.
 */
export const kinds = {
  host: rk("host"),
  session: rk("session"),
  job: rk("job"),
  plugin: rk("plugin"),
  file: rk("file"),
  folder: rk("folder"),
  unit: rk("unit"),
  service: rk("service"),
  machine: rk("machine"),
  group: mp("group"),
  space: mp("space"),
  document: mp("document"),
  issue: mp("issue"),
  conversation: mp("conversation"),
  message: mp("message"),
  thread: mp("thread"),
  notification: mp("notification"),
  repository: mp("repository"),
  change: mp("change"),
  revision: mp("revision"),
} as const

export function Section(p: { title: ReactNode; sub?: ReactNode; end?: ReactNode; children?: ReactNode }) {
  return (
    <section className="sp-section">
      <div className="sp-section__head">
        <div>
          <div className="sp-section__title">{p.title}</div>
          {p.sub ? <div className="sp-section__sub">{p.sub}</div> : null}
        </div>
        {p.end ? <div className="sp-section__end">{p.end}</div> : null}
      </div>
      {p.children}
    </section>
  )
}

/**
 * A screen's frame: a column of sections. It adds no padding of its own: the shell's column has it, so every screen
 * lines up with the trail above it and with the others. `fill` takes the height its renderer gives it, for a view
 * that is one big thing (a desktop).
 */
export function Page(p: { children?: ReactNode; label?: string; fill?: boolean }) {
  return (
    <section className={cx("sp-view-stack", { "rk-fill": p.fill })} aria-label={p.label}>
      {p.children}
    </section>
  )
}

/** Crow, as a compatibility message names it: the build stamps its version into the bundle (tools/bundle.ts). */
export const crow: compat.Self = { name: "crow", version: process.env.CROW_VERSION || "0.0.0-dev" }

/**
 * What is wrong with the hub's interfaces, in Sparrow's own words (compat.message): a callout for each problem, danger
 * for an error and quiet for a warning. Without `ifaces`, every interface the console uses.
 */
export function CompatNotes(p: { api: Api; ifaces?: readonly Iface[] }) {
  const problems = p.api.problems(p.ifaces)
  if (!problems.length) return null
  return (
    <>
      {problems.map((x) => (
        <Callout key={`${x.contract} ${x.have}`} tone={x.severity === "error" ? "danger" : "neutral"}>
          {compat.message(crow, x)}
        </Callout>
      ))}
    </>
  )
}

/**
 * What to draw when the server has no such facet: what is missing, and that it is not the person's fault. When the
 * hub has the interface in another major version, that is what the person reads instead.
 */
export function Missing(p: { api: Api; facet: string; what: string }) {
  const iface = Object.hasOwn(descriptors, p.facet) ? (p.facet as Iface) : undefined
  if (iface && p.api.problems([iface]).some((x) => x.severity === "error")) return <CompatNotes api={p.api} ifaces={[iface]} />
  return <Empty icon="info" title={`${p.what} are not available`} />
}

const peopleCache = new WeakMap<Api, Cell<ReadonlyMap<string, string>>>()

function peopleCell(ctx: Ctx): Cell<ReadonlyMap<string, string>> {
  let c = peopleCache.get(ctx.api)
  if (!c) {
    c = cell<ReadonlyMap<string, string>>(new Map())
    peopleCache.set(ctx.api, c)
    if (ctx.api.has("magpie.users")) {
      ctx.api.users
        .list()
        .then((us) => c!.set(new Map(us.map((u) => [u.principal, u.name]))))
        .catch(() => {})
    }
  }
  return c
}

/** Names people for display without subscribing a React component (safe outside render). */
export function peopleOf(ctx: Ctx): (principal: string) => string {
  const c = peopleCell(ctx)
  return (p) => c.get().get(p) || principalLabel(p)
}

/** Names people for display: a principal such as user:<subject> becomes the person's name once the people are loaded, and stays the principal's label when they can't be. */
export function usePeople(ctx: Ctx): (principal: string) => string {
  const map = useCell(peopleCell(ctx))
  return (p) => map.get(p) || principalLabel(p)
}

/** Non-hook action runner for module-level collection places. */
export function createAction(ctx: Ctx) {
  const busyCell = cell(false)
  const run = async (what: string, f: () => Promise<unknown>, done?: string) => {
    if (busyCell.peek()) return
    busyCell.set(true)
    try {
      await f()
      if (done) ctx.ui.toast({ title: done, tone: "ok" })
    } catch (e) {
      ctx.ui.toast({ title: `${what} failed`, description: describe(e), tone: "danger", duration: 10_000 })
    } finally {
      busyCell.set(false)
    }
  }
  return { busy: () => busyCell.get(), run }
}

/** A button's action: runs it, shows a toast for its error, and is busy while it runs. */
export function useAction(ctx: Ctx) {
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const run = async (what: string, f: () => Promise<unknown>, done?: string) => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    try {
      await f()
      if (done) ctx.ui.toast({ title: done, tone: "ok" })
    } catch (e) {
      ctx.ui.toast({ title: `${what} failed`, description: describe(e), tone: "danger", duration: 10_000 })
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }
  return { busy: () => busy, run }
}

/**
 * A layer that several places draw (a collection in the side and on the stage, a thing's page) drawn by one of them,
 * the first: two modal dialogs would each hide the other.
 */
export function drawnOnce<P extends object>(Inner: ComponentType<P>): ComponentType<P> {
  const holder = cell<symbol | undefined>(undefined)
  return function Once(props: P) {
    const [me] = useState(() => Symbol("layer"))
    const held = useCell(holder)
    useEffect(() => {
      if (!holder.peek()) holder.set(me)
      return () => {
        if (holder.peek() === me) holder.set(undefined)
      }
    }, [me])
    useEffect(() => {
      if (!held) holder.set(me)
    }, [held, me])
    return held === me ? createElement(Inner, props) : null
  }
}

/** Tells the collections drawn with `layer` (for `target`, when they are `for` a kind) that what they list changed. */
export function refreshCollections(ctx: Ctx, layer: ComponentType<{ target?: Ref }>, target?: Ref): void {
  for (const n of ctx.ui.registry.nodes.list()) {
    if (n.kind === "collection" && n.layer === layer) ctx.ui.nav.collection(n.id, target)?.refresh()
  }
}

/**
 * Drawn in a collection's layer: tells the collections it is the layer of (for `target`, when they are `for` a kind)
 * that the stores they read changed, since a collection does not watch a module's stores itself. With `versions`, it
 * tells them when one of those moved (and on the first draw); without, after every draw of the layer.
 */
export function useNotifyCollection(
  ctx: Ctx,
  layer: ComponentType<{ target?: Ref }>,
  versions?: readonly unknown[],
  target?: Ref,
): void {
  const seen = useRef<{ versions?: readonly unknown[]; target?: Ref } | undefined>(undefined)
  useEffect(() => {
    const prev = seen.current
    const same =
      prev &&
      versions &&
      prev.versions &&
      prev.target === target &&
      prev.versions.length === versions.length &&
      versions.every((v, i) => Object.is(v, prev.versions![i]))
    if (same) return
    seen.current = { versions, target }
    refreshCollections(ctx, layer, target)
  })
}

/**
 * Lines of text with no identity of their own, such as a validation's messages: the list is replaced whole, not
 * reordered, so each line is keyed by its place.
 */
export function Lines(p: { items: readonly string[]; className?: string }) {
  return (
    <>
      {p.items.map((x, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the lines have no ids and may repeat; the list is replaced whole, never reordered.
        <div key={i} className={p.className}>
          {x}
        </div>
      ))}
    </>
  )
}

/** Says a job started, with a way to follow it. */
export function jobStarted(ctx: Ctx, what: string, j: JobRef) {
  const k = kinds
  ctx.ui.toast({
    title: what,
    tone: "info",
    action: { label: "Follow", run: () => ctx.ui.nav.open({ kind: k.job, id: j.id, label: j.kind }) },
  })
}
