// The API keys of a host's agent CLIs: the secret fields of the parrot/agents feature. Each shows whether it has a value,
// never the value: a key is set or changed by typing it, cleared by a button, and left alone otherwise. Nothing typed
// is kept past the dialog, shown again or logged.

import { Button, Control, Dialog, State } from "@crow/kit"
import { useState } from "react"
import type { SchemaField } from "../schema"

/** The config fields that hold secrets. */
export const secretFields = (fields: readonly SchemaField[] | undefined): SchemaField[] =>
  (fields ?? []).filter((f) => f.kind === "secret")

/** What a write says of each secret: a value sets it, "" clears it, and a secret left out is kept. */
export type SecretWrites = Record<string, string>

type Edit = { mode: "set"; value: string } | { mode: "clear" }

/** What replaces a key that has a value: the key's note, by field name. */
const NOTES: Record<string, string> = {
  openai_api_key: "A saved OpenAI key replaces a ChatGPT sign-in in Codex on every apply.",
}

function KeyRow(p: { field: SchemaField; stored: boolean; edit?: Edit; onEdit: (e: Edit | undefined) => void }) {
  const f = p.field
  const label = f.title ?? f.key
  const note = NOTES[f.key]
  return (
    <div className="rk-stack rk-apikey" role="group" aria-label={label}>
      <div className="rk-row">
        <span className="rk-grow rk-strong">{label}</span>
        {p.edit?.mode === "clear" ? (
          <State tone="warn">Will be cleared</State>
        ) : p.edit?.mode === "set" ? (
          <State tone="info">Will be saved</State>
        ) : (
          <State tone={p.stored ? "ok" : "neutral"}>{p.stored ? "Set" : "Not set"}</State>
        )}
      </div>
      {p.edit?.mode === "set" ? (
        <div className="rk-row">
          <div className="rk-grow">
            <label className="sp-sr-only" htmlFor={`apikey-${f.key}`}>
              New {label}
            </label>
            <Control
              id={`apikey-${f.key}`}
              spec={{ key: f.key, kind: "secret", placeholder: "Paste the key" }}
              value={p.edit.value}
              onChange={(v) => p.onEdit({ mode: "set", value: String(v ?? "") })}
            />
          </div>
          <Button size="sm" onClick={() => p.onEdit(undefined)}>
            Cancel
          </Button>
        </div>
      ) : p.edit?.mode === "clear" ? (
        <div>
          <Button size="sm" onClick={() => p.onEdit(undefined)}>
            Undo
          </Button>
        </div>
      ) : (
        <div className="rk-row">
          <Button size="sm" onClick={() => p.onEdit({ mode: "set", value: "" })}>
            {p.stored ? "Change" : "Set"}
          </Button>
          {p.stored ? (
            <Button size="sm" variant="ghost" onClick={() => p.onEdit({ mode: "clear" })}>
              Clear
            </Button>
          ) : null}
        </div>
      )}
      {note ? <div className="sp-small sp-muted">{note}</div> : null}
    </div>
  )
}

/**
 * The keys' dialog. Save hands over what changed: the keys typed, and the ones to clear. onSave is not called without a
 * change.
 */
export function ApiKeysDialog(p: {
  fields: readonly SchemaField[]
  /** The names of the secrets that have a value, as the profile lists them. */
  stored: readonly string[]
  busy?: boolean
  onSave: (writes: SecretWrites) => void
  onClose: () => void
}) {
  const [edits, setEdits] = useState<Record<string, Edit | undefined>>({})
  const writes: SecretWrites = {}
  for (const f of p.fields) {
    const e = edits[f.key]
    if (e?.mode === "clear") writes[f.key] = ""
    else if (e?.mode === "set" && e.value !== "") writes[f.key] = e.value
  }
  const changed = Object.keys(writes).length > 0
  return (
    <Dialog
      open
      size="sm"
      title="API keys"
      onClose={p.onClose}
      footer={
        <>
          <Button onClick={p.onClose}>Cancel</Button>
          <Button variant="primary" busy={p.busy} disabled={!changed} onClick={() => p.onSave(writes)}>
            Save and apply
          </Button>
        </>
      }
    >
      <div className="rk-stack rk-apikeys">
        {p.fields.map((f) => (
          <KeyRow
            key={f.key}
            field={f}
            stored={p.stored.includes(f.key)}
            edit={edits[f.key]}
            onEdit={(e) => setEdits((s) => ({ ...s, [f.key]: e }))}
          />
        ))}
      </div>
    </Dialog>
  )
}
