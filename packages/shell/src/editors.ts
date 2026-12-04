// The workbench's editor area as data: groups of tabs, tiled by splits. Every function here is pure and returns a new
// state; editor-area.tsx draws it and keeps it in step with the navigation. The focused group's active tab is the
// location: navigating changes that tab, and focusing another tab moves the location to it.
//
// A tab opened by navigating is a preview: the next place opened in the group from the same side replaces it, so
// browsing does not pile up tabs, and browsing the right rail does not take the tab the left side bar opened. It is kept (made a normal tab) by double-clicking it, by Keep open, by pinning, or by dragging it. Pinned
// tabs sit first, show only their icon, and survive Close others and Close to the right.

import type { Segment } from '@crow/kit/nav.js';

export interface Tab {
  /** The place, without its page or query: one tab per thing or page. */
  key: string;
  label: string;
  icon?: string;
  /** Where it is, for the tooltip and to tell tabs with the same name apart: the labels above it. */
  path?: string[];
  /** The location, with the page it was last on. */
  stack: Segment[];
  preview?: boolean;
  /** The side a preview was opened from: only a place opened from that side replaces it. Unset is the left. */
  from?: From;
  pinned?: boolean;
}

/** The side of the workbench a place was opened from: its activity bar and side bar, or the right ones. */
export type From = 'left' | 'right';

export interface Group {
  id: string;
  tabs: Tab[];
  active?: string;
  /**
   * A new tab is open: the group shows home, and the next place opened there becomes a tab of its own. `active` is
   * kept, so closing the new tab goes back to it.
   */
  blank?: boolean;
  /** A group at that edge of the editors that places preferring a split open into, when opened from that side. */
  dock?: From;
}

/**
 * How a place opens: in the preview (the default), as a tab of its own, in a new group beside the focused one, or in
 * the group docked at the edge it was opened from (`split`, for a place that prefers it).
 */
export type OpenAs = 'preview' | 'tab' | 'side' | 'split';

/** Two tiles side by side (`row`) or above each other (`col`); `ratio` is the first one's share, 0.5 when unset. */
export type Split = { id: string; dir: 'row' | 'col'; a: Tile; b: Tile; ratio?: number };
export type Tile = { group: string } | Split;

export interface Editors {
  groups: Record<string, Group>;
  tile: Tile;
  focus: string;
  /** For new group ids. */
  seq: number;
}

export type Side = 'left' | 'right' | 'up' | 'down';

export const emptyEditors = (): Editors => ({ groups: { g1: { id: 'g1', tabs: [] } }, tile: { group: 'g1' }, focus: 'g1', seq: 1 });

const isSplit = (t: Tile): t is Split => 'dir' in t;

/** The groups in reading order: left to right, top to bottom. */
export function groupOrder(t: Tile): string[] {
  return isSplit(t) ? [...groupOrder(t.a), ...groupOrder(t.b)] : [t.group];
}

function withGroup(e: Editors, g: Group): Editors {
  return { ...e, groups: { ...e.groups, [g.id]: g } };
}

/**
 * Gives each tab the name, icon and path its place has now, as `live` reads them (undefined where it can't tell, as
 * for a place whose module isn't loaded). The same state comes back when nothing changed.
 */
export function relabel(e: Editors, live: (t: Tab) => Pick<Tab, 'label' | 'icon' | 'path'> | undefined): Editors {
  let changed = false;
  const groups: Record<string, Group> = {};
  for (const [id, g] of Object.entries(e.groups)) {
    let tabsChanged = false;
    const tabs = g.tabs.map((t) => {
      const now = live(t);
      if (!now) return t;
      const same = now.label === t.label && now.icon === t.icon && (now.path ?? []).join('\u0000') === (t.path ?? []).join('\u0000');
      if (same) return t;
      tabsChanged = true;
      const { icon: _icon, path: _path, ...rest } = t;
      return { ...rest, label: now.label, ...(now.icon ? { icon: now.icon } : {}), ...(now.path ? { path: now.path } : {}) };
    });
    groups[id] = tabsChanged ? { ...g, tabs } : g;
    changed ||= tabsChanged;
  }
  return changed ? { ...e, groups } : e;
}

/** Pinned tabs first, keeping each kind's order. */
function ordered(tabs: Tab[]): Tab[] {
  return [...tabs.filter((t) => t.pinned), ...tabs.filter((t) => !t.pinned)];
}

/** Takes a group out of the tiling; its sibling takes the parent split's place. */
function removeTile(t: Tile, id: string): Tile | undefined {
  if (!isSplit(t)) return t.group === id ? undefined : t;
  const a = removeTile(t.a, id);
  const b = removeTile(t.b, id);
  if (!a) return b;
  if (!b) return a;
  return { ...t, a, b };
}

/** Puts `fresh` next to group `at` on `side`. */
function insertTile(t: Tile, at: string, fresh: string, side: Side, id: string): Tile {
  if (isSplit(t)) return { ...t, a: insertTile(t.a, at, fresh, side, id), b: insertTile(t.b, at, fresh, side, id) };
  if (t.group !== at) return t;
  const dir = side === 'left' || side === 'right' ? 'row' : 'col';
  const first = side === 'left' || side === 'up';
  return { id, dir, a: first ? { group: fresh } : t, b: first ? t : { group: fresh } };
}

/** Drops a group that has no tabs left, unless it is the only one. Focus moves to a neighbour. */
function prune(e: Editors, id: string): Editors {
  const g = e.groups[id];
  const order = groupOrder(e.tile);
  if (!g || g.tabs.length > 0 || order.length < 2) return e;
  const tile = removeTile(e.tile, id)!;
  const { [id]: _gone, ...groups } = e.groups;
  const i = order.indexOf(id);
  const focus = e.focus === id ? (order[i - 1] ?? order[i + 1]!) : e.focus;
  // The group left alone is the editors, docked nowhere.
  if (order.length === 2) {
    const { dock: _dock, ...last } = groups[focus]!;
    return { ...e, groups: { [focus]: last }, tile, focus };
  }
  return { ...e, groups, tile, focus };
}

/**
 * The location became `place` in the focused group. An open tab for it is updated (its page, its name) and made
 * active. Otherwise it opens as `as` says: by default it takes the group's preview tab, or opens as a preview after
 * the active tab; `tab` (or a new tab waiting for it) opens it kept after the active tab; `side` opens it in a new
 * group at the right of the focused one. `undefined` is home: the group shows home with its tabs as they were.
 * `from` names the side of the workbench it was opened from, when it was: a preview is replaced only from its own side.
 */
export function visit(e: Editors, place: Tab | undefined, as: OpenAs = 'preview', from?: From): Editors {
  const edge = from ?? 'left';
  const g = e.groups[e.focus];
  if (!g) return e;
  if (!place) return withGroup(e, { ...g, blank: true });
  if (as === 'side') return beside(e, place);
  if (as === 'split') return docked(e, place, edge);
  const at = g.tabs.findIndex((t) => t.key === place.key);
  if (at >= 0) {
    // Asked for as a tab of its own, an open preview of it is kept.
    const tabs = g.tabs.map((t, i) =>
      i === at ? { ...t, label: place.label, icon: place.icon, path: place.path, stack: place.stack, ...(as === 'tab' ? { preview: false } : {}) } : t,
    );
    return withGroup(e, { ...g, tabs, active: place.key, blank: false });
  }
  // Opened from one side, a place doesn't go into the group docked at the other.
  if (from && g.dock && g.dock !== from) {
    const other = groupOrder(e.tile).find((id) => e.groups[id]!.dock !== g.dock);
    if (other) return visit({ ...e, focus: other }, place, as, from);
  }
  const own = as === 'tab' || !!g.blank;
  const fresh: Tab = { ...place, preview: !own, pinned: false, ...(!own && edge !== 'left' ? { from: edge } : {}) };
  const previewAt = own ? -1 : g.tabs.findIndex((t) => t.preview && (t.from ?? 'left') === edge);
  let tabs: Tab[];
  if (previewAt >= 0) tabs = g.tabs.map((t, i) => (i === previewAt ? fresh : t));
  else {
    const activeAt = g.tabs.findIndex((t) => t.key === g.active);
    tabs = [...g.tabs];
    tabs.splice(activeAt >= 0 ? activeAt + 1 : tabs.length, 0, fresh);
  }
  return withGroup(e, { ...g, tabs: ordered(tabs), active: place.key, blank: false });
}

/**
 * Opens a place in the group docked at the `from` edge of the editors, as its preview, making that group at the
 * edge when there is none. A place open in any group already is shown there.
 */
function docked(e: Editors, place: Tab, from: From): Editors {
  const open = groupOrder(e.tile).find((id) => e.groups[id]!.tabs.some((t) => t.key === place.key));
  const dock = open ?? Object.values(e.groups).find((g) => g.dock === from)?.id;
  if (dock) return visit({ ...e, focus: dock }, place, 'preview', from);
  const seq = e.seq + 1;
  const id = `g${seq}`;
  const fresh: Group = { id, tabs: [{ ...place, preview: true, pinned: false, ...(from !== 'left' ? { from } : {}) }], active: place.key, dock: from };
  const edge: Tile = { group: id };
  const tile: Split = from === 'right' ? { id: `s${seq}`, dir: 'row', a: e.tile, b: edge } : { id: `s${seq}`, dir: 'row', a: edge, b: e.tile };
  return { ...e, seq, focus: id, groups: { ...e.groups, [id]: fresh }, tile };
}

/** Opens a place in a new group at the right of the focused one, and focuses it. */
function beside(e: Editors, place: Tab): Editors {
  const seq = e.seq + 1;
  const id = `g${seq}`;
  const fresh: Group = { id, tabs: [{ ...place, preview: false, pinned: false }], active: place.key };
  return { ...e, seq, focus: id, groups: { ...e.groups, [id]: fresh }, tile: insertTile(e.tile, e.focus, id, 'right', `s${seq}`) };
}

/** Opens a new tab in a group: it shows home until a place is opened there, which becomes its own tab. */
export function newTab(e: Editors, group: string): Editors {
  const g = e.groups[group];
  return g ? { ...withGroup(e, { ...g, blank: true }), focus: group } : e;
}

/** Closes a group's new tab: it shows its active tab again. */
export function closeBlank(e: Editors, group: string): Editors {
  const g = e.groups[group];
  if (!g?.blank) return e;
  const next = withGroup(e, { ...g, blank: false });
  return g.tabs.length ? next : prune(next, group);
}

function editTab(e: Editors, group: string, key: string, edit: (t: Tab) => Tab): Editors {
  const g = e.groups[group];
  if (!g) return e;
  return withGroup(e, { ...g, tabs: ordered(g.tabs.map((t) => (t.key === key ? edit(t) : t))) });
}

export const keep = (e: Editors, group: string, key: string): Editors => editTab(e, group, key, ({ from: _from, ...t }) => ({ ...t, preview: false }));

export const pin = (e: Editors, group: string, key: string, on: boolean): Editors =>
  editTab(e, group, key, (t) => ({ ...t, pinned: on, preview: false }));

export function activate(e: Editors, group: string, key: string): Editors {
  const g = e.groups[group];
  if (!g || !g.tabs.some((t) => t.key === key)) return e;
  return { ...withGroup(e, { ...g, active: key, blank: false }), focus: group };
}

export function focusGroup(e: Editors, group: string): Editors {
  return e.groups[group] ? { ...e, focus: group } : e;
}

/** Closes tabs of a group; the active one, if closed, gives way to its right neighbour, else its left. */
function closeWhere(e: Editors, group: string, gone: (t: Tab, i: number, g: Group) => boolean): Editors {
  const g = e.groups[group];
  if (!g) return e;
  const tabs = g.tabs.filter((t, i) => !gone(t, i, g));
  let active = g.active;
  if (active && !tabs.some((t) => t.key === active)) {
    const was = g.tabs.findIndex((t) => t.key === active);
    const right = g.tabs.slice(was + 1).find((t) => tabs.includes(t));
    const left = [...g.tabs.slice(0, was)].reverse().find((t) => tabs.includes(t));
    active = (right ?? left)?.key;
  }
  return prune(withGroup(e, { ...g, tabs, active }), group);
}

export const close = (e: Editors, group: string, key: string): Editors => closeWhere(e, group, (t) => t.key === key);

/** Closes the tabs of every group that `gone` picks. */
export function closeEverywhere(e: Editors, gone: (t: Tab) => boolean): Editors {
  let next = e;
  for (const id of groupOrder(e.tile)) if (next.groups[id]?.tabs.some(gone)) next = closeWhere(next, id, gone);
  return next;
}

export const closeOthers = (e: Editors, group: string, key: string): Editors => closeWhere(e, group, (t) => t.key !== key && !t.pinned);

export function closeRight(e: Editors, group: string, key: string): Editors {
  const at = e.groups[group]?.tabs.findIndex((t) => t.key === key) ?? -1;
  return closeWhere(e, group, (t, i) => i > at && !t.pinned);
}

export const closeAll = (e: Editors, group: string): Editors => closeWhere(e, group, () => true);

/**
 * Moves a tab to `index` in group `to` (the same group to reorder). A tab moved to a group that has the same place
 * open replaces that one. The tab becomes active where it lands, and kept.
 */
export function move(e: Editors, from: string, key: string, to: string, index: number): Editors {
  const src = e.groups[from];
  const dst = e.groups[to];
  const tab = src?.tabs.find((t) => t.key === key);
  if (!src || !dst || !tab) return e;
  const moved: Tab = { ...tab, preview: false };
  if (from === to) {
    const rest = src.tabs.filter((t) => t.key !== key);
    const at = Math.max(0, Math.min(index > src.tabs.indexOf(tab) ? index - 1 : index, rest.length));
    rest.splice(at, 0, moved);
    return { ...withGroup(e, { ...src, tabs: ordered(rest), active: key }), focus: to };
  }
  const left = closeWhere({ ...e, focus: e.focus }, from, (t) => t.key === key);
  const target = left.groups[to]!;
  const tabs = target.tabs.filter((t) => t.key !== key);
  tabs.splice(Math.max(0, Math.min(index, tabs.length)), 0, moved);
  return { ...withGroup(left, { ...target, tabs: ordered(tabs), active: key }), focus: to };
}

/**
 * Opens a tab of `group` in a new group on `side` of group `beside` (its own by default). `copy` keeps it in the old
 * group too (Split right); otherwise it moves (dragged to an edge). The new group is focused.
 */
export function split(e: Editors, group: string, key: string, side: Side, copy: boolean, beside: string = group): Editors {
  const g = e.groups[group];
  const tab = g?.tabs.find((t) => t.key === key);
  if (!g || !tab || !e.groups[beside]) return e;
  // A group's only tab dragged to its own edge would leave it empty where it was: nothing changes.
  if (!copy && beside === group && g.tabs.length === 1) return e;
  const seq = e.seq + 1;
  const id = `g${seq}`;
  const fresh: Group = { id, tabs: [{ ...tab, preview: false, pinned: false }], active: key };
  let next: Editors = { ...e, seq, groups: { ...e.groups, [id]: fresh }, tile: insertTile(e.tile, beside, id, side, `s${seq}`) };
  if (!copy) next = closeWhere(next, group, (t) => t.key === key);
  return { ...next, focus: id };
}

/** Moves the line between a split's two tiles: `ratio` is the first one's share, kept between 0.15 and 0.85. */
export function resize(e: Editors, id: string, ratio: number): Editors {
  const r = Math.max(0.15, Math.min(0.85, ratio));
  const walk = (t: Tile): Tile => (isSplit(t) ? (t.id === id ? { ...t, ratio: r } : { ...t, a: walk(t.a), b: walk(t.b) }) : t);
  return { ...e, tile: walk(e.tile) };
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Where each group and each split's line go, as fractions of the area: groups are drawn side by side in one layer,
 * so splitting or joining moves a group without drawing it anew.
 */
export function boxes(t: Tile, box: Box = { x: 0, y: 0, w: 1, h: 1 }): { groups: { id: string; box: Box }[]; lines: { split: Split; box: Box }[] } {
  if (!isSplit(t)) return { groups: [{ id: t.group, box }], lines: [] };
  const r = t.ratio ?? 0.5;
  const [a, b]: [Box, Box] =
    t.dir === 'row'
      ? [{ ...box, w: box.w * r }, { ...box, x: box.x + box.w * r, w: box.w * (1 - r) }]
      : [{ ...box, h: box.h * r }, { ...box, y: box.y + box.h * r, h: box.h * (1 - r) }];
  const ka = boxes(t.a, a);
  const kb = boxes(t.b, b);
  return { groups: [...ka.groups, ...kb.groups], lines: [{ split: t, box }, ...ka.lines, ...kb.lines] };
}

/** The group next to `group` in reading order, in a direction (-1 before, 1 after). */
export function neighbour(e: Editors, group: string, dir: -1 | 1): string | undefined {
  const order = groupOrder(e.tile);
  return order[order.indexOf(group) + dir];
}

/** Puts a group's tabs into its neighbour and closes it. */
export function joinGroup(e: Editors, group: string): Editors {
  const into = neighbour(e, group, -1) ?? neighbour(e, group, 1);
  const g = e.groups[group];
  if (!into || !g) return e;
  const dst = e.groups[into]!;
  const tabs = ordered([...dst.tabs, ...g.tabs.filter((t) => !dst.tabs.some((d) => d.key === t.key))]);
  const merged = withGroup(e, { ...dst, tabs, active: g.active ?? dst.active });
  return { ...prune(withGroup(merged, { ...g, tabs: [] }), group), focus: into };
}

/** The active tab of the focused group: what the location should be. None while a new tab shows home. */
export function focused(e: Editors): Tab | undefined {
  const g = e.groups[e.focus];
  return g && !g.blank ? g.tabs.find((t) => t.key === g.active) : undefined;
}

/** Reads a saved state, dropping anything malformed. */
export function readEditors(raw: string | null): Editors {
  try {
    const v = JSON.parse(raw ?? '') as Editors;
    if (!v || typeof v !== 'object' || !v.groups || !v.tile || typeof v.focus !== 'string') return emptyEditors();
    const order = groupOrder(v.tile);
    if (!order.length || order.some((id) => !v.groups[id] || !Array.isArray(v.groups[id]!.tabs))) return emptyEditors();
    for (const id of order) for (const t of v.groups[id]!.tabs) if (typeof t.key !== 'string' || !Array.isArray(t.stack)) return emptyEditors();
    return { ...v, focus: v.groups[v.focus] ? v.focus : order[0]!, seq: Number(v.seq) || order.length };
  } catch {
    return emptyEditors();
  }
}
