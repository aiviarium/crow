// Settings as layered values: a value at one layer covers the ones before it unless one of them is locked. Each category
// is a page of Settings; a page shows where each value comes from and edits one level at a time, picked in its head
// and kept across the pages, opening at the machine or project the person came from.

import type { FieldSpec, MenuItem } from "@crow/kit"
import { Badge, Button, Checkbox, Control, cell, Empty, Icon, Menu, PageHead, SettingRow, submenu, useCell } from "@crow/kit"
import { useEffect, useMemo, useState, useSyncExternalStore } from "react"
import type { HostInfo, Setting, SettingLayer, SettingLayerRef, SettingPlace, SettingScope, Space } from "../api"
import { type Loaded, useLoad } from "../load"
import { describe, orNone } from "../rpc"
import { fromValue, show, toValue } from "../value"
import { copyText } from "./clipboard"
import { type Ctx, Loading, Missing, useAction } from "./common"
import { CLIENT_PREFIX } from "./prefs"

/** A layer the picker offers, with what it is called and who it reaches. */
export interface LayerChoice extends SettingLayerRef {
  label: string
}

const LOCKABLE: SettingScope[] = ["default", "global", "host", "space"]

/** Save and Discard, once a control's value differs from the one stored. */
function Pending(p: { dirty: boolean; busy: boolean; save: () => void; discard: () => void }) {
  if (!p.dirty) return null
  return (
    <span className="rk-set__pending">
      <Button size="sm" variant="primary" busy={p.busy} onClick={p.save}>
        Save
      </Button>
      <Button size="sm" variant="ghost" disabled={p.busy} onClick={p.discard}>
        Discard
      </Button>
    </span>
  )
}

/** Whether a control's change is saved as it is made: a switch or a choice, rather than text being typed. */
const savesAtOnce = (kind: FieldSpec["kind"]) => kind === "boolean" || kind === "enum"

/** The spaces from the outermost to the one named, by their parents. */
export function spaceChain(spaces: readonly Space[], id: string | undefined): Space[] {
  const out: Space[] = []
  const seen = new Set<string>()
  let at = spaces.find((s) => s.id === id)
  while (at && !seen.has(at.id)) {
    seen.add(at.id)
    out.unshift(at)
    at = at.parent ? spaces.find((s) => s.id === at?.parent) : undefined
  }
  return out
}

/** The layers of a place, the most personal first, as the picker lists them. */
export function layerChoices(place: SettingPlace, chain: readonly Space[], hostName?: string): LayerChoice[] {
  const out: LayerChoice[] = []
  const leaf = chain[chain.length - 1]
  if (place.space && leaf) out.push({ scope: "member", space: place.space, label: `You in ${leaf.name}` })
  out.push({ scope: "user", label: "You" })
  for (const s of [...chain].reverse()) out.push({ scope: "space", space: s.id, label: s.name })
  if (place.host) out.push({ scope: "host", host: place.host, label: hostName ?? "This machine" })
  out.push({ scope: "global", label: "Server" })
  return out
}

export const sameLayer = (a: SettingLayerRef, b: SettingLayerRef) =>
  a.scope === b.scope &&
  (a.space ?? "") === (b.space ?? "") &&
  (a.host ?? "").replace(/-/g, "") === (b.host ?? "").replace(/-/g, "")

/** The layer a setting's value comes from: the last one set, unless a locked one before it holds. */
export function winner(s: Setting): SettingLayer | undefined {
  let won: SettingLayer | undefined
  for (const l of s.layers ?? []) {
    if (!l.set) continue
    won = l
    if (l.locked) break
  }
  return won
}

/** What a layer is called in "from …". */
export function layerName(l: SettingLayerRef, choices: readonly LayerChoice[]): string {
  if (l.scope === "default") return "the changed default"
  if (l.scope === "fixed" || l.scope === "deployment") return "the server's config"
  return choices.find((c) => sameLayer(c, l))?.label ?? l.scope
}

/** The form control for a setting's type. */
export function fieldOf(s: Setting): FieldSpec {
  const d = s.declaration
  const base = { key: s.key, title: d?.title ?? s.key, unit: d?.unit, min: d?.minimum, max: d?.maximum }
  switch (d?.type) {
    case "boolean":
      return { ...base, kind: "boolean" }
    case "integer":
      return { ...base, kind: "number", step: 1 }
    case "number":
      return { ...base, kind: "number" }
    case "enum":
      return { ...base, kind: "enum", options: (d.choices ?? []).map((c) => ({ value: c, label: c })) }
    case "text":
      return { ...base, kind: "longtext" }
    case "secret":
      return { ...base, kind: "secret" }
    case "json":
      return { ...base, kind: "json" }
    default:
      return { ...base, kind: "text" }
  }
}

function Row(p: { ctx: Ctx; s: Setting; layer: LayerChoice; choices: LayerChoice[]; reload: () => Promise<void> }) {
  const act = useAction(p.ctx)
  const d = p.s.declaration
  const here = p.s.layers?.find((l) => sameLayer(l, p.layer))
  const editable = (p.s.editable ?? []).some((l) => sameLayer(l, p.layer))
  const won = winner(p.s)
  const lockedAbove = (() => {
    if (!won?.locked || sameLayer(won, p.layer)) return undefined
    // The server's config fixes a value for every level.
    if (won.scope === "fixed") return won
    const layers = p.s.layers ?? []
    // A lock holds over the layers after it in the chain.
    return layers.indexOf(won) < layers.findIndex((l) => sameLayer(l, p.layer)) ? won : undefined
  })()
  const settable = !!here && editable && !lockedAbove
  const secret = d?.type === "secret"
  // A lock means something only where a later layer could set the value.
  const canLock = (() => {
    const layers = p.s.layers ?? []
    const at = layers.findIndex((l) => sameLayer(l, p.layer))
    return settable && LOCKABLE.includes(p.layer.scope) && at >= 0 && at < layers.length - 1
  })()
  const stored = here?.set ? fromValue(here.value) : undefined
  const initial = secret ? "" : here?.set ? stored : fromValue(p.s.value)
  const [draft, setDraft] = useState<unknown>(undefined)
  const value = draft === undefined ? initial : draft
  const spec: FieldSpec = { ...fieldOf(p.s), stored: secret && !!here?.set }
  const dirty = draft !== undefined && show(draft) !== show(stored)
  const write = (v: unknown, lock: boolean | undefined, done: string) =>
    void act.run(
      "Saving",
      async () => {
        await p.ctx.api.settings.set(p.s.namespace, p.s.key, toValue(v), p.layer, lock)
        setDraft(undefined)
        await p.reload()
      },
      done,
    )
  const save = (v: unknown) => write(v, canLock ? !!here?.locked : undefined, "Saved")
  const reset = () =>
    void act.run(
      "Taking the value away",
      async () => {
        await p.ctx.api.settings.reset(p.s.namespace, p.s.key, p.layer)
        setDraft(undefined)
        await p.reload()
      },
      "Reset",
    )
  const controlId = `setting-${p.s.namespace}-${p.s.key}-${p.layer.scope}`
  const from = (() => {
    if (lockedAbove) return `Locked by ${layerName(lockedAbove, p.choices)}`
    if (!won) return p.s.from === "default" ? "Default" : "Not set"
    return sameLayer(won, p.layer) ? "Set here" : `From ${layerName(won, p.choices)}`
  })()
  // Where else it is set, as a settings editor says "Also modified in".
  const elsewhere = (p.s.layers ?? [])
    .filter((l) => l.set && !sameLayer(l, p.layer) && l.scope !== "default")
    .map((l) => layerName(l, p.choices))
  const boolean = d?.type === "boolean"
  const menu: MenuItem[] = [
    ...(here?.set ? [{ label: "Reset", icon: "rotate-ccw", run: reset }] : []),
    ...(canLock
      ? [
          {
            label: here?.locked ? "Unlock" : "Lock for the levels below",
            icon: here?.locked ? "lock-open" : "lock",
            run: () => write(here?.set ? stored : fromValue(p.s.value), !here?.locked, here?.locked ? "Unlocked" : "Locked"),
          },
        ]
      : []),
    { label: "Copy setting ID", icon: "copy", group: "copy", run: () => void copyText(`${p.s.namespace}.${p.s.key}`) },
    ...(!secret && p.s.value !== undefined
      ? [{ label: "Copy value", icon: "copy", group: "copy", run: () => void copyText(show(fromValue(p.s.value))) }]
      : []),
  ]
  return (
    <SettingRow
      stack
      for={boolean || !settable ? undefined : controlId}
      label={d?.title ?? p.s.key}
      description={boolean && settable ? undefined : d?.description}
      modified={!!here?.set}
      dim={!settable}
      marks={
        <>
          {here?.locked ? <Badge tone="warn">Locked here</Badge> : null}
          {lockedAbove ? <Badge tone="warn">Locked</Badge> : null}
        </>
      }
      menu={menu}
      meta={
        <>
          <span className="sp-mono">{p.s.key}</span>
          <span>{from}</span>
          {elsewhere.length && !(won && !sameLayer(won, p.layer) && elsewhere.length === 1) ? (
            <span>Also set by {elsewhere.join(", ")}</span>
          ) : null}
          {secret && p.s.from ? <span>A secret is set</span> : null}
          {here && !editable ? <span>You can't change it here</span> : null}
        </>
      }
    >
      {settable ? (
        boolean ? (
          <Checkbox checked={value === true} onChange={(v) => save(v)} label={d?.description ?? d?.title ?? p.s.key} />
        ) : (
          <Control id={controlId} spec={spec} value={value} onChange={(v) => (savesAtOnce(spec.kind) ? save(v) : setDraft(v))} />
        )
      ) : !secret && p.s.value !== undefined ? (
        <span className="rk-set__value">{show(fromValue(p.s.value)) || "Empty"}</span>
      ) : null}
      <Pending dirty={dirty} busy={act.busy()} save={() => save(value)} discard={() => setDraft(undefined)} />
    </SettingRow>
  )
}

/** A machine or project the settings are shown for: its values there, and its levels to edit. */
export interface SettingsPlace {
  host?: { id: string; label: string }
  space?: { id: string; label: string }
}

/** Where the settings are looked at and the level edited, the same on every page of Settings. */
interface SettingsLevel {
  place: SettingsPlace
  /** The level edited, as `levelKey` names it. */
  key: string
}

const levelKey = (l: SettingLayerRef) => `${l.scope}:${l.space ?? ""}:${(l.host ?? "").replace(/-/g, "")}`
/** The level Settings opens at for a place: its project's, else its machine's, else the person's. */
const startKey = (pl: SettingsPlace) => (pl.space ? `space:${pl.space.id}:` : pl.host ? `host::${pl.host.id}` : "user::")

const levelCell = cell<SettingsLevel>({ place: {}, key: "user::" })
let cameFrom: SettingsPlace = {}
const samePlace = (a: SettingsPlace, b: SettingsPlace) => a.host?.id === b.host?.id && a.space?.id === b.space?.id

/** Says where the person is (in a machine, in a project, neither): Settings opens at its level. */
export function settingsPlace(p: SettingsPlace): void {
  if (samePlace(p, cameFrom)) return
  cameFrom = p
  levelCell.set({ place: p, key: startKey(p) })
}

const levelIcon = (scope: string) =>
  scope === "member" || scope === "user" ? "user" : scope === "space" ? "folder-kanban" : scope === "host" ? "server" : "globe"

/**
 * The level picker in the page's head: the person's own levels, then every project and machine, each kind in a submenu
 * of its own (a team's projects in the team's), then the server's.
 */
function LevelPicker(p: { level: SettingsLevel; choices: LayerChoice[]; spaces: readonly Space[]; hosts: readonly HostInfo[] }) {
  const pick = (v: string) => {
    const [scope, space, host] = v.split(":")
    const place = { ...p.level.place }
    if (scope === "space" && space && space !== place.space?.id) {
      const s = p.spaces.find((x) => x.id === space)
      place.space = { id: space, label: s?.name ?? space }
    }
    if (scope === "host" && host && host !== place.host?.id) {
      const h = p.hosts.find((x) => x.id.replace(/-/g, "") === host)
      place.host = { id: host, label: h?.name ?? host }
    }
    levelCell.set({ place, key: v })
  }
  const item = (key: string, label: string, icon: string, group?: string): MenuItem => ({
    label,
    icon,
    checked: p.level.key === key,
    ...(group ? { group } : {}),
    run: () => pick(key),
  })
  const own = p.choices.filter((c) => c.scope === "user" || c.scope === "member")
  const spaces = p.spaces.filter((s) => !s.personal)
  const known = new Set(spaces.map((s) => s.id))
  const spaceItems = (parent: string | undefined): MenuItem[] =>
    spaces
      .filter((s) => (s.parent && known.has(s.parent) ? s.parent : undefined) === parent)
      .map((s) => {
        const key = `space:${s.id}:`
        const inner = spaceItems(s.id)
        return inner.length
          ? submenu(s.name, [item(key, s.name, "folder-kanban"), ...inner], { icon: "folder-kanban" })
          : item(key, s.name, "folder-kanban")
      })
  const projects = spaceItems(undefined)
  const hosts = p.hosts.map((h) => item(`host::${h.id.replace(/-/g, "")}`, h.name, "server"))
  const items: MenuItem[] = [
    ...own.map((c) => item(levelKey(c), c.label, levelIcon(c.scope), "own")),
    ...(projects.length ? [submenu("Projects", projects, { icon: "folder-kanban", group: "all" })] : []),
    ...(hosts.length ? [submenu("Hosts", hosts, { icon: "server", group: "all" })] : []),
    item("global::", "Server", "globe", "server"),
  ]
  const current =
    p.choices.find((c) => levelKey(c) === p.level.key) ??
    (p.level.key === "global::" ? { scope: "global" as const, label: "Server" } : undefined)
  return (
    <Menu items={items} label="Level" className="sp-btn sp-btn--sm sp-btn--ghost rk-level" align="start">
      <Icon name={levelIcon(current?.scope ?? "user")} size="sm" />
      <span>{current?.label ?? "You"}</span>
      <Icon name="chevron-down" size="sm" />
    </Menu>
  )
}

interface SettingsProps {
  ctx: Ctx
  /** The namespace and category the page shows. */
  namespace: string
  category: string
  /** The machines the level picker offers. */
  hosts?: Loaded<HostInfo[]>
  /** Called each time the page shows: Settings reads its categories again then. */
  onShow?: () => void
}

/** The category a setting is under: its declared one, else General. */
const categoryOf = (s: Setting) => s.declaration?.category || "General"

/** Whether a setting is shown in Settings: what clients keep for the person (`hubPrefs`) is not set by hand. */
export const listedSetting = (s: Pick<Setting, "namespace" | "key">) =>
  !(s.namespace === "rookery" && s.key.startsWith(CLIENT_PREFIX))

function SettingsInner(p: SettingsProps) {
  const ctx = p.ctx
  const level = useCell(levelCell)
  const place = level.place
  const spaces = useLoad(() => (ctx.api.has("rookery.spaces") ? ctx.api.spaces.list() : Promise.resolve([] as Space[])), [])
  const hosts = useLoadedValue(p.hosts) ?? []
  const data = useLoad(
    () => orNone(ctx.api.settings.list(p.namespace, { space: place.space?.id, host: place.host?.id }), [] as Setting[]),
    [p.namespace, place.space?.id, place.host?.id],
  )
  const spaceList = spaces.value() ?? []
  const choices = useMemo(
    () =>
      layerChoices({ space: place.space?.id, host: place.host?.id }, spaceChain(spaceList, place.space?.id), place.host?.label),
    [spaceList, place.space?.id, place.host?.id, place.host?.label],
  )
  const layer = choices.find((c) => levelKey(c) === level.key) ?? choices.find((c) => c.scope === "user")!

  const [query, setQuery] = useState("")
  const [modified, setModified] = useState(false)
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const setHere = (s: Setting) => !!s.layers?.find((l) => sameLayer(l, layer))?.set
  // A level lists what can be set at it: the rest is another level's.
  const keep = (s: Setting) =>
    listedSetting(s) &&
    categoryOf(s) === p.category &&
    !!s.layers?.some((l) => sameLayer(l, layer)) &&
    (!modified || setHere(s)) &&
    words.every((w) => [s.key, s.declaration?.title, s.declaration?.description].some((x) => x?.toLowerCase().includes(w)))
  const changedHere = (data.value() ?? []).filter((s) => categoryOf(s) === p.category && setHere(s)).length

  // The level is the head's title, the search the pane's, and "only changed" a view option in its menu.
  return (
    <section className="rk-settings" aria-label={p.category}>
      <PageHead
        title={<LevelPicker level={level} choices={choices} spaces={spaceList} hosts={hosts} />}
        search={{ value: query, onChange: setQuery, placeholder: "Find a setting" }}
        actions={[
          {
            label: `Only changed here (${changedHere})`,
            checked: modified,
            group: "show",
            run: () => setModified((m) => !m),
          },
        ]}
      />
      <Loading data={data} what="the settings">
        {(all) => {
          const rows = all.filter(keep)
          if (rows.length)
            return rows.map((s) => (
              <Row
                key={`${levelKey(layer)}/${s.namespace}/${s.key}`}
                ctx={ctx}
                s={s}
                layer={layer}
                choices={choices}
                reload={data.reload}
              />
            ))
          if (words.length || modified) return <Empty icon="search" title="Nothing matches" />
          return <Empty icon={levelIcon(layer.scope)} title={`Nothing here to set for ${layer.label}`} />
        }}
      </Loading>
    </section>
  )
}

/** A Loaded store's value, redrawn as it changes; undefined without a store. */
function useLoadedValue<T>(l: Loaded<T> | undefined): T | undefined {
  useSyncExternalStore(l?.subscribe ?? noSubscribe, l?.version ?? noVersion, l?.version ?? noVersion)
  return l?.value()
}
const noSubscribe = () => () => {}
const noVersion = () => 0

/** One category of a namespace's settings, at the level picked in its head. */
export function SettingsPage(p: SettingsProps) {
  const onShow = p.onShow
  useEffect(() => onShow?.(), [onShow])
  if (!p.ctx.api.has("rookery.settings")) return <Missing api={p.ctx.api} facet="rookery.settings" what="Settings" />
  return <SettingsInner {...p} />
}

const CATEGORY_ICONS: Record<string, string> = {
  region: "globe",
  server: "server",
  security: "shield",
  network: "network",
  storage: "hard-drive",
  display: "monitor",
  agents: "bot",
  mail: "mail",
  notifications: "bell",
}

/** A page of Settings: one namespace's category. */
export interface SettingsCategory {
  id: string
  namespace: string
  category: string
  label: string
  icon: string
  keywords: string[]
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")

/** The pages the settings make: one for each namespace's category, the namespace named unless it is Rookery's own. */
export function settingsCategories(
  ns: string,
  groups: readonly { namespace: string; settings: readonly Setting[]; failed?: boolean }[],
): SettingsCategory[] {
  const out: SettingsCategory[] = []
  for (const g of groups) {
    const cats = new Map<string, Setting[]>()
    for (const s of g.settings) if (listedSetting(s)) cats.set(categoryOf(s), [...(cats.get(categoryOf(s)) ?? []), s])
    // A namespace whose settings could not be read still has its page, which says why, with a retry.
    if (g.failed) cats.set("General", [])
    for (const [category, settings] of cats) {
      const own = g.namespace === "rookery"
      out.push({
        id: `${ns}.settings.${slug(g.namespace)}.${slug(category)}`,
        namespace: g.namespace,
        category,
        label: own ? category : category === "General" ? g.namespace : `${g.namespace}: ${category}`,
        icon: CATEGORY_ICONS[category.toLowerCase()] ?? "sliders-horizontal",
        keywords: [
          ...settings.flatMap((s) => [s.declaration?.title ?? "", s.key]),
          ...(own ? [] : [g.namespace]),
          "setting",
        ].filter(Boolean),
      })
    }
  }
  return out
}

/**
 * The hub's settings as pages of Settings, one for each category, under `group` from `order` on. They are read once
 * the module starts and again by `sync` (after a plugin brings settings of its own).
 */
export function settingsPages(ctx: Ctx, hosts: Loaded<HostInfo[]>, group: string, order: number) {
  const shown = new Map<string, () => void>()
  let ids: string[] = []
  let seq = 0
  let synced = 0
  // The toast for an unreadable list comes once until a read works.
  let told = false
  const sync = async () => {
    if (!ctx.api.has("rookery.settings")) return
    synced = Date.now()
    const n = ++seq
    try {
      const names = (await ctx.api.settings.namespaces()).map((x) => x.namespace)
      // Each namespace on its own: one that fails does not hide the others' pages. A namespace that declares nothing
      // is just empty.
      const groups = (
        await Promise.allSettled(
          names.map(async (namespace) => ({
            namespace,
            settings: await orNone(ctx.api.settings.list(namespace), [] as Setting[]),
          })),
        )
      ).map((r, i) => (r.status === "fulfilled" ? r.value : { namespace: names[i]!, settings: [] as Setting[], failed: true }))
      if (n !== seq) return
      told = false
      const cats = settingsCategories(ctx.ns, groups)
      ids = cats.map((c) => c.id)
      for (const [id, drop] of shown)
        if (!ids.includes(id)) {
          drop()
          shown.delete(id)
        }
      cats.forEach((c, i) => {
        if (shown.has(c.id)) return
        const page = () => <SettingsPage ctx={ctx} namespace={c.namespace} category={c.category} hosts={hosts} onShow={fresh} />
        shown.set(
          c.id,
          ctx.ui.node({
            kind: "page",
            id: c.id,
            label: c.label,
            icon: c.icon,
            in: "settings",
            group,
            order: order + i / 100,
            keywords: c.keywords,
            fill: true,
            render: page,
          }),
        )
      })
    } catch (e) {
      // The list of namespaces itself could not be read: there are no pages to say it on. The next sync tries again.
      if (n === seq && !told) {
        told = true
        ctx.ui.toast({ title: "Settings could not be read", description: describe(e), tone: "warn" })
      }
    }
  }
  // A plugin may have brought settings since they were last read: a page that shows reads them again, now and then.
  const fresh = () => {
    if (Date.now() - synced > 5000) void sync()
  }
  return {
    sync,
    /** The first page, to open Settings at. */
    first: () => ids[0],
    dispose: () => {
      seq++
      for (const drop of shown.values()) drop()
      shown.clear()
    },
  }
}
