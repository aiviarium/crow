// Platform facets are found by the interface they implement, whatever they are named.

import { expect, describe as group, test } from "bun:test"
import { Api, hashOf } from "../src/api"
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
