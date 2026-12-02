/// <reference lib="dom" />
// The workbench layout, after editors and agent workbenches. The activity bar holds the views: one per group of the
// root level (the hub's own screens, Apps, Team, ...) and Settings at the bottom, the only place it is. The side bar
// shows the view picked; it follows the location, so a thing drilled into shows its own level inside the group it
// belongs to, under one line with the history and the way here. A view can be moved to the side bar at the right,
// which also holds the panels modules open. Between them, the editor area with its groups of tabs, a panel at the
// bottom when one opens there, and a status bar. It sits on the same backdrop and layers as the immersive layout.
//
// Inside a workspace (`nav.workspace()`: a thing or subject with something to browse) the rails and side bars are the
// workspace's and are cut by purpose. The activity bar's middle is its local navigation, its home and what there is to
// browse, and only changes the side bar: a list shows its items there, a page draws there. The right rail's top is what
// runs in it, shown in the right side bar the same way; its foot is what sets it up, which opens in the editors. Home
// above the activity bar and Search and Settings below it stay global. A thing gone into deeper inside the workspace
// keeps those, and its own pages are a strip over the editor.

import { createElement, useEffect, useRef, useState, type ComponentType, type ReactElement, type ReactNode } from 'react';
import { cx } from '@crow/kit/common.js';
import { useCell } from '@crow/kit/cell.js';
import { Guarded, PanelView } from '@crow/kit/area.js';
import { Actions, Button, Icon, IconButton, Menu } from '@crow/kit/kit.js';
import { Kbd } from '@crow/kit/primitives.js';
import { HistoryArrows } from '@crow/kit/navigation.js';
import { NavCollection, NavLevel, NavSet } from '@crow/kit/nav-parts.js';
import { escLayer } from '@crow/kit/layers.js';
import { itemMenu } from '@crow/kit/menus.js';
import { keyTaken, keyTarget, typingIn, type CollectionEntry, type Crumb, type Entry, type Level, type PageEntry, type Ref, type Segment, type SetEntry } from '@crow/kit/nav.js';
import { root, useContributions, useNav } from '@crow/kit/root.js';
import { mountPerf } from './perf.js';
import { useRecent } from './recent.js';
import { EditorArea, leaveWorkspace } from './editor-area.js';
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
}

const SETTINGS = 'settings';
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
 * The views, from the root level: the hub's own group with whatever is loose at the root, then each group in its
 * order. Settings is left out of them: it has a view of its own on the activity bar.
 */
export function viewsOf(rootEntries: readonly Entry[]): View[] {
  const entries = placesOf(without(rootEntries, SETTINGS));
  const loose = entries.filter((e) => e.kind !== 'section');
  const out: View[] = [];
  const manage = entries.find((e) => e.kind === 'section' && e.id === 'manage');
  const hub = [...loose, ...(manage?.kind === 'section' ? manage.entries : [])];
  if (hub.length) out.push({ id: 'manage', label: GROUP_LABELS.manage!, icon: GROUP_ICONS.manage!, entries: hub });
  for (const e of entries) {
    if (e.kind !== 'section' || e.id === 'manage' || !e.entries.length) continue;
    // A top-level collection in no group is a view of its own, its icon on the activity bar and its items the side
    // bar's list; what is left of the loose entries is Apps.
    if (e.id === 'apps') {
      for (const x of e.entries) if (x.kind === 'collection') out.push({ id: x.id, label: x.label, icon: x.icon ?? 'list', entries: [x], collection: x });
      const rest = e.entries.filter((x) => x.kind !== 'collection');
      if (rest.length) out.push({ id: e.id, label: e.label ?? 'Apps', icon: GROUP_ICONS.apps!, entries: rest });
      continue;
    }
    out.push({ id: e.id, label: e.label ?? GROUP_LABELS[e.id] ?? e.id, icon: e.icon ?? GROUP_ICONS[e.id] ?? firstIcon(e.entries) ?? 'folder', entries: e.entries });
  }
  return out;
}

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
  const hasSettings = !!nav.node(SETTINGS);
  const settingsView: View | undefined = hasSettings ? { id: SETTINGS, label: 'Settings', icon: 'settings', entries: [] } : undefined;
  const all = [...views, ...(settingsView ? [settingsView] : [])];
  const byId = (id: string | undefined) => all.find((v) => v.id === id);
  const leftViews = views;
  const leftView = byId(state.view) ?? leftViews[0];
  const stack = nav.location().stack;
  const owner = ownerOf(views, stack);
  // The name of the view a place belongs to shows the view's own entries (and the views) without moving the place,
  // until the place changes.
  const at = JSON.stringify(stack);
  const [peek, setPeek] = useState<string | undefined>(undefined);
  const peeking = peek === at;

  // The side bar follows the location: going somewhere shows the view it belongs to.
  useEffect(() => {
    if (!owner) return;
    const s = stateRef.current;
    if (s.side && s.view !== owner) put({ ...s, view: owner });
  }, [owner]);

  // Ctrl+K opens the palette outside text fields; in one it is the field's. Ctrl+Alt+B shows or hides the right side
  // bar. Ctrl+Shift+P and Ctrl+B are the frame's.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || keyTaken(e) || typingIn(keyTarget(e))) return;
      if (!e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        props.openPalette();
      } else if (e.altKey && e.code === 'KeyB') {
        e.preventDefault();
        const s = stateRef.current;
        put({ ...s, rightOpen: !s.rightOpen });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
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
  const ws = nav.workspace();
  // Inside a workspace its level is what the side bars hold; a thing gone into deeper adds only its tools.
  const deeper = !!ws && level.depth > ws.depth;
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

  const title = nav.here().title || 'Crow';
  const actions = nav.actions();
  const stops = nav.stops();
  const set = setOf(level.entries);
  const history = <HistoryArrows behind={stops.behind} ahead={stops.ahead} onBack={() => nav.back()} onForward={() => nav.forward()} />;

  const pick = (id: string) => {
    const s = stateRef.current;
    if (id === SETTINGS && owner !== SETTINGS) nav.go(SETTINGS);
    put(s.side && leftView?.id === id ? { ...s, side: false } : { ...s, view: id, side: true });
  };
  const pickList = (id: string) => {
    const s = stateRef.current;
    put(s.side && leftShown?.id === id ? { ...s, side: false } : { ...s, browse: id, side: true, ...(owner ? { view: owner } : {}) });
  };
  // Home is the root: in a workspace it leaves it for the hub's own places (and their tabs), elsewhere it is the hub's
  // view.
  const hub = views.find((v) => v.id === 'manage');
  const goHome = () => {
    if (inWs) {
      leaveWorkspace();
      put({ ...stateRef.current, ...(hub ? { view: hub.id } : {}), side: true });
    } else if (hub) pick(hub.id);
    else nav.home();
  };
  const viewAct = (v: View) => (
    <Act
      key={v.id}
      icon={v.icon}
      label={v.label}
      pressed={leftOn && leftView?.id === v.id}
      mark={owner === v.id}
      onClick={() => pick(v.id)}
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
  const rightTabs: { id: string; label: string; icon: string }[] = [
    // A workspace's local side bar, in its order; tools of a thing gone into deeper come after.
    ...(parts ? [...parts.right, ...tools.filter((t) => !parts.right.includes(t))] : tools).map((e) => ({ id: e.id, label: e.label, icon: e.icon ?? (e.kind === 'collection' ? 'list' : 'file') })),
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
      {actions.length > 0 ? <Actions items={actions} label={`${title} actions`} /> : null}
      {props.next ? <IconButton icon={props.next.icon} size="sm" label={props.next.label} shortcut="mod+b" onClick={() => props.next!.run()} /> : null}
      {props.app ? (
        <Button variant="primary" size="sm" onClick={() => props.app!.back()}>
          Back to {props.app.name} <Kbd>Esc</Kbd>
        </Button>
      ) : null}
    </>
  );
  const max = (axis: 'x' | 'y', share: number) => () => (axis === 'x' ? window.innerWidth : window.innerHeight) * share;
  const leftOn = state.side && !!leftView;

  // Every region keeps its place in the tree whether or not the ones beside it show, so opening a panel or a side
  // bar never draws the editors anew.
  return (
    <div className="sp-workspace sp-bench">
      <div className="sp-perf" hidden ref={perfRef} />
      <div className={cx('sp-bench__body', { 'sp-bench__body--rail': rail })}>
        <nav className="sp-bench__activity" aria-label={inWs && ws ? ws.title : 'Views'}>
          <Act
            icon="home"
            label={hub?.label ?? 'Home'}
            pressed={!inWs && leftOn && !!hub && leftView?.id === hub.id}
            mark={!inWs && !!hub && owner === hub.id}
            onClick={goHome}
            {...(leftOn ? { menu: [{ label: 'Hide the side bar', icon: 'panel-left-close', run: () => put({ ...stateRef.current, side: false }) }] } : {})}
          />
          <span className="sp-bench__act-gap" />
          {/* A workspace's local navigation only changes the side bar: a list shows there, a page draws there. */}
          {inWs && parts
            ? parts.left.map((e) =>
                e.kind === 'set' || e.kind === 'collection' ? (
                  <Act
                    key={e.id}
                    icon={e.icon ?? 'list'}
                    label={e.label}
                    pressed={leftOn && leftShown?.id === e.id}
                    mark={e.kind !== 'set' && (e.within || e.current)}
                    onClick={() => pickList(e.id)}
                    {...(e.kind === 'collection'
                      ? { menu: [...e.state.actions().map((x) => ({ label: x.label, ...(x.icon ? { icon: x.icon } : {}), run: x.run })), { label: `Open ${e.label} as a tab`, icon: 'external', run: () => e.open() }] }
                      : {})}
                  />
                ) : (
                  <Act
                    key={e.id}
                    icon={e.icon ?? 'file'}
                    label={e.label}
                    pressed={leftOn && leftShown?.id === e.id}
                    onClick={() => pickList(e.id)}
                    menu={[...((e as Place).menu ?? []), { label: `Open ${e.label} as a tab`, icon: 'external', run: () => (e as Place).open() }]}
                  />
                ),
              )
            : views.filter((v) => v !== hub).map(viewAct)}
          <span className="sp-bench__act-fill" />
          <Act icon="search" label="Search" shortcut="Ctrl K" onClick={() => props.openPalette()} />
          {settingsView ? <Act icon="settings" label="Settings" pressed={leftOn && leftView?.id === SETTINGS} mark={owner === SETTINGS} onClick={() => pick(SETTINGS)} /> : null}
        </nav>
        {/* One surface: the side bars, the editors and the bottom panel share its border, with lines between them. */}
        <div className="sp-bench__frame">
          {leftOn ? (
            <div className="sp-bench__side" style={{ width: sideW }}>
              <aside className="sp-sidebar" aria-label={inWs && leftShown ? leftShown.label : leftView!.label}>
                <ViewBody
                  view={leftView!}
                  owner={owner}
                  history={history}
                  peeking={peeking}
                  onPeek={() => setPeek(at)}
                  {...(inWs ? { list: leftShown ?? null, ...(ws?.ref ? { target: ws.ref } : {}) } : {})}
                />
              </aside>
            </div>
          ) : null}
          {leftOn ? <Grip axis="x" before size={sideW} min={200} max={max('x', 0.4)} onSize={setSideW} label="Resize the side bar" /> : null}
          <div className="sp-bench__centre">
            <div className="sp-bench__upper">
              <EditorArea
                {...(leftOn ? {} : { start: history })}
                tools={barTools}
                sub={
                  set || deeper ? (
                    <>
                      {deeper ? <PageStrip level={level} /> : null}
                      {set ? <SetTabs set={set} /> : null}
                    </>
                  ) : undefined
                }
                home={() => <NavLevel level={nav.level()} form="home" label="Home" />}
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
                      <h2 className="sp-bench__vtitle">{panelTool ? (nav.panelTarget()?.label ?? rightPanel.label) : rightPanel.label}</h2>
                      <IconButton icon="x" size="sm" label="Close the panel" shortcut="escape" onClick={() => nav.closePanel()} />
                    </div>
                    <PanelView key={rightPanel.id} panel={rightPanel} head={false} className="sp-bench__panel" />
                  </>
                ) : shownRight ? (
                  <>
                    <div className="sp-bench__vhead">
                      <h2 className="sp-bench__vtitle">{shownRight.label}</h2>
                      <SideTools entry={shownRight} {...(ws?.ref ? { target: ws.ref } : {})} />
                    </div>
                    <SideBody entry={shownRight} {...(ws?.ref ? { target: ws.ref } : {})} />
                  </>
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
                pressed={rightOn && rightShown === t.id}
                shortcut={t.id === rightShown ? 'Ctrl Alt B' : undefined}
                onClick={() => pickRight(t.id)}
                menu={[
                  ...(t.id === PANEL || t.id === panelTool?.id ? [{ label: 'Close the panel', icon: 'x', run: () => nav.closePanel() }] : []),
                  ...(rightOn ? [{ label: 'Hide the side bar', icon: 'panel-right-close', run: () => put({ ...stateRef.current, rightOpen: false }) }] : []),
                ]}
              />
            ))}
            {/* At the foot, a workspace's local actions, which open in the editors. */}
            {parts && parts.out.length > 0 ? <span className="sp-bench__act-fill" /> : null}
            {parts?.out.map((e) => <PlaceAct key={e.id} entry={e} />)}
          </nav>
        ) : null}
      </div>
      <StatusBar ctx={ctx} layout={props.next ? { label: props.next.label, run: props.next.run } : undefined} />
    </div>
  );
}

/**
 * A view in a side bar: one line with the history and the way to the place shown, starting with the view's name, or
 * just its name when the place is elsewhere; under it the place's level when it went into one (a subject with pages,
 * a thing), else the view's entries. The view's name shows the view's entries without moving the place, until the
 * place changes.
 */
function ViewBody(p: {
  view: View;
  owner: string | undefined;
  history?: ReactNode;
  peeking: boolean;
  onPeek: () => void;
  /** In a workspace: what its side bar shows (null when it has nothing), and the thing it is. */
  list?: SideEntry | null;
  target?: Ref;
}): ReactElement {
  const level = nav.level();
  const ws = p.list !== undefined;
  const inside = p.owner === p.view.id && level.depth >= 0 && (ws || !p.peeking);
  const root: Level = { key: `view:${p.view.id}`, depth: -1, entries: p.view.entries };
  const crumbs: Crumb[] = [];
  if (inside) {
    const trail = nav.trail();
    // A view that is one place, such as Settings, is named once.
    if (!ws && trail[0]?.label !== p.view.label) crumbs.push({ depth: -1, label: p.view.label, current: false, go: p.onPeek });
    crumbs.push(...trail);
  }
  // A collection's view lists its items, as the right side bar lists a tool's, until a thing of it is gone into.
  const list =
    ws
      ? undefined
      : !inside && p.view.collection
        ? (flat(level.entries).find((e): e is CollectionEntry => e.kind === 'collection' && e.id === p.view.id) ?? p.view.collection)
        : undefined;
  const layer = list?.state.node().layer;
  return (
    <>
      <div className="sp-bench__vhead">
        {p.history}
        {crumbs.length > 1 ? <SlashTrail crumbs={crumbs} trailing={false} label="Where this is" /> : <h2 className="sp-bench__vtitle">{p.view.label}</h2>}
        {list ? <ListTools entry={list} /> : ws && p.list ? <SideTools entry={p.list} {...(p.target ? { target: p.target } : {})} /> : null}
      </div>
      {ws ? (
        p.list ? <SideBody entry={p.list} {...(p.target ? { target: p.target } : {})} /> : <div className="sp-sidebar__body" />
      ) : (
      <div className="sp-sidebar__body">
        {list ? (
          <>
            {/* Its layer loads what it lists while it shows here, whether or not its table is open. */}
            {layer ? createElement(layer, { key: list.state.key, ...(list.state.target ? { target: list.state.target } : {}) }) : null}
            <NavCollection key={list.state.key} entry={list} form="sidebar" bare />
          </>
        ) : (
          <NavLevel level={inside ? { ...level, entries: placesOf(level.entries) } : root} form="sidebar" scope={false} label={p.view.label} />
        )}
      </div>
      )}
    </>
  );
}

/**
 * A single view of a workspace on a rail: it opens in the editors, so it is never pressed (that is for what shows a
 * side bar); it is marked where the place shown is.
 */
function PlaceAct(p: { entry: Place }): ReactElement {
  const e = p.entry;
  const label = typeof e.badge === 'number' ? `${e.label} (${e.badge})` : e.label;
  return <Act icon={e.icon ?? 'file'} label={label} current={e.current} mark={e.within} onClick={() => e.open()} {...(e.menu?.length ? { menu: e.menu } : {})} />;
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
function ListTools(p: { entry: CollectionEntry }): ReactElement {
  const acts = p.entry.state.actions();
  const primary = acts.find((a) => a.primary);
  const rest = acts.filter((a) => a !== primary);
  return (
    <>
      {primary ? <IconButton icon={primary.icon ?? 'plus'} size="sm" label={primary.label} onClick={() => primary.run()} /> : null}
      {rest.length > 0 ? <Menu items={rest} label={`${p.entry.label} actions`} /> : null}
      <IconButton icon="external" size="sm" label={`Open ${p.entry.label} as a tab`} onClick={() => p.entry.open()} />
    </>
  );
}

/** What a workspace's side bar shows: a list's items (its layer loading them), or a page drawn in the side bar. */
function SideBody(p: { entry: SideEntry; target?: Ref }): ReactElement {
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
        <NavCollection key={e.state.key} entry={e} form="sidebar" bare />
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
}

/** A side bar's tools in its head: a list's, or a page's actions in a menu and a way to open it as a tab. */
function SideTools(p: { entry: SideEntry; target?: Ref }): ReactElement | null {
  const e = p.entry;
  if (e.kind === 'set') return null;
  if (e.kind === 'collection') return <ListTools entry={e} />;
  const n = nav.node(e.id);
  const acts = n?.kind === 'page' ? (n.actions?.(p.target) ?? []) : [];
  return (
    <>
      {acts.length > 0 ? <Menu items={acts} label={`${e.label} actions`} /> : null}
      <IconButton icon="external" size="sm" label={`Open ${e.label} as a tab`} onClick={() => e.open()} />
    </>
  );
}

/** A button on the activity bar: an icon, its name as a tooltip, pressed while its view shows, marked where the place shown belongs. */
function Act(p: { icon: string; label: string; pressed?: boolean; mark?: boolean; current?: boolean; shortcut?: string; onClick: () => void; menu?: { label: string; icon?: string; run: () => void }[] }): ReactElement {
  return (
    <button
      type="button"
      className="sp-bench__act"
      aria-label={p.label}
      aria-pressed={p.pressed === undefined ? undefined : p.pressed}
      aria-current={p.current ? 'page' : undefined}
      data-here={p.mark || p.current ? '' : undefined}
      data-tip={p.shortcut ? `${p.label}  ${p.shortcut}` : p.label}
      onClick={p.onClick}
      ref={p.menu?.length ? itemMenu(p.menu, { label: `${p.label} view` }) : undefined}
    >
      <Icon name={p.icon} />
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

/** The window's last line: the hub and its connection, the status items modules add, and the layout. */
function StatusBar(p: { ctx: LayoutProps['ctx']; layout?: { label: string; run: () => void } }): ReactElement {
  useContributions(c);
  const items = c.status.list();
  const draw = (align: 'start' | 'end') =>
    items
      .filter((s) => (s.align ?? 'start') === align)
      .map((s) => {
        const C = s.render;
        return (
          <span key={s.id} className="sp-bench__status-item">
            <C />
          </span>
        );
      });
  return (
    <footer className="sp-bench__status">
      <span className="sp-bench__status-item" title="Hubs are switched in Settings">
        <span className={cx('sp-dot', dotFor(p.ctx.status))} />
        {p.ctx.hub?.name ?? 'Crow'}
        <span className="sp-faint">·</span>
        {p.ctx.status}
        <span className="sp-faint">·</span>
        {p.ctx.transport}
      </span>
      {draw('start')}
      <span className="sp-bench__status-fill" />
      {draw('end')}
      {p.layout ? (
        <button type="button" className="sp-bench__status-item sp-bench__status-btn" onClick={p.layout.run} title={`${p.layout.label} layout (Ctrl B)`}>
          <Icon name="layout-grid" size="sm" />
          {p.layout.label}
        </button>
      ) : null}
    </footer>
  );
}
