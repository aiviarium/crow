// The methods of a facet, from its schema as the hub offers it: each one's label, and a dialog that draws its input
// struct with SchemaForm, calls it and shows its output as it streams. A feature's actions are the methods of its
// facet host.<id>.f.<plugin>.<feature>, so the host's actions page lists them with this.

import { schema } from "@aiviarium/sparrow"
import { Button, Callout, CodeBlock, Dialog, Empty, Rows } from "@crow/kit"
import { useEffect, useRef, useState } from "react"
import { atLeast } from "../format"
import { describe } from "../rpc"
import { type Facet, type FormSchema, formOf, withChoices } from "../schema"
import { show } from "../value"
import type { Ctx } from "./common"
import { SchemaForm } from "./schemaform"

/** A method as the panel lists it. */
export interface MethodInfo {
  /** Service.method, to call it by. */
  name: string
  label: string
  help?: string
  confirm?: string
  level: "view" | "use" | "manage"
  /** Its input's form; undefined when the input is not a struct (nor nothing). */
  form?: FormSchema
  /** It takes nothing: its input is unit. */
  unit: boolean
  output: "value" | "items" | "bytes"
}

const text = (v: unknown) => (typeof v === "string" && v ? v : undefined)

/** The methods of a facet's services, in their order. */
export function methodsOf(f: Facet): MethodInfo[] {
  return f.services.flatMap((s) =>
    s.methods.map((m): MethodInfo => {
      const a = m.annotations
      let form: FormSchema | undefined
      if (m.input === schema.T.unit) form = { fields: [], defaults: {} }
      else if (typeof m.input === "number")
        try {
          form = formOf(f, m.input)
        } catch {
          form = undefined
        }
      const level = text(a["sparrow.level"])
      return {
        name: `${s.name}.${m.name}`,
        label: text(a["rookery.ui.label"]) ?? text(a["ui.label"]) ?? m.name,
        help: text(a["rookery.ui.help"]) ?? text(a.doc),
        confirm: text(a["rookery.confirm"]),
        level: level === "manage" || level === "view" ? level : "use",
        form,
        unit: m.input === schema.T.unit,
        output: schema.isStream(m.output) ? "items" : schema.isByteStream(m.output) ? "bytes" : "value",
      }
    }),
  )
}

/** A method's output as lines, for choices: its items, or its result. */
async function collect(ctx: Ctx, facet: string, m: MethodInfo): Promise<string[]> {
  const call = ctx.api.rpc.open(facet, m.name, m.unit ? null : {}, { timeoutMs: 20_000 })
  const text: string[] = []
  if (m.output === "items") for await (const item of call) text.push(typeof item === "string" ? item : show(item))
  else text.push(show(await call.result()))
  return text
    .join("\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
}

/** One run of a method: its input form, then its output as it comes. */
export function RunMethod(p: { ctx: Ctx; facet: string; method: MethodInfo; all: MethodInfo[]; onClose: () => void }) {
  const [form, setForm] = useState<FormSchema | undefined>(() => p.method.form)
  const [out, setOut] = useState<string | undefined>()
  const [error, setError] = useState<string | undefined>()
  const [running, setRunning] = useState(false)
  const cancelRef = useRef<(() => void) | undefined>(undefined)

  useEffect(() => {
    let cancelled = false
    // A field whose choices name a method of the same facet offers that method's output lines.
    for (const field of p.method.form?.fields ?? []) {
      const from = p.all.find((m) => m.name.endsWith(`.${field.choicesFrom}`))
      if (!field.choicesFrom || !from) continue
      void (async () => {
        try {
          const lines = await collect(p.ctx, p.facet, from)
          if (!cancelled) setForm((f) => (f ? withChoices(f, { [field.key]: lines }) : f))
        } catch {
          // Without its choices the field stays free text.
        }
      })()
    }
    return () => {
      cancelled = true
    }
  }, [p.facet, p.method, p.all, p.ctx])

  useEffect(() => () => cancelRef.current?.(), [])

  const close = () => {
    cancelRef.current?.()
    p.onClose()
  }
  const run = async (input: Record<string, unknown>) => {
    setOut("")
    setError(undefined)
    setRunning(true)
    const m = p.method
    const call = p.ctx.api.rpc.open(p.facet, m.name, m.unit ? null : input)
    cancelRef.current = () => call.cancel()
    const add = (s: string) => setOut((x) => (x ?? "") + s)
    try {
      if (m.output === "items") for await (const item of call) add(typeof item === "string" ? `${item}\n` : `${show(item)}\n`)
      else if (m.output === "bytes") {
        const dec = new TextDecoder()
        for await (const b of call.byteChunks(0)) add(dec.decode(b, { stream: true }))
      } else add(show(await call.result()))
    } catch (e) {
      setError(describe(e))
    } finally {
      setRunning(false)
      cancelRef.current = undefined
    }
  }
  return (
    <Dialog open onClose={close} title={p.method.label} size="lg">
      {p.method.confirm ? <Callout tone="warn">{p.method.confirm}</Callout> : null}
      {form ? (
        <SchemaForm schema={form} submit={running ? "Running…" : "Run"} onSubmit={run} />
      ) : (
        <Callout tone="warn">The input cannot be drawn</Callout>
      )}
      {error ? <Callout tone="danger">{error}</Callout> : null}
      {out !== undefined ? <CodeBlock code={out} title="Output" lineNumbers={false} wrap maxHeight="50vh" /> : null}
    </Dialog>
  )
}

/** The methods of a facet the hub offers, each with a Run button that opens its form. */
export function FacetMethods(p: { ctx: Ctx; facet: string; level?: "view" | "use" | "manage" }) {
  const [running, setRunning] = useState<MethodInfo | undefined>()
  const f = p.ctx.api.rpc.schema(p.facet)
  if (!f) return <Empty title="Not offered" />
  const all = methodsOf(f)
  return (
    <>
      <Rows
        items={all.map((m) => {
          const blocked = p.level && !atLeast(p.level, m.level) ? `needs ${m.level}` : undefined
          return {
            id: m.name,
            label: m.label,
            sub: m.name,
            end: (
              <Button size="sm" disabled={!!blocked} onClick={() => setRunning(m)}>
                Run
              </Button>
            ),
          }
        })}
      />
      {running ? (
        <RunMethod
          key={running.name}
          ctx={p.ctx}
          facet={p.facet}
          method={running}
          all={all}
          onClose={() => setRunning(undefined)}
        />
      ) : null}
    </>
  )
}
