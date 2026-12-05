// What a link's tab is called before its page is known.

import { expect, describe as group, test } from "bun:test"
import { kinds } from "@crow/console/common"
import type { Ref } from "@crow/kit"
import { refLabels } from "../src/views/names"

const k = kinds

function setup() {
  const labels = refLabels({ byId: (id: string) => (id === "h1" ? { name: "studio-7" } : undefined) })
  const nameOf = (ref: Ref) => {
    for (const r of labels.filter((l) => l.for === ref.kind)) {
      const n = r.name?.(ref)
      if (n) return n
    }
    return labels.find((l) => l.for === ref.kind)?.noun
  }
  return { nameOf }
}

group("names of things opened by a link", () => {
  test("each kind has a noun until it has a name", () => {
    const { nameOf } = setup()
    expect(nameOf({ kind: k.host, id: "h2" })).toBe("Host")
    expect(nameOf({ kind: k.job, id: "j" })).toBe("Job")
    expect(nameOf({ kind: k.change, id: "c" })).toBe("Change request")
  })

  test("a host is named by its record", () => {
    expect(setup().nameOf({ kind: k.host, id: "h1" })).toBe("studio-7")
  })
})
