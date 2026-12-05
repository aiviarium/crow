// Platform facets are found by the interface they implement, whatever they are named.

import { expect, describe as group, test } from "bun:test"
import { compat } from "@aiviarium/sparrow"
import { descriptors } from "@rookery/api"
import { Api, hashOf } from "../src/api"
import { crow } from "../src/views/common"
import { facetOf as facetDoc } from "./facets"
import { FakeRpc, world } from "./fake"

const users = (name: string) => ({ ...facetDoc(name, {}), implements: hashOf("rookery.users") })

function hub(names: string[]) {
  const fake = new FakeRpc(world(), names)
  for (const n of names) fake.w.schemas[n] = users(n)
  const api = new Api(fake)
  fake.on("rookery.users", "Users.me", () => ({ id: "u1", name: "Ada" }) as never)
  return { fake, api }
}

const served = (f: FakeRpc) => f.calls.at(-1)?.facet

group("facets found by interface", () => {
  test("a facet named otherwise that implements the interface serves its calls", async () => {
    const { fake, api } = hub(["magpie.users"])
    await api.users.me()
    expect(served(fake)).toBe("magpie.users")
    expect(api.has("rookery.users")).toBe(true)
  })

  test("a linked facet serves when there is no local one", async () => {
    const { fake, api } = hub(["lab/magpie.users"])
    await api.users.me()
    expect(served(fake)).toBe("lab/magpie.users")
  })

  test("a local facet wins over a linked one", () => {
    const { api } = hub(["lab/aaa.users", "zzz.users"])
    expect(api.facetOf("rookery.users")).toBe("zzz.users")
  })

  test("a facet named as the interface wins", () => {
    const { api } = hub(["aaa.users", "rookery.users"])
    expect(api.facetOf("rookery.users")).toBe("rookery.users")
  })

  test("the first by name wins among equals", () => {
    const { api } = hub(["b.users", "a.users"])
    expect(api.facetOf("rookery.users")).toBe("a.users")
  })

  test("with no match the interface's own name is called", async () => {
    const fake = new FakeRpc(world(), ["other"])
    const api = new Api(fake)
    expect(api.facetOf("rookery.users")).toBe("rookery.users")
    expect(api.has("rookery.users")).toBe(false)
    await expect(api.users.me()).rejects.toThrow()
    expect(served(fake)).toBe("rookery.users")
  })

  test("the answers are kept until the facets change", () => {
    const { fake, api } = hub(["b.users"])
    expect(api.facetOf("rookery.users")).toBe("b.users")
    fake.facetNames = ["a.users", "b.users"]
    fake.w.schemas["a.users"] = users("a.users")
    expect(api.facetOf("rookery.users")).toBe("b.users")
    fake.changed()
    expect(api.facetOf("rookery.users")).toBe("a.users")
  })
})

group("facets found by the interface's name and range", () => {
  // rookery.hosts as Crow is built with it, 1.x. The facet's hash is one Crow does not ship, so only what the hub
  // verified of it says which interface and version it is.
  const built = descriptors["rookery.hosts"].version
  const minor = Number(built.split(".")[1])
  function hosts(version?: string) {
    const fake = new FakeRpc(world(), ["aaa.hosts"])
    fake.w.schemas["aaa.hosts"] = { ...facetDoc("aaa.hosts", {}), implements: Uint8Array.of(0x0c, 0x0c) }
    if (version) fake.verified = { "0c0c": ["rookery.hosts", version] }
    return new Api(fake)
  }
  const said = (api: Api) => api.problems(["rookery.hosts"]).map((p) => [p.severity, compat.message(crow, p)])

  test("the version Crow ships, by its hash: found, nothing to say", () => {
    const fake = new FakeRpc(world(), ["aaa.hosts"])
    fake.w.schemas["aaa.hosts"] = { ...facetDoc("aaa.hosts", {}), implements: hashOf("rookery.hosts") }
    const api = new Api(fake)
    expect(api.facetOf("rookery.hosts")).toBe("aaa.hosts")
    expect(api.problems()).toEqual([])
  })

  test("a newer minor version the hub verified: found, nothing to say", () => {
    const api = hosts(`1.${minor + 1}.0`)
    expect(api.facetOf("rookery.hosts")).toBe("aaa.hosts")
    expect(said(api)).toEqual([])
  })

  test("an older minor version: found, with a warning", () => {
    const api = hosts(`1.${minor - 1}.0`)
    expect(api.facetOf("rookery.hosts")).toBe("aaa.hosts")
    expect(said(api)).toEqual([
      [
        "warning",
        `Rookery serves rookery.hosts 1.${minor - 1}.0, older than the ${built} Crow ${crow.version} is built for, so some actions are unavailable. Upgrade Rookery.`,
      ],
    ])
  })

  test("a newer major version: not used, and Crow is to be updated", () => {
    const api = hosts("2.0.0")
    expect(api.has("rookery.hosts")).toBe(false)
    expect(said(api)).toEqual([
      ["error", `Rookery serves rookery.hosts 2.0.0, and Crow ${crow.version} needs ^${built}. Update Crow.`],
    ])
  })

  test("an older major version: not used, and Rookery is to be upgraded", () => {
    const api = hosts("0.9.0")
    expect(api.has("rookery.hosts")).toBe(false)
    expect(said(api)).toEqual([
      ["error", `Rookery serves rookery.hosts 0.9.0, and Crow ${crow.version} needs ^${built}. Upgrade Rookery.`],
    ])
  })

  test("a hash nobody vouches for, or no facet at all: missing, which is no problem here", () => {
    expect(hosts().has("rookery.hosts")).toBe(false)
    expect(hosts().problems()).toEqual([])
    expect(new Api(new FakeRpc(world(), ["other"])).problems()).toEqual([])
  })
})
