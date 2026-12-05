/// <reference lib="dom" />
// The navigation tree modules contribute, the location in it with its history, and what a shell draws from it.

import { useSyncExternalStore, type ComponentType } from 'react';
import { StoreHub, cell, once, type Cell } from './cell.js';
import {
  applyQuery,
  cleanQuery,
  flatten,
  folderCounts,
  groupItems,
  type CollectionForm,
  type Filter,
  type Grouping,
  type Item,
  type ItemGroup,
  type Query,
  type QueryShape,
  type SortKey,
} from './collection.js';
import type { Column, Placement } from './types.js';
import type { Widget } from './widget-model.js';
import { OK, fitsIn, refuse, type Verdict } from './placement.js';
import {
  byOrder,
  groupKey,
  placeKey,
  splitKey,
  withHidden,
  withMoved,
  withOrder,
  withOpens,
  withPinned,
  withShows,
  type NavCustom,
  type OpenMode,
} from './nav-custom.js';

export type { Filter, Grouping, Item, ItemGroup, Query, SortKey } from './collection.js';

export type Tone = 'neutral' | 'info' | 'ok' | 'warn' | 'danger';

export interface MenuItem {
  label: string;
  icon?: string;
  danger?: boolean;
  disabled?: boolean;
  /** Consecutive items with the same group sit together; a menu draws a line where the group changes. */
  group?: string;
  /** Among actions: one of the one or two done most, shown as a button where there is room. */
  primary?: boolean;
  /** Among actions: where it would like to go in a head (its order, which keeps the line, its end); the shell decides. */
  place?: Placement;
  /** A choice that holds now (the level picked, a view option on): a menu draws a check by it. */
  checked?: boolean;
  /** The keys that run it from anywhere ("mod+k"), drawn at the item's end. */
  shortcut?: string;
  /** A submenu: the item opens these rather than running. `submenu()` makes one. */
  items?: readonly MenuItem[];
  run: () => void;
}

/** A menu item that opens `items` as a submenu. */
export const submenu = (label: string, items: readonly MenuItem[], more: Omit<MenuItem, 'label' | 'items' | 'run'> = {}): MenuItem => ({ ...more, label, items, run: () => {} });

/** Points at a thing. `label` is for display only; identity is `kind`, `id` and `params`. */
export interface Ref {
  kind: string;
  id: string;
  label?: string;
  params?: Record<string, string>;
}

/**
 * One step of a location: a top-level node, a subject in it, or a thing opened from the collection
 * (or node) `node`. `page` is the child shown of a subject or thing, `q` the query of the collection shown.
 */
export interface Segment {
  node: string;
  ref?: Ref;
  page?: string;
  q?: Query;
}

export interface Location {
  stack: readonly Segment[];
}

/** A count above zero, or a state that marks something unusual. */
export type Badge = number | { tone: Tone; label: string };

/**
 * One badge for several places, as a group's icon shows them: a state that warns or fails wins, then the counts added
 * up, then any other state. Undefined when none has one.
 */
export function combineBadges(badges: readonly (Badge | undefined)[]): Badge | undefined {
  let count = 0;
  let worst: { tone: Tone; label: string } | undefined;
  let other: { tone: Tone; label: string } | undefined;
  for (const b of badges) {
    if (b === undefined) continue;
    if (typeof b === 'number') count += b;
    else if (b.tone === 'danger' || (b.tone === 'warn' && worst?.tone !== 'danger')) worst = b.tone === 'danger' && worst?.tone === 'danger' ? worst : b;
    else other ??= b;
  }
  return worst ?? (count > 0 ? count : other);
}

/**
 * What a node is to the scope it is in, so each layout places it without guessing from its kind or its group:
 * - `home`: the scope's landing page, what opening the scope shows first (an overview).
 * - `browse`: the scope's content, the lists and pages the person works in and moves through (sessions, files,
 *   agents, changes). A scope with any is a **workspace** (`nav.workspace()`).
 * - `operate`: running and watching what is in the scope (services, units, logs, jobs).
 * - `configure`: setting the scope up (its profile, access, settings).
 * Unset, a node in a workspace counts as `operate`. The `group` stays the heading it is listed under; the purpose is
 * what it is for, and both renderers keep drawing groups as they always did.
 */
export type Purpose = 'home' | 'browse' | 'operate' | 'configure';

/** The root slots: what the hub offers, and its own screens and what manages it. */
export type RootSlot = 'apps' | 'manage';
const ROOT_SLOTS = new Set<string>(['apps', 'manage']);

interface NodeBase {
  id: string;
  label: string;
  icon?: string;
  /** The node it is a child of, or a root slot. Default "apps". */
  in?: string;
  /** A ref kind: the node is a child of every thing of that kind, and gets it as `target`. */
  for?: string;
  /** A heading among its siblings: shorthand for a section of that label. */
  group?: string;
  /** What it is to its scope (see `Purpose`). */
  purpose?: Purpose;
  /** More words a search finds it by: the settings a page holds ("theme", "accent"). */
  keywords?: string[];
  order?: number;
  /** Listed only while true. */
  when?: () => boolean;
  badge?: () => Badge | undefined;
  /**
   * Where it opens in a shell with editor groups when picked from a side: in the tab shown (`tab`, the default, a
   * preview the next place replaces), in a tab of its own (`keep`), or `split`, a group of its own at that side's edge
   * of the editors, which the next such place from that side reuses. A person may pick another (`opensAs`).
   */
  opens?: OpenMode;
  /**
   * What the places a person may put it in accept it by: tags matched against a section's or subject's `accepts`.
   * Default: its kind.
   */
  fits?: readonly string[];
  /** It stays where its module put it: a person can't move or remove it. */
  fixed?: boolean;
  /** The ways of opening (`opens`) a person may pick from. Default: all three for a place that opens, none otherwise. */
  opensAs?: readonly OpenMode[];
}

export interface PageNode extends NodeBase {
  kind: 'page';
  /** A page `for` a kind is drawn with its thing as `target`. */
  render: ComponentType<{ target?: Ref }> | ComponentType<{ target: Ref }>;
  /** One big surface (a desktop, a terminal) that takes the whole stage. */
  fill?: boolean;
  /** Panels whose content the page already is. */
  covers?: string[];
  /** What can be done here; the shell draws them. A page `for` a kind gets its thing. */
  actions?: (target?: Ref) => MenuItem[];
  /** Drawn while the page is shown, with its thing when it is `for` a kind: the dialogs its actions open. */
  layer?: ComponentType<{ target?: Ref }>;
}

export interface SectionNode extends NodeBase {
  kind: 'section';
  fold?: 'never' | 'open' | 'closed';
  /** What a person may put in it, by the tags nodes `fits`. Default: whatever is of its level. */
  accepts?: readonly string[];
}

export interface SubjectNode extends NodeBase {
  kind: 'subject';
  /** What a person may put among its children, by the tags nodes `fits`. Default: whatever is of its level. */
  accepts?: readonly string[];
  actions?: (target?: Ref) => MenuItem[];
  layer?: ComponentType<{ target?: Ref }>;
}

/** An action on the items selected. */
export interface BulkAction extends Omit<MenuItem, 'run'> {
  run: (items: Item[]) => void;
}

export interface CollectionOps {
  /** Makes a new item; a collection `for` a kind gets its thing. */
  create?: (target?: Ref) => void;
  rename?: (item: Item, label: string) => void | Promise<void>;
  /** Removes; with `restore` the kit offers Undo instead of asking first. */
  remove?: (items: Item[]) => void | Promise<void>;
  restore?: (items: Item[]) => void | Promise<void>;
  archive?: (items: Item[], on: boolean) => void | Promise<void>;
  pin?: (item: Item, on: boolean) => void | Promise<void>;
  reorder?: (ids: string[]) => void;
  /**
   * Moves an item while the collection is arranged: into a group (a board's column) and between two of its items.
   * The collection draws the new order once its items have it.
   */
  move?: (item: Item, to: ItemMove) => void | Promise<void>;
  /** Whether an item may go there: false, or why not, refuses it. */
  canMove?: (item: Item, to: ItemMove) => boolean | string;
}

/** Where an item moved in a collection goes: the group (by the grouping shown) and its new neighbours there. */
export interface ItemMove {
  /** The grouping's id and the group's value, when the collection is grouped. */
  grouping?: string;
  group?: string;
  after?: string;
  before?: string;
}

export interface CollectionNode extends NodeBase, QueryShape {
  kind: 'collection';
  /** What one item is called: "machine" reads "New machine", "Switch machine". */
  noun: string;
  show: 'inline' | 'own';
  /** The forms (`show`) a person may switch it between. Default both, and none for a tool (`beside`). */
  shows?: readonly ('inline' | 'own')[];
  /** Tracked. With `remote`, already filtered and sorted for `q`. */
  items: (q: Query, target?: Ref) => Item[];
  remote?: boolean;
  search?: true | { placeholder?: string };
  layout?: 'list' | 'table' | 'tiles' | 'board';
  /** The forms a person may switch it between where it has the stage, such as a list and a board. */
  forms?: readonly ('list' | 'table' | 'tiles' | 'board')[];
  /**
   * The table's columns: fixed, or chosen each time it draws for who is looking (an administrator's extra columns,
   * say), from what the module has loaded; `refresh()` draws it again. Default: the name, what it is, its short fact.
   */
  columns?: Column<Item>[] | ((target?: Ref) => Column<Item>[]);
  /** What can be done with the collection; one `for` a kind gets its thing. */
  actions?: (target?: Ref) => MenuItem[];
  bulk?: () => BulkAction[];
  groupActions?: (g: ItemGroup) => MenuItem[];
  ops?: CollectionOps;
  /** Inline: how many items show before "Show N more". Default 8. */
  limit?: number;
  /**
   * The panel its items open in, beside the place, with the item's `ref` as the panel's target: a host's units open in
   * the unit panel. Such a collection is a tool of its scope rather than a place in it: the workbench lists it in the
   * right side bar of the scope, where its items open.
   */
  beside?: string;
  /** Drawn as the collection's page in place of the default body. */
  page?: ComponentType<{ collection: CollectionState; target?: Ref }>;
  /** Drawn while the collection is shown, with its thing when it is `for` a kind: loading, polling, its dialogs. */
  layer?: ComponentType<{ target?: Ref }>;
  /** Whether it is still loading its items, for the empty and loading states; one `for` a kind gets its thing. */
  loading?: (target?: Ref) => boolean;
  /** Why its items could not be loaded, drawn in place of them; one `for` a kind gets its thing. */
  error?: (target?: Ref) => CollectionError | undefined;
  /**
   * What it says while it has no items and nothing narrows it, in place of "No <noun>s yet": a host with no Docker
   * has no services, and says so. Its New action is offered under it only while the collection has one.
   */
  empty?: (target?: Ref) => { title: string; icon?: string } | undefined;
}

/** Why a collection could not load its items: a title, one line of what failed, and how to try again. */
export interface CollectionError {
  title: string;
  detail?: string;
  retry?: () => void;
}

export interface SetNode extends NodeBase {
  kind: 'set';
  items: (target?: Ref) => Item[];
  active: (target?: Ref) => string | undefined;
  open: (item: Item) => void;
  ops?: { close?: (item: Item) => void; reorder?: (ids: string[]) => void };
}

export type NavNode = PageNode | SectionNode | SubjectNode | CollectionNode | SetNode;
/** A page of every thing of a kind, drawn with the thing as `target`. */
export type ForPage = Omit<PageNode, 'for' | 'in' | 'render'> & { for: string; render: ComponentType<{ target: Ref }> };
/** A page in the tree, with no thing of its own. */
export type TreePage = Omit<PageNode, 'for' | 'render'> & { for?: undefined; render: ComponentType<{ target?: Ref }> };
type Destination = PageNode | SubjectNode | CollectionNode;

export interface Panel {
  id: string;
  label: string;
  icon?: string;
  side?: 'right' | 'bottom';
  /** `target` is the ref the panel has drilled to, if any. */
  render: ComponentType<{ target?: Ref }>;
}

export interface Command {
  id: string;
  label: string;
  icon?: string;
  group?: string;
  shortcut?: string;
  run: () => void;
  when?: () => boolean;
}

export interface StatusItem {
  id: string;
  /** What the item is called where a failure names it. Default: its id. */
  label?: string;
  align?: 'start' | 'end';
  order?: number;
  render: ComponentType;
}

export type { Widget, WidgetForm } from './widget-model.js';

export interface OpenOptions {
  page?: string;
  /** The collection or node it is opened from. Default: what is shown. */
  from?: string;
  as?: 'push' | 'replace' | 'side';
}

/** What a list or table remembers per view: its sort and the widths the person dragged its columns to. */
export interface ListPrefs {
  sort?: { key: string; dir: 'asc' | 'desc' } | null;
  widths?: Record<string, number>;
}

interface Owned {
  id: string;
  order?: number;
  label?: string;
}

/** A reactive set of contributions with unique ids, listed by order and then label. */
export class Registry<T extends Owned> {
  private readonly hub = new StoreHub();
  private readonly items: Cell<readonly T[]>;

  subscribe = this.hub.subscribe;
  version = this.hub.version;

  constructor(
    private readonly what: string,
    onChange?: () => void,
  ) {
    this.items = cell<readonly T[]>([], () => {
      this.hub.notify();
      onChange?.();
    });
  }

  add(item: T): () => void {
    if (this.items.peek().some((x) => x.id === item.id)) throw new Error(`${this.what} "${item.id}" is already registered`);
    const sorted = [...this.items.peek(), item].sort(
      (a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.label ?? a.id).localeCompare(b.label ?? b.id),
    );
    this.items.set(sorted);
    return once(() => this.items.set(this.items.peek().filter((x) => x !== item)));
  }

  list(): readonly T[] {
    return this.items.get();
  }

  get(id: string): T | undefined {
    return this.items.get().find((x) => x.id === id);
  }
}

/**
 * How things of a kind are named from their ref alone, for a tab or a title opened from a link that knows only an id
 * (a notification, a pasted address). `name` reads whatever the module has loaded, so it answers undefined while it
 * has nothing; the module calls `nav.refresh()` when that changes, and the places showing the name take it. Without a
 * name the shell shows the ref's own label, then `noun`, then the id.
 */
export interface RefLabel {
  /** Unique, like any contribution's: namespaced by the module. */
  id: string;
  /** The kind of ref it names. Where several name one kind, the first with an answer wins. */
  for: string;
  /** What to call the thing while its name is not known: "Conversation", "Host". */
  noun?: string;
  name?: (ref: Ref) => string | undefined;
  order?: number;
}

export class Contributions {
  private readonly hub = new StoreHub();
  readonly nodes = new Registry<NavNode>('node', this.hub.notify);
  readonly panels = new Registry<Panel>('panel', this.hub.notify);
  readonly commands = new Registry<Command>('command', this.hub.notify);
  readonly status = new Registry<StatusItem>('status item', this.hub.notify);
  readonly widgets = new Registry<Widget>('widget', this.hub.notify);
  readonly refLabels = new Registry<RefLabel>('ref label', this.hub.notify);

  subscribe = this.hub.subscribe;
  version = this.hub.version;
}

// ---------- what a shell draws ----------

/**
 * Where an entry sits in the person's arrangement: the container it is listed in (`root`, `pinned`, a slot, a node's
 * id, `kind:<kind>`, or `<container>#<group>`) and its key there, which customising acts on.
 */
export interface EntrySlot {
  in: string;
  key: string;
}

interface EntryBase {
  id: string;
  label: string;
  icon?: string;
  badge?: Badge;
  /** It is what is shown. */
  current: boolean;
  /** What is shown lies under it. */
  within: boolean;
  /** Its ⌘ number on the level, 1 to 9. */
  key?: number;
  open: () => void;
  menu?: MenuItem[];
  purpose?: Purpose;
  /** More words a search finds it by (the node's `keywords`). */
  keywords?: string[];
  slot?: EntrySlot;
}

export interface PageEntry extends EntryBase {
  kind: 'page' | 'subject';
  /** Opening it goes into a level of its own (a subject with several pages). */
  drills?: boolean;
  /** A subject's own entries, marked where the location is: a side bar folds them out under its row, as a tree. */
  inner?: () => Entry[];
  /** A page that is one big surface (a desktop, a terminal). */
  fill?: boolean;
}

export interface SectionEntry {
  kind: 'section';
  id: string;
  label?: string;
  icon?: string;
  fold: 'never' | 'open' | 'closed';
  /** It holds the entry shown, so it does not fold. */
  current: boolean;
  entries: Entry[];
  slot?: EntrySlot;
}

export interface CollectionEntry extends EntryBase {
  kind: 'collection';
  show: 'inline' | 'own';
  state: CollectionState;
}

export interface SetEntry {
  kind: 'set';
  id: string;
  label: string;
  icon?: string;
  items: Item[];
  active?: string;
  open: (item: Item) => void;
  close?: (item: Item) => void;
  reorder?: (ids: string[]) => void;
  purpose?: Purpose;
  slot?: EntrySlot;
}

export type Entry = PageEntry | SectionEntry | CollectionEntry | SetEntry;

/** One entry of a level as a person arranges it, removed ones too. */
export interface ArrangedEntry {
  kind: 'entry';
  /** The node's id. */
  key: string;
  label: string;
  icon?: string;
  hidden: boolean;
  pinned: boolean;
  /** A node of the tree that can have a shortcut at the top. */
  pinnable: boolean;
  /** The app's own place (Home, Settings): it stays where it is. */
  fixed: boolean;
  /** The section it is in now, by key. */
  in: string;
}

/** A section of a level as a person arranges it: a module's, or one of the person's (`mine`). */
export interface ArrangedSection {
  kind: 'section';
  key: string;
  label: string;
  mine: boolean;
  hidden: boolean;
  /** A section the root always has (the hub's and the apps'), which can't be hidden. */
  fixed: boolean;
  items: ArrangedItem[];
}

export type ArrangedItem = ArrangedEntry | ArrangedSection;

/** A level as a person arranges it: its items in order with their sections, where entries can go, and the pins. */
export interface Arrangement {
  /** `root`, a subject's id, or `kind:<kind>`. */
  level: string;
  /** The container its top items are ordered in. */
  container: string;
  items: ArrangedItem[];
  /** The sections an entry can be moved to, by key, with their names. */
  targets: { key: string; label: string }[];
  /** The shortcuts at the top of the root, in order (the root's arrangement only). */
  pinned: ArrangedEntry[];
}

/**
 * The entries a search keeps: those whose label or keywords hold every word typed, and the sections that hold any (all
 * of a section whose name matches), opened. An empty search keeps them all.
 */
export function matchEntries(entries: readonly Entry[], query: string): Entry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...entries];
  const hits = (e: Entry) => {
    const text = [e.label ?? '', ...('keywords' in e ? (e.keywords ?? []) : [])].join(' ').toLowerCase();
    return words.every((w) => text.includes(w));
  };
  const out: Entry[] = [];
  for (const e of entries) {
    if (e.kind !== 'section') {
      if (hits(e)) out.push(e);
      continue;
    }
    const inner = hits(e) ? e.entries : matchEntries(e.entries, query);
    if (inner.length) out.push({ ...e, fold: e.fold === 'never' ? 'never' : 'open', entries: inner });
  }
  return out;
}

/** What the navigation shows: the root, or the deepest subject on the stack. */
export interface Level {
  /** Changes with the level: what folds and scroll are kept by. */
  key: string;
  /** The segment it belongs to; -1 for the root. */
  depth: number;
  title?: string;
  icon?: string;
  up?: { label: string; go: () => void };
  switcher?: { noun: string; collection: CollectionState };
  entries: Entry[];
  /** The container its entries are arranged in: `root`, a subject's id, or `kind:<kind>`. */
  container?: string;
}

/**
 * The workspace the location is in: the innermost subject or thing on the stack with a child whose purpose is
 * `browse`. Its level stays what the scope's own navigation lists while the location goes deeper into it (a service
 * of a host), and `key` names it, for what a layout keeps per scope (its tabs).
 */
export interface Workspace {
  key: string;
  depth: number;
  title: string;
  icon?: string;
  /** The thing the workspace is, which its pages and collections get as `target`; unset for a subject. */
  ref?: Ref;
  level: Level;
}

/** One step of the trail. */
export interface Crumb {
  depth: number;
  label: string;
  icon?: string;
  current: boolean;
  go?: () => void;
  noun?: string;
  /** The collection it came from, for its switcher. */
  siblings?: CollectionState;
}

/** A location in the history, for a back or forward menu. */
export interface Stop {
  index: number;
  label: string;
  icon?: string;
  go: () => void;
}

/** The title a shell shows: the page, and what it is a page of. */
export interface Here {
  title: string;
  sub?: string;
  icon?: string;
}

/** What to draw for the current location. `key` changes when the content must be drawn anew. */
export type Shown =
  | { kind: 'page'; node: PageNode; target?: Ref; key: string }
  | { kind: 'collection'; node: CollectionNode; state: CollectionState; target?: Ref; key: string }
  | { kind: 'empty'; key: string };

/** A collection's live state, read by the navigation parts and a collection's page. */
export interface CollectionState {
  readonly id: string;
  readonly key: string;
  readonly target?: Ref;
  node(): CollectionNode;
  query(): Query;
  setQuery(patch: Partial<Query>): void;
  /** Every item, before the query. */
  all(): Item[];
  /** The items the query shows, in order. */
  items(): Item[];
  /** The groups of the grouping chosen; a board takes the first grouping when none is. */
  groups(form?: CollectionForm): ItemGroup[] | undefined;
  /** Whether a person is arranging it: its items move with a drag or the keys (`ops.move`). */
  arranging(): boolean;
  setArranging(on: boolean): void;
  /** Moves an item, through `ops.move`, when the collection has one. */
  move?: (item: Item, to: ItemMove) => void;
  canMove?: (item: Item, to: ItemMove) => boolean | string;
  counts(): Record<string, number>;
  total(): number;
  loading(): boolean;
  error(): CollectionError | undefined;
  selected(): readonly string[];
  select(ids: readonly string[]): void;
  /**
   * Redraws what draws it: a module calls it when the stores its `items`, `loading` or `error` read changed. When a
   * thing's name changed, `nav.refresh()` too, so the trail, the title and tabs take it.
   */
  refresh(): void;
  /** The item shown, if any: in the side, or on the stack under the collection. */
  current(): string | undefined;
  /** `as: 'side'` shows the item beside the collection instead of in its place. */
  open(item: Item, opts?: { as?: 'side' }): void;
  /** Whether opening the item goes somewhere: a thing with a page, or an `open` of its own. */
  leads(item: Item): boolean;
  itemMenu(item: Item): MenuItem[];
  actions(): MenuItem[];
  bulk(): MenuItem[];
  groupMenu(g: ItemGroup): MenuItem[];
  renaming(): string | undefined;
  startRename(id: string): void;
  commitRename(item: Item, label: string): void;
  cancelRename(): void;
  reorder?: (ids: string[]) => void;
  subscribe(listener: () => void): () => void;
  version(): number;
}

/** What the kit asks the person through, set by the root. */
export interface NavAsk {
  toast: (o: { title: string; action?: { label: string; run: () => void } }) => void;
  confirm: (o: { title: string; body?: string; confirm?: string; danger?: boolean }) => Promise<boolean>;
}

/** Where a Nav keeps list prefs and queries. A shell passes localStorage; tests and the playground pass nothing. */
export interface NavStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export const sameRef = (a: Ref | undefined, b: Ref | undefined): boolean =>
  a === b ||
  (!!a && !!b && a.kind === b.kind && a.id === b.id && JSON.stringify(a.params ?? {}) === JSON.stringify(b.params ?? {}));

export const refKey = (r: Ref | undefined) => (r ? `${r.kind}:${r.id}:${JSON.stringify(r.params ?? {})}` : '');
const sameSeg = (a: Segment, b: Segment): boolean => a.node === b.node && sameRef(a.ref, b.ref);

/** How many leading segments two stacks share, by node and ref (not page or query). */
function commonPrefix(a: readonly Segment[], b: readonly Segment[]): number {
  let n = 0;
  while (n < a.length && n < b.length && sameSeg(a[n]!, b[n]!)) n++;
  return n;
}

const samePath = (a: readonly Segment[], b: readonly Segment[]): boolean => a.length === b.length && commonPrefix(a, b) === a.length;
const sameShow = (a: Segment, b: Segment) => a.page === b.page && JSON.stringify(a.q ?? {}) === JSON.stringify(b.q ?? {});
/** A child of a container as laid out: a node, or a group of them. */
type Laid = { kind: 'node'; key: string; node: NavNode } | LaidGroup;
interface LaidGroup {
  kind: 'group';
  /** `<container>#<group>`. */
  key: string;
  /** `group:<label>` for a module's group, `mine:<n>` for the person's. */
  id: string;
  label: string;
  mine: boolean;
  nodes: NavNode[];
}

const isDestination = (n: NavNode): n is Destination => n.kind === 'page' || n.kind === 'subject' || n.kind === 'collection';

/** Navigation state, shared by every module and the shell. */
export class Nav {
  private readonly hub = new StoreHub();
  private readonly history = cell<{ entries: readonly Location[]; index: number }>({ entries: [], index: -1 }, this.hub.notify);
  private readonly sideSeg = cell<Segment | undefined>(undefined, this.hub.notify);
  private readonly panelId = cell<string | undefined>(undefined, this.hub.notify);
  private readonly panelRefs = cell<readonly Ref[]>([], this.hub.notify);
  private readonly lists = cell<Readonly<Record<string, ListPrefs>>>({}, this.hub.notify);
  private readonly queries = cell<Readonly<Record<string, Query>>>({}, this.hub.notify);
  private readonly customCell = cell<NavCustom>({}, this.hub.notify);
  private readonly editing = cell(false, this.hub.notify);
  private readonly states = new Map<string, CollectionState>();
  private ask?: NavAsk;

  subscribe = this.hub.subscribe;
  version = this.hub.version;

  constructor(
    private readonly c: Contributions,
    private readonly store?: NavStore,
  ) {
    this.c.subscribe(this.hub.notify);
  }

  /**
   * Redraws whatever reads the navigation, without moving. A module calls it when its own state changes what a
   * node's `actions`, `badge` or `when` give (a job that finished has no Cancel), or the name of a thing it lists (a
   * page given a title), since the shell reads those only when it redraws.
   */
  refresh(): void {
    this.hub.notify();
  }

  /** Lets collections ask for confirmation and show Undo (the root sets it). */
  setAsk(ask: NavAsk): void {
    this.ask = ask;
  }

  // ---------- the person's arrangement ----------

  /** The person's arrangement of the navigation (see `NavCustom`), tracked. */
  custom(): NavCustom {
    return this.customCell.get();
  }

  /** Replaces the arrangement; the shell keeps it (`keepCustom`). */
  setCustom(c: NavCustom): void {
    this.customCell.set(c);
  }

  /** Changes the arrangement. */
  updateCustom(fn: (c: NavCustom) => NavCustom): void {
    this.customCell.set(fn(this.customCell.peek()));
  }

  /** Calls back when the arrangement changes; gives the disposer. */
  onCustom(listener: () => void): () => void {
    return this.customCell.subscribe(listener);
  }

  // ---------- the tree ----------

  /** A node as it is drawn: as its module contributed it, with how the person has it open and show. */
  node(id: string): NavNode | undefined {
    return this.nodeAt(id);
  }

  private readonly effective = new WeakMap<NavNode, { c: NavCustom; n: NavNode }>();

  /** A node with the person's choices of how it opens and shows over the module's, kept per arrangement. */
  private personal(raw: NavNode): NavNode {
    const c = this.customCell.get();
    const opens = c.opens?.[raw.id];
    const show = c.shows?.[raw.id];
    if (!opens && !show) return raw;
    const known = this.effective.get(raw);
    if (known?.c === c) return known.n;
    let n: NavNode = raw;
    if (opens && this.modesOf(raw).includes(opens)) n = { ...n, opens };
    if (show && n.kind === 'collection' && this.showsOf(n).includes(show)) n = { ...n, show };
    this.effective.set(raw, { c, n });
    return n;
  }

  private nodeAt(id: string): NavNode | undefined {
    const n = this.c.nodes.get(id);
    return n && this.personal(n);
  }

  private nodeList(): NavNode[] {
    return this.c.nodes.list().map((n) => this.personal(n));
  }

  /** The ways a node may open: the ones it allows of a place's three; none for what doesn't open as a place. */
  private modesOf(n: NavNode): readonly OpenMode[] {
    const place = n.kind === 'page' || n.kind === 'subject' || (n.kind === 'collection' && !n.beside && (this.customCell.get().shows?.[n.id] ?? n.show) === 'own');
    return place ? (n.opensAs ?? ['tab', 'keep', 'split']) : [];
  }

  /** The forms a collection may take in the navigation. */
  private showsOf(n: CollectionNode): readonly ('inline' | 'own')[] {
    return n.beside ? [] : (n.shows ?? ['inline', 'own']);
  }

  /** How a node opens now (see `OpenMode`), and the ways a person may pick from. */
  opening(id: string): { mode: OpenMode; modes: readonly OpenMode[] } | undefined {
    const raw = this.c.nodes.get(id);
    const n = this.nodeAt(id);
    if (!raw || !n) return undefined;
    const modes = this.modesOf(raw);
    return modes.length ? { mode: n.opens ?? 'tab', modes } : undefined;
  }

  /** Sets how a node opens; its module's way when it is the same. */
  setOpening(id: string, mode: OpenMode): void {
    const raw = this.c.nodes.get(id);
    if (!raw || !this.modesOf(raw).includes(mode)) return;
    this.updateCustom((c) => withOpens(c, id, mode === (raw.opens ?? 'tab') ? undefined : mode));
  }

  /** How a collection shows in the navigation now, and the forms a person may switch it between. */
  showing(id: string): { show: 'inline' | 'own'; shows: readonly ('inline' | 'own')[] } | undefined {
    const raw = this.c.nodes.get(id);
    const n = this.nodeAt(id);
    if (raw?.kind !== 'collection' || n?.kind !== 'collection') return undefined;
    const shows = this.showsOf(raw);
    return shows.length > 1 ? { show: n.show, shows } : undefined;
  }

  setShowing(id: string, show: 'inline' | 'own'): void {
    const raw = this.c.nodes.get(id);
    if (raw?.kind !== 'collection' || !this.showsOf(raw).includes(show)) return;
    this.updateCustom((c) => withShows(c, id, show === raw.show ? undefined : show));
  }

  /** The slot a node is in: its `in`, else "apps"; "manage" when its parent is not there. */
  private parentId(n: NavNode): string | undefined {
    if (n.for) return undefined;
    const p = n.in ?? 'apps';
    if (ROOT_SLOTS.has(p) || this.nodeAt(p)) return p;
    return 'manage';
  }

  /** The container its module lists a node in: its parent, or `kind:<kind>` for a node of every thing of a kind. */
  private homeOf(n: NavNode): string {
    return n.for ? `kind:${n.for}` : this.parentId(n)!;
  }

  /**
   * The level a container belongs to: `root` for the root's slots and the sections in them, a subject's id for it and
   * its sections, `kind:<kind>` for the pages of a kind.
   */
  levelOfSlot(container: string): string {
    let p = splitKey(container).container;
    for (let guard = 0; guard < 32; guard++) {
      if (ROOT_SLOTS.has(p) || p === 'root' || p === 'pinned') return 'root';
      if (p.startsWith('kind:')) return p;
      const n = this.nodeAt(p);
      if (!n || n.kind !== 'section') return p;
      if (n.for) return `kind:${n.for}`;
      p = this.parentId(n)!;
    }
    return p;
  }

  /** Whether a node is one of the app's own places, which stay where they are (see `fixed`). */
  isFixed(id: string): boolean {
    const n = this.nodeAt(id);
    return !!n && this.fixed(n);
  }

  /** The app's own places at the root (Home, Settings): every layout counts on where they are. */
  private fixed(n: NavNode): boolean {
    if (n.fixed) return true;
    return !n.for && (n.purpose === 'home' || n.purpose === 'configure') && this.levelOfSlot(this.homeOf(n)) === 'root';
  }

  /** Whether a container (and group) can hold a node moved from `home`: one of the same level that is there. */
  private canHold(container: string, group: string | undefined, home: string): boolean {
    if (this.levelOfSlot(container) !== this.levelOfSlot(home)) return false;
    if (!ROOT_SLOTS.has(container) && !container.startsWith('kind:')) {
      const n = this.nodeAt(container);
      if (!n || (n.kind !== 'section' && n.kind !== 'subject')) return false;
    }
    if (group?.startsWith('mine:')) return !!this.customCell.get().groups?.[groupKey(container, group)];
    return group === undefined || group.startsWith('group:');
  }

  /** Whether a container's own rule (a section's or subject's `accepts`) takes a node. */
  private takes(container: string, n: NavNode): boolean {
    const holder = this.c.nodes.get(container);
    const accepts = holder && (holder.kind === 'section' || holder.kind === 'subject') ? holder.accepts : undefined;
    return fitsIn(n.fits ?? [n.kind], accepts);
  }

  /** Where a node is listed: where its module put it, or where the person moved it to within its level. */
  private placeOf(n: NavNode): { container: string; group?: string } {
    const home = this.homeOf(n);
    const own = { container: home, ...(n.group ? { group: `group:${n.group}` } : {}) };
    const to = n.kind === 'section' || this.fixed(n) ? undefined : this.customCell.get().moved?.[n.id];
    if (to === undefined) return own;
    const { container, group } = splitKey(to);
    return this.canHold(container, group, home) && this.takes(container, n) ? { container, ...(group ? { group } : {}) } : own;
  }

  private visible(n: NavNode): boolean {
    return !n.when || n.when();
  }

  /** The nodes in a slot or node, in order. */
  childrenOf(slot: string): NavNode[] {
    return this.nodeList().filter((n) => !n.for && this.placeOf(n).container === slot && this.visible(n));
  }

  /** The nodes of every thing of a kind, in order. */
  kindChildren(kind: string): NavNode[] {
    return this.nodeList().filter((n) => n.for === kind && !n.in && this.visible(n));
  }

  /** The children of a container: a slot's or node's, or a kind's. */
  private childrenFor(container: string): NavNode[] {
    return container.startsWith('kind:') ? this.kindChildren(container.slice(5)) : this.childrenOf(container);
  }

  /**
   * Some children of a container laid out as the person arranged them: each in order, and the members of a group
   * together in a group of their own where the first of them comes (the person's empty groups too).
   */
  private layout(container: string, children: readonly NavNode[]): Laid[] {
    const custom = this.customCell.get();
    const out: Laid[] = [];
    const groups = new Map<string, LaidGroup>();
    const groupOf = (g: string): LaidGroup => {
      const key = groupKey(container, g);
      let s = groups.get(key);
      if (!s) {
        const mine = g.startsWith('mine:');
        s = { kind: 'group', key, id: g, label: mine ? (custom.groups?.[key]?.label ?? g) : g.slice('group:'.length), mine, nodes: [] };
        groups.set(key, s);
        out.push(s);
      }
      return s;
    };
    for (const n of children) {
      const g = this.placeOf(n).group;
      if (g) groupOf(g).nodes.push(n);
      else out.push({ kind: 'node', key: n.id, node: n });
    }
    // The person's groups stay while they are empty, so something can be moved into them.
    for (const key of Object.keys(custom.groups ?? {})) {
      const { container: c, group } = splitKey(key);
      if (c === container && group) groupOf(group);
    }
    for (const g of groups.values()) g.nodes = byOrder(g.nodes, (n) => n.id, custom.order?.[g.key]);
    return byOrder(out, (x) => x.key, custom.order?.[container]);
  }

  /**
   * The destinations of a container's children, sections flattened, in the order they are listed. With `shown`, only
   * those the person has not hidden.
   */
  private destinations(container: string, children: readonly NavNode[], shown = false): Destination[] {
    const hidden = shown ? new Set(this.customCell.get().hidden ?? []) : undefined;
    const out: Destination[] = [];
    const seen = new Set<string>();
    const visit = (n: NavNode) => {
      if (seen.has(n.id) || hidden?.has(n.id)) return;
      seen.add(n.id);
      if (n.kind === 'section') walk(n.id, this.childrenOf(n.id));
      else if (isDestination(n)) out.push(n);
    };
    const walk = (c: string, list: readonly NavNode[]) => {
      for (const x of this.layout(c, list)) {
        if (x.kind === 'node') visit(x.node);
        else if (!hidden?.has(x.key)) x.nodes.forEach(visit);
      }
    };
    walk(container, children);
    return out;
  }

  /** The container a subject or thing segment's children are listed in. */
  private segContainer(seg: Segment): string {
    return seg.ref ? `kind:${seg.ref.kind}` : seg.node;
  }

  private segChildren(seg: Segment): NavNode[] {
    if (seg.ref) return this.kindChildren(seg.ref.kind);
    const n = this.nodeAt(seg.node);
    return n?.kind === 'subject' ? this.childrenOf(n.id) : [];
  }

  private segDestinations(seg: Segment, shown = false): Destination[] {
    return this.destinations(this.segContainer(seg), this.segChildren(seg), shown);
  }

  /**
   * The child a subject or thing segment shows: the one it names, else the first page, subject or own collection the
   * person has not hidden. A hidden one is still shown when named, so a link to it works.
   */
  private selectedOf(seg: Segment): Destination | undefined {
    const all = this.segDestinations(seg);
    const named = all.find((d) => d.id === seg.page);
    if (named) return named;
    const dest = this.segDestinations(seg, true);
    const first = (list: Destination[]) => list.find((d) => d.kind !== 'collection' || d.show === 'own') ?? list[0];
    return first(dest) ?? first(all);
  }

  /** Whether a segment is a level of its own: a subject or a thing with more than one child. */
  private isLevel(seg: Segment): boolean {
    if (!seg.ref && this.nodeAt(seg.node)?.kind !== 'subject') return false;
    const children = this.segChildren(seg);
    return this.segDestinations(seg).length + children.filter((n) => n.kind === 'set').length > 1;
  }

  private levelIndex(stack: readonly Segment[]): number {
    for (let i = stack.length - 1; i >= 0; i--) if (this.isLevel(stack[i]!)) return i;
    return -1;
  }

  /** The segments that lead to a node of the tree: its subjects, then itself. Undefined for a node `for` a kind. */
  pathTo(id: string): Segment[] | undefined {
    const n = this.nodeAt(id);
    if (!n || n.for) return undefined;
    const chain: NavNode[] = [n];
    let cur: NavNode | undefined = n;
    for (let guard = 0; cur && guard < 32; guard++) {
      const p = this.parentId(cur);
      if (!p || ROOT_SLOTS.has(p)) break;
      cur = this.nodeAt(p);
      if (cur) chain.unshift(cur);
    }
    const path = chain.filter((x) => x.kind !== 'section');
    const out: Segment[] = [];
    for (let i = 0; i < path.length; i++) {
      const x = path[i]!;
      const next = path[i + 1];
      if (x.kind === 'subject') out.push(next ? { node: x.id, page: next.id } : { node: x.id });
      else if (i === 0 || !out.length) out.push({ node: x.id });
    }
    return out;
  }

  // ---------- reading the location ----------

  location(): Location {
    const h = this.history.get();
    return h.entries[h.index] ?? { stack: [] };
  }

  current(): Segment | undefined {
    const s = this.location().stack;
    return s[s.length - 1];
  }

  /** The segments before the current one. */
  scope(): readonly Segment[] {
    return this.location().stack.slice(0, -1);
  }

  side(): Segment | undefined {
    return this.sideSeg.get();
  }

  panel(): string | undefined {
    return this.panelId.get();
  }

  canBack(): boolean {
    return this.history.get().index > 0;
  }

  canForward(): boolean {
    const h = this.history.get();
    return h.index < h.entries.length - 1;
  }

  /** The collection or page a segment with no ref of its own shows, and its target. */
  private targetOf(stack: readonly Segment[], i: number): Ref | undefined {
    const n = this.nodeAt(stack[i]!.node);
    if (!n?.for) return undefined;
    for (let j = i - 1; j >= 0; j--) if (stack[j]!.ref?.kind === n.for) return stack[j]!.ref;
    return undefined;
  }

  /** What a segment shows. */
  shownAt(stack: readonly Segment[], i: number): Shown {
    const seg = stack[i];
    if (!seg) return { kind: 'empty', key: 'empty' };
    const as = (n: Destination | undefined, target: Ref | undefined, depth = 0): Shown => {
      if (!n) return { kind: 'empty', key: `empty:${refKey(target)}` };
      const key = `${n.id}\u0000${refKey(target)}`;
      if (n.kind === 'page') return { kind: 'page', node: n, target, key };
      if (n.kind === 'collection') return { kind: 'collection', node: n, state: this.collection(n.id, target)!, target, key };
      if (depth > 8) return { kind: 'empty', key };
      return as(this.selectedOf({ node: n.id }), target, depth + 1);
    };
    if (seg.ref) return as(this.selectedOf(seg), seg.ref);
    const n = this.nodeAt(seg.node);
    if (!n || !isDestination(n)) return { kind: 'empty', key: `empty:${seg.node}` };
    if (n.kind === 'subject') return as(this.selectedOf(seg), undefined);
    return as(n, this.targetOf(stack, i));
  }

  /** What to draw now: the page with its target, or the collection. */
  shown(): Shown {
    const stack = this.location().stack;
    return this.shownAt(stack, stack.length - 1);
  }

  /** The id of what a stack shows: a page or a collection. */
  private shownId(stack: readonly Segment[]): string | undefined {
    const s = this.shownAt(stack, stack.length - 1);
    return s.kind === 'empty' ? undefined : s.node.id;
  }

  /** The layers of everything on the path (the location's, or another stack's): the subjects' and the page's or collection's. */
  layers(stack: readonly Segment[] = this.location().stack): { id: string; layer: ComponentType<{ target?: Ref }>; target?: Ref }[] {
    const out: { id: string; layer: ComponentType<{ target?: Ref }>; target?: Ref }[] = [];
    stack.forEach((seg, i) => {
      const n = seg.ref ? undefined : this.nodeAt(seg.node);
      if (n && n.kind === 'subject' && n.layer) out.push({ id: n.id, layer: n.layer, target: this.targetOf(stack, i) });
    });
    const s = this.shownAt(stack, stack.length - 1);
    if (s.kind !== 'empty' && s.node.layer && !out.some((x) => x.id === s.node.id)) out.push({ id: s.node.id, layer: s.node.layer, target: s.target });
    return out;
  }

  /** What can be done at what is shown: a page's actions, or a collection's. */
  actions(): MenuItem[] {
    const s = this.shown();
    if (s.kind === 'page') return s.node.actions?.(s.target) ?? [];
    if (s.kind === 'collection') return s.state.actions();
    return [];
  }

  // ---------- moves ----------

  /** Starts a new location at a node of the tree: its subjects, then itself. */
  go(id: string): void {
    const path = this.pathTo(id);
    if (path) this.move({ stack: path });
  }

  /** Goes home: no location, where a shell shows the root. */
  home(): void {
    this.move({ stack: [] });
  }

  /**
   * Opens a thing. It goes under what it was opened from (default: what is shown); a ref of a kind already on the
   * stack takes that segment's spot (a sibling). `replace` swaps the current segment, `push` goes under it.
   */
  open(ref: Ref, opts: OpenOptions = {}): void {
    const stack = this.peekLocation().stack;
    const from = opts.from ?? this.shownId(stack);
    if (!from) throw new Error('nav.open: nothing is shown; pass opts.from');
    const seg: Segment = { node: from, ref, ...(opts.page ? { page: opts.page } : {}) };
    if (opts.as === 'side') {
      this.sideSeg.set(seg);
      return;
    }
    const base = this.baseFor(stack, from);
    const top = base[base.length - 1];
    if (top && top.node === from && sameRef(top.ref, ref)) {
      this.move({ stack: [...base.slice(0, -1), opts.page ? seg : { ...seg, ...(top.page ? { page: top.page } : {}) }] });
      return;
    }
    if (opts.as === 'replace' && base.length > 1) {
      this.move({ stack: [...base.slice(0, -1), seg] });
      return;
    }
    if (opts.as !== 'push') {
      for (let i = base.length - 1; i >= 0; i--) {
        if (base[i]!.ref?.kind === ref.kind) {
          this.move({ stack: [...base.slice(0, i), siblingSeg(base[i]!, seg)] });
          return;
        }
      }
    }
    this.move({ stack: [...base, seg] });
  }

  /** The stack a thing opened from `from` goes under. */
  private baseFor(stack: readonly Segment[], from: string): Segment[] {
    for (let j = stack.length - 1; j >= 0; j--) if (stack[j]!.node === from) return stack.slice(0, j + 1);
    for (let j = stack.length - 1; j >= 0; j--) {
      if (this.isLevel(stack[j]!) && this.selectedOf(stack[j]!)?.id === from) return [...stack.slice(0, j), { ...stack[j]!, page: from }];
    }
    const n = this.nodeAt(from);
    if (n?.for) {
      for (let j = stack.length - 1; j >= 0; j--) if (stack[j]!.ref?.kind === n.for) return [...stack.slice(0, j), { ...stack[j]!, page: from }];
    }
    const path = this.pathTo(from);
    // An inline collection lists its items in the navigation, so they open in its place, not under a page of it.
    const last = path?.[path.length - 1];
    if (path && n?.kind === 'collection' && n.show === 'inline' && last?.node === from && !last.page) return path.slice(0, -1);
    return path ?? [...stack];
  }

  /** Shows another child of the current subject or thing. At the root, goes to the node. */
  setPage(id: string): void {
    const stack = this.peekLocation().stack;
    const e = this.levelIndex(stack);
    if (e < 0) return this.go(id);
    const n = this.nodeAt(id);
    const at = [...stack.slice(0, e), { ...stack[e]!, page: id }];
    this.move({ stack: n?.kind === 'subject' && !n.for ? [...at, { node: id }] : at });
  }

  /** Changes the query of the collection shown; the location is replaced, not added. */
  setQuery(patch: Partial<Query>): void {
    const s = this.shown();
    if (s.kind === 'collection') s.state.setQuery(patch);
  }

  up(): void {
    const stack = this.peekLocation().stack;
    if (stack.length > 1) this.move({ stack: stack.slice(0, -1) });
    else if (stack.length === 1) this.home();
  }

  /** Goes to a segment of the current stack, dropping the ones after it. */
  upTo(depth: number): void {
    const stack = this.peekLocation().stack;
    if (depth < 0) return this.home();
    if (depth < stack.length - 1) this.move({ stack: stack.slice(0, depth + 1) });
  }

  back(): void {
    const h = this.history.peek();
    if (h.index > 0) this.setHistory({ ...h, index: h.index - 1 });
  }

  forward(): void {
    const h = this.history.peek();
    if (h.index < h.entries.length - 1) this.setHistory({ ...h, index: h.index + 1 });
  }

  closeSide(): void {
    this.sideSeg.set(undefined);
  }

  /** The pages of the thing in the side, for a switch between them; empty with one or none. */
  sidePages(): { id: string; label: string; icon?: string }[] {
    const seg = this.sideSeg.get();
    if (!seg) return [];
    const dest = this.segDestinations(seg, true);
    return dest.length > 1 ? dest.map((d) => ({ id: d.id, label: d.label, ...(d.icon ? { icon: d.icon } : {}) })) : [];
  }

  /** The page the side shows. */
  sidePage(): string | undefined {
    const seg = this.sideSeg.get();
    return seg ? this.selectedOf(seg)?.id : undefined;
  }

  setSidePage(id: string): void {
    const seg = this.sideSeg.peek();
    if (seg) this.sideSeg.set({ ...seg, page: id });
  }

  /** Moves the thing in the side to the main view, on the page it shows. */
  expandSide(): void {
    const seg = this.sideSeg.peek();
    if (!seg?.ref) return;
    const page = this.sidePage();
    this.sideSeg.set(undefined);
    this.open(seg.ref, { from: seg.node, ...(page ? { page } : {}) });
  }

  /** Opens a panel, about `target` when given. */
  openPanel(id: string, target?: Ref): void {
    this.panelId.set(id);
    this.panelRefs.set(target ? [target] : []);
  }

  closePanel(): void {
    this.panelId.set(undefined);
    this.panelRefs.set([]);
  }

  /** Moves the open panel on to a linked thing; panelBack returns. Not a history stop. */
  drillPanel(ref: Ref): void {
    if (!this.panelId.peek()) return;
    const refs = this.panelRefs.peek();
    if (sameRef(refs[refs.length - 1], ref)) return;
    this.panelRefs.set([...refs, ref]);
  }

  panelBack(): void {
    const refs = this.panelRefs.peek();
    if (refs.length > 0) this.panelRefs.set(refs.slice(0, -1));
  }

  panelTrail(): readonly Ref[] {
    return this.panelRefs.get();
  }

  panelTarget(): Ref | undefined {
    const refs = this.panelRefs.get();
    return refs[refs.length - 1];
  }

  /** The panels a shell offers now: all of them but the ones the shown page covers. */
  panelsFor(): Panel[] {
    const s = this.shown();
    const covered = s.kind === 'page' ? (s.node.covers ?? []) : [];
    return this.c.panels.list().filter((p) => !covered.includes(p.id));
  }

  // ---------- history stops ----------

  stops(limit = 10): { behind: Stop[]; ahead: Stop[] } {
    const h = this.history.get();
    const at = (k: number): Stop => {
      const stack = h.entries[k]!.stack;
      const i = stack.length - 1;
      return { index: k, label: i < 0 ? 'Home' : this.labelAt(stack, i), icon: i < 0 ? 'home' : this.iconAt(stack, i), go: () => this.jump(k) };
    };
    const behind: Stop[] = [];
    for (let k = h.index - 1; k >= 0 && behind.length < limit; k--) behind.push(at(k));
    const ahead: Stop[] = [];
    for (let k = h.index + 1; k < h.entries.length && ahead.length < limit; k++) ahead.push(at(k));
    return { behind, ahead };
  }

  jump(index: number): void {
    const h = this.history.peek();
    if (index >= 0 && index < h.entries.length && index !== h.index) this.setHistory({ ...h, index });
  }

  /** The history as a string, for a shell to keep across reloads. The last 50 locations. */
  save(): string {
    const h = this.history.peek();
    const drop = Math.max(0, h.entries.length - 50);
    return JSON.stringify({ entries: h.entries.slice(drop).map((l) => l.stack), index: Math.max(0, h.index - drop) });
  }

  /** Restores what save gave; false, and nothing changes, for anything else. */
  load(s: string): boolean {
    try {
      const v = JSON.parse(s) as { entries?: unknown; index?: unknown };
      if (!Array.isArray(v.entries) || typeof v.index !== 'number') return false;
      const entries: Location[] = [];
      for (const e of v.entries) {
        const stack = parseStack(e);
        if (!stack) return false;
        entries.push({ stack });
      }
      if (entries.length === 0 || v.index < 0 || v.index >= entries.length) return false;
      this.setHistory({ entries, index: Math.floor(v.index) });
      return true;
    } catch {
      return false;
    }
  }

  /** Goes back to a location saved before (a tab's): a shell's claims don't take it. */
  restore(loc: Location): void {
    this.move(loc, true);
  }

  private claims: ((loc: Location) => boolean)[] = [];

  /**
   * Lets a shell show some places apart from the location (Settings in a dialog over the workspace): `take` sees each
   * move first and returns true for one it shows itself, which then leaves the location as it is.
   */
  claim(take: (loc: Location) => boolean): () => void {
    this.claims = [...this.claims, take];
    return () => {
      this.claims = this.claims.filter((x) => x !== take);
    };
  }

  // ---------- the trail and the title ----------

  /** The way to the location, or to another place (`stack`), every crumb of which then goes there. */
  trail(other?: readonly Segment[]): Crumb[] {
    const stack = other ?? this.location().stack;
    return stack.map((seg, i) => {
      const last = !other && i === stack.length - 1;
      const coll = seg.ref ? this.collectionOfSeg(stack, i) : undefined;
      return {
        depth: i,
        label: this.labelAt(stack, i),
        icon: this.iconAt(stack, i),
        current: last,
        ...(last ? {} : { go: other ? () => this.move({ stack: stack.slice(0, i + 1) }) : () => this.upTo(i) }),
        ...(coll ? { noun: coll.node().noun, siblings: coll } : {}),
      };
    });
  }

  here(): Here {
    const stack = this.location().stack;
    const i = stack.length - 1;
    if (i < 0) return { title: '' };
    const seg = stack[i]!;
    const n = seg.ref ? undefined : this.nodeAt(seg.node);
    if (seg.ref || n?.kind === 'subject') {
      const sel = this.selectedOf(seg);
      if (this.isLevel(seg) && sel) return { title: sel.label, sub: this.labelAt(stack, i), ...(sel.icon ? { icon: sel.icon } : {}) };
    }
    const icon = this.iconAt(stack, i);
    return { title: this.labelAt(stack, i), ...(icon ? { icon } : {}) };
  }

  /** The collection a thing segment was opened from, when it was one. */
  private collectionOfSeg(stack: readonly Segment[], i: number): CollectionState | undefined {
    const seg = stack[i]!;
    const n = this.nodeAt(seg.node);
    if (n?.kind !== 'collection') return undefined;
    let target: Ref | undefined;
    if (n.for) for (let j = i - 1; j >= 0; j--) if (stack[j]!.ref?.kind === n.for) { target = stack[j]!.ref; break; }
    return this.collection(n.id, target);
  }

  private itemAt(stack: readonly Segment[], i: number): Item | undefined {
    const seg = stack[i]!;
    if (!seg.ref) return undefined;
    const c = this.collectionOfSeg(stack, i);
    return c ? flatten(c.all()).find((it) => sameRef(it.ref, seg.ref)) : undefined;
  }

  labelAt(stack: readonly Segment[], i: number): string {
    const seg = stack[i];
    if (!seg) return '';
    if (!seg.ref) return this.nodeAt(seg.node)?.label ?? seg.node;
    // The item's name first: the ref keeps the name it had when opened, and the thing may have been renamed since.
    return this.itemAt(stack, i)?.label ?? this.nameOf(seg.ref);
  }

  /**
   * What to call a thing from its ref: the name its kind's resolver gives now, else the name the ref was opened with,
   * else what its kind is called, else `fallback` (the id).
   */
  nameOf(ref: Ref, fallback: string = ref.id): string {
    const named = this.c.refLabels.list().filter((r) => r.for === ref.kind);
    for (const r of named) {
      let name: string | undefined;
      try {
        name = r.name?.(ref);
      } catch {
        // A resolver that fails names nothing: the next answers, or the fallbacks do.
      }
      if (name) return name;
    }
    return ref.label || named.find((r) => r.noun)?.noun || fallback;
  }

  iconAt(stack: readonly Segment[], i: number): string | undefined {
    const seg = stack[i];
    if (!seg) return undefined;
    if (!seg.ref) return this.nodeAt(seg.node)?.icon;
    return this.itemAt(stack, i)?.icon ?? this.nodeAt(seg.node)?.icon;
  }

  // ---------- levels ----------

  level(): Level {
    const stack = this.location().stack;
    const e = this.levelIndex(stack);
    if (e < 0) return this.rootLevel(stack);
    return this.levelAt(stack, e);
  }

  /**
   * The level of the subject or thing at segment `i` of a stack drawn apart from the location (Settings in a dialog):
   * its entries are marked by that stack and open from it.
   */
  levelOf(stack: readonly Segment[], i: number): Level {
    return this.levelAt(stack, i, true);
  }

  /** The workspace the location is in, if any (see `Workspace`). */
  workspace(stack: readonly Segment[] = this.location().stack): Workspace | undefined {
    for (let i = stack.length - 1; i >= 0; i--) {
      const seg = stack[i]!;
      if (!this.isLevel(seg) || !this.browses(this.segChildren(seg))) continue;
      const level = this.levelAt(stack, i);
      return { key: level.key, depth: i, title: level.title ?? this.labelAt(stack, i), ...(level.icon ? { icon: level.icon } : {}), ...(seg.ref ? { ref: seg.ref } : {}), level };
    }
    return undefined;
  }

  /** Whether any of some children, through their sections, is there to browse. */
  private browses(children: readonly NavNode[]): boolean {
    return children.some((n) => (n.kind === 'section' ? this.browses(this.childrenOf(n.id)) : n.purpose === 'browse' && (!n.when || n.when())));
  }

  /** The level of the subject or thing at segment `e`. */
  private levelAt(stack: readonly Segment[], e: number, apart = false): Level {
    const seg = stack[e]!;
    const entries = this.entriesOf(this.segContainer(seg), this.segChildren(seg), stack, e, seg.ref, apart);
    number(entries);
    const coll = seg.ref ? this.collectionOfSeg(stack, e) : undefined;
    const icon = this.iconAt(stack, e);
    return {
      key: stack
        .slice(0, e + 1)
        .map((s) => (s.ref ? `${s.ref.kind}:${s.ref.id}` : s.node))
        .join('/'),
      depth: e,
      title: this.labelAt(stack, e),
      ...(icon ? { icon } : {}),
      up: { label: e > 0 ? this.labelAt(stack, e - 1) : 'Home', go: () => this.upTo(e - 1) },
      ...(coll ? { switcher: { noun: coll.node().noun, collection: coll } } : {}),
      entries,
      container: this.segContainer(seg),
    };
  }

  /**
   * The root level: the person's shortcuts (Pinned), the hub's screens, what it offers, and the groups of it, the
   * sections in the person's order.
   */
  rootLevel(stack: readonly Segment[] = this.location().stack): Level {
    const manage = this.entriesOf('manage', this.childrenOf('manage'), stack, -1);
    const apps = this.entriesOf('apps', this.childrenOf('apps'), stack, -1);
    const loose = apps.filter((x) => x.kind !== 'section');
    const sections = apps.filter((x): x is SectionEntry => x.kind === 'section').map((x) => ({ ...x, slot: { in: 'root', key: x.slot?.key ?? x.id } }));
    const sec = (id: string, label: string | undefined, entries: Entry[]): SectionEntry => ({
      kind: 'section',
      id,
      ...(label ? { label } : {}),
      fold: 'never',
      current: entries.some(holds),
      entries,
      slot: { in: 'root', key: id },
    });
    const ordered = byOrder(
      [...(manage.length ? [sec('manage', undefined, manage)] : []), ...(loose.length ? [sec('apps', 'Apps', loose)] : []), ...sections],
      (x) => x.slot?.key ?? x.id,
      this.customCell.get().order?.root,
    );
    const pinned = this.pinnedEntries(stack);
    // Pinned shows while it holds a pin, and while the navigation is arranged, to take one.
    const entries: Entry[] = [...(pinned.length || this.editing.get() ? [{ ...sec('pinned', 'Pinned', pinned), slot: undefined }] : []), ...ordered];
    number(entries);
    return { key: 'root', depth: -1, entries, container: 'root' };
  }

  /** The tree nodes the person pinned, as entries that go to them from anywhere. */
  private pinnedEntries(stack: readonly Segment[]): Entry[] {
    const shown = this.shownId(stack);
    const out: Entry[] = [];
    for (const id of this.pins()) {
      const n = this.nodeAt(id)!;
      const e = this.entryOf(n, stack, -1);
      if (!e || e.kind === 'section' || e.kind === 'set') continue;
      const inside = stack.some((s) => s.node === id && !s.ref);
      out.push({ ...e, current: shown === id, within: inside && shown !== id, open: () => this.go(id), slot: { in: 'pinned', key: id } } as Entry);
    }
    return out;
  }

  /** The pins that still lead somewhere, in order. */
  private pins(): string[] {
    return (this.customCell.get().pinned ?? []).filter((id) => this.canPin(id));
  }

  /** Whether a node can have a shortcut at the top: a destination of the tree, not the app's own, listed now. */
  canPin(id: string): boolean {
    const n = this.nodeAt(id);
    return !!n && isDestination(n) && !n.for && !(n.kind === 'collection' && n.show === 'inline') && !this.fixed(n) && this.visible(n) && !!this.pathTo(id);
  }

  /**
   * The entries of a container's children at a level, as the person arranged them: each section with its own, each
   * group as a section where it starts, without what the person hid.
   */
  private entriesOf(container: string, children: readonly NavNode[], stack: readonly Segment[], depth: number, target?: Ref, apart = false): Entry[] {
    const hidden = new Set(this.customCell.get().hidden ?? []);
    const at = (c: string, n: NavNode): Entry | undefined => {
      if (hidden.has(n.id)) return undefined;
      const e = this.entryOf(n, stack, depth, target, apart);
      return e && { ...e, slot: { in: c, key: n.id } };
    };
    const out: Entry[] = [];
    for (const x of this.layout(container, children)) {
      if (x.kind === 'node') {
        const e = at(container, x.node);
        if (e) out.push(e);
        continue;
      }
      if (hidden.has(x.key)) continue;
      const entries = x.nodes.flatMap((n) => at(x.key, n) ?? []);
      // While the navigation is arranged, a group of the person's shows empty too, to take what is moved in.
      if (entries.length || (x.mine && this.editing.get()))
        out.push({ kind: 'section', id: x.id, label: x.label, fold: 'open', current: entries.some(holds), entries, slot: { in: container, key: x.key } });
    }
    return out;
  }

  private entryOf(n: NavNode, stack: readonly Segment[], depth: number, target?: Ref, apart = false): Entry | undefined {
    if (n.kind === 'section') {
      const entries = this.entriesOf(n.id, this.childrenOf(n.id), stack, depth, target, apart);
      if (entries.length === 0) return undefined;
      return { kind: 'section', id: n.id, label: n.label, ...(n.icon ? { icon: n.icon } : {}), fold: n.fold ?? 'open', current: entries.some(holds), entries };
    }
    if (n.kind === 'set') {
      return {
        kind: 'set',
        id: n.id,
        label: n.label,
        ...(n.icon ? { icon: n.icon } : {}),
        items: n.items(target),
        ...(n.active(target) ? { active: n.active(target)! } : {}),
        open: n.open,
        ...(n.ops?.close ? { close: n.ops.close } : {}),
        ...(n.ops?.reorder ? { reorder: n.ops.reorder } : {}),
        ...(n.purpose ? { purpose: n.purpose } : {}),
      };
    }
    const sel = depth < 0 ? stack[0]?.node : stack[depth] ? this.selectedOf(stack[depth]!)?.id : undefined;
    const on = sel === n.id;
    // A segment with a ref is the thing, not the node it was opened from: the node holds it.
    const last = depth < 0 ? stack.length === 1 && !stack[0]!.ref : stack.length - 1 === depth;
    const badge = n.badge?.();
    const base = {
      id: n.id,
      label: n.label,
      ...(n.icon ? { icon: n.icon } : {}),
      ...(badge !== undefined && badge !== 0 ? { badge } : {}),
      current: on && last,
      within: on && !last,
      open: () => this.openEntry(n, depth, apart ? stack : undefined),
      ...(n.purpose ? { purpose: n.purpose } : {}),
      ...(n.keywords?.length ? { keywords: n.keywords } : {}),
    };
    if (n.kind === 'collection') {
      const state = this.collection(n.id, target)!;
      // Its own actions and New are its entry's menu too. An inline one acts in place; an own one at its page.
      const acts = state.actions();
      const menu = acts.length ? (n.show === 'inline' ? acts : this.entryActions(acts, n.id, on)) : undefined;
      return { ...base, kind: 'collection', show: n.show, state, ...(menu ? { menu } : {}) };
    }
    const acts = n.actions?.(target);
    const drills = n.kind === 'subject' && !n.for && this.isLevel({ node: n.id });
    const fill = n.kind === 'page' && !!n.fill;
    // Its entries open from the location while it holds it, else from a stack of its own at this level.
    const inner = drills
      ? () => {
          const at = stack.findIndex((x, i) => i > depth && x.node === n.id && !x.ref);
          return at >= 0 ? this.levelAt(stack, at).entries : this.levelAt([...stack.slice(0, depth + 1), { node: n.id }], depth + 1, true).entries;
        }
      : undefined;
    return { ...base, kind: n.kind, ...(drills ? { drills, inner } : {}), ...(fill ? { fill } : {}), ...(acts && acts.length ? { menu: this.entryActions(acts, n.id, on) } : {}) };
  }

  private openEntry(n: Destination, depth: number, from?: readonly Segment[]): void {
    if (depth < 0) return this.go(n.id);
    const stack = from ?? this.peekLocation().stack;
    const at = [...stack.slice(0, depth), { ...stack[depth]!, page: n.id }];
    this.move({ stack: n.kind === 'subject' && !n.for ? [...at, { node: n.id }] : at });
  }

  /** A node's actions as its entry's menu: chosen from elsewhere, an action first goes to the node, whose layer draws its dialogs. */
  private entryActions(list: MenuItem[], id: string, here: boolean): MenuItem[] {
    if (here) return list;
    return list.map((a) => ({
      ...a,
      run: () => {
        this.go(id);
        setTimeout(() => a.run(), 0);
      },
    }));
  }

  /** The destinations of the level in order, numbered 1 to 9, for keys and the palette. */
  pages(): (PageEntry | CollectionEntry)[] {
    const out: (PageEntry | CollectionEntry)[] = [];
    const walk = (list: readonly Entry[]) => {
      for (const e of list) {
        if (e.kind === 'section') walk(e.entries);
        else if (e.kind !== 'set') out.push(e);
      }
    };
    walk(this.level().entries);
    return out;
  }

  /** ⌘1 to ⌘9: the n-th destination of the level. False when there is none, so the key is left alone. */
  putPage(n: number): boolean {
    const p = this.pages().find((x) => x.key === n);
    if (!p) return false;
    p.open();
    return true;
  }

  // ---------- customising ----------

  /**
   * The keys of a container in the order drawn, what the person hid included: `root` lists the root's sections,
   * `pinned` the shortcuts, `<container>#<group>` a group's members.
   */
  slotKeys(container: string): string[] {
    if (container === 'pinned') return this.pins();
    if (container === 'root') {
      const apps = this.layout('apps', this.childrenOf('apps'));
      const keys = ['manage', 'apps', ...apps.filter((x) => x.kind === 'group' || x.node.kind === 'section').map((x) => x.key)];
      return byOrder(keys, (k) => k, this.customCell.get().order?.root);
    }
    const { container: c, group } = splitKey(container);
    const laid = this.layout(c, this.childrenFor(c));
    if (group) {
      const g = laid.find((x): x is LaidGroup => x.kind === 'group' && x.key === container);
      return g ? g.nodes.map((n) => n.id) : [];
    }
    return laid.map((x) => x.key);
  }

  /** The keys of a container a person sees in it: not hidden, and at the root's apps only its loose entries. */
  private shownKeys(container: string): string[] {
    const hidden = new Set(this.customCell.get().hidden ?? []);
    const sections = container === 'apps' ? new Set(this.slotKeys('root')) : undefined;
    return this.slotKeys(container).filter((k) => !hidden.has(k) && !sections?.has(k));
  }

  /** Sets the order of a container's keys (see `slotKeys`). */
  reorderSlots(container: string, keys: readonly string[]): void {
    this.updateCustom((c) => withOrder(c, container, keys));
  }

  /**
   * Moves an entry or section past `delta` of the ones shown beside it in its container. False when it can't go
   * further, so a key can be left alone.
   */
  moveSlot(container: string, key: string, delta: number): boolean {
    const shown = this.shownKeys(container);
    const i = shown.indexOf(key);
    const target = shown[i + delta];
    if (i < 0 || delta === 0 || target === undefined) return false;
    this.reorderSlots(container, placeKey(this.slotKeys(container), key, target, delta > 0));
    return true;
  }

  /** Whether `moveSlot` would move it. */
  canMoveSlot(container: string, key: string, delta: number): boolean {
    const shown = this.shownKeys(container);
    const i = shown.indexOf(key);
    return i >= 0 && delta !== 0 && shown[i + delta] !== undefined;
  }

  /** Puts an entry before or after another of its container. */
  placeSlot(container: string, key: string, target: string, after: boolean): void {
    this.reorderSlots(container, placeKey(this.slotKeys(container), key, target, after));
  }

  /** Moves a node to a section of its level (see `Arrangement.targets`), last in it. False when it can't go there. */
  moveNode(id: string, to: string): boolean {
    const n = this.nodeAt(id);
    if (!n || n.kind === 'section' || this.fixed(n)) return false;
    const { container, group } = splitKey(to);
    const home = this.homeOf(n);
    if (!this.canHold(container, group, home)) return false;
    const own = n.group ? groupKey(home, `group:${n.group}`) : home;
    this.updateCustom((c) => withMoved(c, id, to === own ? undefined : to));
    this.reorderSlots(to, [...this.slotKeys(to).filter((k) => k !== id), id]);
    return true;
  }

  /** Hides or shows an entry or section by its key. The app's own places and the root's two slots stay. */
  hide(key: string, hidden: boolean): void {
    if (hidden && !this.canHide(key)) return;
    this.updateCustom((c) => withHidden(c, key, hidden));
  }

  /** Whether an entry or section can be hidden. */
  canHide(key: string): boolean {
    if (ROOT_SLOTS.has(key)) return false;
    const n = this.nodeAt(key);
    return !n || !this.fixed(n);
  }

  /** Pins a node of the tree to the top of the root, or unpins it. */
  pin(id: string, on: boolean): void {
    if (on && !this.canPin(id)) return;
    this.updateCustom((c) => withPinned(c, id, on));
  }

  /** Whether a node is pinned. */
  pinned(id: string): boolean {
    return this.pins().includes(id);
  }

  /** Whether the shell's navigation is being arranged in place (customise mode), tracked. */
  customising(): boolean {
    return this.editing.get();
  }

  setCustomising(on: boolean): void {
    this.editing.set(on);
  }

  /** A container's name for people: a section's label, a group's, the hub's own, or a level's. */
  slotLabel(container: string): string {
    if (container === 'pinned') return 'Pinned';
    if (container === 'manage') return 'Hub';
    if (container === 'apps') return 'Apps';
    const { container: c, group } = splitKey(container);
    if (group) return group.startsWith('mine:') ? (this.customCell.get().groups?.[container]?.label ?? group) : group.slice('group:'.length);
    if (c.startsWith('kind:') || c === 'root') return this.levelTitle(this.levelOfSlot(c));
    return this.c.nodes.get(c)?.label ?? c;
  }

  /** The key of the container a node is listed in now. */
  private slotOf(n: NavNode): string {
    const p = this.placeOf(n);
    return p.group ? groupKey(p.container, p.group) : p.container;
  }

  /** Whether a node may be put in a container (a section of its level that accepts it), and why not. */
  canPlace(id: string, container: string): Verdict {
    const n = this.c.nodes.get(id);
    if (!n || n.kind === 'section') return refuse('Can’t be moved');
    if (this.fixed(n)) return refuse(`${n.label} stays where it is`);
    if (container === 'pinned') return this.canPin(id) ? OK : refuse(`${n.label} can’t be pinned`);
    const { container: c, group } = splitKey(container);
    const home = this.homeOf(n);
    if (this.levelOfSlot(c) !== this.levelOfSlot(home)) return refuse(`${n.label} belongs in ${this.slotLabel(this.levelOfSlot(home))}`);
    if (container === 'root' || !this.canHold(c, group, home)) return refuse(`Not in ${this.slotLabel(container)}`);
    if (!this.takes(c, n)) return refuse(`${this.slotLabel(container)} doesn’t take ${n.label}`);
    return OK;
  }

  /**
   * Whether what is dragged (an entry or a section, by its container and key) may be dropped next to another (`key`)
   * or into a container, and why not. Sections move among their siblings; an entry goes into any container that takes
   * it; dropped on Pinned, it is pinned.
   */
  canDrop(drag: EntrySlot, target: { in: string; key?: string }): Verdict {
    if (target.key === drag.key && target.in === drag.in) return OK;
    const n = this.c.nodes.get(drag.key);
    const section = !n || n.kind === 'section';
    if (section) return target.in === drag.in && target.key ? OK : refuse('Groups move among groups');
    if (drag.in === 'pinned') return target.in === 'pinned' ? OK : refuse('Pins stay in Pinned');
    if (target.in === drag.in) return OK;
    return this.canPlace(drag.key, target.in);
  }

  /** Drops what is dragged next to `target.key` (after it with `after`), or last in `target.in`. False when refused. */
  drop(drag: EntrySlot, target: { in: string; key?: string; after?: boolean }): boolean {
    if (!this.canDrop(drag, target).ok) return false;
    if (target.key === drag.key) return true;
    const to = target.in;
    if (to === 'pinned' && drag.in !== 'pinned') this.pin(drag.key, true);
    else if (to !== drag.in) this.moveNode(drag.key, to);
    const keys = this.slotKeys(to);
    if (target.key) this.reorderSlots(to, placeKey(keys, drag.key, target.key, !!target.after));
    return true;
  }

  /**
   * Moves an entry one place up or down as the navigation draws it (`delta` -1 or 1): past its neighbour, or over a
   * group's edge into the next group that takes it. Sections move past their neighbours. False when it can't.
   */
  nudge(container: string, key: string, delta: number): boolean {
    const n = this.c.nodes.get(key);
    if (!n || n.kind === 'section' || container === 'pinned' || container === 'root') return this.moveSlot(container, key, delta);
    // The places it could be, in the order drawn: each container's gaps, its shown entries between them.
    const gaps: { in: string; before?: string; after?: string }[] = [];
    let at = -1;
    const slots = this.drawnSlots(this.levelOfSlot(container));
    for (const c of slots) {
      const shown = this.shownKeys(c).filter((k) => !slots.includes(k));
      for (let i = 0; i <= shown.length; i++) {
        if (shown[i] === key) at = gaps.length;
        if (shown[i - 1] === key) continue;
        gaps.push(i < shown.length ? { in: c, before: shown[i]! } : shown.length ? { in: c, after: shown[i - 1]! } : { in: c });
      }
    }
    if (at < 0) return false;
    for (let j = delta > 0 ? at + 1 : at - 1; j >= 0 && j < gaps.length; j += delta > 0 ? 1 : -1) {
      const g = gaps[j]!;
      if (g.before === key || g.after === key) continue;
      const target = { in: g.in, ...(g.before ? { key: g.before } : g.after ? { key: g.after, after: true } : {}) };
      if (this.drop({ in: container, key }, target)) return true;
    }
    return false;
  }

  /** The entry containers of a level in the order drawn: the root's sections, or a level and its sections. */
  private drawnSlots(level: string): string[] {
    if (level === 'root') return this.slotKeys('root');
    const out: string[] = [level];
    const hidden = new Set(this.customCell.get().hidden ?? []);
    const walk = (c: string) => {
      for (const x of this.layout(c, this.childrenFor(c))) {
        if (hidden.has(x.key)) continue;
        if (x.kind === 'group') out.push(x.key);
        else if (x.node.kind === 'section') {
          out.push(x.node.id);
          walk(x.node.id);
        }
      }
    };
    walk(level);
    return out;
  }

  /**
   * What can be added to a container: the nodes of its level it takes that the person removed or that are listed
   * elsewhere, or for Pinned, every place that can be pinned and isn't.
   */
  candidates(container: string): NavNode[] {
    const hidden = new Set(this.customCell.get().hidden ?? []);
    if (container === 'pinned') return this.nodeList().filter((n) => this.visible(n) && this.canPin(n.id) && !this.pinned(n.id));
    return this.nodeList().filter(
      (n) => n.kind !== 'section' && this.visible(n) && (hidden.has(n.id) || this.slotOf(n) !== container) && this.canPlace(n.id, container).ok,
    );
  }

  /** Adds a node to a container, last: back from being removed, or moved there. */
  addTo(id: string, container: string): void {
    if (container === 'pinned') return this.pin(id, true);
    if (!this.canPlace(id, container).ok) return;
    this.updateCustom((c) => withHidden(c, id, false));
    if (this.slotOf(this.c.nodes.get(id)!) === container) this.reorderSlots(container, [...this.slotKeys(container).filter((k) => k !== id), id]);
    else this.moveNode(id, container);
  }

  /** Puts a container back as its module has it: its order, and what was moved into or out of it or removed from it. */
  resetSlot(container: string): void {
    if (container === 'pinned') return this.updateCustom((c) => ({ ...c, pinned: [] }));
    this.updateCustom((c) => {
      const homeKey = (n: NavNode) => (n.group ? groupKey(this.homeOf(n), `group:${n.group}`) : this.homeOf(n));
      const mine = new Set(this.c.nodes.list().filter((n) => homeKey(n) === container || c.moved?.[n.id] === container).map((n) => n.id));
      const { [container]: _, ...order } = c.order ?? {};
      return {
        ...c,
        order,
        moved: Object.fromEntries(Object.entries(c.moved ?? {}).filter(([id]) => !mine.has(id))),
        hidden: (c.hidden ?? []).filter((k) => !mine.has(k) && !(container === 'root' && this.slotKeys('root').includes(k))),
      };
    });
  }

  /** The level a node or section can be arranged in, and what it is called there. */
  arrangement(level: string): Arrangement {
    const custom = this.customCell.get();
    const hidden = new Set(custom.hidden ?? []);
    const pins = this.pins();
    const entry = (n: NavNode, inKey: string): ArrangedEntry => ({
      kind: 'entry',
      key: n.id,
      label: n.label,
      ...(n.icon ? { icon: n.icon } : {}),
      hidden: hidden.has(n.id),
      pinned: pins.includes(n.id),
      pinnable: this.canPin(n.id),
      fixed: this.fixed(n),
      in: inKey,
    });
    const section = (key: string, label: string, items: ArrangedItem[], more: { mine?: boolean; fixed?: boolean } = {}): ArrangedSection => ({
      kind: 'section',
      key,
      label,
      mine: !!more.mine,
      hidden: hidden.has(key),
      fixed: !!more.fixed,
      items,
    });
    const itemsOf = (container: string, children: readonly NavNode[], only?: (x: Laid) => boolean): ArrangedItem[] =>
      this.layout(container, children)
        .filter((x) => !only || only(x))
        .flatMap((x): ArrangedItem[] => {
          if (x.kind === 'group') return [section(x.key, x.label, x.nodes.map((n) => entry(n, x.key)), { mine: x.mine })];
          if (x.node.kind === 'section') return [section(x.node.id, x.node.label, itemsOf(x.node.id, this.childrenOf(x.node.id)))];
          return [entry(x.node, container)];
        });
    let items: ArrangedItem[];
    let container: string;
    if (level === 'root') {
      container = 'root';
      const apps = this.childrenOf('apps');
      const byKey = new Map<string, ArrangedItem>();
      byKey.set('manage', section('manage', 'Hub', itemsOf('manage', this.childrenOf('manage')), { fixed: true }));
      byKey.set('apps', section('apps', 'Apps', itemsOf('apps', apps, (x) => x.kind === 'node' && x.node.kind !== 'section'), { fixed: true }));
      for (const x of itemsOf('apps', apps, (x) => x.kind === 'group' || x.node.kind === 'section')) byKey.set(x.key, x);
      items = this.slotKeys('root').flatMap((k) => byKey.get(k) ?? []);
    } else {
      container = level;
      items = itemsOf(level, this.childrenFor(level));
    }
    const targets: { key: string; label: string }[] = level === 'root' ? [] : [{ key: level, label: this.levelTitle(level) }];
    const walk = (list: ArrangedItem[]) => {
      for (const x of list)
        if (x.kind === 'section') {
          targets.push({ key: x.key, label: x.label });
          walk(x.items);
        }
    };
    walk(items);
    return { level, container, items, targets, pinned: level === 'root' ? pins.map((id) => entry(this.nodeAt(id)!, 'pinned')) : [] };
  }

  /** A level's name: the root's, a subject's label, or the label of the thing of a kind shown now. */
  levelTitle(level: string): string {
    if (level === 'root') return 'Navigation';
    if (level.startsWith('kind:')) {
      const kind = level.slice(5);
      const stack = this.location().stack;
      for (let i = stack.length - 1; i >= 0; i--) if (stack[i]!.ref?.kind === kind) return this.labelAt(stack, i);
      return kind.split('.').pop() ?? kind;
    }
    return this.nodeAt(level)?.label ?? level;
  }

  // ---------- collections ----------

  /** A collection's state, for a thing of its kind when it is `for` one. */
  collection(id: string, target?: Ref): CollectionState | undefined {
    const n = this.nodeAt(id);
    if (!n || n.kind !== 'collection') return undefined;
    const key = `${id}|${refKey(target)}`;
    let s = this.states.get(key);
    if (!s) this.states.set(key, (s = this.makeState(id, key, target)));
    return s;
  }

  private storedQuery(key: string): Query {
    const known = this.queries.get()[key];
    if (known) return known;
    try {
      const v = JSON.parse(this.store?.get(`sparrow.ui.query.${key}`) ?? 'null') as Query | null;
      return v && typeof v === 'object' ? cleanQuery(v) : {};
    } catch {
      return {};
    }
  }

  private makeState(id: string, key: string, target: Ref | undefined): CollectionState {
    const nav = this;
    const hub = new StoreHub();
    // The last node seen under the id, so parts still drawing it while it is removed read what they drew.
    let last: CollectionNode | undefined;
    const node = () => (last = (nav.nodeAt(id) as CollectionNode | undefined) ?? last) as CollectionNode;
    const selected = cell<readonly string[]>([], hub.notify);
    const renaming = cell<string | undefined>(undefined, hub.notify);
    const arranging = cell(false, hub.notify);
    // The query: the one in the location while this collection is shown, else the one kept for it.
    const shownSeg = (): Segment | undefined => {
      const stack = nav.location().stack;
      const last = stack[stack.length - 1];
      if (!last || last.ref) return undefined;
      const s = nav.shownAt(stack, stack.length - 1);
      return s.kind === 'collection' && s.state.key === key ? last : undefined;
    };
    const query = (): Query => shownSeg()?.q ?? nav.storedQuery(key);
    const all = () => node()?.items(query(), target) ?? [];
    const items = () => (node()?.remote ? all() : applyQuery(all(), node() ?? {}, query()));
    const find = (ids: readonly string[]) => flatten(all()).filter((it) => ids.includes(it.id));
    const state: CollectionState = {
      id,
      key,
      ...(target ? { target } : {}),
      node,
      query,
      setQuery(patch) {
        const next = cleanQuery({ ...query(), ...patch });
        nav.queries.set({ ...nav.queries.peek(), [key]: next });
        try {
          const { text: _t, ...kept } = next;
          nav.store?.set(`sparrow.ui.query.${key}`, JSON.stringify(kept));
        } catch {
          // Kept for this page only.
        }
        const stack = nav.peekLocation().stack;
        const last = stack[stack.length - 1];
        if (last && shownSeg()) {
          const { q: _q, ...rest } = last;
          nav.replaceTop({ stack: [...stack.slice(0, -1), Object.keys(next).length ? { ...rest, q: next } : rest] });
        }
      },
      all,
      items,
      groups: (form) => groupItems(items(), node() ?? {}, query(), form, target),
      arranging: () => arranging.get(),
      setArranging: (on) => arranging.set(on),
      counts: () => folderCounts(all(), node() ?? {}, query()),
      total: () => flatten(all()).length,
      loading: () => node()?.loading?.(target) ?? false,
      error: () => node()?.error?.(target),
      selected: () => selected.get(),
      select: (ids) => selected.set([...ids]),
      refresh: () => hub.notify(),
      current() {
        const beside = node()?.beside;
        if (beside) {
          const t = nav.panel() === beside ? nav.panelTrail()[0] : undefined;
          return t ? (flatten(all()).find((it) => sameRef(it.ref, t))?.id ?? t.id) : undefined;
        }
        const side = nav.side();
        if (side && side.node === id && side.ref) return flatten(all()).find((it) => sameRef(it.ref, side.ref))?.id ?? side.ref.id;
        const stack = nav.location().stack;
        for (let j = stack.length - 1; j >= 0; j--) {
          const seg = stack[j]!;
          if (seg.node === id && seg.ref) return flatten(all()).find((it) => sameRef(it.ref, seg.ref))?.id ?? seg.ref.id;
        }
        return undefined;
      },
      leads: (item) => !!item.open || (!!item.ref && (!!node()?.beside || nav.opens(item.ref))),
      open(item, opts) {
        const beside = node()?.beside;
        if (beside && item.ref) {
          nav.openPanel(beside, item.ref);
          return;
        }
        if (item.ref) {
          nav.openFrom(id, item.ref, target, opts?.as);
          return;
        }
        item.open?.();
      },
      itemMenu(item) {
        const ops = node()?.ops ?? {};
        const out: MenuItem[] = [...(item.menu ?? [])];
        const g = 'ops';
        if (ops.rename) out.push({ label: 'Rename', icon: 'pencil', group: g, run: () => renaming.set(item.id) });
        if (ops.pin) out.push({ label: item.pinned ? 'Unpin' : 'Pin', icon: 'pin', group: g, run: () => void ops.pin!(item, !item.pinned) });
        if (ops.archive) out.push({ label: item.archived ? 'Unarchive' : 'Archive', icon: 'archive', group: g, run: () => void ops.archive!([item], !item.archived) });
        if (ops.remove) out.push({ label: 'Remove', icon: 'trash', danger: true, run: () => void nav.removeItems(node(), [item]) });
        return out;
      },
      actions() {
        const n = node();
        const list = n?.actions?.(target) ?? [];
        const create = n?.ops?.create;
        if (create) return [{ label: `New ${n.noun}`, icon: 'plus', primary: true, run: () => create(target) }, ...list];
        // With no New, its first action is its primary one unless it names one.
        return list.length && !list.some((a) => a.primary) ? [{ ...list[0]!, primary: true }, ...list.slice(1)] : list;
      },
      bulk() {
        const n = node();
        const its = () => find(selected.peek());
        const out: MenuItem[] = (n?.bulk?.() ?? []).map((b) => ({ ...b, run: () => b.run(its()) }));
        if (n?.ops?.archive) out.push({ label: 'Archive', icon: 'archive', run: () => void n.ops!.archive!(its(), true) });
        if (n?.ops?.remove) out.push({ label: 'Remove', icon: 'trash', danger: true, run: () => void nav.removeItems(n, its()).then(() => selected.set([])) });
        return out;
      },
      groupMenu: (g) => node()?.groupActions?.(g) ?? [],
      renaming: () => renaming.get(),
      startRename: (rid) => renaming.set(rid),
      commitRename(item, label) {
        renaming.set(undefined);
        const l = label.trim();
        if (l && l !== item.label) void node()?.ops?.rename?.(item, l);
      },
      cancelRename: () => renaming.set(undefined),
      ...(node()?.ops?.reorder ? { reorder: (ids: string[]) => node()?.ops?.reorder?.(ids) } : {}),
      ...(node()?.ops?.move
        ? {
            move: (item: Item, to: ItemMove) => void node()?.ops?.move?.(item, to),
            canMove: (item: Item, to: ItemMove) => node()?.ops?.canMove?.(item, to) ?? true,
          }
        : {}),
      subscribe: (listener) => {
        const off1 = hub.subscribe(listener);
        const off2 = nav.subscribe(listener);
        return () => {
          off1();
          off2();
        };
      },
      version: () => hub.version() + nav.version(),
    };
    return state;
  }

  /** Opens an item of a collection: under the collection, wherever it is listed. */
  private openFrom(id: string, ref: Ref, target: Ref | undefined, as?: 'side'): void {
    const stack = this.peekLocation().stack;
    if (target && !stack.some((s) => sameRef(s.ref, target))) return;
    // Beside the list is for a thing that is one page. A thing with pages of its own (a project, a host) is a place:
    // it is drilled into, so its pages get the level and the trail.
    const side = as === 'side' && !this.hasPages(ref);
    this.open(ref, { from: id, ...(side ? { as: 'side' as const } : {}) });
  }

  /** Whether a thing has a page to show, so opening it goes somewhere. */
  opens(ref: Ref): boolean {
    return this.segDestinations({ node: '', ref }).length > 0;
  }

  /** Whether a thing has several pages of its own, and so a level when it is open. */
  hasPages(ref: Ref): boolean {
    return this.segDestinations({ node: '', ref }).length > 1;
  }

  /**
   * The pages and collections modules contribute to every thing of a kind, in order, sections flattened. What the
   * person removed from the level is listed too, since it stays reachable. Nothing of a thing is read, so it is cheap
   * to ask for every thing. A subject among them is left out: it is entered, not shown as a page.
   */
  pagesOf(kind: string): (PageNode | CollectionNode)[] {
    const seg: Segment = { node: '', ref: { kind, id: '' } };
    return this.segDestinations(seg).filter((d): d is PageNode | CollectionNode => d.kind !== 'subject');
  }

  private async removeItems(n: CollectionNode | undefined, items: Item[]): Promise<void> {
    const ops = n?.ops;
    if (!ops?.remove || items.length === 0) return;
    const what = items.length === 1 ? items[0]!.label : `${items.length} ${n!.noun}s`;
    if (ops.restore) {
      await ops.remove(items);
      this.ask?.toast({ title: `Removed ${what}`, action: { label: 'Undo', run: () => void ops.restore!(items) } });
      return;
    }
    const ok = this.ask ? await this.ask.confirm({ title: `Remove ${what}?`, confirm: 'Remove', danger: true }) : true;
    if (ok) await ops.remove(items);
  }

  // ---------- list prefs ----------

  /** A list's or table's remembered sort and widths, by the id it was given (`persist`), from the same store. */
  listPrefs(id: string): ListPrefs {
    const known = this.lists.get()[id];
    if (known) return known;
    try {
      const v = JSON.parse(this.store?.get(`sparrow.ui.list.${id}`) ?? 'null') as ListPrefs | null;
      const out: ListPrefs = {};
      const s = v?.sort;
      if (s === null) out.sort = null;
      else if (s && typeof s.key === 'string' && (s.dir === 'asc' || s.dir === 'desc')) out.sort = { key: s.key, dir: s.dir };
      if (v?.widths && typeof v.widths === 'object') {
        const w: Record<string, number> = {};
        for (const [k, n] of Object.entries(v.widths)) if (typeof n === 'number' && Number.isFinite(n) && n > 0) w[k] = n;
        out.widths = w;
      }
      return out;
    } catch {
      return {};
    }
  }

  setListPrefs(id: string, prefs: ListPrefs): void {
    const next = { ...this.listPrefs(id), ...prefs };
    this.lists.set({ ...this.lists.peek(), [id]: next });
    try {
      this.store?.set(`sparrow.ui.list.${id}`, JSON.stringify(next));
    } catch {
      // A full or blocked store keeps them for this page only.
    }
  }

  // ---------- history ----------

  private peekLocation(): Location {
    const h = this.history.peek();
    return h.entries[h.index] ?? { stack: [] };
  }

  /**
   * The history rule. The same path adds nothing (another page or query of it replaces the entry). A path under the
   * current one, or under another top-level node, is a new entry. A sibling, a parent or any other path under the
   * same top-level node replaces the current entry, after first dropping the entries before it that are not on the
   * new path's own trail, so back leads to where the new path sits in the tree rather than to every sibling seen.
   */
  private move(loc: Location, restoring = false): void {
    if (!restoring && this.claims.some((take) => take(loc))) return;
    const h = this.history.peek();
    const cur = h.entries[h.index]?.stack;
    const next = loc.stack;
    if (!cur) return this.push(loc);
    // Home is where a move starts, not a stop: leaving it replaces it; going home is a new entry.
    if (cur.length === 0) return next.length === 0 ? undefined : this.replaceTop(loc);
    if (next.length === 0) return this.push(loc);
    const common = commonPrefix(cur, next);
    if (common === cur.length && common === next.length) {
      if (next.some((s, i) => !sameShow(s, cur[i]!))) this.replaceTop(loc);
      return;
    }
    // Another item of an inline collection at the root shares no segment, but is a sibling all the same.
    if ((common === 0 && cur[0]!.node !== next[0]!.node) || common === cur.length) return this.push(loc);
    let i = h.index;
    while (i > 0) {
      const prev = h.entries[i - 1]!.stack;
      if (prev.length === 0 || prev[0]!.node !== next[0]!.node) break;
      if (commonPrefix(prev, next) === prev.length) break;
      i--;
    }
    const before = h.entries.slice(0, i);
    const last = before[before.length - 1];
    if (last && samePath(last.stack, next)) {
      before[before.length - 1] = loc;
      this.setHistory({ entries: before, index: before.length - 1 });
      return;
    }
    const entries = [...before, loc];
    this.setHistory({ entries, index: entries.length - 1 });
  }

  private push(loc: Location): void {
    const h = this.history.peek();
    // Bounded, so a long session does not keep every location it passed through.
    const entries = [...h.entries.slice(0, h.index + 1), loc].slice(-100);
    this.setHistory({ entries, index: entries.length - 1 });
  }

  private replaceTop(loc: Location): void {
    const h = this.history.peek();
    if (h.index < 0) return this.push(loc);
    const entries = [...h.entries];
    entries[h.index] = loc;
    this.setHistory({ entries, index: h.index });
  }

  /** Every change of location goes through here. */
  private setHistory(h: { entries: readonly Location[]; index: number }): void {
    this.history.set(h);
    // The side belongs to the collection it was opened from; going elsewhere closes it.
    const side = this.sideSeg.peek();
    if (side && this.shownId(this.peekLocation().stack) !== side.node) this.sideSeg.set(undefined);
  }
}

/** Whether an entry is, or holds, what is shown. */
function holds(e: Entry): boolean {
  if (e.kind === 'section') return e.current;
  if (e.kind === 'set') return false;
  return e.current || e.within || (e.kind === 'collection' && !!e.state.current());
}

/** Numbers a level's destinations 1 to 9, in order. */
function number(entries: Entry[]): void {
  let k = 0;
  const walk = (list: Entry[]) => {
    for (const e of list) {
      if (e.kind === 'section') walk(e.entries);
      else if (e.kind !== 'set' && k < 9) e.key = ++k;
    }
  };
  walk(entries);
}

/** A sibling's segment in place of `old`: it keeps the page when it is the same kind of thing. */
function siblingSeg(old: Segment, seg: Segment): Segment {
  const same = old.ref?.kind === seg.ref?.kind;
  return { ...seg, ...(same && old.page && !seg.page ? { page: old.page } : {}) };
}

/** A location as a URL-safe string. */
export function encodeLocation(loc: Location): string {
  return encodeURIComponent(JSON.stringify(loc.stack));
}

/** The inverse of encodeLocation; undefined for anything that is not one. */
export function decodeLocation(s: string): Location | undefined {
  try {
    const stack = parseStack(JSON.parse(decodeURIComponent(s)));
    return stack && { stack };
  } catch {
    return undefined;
  }
}

/** A stack read back from JSON, or undefined for anything that is not one. */
function parseStack(v: unknown): Segment[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const str = (x: unknown): x is string => typeof x === 'string';
  const stack: Segment[] = [];
  for (const seg of v) {
    if (!seg || typeof seg !== 'object' || !str(seg.node)) return undefined;
    const out: Segment = { node: seg.node };
    if (seg.page !== undefined) {
      if (!str(seg.page)) return undefined;
      out.page = seg.page;
    }
    if (seg.q && typeof seg.q === 'object') out.q = cleanQuery(seg.q as Query);
    if (seg.ref !== undefined) {
      const r = seg.ref;
      if (!r || !str(r.kind) || !str(r.id)) return undefined;
      out.ref = { kind: r.kind, id: r.id };
      if (str(r.label)) out.ref.label = r.label;
      if (r.params && typeof r.params === 'object') {
        const params: Record<string, string> = {};
        for (const [k, x] of Object.entries(r.params)) if (str(x)) params[k] = x;
        out.ref.params = params;
      }
    }
    stack.push(out);
  }
  return stack;
}

const NOT_TEXT = /^(checkbox|radio|range|color|file|button|submit|reset|image|hidden)$/;

/**
 * Whether a key event's target is a text field, a select or an editable. There a shell takes only
 * the keys a field does not use, and leaves the rest (Ctrl+K, Ctrl+B, Ctrl+1, Ctrl+[ and the like) to the field.
 */
export function typingIn(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  return el.tagName === 'INPUT' && !NOT_TEXT.test((el as HTMLInputElement).type);
}

/** The element a key event started on, inside a shadow root too. */
export const keyTarget = (e: Event): EventTarget | null => e.composedPath?.()[0] ?? e.target;

/** Elements that are a layer of their own: keys inside them are theirs. */
const LAYER = '[role="menu"], [role="dialog"], [role="alertdialog"], [aria-modal="true"]';
/** A layer that holds the keys while it is open, wherever focus is: a modal dialog, a flow, a menu, a sheet. */
const OPEN_LAYER = '[aria-modal="true"], [role="menu"][data-open], [role="dialog"][data-open], [role="alertdialog"][data-open]';

/**
 * Whether a key event is someone else's, so a shell takes no action on it: a handler took it
 * (`defaultPrevented`), it is part of a composition, it started inside a menu or dialog, or a menu, sheet or modal
 * dialog is open. A shell checks this before any key of its own, Escape included.
 */
export function keyTaken(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.isComposing) return true;
  const t = keyTarget(e) as Element | null;
  if (t && typeof t.closest === 'function' && t.closest(LAYER)) return true;
  return typeof document !== 'undefined' && document.querySelector(OPEN_LAYER) !== null;
}

/**
 * Binds ⌘[ and ⌘] (Ctrl elsewhere), Alt+← and Alt+→, the mouse's back and forward buttons, and ⌘1 to ⌘9 on a window
 * or element. Listens in the bubble phase and skips keys `keyTaken` claims or typed into a field. Returns the disposer.
 */
export function bindNavKeys(nav: Nav, target: Pick<Window, 'addEventListener' | 'removeEventListener'> = window): () => void {
  const key = (ev: Event) => {
    const e = ev as KeyboardEvent;
    if (keyTaken(e) || typingIn(keyTarget(e))) return;
    const mod = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey;
    const alt = e.altKey && !e.metaKey && !e.ctrlKey;
    let done = false;
    if (mod && e.key === '[') done = (nav.back(), true);
    else if (mod && e.key === ']') done = (nav.forward(), true);
    else if (alt && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) done = (e.key === 'ArrowLeft' ? nav.back() : nav.forward(), true);
    else if (mod && /^[1-9]$/.test(e.key)) done = nav.putPage(Number(e.key));
    if (done) e.preventDefault();
  };
  const mouse = (ev: Event) => {
    const e = ev as MouseEvent;
    if (e.button !== 3 && e.button !== 4) return;
    e.preventDefault();
    if (e.button === 3) nav.back();
    else nav.forward();
  };
  target.addEventListener('keydown', key);
  target.addEventListener('mouseup', mouse);
  return () => {
    target.removeEventListener('keydown', key);
    target.removeEventListener('mouseup', mouse);
  };
}

/** Subscribes a React component to a `CollectionState` and returns it. */
export function useCollection(state: CollectionState): CollectionState {
  useSyncExternalStore(state.subscribe, state.version, state.version);
  return state;
}
