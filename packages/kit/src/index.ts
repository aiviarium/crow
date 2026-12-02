// The UI contract for web modules (docs/ui.md): @crow/kit.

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
import { UiHandle, root } from './root.js';

export { BRAND, STYLESHEET, ensureStyles, esc, icon } from './common.js';
export * from './kit.js';
export * from './primitives.js';
export * from './controls.js';
export * from './overlays.js';
export * from './data.js';
export * from './text.js';
export * from './widgets.js';
export * from './forms.js';
export * from './navigation.js';
export * from './tabs.js';
export * from './menus.js';
export * from './shell.js';
export { escLayer, closeTopLayer, openLayers } from './layers.js';
export { APPEARANCE_DEFAULTS, appearance, applyAppearance, createAppearance, resolveTheme, type Appearance, type AppearanceChoice, type ThemeChoice } from './appearance.js';
export { Guarded, Layers, RailButton, ShownView, Stage, ViewRail, ensureOutlet, mount } from './area.js';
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
  type Badge as NavBadge,
  type BulkAction,
  type CollectionEntry,
  type CollectionNode,
  type CollectionOps,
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
  type RootSlot,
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
  type Segment,
  type StatusItem,
  type Tone,
  type Widget,
  type WidgetForm,
} from './nav.js';
export { applyQuery, cleanQuery, facetOptions, flatten, folderCounts, folderOf, groupItems, narrowed, type Filter, type Grouping, type Item, type ItemGroup, type Query, type QueryShape, type SortKey } from './collection.js';
export { RAIL, foldToFit, railLength, runLength } from './rail-fold.js';
export * from './nav-parts.js';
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
export { indexAt, offsetsOf, revealDelta, scrollParent, windowAt, windowed, type Window, type Windowed, type WindowedOptions } from './virtual.js';
export { createSteps, type Steps, type StepsOptions } from './steps.js';
export { Terminal, FRAME, encodeFrame, frameReader, hcFrames, terminalLook, type ByteChannel, type TerminalProps, type TerminalStream } from './terminal.js';
export { highlight, knownLanguage, type CodeToken, type TokenKind } from './highlight.js';
export { PHONE_BOUNDS, PHONE_QUERY, PHONE_SCALE, TOUCH_QUERY, forcePhone, keyboardInset, phone, sheetOr, touchScreen, trackViewport, watchPhone } from './phone.js';
export { EDGE_WIDTH, LOCK_DISTANCE, LONG_PRESS_MS, edgeFollow, edgeSwipe, lockDirection, longPress, rowSwipe, swipeBack, type EdgeSwipeOptions, type RowSwipe } from './gestures.js';
export { PART_NAME, PartRegistry, type LayerInfo, type PartImpl, type Rank } from './parts.js';
export { UiHandle, UiRoot, root, type HandleOptions } from './root.js';
export type * from './types.js';

/** A handle with the kit's components on it, so a module can write ui.Button as well as importing Button. */
export type Ui = UiHandle & typeof kit & typeof primitives & typeof controls & typeof overlays & typeof data & typeof text & typeof widgets & typeof forms & typeof navigation & typeof navParts & typeof tabs & typeof menus & typeof shell;

const KIT = Object.fromEntries([...Object.entries(kit), ...Object.entries(primitives), ...Object.entries(controls), ...Object.entries(overlays), ...Object.entries(data), ...Object.entries(text), ...Object.entries(widgets), ...Object.entries(forms), ...Object.entries(navigation), ...Object.entries(navParts), ...Object.entries(tabs), ...Object.entries(menus), ...Object.entries(shell)].filter(([k]) => /^[A-Z]/.test(k)));
const withKit = (h: UiHandle): Ui => Object.assign(h, KIT) as unknown as Ui;

const byHost = new WeakMap<ModuleHost, Ui>();

/** The facet name a module may name parts and contributions under: its facet, without a hub's peer prefix. */
export const namespaceOf = (facet: string): string => facet.replace(/^[^/]*\//, '');

/**
 * The UI handle for a module (docs/ui.md 1). Everything it registers is removed when the module is disposed. It
 * has shell rank when the schema's top-level `web.ui.shell` names the module (section 6).
 */
export function uiFor(host: ModuleHost): Ui {
  const known = byHost.get(host);
  if (known) return known;
  const shell = host.schema.annotations['web.ui.shell'];
  const id = host.module.id;
  const isShell = typeof shell === 'string' && (shell === id || shell === namespaceOf(id));
  const h = withKit(new UiHandle(root, { owner: id, namespace: namespaceOf(host.module.facet), shell: isShell }));
  host.onDispose(() => h.dispose());
  byHost.set(host, h);
  return h;
}

/** A handle with shell rank for the client's own code, such as the hub workspace or a desktop shell. */
export function shellUi(owner = 'shell'): Ui {
  return withKit(new UiHandle(root, { owner, shell: true }));
}

/** A reactive list keyed by `key`, for a table fed by a stream (docs/ui.md 3.1). */
export function keyedRows<R>(key: (row: R) => string, initial: readonly R[] = []) {
  const rows = cell<readonly R[]>(initial);
  return {
    rows: () => rows.get(),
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
