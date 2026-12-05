/// <reference lib="dom" />
// The workbench layout, after editors and agent workbenches. Across the top, the app bar (`sparrow.app-bar@1`): the
// app's mark, the history and the way here, the search, and the shell's controls; in a desktop app without a frame it
// is the title bar. The activity bar holds the views: one per group of the root level (the hub's own screens, which
// are Home, then Apps, Team, ...) and Settings at the bottom, the only place it is. The side bar shows the view picked;
// it follows the location, so a thing drilled into shows its own level inside the group it belongs to. A view can be
// moved to the side bar at the right, which also holds the panels modules open. Between them, the editor area with
// its groups of tabs, and a panel at the bottom when one opens there. It sits on the same backdrop and layers as the
// immersive layout.
//
// Inside a workspace (`nav.workspace()`: a thing or subject with something to browse) the rails and side bars are the
// workspace's and are cut by purpose. The activity bar's middle is its local navigation, its home and what there is to
// browse, and only changes the side bar: a list shows its items there, a page draws there. The right rail's top is what
// runs in it, shown in the right side bar the same way; its foot is what sets it up, which opens in the editors. Home
// at the activity bar's top leaves the workspace; the search and Settings stay global. A thing gone into deeper
// inside the workspace keeps those, and its own pages are a strip over the editor.

import { createElement, memo, useCallback, useEffect, useRef, useState, useSyncExternalStore, type ComponentType, type ReactElement, type ReactNode } from 'react';
import { BRAND, cx } from '@crow/kit/common.js';
import { useCell } from '@crow/kit/cell.js';
import { Guarded, PanelView } from '@crow/kit/area.js';
import { Button, Empty, Icon, IconButton, Menu } from '@crow/kit/kit.js';
import { SearchField } from '@crow/kit/controls.js';
import { Kbd } from '@crow/kit/primitives.js';
import { HistoryArrows } from '@crow/kit/navigation.js';
import { BadgeMark, CollectionQuery, NavCollection, NavLevel, NavSet, badgeText, queryMenu } from '@crow/kit/nav-parts.js';
import { arrangeMenu, slotData } from '@crow/kit/arrange.js';
import { openMenu } from '@crow/kit/menus.js';
import { openCustomise } from './customise.js';
import { HeadActions, HeadRow, ICON, PageHeadSlots, TITLE_ROOM, ToolHost, anchored, useHeadLayout, type HeadSearch, type PlacedTool } from '@crow/kit/page-head.js';
import type { ActionItem } from '@crow/kit/types.js';
import { escLayer } from '@crow/kit/layers.js';
import { itemMenu } from '@crow/kit/menus.js';
import { combineBadges, keyTaken, keyTarget, matchEntries, submenu, typingIn, type Badge, type CollectionEntry, type Crumb, type Entry, type EntrySlot, type Level, type MenuItem, type PageEntry, type Ref, type Segment, type SetEntry } from '@crow/kit/nav.js';
import { root, useContributions, useNav } from '@crow/kit/root.js';
import { appearance } from '@crow/kit/appearance.js';
import { AppBar } from '@crow/kit/shell.js';
import { mountPerf } from './perf.js';
import { useRecent } from './recent.js';
import { EditorArea, appWide, heldScope, leaveWorkspace, openInTab } from './editor-area.js';
import { SETTINGS, SettingsWindow, openSettings, settingsAt, useSettingsWindow } from './settings-dialog.js';
import { Grip, usePaneSize } from './grip.js';
import { SlashTrail } from './slash-trail.js';
import type { LayoutProps } from './frame.js';

const nav = root.nav;
const c = root.contributions;

export const dotFor = (status: string): string => (status === 'connected' ? 'sp-dot--live' : status === 'connecting' ? 'sp-dot--warn' : 'sp-dot--error');

/** A view of the side bars: a group of the root level, or Settings. */
export interface View {
  id: string;
  label: string;
  icon: string;
  /** The group's entries; Settings has none of its own at the root, it is a level. */
  entries: Entry[];
  /** A top-level collection that is a view of its own: the side bar lists its items. */
  collection?: CollectionEntry;
  /** Where it is in the person's arrangement: a root section, or a collection of the apps. */
  slot?: EntrySlot;
  /** Its entries' badges as one, for its icon. */
  badge?: Badge;
}

/** Icons for the groups the hub itself makes; a module's group takes its first entry's. */
const GROUP_ICONS: Record<string, string> = { manage: 'home', apps: 'apps', 'group:Team': 'users', 'group:Activity': 'activity' };
const GROUP_LABELS: Record<string, string> = { manage: 'Hub' };

const without = (entries: readonly Entry[], id: string): Entry[] =>
  entries.filter((e) => e.id !== id).map((e) => (e.kind === 'section' ? { ...e, entries: without(e.entries, id) } : e));

const firstIcon = (entries: readonly Entry[]): string | undefined => {
  for (const e of entries) {
    if (e.kind === 'section') {
      const i = firstIcon(e.entries);
      if (i) return i;
    } else if (e.icon) return e.icon;
  }
  return undefined;
};

/**
 * The views, from the root level, in its order: the hub's own group, the apps (each top-level collection a view of
 * its own, then Apps for the rest), then each group. Settings is left out of them: it has a view of its own on the
 * activity bar; so are the pins, which are buttons of their own.
 */
export function viewsOf(rootEntries: readonly Entry[]): View[] {
  const home = homeOf(rootEntries);
  const entries = placesOf(without(home ? without(rootEntries, home.id) : rootEntries, SETTINGS));
  const out: View[] = [];
  for (const e of entries) {
    if (e.kind !== 'section' || e.id === 'pinned' || !e.entries.length) continue;
    const slot = e.slot ?? { in: 'root', key: e.id };
    if (e.id === 'manage') {
      out.push({ id: 'manage', label: GROUP_LABELS.manage!, icon: GROUP_ICONS.manage!, entries: e.entries, slot, ...badgeOf(e.entries) });
      continue;
    }
    // A top-level collection in no group is a view of its own, its icon on the activity bar and its items the side
    // bar's list; what is left of the loose entries is Apps.
    if (e.id === 'apps') {
      for (const x of e.entries) if (x.kind === 'collection') out.push({ id: x.id, label: x.label, icon: x.icon ?? 'list', entries: [x], collection: x, ...(x.slot ? { slot: x.slot } : {}), ...badgeOf([x]) });
      const rest = e.entries.filter((x) => x.kind !== 'collection');
      if (rest.length) out.push({ id: e.id, label: e.label ?? 'Apps', icon: GROUP_ICONS.apps!, entries: rest, slot, ...badgeOf(rest) });
      continue;
    }
    out.push({ id: e.id, label: e.label ?? GROUP_LABELS[e.id] ?? e.id, icon: e.icon ?? GROUP_ICONS[e.id] ?? firstIcon(e.entries) ?? 'folder', entries: e.entries, slot, ...badgeOf(e.entries) });
  }
  return out;
}

/** The person's pins: the root's Pinned section, each a button of its own on the activity bar. */
export function pinsOf(rootEntries: readonly Entry[]): Place[] {
  const s = rootEntries.find((e) => e.kind === 'section' && e.id === 'pinned');
  return s?.kind === 'section' ? s.entries.filter((e): e is Place => e.kind === 'page' || e.kind === 'subject' || e.kind === 'collection') : [];
}

/** Home, the root's dashboard: the root's page whose purpose is home. It is the activity bar's first item, not a view. */
export function homeOf(rootEntries: readonly Entry[]): PageEntry | undefined {
  return flat(rootEntries).find((e): e is PageEntry => e.kind === 'page' && e.purpose === 'home');
}

/** The badges of a view's entries, as one. */
const badgeOf = (entries: readonly Entry[]): { badge?: Badge } => {
  const b = combineBadges(flat(entries).map((e) => (e.kind === 'section' || e.kind === 'set' ? undefined : e.badge)));
  return b === undefined ? {} : { badge: b };
};

const flat = (entries: readonly Entry[]): Entry[] => entries.flatMap((e) => (e.kind === 'section' ? flat(e.entries) : [e]));

/** A collection whose items open beside the place, in a panel: a tool of its scope, for the right side bar. */
const isTool = (e: Entry): e is CollectionEntry => e.kind === 'collection' && !!e.state.node().beside;

/** The tools of a level: its collections whose items open beside, in its order. */
export function toolsOf(entries: readonly Entry[]): CollectionEntry[] {
  return entries.flatMap((e) => (e.kind === 'section' ? toolsOf(e.entries) : isTool(e) ? [e] : []));
}

/** A level's entries without its tools, which the right side bar has; a section left empty goes too. */
export function placesOf(entries: readonly Entry[]): Entry[] {
  return entries.flatMap((e): Entry[] => {
    if (isTool(e)) return [];
    if (e.kind !== 'section') return [e];
    const rest = placesOf(e.entries);
    return rest.length ? [{ ...e, entries: rest }] : [];
  });
}

/** A place of a workspace that opens in the editors: a page, a subject, or a collection with a page of its own. */
export type Place = PageEntry | CollectionEntry;

/** A workspace's level cut by where each entry goes, each part in the module's order. */
export interface WorkspaceParts {
  /** The local navigation, on the activity bar: what there is to browse. Each changes the left side bar. */
  left: (Place | SetEntry)[];
  /**
   * The local side bar, on the right rail's top: the home page first (the workspace's summary), then its tools and
   * what runs in it (and whatever says nothing of its purpose). Each shows in the right side bar.
   */
  right: Place[];
  /** The local actions, at the right rail's foot: pages that are one big surface, then what sets it up. Each opens in the editors. */
  out: Place[];
}

/**
 * Cuts a workspace's entries by purpose. A page that is one big surface (`fill`) can't be drawn in a side bar, so it
 * opens in the editors whatever its purpose.
 */
export function workspaceParts(entries: readonly Entry[]): WorkspaceParts {
  const home: Place[] = [];
  const surfaces: Place[] = [];
  const configure: Place[] = [];
  const parts: WorkspaceParts = { left: [], right: [], out: [] };
  for (const e of flat(entries)) {
    if (e.kind === 'section') continue;
    if (e.kind === 'set') parts.left.push(e);
    else if (e.kind === 'page' && e.fill) (e.purpose === 'configure' ? configure : surfaces).push(e);
    else if (isTool(e)) parts.right.push(e);
    else if (e.purpose === 'home') home.push(e);
    else if (e.purpose === 'browse') parts.left.push(e);
    else if (e.purpose === 'configure') configure.push(e);
    else parts.right.push(e);
  }
  parts.right.unshift(...home);
  parts.out.push(...surfaces, ...configure);
  return parts;
}

/** What a workspace's side bar can show: a list, or a page drawn in it. */
type SideEntry = CollectionEntry | SetEntry | Place;

/** The entries of a workspace's activity bar that have a list for the side bar. */
const listsOf = (left: WorkspaceParts['left']) => left.filter((e): e is CollectionEntry | SetEntry => e.kind === 'collection' || e.kind === 'set');

const holds = (entries: readonly Entry[], id: string): boolean => entries.some((e) => e.id === id || (e.kind === 'section' && holds(e.entries, id)));

/** The view a location belongs to: the one with the entry its first step was opened from. */
export function ownerOf(views: readonly View[], stack: readonly Segment[]): string | undefined {
  const first = stack[0]?.node;
  if (!first) return undefined;
  if (first === SETTINGS) return SETTINGS;
  return views.find((v) => holds(v.entries, first))?.id;
}

interface BenchState {
  /** The view the left side bar shows, and whether it shows. Picking the view shown hides the bar, as in an editor. */
  view: string;
  side: boolean;
  /** What the right side bar shows of the scope (a tool, or the panel open), and whether it shows. */
  rightView?: string;
  rightOpen: boolean;
  /** The list a workspace shows in the side bar, by its node: the same one in every thing of a kind. */
  browse?: string;
}

const STATE_KEY = 'sparrow.ui.workbench.v2';
function loadState(): BenchState {
  try {
    const v = JSON.parse(localStorage.getItem(STATE_KEY) || '{}') as Partial<BenchState>;
    return {
      view: typeof v.view === 'string' ? v.view : 'manage',
      side: v.side !== false,
      ...(typeof v.rightView === 'string' ? { rightView: v.rightView } : {}),
      rightOpen: v.rightOpen !== false,
      ...(typeof v.browse === 'string' ? { browse: v.browse } : {}),
    };
  } catch {
    return { view: 'manage', side: true, rightOpen: true };
  }
}

/** A working set a module put on the level: its items show as tabs under the focused group's. */
function setOf(entries: readonly Entry[]): SetEntry | undefined {
  for (const e of entries) {
    if (e.kind === 'set') return e;
    if (e.kind === 'section') {
      const s = setOf(e.entries);
      if (s) return s;
    }
  }
  return undefined;
}

const PANEL = 'panel';

/** How many of a list's items its submenu in the + menu offers. */
const MENU_ITEMS = 30;

/** An entry as what the + menu offers to open: a place, or a list whose items are a submenu under the list itself. */
function placeItems(e: Entry): MenuItem[] {
  if (e.kind === 'section') return [];
  const icon = e.icon ?? (e.kind === 'collection' || e.kind === 'set' ? 'list' : 'file');
  if (e.kind === 'set') return e.items.length ? [submenu(e.label, e.items.map((i) => ({ label: i.label, ...(i.icon ? { icon: i.icon } : {}), run: () => e.open(i) })), { icon })] : [];
  if (e.kind !== 'collection') return [{ label: e.label, icon, run: () => e.open() }];
  const items = e.state.items().slice(0, MENU_ITEMS);
  const list: MenuItem = { label: e.label, icon, run: () => e.open() };
  if (!items.length) return [list];
  return [submenu(e.label, [list, ...items.map((i) => ({ label: i.label, ...(i.icon ? { icon: i.icon } : {}), group: 'items', run: () => e.state.open(i) }))], { icon })];
}

/** A view's entries for the + menu, each section's together. */
const entriesMenu = (entries: readonly Entry[]): MenuItem[] =>
  entries.flatMap((e) => (e.kind === 'section' ? e.entries.flatMap(placeItems).map((m) => ({ ...m, group: e.id })) : placeItems(e)));

export function Workbench(props: LayoutProps): ReactElement {
  useCell(props.tick);
  useNav(nav);
  useContributions(c);
  const ctx = props.ctx;
  const perfRef = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<BenchState>(loadState);
  const stateRef = useRef(state);
  stateRef.current = state;
  // Places visited are still recorded, for the palette and the immersive home.
  useRecent();
  const put = (next: BenchState) => {
    stateRef.current = next;
    setState(next);
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(next));
    } catch {}
  };
  const [sideW, setSideW] = usePaneSize('bench.side', 280);
  const [rightW, setRightW] = usePaneSize('bench.right', 340);
  const [bottomH, setBottomH] = usePaneSize('bench.bottom', 260);

  useEffect(() => {
    const el = perfRef.current;
    if (!el) return;
    return mountPerf(el, { roundTrip: () => ctx.session?.roundTrip?.(), transport: () => ctx.transport });
  }, [ctx]);

  const views = viewsOf(nav.rootLevel().entries);
  const pins = pinsOf(nav.rootLevel().entries);
  // Customising: the side bar is the level's whole arrangement, and the bars' buttons take what is dragged onto them.
  const arranging = nav.customising();
  // Settings is a window over the workbench (settings-dialog.tsx): every move into it opens that.
  useSettingsWindow();
  const settingsOpen = !!useCell(settingsAt);
  const hasSettings = !!nav.node(SETTINGS);
  const all = views;
  const byId = (id: string | undefined) => all.find((v) => v.id === id);
  const leftViews = views;
  const leftView = byId(state.view) ?? leftViews[0];
  // The view shown by default (the first) is kept as the one picked, so reordering the views doesn't change it.
  useEffect(() => {
    if (leftView && stateRef.current.view !== leftView.id && !byId(stateRef.current.view)) put({ ...stateRef.current, view: leftView.id });
  }, [leftView?.id]);
  const stack = nav.location().stack;
  const owner = ownerOf(views, stack);

  // The side bar follows the location: going somewhere shows the view it belongs to.
  useEffect(() => {
    if (!owner) return;
    const s = stateRef.current;
    if (s.side && s.view !== owner) put({ ...s, view: owner });
  }, [owner]);

  // Ctrl+K opens the palette outside text fields; in one it is the field's. Ctrl+B shows or hides the side bar and
  // Ctrl+Alt+B the right one, outside text fields and editables (bold there). Ctrl+Shift+P is the frame's.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || keyTaken(e) || typingIn(keyTarget(e))) return;
      if (!e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        props.openPalette();
      } else if (e.altKey ? e.code === 'KeyB' : e.key.toLowerCase() === 'b') {
        e.preventDefault();
        const s = stateRef.current;
        put(e.altKey ? { ...s, rightOpen: !s.rightOpen } : { ...s, side: !s.side });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Ctrl+F searches a pane (a side bar, an editor group), as in an IDE: it opens the pane's search, or selects it when
  // it is open. The pane is the one with focus; with focus in none (on the page after a click on empty space, in a
  // menu), the one under the pointer, else the one last pressed in. In a pane with nothing to search, or with no pane
  // at all, the key is left alone.
  useEffect(() => {
    let point: { x: number; y: number } | undefined;
    let pressed: Element | null = null;
    const onMove = (e: PointerEvent) => {
      point = { x: e.clientX, y: e.clientY };
    };
    const onDown = (e: PointerEvent) => {
      onMove(e);
      pressed = (e.target as Element | null)?.closest?.(PANES) ?? pressed;
    };
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'f' || keyTaken(e)) return;
      const under = point ? document.elementFromPoint(point.x, point.y) : null;
      const pane = paneFor(document.activeElement, under, pressed?.isConnected ? pressed : null);
      if (pane && searchPane(pane)) e.preventDefault();
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { capture: true, passive: true });
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown, { capture: true });
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  // What opens beside the page goes on the Esc stack, so Escape closes the newest first.
  const panelId = nav.panel();
  useEffect(() => {
    if (!panelId) return;
    return escLayer(() => nav.closePanel());
  }, [panelId]);
  const hasSide = !!nav.side();
  useEffect(() => {
    if (!hasSide) return;
    return escLayer(() => nav.closeSide());
  }, [hasSide]);

  const panel = panelId ? c.panels.get(panelId) : undefined;
  const bottom = panel?.side === 'bottom' ? panel : undefined;
  const rightPanel = panel && panel.side !== 'bottom' ? panel : undefined;
  // The right side bar is the scope's, as the left one's level is: its tools are the level's collections whose items
  // open beside, and a panel open is there too, under the tool it opened from.
  const level = nav.level();
  // An app-wide place (Settings) opened from a workspace is a tab of it: the workspace keeps the rails, and the place's
  // pages are a strip over the editor.
  const held = nav.workspace() ? undefined : heldScope();
  const ws = nav.workspace() ?? (held ? nav.workspace(held) : undefined);
  // Inside a workspace its level is what the side bars hold; a thing gone into deeper adds only its tools.
  const deeper = !!ws && !held && level.depth > ws.depth;
  const parts = ws ? workspaceParts(ws.level.entries) : undefined;
  // In a workspace the middle of the activity bar is its own: its home and its lists, the strip of a workspace standing
  // up; the side bar shows the list picked. Going into an item of a list picks that list. Home above and Search and
  // Settings at the foot stay what they always are.
  const inWs = !!parts;
  const lists = parts ? listsOf(parts.left) : [];
  const into = lists.find((e) => e.kind === 'collection' && (e.within || e.current));
  useEffect(() => {
    if (into && into.id !== stateRef.current.browse) put({ ...stateRef.current, browse: into.id });
  }, [into?.id]);
  const leftShown: SideEntry | undefined = parts ? (parts.left.find((e) => e.id === state.browse) ?? into ?? lists[0] ?? parts.left[0]) : undefined;
  const tools = ws ? [...toolsOf(ws.level.entries), ...(deeper ? toolsOf(level.entries) : [])] : toolsOf(level.entries);
  const panelTool = rightPanel ? tools.find((t) => t.state.node().beside === rightPanel.id) : undefined;
  // A panel that opens shows in the right side bar, under its tool or as its own.
  useEffect(() => {
    if (!rightPanel) return;
    const s = stateRef.current;
    put({ ...s, rightOpen: true, rightView: panelTool?.id ?? PANEL });
  }, [rightPanel?.id, panelTool?.id]);

  // A thing with pages of its own shows them as a strip over the editor: the side bar never drills into it. In a
  // workspace that is a thing gone into deeper, or an app-wide place held there.
  const pages = ws ? deeper || !!held : level.depth >= 0;
  const title = nav.here().title || 'Crow';
  const actions = nav.actions();
  const stops = nav.stops();
  const set = setOf(level.entries);
  const history = <HistoryArrows behind={stops.behind} ahead={stops.ahead} onBack={() => nav.back()} onForward={() => nav.forward()} />;

  const pick = (id: string) => {
    const s = stateRef.current;
    put(s.side && leftView?.id === id ? { ...s, side: false } : { ...s, view: id, side: true });
  };
  const pickList = (id: string) => {
    const s = stateRef.current;
    put(s.side && leftShown?.id === id ? { ...s, side: false } : { ...s, browse: id, side: true, ...(owner ? { view: owner } : {}) });
  };
  // Home is the root's dashboard: it opens in the editors, from a workspace after leaving it for the hub's own places
  // (and their tabs).
  const home = homeOf(nav.rootLevel().entries);
  const goHome = () => {
    if (inWs) leaveWorkspace();
    if (home) home.open();
    else if (!inWs) nav.home();
  };
  const viewAct = (v: View) => (
    <Act
      key={v.id}
      icon={v.icon}
      label={v.label}
      badge={v.badge}
      slot={v.slot}
      {...(arranging ? { into: v.collection ? 'apps' : v.id === 'apps' || v.id === 'manage' ? v.id : v.slot?.key } : {})}
      pressed={leftOn && leftView?.id === v.id}
      mark={owner === v.id}
      onClick={() => (arranging ? reveal(v.collection ? 'apps' : (v.slot?.key ?? v.id)) : pick(v.id))}
      menu={[
        // A collection's view has its actions on its icon, and a way to its table.
        ...(v.collection
          ? [
              ...v.collection.state.actions().map((x) => ({ label: x.label, ...(x.icon ? { icon: x.icon } : {}), run: x.run })),
              { label: `Open ${v.label} as a tab`, icon: 'external', run: () => v.collection!.open() },
            ]
          : []),
        ...(leftOn ? [{ label: 'Hide the side bar', icon: 'panel-left-close', run: () => put({ ...stateRef.current, side: false }) }] : []),
      ]}
    />
  );
  const rightTabs: { id: string; label: string; icon: string; slot?: EntrySlot }[] = [
    // A workspace's local side bar, in its order; tools of a thing gone into deeper come after.
    ...(parts ? [...parts.right, ...tools.filter((t) => !parts.right.includes(t))] : tools).map((e) => ({ id: e.id, label: e.label, icon: e.icon ?? (e.kind === 'collection' ? 'list' : 'file'), ...(e.slot ? { slot: e.slot } : {}) })),
    ...(rightPanel && !panelTool ? [{ id: PANEL, label: rightPanel.label, icon: rightPanel.icon ?? 'panel-right' }] : []),
  ];
  // Until one is picked, the right side bar shows the first that is not the home page, which the editors open on.
  const firstRight = rightTabs.find((t) => parts?.right.find((e) => e.id === t.id)?.purpose !== 'home') ?? rightTabs[0];
  const rightShown = rightPanel ? (panelTool?.id ?? PANEL) : (rightTabs.find((t) => t.id === state.rightView)?.id ?? firstRight?.id);
  const shownTool = tools.find((t) => t.id === rightShown);
  const shownRight: SideEntry | undefined = shownTool ?? parts?.right.find((e) => e.id === rightShown);
  const rightLayer = shownRight?.kind === 'collection' ? shownRight.state.node().layer : undefined;
  const rightOn = state.rightOpen && rightTabs.length > 0;
  const rail = rightTabs.length > 0 || (parts?.out.length ?? 0) > 0;
  const pickRight = (id: string) => {
    const s = stateRef.current;
    put(rightOn && rightShown === id ? { ...s, rightOpen: false } : { ...s, rightOpen: true, rightView: id });
  };

  const barTools = (
    <>
      <h1 className="sp-sr-only">{title}</h1>
    </>
  );
  const max = (axis: 'x' | 'y', share: number) => () => (axis === 'x' ? window.innerWidth : window.innerHeight) * share;
  const leftOn = arranging || (state.side && !!leftView);
  // Picking a view while customising shows its group in the side bar, which holds them all.
  const reveal = (key: string) => document.querySelector(`.sp-bench__side [data-drop-into="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'nearest' });
  // What can be opened from here: the workspace's places, else each view's.
  const newItems = (): MenuItem[] =>
    parts ? [...parts.left, ...parts.right, ...parts.out].flatMap((e) => placeItems(e)) : views.flatMap((v) => (v.collection ? placeItems(v.collection) : [submenu(v.label, entriesMenu(v.entries), { icon: v.icon })]));
  const appMenu = (): MenuItem[] => {
    const open = newItems();
    return [
      ...(open.length ? [submenu('Open', open, { icon: 'plus', group: 'go' })] : []),
      submenu(
        'Go',
        [
          ...(home ? [{ label: 'Home', icon: 'home', run: goHome }] : []),
          { label: 'Back', icon: 'arrow-left', shortcut: 'alt+left', disabled: !stops.behind.length, run: () => nav.back() },
          { label: 'Forward', icon: 'arrow-right', shortcut: 'alt+right', disabled: !stops.ahead.length, run: () => nav.forward() },
          ...(inWs ? [] : views.map((v) => ({ label: v.label, icon: v.icon, group: 'views', run: () => pick(v.id) }))),
        ],
        { icon: 'compass', group: 'go' },
      ),
      submenu(
        'View',
        [
          { label: 'Side bar', icon: 'panel-left', shortcut: 'mod+b', checked: leftOn, run: () => put({ ...stateRef.current, side: !leftOn }) },
          ...(rightTabs.length ? [{ label: 'Right side bar', icon: 'panel-right', shortcut: 'mod+alt+b', checked: rightOn, run: () => put({ ...stateRef.current, rightOpen: !rightOn }) }] : []),
          ...(fullscreenable() ? [{ label: 'Full screen', icon: 'maximize', checked: !!document.fullscreenElement, run: toggleFullscreen }] : []),
          { label: 'Switch theme', icon: 'sun', group: 'look', run: () => appearance().toggleTheme() },
          { label: 'Customise navigation', icon: 'sliders-horizontal', group: 'look', checked: arranging, run: () => (arranging ? nav.setCustomising(false) : openCustomise()) },
        ],
        { icon: 'app-window', group: 'go' },
      ),
      { label: 'Search', icon: 'search', shortcut: 'mod+k', group: 'find', run: () => props.openPalette() },
      { label: 'Commands', icon: 'command', shortcut: 'mod+shift+p', group: 'find', run: () => props.openPalette() },
      ...(ctx.connections && nav.node('hub.hubs') ? [{ label: 'Hubs', icon: 'globe', group: 'app', run: () => nav.go('hub.hubs') }] : []),
      ...(hasSettings ? [{ label: 'Settings', icon: 'settings', group: 'app', run: () => openSettings() }] : []),
      { label: 'Refresh', icon: 'refresh', group: 'end', run: () => props.onRefresh() },
      ...(props.app ? [{ label: `Back to ${props.app.name}`, icon: 'arrow-left', group: 'end', run: () => props.app!.back() }] : []),
    ];
  };

  // Every region keeps its place in the tree whether or not the ones beside it show, so opening a panel or a side
  // bar never draws the editors anew.
  return (
    <div className="sp-workspace sp-bench">
      <div className="sp-perf" hidden ref={perfRef} />
      <SettingsWindow />
      <AppBar
        size="sm"
        {...(props.titleBar ? { window: true } : {})}
        label={ws ? ws.title : 'Crow'}
        // The app's mark opens the app's menu; Home is the activity bar's first item.
        mark={<AppMenu items={appMenu} />}
        trail={
          <>
            {history}
            {/* In a workspace, the way to it and into it, with each thing's siblings to switch to; its own places are on the rails. */}
            {ws ? <SlashTrail crumbs={held ? nav.trail(held) : nav.trail().slice(0, Math.max(ws.depth, level.depth) + 1)} home={goHome} trailing={false} label="Where this is" /> : null}
          </>
        }
        center={
          <button type="button" className="sp-appbar__search" onClick={() => props.openPalette()}>
            <Icon name="search" size="sm" />
            <span>Search</span>
            <Kbd>Ctrl K</Kbd>
          </button>
        }
        end={<BarEnd ctx={ctx} app={props.app} />}
      />
      <div className={cx('sp-bench__body', { 'sp-bench__body--rail': rail })}>
        <nav className="sp-bench__activity" aria-label={inWs && ws ? ws.title : 'Views'}>
          {/* Home, the root's dashboard, leads at the root only: a workspace is left through the trail. It opens in the
              editors, so it is marked while it shows, never pressed. */}
          {home && !inWs ? <Act icon="home" label="Home" mark={home.current} onClick={goHome} open={goHome} /> : null}
          {/* The person's pins, each going straight to its place. */}
          {!inWs && pins.length ? (
            <div className="sp-bench__acts" role="group" aria-label="Pinned" {...(arranging ? { 'data-drop-into': 'pinned' } : {})}>
              {pins.map((e) => (
                <Act
                  key={e.id}
                  icon={e.icon ?? 'pin'}
                  label={e.label}
                  badge={e.badge}
                  mark={e.current || e.within}
                  slot={e.slot}
                  onClick={(el) => (arranging && e.slot ? openMenu(el, arrangeMenu(nav, e.slot), { label: `Arrange ${e.label}`, sheet: true }) : e.open())}
                  open={() => e.open()}
                />
              ))}
            </div>
          ) : null}
          {/* A workspace's local navigation only changes the side bar: a list shows there, a page draws there. */}
          {inWs && parts
            ? parts.left.map((e) =>
                e.kind === 'set' || e.kind === 'collection' ? (
                  <Act
                    key={e.id}
                    icon={e.icon ?? 'list'}
                    label={e.label}
                    {...(e.kind === 'collection' ? { badge: e.badge } : {})}
                    slot={e.slot}
                    pressed={leftOn && leftShown?.id === e.id}
                    mark={e.kind !== 'set' && (e.within || e.current)}
                    onClick={() => pickList(e.id)}
                    {...(e.kind === 'collection' ? { open: () => e.open() } : {})}
                    {...(e.kind === 'collection'
                      ? { menu: [...e.state.actions().map((x) => ({ label: x.label, ...(x.icon ? { icon: x.icon } : {}), run: x.run })), { label: `Open ${e.label} as a tab`, icon: 'external', run: () => e.open() }] }
                      : {})}
                  />
                ) : (
                  <Act
                    key={e.id}
                    icon={e.icon ?? 'file'}
                    label={e.label}
                    badge={(e as Place).badge}
                    slot={e.slot}
                    pressed={leftOn && leftShown?.id === e.id}
                    onClick={() => pickList(e.id)}
                    open={() => (e as Place).open()}
                    menu={[...((e as Place).menu ?? []), { label: `Open ${e.label} as a tab`, icon: 'external', run: () => (e as Place).open() }]}
                  />
                ),
              )
            : (
              <div className="sp-bench__acts" role="group" aria-label="Views">
                {views.map(viewAct)}
              </div>
            )}
          <span className="sp-bench__act-fill" />
          {hasSettings ? <Act icon="settings" label="Settings" pressed={settingsOpen} onClick={() => openSettings()} /> : null}
        </nav>
        {/* One surface: the side bars, the editors and the bottom panel share its border, with lines between them. */}
        <div className="sp-bench__frame">
          {leftOn ? (
            <div className="sp-bench__side" style={{ width: sideW }}>
              {arranging ? (
                <aside className="sp-sidebar" aria-label="Customise navigation">
                  <div className="sp-bench__vhead">
                    <h2 className="sp-bench__vtitle">{ws ? ws.title : 'Navigation'}</h2>
                  </div>
                  <div className="sp-sidebar__body">
                    <NavLevel level={ws ? ws.level : nav.rootLevel()} form="sidebar" arrange={nav} label={ws ? ws.title : 'Navigation'} />
                  </div>
                </aside>
              ) : (
                <aside className="sp-sidebar" aria-label={inWs && leftShown ? leftShown.label : leftView!.label}>
                  <ViewBody view={leftView!} {...(inWs ? { list: leftShown ?? null, ...(ws?.ref ? { target: ws.ref } : {}) } : {})} />
                </aside>
              )}
            </div>
          ) : null}
          {leftOn ? <Grip axis="x" before size={sideW} min={200} max={max('x', 0.4)} onSize={setSideW} label="Resize the side bar" /> : null}
          <div className="sp-bench__centre">
            <div className="sp-bench__upper">
              <EditorArea
                tools={barTools}
                actions={actions}
                sub={
                  set || pages ? (
                    <>
                      {pages ? <PageStrip level={level} /> : null}
                      {set ? <SetTabs set={set} /> : null}
                    </>
                  ) : undefined
                }
                newMenu={newItems}
              />
            </div>
            {bottom ? <Grip axis="y" size={bottomH} min={120} max={max('y', 0.75)} onSize={setBottomH} label="Resize the panel" /> : null}
            {bottom ? (
              <div className="sp-bench__region sp-bench__region--bottom" style={{ height: bottomH }}>
                <PanelView key={bottom.id} panel={bottom} className="sp-bench__aux" />
              </div>
            ) : null}
          </div>
          {rightOn ? <Grip axis="x" size={rightW} min={240} max={max('x', 0.5)} onSize={setRightW} label="Resize the right side bar" /> : null}
          {rightOn ? (
            <div className="sp-bench__region" style={{ width: rightW }}>
              {/* A tool's layer loads and polls what it lists while it shows here, as a place's does in the editors. */}
              {shownRight?.kind === 'collection' && rightLayer ? createElement(rightLayer, { key: shownRight.state.key, ...(shownRight.state.target ? { target: shownRight.state.target } : {}) }) : null}
              <aside className="sp-bench__aux sp-bench__right sp-sidebar" aria-label={rightTabs.find((t) => t.id === rightShown)?.label ?? 'Right side bar'}>
                {rightPanel ? (
                  <>
                    <div className="sp-bench__vhead">
                      {panelTool || nav.panelTrail().length > 1 ? (
                        <IconButton
                          icon="arrow-left"
                          size="sm"
                          label={nav.panelTrail().length > 1 ? 'Back' : `Back to ${panelTool!.label}`}
                          onClick={() => (nav.panelTrail().length > 1 ? nav.panelBack() : nav.closePanel())}
                        />
                      ) : null}
                      <h2 className="sp-bench__vtitle">{panelTool && nav.panelTarget() ? nav.nameOf(nav.panelTarget()!, rightPanel.label) : rightPanel.label}</h2>
                      <IconButton icon="x" size="sm" label="Close the panel" shortcut="escape" onClick={() => nav.closePanel()} />
                    </div>
                    <PanelView key={rightPanel.id} panel={rightPanel} head={false} className="sp-bench__panel" />
                  </>
                ) : shownRight ? (
                  <SidePane key={shownRight.id} entry={shownRight} {...(ws?.ref ? { target: ws.ref } : {})} />
                ) : null}
              </aside>
            </div>
          ) : null}
        </div>
        {rail ? (
          <nav className="sp-bench__activity sp-bench__activity--right" aria-label={ws ? `${ws.title} tools` : 'Right side bar'}>
            {rightTabs.map((t) => (
              <Act
                key={t.id}
                icon={t.icon}
                label={t.label}
                slot={t.slot}
                pressed={rightOn && rightShown === t.id}
                end
                shortcut={t.id === rightShown ? 'mod+alt+b' : undefined}
                onClick={() => pickRight(t.id)}
                menu={[
                  ...(t.id === PANEL || t.id === panelTool?.id ? [{ label: 'Close the panel', icon: 'x', run: () => nav.closePanel() }] : []),
                  ...(rightOn ? [{ label: 'Hide the side bar', icon: 'panel-right-close', run: () => put({ ...stateRef.current, rightOpen: false }) }] : []),
                ]}
              />
            ))}
            {/* At the foot, a workspace's local actions, which open in the editors. */}
            {parts && parts.out.length > 0 ? <span className="sp-bench__act-fill" /> : null}
            {parts?.out.map((e) => <PlaceAct key={e.id} entry={e} end />)}
          </nav>
        ) : null}
      </div>
    </div>
  );
}

/**
 * A view in a side bar: one line with the way to the place shown, starting with the view's name, or
 * just its name when the place is elsewhere (in a workspace, the name of what it lists); under it the place's level when it went into one (a subject with pages,
 * a thing), else the view's entries. The view's name shows the view's entries without moving the place, until the
 * place changes.
 */
function ViewBody(p: {
  view: View;
  /** An entry was picked: the side bar shows where it went, even when that is where it already was. */
  onPick?: () => void;
  /** In a workspace: what its side bar shows (null when it has nothing), and the thing it is. */
  list?: SideEntry | null;
  target?: Ref;
}): ReactElement {
  // A workspace's list or page, or a collection's view: one pane, its head one line. Outside a workspace the side bar
  // never drills: it is the view's tree, its lists folding out under their rows, and what is open is marked in it.
  if (p.list) return <SidePane key={p.list.id} entry={p.list} {...(p.target ? { target: p.target } : {})} />;
  if (p.list === null)
    return (
      <>
        <div className="sp-bench__vhead">
          <h2 className="sp-bench__vtitle">{p.view.label}</h2>
        </div>
        <div className="sp-sidebar__body" />
      </>
    );
  if (p.view.collection) return <SidePane key={p.view.collection.state.key} entry={p.view.collection} label={p.view.label} />;
  return <LevelPane key={p.view.id} label={p.view.label} level={{ key: `view:${p.view.id}`, depth: -1, entries: p.view.entries }} {...(p.onPick ? { onPick: p.onPick } : {})} />;
}

/** The first place among entries, inside sections too: what Enter in a search opens. */
function firstPlace(entries: readonly Entry[]): Entry | undefined {
  for (const e of entries) {
    if (e.kind === 'section') {
      const inner = firstPlace(e.entries);
      if (inner) return inner;
    } else if (e.kind !== 'set') return e;
  }
  return undefined;
}

/**
 * A view's places as one pane (Settings, the hub's places): its name or the way here, and a search behind an icon
 * (Ctrl+F while focus is in the pane), on a row under the head, that keeps the places whose names, or the settings
 * they hold, match. Enter opens the first; Escape closes it.
 */
function LevelPane(p: { label: string; title?: ReactNode; level: Level; onPick?: () => void }): ReactElement {
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const headRef = useRef<HTMLDivElement | null>(null);
  const focusSearch = () => queueMicrotask(() => headRef.current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus());
  useEffect(() => {
    if (searching) focusSearch();
  }, [searching]);
  const entries = matchEntries(p.level.entries, query);
  const close = () => {
    setQuery('');
    setSearching(false);
  };
  return (
    <>
      <div className="sp-bench__vhead">
        {p.title ?? <h2 className="sp-bench__vtitle">{p.label}</h2>}
        <span className="sp-bench__vfill" />
        <span className="sp-head-acts">
          <span className="sp-bench__vsearch-btn" data-pane-search="">
            <IconButton icon="search" size="sm" label={`Search ${p.label}`} shortcut="mod+f" variant={query ? 'default' : 'ghost'} onClick={() => (searching ? focusSearch() : setSearching(true))} />
          </span>
        </span>
      </div>
      {searching || query ? (
        // biome-ignore lint/a11y/noStaticElementInteractions: Escape and Enter from the search inside
        <div
          className="sp-head-row sp-bench__vrow"
          ref={headRef}
          onKeyDown={(ev) => {
            if (ev.key === 'Escape') {
              ev.preventDefault();
              ev.stopPropagation();
              close();
            } else if (ev.key === 'Enter') {
              const first = firstPlace(entries);
              if (!first || first.kind === 'section' || first.kind === 'set') return;
              ev.preventDefault();
              first.open();
              p.onPick?.();
            }
          }}
        >
          <div className="sp-head-row__search">
            <SearchField value={query} onChange={setQuery} label={`Search ${p.label}`} placeholder={`Search ${p.label}`} />
            <IconButton icon="x" size="sm" label="Close the search" shortcut="escape" onClick={close} />
          </div>
        </div>
      ) : null}
      <div className="sp-sidebar__body">
        {entries.length ? (
          <NavLevel level={{ ...p.level, entries }} form="sidebar" scope={false} label={p.label} {...(p.onPick ? { onPick: p.onPick } : {})} />
        ) : (
          <Empty title="Nothing matches" />
        )}
      </div>
    </>
  );
}

/**
 * A single view of a workspace on a rail: it opens in the editors, so it is never pressed (that is for what shows a
 * side bar); it is marked where the place shown is.
 */
function PlaceAct(p: { entry: Place; end?: boolean }): ReactElement {
  const e = p.entry;
  const label = typeof e.badge === 'number' ? `${e.label} (${e.badge})` : e.label;
  return <Act icon={e.icon ?? 'file'} label={label} slot={e.slot} end={p.end} current={e.current} mark={e.within} onClick={() => e.open()} open={() => e.open()} {...(e.menu?.length ? { menu: e.menu } : {})} />;
}

/** The pages of a thing gone into inside a workspace, as a strip over the editor: the side bars stay the workspace's. */
function PageStrip(p: { level: Level }): ReactElement {
  const pages = flat(p.level.entries).filter((e): e is Place => e.kind === 'page' || e.kind === 'subject' || (e.kind === 'collection' && e.show === 'own'));
  return (
    <div className="sp-bench__tabs sp-bench__tabs--pages" role="tablist" aria-label={`${p.level.title ?? 'Pages'} pages`}>
      {pages.map((e) => (
        <Tab key={e.id} label={e.label} {...(e.icon ? { icon: e.icon } : {})} current={e.current || e.within} onOpen={() => e.open()} />
      ))}
    </div>
  );
}

/** A list's tools in a side bar's head: its primary action as a button, the rest in a menu, and a way to its table. */
/**
 * What a workspace's side bar shows: a list's items (its layer loading them), or a page drawn in the side bar. Kept
 * apart from the pane's head: the head redraws when its collection changes, and a layer that tells its collection it
 * changed after each draw (Rookery's do) would redraw with it, without end.
 */
const SideBody = memo(function SideBody(p: { entry: SideEntry; target?: Ref }): ReactElement {
  const e = p.entry;
  if (e.kind === 'set')
    return (
      <div className="sp-sidebar__body">
        <NavSet entry={e} form="sidebar" />
      </div>
    );
  if (e.kind === 'collection') {
    const layer = e.state.node().layer;
    return (
      <div className="sp-sidebar__body">
        {layer ? createElement(layer, { key: e.state.key, ...(e.state.target ? { target: e.state.target } : {}) }) : null}
        <NavCollection key={e.state.key} entry={e} form="sidebar" bare query={false} />
      </div>
    );
  }
  const n = nav.node(e.id);
  if (n?.kind !== 'page') return <div className="sp-sidebar__body" />;
  const props = p.target ? { target: p.target } : {};
  return (
    <div className="sp-sidebar__body sp-bench__sidepage" data-fill={n.fill ? '' : undefined}>
      {/* Its dialogs, unless the editors show it and have them already. */}
      {n.layer && !e.current ? <Guarded component={n.layer} props={props} what="its dialogs" /> : null}
      <Guarded component={n.render as ComponentType<{ target?: Ref }>} props={props} what={n.label} />
    </div>
  );
});

/** A side bar's tools in its head: a list's, or a page's actions in a menu and a way to open it as a tab. */
/**
 * A side view as one pane: a head of one line and what it shows under it. The head holds its name (or the page's own
 * title, from `PageHead`), its main actions as icons, its search behind an icon (Ctrl+F while focus is in the pane)
 * and a menu of view options: the sort, filters and grouping, the other actions, Open as a tab. The search and its
 * filters open on a row under the head; Escape closes it.
 */
function SidePane(p: { entry: SideEntry; target?: Ref; label?: string }): ReactElement {
  const e = p.entry;
  const [titleEl, setTitleEl] = useState<HTMLElement | null>(null);
  const [toolsEl, setToolsEl] = useState<HTMLElement | null>(null);
  const [searching, setSearching] = useState(false);
  const headRef = useRef<HTMLDivElement | null>(null);
  const coll = e.kind === 'collection' ? e : undefined;
  const s = coll?.state;
  useCollectionVersion(s);
  const node = s?.node();
  const page = e.kind === 'page' ? nav.node(e.id) : undefined;
  const [pageActs, setPageActs] = useState<ActionItem[]>();
  const [pageSearch, setPageSearch] = useState<HeadSearch>();
  const [pageTools, setPageTools] = useState<PlacedTool[]>();
  const [headEl, setHeadEl] = useState<HTMLDivElement | null>(null);
  const acts: ActionItem[] = [...(s ? s.actions() : page?.kind === 'page' ? (page.actions?.(p.target) ?? []) : []), ...(pageActs ?? [])];
  const label = p.label ?? e.label;
  const menu: MenuItem[] = [
    ...(s ? queryMenu(s) : []),
    ...(e.kind !== 'set' ? [{ label: `Open ${label} as a tab`, icon: 'external', group: 'open', run: () => (e as Place | CollectionEntry).open() }] : []),
  ];
  const q = s?.query();
  const filtered = !!(q?.text || Object.values(q?.facets ?? {}).some((v) => v.length) || pageSearch?.value);
  const searchable = !!node?.search || !!pageSearch;
  // The head's line keeps room for the name and its own buttons (the search and the menu); what else fits is placed
  // on it, and what doesn't goes to the row under it.
  const head = useHeadLayout({ line: headEl, reserve: TITLE_ROOM + ICON * (1 + (searchable ? 1 : 0)), actions: acts, tools: pageTools ?? [], row: 'fit' });
  const lineTools = head.line;
  const rowTools = head.row;
  // The search opens on a row under the head, which keeps its name and buttons; it stays while it narrows the list.
  const searchOpen = (searching || filtered) && (!!s || !!pageSearch);
  const focusSearch = () => queueMicrotask(() => headRef.current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus());
  useEffect(() => {
    if (searching) focusSearch();
  }, [searching]);
  const close = () => {
    s?.setQuery({ text: '', facets: {} });
    pageSearch?.onChange('');
    setSearching(false);
  };
  return (
    <>
      <div className="sp-bench__vhead" ref={setHeadEl}>
        <h2 className="sp-bench__vtitle">{label}</h2>
        {/* A page's own title and tools (PageHead) are drawn here; its title takes the name's place. */}
        <span className="sp-bench__vslot sp-bench__vslot--title" ref={setTitleEl} />
        {anchored(lineTools, (t) => t.place, 'start').map((t) => (
          <ToolHost key={t.id} tool={t} />
        ))}
        <span className="sp-bench__vfill" />
        <span className="sp-bench__vslot sp-bench__vslot--tools" ref={setToolsEl} />
        {anchored(lineTools, (t) => t.place, 'end').map((t) => (
          <ToolHost key={t.id} tool={t} />
        ))}
        <HeadActions items={acts} icons={head.icons} menu={menu} label={`${label} view options`}>
          {searchable ? (
            <span className="sp-bench__vsearch-btn" data-pane-search="">
              <IconButton icon="search" size="sm" label={`Search ${label}`} shortcut="mod+f" variant={filtered ? 'default' : 'ghost'} onClick={() => (searchOpen ? focusSearch() : setSearching(true))} />
            </span>
          ) : null}
        </HeadActions>
      </div>
      {searchOpen ? (
        // biome-ignore lint/a11y/noStaticElementInteractions: Escape from the search inside closes it
        <div
          className="sp-head-row sp-bench__vrow"
          ref={headRef}
          onKeyDown={(ev) => {
            if (ev.key !== 'Escape') return;
            ev.preventDefault();
            ev.stopPropagation();
            close();
          }}
        >
          <div className="sp-head-row__search">
            {s ? (
              <CollectionQuery state={s} form="compact" />
            ) : (
              <SearchField value={pageSearch!.value} onChange={pageSearch!.onChange} label={pageSearch!.placeholder} placeholder={pageSearch!.placeholder} />
            )}
            <IconButton icon="x" size="sm" label="Close the search" shortcut="escape" onClick={close} />
          </div>
        </div>
      ) : null}
      {/* What didn't fit the line, on a row of its own under it, which stays put while the pane scrolls. */}
      <HeadRow className="sp-bench__vrow" tools={rowTools} actions={head.rowActions} label={`${label} tools`} />
      <PageHeadSlots slots={{ title: titleEl, tools: toolsEl, actions: setPageActs, search: setPageSearch, place: setPageTools }}>
        <SideBody entry={e} {...(p.target ? { target: p.target } : {})} />
      </PageHeadSlots>
    </>
  );
}

/** What a pane is to Ctrl+F: a side bar or an editor group. */
const PANES = '.sp-sidebar, .sp-egroup';

/**
 * The pane a pane-wide key acts on: the one focus is in, else the one under the pointer, else the one last pressed
 * in. Undefined when none of them is in a pane.
 */
export function paneFor(focused: Element | null, under: Element | null, pressed: Element | null): Element | undefined {
  for (const at of [focused, under, pressed]) {
    const pane = at?.closest(PANES);
    if (pane) return pane;
  }
  return undefined;
}

/**
 * Opens or selects the search of `pane`: the search field in its head (or the row under it) when open, else its head's search button, else
 * the first search field in it. False when the pane has nothing to search.
 */
export function searchPane(pane: Element): boolean {
  const field = pane.querySelector<HTMLInputElement>('.sp-bench__vhead input[type="search"], .sp-head-row__search input[type="search"]');
  if (field) {
    field.focus();
    field.select();
    return true;
  }
  const button = pane.querySelector<HTMLButtonElement>('[data-pane-search] button');
  if (button) {
    button.click();
    return true;
  }
  const any = pane.querySelector<HTMLInputElement>('input[type="search"]');
  if (!any) return false;
  any.focus();
  any.select();
  return true;
}

/** Re-renders when a collection's state changes (its query, its items), so a head drawn from it stays current. */
function useCollectionVersion(s: CollectionEntry['state'] | undefined): void {
  useSyncExternalStore(s?.subscribe ?? noSub, s?.version ?? noVersion, s?.version ?? noVersion);
}
const noSub = () => () => {};
const noVersion = () => 0;

/** A button on the activity bar: an icon, its name as a tooltip, pressed while its view shows, marked where the place shown belongs. */
function Act(p: {
  icon: string;
  label: string;
  /** A count above zero, or a state that marks something unusual, on the icon. */
  badge?: Badge | undefined;
  end?: boolean;
  pressed?: boolean;
  mark?: boolean;
  current?: boolean;
  shortcut?: string;
  onClick: (el: HTMLButtonElement) => void;
  /** Opens what it stands for in the editors: a middle-click does it as a tab of its own. */
  open?: () => void;
  menu?: { label: string; icon?: string; run: () => void }[];
  /** Its place in the person's arrangement, for the customising entries of its context menu. */
  slot?: EntrySlot | undefined;
  /** While customising, the container an entry dragged onto it goes into. */
  into?: string | undefined;
}): ReactElement {
  const open = p.open;
  // The name stays the label, what the shell and keys find it by; the badge is said after it.
  const said = badgeText(p.badge);
  return (
    <button
      {...slotData(p.slot)}
      {...(p.into ? { 'data-drop-into': p.into } : {})}
      type="button"
      className="sp-bench__act"
      aria-label={p.label}
      aria-description={said}
      aria-pressed={p.pressed === undefined ? undefined : p.pressed}
      aria-current={p.current ? 'page' : undefined}
      data-here={p.mark || p.current ? '' : undefined}
      data-tip={said ? `${p.label} · ${said}` : p.label}
      data-tip-keys={p.shortcut}
      data-tip-side={p.end ? 'left' : 'right'}
      onClick={(e) => p.onClick(e.currentTarget)}
      // The middle button's autoscroll would start on press.
      onMouseDown={open ? (e) => e.button === 1 && e.preventDefault() : undefined}
      onAuxClick={
        open
          ? (e) => {
              if (e.button !== 1) return;
              e.preventDefault();
              openInTab(open, e.currentTarget);
            }
          : undefined
      }
      ref={p.menu?.length ? itemMenu(p.menu, { label: `${p.label} view` }) : undefined}
    >
      <Icon name={p.icon} />
      {p.badge !== undefined ? (
        <span className="sp-bench__act-badge" aria-hidden="true">
          <BadgeMark badge={p.badge} />
        </span>
      ) : null}
    </button>
  );
}

function Tab(p: { label: string; icon?: string; current: boolean; onOpen: () => void; onClose?: () => void }): ReactElement {
  return (
    <span className="sp-bench__tab" data-current={p.current ? '' : undefined} onAuxClick={(e) => e.button === 1 && p.onClose?.()}>
      <button
        type="button"
        role="tab"
        aria-selected={p.current}
        tabIndex={p.current ? 0 : -1}
        className="sp-bench__tab-open"
        onClick={p.onOpen}
        onKeyDown={(e) => {
          if (e.key === 'Delete' && p.onClose) {
            e.preventDefault();
            p.onClose();
          } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            const list = e.currentTarget.closest('[role="tablist"]');
            const tabs = Array.from(list?.querySelectorAll<HTMLElement>('[role="tab"]') ?? []);
            const i = tabs.indexOf(e.currentTarget);
            tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length]?.focus();
            e.preventDefault();
          }
        }}
      >
        {p.icon ? <Icon name={p.icon} size="sm" /> : null}
        <span className="sp-bench__tab-label">{p.label}</span>
      </button>
      {p.onClose ? (
        <button type="button" className="sp-bench__tab-close" tabIndex={-1} aria-label={`Close ${p.label}`} onClick={p.onClose}>
          <Icon name="x" size="sm" />
        </button>
      ) : null}
    </span>
  );
}

/** A module's working set, as a second row of tabs under the focused group's. */
function SetTabs(p: { set: SetEntry }): ReactElement {
  const s = p.set;
  return (
    <div className="sp-bench__tabs sp-bench__tabs--set" role="tablist" aria-label={s.label}>
      {s.items.map((it) => (
        <Tab
          key={it.id}
          label={it.label}
          icon={it.icon ?? s.icon}
          current={it.id === s.active}
          onOpen={() => s.open(it)}
          {...(s.close ? { onClose: () => s.close!(it) } : {})}
        />
      ))}
    </div>
  );
}

/** The app's menu, behind its mark at the start of the app bar. Its items are read when it opens. */
function AppMenu(p: { items: () => MenuItem[] }): ReactElement {
  const [items, setItems] = useState<MenuItem[]>([]);
  return (
    <span className="sp-appbar__mark" onPointerDownCapture={() => setItems(p.items())} onKeyDownCapture={() => setItems(p.items())}>
      <Menu items={items} label="Crow menu" className="sp-appbar__menu" align="start">
        <img src={BRAND.icon} alt="" />
      </Menu>
    </span>
  );
}

const fullscreenable = (): boolean => typeof document !== 'undefined' && !!document.fullscreenEnabled;
function toggleFullscreen(): void {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen().catch(() => {});
}

/** The end of the app bar: what modules add to it, the connection while it is not up, and the way back to an app shown under the shell. */
function BarEnd(p: { ctx: LayoutProps['ctx']; app?: LayoutProps['app'] }): ReactElement {
  useContributions(c);
  const items = c.status.list();
  const ordered = [...items.filter((s) => (s.align ?? 'start') === 'start'), ...items.filter((s) => s.align === 'end')];
  return (
    <>
      {ordered.map((s) => {
        return (
          <span key={s.id} className="sp-appbar__status">
            <Guarded component={s.render} props={{}} what={s.label ?? s.id} look="inline" />
          </span>
        );
      })}
      {p.ctx.status !== 'connected' ? (
        <span className="sp-appbar__status" data-tip={`${p.ctx.hub?.name ?? 'Crow'} · ${p.ctx.transport}`}>
          <span className={cx('sp-dot', dotFor(p.ctx.status))} />
          {p.ctx.status}
        </span>
      ) : null}
      {p.app ? (
        <Button variant="primary" size="sm" onClick={() => p.app!.back()}>
          Back to {p.app.name} <Kbd>Esc</Kbd>
        </Button>
      ) : null}
    </>
  );
}
