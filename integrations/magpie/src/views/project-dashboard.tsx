// A project's overview as a widget area: the widgets that fit a project, arranged by each person, or shared with
// everyone in the project, kept in their settings on the hub.

import type { Space } from "@crow/console/api"
import type { HubPrefs, WidgetArea, WidgetBoardState } from "@crow/kit"
import { createWidgetBoard, keepWidgetLayout, root } from "@crow/kit"
import type { Ctx } from "../ctx"
import { PROJECT, type ProjectContext, SPACE } from "./widgets"

/** localStorage, where the page may use it. */
function device(): { get(k: string): string | null; set(k: string, v: string): void } | undefined {
  try {
    const ls = typeof localStorage === "undefined" ? undefined : localStorage
    return ls && typeof ls.getItem === "function" ? { get: (k) => ls.getItem(k), set: (k, v) => ls.setItem(k, v) } : undefined
  } catch {
    return undefined
  }
}

/** The boards of the projects' overviews, one per project, made when first shown. */
export function projectDashboards(ctx: Ctx, spaces: () => readonly Space[]) {
  const area: WidgetArea = {
    id: `${ctx.ns}.project`,
    label: "Project",
    accepts: [PROJECT],
    provides: [SPACE],
    zones: [{ id: "grid", label: "Overview", forms: ["card"], layout: "grid" }],
  }
  const boards = new Map<
    string,
    { board: WidgetBoardState<ProjectContext>; use: (p: HubPrefs | undefined) => void; space: { current: Space } }
  >()
  return {
    area,
    /** A project's board, with the space it shows now. */
    boardFor(s: Space): WidgetBoardState<ProjectContext> {
      let b = boards.get(s.id)
      if (!b) {
        const space = { current: s }
        const store = keepWidgetLayout({
          key: `${ctx.ns}.project:${s.id}`,
          prefsKey: "project",
          device: device(),
          space: { id: s.id, label: s.name },
        })
        const board = createWidgetBoard<ProjectContext>({
          area,
          widgets: () => root.contributions.widgets.list(),
          // Until someone arranges it: every widget a project takes, in their order.
          initial: () =>
            root.contributions.widgets
              .list()
              .filter((w) => w.fits?.includes(PROJECT) && (!w.when || w.when()))
              .map((w) => ({ id: w.id, zone: "grid" })),
          context: () => ({ space: space.current, spaces }),
          store,
        })
        // The page's actions say Edit widgets only outside editing: the shell reads them when it draws.
        let editing = false
        board.subscribe(() => {
          if (board.editing() !== editing) ctx.ui.nav.refresh()
          editing = board.editing()
        })
        b = { board, use: store.use, space }
        boards.set(s.id, b)
      }
      b.space.current = s
      b.use(ctx.caps?.get<HubPrefs>("sparrow.hub.prefs"))
      return b.board
    },
  }
}
