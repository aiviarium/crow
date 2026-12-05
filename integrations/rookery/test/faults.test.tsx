// Faults injected under real views: a slow facet shows loading and not an error, a failed call shows its own error
// with a retry that works, and the rest of the view stays.

import { afterEach, expect, describe as group, test } from "bun:test"
import { type CallOptions, Code, RpcError } from "@crow/console/rpc"
import { FakeRpc } from "@crow/console/test/fake"
import { button, type Drawn, draw, text, until } from "@crow/console/test/render"
import { act } from "react"
import { meshPlace } from "../src/views/mesh"

/** A fake whose next calls of a method hang until released, or fail. */
class Faulty extends FakeRpc {
  private faults: { method: string; act: "hang" | Error }[] = []
  private held: (() => void)[] = []

  hang(method: string) {
    this.faults.push({ method, act: "hang" })
  }
  fail(method: string, e: Error) {
    this.faults.push({ method, act: e })
  }
  /** Lets the calls that hung go on to the fake. */
  release() {
    for (const r of this.held.splice(0)) r()
  }

  override async call(facet: string, method: string, input?: unknown, opts?: CallOptions): Promise<unknown> {
    const at = this.faults.findIndex((f) => f.method === method)
    if (at >= 0) {
      const [f] = this.faults.splice(at, 1)
      if (f?.act === "hang") await new Promise<void>((r) => this.held.push(r))
      else if (f) throw f.act
    }
    return super.call(facet, method, input, opts)
  }
}

let drawn: Drawn[] = []
afterEach(() => {
  for (const d of drawn) d.dispose()
  drawn = []
  document.body.innerHTML = ""
})

group("a view under faults", () => {
  test("a slow facet shows loading, never an error, and then the content", async () => {
    const fake = new Faulty()
    fake.hang("Ca.status")
    const d = draw((c) => meshPlace(c), {}, fake)
    drawn.push(d)
    await until(() => text(d.el).includes("Loading the mesh"), "the loading line")
    expect(text(d.el)).not.toContain("Could not")
    act(() => fake.release())
    await until(() => text(d.el).includes("10.42.0.0/16"), "the network")
    expect(text(d.el)).not.toContain("Loading the mesh")
    expect(text(d.el)).not.toContain("Could not")
  })

  test("a refused call shows the failure in the view, and Try again loads it", async () => {
    const fake = new Faulty()
    fake.fail("Ca.status", new RpcError(Code.permissionDenied, "you may not see the mesh"))
    const d = draw((c) => meshPlace(c), {}, fake)
    drawn.push(d)
    await until(() => text(d.el).includes("Could not load the mesh"), "the failure")
    expect(text(d.el)).toContain("you may not see the mesh")
    expect(text(d.el)).not.toContain("10.42.0.0/16")
    act(() => button(d.el, "Try again").click())
    await until(() => text(d.el).includes("10.42.0.0/16"), "the network after the retry")
    expect(text(d.el)).not.toContain("Could not load")
  })

  test("a failure of one part leaves the other parts of the page", async () => {
    const fake = new Faulty()
    // The certificates fail; the status, a separate load, still draws.
    fake.fail("Ca.certificates", new RpcError(Code.unavailable, "the hub went away"))
    const d = draw((c) => meshPlace(c), {}, fake)
    drawn.push(d)
    await until(() => text(d.el).includes("10.42.0.0/16"), "the network")
    expect(text(d.el)).toContain("Certificate authorities")
  })
})
