// Facet documents for the tests: struct types with rookery.ui.* annotations and an Actions service.

import { schema } from "@aiviarium/sparrow"

const { T } = schema

export type Facet = schema.Facet

export interface FieldIn {
  name: string
  type: schema.TypeRef
  optional?: boolean
  ann?: Record<string, unknown>
}

export interface MethodIn {
  name: string
  /** A struct of the facet, or unit. */
  input: string | "unit"
  stream?: boolean
  ann?: Record<string, unknown>
}

/** A facet with these structs (IDs from 64, in order) and these methods in the service Actions. */
export function facetOf(name: string, structs: Record<string, FieldIn[]>, methods: MethodIn[] = []): schema.Facet {
  const ids = new Map(Object.keys(structs).map((n, i) => [n, 64 + i]))
  const types: schema.TypeDef[] = Object.entries(structs).map(([n, fields]) => ({
    kind: "struct",
    id: ids.get(n)!,
    name: n,
    flags: 0,
    annotations: {},
    fields: fields.map((f, i) => ({
      tag: i + 1,
      name: f.name,
      type: f.type,
      flags: f.optional ? schema.FieldFlags.optional : 0,
      annotations: f.ann ?? {},
    })),
  }))
  const services: schema.Service[] = methods.length
    ? [
        {
          id: 0,
          name: "Actions",
          annotations: {},
          methods: methods.map((m, i) => ({
            id: i,
            name: m.name,
            input: m.input === "unit" ? T.unit : ids.get(m.input)!,
            output: m.stream ? schema.stream(T.string) : T.string,
            errors: [],
            flags: 0,
            annotations: m.ann ?? {},
          })),
        },
      ]
    : []
  return { id: 16, name, version: "1.0.0", types, services, sigils: [], implements: null, retired: [], annotations: {} }
}

export const facetBytes = (f: schema.Facet) => schema.encodeFacet(f)

/** incus/server's facet: its Config and one action. */
export const incusServer = facetOf(
  "incus.server",
  {
    Config: [
      {
        name: "driver",
        type: T.string,
        ann: { "rookery.ui.label": "Storage driver", "rookery.ui.choices": ["dir", "btrfs"], "rookery.ui.default": "dir" },
      },
      {
        name: "pool_size",
        type: T.int,
        ann: { "rookery.ui.label": "Pool size", "rookery.ui.help": "In GB.", "rookery.ui.default": 20 },
      },
      {
        name: "token",
        type: T.string,
        optional: true,
        ann: { "rookery.ui.label": "Cluster token", "rookery.ui.secret": true, "rookery.ui.group": "Cluster" },
      },
    ],
    Restore: [
      {
        name: "snapshot",
        type: T.string,
        ann: { "rookery.ui.label": "Snapshot", "rookery.ui.default": "latest", "rookery.ui.choices": "ids" },
      },
    ],
  },
  [
    {
      name: "restore",
      input: "Restore",
      stream: true,
      ann: { "rookery.ui.label": "Restore a snapshot", "sparrow.level": "manage" },
    },
    { name: "status", input: "unit", ann: { "rookery.ui.label": "Status" } },
    { name: "ids", input: "unit", stream: true, ann: { "rookery.ui.label": "Snapshot ids" } },
  ],
)

/** incus's types: its Settings. */
export const incusTypes = facetOf("incus", {
  Settings: [{ name: "pool", type: T.string, optional: true, ann: { "rookery.ui.label": "Storage pool" } }],
})

/** docker/engine's facet as a host publishes it once applied: one action. */
export const dockerEngine = facetOf("docker.engine", { Config: [] }, [
  {
    name: "status",
    input: "unit",
    ann: { "rookery.ui.label": "Docker", "rookery.ui.help": "The version of the Docker engine." },
  },
])

/** parrot/agents' facet: one switch per agent CLI. */
export const parrotAgents = facetOf("parrot.agents", {
  Config: [
    { name: "claude", type: T.bool, ann: { "rookery.ui.label": "Claude Code", "rookery.ui.default": true } },
    { name: "codex", type: T.bool, ann: { "rookery.ui.label": "Codex", "rookery.ui.default": true } },
    { name: "opencode", type: T.bool, ann: { "rookery.ui.label": "opencode", "rookery.ui.default": false } },
    { name: "pi", type: T.bool, ann: { "rookery.ui.label": "Pi", "rookery.ui.default": false } },
    { name: "gemini", type: T.bool, ann: { "rookery.ui.label": "Gemini CLI", "rookery.ui.default": false } },
    {
      name: "anthropic_api_key",
      type: T.string,
      ann: { "rookery.ui.label": "Anthropic API key", "rookery.ui.secret": true, "rookery.ui.default": "" },
    },
    {
      name: "openai_api_key",
      type: T.string,
      ann: { "rookery.ui.label": "OpenAI API key", "rookery.ui.secret": true, "rookery.ui.default": "" },
    },
  ],
})

function providers(...names: string[]): Facet {
  return {
    ...facetOf("parrot.agents", {}),
    services: [
      {
        id: 0,
        name: "Providers",
        annotations: {},
        methods: names.map((name, id) => ({ id, name, input: T.unit, output: T.string, errors: [], flags: 0, annotations: {} })),
      },
    ],
  }
}

/** The part of Parrot's service these tests read: its Providers service, as a service before sign-in has it. */
export const parrotService: Facet = providers("list")

/** The same service with the sign-in methods of parrot.agents 1.1. */
export const parrotServiceWithSignIn: Facet = providers("list", "signIn", "answerSignIn", "signOut")
