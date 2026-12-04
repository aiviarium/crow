// The web build ships the document of every interface an integration is mounted for, so the desktop app's local hub
// can check the claims of facets it passes on from a remote hub and the page sees them (without it, Parrot's views
// never mount in the desktop app).
import { describe, expect, it } from "bun:test"
import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { schema } from "@aiviarium/sparrow"
// @ts-expect-error: the build's plain module
import { integrations } from "../lib.mjs"

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("")

describe("the web build", () => {
  it("ships the documents of the interfaces its integrations are mounted for", async () => {
    const out = mkdtempSync(join(tmpdir(), "crow-web-"))
    try {
      execFileSync("node", [join(import.meta.dir, "../build.mjs"), "--out", out], { stdio: "pipe" })
      let withInterface = 0
      for (const i of integrations() as { short: string; dir: string }[]) {
        const m = (await import(join(i.dir, "index.js"))).default as { interface?: string }
        if (!m.interface) continue
        withInterface++
        const doc = join(out, "interfaces", `${i.short}.cbor`)
        expect(existsSync(doc)).toBe(true)
        expect(hex(schema.interfaceHash(schema.decodeInterface(new Uint8Array(readFileSync(doc)))))).toBe(m.interface)
      }
      expect(withInterface).toBeGreaterThan(0)
    } finally {
      rmSync(out, { recursive: true, force: true })
    }
  })
})
