// The release's web archive: what is in it, that its checksum is the one it says, and that the same build packs to the
// same bytes.
import { describe, expect, it } from "bun:test"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
// @ts-expect-error: a plain module of the build
import { archiveName, pack } from "../pack.mjs"

/** A made-up build folder, which the test removes. */
function build(version: string) {
  const dir = mkdtempSync(join(tmpdir(), "crow-web-"))
  mkdirSync(join(dir, "dist", "lib", "crow"), { recursive: true })
  writeFileSync(join(dir, "dist", "index.html"), "<!doctype html>\n")
  writeFileSync(join(dir, "dist", "version.json"), `${JSON.stringify({ schema: 1, component: "crow", version })}\n`)
  writeFileSync(join(dir, "dist", "lib", "crow", "app.js"), "export {}\n")
  return { dir, dist: join(dir, "dist"), out: dir }
}

describe("the web build's release archive", () => {
  it("holds the build at its root, and its checksum is the file's", () => {
    const b = build("1.2.3")
    try {
      const { archive, sum } = pack("1.2.3", b.dist, b.out)
      expect(archive).toBe(join(b.out, archiveName("1.2.3")))
      expect(execFileSync("tar", ["-tzf", archive]).toString().split("\n").filter(Boolean).sort()).toEqual([
        "./",
        "./index.html",
        "./lib/",
        "./lib/crow/",
        "./lib/crow/app.js",
        "./version.json",
      ])
      expect(sum).toBe(createHash("sha256").update(readFileSync(archive)).digest("hex"))
      // The file beside it is what `sha256sum -c` reads.
      expect(readFileSync(`${archive}.sha256`, "utf8")).toBe(`${sum}  crow-web-1.2.3.tar.gz\n`)
      execFileSync("sha256sum", ["-c", "crow-web-1.2.3.tar.gz.sha256"], { cwd: b.out })
    } finally {
      rmSync(b.dir, { recursive: true, force: true })
    }
  })

  it("is the same bytes for the same build, whatever the files' times", () => {
    const a = build("1.2.3")
    const c = build("1.2.3")
    try {
      utimesSync(join(c.dist, "index.html"), new Date(2020, 1, 1), new Date(2020, 1, 1))
      expect(pack("1.2.3", a.dist, a.out).sum).toBe(pack("1.2.3", c.dist, c.out).sum)
    } finally {
      rmSync(a.dir, { recursive: true, force: true })
      rmSync(c.dir, { recursive: true, force: true })
    }
  })

  it("takes a version, not any text", () => {
    const b = build("1.0.0")
    try {
      for (const bad of ["", "latest", "1.2", "../1.2.3", "1.2.3 x"]) expect(() => pack(bad, b.dist, b.out)).toThrow("is not a version")
    } finally {
      rmSync(b.dir, { recursive: true, force: true })
    }
  })
})
