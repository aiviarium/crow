// A host's record: what follows its actions happens only when the action worked.

import { afterEach, describe, expect, test } from "bun:test"
import { Code, RpcError } from "@crow/console/rpc"
import { FakeRpc } from "@crow/console/test/fake"
import { type Drawn, draw, flush, menuItem } from "@crow/console/test/render"
import { HostRecord } from "../src/views/hosts"

let drawn: Drawn[] = []
afterEach(() => {
  for (const d of drawn) d.dispose()
  drawn = []
  document.body.innerHTML = ""
})

/** The record of the fake's host, with what its actions do: the call is answered by `fails`, or works. */
function record(o: { fails?: string; prompt?: unknown } = {}) {
  const fake = new FakeRpc()
  const calls: string[] = []
  for (const method of ["Hosts.update", "Hosts.remove"] as const)
    fake.handlers.set(`rookery.hosts ${method}`, () => {
      calls.push(method)
      if (o.fails) throw new RpcError(Code.permissionDenied, o.fails)
      return { ok: true }
    })
  const done: string[] = []
  const d = draw(
    (ctx) => () => (
      <HostRecord
        ctx={ctx}
        host={fake.w.hosts[0]!}
        onChanged={() => done.push("changed")}
        onRemoved={() => done.push("removed")}
      />
    ),
    {},
    fake,
  )
  drawn.push(d)
  d.ctx.ui.prompt = (async () => o.prompt) as typeof d.ctx.ui.prompt
  return { d, calls, done }
}

const act = async (d: Drawn, item: string) => {
  await menuItem(d.el, "web-1 actions", item)
  await flush(20)
}

describe("a host's record", () => {
  test("goes on after a removal that worked", async () => {
    const { d, calls, done } = record()
    await act(d, "Remove")
    expect(calls).toEqual(["Hosts.remove"])
    expect(done).toEqual(["removed"])
  })

  test("stays where it is after a removal that failed, and says why", async () => {
    const { d, calls, done } = record({ fails: "only an admin removes a host" })
    await act(d, "Remove")
    expect(calls).toEqual(["Hosts.remove"])
    expect(done).toEqual([])
    expect(d.toasts.map((t) => t.title)).toContain("Removing failed")
  })

  test("reloads after a rename that worked, and not after one that failed", async () => {
    const ok = record({ prompt: "web-2" })
    await act(ok.d, "Rename")
    expect(ok.calls).toEqual(["Hosts.update"])
    expect(ok.done).toEqual(["changed"])
    const bad = record({ prompt: "web-2", fails: "no" })
    await act(bad.d, "Rename")
    expect(bad.calls).toEqual(["Hosts.update"])
    expect(bad.done).toEqual([])
    expect(bad.d.toasts.map((t) => t.title)).toContain("Renaming failed")
  })

  test("reloads after the labels were saved, and not when saving failed", async () => {
    const ok = record({ prompt: "env=prod" })
    await act(ok.d, "Labels")
    expect(ok.done).toEqual(["changed"])
    const bad = record({ prompt: "env=prod", fails: "no" })
    await act(bad.d, "Labels")
    expect(bad.done).toEqual([])
  })
})
