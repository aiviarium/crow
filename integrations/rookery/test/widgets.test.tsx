import { afterEach, describe, expect, test } from "bun:test"
import { Api } from "@crow/console/api"
import type { Ctx } from "@crow/console/common"
import { FakeRpc } from "@crow/console/test/fake"
import { NS, testUi, text, until } from "@crow/console/test/render"
import { createWidgetBoard, WidgetDashboard, widgetVerdict } from "@crow/kit"
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { hostsStore } from "../src/views/hosts"
import { dashboardWidgets } from "../src/views/widgets"

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const c of cleanups.splice(0)) c()
  document.body.innerHTML = ""
})

function setup() {
  const fake = new FakeRpc()
  const { ui, dispose } = testUi()
  const ctx: Ctx = { api: new Api(fake), ui, ns: NS }
  const hosts = hostsStore(ctx)
  void hosts.reload()
  cleanups.push(() => {
    hosts.stop()
    dispose()
  })
  return { ctx, hosts, fake }
}

const HOME = {
  id: "home",
  label: "Home",
  zones: [{ id: "grid", label: "Home", forms: ["card" as const], layout: "grid" as const }],
}
const PROJECT_AREA = { ...HOME, id: "project", label: "Project", accepts: ["project"], provides: ["space"] }

describe("Rookery's widgets", () => {
  test("Home takes the dashboard's, never a project", () => {
    const { ctx, hosts } = setup()
    for (const w of dashboardWidgets(ctx, hosts)) {
      expect(widgetVerdict(w, HOME).ok).toBe(true)
      expect(widgetVerdict(w, PROJECT_AREA).ok).toBe(false)
    }
    // Each says what it reads, so it is offered only where the hub has it.
    expect(dashboardWidgets(ctx, hosts).every((w) => w.when?.() === true)).toBe(true)
  })

  test("a dashboard draws the hosts, machines and jobs, and a host opens from its card", async () => {
    const { ctx, hosts } = setup()
    const widgets = dashboardWidgets(ctx, hosts)
    const board = createWidgetBoard({
      area: HOME,
      widgets: () => widgets,
      initial: widgets.map((w) => ({ id: w.id, zone: "grid" })),
      context: () => true,
    })
    const el = document.createElement("div")
    el.className = "sp-ui"
    document.body.append(el)
    const r = createRoot(el)
    act(() => r.render(createElement(WidgetDashboard, { board })))
    cleanups.push(() => act(() => r.unmount()))
    await until(() => text(el).includes("web-1"), "the hosts")
    await until(() => text(el).includes("host.apply"), "the failed job")
    expect([...el.querySelectorAll("[data-part=widget-item]")].map((x) => x.getAttribute("aria-label"))).toEqual([
      "Hosts",
      "Machines",
      "Jobs",
    ])
    const row = [...el.querySelectorAll<HTMLElement>("[data-part=list-row]")].find((x) => text(x).includes("web-1"))!
    act(() => row.click())
    expect(ctx.ui.nav.location().stack.at(-1)?.ref).toMatchObject({ kind: `${NS}.host`, label: "web-1" })
    // Its settings narrow it: only the hosts that are offline.
    act(() => board.setConfig(widgets[0]!.id, { show: "offline" }))
    await until(() => text(el).includes("All online"), "no host offline")
  })
})
