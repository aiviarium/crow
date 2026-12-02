// Choosing a host's plugin features: one picker for a profile and for a machine being made. It lists the
// installed plugins' features for the host type, with what each does and needs, finds them by text, and draws
// each chosen feature's config from its Config struct with SchemaForm. Nobody types an id.

import { Badge, Callout, Control, Empty, problemsAt, StoreHub, Switch, Table, useVersion } from "@crow/kit"
import { useMemo, useRef, useState } from "react"
import type { Catalogue, FeatureUse, HostType, PluginInfo, Problem } from "../api"
import { decodeFacet, type FormSchema, formOf } from "../schema"
import { fromValueMap, toValueMap } from "../value"
import { SchemaForm } from "./schemaform"

export type FeatureInfo = Catalogue["features"][number]

/** The form of a feature's config: from the catalogue's facet, else its plugin's stored definition. */
export function featureForm(
  catalogue: Catalogue | undefined,
  plugins: readonly PluginInfo[],
  feature: string,
): FormSchema | undefined {
  const bytes = (): Uint8Array | undefined => {
    const c = catalogue?.features.find((f) => f.feature === feature)?.facet
    if (c?.length) return c
    const [plugin, id] = feature.split("/")
    return plugins.find((p) => p.id === plugin)?.definition.features.find((f) => f.id === id)?.facet
  }
  const b = bytes()
  if (!b?.length) return undefined
  try {
    return formOf(decodeFacet(b), "Config")
  } catch {
    return undefined
  }
}

interface Entry {
  key: number
  feature: string
}

/** The features chosen so far, in the order they apply, each with its config as the form has it. */
export interface FeatureDraft {
  entries: () => Entry[]
  config: (key: number) => Record<string, unknown> | undefined
  setConfig: (key: number, v: Record<string, unknown>) => void
  has: (feature: string) => boolean
  /** Adds a feature, after the features it needs that are not chosen yet; gives what it added. */
  add: (feature: string) => string[]
  remove: (key: number) => void
  move: (i: number, by: number) => void
  /** As a profile holds them. */
  uses: () => FeatureUse[]
  /**
   * Switches on the features recommended for a type, and off the ones an earlier call switched on for another type
   * that nobody has touched since.
   */
  recommend: (type: HostType) => void
  subscribe: (listener: () => void) => () => void
  version: () => number
}

/** Whether a feature is on by default for a host type. */
export const recommendedFor = (f: FeatureInfo | undefined, type: HostType) =>
  !!f && f.types.includes(type) && (f.recommended ?? []).includes(type)

export function featureDraft(catalogue: Catalogue, initial: readonly FeatureUse[] = [], changed?: () => void): FeatureDraft {
  const hub = new StoreHub()
  let next = 0
  const values = new Map<number, Record<string, unknown>>()
  let cur: Entry[] = initial.map((u) => {
    const key = next++
    values.set(key, fromValueMap(u.config))
    return { key, feature: u.feature }
  })
  const put = (l: Entry[]) => {
    cur = l
    hub.notify()
  }
  const has = (feature: string) => cur.some((e) => e.feature === feature)
  // The features recommend switched on that nobody has touched since.
  const auto = new Set<string>()
  const keyOf = (feature: string) => cur.find((e) => e.feature === feature)?.key
  const add = (feature: string) => {
    const out: string[] = []
    const chosen = new Set(cur.map((e) => e.feature))
    const visit = (f: string, seen: Set<string>) => {
      if (chosen.has(f) || seen.has(f)) return
      seen.add(f)
      for (const r of catalogue.features.find((x) => x.feature === f)?.requires ?? []) visit(r, seen)
      chosen.add(f)
      out.push(f)
    }
    visit(feature, new Set())
    if (!out.length) return out
    put([
      ...cur,
      ...out.map((f) => {
        const key = next++
        values.set(key, {})
        return { key, feature: f }
      }),
    ])
    changed?.()
    return out
  }
  const remove = (key: number) => {
    put(cur.filter((e) => e.key !== key))
    values.delete(key)
    changed?.()
  }
  const touch = (key: number) => {
    const e = cur.find((x) => x.key === key)
    if (e) auto.delete(e.feature)
  }
  return {
    entries: () => cur,
    config: (key) => values.get(key),
    setConfig: (key, v) => {
      touch(key)
      values.set(key, v)
      changed?.()
    },
    has,
    add(feature) {
      auto.delete(feature)
      return add(feature)
    },
    remove(key) {
      touch(key)
      remove(key)
    },
    move(i, by) {
      const l = [...cur]
      const j = i + by
      if (j < 0 || j >= l.length) return
      ;[l[i], l[j]] = [l[j]!, l[i]!]
      put(l)
      changed?.()
    },
    uses: () => cur.map((e) => ({ feature: e.feature, config: toValueMap(values.get(e.key) ?? {}) })),
    recommend(type) {
      const info = (f: string) => catalogue.features.find((x) => x.feature === f)
      const needed = (f: string) => cur.some((e) => !auto.has(e.feature) && info(e.feature)?.requires.includes(f))
      for (const f of [...auto]) {
        if (recommendedFor(info(f), type) || needed(f)) continue
        auto.delete(f)
        const key = keyOf(f)
        if (key !== undefined) remove(key)
      }
      for (const f of catalogue.features) if (recommendedFor(f, type)) for (const x of add(f.feature)) auto.add(x)
    },
    subscribe: hub.subscribe,
    version: hub.version,
  }
}

const matches = (f: FeatureInfo, plugin: string, q: string) =>
  !q || [f.label, f.feature, f.description ?? "", plugin].some((s) => s.toLowerCase().includes(q))

export interface FeaturePickerProps {
  draft: FeatureDraft
  catalogue: Catalogue
  plugins: readonly PluginInfo[]
  type: HostType
  /** A check's problems, with paths from the profile: features.<i>.config.<field>. */
  problems?: Problem[]
}

/**
 * Every feature the host type can take, in one list grouped by plugin. A feature is switched on where it is,
 * and its settings open under it, so nothing moves while choosing. Features apply in the order they were
 * switched on, each after the ones it needs.
 */
export function FeaturePicker(p: FeaturePickerProps) {
  useVersion(p.draft)
  const [query, setQuery] = useState("")
  const [onlyOn, setOnlyOn] = useState(false)
  const formsRef = useRef(new Map<string, FormSchema | undefined>())
  const formFor = (feature: string) => {
    if (!formsRef.current.has(feature)) formsRef.current.set(feature, featureForm(p.catalogue, p.plugins, feature))
    return formsRef.current.get(feature)
  }
  const info = (feature: string) => p.catalogue.features.find((f) => f.feature === feature)
  const label = (feature: string) => info(feature)?.label ?? feature
  const pluginLabel = (id: string) => p.plugins.find((x) => x.id === id)?.label ?? id
  const entries = p.draft.entries()
  const entryOf = (feature: string) => entries.find((e) => e.feature === feature)
  const indexOf = (feature: string) => entries.findIndex((e) => e.feature === feature)
  const neededBy = (feature: string) =>
    entries.filter((e) => info(e.feature)?.requires.includes(feature)).map((e) => label(e.feature))
  const missing = (feature: string) => (info(feature)?.requires ?? []).filter((r) => !p.draft.has(r))
  const forType = useMemo(() => p.catalogue.features.filter((f) => f.types.includes(p.type)), [p.catalogue, p.type])
  // Chosen features this type doesn't offer (another type's, or a plugin no longer installed) stay listed, to remove.
  const strays = entries.filter((e) => !forType.some((f) => f.feature === e.feature))
  const groups = (() => {
    const q = query.trim().toLowerCase()
    const out: { plugin: string; features: FeatureInfo[] }[] = []
    for (const f of forType) {
      if (!matches(f, pluginLabel(f.plugin), q)) continue
      if (onlyOn && !p.draft.has(f.feature)) continue
      const g = out.find((x) => x.plugin === f.plugin)
      if (g) g.features.push(f)
      else out.push({ plugin: f.plugin, features: [f] })
    }
    return out
  })()
  const at = (i: number) => problemsAt(p.problems ?? [], ["features", String(i), "config"]).byField
  const featureProblem = (i: number) =>
    (p.problems ?? []).find((x) => x.path[0] === "features" && x.path[1] === String(i) && x.path[2] === "feature")?.message
  const toggle = (feature: string, on: boolean) => {
    if (on) p.draft.add(feature)
    else {
      const e = entryOf(feature)
      if (e) p.draft.remove(e.key)
    }
  }
  const settings = (feature: string) => {
    const e = entryOf(feature)!
    const i = indexOf(feature)
    const form = formFor(feature)
    const fp = featureProblem(i)
    const miss = missing(feature)
    return (
      <div className="sp-option__body">
        {fp ? <Callout tone="danger">{fp}</Callout> : null}
        {miss.length > 0 ? <Callout tone="warn">Needs {miss.map(label).join(", ")}</Callout> : null}
        {form ? (
          form.fields.length > 0 ? (
            <SchemaForm
              key={e.key}
              schema={form}
              value={p.draft.config(e.key)}
              problems={at(i)}
              onChange={(v) => p.draft.setConfig(e.key, v)}
            />
          ) : null
        ) : !info(feature) ? (
          <Badge tone="warn">not installed</Badge>
        ) : null}
      </div>
    )
  }
  const body = (feature: string, f: FeatureInfo | undefined, tag: string, group: string) => {
    const on = p.draft.has(feature)
    return (
      <div className="rk-stack rk-stack--tight rk-grow">
        <div className="rk-strong">
          <span className="sp-muted rk-plain">{group} › </span>
          {label(feature)} <span className="sp-option__tag">{tag}</span>
          {recommendedFor(f, p.type) ? (
            <>
              {" "}
              <Badge tone="ok">recommended</Badge>
            </>
          ) : null}
        </div>
        {f?.description ? <div className="sp-small sp-muted">{f.description}</div> : null}
        {on ? settings(feature) : null}
      </div>
    )
  }
  const use = (feature: string) => {
    const on = p.draft.has(feature)
    const by = neededBy(feature)
    return (
      <span title={on && by.length ? `Needed by ${by.join(", ")}` : undefined}>
        <Switch
          checked={on}
          disabled={on && by.length > 0}
          onChange={(v) => toggle(feature, v)}
          label={<span className="sp-sr-only">Use {label(feature)}</span>}
        />
      </span>
    )
  }
  type Item = { feature: string; f: FeatureInfo | undefined; tag: string; group: string }
  const items: Item[] = [
    ...strays.map((e) => ({
      feature: e.feature,
      f: info(e.feature),
      tag: e.feature.split("/")[1] ?? "",
      group: `Not offered for a ${p.type} · ${pluginLabel(e.feature.split("/")[0]!)}`,
    })),
    ...groups.flatMap((g) =>
      g.features.map((f) => ({ feature: f.feature, f, tag: f.feature.split("/")[1] ?? "", group: pluginLabel(g.plugin) })),
    ),
  ]
  return (
    <div className="rk-features">
      <Table
        label="Features"
        rows={items}
        rowKey={(r) => r.feature}
        search={{ value: query, onChange: setQuery, placeholder: "Find a feature" }}
        tools={
          <Control
            id="rk-features-show"
            spec={{
              key: "show",
              kind: "enum",
              title: "Show",
              segmented: true,
              options: [
                { value: "all", label: "All" },
                { value: "on", label: `On · ${entries.length}` },
              ],
            }}
            value={onlyOn ? "on" : "all"}
            onChange={(v) => setOnlyOn(v === "on")}
          />
        }
        empty={<Empty icon="search" title={query || onlyOn ? "Nothing matches" : `No features for a ${p.type}`} />}
        columns={[
          { key: "feature", title: "Feature", render: (r) => body(r.feature, r.f, r.tag, r.group) },
          { key: "use", title: "Use", width: "64px", align: "end", render: (r) => use(r.feature) },
        ]}
      />
    </div>
  )
}
