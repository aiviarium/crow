import { describe, expect, test } from "bun:test"
import { DiffView } from "../src"
import { mount } from "./util"

describe("crow.diff-view@1 syntax colours", () => {
  test("colours lines with the kit's highlighter from the path's extension", () => {
    const m = mount(() => <DiffView path="src/a.ts" before={"const a = 1\nlet b = 2"} after={"const a = 1\nreturn 3"} />)
    expect(m.el.querySelector(".cr-diff__text .sp-syn-k")?.textContent).toBe("const")
    m.dispose()
  })

  test("leaves an unknown language plain", () => {
    const m = mount(() => <DiffView path="notes.txt" before={"const a"} after={"const b"} />)
    expect(m.el.querySelector(".sp-syn-k")).toBeNull()
    m.dispose()
  })
})
