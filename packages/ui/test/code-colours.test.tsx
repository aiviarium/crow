import { describe, expect, test } from "bun:test"
import { CodeEditor } from "../src"
import { mount, tick } from "./util"

describe("crow.code-editor@1 syntax colours", () => {
  test("colours a language by its name once it has loaded", async () => {
    const m = mount(() => <CodeEditor language="ts" defaultValue={"const a = 1"} />)
    for (let i = 0; i < 50 && !m.el.querySelector(".cm-line span[class]"); i++) await tick(10)
    expect(m.el.querySelector(".cm-line span[class]")?.textContent).toBe("const")
    m.dispose()
  })

  test("leaves an unknown language plain", async () => {
    const m = mount(() => <CodeEditor language="nothing-known" defaultValue={"const a = 1"} />)
    await tick(20)
    expect(m.el.querySelector(".cm-line span[class]")).toBeNull()
    m.dispose()
  })
})
