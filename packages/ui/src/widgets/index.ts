// Widget boards: the grid of a dashboard and the zones (bars, columns, grids) a view puts widgets in, with the layout
// maths and the board's model as plain functions. The widgets' contents are the kit's (WidgetCard, Sparkline, Ring...).

export * from "./grid"
export * from "./model"
export {
  createWidgetBoard,
  WidgetBoard,
  type WidgetBoardAction,
  WidgetBoardActions,
  type WidgetBoardActionsProps,
  type WidgetBoardOptions,
  type WidgetBoardProps,
  type WidgetBoardState,
  WidgetRows,
  type WidgetRowsProps,
  type WidgetStorage,
  WidgetZone,
  type WidgetZoneProps,
} from "./WidgetBoard"
export {
  WIDGET_GRID_GAP,
  WIDGET_GRID_STACK_BELOW,
  WidgetGrid,
  type WidgetGridProps,
  type WidgetGridState,
} from "./WidgetGrid"
