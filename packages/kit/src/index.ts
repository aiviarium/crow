// @crow/kit: the UI contract for web modules.

import { useSyncExternalStore } from 'react';
import type { ModuleHost } from '@aiviarium/sparrow-client';
import { cell } from './cell.js';
import * as kit from './kit.js';
import * as primitives from './primitives.js';
import * as controls from './controls.js';
import * as overlays from './overlays.js';
import * as data from './data.js';
import * as text from './text.js';
import * as widgets from './widgets.js';
import * as forms from './forms.js';
import * as navigation from './navigation.js';
import * as navParts from './nav-parts.js';
import * as tabs from './tabs.js';
import * as menus from './menus.js';
import * as shell from './shell.js';
import * as board from './board.js';
import * as messages from './messages.js';
import { UiHandle, root } from './root.js';

export { BRAND, STYLESHEET, cx, ensureStyles, esc, icon } from './common.js';
export { StoreHub, cell, once, useCell, useVersion, type Cell } from './cell.js';
export * from './kit.js';
export * from './primitives.js';
export * from './controls.js';
export * from './overlays.js';
export * from './data.js';
export * from './text.js';
export * from './widgets.js';
export * from './widget-model.js';
export * from './widget-grid.js';
export { WIDGET_GRID_GAP, WIDGET_GRID_STACK_BELOW, WidgetGrid } from './widget-grid-view.js';
export { WidgetBoard, WidgetBoardActions, WidgetDashboard, WidgetRows, WidgetZone, createWidgetBoard, type WidgetBoardAction, type WidgetBoardOptions, type WidgetBoardState } from './widget-board.js';
export { keepWidgetLayout, type WidgetLayoutStore, type WidgetShare } from './widget-store.js';
export * from './forms.js';
export * from './load.js';
export * from './navigation.js';
export * from './tabs.js';
export { openWeb, webUrl } from './external.js';
export * from './menus.js';
export * from './spelling.js';
export * from './shell.js';
export * from './board.js';
export * from './messages.js';
export { escLayer, closeTopLayer, openLayers } from './layers.js';
export { bindTips, closeTip, isCut, openTip, placeTip, tip, tipGroup, whenCut, type TipContent, type TipOptions, type TipSide } from './tips.js';
export { APPEARANCE_DEFAULTS, LAYER_DEFAULTS, MAX_BLUR, appearance, applyAppearance, createAppearance, layerOf, resolveTheme, useAppearance, type Appearance, type AppearanceChoice, type SurfaceLayer, type ThemeChoice } from './appearance.js';
export { HeadActions, HeadRow, PageHead, PageHeadSlots, ToolHost, anchored, placeHead, sortPlaced, useElementWidth, useHeadLayout, type HeadEntry, type HeadLayout, type HeadRoom, type HeadSearch, type HeadSlots, type HeadSpot, type HeadTool, type PageHeadProps, type PlacedTool } from './page-head.js';
export { Guarded, type GuardLook } from './guard.js';
export { Layers, PanelView, RailButton, ShownView, SideView, Stage, ViewRail, ensureOutlet, mount } from './area.js';
export { FIELD_KINDS, JsonText, fieldsFor, grouped, problemsAt, startValues, structValue, titleOf, validate, withChoices, type FieldKind, type FieldOption, type FieldSpec, type FieldsForOptions } from './fields.js';
export {
  Contributions,
  Nav,
  Registry,
  bindNavKeys,
  typingIn,
  keyTaken,
  decodeLocation,
  encodeLocation,
  sameRef,
  useCollection,
  combineBadges,
  type Badge as NavBadge,
  type BulkAction,
  type CollectionEntry,
  type CollectionNode,
  type CollectionOps,
  type ItemMove,
  type CollectionError,
  type CollectionState,
  type Command,
  type Crumb,
  type Entry,
  type Here,
  type Level,
  type ListPrefs,
  type Location,
  type ForPage,
  type NavNode,
  type NavStore,
  type PageEntry,
  type PageNode,
  matchEntries,
  submenu,
  type Purpose,
  type RootSlot,
  type Workspace,
  type TreePage,
  type SectionEntry,
  type SectionNode,
  type SetEntry,
  type SetNode,
  type Shown,
  type Stop,
  type SubjectNode,
  type MenuItem,
  type OpenOptions,
  type Panel,
  type Ref,
  type RefLabel,
  type Segment,
  type StatusItem,
  type Tone,
  type ArrangedEntry,
  type ArrangedItem,
  type ArrangedSection,
  type Arrangement,
  type EntrySlot,
} from './nav.js';
export {
  NAV_PREFS_KEY,
  byOrder,
  cleanCustom,
  groupKey,
  isDefaultCustom,
  keepCustom,
  mergeOrder,
  placeKey,
  shiftKey,
  splitKey,
  withOpens,
  withShows,
  withGroup,
  withGroupLabel,
  withHidden,
  withMoved,
  withOrder,
  withPinned,
  withoutGroup,
  type OpenMode,
  type CustomHolder,
  type HubPrefs,
  type PrefsAt,
  type NavCustom,
} from './nav-custom.js';
export { applyQuery, cleanQuery, facetOptions, flatten, folderCounts, folderOf, formFor, groupItems, groupingOf, narrowed, type CollectionForm, type CollectionPlace, type Filter, type GroupLane, type Grouping, type Item, type ItemBadge, type ItemFact, type ItemMark, type ItemGroup, type Query, type QueryShape, type SortKey } from './collection.js';
export { RAIL, foldToFit, railLength, runLength } from './rail-fold.js';
export * from './nav-parts.js';
export { OK, fitsIn, refuse, type Verdict } from './placement.js';
export { ArrangeAdd, ArrangeBar, ArrangeLevel, DRAG_SLOP, addMenu, arrangeMenu, bindArrange, overAt, sectionMenu, slotData } from './arrange.js';
export {
  MIN_COLUMN,
  allState,
  canSort,
  cellValue,
  compareValues,
  gestureOf,
  listSlots,
  moveIndex,
  nextSort,
  resizeWidth,
  rowKeys,
  selectRows,
  sortRows,
  sortValueOf,
  typeahead,
  type ListSlot,
  type RowKeys,
  type RowKeysOptions,
  type SelectGesture,
  type SelectionState,
} from './lists.js';
export { indexAt, offsetsOf, revealDelta, scrollParent, useWindowed, windowAt, windowed, type Window, type Windowed, type WindowedOptions } from './virtual.js';
export { createSteps, useSteps, type Steps, type StepsOptions } from './steps.js';
export { Terminal, FRAME, encodeFrame, frameReader, hcFrames, terminalLook, type ByteChannel, type TerminalProps, type TerminalStream } from './terminal.js';
export { highlight, knownLanguage, type CodeToken, type TokenKind } from './highlight.js';
export { PHONE_BOUNDS, PHONE_QUERY, PHONE_SCALE, SHEET_POSITIONER, TOUCH_QUERY, forcePhone, keyboardInset, phone, positionerStyle, sheetOr, touchScreen, trackViewport, useKeyboardInset, usePhone, useTouchScreen, watchPhone } from './phone.js';
export { EDGE_WIDTH, LOCK_DISTANCE, LONG_PRESS_MS, createVelocityTracker, edgeFollow, edgeSwipe, lockDirection, longPress, rowSwipe, rubberBand, swipeBack, type EdgeSwipeOptions, type RowSwipe, type VelocityTracker } from './gestures.js';
export { PART_NAME, PartRegistry, type LayerInfo, type PartImpl, type Rank } from './parts.js';
export { Overlays, UiHandle, UiRoot, root, useContributions, useNav, useOverlays, useRailEnd, useRenderer, type HandleOptions, type Modal, type Renderer } from './root.js';
export type * from './types.js';

/** A handle with the kit's components on it, so a module can write ui.Button as well as importing Button. */
export type Ui = UiHandle & typeof kit & typeof primitives & typeof controls & typeof overlays & typeof data & typeof text & typeof widgets & typeof forms & typeof navigation & typeof navParts & typeof tabs & typeof menus & typeof shell & typeof board & typeof messages;

const KIT = Object.fromEntries([...Object.entries(kit), ...Object.entries(primitives), ...Object.entries(controls), ...Object.entries(overlays), ...Object.entries(data), ...Object.entries(text), ...Object.entries(widgets), ...Object.entries(forms), ...Object.entries(navigation), ...Object.entries(navParts), ...Object.entries(tabs), ...Object.entries(menus), ...Object.entries(shell), ...Object.entries(board), ...Object.entries(messages)].filter(([k]) => /^[A-Z]/.test(k)));
const withKit = (h: UiHandle): Ui => Object.assign(h, KIT) as unknown as Ui;

const byHost = new WeakMap<ModuleHost, Ui>();

/** The facet name a module may name parts and contributions under: its facet, without a hub's peer prefix. */
export const namespaceOf = (facet: string): string => facet.replace(/^[^/]*\//, '');

/**
 * The UI handle for a module. Everything it registers is removed when the module is disposed. It has shell rank
 * when the schema's top-level `web.ui.shell` names the module. Its namespace is its facet's, unless it names another, as
 * a module that mounts on one facet of a system names the system's.
 */
export function uiFor(host: ModuleHost, namespace = namespaceOf(host.module.facet)): Ui {
  const known = byHost.get(host);
  if (known) return known;
  const shell = host.schema.annotations['web.ui.shell'];
  const id = host.module.id;
  const isShell = typeof shell === 'string' && (shell === id || shell === namespaceOf(id));
  const h = withKit(new UiHandle(root, { owner: id, namespace, shell: isShell }));
  host.onDispose(() => h.dispose());
  byHost.set(host, h);
  return h;
}

/** A handle with shell rank for the client's own code, such as the hub workspace or a desktop shell. */
export function shellUi(owner = 'shell'): Ui {
  return withKit(new UiHandle(root, { owner, shell: true }));
}

/** A reactive list keyed by `key`, for a table fed by a stream. */
export function keyedRows<R>(key: (row: R) => string, initial: readonly R[] = []) {
  const rows = cell<readonly R[]>(initial);
  return {
    rows: () => rows.get(),
    subscribe: rows.subscribe,
    peek: rows.peek,
    upsert(row: R): void {
      const k = key(row);
      const cur = rows.peek();
      const i = cur.findIndex((r) => key(r) === k);
      rows.set(i < 0 ? [...cur, row] : cur.map((r, j) => (j === i ? row : r)));
    },
    remove(k: string): void {
      rows.set(rows.peek().filter((r) => key(r) !== k));
    },
    reset(next: readonly R[]): void {
      rows.set(next);
    },
  };
}

export type KeyedRows<R> = ReturnType<typeof keyedRows<R>>;

/** Subscribes a React component to a `keyedRows` store and returns its current rows. */
export function useKeyedRows<R>(kr: KeyedRows<R>): readonly R[] {
  return useSyncExternalStore(kr.subscribe, kr.peek, kr.peek);
}
