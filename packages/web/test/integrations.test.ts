import { describe, expect, it } from "bun:test"
import { createHull } from "@aiviarium/sparrow-client"
// @ts-expect-error: the page's plain module
import { followIntegrations, hasInterface, listModules, matches } from "../page/integrations.js"

type Facet = { id: number; name: string; implements: Uint8Array | null }

/** A facet by its name, and by the interface it implements after a colon: "host.a.parrot:0a0b". */
const bytes = (hex: string) => Uint8Array.from(hex.match(/../g)!.map((h) => parseInt(h, 16)))
const facetOf = (spec: string, id = 0): Facet => {
  const [name, hex] = spec.split(":")
  return { id, name: name!, implements: hex ? bytes(hex) : null }
}

/** A schema of facets, and what the hub verified of the hashes it does not know: hex to [name, version]. */
const schemaOf = (names: string[], verified: Record<string, [string, string]> = {}) => ({
  facets: names.map((n, i) => facetOf(n, i + 1)),
  annotations: { "sparrow.interfaces": new Map(Object.entries(verified).map(([h, nv]) => [bytes(h), nv])) },
})

function fakeHull(facets: string[], verified: Record<string, [string, string]> = {}) {
  const listeners = new Set<() => void>()
  const log: string[] = []
  const hull = {
    schema: schemaOf(facets, verified),
    onSchemaChange(cb: () => void) {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    async mountLocal(m: { id: string; facet: string }) {
      if (m.id === "bad") throw new Error("boom")
      log.push(`mount ${m.id} ${m.facet}`)
      return async () => {
        log.push(`unmount ${m.id} ${m.facet}`)
      }
    },
    set(names: string[], v: Record<string, [string, string]> = verified) {
      hull.schema = schemaOf(names, v)
      for (const cb of listeners) cb()
    },
    listeners,
    log,
  }
  return hull
}

const tick = () => new Promise((r) => setTimeout(r, 0))

const rookery = { id: "rookery.console.web", version: "1", facet: "rookery.console", register: () => {} }

describe("integrations", () => {
  it("matches a facet by name or under a peer prefix", () => {
    expect(matches("rookery.console", "rookery.console")).toBe(true)
    expect(matches("lab/rookery.console", "rookery.console")).toBe(true)
    expect(matches("rookery.consoles", "rookery.console")).toBe(false)
    expect(matches("xrookery.console", "rookery.console")).toBe(false)
  })

  it("mounts one per matching facet and follows the schema", async () => {
    const hull = fakeHull(["sparrow.web", "rookery.console"])
    const stop = followIntegrations(hull, [rookery])
    await stop.ready
    expect(hull.log).toEqual(["mount rookery.console.web rookery.console"])

    hull.set(["rookery.console", "lab/rookery.console"])
    await tick()
    hull.set(["lab/rookery.console"])
    await tick()
    await stop()
    expect(hull.log).toEqual([
      "mount rookery.console.web rookery.console",
      "mount rookery.console.web lab/rookery.console",
      "unmount rookery.console.web rookery.console",
      "unmount rookery.console.web lab/rookery.console",
    ])
    expect(hull.listeners.size).toBe(0)
  })

  it("reads the schema when it gets to it, so quick changes collapse", async () => {
    const hull = fakeHull([])
    const stop = followIntegrations(hull, [rookery])
    hull.set(["rookery.console"])
    hull.set([])
    hull.set(["lab/rookery.console"])
    await tick()
    expect(hull.log).toEqual(["mount rookery.console.web lab/rookery.console"])
    await stop()
  })

  // parrot.agents as an integration names it: the range it needs, and the one version it ships, whose hash is 0a0b.
  const agents = { name: "parrot.agents", range: "^1.7.0", known: [{ hash: "0a0b", name: "parrot.agents", version: "1.7.0" }] }

  it("finds an interface's facets by name and range, in any version the hub vouches for", () => {
    // The version it ships, by its hash.
    expect(hasInterface(schemaOf(["host.a.parrot:0a0b"]), agents)).toBe(true)
    // A newer minor version, by what the hub verified of a hash it does not know.
    expect(hasInterface(schemaOf(["host.a.parrot:0c0c"], { "0c0c": ["parrot.agents", "1.8.0"] }), agents)).toBe(true)
    // An older minor version, and another major one: mounted, so that the agents can say what is wrong.
    expect(hasInterface(schemaOf(["host.a.parrot:0c0c"], { "0c0c": ["parrot.agents", "1.6.0"] }), agents)).toBe(true)
    expect(hasInterface(schemaOf(["host.a.parrot:0c0c"], { "0c0c": ["parrot.agents", "2.0.0"] }), agents)).toBe(true)
    // A hash nobody vouches for, another interface, and a facet that only has the name: nothing.
    expect(hasInterface(schemaOf(["host.a.parrot:0c0c"]), agents)).toBe(false)
    expect(hasInterface(schemaOf(["host.a.parrot:0c0c"], { "0c0c": ["rookery.hosts", "1.7.0"] }), agents)).toBe(false)
    expect(hasInterface(schemaOf(["parrot.agents"]), agents)).toBe(false)
  })

  it("mounts one for an interface while any facet implements it", async () => {
    const parrot = { id: "parrot.agents.web", version: "1", facet: "parrot.agents", interface: agents, register: () => {} }
    const hull = fakeHull(["sparrow.web", "parrot.agents:0a0b"])
    const stop = followIntegrations(hull, [parrot, rookery])
    await stop.ready
    hull.set(["host.a.parrot:0a0b", "lab/host.b.parrot:0d0d", "rookery.console"], { "0d0d": ["parrot.agents", "1.9.0"] })
    await tick()
    hull.set(["rookery.console", "host.c:0c0c"])
    await tick()
    await stop()
    expect(hull.log).toEqual([
      "mount parrot.agents.web parrot.agents",
      "mount rookery.console.web rookery.console",
      "unmount parrot.agents.web parrot.agents",
      "unmount rookery.console.web rookery.console",
    ])
  })

  it("reports an integration that fails to mount and keeps the others", async () => {
    const hull = fakeHull(["rookery.console"])
    const errors: unknown[] = []
    const stop = followIntegrations(hull, [{ ...rookery, id: "bad" }, rookery], (e: unknown) => errors.push(e))
    await stop.ready
    expect(errors).toMatchObject([{ id: "bad", reason: "mount_failed" }])
    expect(hull.log).toEqual(["mount rookery.console.web rookery.console"])
    await stop()
  })

  it("lists the integrations it mounted with the hub's modules, each with what it mounts on", async () => {
    // A real hull, not started: its modules are the page's. The schema the integrations follow is the fake's.
    const hull = createHull({ baseUrl: "https://hub.example.test", hostApi: "3.2.0", rootKeys: [], reconnect: false })
    const seen: number[] = []
    hull.onModulesChange((ms) => seen.push(ms.length))
    const fake = fakeHull(["rookery.console", "host.a.parrot:0a0b"])
    const parrot = { id: "parrot.agents.web", version: "1.2.0", facet: "parrot.agents", interface: agents, register: () => {} }
    const integrations = [rookery, parrot]
    const stop = followIntegrations({ ...fake, onSchemaChange: fake.onSchemaChange, mountLocal: (m: Parameters<typeof hull.mountLocal>[0]) => hull.mountLocal(m) }, integrations)
    await stop.ready
    const rows = listModules(hull.loadedModules(), integrations).map(
      (m: { id: string; version: string; source: string; facet: string; mounts?: string }) => [m.id, m.version, m.source, m.mounts ?? m.facet],
    )
    expect(rows).toEqual([
      ["rookery.console.web", "1", "local", "rookery.console"],
      ["parrot.agents.web", "1.2.0", "local", "parrot.agents ^1.7.0"],
    ])
    expect(seen).toEqual([1, 2])
    await stop()
    expect(hull.loadedModules()).toEqual([])
    await hull.stop()
  })
})
