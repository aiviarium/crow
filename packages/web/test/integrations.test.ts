import { describe, expect, it } from "bun:test"
// @ts-expect-error: the page's plain module
import { followIntegrations, implementsHex, matches } from "../page/integrations.js"

type Facet = { name: string; implements?: Uint8Array | null }

/** A facet by its name, and by the interface it implements after a colon: "host.a.parrot:0a0b". */
const facetOf = (spec: string): Facet => {
  const [name, hex] = spec.split(":")
  return { name: name!, implements: hex ? Uint8Array.from(hex.match(/../g)!.map((h) => parseInt(h, 16))) : null }
}

function fakeHull(facets: string[]) {
  const listeners = new Set<() => void>()
  const log: string[] = []
  const hull = {
    schema: { facets: facets.map(facetOf) as Facet[] },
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
    set(names: string[]) {
      hull.schema = { facets: names.map(facetOf) }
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

  it("mounts one for an interface while any facet implements it", async () => {
    const parrot = { id: "parrot.agents.web", version: "1", facet: "parrot.agents", interface: "0a0b", register: () => {} }
    expect(implementsHex(facetOf("a:0a0b"), "0a0b")).toBe(true)
    expect(implementsHex(facetOf("a:0a0c"), "0a0b")).toBe(false)
    expect(implementsHex(facetOf("a:0a"), "0a0b")).toBe(false)
    expect(implementsHex(facetOf("a"), "0a0b")).toBe(false)
    const hull = fakeHull(["sparrow.web", "parrot.agents:0a0b"])
    const stop = followIntegrations(hull, [parrot, rookery])
    await stop.ready
    hull.set(["host.a.parrot:0a0b", "lab/host.b.parrot:0a0b", "rookery.console"])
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
})
