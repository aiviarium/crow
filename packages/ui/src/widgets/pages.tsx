// The widgets playground pages: the grid on its own, and boards with zones of each layout.

import { Button, Gauge, Icon, Meters, Ring, Sparkline, Uptime, WidgetCard } from "@aiviarium/sparrow-client/ui"
import type { JSX } from "@solidjs/web"
import { createSignal } from "solid-js"
import { page } from "../playground/demo"
import type { GridItem } from "./grid"
import type { WidgetForm, WidgetType } from "./model"
import { createWidgetBoard, WidgetBoard, WidgetBoardActions, WidgetZone } from "./WidgetBoard"
import { WidgetGrid } from "./WidgetGrid"

const SPARK = [12, 18, 15, 22, 30, 26, 34, 29, 41, 38, 45, 40]
const DAYS: ("up" | "down" | "none")[] = [
  ...Array.from({ length: 24 }, () => "up" as const),
  "down",
  ...Array.from({ length: 5 }, () => "up" as const),
]

/** One of the demo's readings in a form: a pill in a bar, one line, or the kit's card. */
function reading(form: WidgetForm, title: string, value: string, chip: JSX.Element, card: () => JSX.Element) {
  if (form === "chip" || form === "tile")
    return (
      <span class="cr-wchip">
        {chip}
        {value}
      </span>
    )
  if (form === "line" || form === "row") return <WidgetCard title={title} value={value} size="row" />
  return card()
}

interface Session {
  context: number
  cost: string
  tests: number
}

const SESSION: Session = { context: 42, cost: "$1.84", tests: 96 }

const TYPES: Record<string, WidgetType<Session>> = {
  context: {
    id: "context",
    label: "Context",
    icon: "activity",
    hint: "How full the conversation is",
    heights: [180],
    render: (s, form) =>
      reading(form, "Context", `${s.context}%`, <Ring value={s.context} label="Context" />, () => (
        <WidgetCard title="Context" value={`${s.context}%`}>
          <Gauge value={s.context} label="Context used" />
        </WidgetCard>
      )),
  },
  cost: {
    id: "cost",
    label: "Cost",
    icon: "trending-up",
    hint: "Spend in this session",
    render: (s, form) =>
      reading(form, "Cost", s.cost, <Icon name="trending-up" size="sm" />, () => (
        <WidgetCard title="Cost" figure={s.cost} axis={["-1h", "now"]}>
          <Sparkline values={SPARK} label="Cost, last hour" />
        </WidgetCard>
      )),
  },
  tests: {
    id: "tests",
    label: "Tests",
    icon: "circle-check",
    hint: "The last run",
    mark: (s) => (s.tests < 100 ? "warn" : undefined),
    settings: [{ key: "failing", label: "Failing only", kind: "toggle", default: false }],
    render: (s, form, cfg) =>
      reading(form, "Tests", `${s.tests}%`, <Icon name="circle-check" size="sm" />, () => (
        <WidgetCard title={cfg.failing ? "Failing tests" : "Tests"} value={`${s.tests}%`} hue="warn">
          <Meters
            label="Test suites"
            items={[
              { label: "Unit", value: 100, display: "412" },
              { label: "Browser", value: 88, display: "31" },
            ]}
          />
        </WidgetCard>
      )),
  },
  uptime: {
    id: "uptime",
    label: "Uptime",
    icon: "server",
    hint: "The dev server, by day",
    multiple: true,
    render: (_, form) =>
      reading(form, "Uptime", "99.7%", <Icon name="server" size="sm" />, () => (
        <WidgetCard title="Uptime" value="99.7%" hue="ok" axis={["30d", "today"]}>
          <Uptime days={DAYS} label="Uptime, last 30 days" />
        </WidgetCard>
      )),
  },
}

const GRID_TYPES: Record<string, WidgetType<Session>> = {
  context: { ...TYPES.context!, grid: { w: 4, h: 2, minW: 3 } },
  cost: { ...TYPES.cost!, grid: { w: 4, h: 2, minW: 3 } },
  tests: { ...TYPES.tests!, grid: { w: 4, h: 2, minW: 3 } },
  uptime: { ...TYPES.uptime!, grid: { w: 6, h: 2, minW: 4 } },
}

page({
  id: "widget-board",
  title: "Widget board",
  about:
    "Widgets the person arranges in the zones a view has. Edit widgets, then drag a widget between the column and the bar, click it for its place, size and settings, or use its menu.",
  demos: [
    {
      title: "Column and bar",
      note: "The bar draws a widget as a chip that opens its card. Right-click or long-press a widget for its menu.",
      render: () => {
        const board = createWidgetBoard<Session>({
          types: TYPES,
          zones: [
            { id: "side", label: "Column", forms: ["card", "line"], layout: "column" },
            { id: "bar", label: "Bar", forms: ["chip", "line"], layout: "row" },
          ],
          initial: [
            { id: "context", zone: "side" },
            { id: "cost", zone: "side" },
            { id: "tests", zone: "bar" },
          ],
          context: () => SESSION,
        })
        return (
          <WidgetBoard board={board}>
            <div class="cr-wdemo" data-demo="column-bar">
              <div class="cr-wdemo__head">
                <h3 class="cr-wdemo__title">Session</h3>
                <WidgetBoardActions board={board} />
              </div>
              <div class="cr-wdemo__split">
                <WidgetZone board={board} zone="side" />
                <div class="cr-wdemo__main">
                  <WidgetZone board={board} zone="bar" />
                  <div class="cr-wdemo__chat">The conversation</div>
                </div>
              </div>
            </div>
          </WidgetBoard>
        )
      },
    },
    {
      title: "Grid zone",
      note: "A dashboard: drag a widget or its corner, or focus it and use the arrow keys (Shift resizes). Add widget places a new one in the first free cell.",
      render: () => {
        const board = createWidgetBoard<Session>({
          types: GRID_TYPES,
          zones: [{ id: "grid", label: "Dashboard", forms: ["card"], layout: "grid" }],
          initial: [
            { id: "context", zone: "grid", x: 0, y: 0, w: 4, h: 2 },
            { id: "cost", zone: "grid", x: 4, y: 0, w: 4, h: 2 },
            { id: "tests", zone: "grid", x: 8, y: 0, w: 4, h: 2 },
          ],
          context: () => SESSION,
        })
        return (
          <WidgetBoard board={board}>
            <div class="cr-wdemo" data-demo="grid-zone">
              <div class="cr-wdemo__head">
                <h3 class="cr-wdemo__title">Dashboard</h3>
                <WidgetBoardActions board={board} />
              </div>
              <WidgetZone board={board} zone="grid" rowHeight={72} />
            </div>
          </WidgetBoard>
        )
      },
    },
  ],
})

const START: GridItem[] = [
  { id: "context", x: 0, y: 0, w: 4, h: 2, minW: 3 },
  { id: "cost", x: 4, y: 0, w: 4, h: 2, minW: 3 },
  { id: "tests", x: 8, y: 0, w: 4, h: 2, minW: 3 },
  { id: "uptime", x: 0, y: 2, w: 6, h: 2, minW: 4 },
]

function gridDemo(stacked?: boolean) {
  const [items, setItems] = createSignal<GridItem[]>(START)
  const [editing, setEditing] = createSignal(!!stacked)
  return (
    <div class="cr-wdemo" data-demo={stacked ? "stacked" : "grid"}>
      <div class="cr-wdemo__head">
        <h3 class="cr-wdemo__title">Overview</h3>
        <Button
          icon={editing() ? undefined : "layout-dashboard"}
          variant={editing() ? "primary" : "default"}
          onClick={() => setEditing(!editing())}
        >
          {editing() ? "Done" : "Edit widgets"}
        </Button>
      </div>
      <WidgetGrid
        label="Overview"
        items={items()}
        editing={editing()}
        stacked={stacked}
        rowHeight={72}
        itemLabel={(i) => TYPES[i.id]?.label ?? i.id}
        onChange={setItems}
      >
        {(item) => TYPES[item().id]!.render(SESSION, "card", {})}
      </WidgetGrid>
    </div>
  )
}

page({
  id: "widget-grid",
  title: "Widget grid",
  about:
    "A page of widgets on 12 columns. Moving a widget pushes what is in its way down and closes the gaps. Below 640px it stacks, one widget to a row.",
  demos: [
    {
      title: "Dashboard",
      note: "Edit, then drag a widget or its corner, or focus it and use the arrow keys (Shift resizes).",
      render: () => gridDemo(),
    },
    {
      title: "Stacked",
      note: "As on a phone: one column in reading order, reordered with the arrow keys or each widget's Move buttons.",
      render: () => gridDemo(true),
    },
  ],
})
