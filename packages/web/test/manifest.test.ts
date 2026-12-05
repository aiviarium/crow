// Crow's release manifest: version.json in the web build, which the release publishes as release.json.
import { describe, expect, it } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { agentsInterface } from "@aiviarium/parrot-api"
import { compat } from "@aiviarium/sparrow"
import { descriptors } from "@rookery/api"
import { hostApi, manifest, requiresOf, versionOf } from "../manifest.mjs"

const COMMIT = "0123456789abcdef0123456789abcdef01234567"

/** Made-up integrations, each with its requires.json, in a folder the test removes. */
function fakeIntegrations(reqs: Record<string, string>[]) {
  const dir = mkdtempSync(join(tmpdir(), "crow-manifest-"))
  const list = reqs.map((r, n) => {
    const d = join(dir, `i${n}`)
    mkdirSync(d)
    writeFileSync(join(d, "requires.json"), JSON.stringify(r))
    return { name: `@crow/i${n}`, dir: d }
  })
  return { dir, list }
}

describe("the release manifest", () => {
  it("is what the web build serves as version.json, valid by Sparrow's compat", () => {
    const text = readFileSync(join(import.meta.dir, "..", "dist", "version.json"), "utf8")
    const m = compat.parseManifest(text)
    expect(m.component).toBe("crow")
    expect(m.provides).toEqual({ "sparrow.host-api": hostApi() })
    // Every interface an integration is built against, from that version on.
    expect(m.requires["parrot.agents"]).toBe(`^${agentsInterface.version}`)
    for (const d of Object.values(descriptors)) expect(m.requires[d.name]).toBe(`^${d.version}`)
  })

  it("names the release's version and commit, and a build that is no release as 0.0.0-dev", () => {
    const m = manifest({ env: { CROW_VERSION: "1.2.0-rc.1", CROW_COMMIT: COMMIT } })
    expect(m.version).toBe("1.2.0-rc.1")
    expect(m.commit).toBe(COMMIT)
    expect(versionOf(COMMIT, {})).toBe("0.0.0-dev+0123456789ab")
    expect(compat.parseVersion(versionOf(COMMIT, {}))).toBeDefined()
  })

  it("refuses a version or commit the format does not take", () => {
    expect(() => manifest({ env: { CROW_VERSION: "v1.2.0", CROW_COMMIT: COMMIT } })).toThrow("field version")
    expect(() => manifest({ env: { CROW_VERSION: "1.2.0", CROW_COMMIT: "abc" } })).toThrow("field commit")
  })

  it("merges the integrations' requires in name order, and refuses two ranges for one contract", () => {
    const ok = fakeIntegrations([{ "rookery.hosts": "^1.4.0" }, { "parrot.agents": "^1.7.0", "rookery.hosts": "^1.4.0" }])
    const clash = fakeIntegrations([{ "rookery.hosts": "^1.4.0" }, { "rookery.hosts": "^1.5.0" }])
    try {
      expect(Object.entries(requiresOf(ok.list))).toEqual([
        ["parrot.agents", "^1.7.0"],
        ["rookery.hosts", "^1.4.0"],
      ])
      expect(() => requiresOf(clash.list)).toThrow("rookery.hosts")
    } finally {
      rmSync(ok.dir, { recursive: true, force: true })
      rmSync(clash.dir, { recursive: true, force: true })
    }
  })

  it("takes the host API from the page", () => {
    expect(hostApi("createHull({ hostApi: '3.4.0' })")).toBe("3.4.0")
    expect(() => hostApi("createHull({})")).toThrow("no hostApi")
  })
})
