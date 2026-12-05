// A host's features are the facets under it that implement rookery.feature, whatever their names say.

import { expect, describe as group, test } from "bun:test"
import { Api, hashOf } from "@crow/console/api"
import { dockerEngine, incusServer } from "@crow/console/test/facets"
import { FakeRpc, HOST_HEX, HOST_ID, world } from "@crow/console/test/fake"

const under = (node: string) => `host.${HOST_HEX}.${node}`

group("host features", () => {
  test("facets that implement rookery.feature are the features, under the old name form and the new", () => {
    const old = under("f.docker.engine")
    const next = under("f2.workstation.desktop")
    const fake = new FakeRpc(world(), [
      "rookery.hosts",
      `host.${HOST_HEX}`,
      old,
      next,
      // Under the host but not features, in a name that looks like one and in one that doesn't.
      under("f.legacy.thing"),
      under("vcs"),
      // Another host's feature.
      "host.ffffffffffffffffffffffffffffffff.f2.docker.engine",
    ])
    fake.w.schemas[old] = dockerEngine
    fake.w.schemas[next] = { ...dockerEngine, name: next }
    fake.w.schemas[under("f.legacy.thing")] = { ...dockerEngine, name: under("f.legacy.thing"), implements: null }
    fake.w.schemas["host.ffffffffffffffffffffffffffffffff.f2.docker.engine"] = dockerEngine
    expect(new Api(fake).host(HOST_ID).features()).toEqual([
      { facet: old, feature: "docker/engine" },
      { facet: next, feature: "workstation/desktop" },
    ])
  })

  test("a facet implementing another interface is not a feature", () => {
    const f = under("f2.incus.server")
    const fake = new FakeRpc(world(), [f])
    fake.w.schemas[f] = { ...incusServer, implements: Uint8Array.from(hashOf("rookery.feature"), (b) => b ^ 1) }
    expect(new Api(fake).host(HOST_ID).features()).toEqual([])
  })
})
