// What a plugin is allowed and contributes, for the plugin view and the install review.

import type { FeatureDefinition, PluginDefinition } from "@crow/console/api"
import { permissionText } from "@crow/console/format"
import { Badge, Props } from "@crow/kit"
import { Fragment } from "react"
import { decodeFacet, type Facet, formOf } from "../schema"

/** A feature's facet document, decoded, or undefined when it does not decode. */
function facetOf(f: FeatureDefinition): Facet | undefined {
  if (!f.facet?.length) return undefined
  try {
    return decodeFacet(f.facet)
  } catch {
    return undefined
  }
}

/** A feature's config fields and actions, as its facet document has them. */
export function featureParts(f: FeatureDefinition): { config: string[]; actions: string[] } {
  const facet = facetOf(f)
  if (!facet) return { config: [], actions: [] }
  let config: string[] = []
  try {
    config = formOf(facet, "Config").fields.map((x) => x.title ?? x.key)
  } catch {
    config = []
  }
  const actions = facet.services
    .filter((s) => s.name === "Actions")
    .flatMap((s) => s.methods)
    .map((m) => {
      const label = m.annotations["rookery.ui.label"]
      const account = m.annotations["rookery.account"]
      return `${typeof label === "string" ? label : m.name}${account === "root" ? " (as root)" : ""}`
    })
  return { config, actions }
}

const list = (l: readonly string[], none = "none") => (l.length ? l.join(", ") : none)

export function Permissions(p: { permissions: readonly string[] }) {
  if (!p.permissions.length) return <div className="sp-muted">None</div>
  return (
    <ul className="rk-list" aria-label="Permissions">
      {p.permissions.map((x) => (
        <li key={x}>
          <span className="sp-mono">{x}</span>: {permissionText(x)}
        </li>
      ))}
    </ul>
  )
}

/** The definition: each feature, then the plugin-wide parts. */
export function Definition(p: { plugin: string; definition: PluginDefinition }) {
  const d = p.definition
  return (
    <div className="rk-stack">
      {d.features.map((f) => {
        const parts = featureParts(f)
        return (
          <div key={`${p.plugin}/${f.id}`} className="sp-card rk-pad">
            <strong>{f.label}</strong> <span className="sp-mono sp-muted">{`${p.plugin}/${f.id}`}</span>{" "}
            {f.hostTypes.map((t) => (
              <Fragment key={t}>
                <Badge>{t}</Badge>{" "}
              </Fragment>
            ))}
            {f.description ? <p className="sp-small">{f.description}</p> : null}
            <Props
              items={[
                { label: "Packages", value: list(f.packages) },
                { label: "Units", value: list(f.units) },
                { label: "Needs", value: list(f.requires, "nothing") },
                { label: "Config", value: list(parts.config) },
                { label: "Actions", value: list(parts.actions) },
                { label: "Provisioners", value: list(f.offers.map((o) => `${p.plugin}/${o.type} (${o.label})`)) },
              ]}
            />
          </div>
        )
      })}
      <Props
        items={[
          { label: "Features", value: d.features.length ? String(d.features.length) : "none" },
          { label: "Upgrades", value: d.migrates ? "carries feature config over" : "no migrations" },
        ]}
      />
    </div>
  )
}
