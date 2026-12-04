/// <reference lib="dom" />
// The workbench's editor area: groups of tabs, tiled side by side and above each other. The model is editors.ts; this
// draws it and keeps it in step with the navigation. The focused group shows the location, with the history and the
// page's actions in its tab bar, and the layers; the others show what their active tab was on, and a pointer down in one focuses it first, so a click there
// lands on the same thing it would have hit.
//
// Tabs open as previews and are kept by a double-click, by Keep open, by pinning or by dragging them. A tab is dragged
// along its strip to reorder it, onto another strip to move it, and onto the edge of a group to split it off; the
// centre of another group takes it in. Right-click, the menu key or Shift+F10 on a tab opens its menu.

import { memo, useEffect, useRef, useState, type DragEvent, type ReactElement, type ReactNode } from 'react';
import { cx } from '@crow/kit/common.js';
import { cell, useCell } from '@crow/kit/cell.js';
import { Layers, ShownView, SideView } from '@crow/kit/area.js';
import { HeadActions, ICON, PageHeadSlots, ToolHost, useElementWidth, type PlacedTool } from '@crow/kit/page-head.js';
import { Icon, IconButton, Menu, splitActions } from '@crow/kit/kit.js';
import type { ActionItem } from '@crow/kit/types.js';
import { itemMenu, menuExtras } from '@crow/kit/menus.js';
import { keyTaken, keyTarget, typingIn, type Entry, type MenuItem, type Segment } from '@crow/kit/nav.js';
import { root, useNav } from '@crow/kit/root.js';
import { usePaneHead } from './pane-head.js';
import { stackKey } from './recent.js';
import {
  activate,
  boxes,
  close,
  closeBlank,
  closeAll,
  closeOthers,
  closeRight,
  focused,
  focusGroup,
  groupOrder,
  joinGroup,
  keep,
  move,
  neighbour,
  newTab,
  pin,
  relabel,
  closeEverywhere,
  emptyEditors,
  readEditors,
  resize,
  split,
  visit,
  type Box,
  type Editors,
  type From,
  type Group,
  type OpenAs,
  type Side,
  type Split,
  type Tab,
} from './editors.js';

const nav = root.nav;
const KEY = 'sparrow.ui.editors';

function load(): Editors {
  try {
    return readEditors(localStorage.getItem(KEY));
  } catch {
    return readEditors(null);
  }
}

function save(e: Editors): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(e));
  } catch {}
}

/** The editor area's state, kept on the device and while the page lives, so a layout switch finds it as it was. */
export const editors = cell<Editors>(load());

/**
 * Each workspace has tabs of its own, so places of one never mix with another's: `editors` holds the tabs of the
 * workspace the location is in (`''` outside any), and the others wait on this shelf, the most recent first.
 */
const SHELF = 'sparrow.ui.editors.shelf';
const SHELF_MAX = 24;
interface Shelf {
  key: string;
  sets: Record<string, Editors>;
  order: string[];
}
function loadShelf(): Shelf {
  try {
    const v = JSON.parse(localStorage.getItem(SHELF) || '{}') as Partial<Shelf>;
    const sets: Record<string, Editors> = {};
    for (const [k, e] of Object.entries(v.sets ?? {})) sets[k] = readEditors(JSON.stringify(e));
    return { key: typeof v.key === 'string' ? v.key : '', sets, order: Array.isArray(v.order) ? v.order.filter((k) => typeof k === 'string' && sets[k]) : [] };
  } catch {
    return { key: '', sets: {}, order: [] };
  }
}
const shelf: Shelf = loadShelf();

/** Forgets every workspace's tabs and starts the editors empty, as on a new device. */
export function resetEditors(): void {
  Object.assign(shelf, { key: '', sets: {}, order: [] });
  editors.set(emptyEditors());
}
function saveShelf(): void {
  try {
    localStorage.setItem(SHELF, JSON.stringify(shelf));
  } catch {}
}

/** The workspace a location's tabs belong to. */
export const workspaceOf = (stack: readonly Segment[]): string => nav.workspace(stack)?.key ?? '';

/**
 * A place of the app itself rather than of a scope: a root-level node that `configure`s (Settings). Opened from a
 * workspace it is a tab of that workspace, and the workspace stays.
 */
export const appWide = (stack: readonly Segment[]): boolean => !!stack.length && nav.node(stack[0]!.node)?.purpose === 'configure';

/** The workspace the tabs are of, as the location of the workspace itself, while an app-wide place is shown in it. */
export function heldScope(): Segment[] | undefined {
  return shelf.key && scopeRoot && workspaceOf(scopeRoot) === shelf.key && appWide(nav.location().stack) ? scopeRoot : undefined;
}

/** Runs a move so that what it opens gets a tab of its own, as a middle-click would; `el` is what it was asked from. */
export function openInTab(move: () => void, el?: Element): void {
  const before = nav.location();
  pendingAs = 'tab';
  acting = sideOf(el ?? null);
  try {
    move();
  } finally {
    acting = undefined;
  }
  if (nav.location() === before) pendingAs = undefined;
}

/** Leaves the workspace for the hub's own tabs, back to the place last shown there (or home). */
export function leaveWorkspace(): void {
  toWorkspace('');
  commit(editors.peek());
}

/** Puts the current tabs on the shelf and takes out the workspace's, or a fresh set for one not seen yet. */
export function toWorkspace(key: string): void {
  if (key === shelf.key) return;
  shelf.sets[shelf.key] = editors.peek();
  shelf.order = [shelf.key, ...shelf.order.filter((k) => k !== shelf.key && k !== key)];
  for (const k of shelf.order.splice(SHELF_MAX)) delete shelf.sets[k];
  // A set holds only places of its own scope and the app's own, so tabs never travel from one to another (saved sets
  // from before workspaces had them mixed).
  const next = closeEverywhere(shelf.sets[key] ?? emptyEditors(), (t) => !!nav.node(t.stack[0]?.node ?? '') && !appWide(t.stack) && workspaceOf(t.stack) !== key);
  delete shelf.sets[key];
  shelf.key = key;
  editors.set(next);
  save(next);
  saveShelf();
}

const plain = (stack: readonly Segment[]): Segment[] => stack.map(({ q: _q, ...x }) => x);
const same = (a: readonly Segment[], b: readonly Segment[]) => JSON.stringify(plain(a)) === JSON.stringify(plain(b));

const pageOf = (entries: readonly Entry[]): Entry | undefined => {
  for (const e of entries) {
    const hit = e.kind === 'section' ? pageOf(e.entries) : e.kind !== 'set' && e.current ? e : undefined;
    if (hit) return hit;
  }
  return undefined;
};

/**
 * The location as a tab: one per thing or page. On a workspace itself each of its pages is a tab of its own, named by
 * the page (its home by the workspace), since the workspace has the tabs to itself.
 */
function placeOf(stack: readonly Segment[]): Tab | undefined {
  if (!stack.length) return undefined;
  const i = stack.length - 1;
  const ws = nav.workspace(stack);
  const page = ws && ws.depth === i ? pageOf(ws.level.entries) : undefined;
  if (ws && page && page.kind !== 'section' && page.kind !== 'set') {
    const home = page.purpose === 'home';
    const icon = home ? ws.icon : page.icon;
    return {
      key: `${stackKey(stack)}#${page.id}`,
      label: home ? ws.title : page.label,
      ...(icon ? { icon } : {}),
      path: stack.map((_, j) => nav.labelAt(stack, j)).slice(0, home ? -1 : undefined),
      stack: plain(stack),
    };
  }
  const icon = nav.iconAt(stack, i);
  return {
    key: stackKey(stack),
    label: nav.labelAt(stack, i),
    ...(icon ? { icon } : {}),
    path: stack.slice(0, -1).map((_, j) => nav.labelAt(stack, j)),
    stack: plain(stack),
  };
}

/**
 * A tab's place as the navigation names it now: undefined while that can't be told (its module isn't loaded, or a
 * thing isn't among its collection's items and its ref carries no name), so the tab keeps the name it has.
 */
function livePlace(t: Tab): Tab | undefined {
  const last = t.stack[t.stack.length - 1];
  if (!last || !nav.node(last.node)) return undefined;
  const place = placeOf(t.stack);
  if (!place || place.key !== t.key) return undefined;
  if (last.ref && place.label === last.ref.id && !last.ref.label) return undefined;
  return place;
}

/** The node a location shows: on a workspace, its page shown; else the last thing's page, or the last node. */
function shownNode(stack: readonly Segment[]): string | undefined {
  const i = stack.length - 1;
  if (i < 0) return undefined;
  const ws = nav.workspace(stack);
  const page = ws && ws.depth === i ? pageOf(ws.level.entries) : undefined;
  if (page && page.kind !== 'section' && page.kind !== 'set') return page.id;
  return stack[i]!.page ?? stack[i]!.node;
}

/** Puts a new state in place and moves the location to its focused tab, or home when the focused group has none. */
export function commit(next: Editors): void {
  editors.set(next);
  save(next);
  const t = focused(next);
  const here = nav.location().stack;
  if (t) {
    if (!same(here, t.stack)) {
      if (nav.node(t.stack[0]?.node ?? '')) nav.restore({ stack: t.stack });
      else root.overlays.toast({ title: `${t.label} is not available on this hub` });
    }
  } else if (shelf.key && scopeRoot && workspaceOf(scopeRoot) === shelf.key) {
    // The last tab of a workspace closed: the location stays in the workspace, at the workspace itself, and the
    // editors show its home until a place of it is opened.
    holding = JSON.stringify(plain(scopeRoot));
    if (!same(here, scopeRoot)) nav.restore({ stack: scopeRoot });
  } else if (here.length) nav.home();
}

/** The workspace the location was last in, as a location of the workspace itself (no page): where an empty one stays. */
let scopeRoot: Segment[] | undefined;
/** Set while a workspace is shown with no tabs: its location is not made a tab until the location moves on. */
let holding: string | undefined;

function rootOf(stack: readonly Segment[]): Segment[] | undefined {
  const ws = nav.workspace(stack);
  if (!ws) return undefined;
  return plain(stack.slice(0, ws.depth + 1)).map((x, i) => (i === ws.depth ? { node: x.node, ...(x.ref ? { ref: x.ref } : {}) } : x));
}

const edit = (f: (e: Editors) => Editors) => commit(f(editors.peek()));

/** The first destination of the root level: what the area opens on when nothing was open. */
function firstDestination(entries: readonly Entry[]): string | undefined {
  for (const e of entries) {
    if (e.kind === 'section') {
      const id = firstDestination(e.entries);
      if (id) return id;
    } else if (e.kind !== 'set') return e.id;
  }
  return undefined;
}

/** What a tab or a group is being dragged, while it is: a drag's data can't be read before the drop. */
let dragging: { group: string; key: string } | undefined;
const MIME = 'application/x-crow-tab';

/** How the next place opened opens: set around a middle-click, a Ctrl+click or "Open in new tab", then used once. */
let pendingAs: OpenAs | undefined;

/** The side the next place opened was opened from, when a click or key there moved the location; used once. */
let pendingFrom: From | undefined;

/** The side of the click or key being handled, while it is: each location change takes it as `pendingFrom`. */
let acting: From | undefined;

/**
 * A click or key in a page (a row of its list) is being handled: the place it opens is a tab after the page's, and the
 * page's preview tab is kept, so opening from a list never takes the list's tab.
 */
let actingInPage = false;
let pendingKeep = false;

/** The side of the workbench an element is on: the activity bar and side bar, or the right rail and side bar. */
function sideOf(el: Element | null): From | undefined {
  if (el?.closest('.sp-bench__activity--right, .sp-bench__right')) return 'right';
  if (el?.closest('.sp-bench__activity, .sp-bench__side')) return 'left';
  return undefined;
}

/** What opens a place when clicked: the side bar's rows, a collection's items, the home's tiles. */
const OPENER = [
  '.sp-side__open',
  '.sp-nav-set__open',
  '[data-part="nav-level"] button:not(.sp-side__up):not([data-part="menu"])',
  '[data-part="nav-collection"] button:not([data-part="menu"])',
  '[data-part="table"] tbody tr[data-key]',
  '[data-part="list-row"]',
].join(', ');

function openerAt(target: Element | null): HTMLElement | undefined {
  if (!target?.closest('.sp-bench') || target.closest('.sp-egroup__bar, input, textarea, select, [contenteditable="true"]')) return undefined;
  return target.closest<HTMLElement>(OPENER) ?? undefined;
}

/**
 * Opens what `el` opens as a tab of its own, or in a new group beside: it is clicked with the way to open waiting, and
 * the location change it makes uses it. A thing that opened beside its list (one page) is opened whole instead.
 */
function openAs(el: HTMLElement, as: OpenAs): void {
  const before = nav.location();
  const side = nav.side();
  pendingAs = as;
  el.click();
  if (nav.location() === before && nav.side() !== side && nav.side()?.ref) nav.expandSide();
  if (nav.location() !== before) return;
  pendingAs = undefined;
  // It is what is shown already: to the side is the shown tab in a group of its own; a tab of its own it has.
  if (as === 'side' && (el.matches('[aria-current="page"]') || el.closest('[data-current]'))) {
    const s = editors.peek();
    const t = focused(s);
    if (t) commit(split(s, s.focus, t.key, 'right', true));
  }
}

function tabMenu(g: Group, t: Tab, e: Editors): MenuItem[] {
  const i = g.tabs.indexOf(t);
  const many = groupOrder(e.tile).length > 1;
  const items: MenuItem[] = [
    { label: 'Close', icon: 'x', group: 'close', run: () => edit((s) => close(s, g.id, t.key)) },
    { label: 'Close others', group: 'close', disabled: g.tabs.every((x) => x === t || x.pinned), run: () => edit((s) => closeOthers(s, g.id, t.key)) },
    { label: 'Close to the right', group: 'close', disabled: !g.tabs.slice(i + 1).some((x) => !x.pinned), run: () => edit((s) => closeRight(s, g.id, t.key)) },
    { label: 'Close all', group: 'close', run: () => edit((s) => closeAll(s, g.id)) },
  ];
  if (t.preview) items.push({ label: 'Keep open', group: 'keep', run: () => edit((s) => keep(s, g.id, t.key)) });
  items.push({ label: t.pinned ? 'Unpin' : 'Pin', icon: 'pin', group: 'keep', run: () => edit((s) => pin(s, g.id, t.key, !t.pinned)) });
  items.push(
    { label: 'Split right', icon: 'columns-2', group: 'split', run: () => edit((s) => split(s, g.id, t.key, 'right', true)) },
    { label: 'Split down', icon: 'panel-bottom', group: 'split', run: () => edit((s) => split(s, g.id, t.key, 'down', true)) },
  );
  if (many) {
    const prev = neighbour(e, g.id, -1);
    const next = neighbour(e, g.id, 1);
    if (prev) items.push({ label: 'Move to the previous group', group: 'move', run: () => edit((s) => move(s, g.id, t.key, prev, s.groups[prev]!.tabs.length)) });
    if (next) items.push({ label: 'Move to the next group', group: 'move', run: () => edit((s) => move(s, g.id, t.key, next, s.groups[next]!.tabs.length)) });
  }
  return items;
}

function groupMenu(g: Group, e: Editors): MenuItem[] {
  const t = g.tabs.find((x) => x.key === g.active);
  const items: MenuItem[] = [];
  if (t) {
    items.push(
      { label: 'Split right', icon: 'columns-2', group: 'split', run: () => edit((s) => split(s, g.id, t.key, 'right', true)) },
      { label: 'Split down', icon: 'panel-bottom', group: 'split', run: () => edit((s) => split(s, g.id, t.key, 'down', true)) },
    );
  }
  if (groupOrder(e.tile).length > 1) items.push({ label: 'Join with the neighbouring group', group: 'group', run: () => edit((s) => joinGroup(s, g.id)) });
  if (g.tabs.length) items.push({ label: 'Close all', icon: 'x', group: 'close', run: () => edit((s) => closeAll(s, g.id)) });
  return items;
}

/** One tab: its name opens it, its x closes it (a pinned one's pin unpins it), and it can be dragged. */
function TabView(p: { g: Group; t: Tab; index: number; current: boolean; focusedGroup: boolean; twin: boolean; drop?: 'before' | 'after' }): ReactElement {
  const { g, t } = p;
  const title = [...(t.path ?? []), t.label].join(' › ');
  const iconOnly = t.pinned && !!t.icon;
  return (
    <span
      className="sp-etab"
      data-current={p.current ? '' : undefined}
      data-preview={t.preview ? '' : undefined}
      data-pinned={t.pinned ? '' : undefined}
      data-drop={p.drop}
      draggable
      data-tip={t.preview ? `${title} (preview)` : title}
      data-tip-side="bottom"
      ref={itemMenu(() => tabMenu(g, t, editors.peek()), { label: t.label })}
      onAuxClick={(e) => {
        if (e.button !== 1) return;
        e.preventDefault();
        edit((s) => close(s, g.id, t.key));
      }}
      onDragStart={(e) => {
        dragging = { group: g.id, key: t.key };
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData(MIME, t.key);
        e.dataTransfer.setData('text/plain', t.label);
      }}
      onDragEnd={() => {
        dragging = undefined;
      }}
    >
      <button
        type="button"
        role="tab"
        aria-selected={p.current}
        aria-label={iconOnly ? t.label : undefined}
        tabIndex={p.current ? 0 : -1}
        className="sp-etab__open"
        onClick={() => edit((s) => activate(s, g.id, t.key))}
        onDoubleClick={() => edit((s) => keep(s, g.id, t.key))}
        onKeyDown={(e) => {
          const tabs = Array.from(e.currentTarget.closest('[role="tablist"]')?.querySelectorAll<HTMLElement>('[role="tab"]') ?? []);
          const i = tabs.indexOf(e.currentTarget);
          const to = (j: number) => {
            e.preventDefault();
            tabs[(j + tabs.length) % tabs.length]?.focus();
          };
          if (e.key === 'Delete') {
            e.preventDefault();
            edit((s) => close(s, g.id, t.key));
            requestAnimationFrame(() => (tabs[i + 1] ?? tabs[i - 1])?.focus());
          } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'PageUp' || e.key === 'PageDown')) {
            // Moves the tab along the strip, keeping focus on it.
            e.preventDefault();
            const at = e.key === 'PageUp' ? Math.max(0, p.index - 1) : p.index + 2;
            edit((s) => move(s, g.id, t.key, g.id, at));
            requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-group="${g.id}"] [data-key="${CSS.escape(t.key)}"]`)?.focus());
          } else if (e.key === 'ArrowRight') to(i + 1);
          else if (e.key === 'ArrowLeft') to(i - 1);
          else if (e.key === 'Home') to(0);
          else if (e.key === 'End') to(tabs.length - 1);
        }}
        data-key={t.key}
      >
        {t.icon ? <Icon name={t.icon} size="sm" /> : null}
        {iconOnly ? null : <span className="sp-etab__label">{t.label}</span>}
        {p.twin && !iconOnly && t.path?.length ? <span className="sp-etab__where">{t.path[t.path.length - 1]}</span> : null}
      </button>
      {t.pinned ? (
        <button type="button" className="sp-etab__btn sp-etab__btn--pin" tabIndex={-1} aria-label={`Unpin ${t.label}`} data-tip={`Unpin ${t.label}`} onClick={() => edit((s) => pin(s, g.id, t.key, false))}>
          <Icon name="pin" size="sm" />
        </button>
      ) : (
        <button type="button" className="sp-etab__btn" tabIndex={-1} aria-label={`Close ${t.label}`} data-tip={`Close ${t.label}`} onClick={() => edit((s) => close(s, g.id, t.key))}>
          <Icon name="x" size="sm" />
        </button>
      )}
    </span>
  );
}

/** Where along a strip a dragged tab would land: before the first tab whose middle is right of the pointer. */
function dropIndex(strip: HTMLElement, x: number): number {
  const tabs = Array.from(strip.querySelectorAll<HTMLElement>('.sp-etab'));
  const i = tabs.findIndex((el) => {
    const r = el.getBoundingClientRect();
    return x < r.left + r.width / 2;
  });
  return i < 0 ? tabs.length : i;
}

/** Where a dragged tab lands in group `g`: pinned tabs stay first, so a tab goes on its own side of them. */
function landing(g: Group, d: { group: string; key: string }, at: number): number {
  const pinned = g.tabs.filter((t) => t.pinned).length;
  const isPinned = !!editors.peek().groups[d.group]?.tabs.find((t) => t.key === d.key)?.pinned;
  return isPinned ? Math.min(at, pinned) : Math.max(at, pinned);
}

function TabStrip(p: {
  g: Group;
  e: Editors;
  focusedGroup: boolean;
  n: number;
  start?: ReactNode;
  tools?: ReactNode;
  /** What can be done where the group is: the shown node's actions, and the page's own (PageHead). */
  actions?: ActionItem[];
  pageActions?: ActionItem[];
  /** The page's own head: its title's slot, the tools and icons that fit the bar, the search button and view options. */
  head?: {
    title: (el: HTMLElement | null) => void;
    tools: (el: HTMLElement | null) => void;
    line: PlacedTool[];
    icons: ActionItem[];
    search?: ReactNode;
    view: MenuItem[];
    /** The bar, whose width the head is laid out in, and what in it is the group's own. */
    bar: (el: HTMLElement | null) => void;
    own: (el: HTMLElement | null) => void;
  };
  /** What the + offers to open in a new tab, after an empty one. */
  newMenu?: () => MenuItem[];
}): ReactElement {
  const nodeActs = splitActions(p.actions ?? [], 2);
  const head = p.head;
  const { g, e } = p;
  const [over, setOver] = useState<number | undefined>(undefined);
  const tabsRef = useRef<HTMLDivElement | null>(null);
  // The current tab stays in sight when the bar is too narrow for all of them.
  useEffect(() => {
    const strip = tabsRef.current;
    const tab = strip?.querySelector<HTMLElement>('.sp-etab[data-current]');
    if (!strip || !tab) return;
    const s = strip.getBoundingClientRect();
    const t = tab.getBoundingClientRect();
    if (t.left < s.left) strip.scrollLeft -= s.left - t.left;
    else if (t.right > s.right) strip.scrollLeft += t.right - s.right;
  }, [g.active, g.blank, g.tabs.length]);
  const counts = new Map<string, number>();
  for (const t of g.tabs) counts.set(t.label, (counts.get(t.label) ?? 0) + 1);
  const onDrag = (ev: DragEvent<HTMLElement>) => {
    if (!dragging) return;
    ev.preventDefault();
    ev.stopPropagation();
    ev.dataTransfer.dropEffect = 'move';
    setOver(landing(g, dragging, dropIndex(ev.currentTarget, ev.clientX)));
  };
  return (
    <div className="sp-egroup__bar" ref={head?.bar}>
      {p.start ? <div className="sp-egroup__start">{p.start}</div> : null}
      <div
        ref={tabsRef}
        className="sp-egroup__tabs"
        role="tablist"
        aria-label={p.n > 1 ? `Open places, group ${groupOrder(e.tile).indexOf(g.id) + 1}` : 'Open places'}
        onDragOver={onDrag}
        onDragEnter={onDrag}
        onDragLeave={(ev) => {
          if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) setOver(undefined);
        }}
        onDrop={(ev) => {
          const d = dragging;
          setOver(undefined);
          dragging = undefined;
          if (!d) return;
          const at = landing(g, d, dropIndex(ev.currentTarget, ev.clientX));
          ev.preventDefault();
          edit((s) => move(s, d.group, d.key, g.id, at));
        }}
      >
        {g.tabs.map((t, i) => (
          <TabView
            key={t.key}
            g={g}
            t={t}
            index={i}
            current={t.key === g.active && !g.blank}
            focusedGroup={p.focusedGroup}
            twin={(counts.get(t.label) ?? 0) > 1}
            {...(over === i ? { drop: 'before' as const } : over === g.tabs.length && i === g.tabs.length - 1 ? { drop: 'after' as const } : {})}
          />
        ))}
        {/* A new tab opened beside others; an empty group has no tab at all. */}
        {g.blank && g.tabs.length ? (
          <span className="sp-etab sp-etab--new" data-current="">
            <button type="button" role="tab" aria-selected="true" tabIndex={0} className="sp-etab__open" data-tip="What you open here gets a tab of its own" data-tip-side="bottom">
              <Icon name="file" size="sm" />
              <span className="sp-etab__label">New tab</span>
            </button>
            <button type="button" className="sp-etab__btn" tabIndex={-1} aria-label="Close the new tab" data-tip="Close the new tab" onClick={() => edit((s) => closeBlank(s, g.id))}>
              <Icon name="x" size="sm" />
            </button>
          </span>
        ) : null}
      </div>
      <span className="sp-egroup__new">
        {/* An empty tab, or a place opened in one: the views' places, each list's items in a submenu of its own. */}
        <Menu
          icon="plus"
          label="New tab"
          align="start"
          className="sp-icon-btn sp-icon-btn--sm"
          items={[{ label: 'New tab', icon: 'plus', group: 'new', run: () => edit((s) => newTab(s, g.id)) }, ...intoNewTab(p.newMenu?.() ?? [], g.id)]}
        />
      </span>
      {/* The bar's empty end: a double-click there opens a new tab, as in a browser. */}
      <span className="sp-egroup__fill" onDoubleClick={() => edit((s) => newTab(s, g.id))} />
      <div className="sp-egroup__actions">
        {/* The page's own head (PageHead): its title and the tools that fit here, before what can be done here. */}
        {head ? (
          <>
            <span className="sp-egroup__slot" ref={head.title} />
            <span className="sp-egroup__slot" ref={head.tools} />
            {head.line.map((t) => (
              <ToolHost key={t.id} tool={t} />
            ))}
          </>
        ) : null}
        {p.tools}
        {/* The node's main actions as icons, named by their tips; everything else, the page's, the node's and the
            group's, in one menu. */}
        <span className="sp-egroup__own" ref={head?.own}>
          {nodeActs.buttons.map((a, i) => (
            <IconButton key={`${i}-${a.label}`} icon={a.icon ?? 'circle'} size="sm" label={a.label} busy={a.busy} disabled={a.disabled} onClick={() => a.run()} />
          ))}
        </span>
        <HeadActions items={[...(p.pageActions ?? []), ...nodeActs.menu]} icons={head?.icons ?? []} menu={[...(head?.view ?? []), ...groupMenu(g, p.e)]} label="More actions">
          {head?.search}
          {g.active ? (
            <IconButton icon="columns-2" size="sm" label="Split right" shortcut="mod+\" onClick={() => edit((s) => split(s, g.id, g.active!, 'right', true))} />
          ) : null}
        </HeadActions>
      </div>
    </div>
  );
}

/** Menu items that open their place in a new tab of group `g`: the tab first, so what they open lands in it. */
function intoNewTab(items: readonly MenuItem[], g: string): MenuItem[] {
  return items.map((m) =>
    m.items
      ? { ...m, items: intoNewTab(m.items, g) }
      : {
          ...m,
          run: () => {
            edit((s) => newTab(s, g));
            m.run();
          },
        },
  );
}

type Zone = Side | 'center';
function zoneOf(el: HTMLElement, x: number, y: number): Zone {
  const r = el.getBoundingClientRect();
  const fx = (x - r.left) / r.width;
  const fy = (y - r.top) / r.height;
  const edge = 0.22;
  const d = [
    { z: 'left' as const, v: fx },
    { z: 'right' as const, v: 1 - fx },
    { z: 'up' as const, v: fy },
    { z: 'down' as const, v: 1 - fy },
  ].sort((a, b) => a.v - b.v)[0]!;
  return d.v < edge ? d.z : 'center';
}

export interface EditorAreaProps {
  /** At the start of the focused group's tab bar: the history. */
  start?: ReactNode;
  /** At the end of the focused group's tab bar, before its own buttons: the shell's tools. */
  tools?: ReactNode;
  /** What can be done here (the shown node's actions): the main ones as buttons, the rest in the group's one menu. */
  actions?: ActionItem[];
  /** Drawn under the focused group's tabs: a module's working set. */
  sub?: ReactNode;
  /** What the + after a group's tabs offers to open in a new tab. */
  newMenu?: () => MenuItem[];
}

/**
 * The layers, apart from the group: its head redraws when the collection shown changes, and a layer that tells its
 * collection it changed after each draw (Rookery's do) would redraw with it, without end.
 */
const GroupLayers = memo(Layers);

/** What a group's tabs keep for themselves before the page's tools go to the row under the bar. */
const TAB_ROOM = 200;

function GroupView(p: { g: Group; e: Editors; props: EditorAreaProps }): ReactElement {
  useNav(nav);
  const { g, e } = p;
  const isFocus = e.focus === g.id;
  const [titleEl, setTitleEl] = useState<HTMLElement | null>(null);
  const [toolsEl, setToolsEl] = useState<HTMLElement | null>(null);
  const [barEl, setBarEl] = useState<HTMLElement | null>(null);
  const [ownEl, setOwnEl] = useState<HTMLElement | null>(null);
  const n = groupOrder(e.tile).length;
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [zone, setZone] = useState<Zone | undefined>(undefined);
  const tab = g.blank ? undefined : g.tabs.find((t) => t.key === g.active);
  const stack = nav.location().stack;
  // A workspace whose last tab closed shows nothing, though the location is the workspace itself.
  const held = isFocus && !tab && !!holding;
  const shown = isFocus ? (stack.length && !held ? nav.shown() : undefined) : tab ? nav.shownAt(tab.stack, tab.stack.length - 1) : undefined;
  const side = isFocus ? nav.side() : undefined;
  // The page's own actions (PageHead) join the group's menu rather than drawing a second one; its search and tools
  // are placed by the bar: on it while they fit, else on the row under it. A collection is searched from the bar too.
  const ownW = useElementWidth(ownEl) ?? 0;
  const ph = usePaneHead({
    shown,
    line: barEl,
    // The tabs keep room of their own; the group's buttons (new tab, split, the menu) and the node's are fixed.
    reserve: TAB_ROOM + ownW + ICON * 3,
    active: isFocus,
    className: 'sp-egroup__row',
  });

  // A new place starts at the top, as a page does.
  const shownKey = shown?.key;
  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [shownKey]);

  const onDrag = (ev: DragEvent<HTMLElement>) => {
    if (!dragging) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = 'move';
    const z = zoneOf(ev.currentTarget, ev.clientX, ev.clientY);
    // The centre of the group a tab came from would put it where it already is.
    setZone(z === 'center' && dragging.group === g.id ? undefined : z);
  };

  return (
    <section
      className="sp-egroup"
      data-group={g.id}
      data-focused={isFocus ? '' : undefined}
      aria-label={n > 1 ? `Group ${groupOrder(e.tile).indexOf(g.id) + 1}` : undefined}
      onPointerDownCapture={() => {
        if (!isFocus) edit((s) => focusGroup(s, g.id));
      }}
    >
      <TabStrip
        g={g}
        e={e}
        focusedGroup={isFocus}
        n={n}
        {...(p.props.newMenu ? { newMenu: p.props.newMenu } : {})}
        start={isFocus ? p.props.start : undefined}
        tools={isFocus ? p.props.tools : undefined}
        {...(isFocus
          ? {
              actions: p.props.actions,
              pageActions: ph.pageActions,
              head: {
                title: setTitleEl,
                tools: setToolsEl,
                line: ph.layout.line,
                icons: ph.layout.icons,
                view: ph.view,
                bar: setBarEl,
                own: setOwnEl,
                search: ph.search,
              },
            }
          : {})}
      />
      {isFocus ? p.props.sub : null}
      {/* The row attached under the bar: the search and filters while they are open or narrow the list, and what didn't fit the bar. */}
      {ph.row}
      <div
        className="sp-egroup__stage"
        onInput={() => {
          // Typing into a page makes its tab worth keeping, as an edit does in an editor.
          if (tab?.preview) edit((s) => keep(s, g.id, tab.key));
        }}
        onDragOver={onDrag}
        onDragEnter={onDrag}
        onDragLeave={(ev) => {
          if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) setZone(undefined);
        }}
        onDrop={(ev) => {
          const d = dragging;
          const z = zone;
          setZone(undefined);
          dragging = undefined;
          if (!d || !z) return;
          ev.preventDefault();
          if (z === 'center') edit((s) => move(s, d.group, d.key, g.id, s.groups[g.id]!.tabs.length));
          else edit((s) => split(s, d.group, d.key, z, false, g.id));
        }}
      >
        {/* A page that is one big surface (an editor, a terminal) fills the group to its edges. */}
        <div className="sp-main__body sp-egroup__body" ref={bodyRef} data-fill={shown?.kind === 'page' && shown.node.fill ? '' : undefined}>
          <div className="sp-main__inner">
            {/* The same tree focused or not, so focusing a group keeps what it shows mounted. */}
            <div className="sp-area">
              <div className="sp-area__row">
                <div className="sp-area__main">
                  {shown ? (
                    // Only the focused group's page has a head: the others draw what their tab shows, without its tools.
                    <PageHeadSlots slots={isFocus ? { title: titleEl, tools: toolsEl, ...ph.takes } : null}>
                      <ShownView shown={shown} layout="workbench" collectionQuery={false} />
                    </PageHeadSlots>
                  ) : null}
                  {isFocus ? <GroupLayers /> : null}
                </div>
                {side ? <SideView side={side} /> : null}
              </div>
            </div>
          </div>
        </div>
        {zone ? <div className="sp-egroup__drop" data-zone={zone} aria-hidden="true" /> : null}
      </div>
    </section>
  );
}

/** The line between two tiles: dragged, or moved with the arrow keys, it shares the space between them anew. */
function SplitLine(p: { split: Split; box: Box; area: () => HTMLElement | null }): ReactElement {
  const t = p.split;
  const r = t.ratio ?? 0.5;
  const row = t.dir === 'row';
  const [dragging, setDragging] = useState(false);
  const pct = (n: number) => `${n * 100}%`;
  const style = row
    ? { left: pct(p.box.x + p.box.w * r), top: pct(p.box.y), height: pct(p.box.h) }
    : { top: pct(p.box.y + p.box.h * r), left: pct(p.box.x), width: pct(p.box.w) };
  const set = (ratio: number) => {
    const next = resize(editors.peek(), t.id, ratio);
    editors.set(next);
    save(next);
  };
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label="Resize the groups"
      aria-orientation={row ? 'vertical' : 'horizontal'}
      aria-valuenow={Math.round(r * 100)}
      aria-valuemin={15}
      aria-valuemax={85}
      className="sp-editors__line"
      data-dir={t.dir}
      data-dragging={dragging ? '' : undefined}
      style={style}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragging(true);
      }}
      onPointerMove={(e) => {
        if (!dragging) return;
        const el = p.area();
        if (!el) return;
        const a = el.getBoundingClientRect();
        set(row ? ((e.clientX - a.left) / a.width - p.box.x) / p.box.w : ((e.clientY - a.top) / a.height - p.box.y) / p.box.h);
      }}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
      onDoubleClick={() => set(0.5)}
      onKeyDown={(e) => {
        const less = row ? 'ArrowLeft' : 'ArrowUp';
        const more = row ? 'ArrowRight' : 'ArrowDown';
        if (e.key === less) set(r - 0.02);
        else if (e.key === more) set(r + 0.02);
        else return;
        e.preventDefault();
      }}
    />
  );
}

/** The groups, side by side in one layer at the places the tiling gives them, and the lines between them. */
function Tiles(p: { e: Editors; props: EditorAreaProps }): ReactElement {
  const ref = useRef<HTMLDivElement | null>(null);
  const laid = boxes(p.e.tile);
  const pct = (n: number) => `${n * 100}%`;
  return (
    <div className="sp-editors__tiles" ref={ref}>
      {laid.groups.map(({ id, box }) => {
        const g = p.e.groups[id];
        return g ? (
          <div key={id} className="sp-editors__tile" style={{ left: pct(box.x), top: pct(box.y), width: pct(box.w), height: pct(box.h) }}>
            <GroupView g={g} e={p.e} props={p.props} />
          </div>
        ) : null;
      })}
      {laid.lines.map(({ split: t, box }) => (
        <SplitLine key={t.id} split={t} box={box} area={() => ref.current} />
      ))}
    </div>
  );
}

/** Commands and keys on the focused group's active tab, while the area is shown. */
function useEditorKeys(): void {
  useEffect(() => {
    const on = (f: (s: Editors, g: Group, t: Tab) => Editors) => () => {
      const s = editors.peek();
      const g = s.groups[s.focus];
      const t = g?.tabs.find((x) => x.key === g.active);
      if (g && t) commit(f(s, g, t));
    };
    const step = (dir: -1 | 1) => () => {
      const s = editors.peek();
      const g = s.groups[s.focus];
      if (!g?.tabs.length) return;
      const i = g.tabs.findIndex((x) => x.key === g.active);
      const to = g.tabs[(i + dir + g.tabs.length) % g.tabs.length]!;
      commit(activate(s, g.id, to.key));
    };
    const active = () => focused(editors.peek());
    const disposers = [
      { id: 'workbench.split-right', label: 'Split editor right', icon: 'columns-2', shortcut: 'mod+\\', run: on((s, g, t) => split(s, g.id, t.key, 'right', true)) },
      { id: 'workbench.new-tab', label: 'New tab', icon: 'plus', shortcut: 'alt+t', run: () => edit((s) => newTab(s, s.focus)) },
      { id: 'workbench.split-down', label: 'Split editor down', icon: 'panel-bottom', run: on((s, g, t) => split(s, g.id, t.key, 'down', true)) },
      { id: 'workbench.close', label: 'Close editor', icon: 'x', shortcut: 'alt+w', run: on((s, g, t) => close(s, g.id, t.key)) },
      { id: 'workbench.close-others', label: 'Close other editors', run: on((s, g, t) => closeOthers(s, g.id, t.key)) },
      { id: 'workbench.close-all', label: 'Close all editors in the group', run: on((s, g) => closeAll(s, g.id)) },
      { id: 'workbench.keep', label: 'Keep editor open', when: () => !!active()?.preview, run: on((s, g, t) => keep(s, g.id, t.key)) },
      { id: 'workbench.pin', label: 'Pin or unpin editor', icon: 'pin', run: on((s, g, t) => pin(s, g.id, t.key, !t.pinned)) },
      { id: 'workbench.next', label: 'Next editor', shortcut: 'alt+]', run: step(1) },
      { id: 'workbench.previous', label: 'Previous editor', shortcut: 'alt+[', run: step(-1) },
      {
        id: 'workbench.join',
        label: 'Join editor groups',
        when: () => groupOrder(editors.peek().tile).length > 1,
        run: () => edit((s) => joinGroup(s, s.focus)),
      },
    ].map((cmd) => root.contributions.commands.add({ group: 'Editor', ...cmd }));

    const onKey = (e: KeyboardEvent) => {
      if (keyTaken(e)) return;
      const mod = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
      const alt = e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;
      let run: (() => void) | undefined;
      if (mod && e.key === '\\') run = on((s, g, t) => split(s, g.id, t.key, 'right', true));
      else if (alt && !typingIn(keyTarget(e))) {
        if (e.code === 'KeyW') run = on((s, g, t) => close(s, g.id, t.key));
        else if (e.code === 'KeyT') run = () => edit((s) => newTab(s, s.focus));
        else if (e.code === 'BracketRight') run = step(1);
        else if (e.code === 'BracketLeft') run = step(-1);
        else if (/^Digit[1-9]$/.test(e.code)) {
          const id = groupOrder(editors.peek().tile)[Number(e.code.slice(5)) - 1];
          if (id) run = () => edit((s) => focusGroup(s, id));
        }
      }
      if (!run) return;
      e.preventDefault();
      run();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      disposers.forEach((d) => d());
    };
  }, []);
}

/**
 * The ways to open a place as a tab of its own: a middle-click on what opens it, a Ctrl+click in the side bar (in a
 * list Ctrl+click selects), and "Open in new tab" and "Open to the side" in its context menu. A double-click on a side
 * bar row keeps the tab it opened.
 */
function useOpeners(): void {
  useEffect(() => {
    // A click or key on a side marks the location change it makes with that side, while the event runs; any other
    // change (the palette, a link, history) is from no side.
    let was = nav.location();
    const offNav = nav.subscribe(() => {
      const now = nav.location();
      if (now === was) return;
      was = now;
      pendingFrom = acting;
      pendingKeep = actingInPage;
    });
    const onAct = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Enter' && e.key !== ' ') return;
      const side = sideOf(e.target as Element);
      acting = side;
      if (side) setTimeout(() => acting === side && (acting = undefined));
      actingInPage = !!(e.target as Element).closest?.('.sp-egroup__body');
      if (actingInPage) setTimeout(() => (actingInPage = false));
    };
    document.addEventListener('click', onAct, true);
    document.addEventListener('keydown', onAct, true);
    const onAux = (e: MouseEvent) => {
      if (e.button !== 1) return;
      const el = openerAt(e.target as Element);
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      openAs(el, 'tab');
    };
    // The middle button's autoscroll would start on press.
    const onDown = (e: MouseEvent) => {
      if (e.button === 1 && openerAt(e.target as Element)) e.preventDefault();
    };
    const onClick = (e: MouseEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.button !== 0) return;
      const el = openerAt(e.target as Element);
      if (!el?.closest('.sp-sidebar')) return;
      e.preventDefault();
      e.stopPropagation();
      openAs(el, 'tab');
    };
    const onDouble = (e: MouseEvent) => {
      if (!openerAt(e.target as Element)?.closest('.sp-sidebar')) return;
      const s = editors.peek();
      const t = focused(s);
      if (t?.preview) commit(keep(s, s.focus, t.key));
    };
    document.addEventListener('auxclick', onAux, true);
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('dblclick', onDouble, true);
    const off = menuExtras((target) => {
      const el = openerAt(target);
      if (!el) return undefined;
      return {
        el,
        items: [
          { label: 'Open in new tab', icon: 'plus', run: () => openAs(el, 'tab') },
          { label: 'Open to the side', icon: 'panel-right', run: () => openAs(el, 'side') },
        ],
      };
    });
    return () => {
      offNav();
      acting = pendingFrom = undefined;
      actingInPage = pendingKeep = false;
      document.removeEventListener('click', onAct, true);
      document.removeEventListener('keydown', onAct, true);
      document.removeEventListener('auxclick', onAux, true);
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('dblclick', onDouble, true);
      off();
    };
  }, []);
}

/** The editor area: the groups, with the focused one in step with the location. */
export function EditorArea(props: EditorAreaProps): ReactElement {
  useNav(nav);
  const e = useCell(editors);
  useEditorKeys();
  useOpeners();

  // Nothing open yet: the area opens its focused tab from last time, or the hub's first destination, once the hub
  // has one. Until then the location is not written into the tabs, so a loading hub doesn't clear them.
  const [started, setStarted] = useState(() => nav.location().stack.length > 0);
  const ready = !started && !!firstDestination(nav.rootLevel().entries);
  useEffect(() => {
    if (started || !ready) return;
    const t = focused(editors.peek());
    if (nav.location().stack.length === 0) {
      if (t && nav.node(t.stack[0]?.node ?? '')) nav.restore({ stack: t.stack });
      else nav.go(firstDestination(nav.rootLevel().entries)!);
    }
    setStarted(true);
  }, [ready, started]);

  // The location moved: the focused group's tab follows it.
  const stack = nav.location().stack;
  const place = placeOf(stack);
  const sig = place ? `${JSON.stringify(place.stack)}\u0000${place.label}\u0000${place.icon ?? ''}\u0000${(place.path ?? []).join('/')}` : '';
  useEffect(() => {
    if (!started) return;
    const from = pendingFrom;
    pendingFrom = undefined;
    const keepShown = pendingKeep;
    pendingKeep = false;
    const here = nav.location().stack;
    // A place opened plainly from a side opens as it says (or as the person has it): in the group at that side's edge,
    // in a tab of its own, or in the tab shown.
    const opens = from ? nav.node(shownNode(here) ?? '')?.opens : undefined;
    const as = pendingAs ?? (opens === 'split' ? 'split' : opens === 'keep' ? 'tab' : undefined);
    pendingAs = undefined;
    // A place of another workspace brings that workspace's tabs. Home (a new tab) and the app's own places (Settings)
    // stay in the workspace they were opened in, and a place whose module is not loaded yet changes nothing.
    if (here.length && nav.node(here[0]!.node) && !appWide(here)) {
      toWorkspace(workspaceOf(here));
      scopeRoot = rootOf(here) ?? scopeRoot;
    }
    // An empty workspace stays empty until a place of it is opened.
    if (holding && JSON.stringify(plain(here)) === holding && !as) return;
    holding = undefined;
    let base = editors.peek();
    const shownTab = focused(base);
    if (keepShown && shownTab?.preview && shownTab.key !== placeOf(here)?.key) base = keep(base, base.focus, shownTab.key);
    const next = visit(base, placeOf(here), as, from);
    editors.set(next);
    save(next);
  }, [sig, started]);

  // A place's name changed (a page titled, a thing renamed): its tabs, shown or not, follow it.
  const navVersion = nav.version();
  useEffect(() => {
    if (!started) return;
    const now = editors.peek();
    const next = relabel(now, livePlace);
    if (next === now) return;
    editors.set(next);
    save(next);
  }, [navVersion, started]);

  return (
    <div className={cx('sp-main', 'sp-editors')} data-groups={groupOrder(e.tile).length}>
      <Tiles e={e} props={props} />
    </div>
  );
}
