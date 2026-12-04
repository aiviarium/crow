// The collection query as pure functions: toggles, folders, facets, search, sorting, pinned first, trees and groups.

import type { Tone } from './nav.js';

/** A short mark beside an item's label: "built in", "kept". */
export interface ItemBadge {
  label: string;
  tone?: Tone;
}

/**
 * A short suffix drawn as an icon and a value in place of words: `{ icon: 'users', value: 3, label: '3 members' }`.
 * The label is its name, read by a screen reader and shown in the item's tip. A value of 0 isn't drawn.
 */
export interface ItemMark {
  label: string;
  icon?: string;
  value?: string | number;
  tone?: Tone;
}

/** A fact about an item, a name and its value. */
export interface ItemFact {
  label: string;
  value: string;
}

/**
 * One entry of a collection or a working set. It says what the thing is; each form (a side bar row, a tile, a list
 * row, a table) shows what fits and leaves the rest to the item's tip.
 */
export interface Item {
  id: string;
  label: string;
  icon?: string;
  avatar?: { name: string; src?: string };
  /** Who it is for, such as an issue's assignees: avatars on a board's card. */
  people?: { name: string; src?: string }[];
  /** A short fact beside the label, in words; prefer `marks`, which say it with an icon. */
  meta?: string;
  /** Its subtitle (what a group is for): a second line where there is room. */
  description?: string;
  /** Up to two short suffixes as icons and values: a row draws the first at the end of its name's line, the second at the end of its subtitle's. */
  marks?: ItemMark[];
  /** Marks beside its label. */
  badges?: ItemBadge[];
  /** More about it than a row has room for, shown in its tip and in forms with room. */
  facts?: ItemFact[];
  /** A live state with a tone: running, blocked, failed. Drawn as a mark on its icon, its word in its tip. */
  status?: { tone: Tone; label?: string };
  /** A count, or a dot when true. */
  unread?: boolean | number;
  pinned?: boolean;
  archived?: boolean;
  /** Has changes not saved yet (an open file). */
  dirty?: boolean;
  /** What it opens. Without one, `open` runs instead. */
  ref?: import('./nav.js').Ref;
  open?: () => void;
  menu?: import('./nav.js').MenuItem[];
  /** What filters, sorting and columns read. */
  fields?: Record<string, string | number | boolean | undefined>;
  /** Its children, for a tree. */
  children?: Item[];
}

export interface Query {
  text?: string;
  /** The form the person picked, of those the collection offers (`forms`). */
  form?: CollectionForm;
  folder?: string;
  facets?: Record<string, string[]>;
  /** The toggles that are on. */
  toggles?: string[];
  /** null is the items' own order, chosen. */
  sort?: { key: string; dir: 'asc' | 'desc' } | null;
  group?: string;
}

export type Filter =
  | { kind: 'folder'; id: string; label: string; icon?: string; match?: (it: Item) => boolean }
  | {
      kind: 'facet';
      id: string;
      label: string;
      field: string;
      options?: () => { value: string; label: string }[];
      multi?: boolean;
      /** The item's values, for a field that holds several (assignees, labels); an item matches when one is chosen. */
      values?: (it: Item) => readonly string[];
    }
  | { kind: 'toggle'; id: string; label: string; reveals: (it: Item) => boolean };

export interface SortKey {
  key: string;
  label: string;
  compare?: (a: Item, b: Item) => number;
}

/** One of a grouping's fixed groups: a board's column, shown even while it holds nothing. */
export interface GroupLane {
  /** What `by` gives for the items in it. */
  value: string;
  label: string;
  /** A colour of its own, such as a workflow state's (#4c9aff), drawn as a dot. */
  color?: string;
  icon?: string;
}

export interface Grouping {
  id: string;
  label: string;
  by: (it: Item) => string | undefined;
  order?: (a: string, b: string) => number;
  /**
   * Its groups in order, those with no items too, as a board's columns; items in none of them go last, by their value.
   * It gets the query, so a folder can leave out the lanes it hides, and the collection's thing for one `for` a kind.
   */
  lanes?: (q: Query, target?: import('./nav.js').Ref) => GroupLane[];
}

export interface ItemGroup {
  id: string;
  label: string;
  items: Item[];
  /** What the grouping's `by` gives for its items. */
  value?: string;
  color?: string;
  icon?: string;
}

/** The parts of a collection the query reads. */
export interface QueryShape {
  filters?: Filter[];
  sort?: SortKey[];
  groupBy?: Grouping[];
}

const lower = (s: unknown) => String(s ?? '').toLowerCase();

/** Whether an item is hidden until a toggle that is on reveals it: archived ones, and any a toggle reveals. */
function hidden(it: Item, shape: QueryShape, q: Query): boolean {
  const toggles = (shape.filters ?? []).filter((f): f is Extract<Filter, { kind: 'toggle' }> => f.kind === 'toggle');
  const on = new Set(q.toggles ?? []);
  const revealedBy = toggles.filter((t) => t.reveals(it));
  if (revealedBy.length > 0) return !revealedBy.some((t) => on.has(t.id));
  return !!it.archived;
}

/** The folder the query is in: the one it names, else the first. */
export function folderOf(shape: QueryShape, q: Query): Extract<Filter, { kind: 'folder' }> | undefined {
  const folders = (shape.filters ?? []).filter((f): f is Extract<Filter, { kind: 'folder' }> => f.kind === 'folder');
  return folders.find((f) => f.id === q.folder) ?? folders[0];
}

function matchesText(it: Item, text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t) return true;
  if (lower(it.label).includes(t) || lower(it.meta).includes(t) || lower(it.description).includes(t)) return true;
  return Object.values(it.fields ?? {}).some((v) => typeof v === 'string' && lower(v).includes(t));
}

function matchesFacets(it: Item, shape: QueryShape, q: Query): boolean {
  for (const f of shape.filters ?? []) {
    if (f.kind !== 'facet') continue;
    const want = q.facets?.[f.id];
    if (!want || want.length === 0) continue;
    if (f.values) {
      const has = f.values(it);
      if (!want.some((w) => has.includes(w))) return false;
    } else if (!want.includes(String(it.fields?.[f.field] ?? ''))) return false;
  }
  return true;
}

/** Whether an item passes everything but the folder: toggles, facets and the search. */
function passes(it: Item, shape: QueryShape, q: Query): boolean {
  return !hidden(it, shape, q) && matchesFacets(it, shape, q) && matchesText(it, q.text ?? '');
}

/**
 * Filters a tree: an item stays when it matches, or when one of its descendants does (so a match keeps its way
 * there). Children are filtered the same way.
 */
function filterTree(items: readonly Item[], keep: (it: Item) => boolean): Item[] {
  const out: Item[] = [];
  for (const it of items) {
    const kids = it.children ? filterTree(it.children, keep) : undefined;
    if (keep(it) || (kids && kids.length > 0)) out.push(kids && it.children ? { ...it, children: kids } : it);
  }
  return out;
}

function compareBy(shape: QueryShape, sort: NonNullable<Query['sort']>): (a: Item, b: Item) => number {
  const k = (shape.sort ?? []).find((s) => s.key === sort.key);
  const dir = sort.dir === 'desc' ? -1 : 1;
  if (k?.compare) return (a, b) => dir * k.compare!(a, b);
  const val = (it: Item) => (sort.key === 'label' ? it.label : it.fields?.[sort.key]);
  return (a, b) => {
    const x = val(a);
    const y = val(b);
    if (x === y) return 0;
    if (x === undefined) return 1;
    if (y === undefined) return -1;
    if (typeof x === 'number' && typeof y === 'number') return dir * (x - y);
    return dir * String(x).localeCompare(String(y), undefined, { numeric: true });
  };
}

function sortTree(items: Item[], cmp: ((a: Item, b: Item) => number) | undefined): Item[] {
  // Pinned items first, keeping their order among themselves; then the rest, sorted when a sort is chosen.
  const order = (list: Item[]) => {
    const sorted = cmp ? [...list].sort(cmp) : list;
    return [...sorted.filter((i) => i.pinned), ...sorted.filter((i) => !i.pinned)];
  };
  return order(items).map((it) => (it.children ? { ...it, children: sortTree(it.children, cmp) } : it));
}

/** The items a query shows, in order: filtered by the toggles, the folder, the facets and the search, then sorted. */
export function applyQuery(items: readonly Item[], shape: QueryShape, q: Query): Item[] {
  const folder = folderOf(shape, q);
  const keep = (it: Item) => passes(it, shape, q) && (!folder?.match || folder.match(it));
  const filtered = filterTree(items, keep);
  return sortTree(filtered, q.sort ? compareBy(shape, q.sort) : undefined);
}

/** How many items each folder holds, after the toggles and facets (not the search). */
export function folderCounts(items: readonly Item[], shape: QueryShape, q: Query): Record<string, number> {
  const out: Record<string, number> = {};
  const base = (it: Item) => !hidden(it, shape, q) && matchesFacets(it, shape, q);
  const flat: Item[] = [];
  const walk = (list: readonly Item[]) => {
    for (const it of list) {
      if (base(it)) flat.push(it);
      if (it.children) walk(it.children);
    }
  };
  walk(items);
  for (const f of shape.filters ?? []) {
    if (f.kind !== 'folder') continue;
    out[f.id] = f.match ? flat.filter(f.match).length : flat.length;
  }
  return out;
}

/** The grouping the query picks; a board, which needs one, takes the first when the query picks none. */
export function groupingOf(shape: QueryShape, q: Query, form?: CollectionForm): Grouping | undefined {
  const all = shape.groupBy ?? [];
  return all.find((x) => x.id === q.group) ?? (form === 'board' ? all[0] : undefined);
}

/**
 * The groups of the grouping the query picks: its lanes in order, empty ones too, then any other values; without
 * lanes, the values in the order their first item comes (or `order`).
 */
export function groupItems(items: readonly Item[], shape: QueryShape, q: Query, form?: CollectionForm, target?: import('./nav.js').Ref): ItemGroup[] | undefined {
  const g = groupingOf(shape, q, form);
  if (!g) return undefined;
  const groups = new Map<string, ItemGroup>();
  const lanes = g.lanes?.(q, target) ?? [];
  for (const l of lanes)
    groups.set(l.value, {
      id: `${g.id}:${l.value}`,
      label: l.label,
      value: l.value,
      items: [],
      ...(l.color ? { color: l.color } : {}),
      ...(l.icon ? { icon: l.icon } : {}),
    });
  for (const it of items) {
    const value = g.by(it) ?? '';
    let grp = groups.get(value);
    if (!grp) groups.set(value, (grp = { id: `${g.id}:${value}`, label: value || 'Other', value, items: [] }));
    grp.items.push(it);
  }
  const list = [...groups.values()];
  if (g.order && !lanes.length) list.sort((a, b) => g.order!(a.label, b.label));
  return list;
}

/** The facet values to offer: the facet's own options, else every value its field takes, sorted. */
export function facetOptions(items: readonly Item[], f: Extract<Filter, { kind: 'facet' }>): { value: string; label: string }[] {
  if (f.options) return f.options();
  const seen = new Set<string>();
  const walk = (list: readonly Item[]) => {
    for (const it of list) {
      if (f.values) for (const v of f.values(it)) seen.add(v);
      const v = f.values ? undefined : it.fields?.[f.field];
      if (v !== undefined && v !== '') seen.add(String(v));
      if (it.children) walk(it.children);
    }
  };
  walk(items);
  return [...seen].sort((a, b) => a.localeCompare(b)).map((value) => ({ value, label: value }));
}

/** Every item of a tree, depth first. */
export function flatten(items: readonly Item[]): Item[] {
  const out: Item[] = [];
  const walk = (list: readonly Item[]) => {
    for (const it of list) {
      out.push(it);
      if (it.children) walk(it.children);
    }
  };
  walk(items);
  return out;
}

/** A query with nothing set, for comparing and storing. */
export function cleanQuery(q: Query): Query {
  const out: Query = {};
  if (q.text?.trim()) out.text = q.text;
  if (q.folder) out.folder = q.folder;
  const facets = Object.fromEntries(Object.entries(q.facets ?? {}).filter(([, v]) => v.length > 0));
  if (Object.keys(facets).length > 0) out.facets = facets;
  if (q.toggles && q.toggles.length > 0) out.toggles = [...q.toggles];
  if (q.sort !== undefined) out.sort = q.sort;
  if (q.group) out.group = q.group;
  if (q.form) out.form = q.form;
  return out;
}

/** Whether a query narrows the items at all (search, a folder other than the first, facets or toggles). */
export function narrowed(shape: QueryShape, q: Query): boolean {
  const first = folderOf(shape, {});
  return !!q.text?.trim() || (!!q.folder && q.folder !== first?.id) || Object.values(q.facets ?? {}).some((v) => v.length > 0) || (q.toggles?.length ?? 0) > 0;
}

export type CollectionForm = 'list' | 'table' | 'tiles' | 'board';

/** Where a collection is drawn: the stage, beside it (the side segment), or inside the navigation. */
export type CollectionPlace = 'stage' | 'side' | 'nav';

/**
 * How a collection lays out. A collection is part of the navigation, so the shell decides from the layout and the
 * place: tiles in the immersive stage, a table in the workbench's, a list beside the stage or in the navigation. A
 * collection's own `layout` still wins, but first-party collections leave it unset; a board is the exception, since
 * its lanes are what the items mean. A collection with `forms` lets the person pick one of them (`query.form`) on the
 * stage, and starts on the first.
 */
export function formFor(
  node: { layout?: CollectionForm; forms?: readonly CollectionForm[] },
  where: { layout?: string; place?: CollectionPlace; query?: Query } = {},
): CollectionForm {
  const picked = where.query?.form;
  if (picked && node.forms?.includes(picked) && where.place !== 'side' && where.place !== 'nav') return picked;
  if (node.layout) return node.layout;
  if (where.place === 'side' || where.place === 'nav') return 'list';
  if (node.forms?.length) return node.forms[0]!;
  if (where.layout === 'immersive') return 'tiles';
  if (where.layout === 'workbench') return 'table';
  return 'list';
}
