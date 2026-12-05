import { afterEach, describe, expect, test } from "bun:test"
import { Api } from "@crow/console/api"
import { FakeRpc } from "@crow/console/test/fake"
import { NS, testUi } from "@crow/console/test/render"
import { widgetVerdict } from "@crow/kit"
import type { Ctx } from "../src/ctx"
import { PROJECT, projectWidgets, SPACE } from "../src/views/widgets"

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const c of cleanups.splice(0)) c()
  document.body.innerHTML = ""
})

function setup() {
  const fake = new FakeRpc()
  const { ui, dispose } = testUi()
  const ctx: Ctx = { api: new Api(fake), ui, ns: NS }
  cleanups.push(dispose)
  return { ctx, fake }
}

const HOME = {
  id: "home",
  label: "Home",
  zones: [{ id: "grid", label: "Home", forms: ["card" as const], layout: "grid" as const }],
}
const PROJECT_AREA = { ...HOME, id: "project", label: "Project", accepts: [PROJECT], provides: [SPACE] }

describe("Magpie's widgets", () => {
  test("a project takes its own, never Home", () => {
    const { ctx } = setup()
    for (const w of projectWidgets(ctx)) {
      expect(widgetVerdict(w, HOME)).toMatchObject({ ok: false })
      expect(widgetVerdict(w, PROJECT_AREA).ok).toBe(true)
    }
  })
})
