/// <reference lib="dom" />
// The widget board behind every area that shows widgets the person arranges: Home's dashboard, a project's, the side
// of a chat. The board holds a person's layout of an area and every change to it; the parts draw its zones where the
// view puts them. Editing is in place: while it is on, a widget drags (a finger by its grip), resizes from its foot,
// opens its settings on a press and has a menu; each zone is marked as a place to drop, and says it doesn't take a
// widget dragged over it that it can't hold; its Add offers only the widgets that fit it.

import { Drawer } from '@base-ui/react/drawer';
import { Popover } from '@base-ui/react/popover';
import { createElement, type ComponentType, type PointerEvent as ReactPointerEvent, type ReactElement, type ReactNode, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { StoreHub, cell, useVersion } from './cell.js';
import { cx } from './common.js';
import { def } from './def.js';
import { ErrorBoundary } from './guard.js';
import { Button, Form, Icon, IconButton, Menu } from './kit.js';
import { Select } from './controls.js';
import { itemMenu } from './menus.js';
import type { MenuItem } from './nav.js';
import { refuse, type Verdict } from './placement.js';
import { usePhone } from './phone.js';
import type { WidgetBoardActionsProps, WidgetBoardProps, WidgetDashboardProps, WidgetRowsProps, WidgetZoneProps } from './types.js';
import { type GridItem, normalizeGrid, placeInGrid } from './widget-grid.js';
import { WidgetGrid } from './widget-grid-view.js';
import {
  WIDGET_FORM_LABEL,
  moveWidget,
  newWidgetId,
  stepWidget,
  widgetConfig,
  widgetFormsIn,
  widgetPlacementType,
  widgetVerdict,
  type Widget,
  type WidgetArea,
  type WidgetConfig,
  type WidgetForm,
  type WidgetPlacement,
  type WidgetZoneDef,
} from './widget-model.js';
import type { WidgetLayoutStore } from './widget-store.js';

export interface WidgetBoardOptions<X> {
  /** The area: what it accepts and provides, and its zones in the order Move to lists them. */
  area: WidgetArea;
  /** The widgets there are (a registry's, or the view's own); the board offers those that fit the area. */
  widgets: () => readonly Widget<X>[];
  /**
   * The layout until the person changes it, and after Reset. A function is read each time, so a dashboard of what
   * modules contribute follows them as they come until the person arranges it.
   */
  initial: WidgetPlacement[] | (() => WidgetPlacement[]);
  /** Where the layout is kept (`keepWidgetLayout`). Without it the layout lasts as long as the board. */
  store?: WidgetLayoutStore;
  /** What every widget reads, such as the project or conversation shown. Undefined, the zones draw nothing. */
  context: () => X | undefined;
  /**
   * The zone a zone's widgets show in at a width of the measured element (`measure`), so a side column folds into a
   * bar on a narrow window and comes back when there is room. The layout itself never changes for it.
   */
  fit?: (zone: string, width: number) => string;
  /** A widget with nothing to say (`Widget.live`) leaves its zone outside editing. */
  hideEmpty?: boolean;
  /** A card in a column is one line until opened, and folds back from its corner. */
  collapsible?: boolean;
}

/** One of the board's actions, for a view's header: Edit widgets, or Reset, Share and Done while editing. */
export interface WidgetBoardAction {
  id: 'widgets-edit' | 'widgets-reset' | 'widgets-share' | 'widgets-unshare' | 'widgets-done';
  label: string;
  icon?: string;
  primary?: boolean;
  /** Belongs in the header's overflow menu. */
  overflow?: boolean;
  run: () => void;
}

interface Drag {
  id: string;
  x: number;
  y: number;
  /** Where in the widget it was grabbed. */
  dx: number;
  dy: number;
  w: number;
  h: number;
  form: WidgetForm;
}

export interface WidgetBoardState<X> {
  readonly options: WidgetBoardOptions<X>;
  subscribe: (listener: () => void) => () => void;
  version: () => number;
  layout: () => WidgetPlacement[];
  setLayout: (next: WidgetPlacement[]) => void;
  editing: () => boolean;
  setEditing: (on: boolean) => void;
  /** The widget whose settings are open, while editing. */
  settingsOf: () => string | null;
  openSettings: (id: string | null) => void;
  /** The width `fit` reads. Give the element that decides it to `measure` as a ref. */
  width: () => number;
  measure: (el: HTMLElement | null) => void;
  zone: (id: string) => WidgetZoneDef | undefined;
  /** Whether a zone shows at this width: `fit` keeps its own widgets in it. */
  visible: (zone: WidgetZoneDef) => boolean;
  /** The widgets that show in a zone now, in order, its folded zones' included. */
  itemsIn: (zone: WidgetZoneDef) => WidgetPlacement[];
  /** The widgets offered here now: those the area takes whose `when` holds. */
  widgets: () => Widget<X>[];
  typeOf: (p: WidgetPlacement) => Widget<X> | undefined;
  configOf: (p: WidgetPlacement) => WidgetConfig;
  /** The form a widget takes in a zone: a grown row, the person's pick, a collapsed line or the zone's own. */
  formOf: (p: WidgetPlacement, zone: WidgetZoneDef) => WidgetForm;
  isRow: (p: WidgetPlacement, zone: WidgetZoneDef) => boolean;
  /** The widgets of a zone that grew to a full row now: sparrow.widget-rows@1 draws them, apart from the zone. */
  rowsIn: (zone: WidgetZoneDef) => WidgetPlacement[];
  /** Sets a widget's form and, for a card in a column, its height: what resizing it does. */
  setSize: (id: string, form: WidgetForm | undefined, height?: number) => void;
  moveTo: (id: string, zone: string, before?: string) => void;
  step: (id: string, by: -1 | 1) => void;
  remove: (id: string) => void;
  /** Places a new instance of a widget, last in `zone` (default the first zone it fits), and gives its key. */
  add: (type: string, zone?: string) => string;
  setForm: (id: string, form: WidgetForm | undefined) => void;
  setConfig: (id: string, config: WidgetConfig) => void;
  toggleOpen: (id: string) => void;
  reset: () => void;
  /** What a zone's Add offers: the widgets that fit it, not placed yet or placed more than once. */
  addable: (zone: string) => Widget<X>[];
  /** Whether a widget may go in a zone, and why not. */
  takes: (type: string, zone: string) => Verdict;
  /** The board's actions for a view's header; sparrow.widget-board-actions@1 draws them. */
  actions: () => WidgetBoardAction[];
  drag: () => Drag | null;
  target: () => { zone: string; before?: string } | null;
  /** Why the zone under a dragged widget doesn't take it, while it is over one that doesn't. */
  refusal: () => string | undefined;
  /** Starts dragging a widget of a row or column zone from a press on it (a finger's on its grip). */
  startDrag: (e: PointerEvent, id: string, item: HTMLElement, form: WidgetForm) => void;
  /** Zone elements, for finding where a drag lands. */
  zoneEls: Map<string, HTMLElement>;
  /** The form the dragged widget takes over where it would land. */
  ghostForm: () => WidgetForm;
  /** A widget changing zone remounts, and its settings popover reports closing as it goes: not the person's close. */
  moving: () => string | undefined;
  /** Disconnects the board's ResizeObserver when the host unmounts. */
  dispose: () => void;
}

/**
 * The state of a widget board: a person's layout of an area, kept in `store`, and every change to it. Create it in the
 * view that shows the widgets, host it in a `WidgetBoard` and draw its zones with `WidgetZone` (or the whole area with
 * `WidgetDashboard`).
 */
export function createWidgetBoard<X>(options: WidgetBoardOptions<X>): WidgetBoardState<X> {
  const o = options;
  const hub = new StoreHub();
  const initial = () => (typeof o.initial === 'function' ? o.initial() : o.initial);
  // Unset while the person has no layout of their own: the initial one shows.
  const ownCell = cell<WidgetPlacement[] | undefined>(o.store?.read(), hub.notify);
  const layoutCell = { get: () => ownCell.get() ?? initial(), peek: () => ownCell.peek() ?? initial() };
  const setLayout = (next: WidgetPlacement[]) => {
    ownCell.set(next);
    o.store?.write(next);
  };
  // The hub's copy may come after the device's: the layout follows it, without writing it back.
  const unfollow = o.store?.subscribe?.(() => ownCell.set(o.store?.read()));
  const editingCell = cell(false, hub.notify);
  const settingsCell = cell<string | null>(null, hub.notify);
  const openSettings = (id: string | null) => settingsCell.set(id);
  const setEditing = (on: boolean) => {
    editingCell.set(on);
    if (!on) openSettings(null);
  };
  const widthCell = cell(Number.POSITIVE_INFINITY, hub.notify);
  let ro: ResizeObserver | undefined;
  const measure = (el: HTMLElement | null) => {
    ro?.disconnect();
    ro = undefined;
    if (!el || typeof ResizeObserver === 'undefined') return;
    ro = new ResizeObserver(([e]) => widthCell.set(Math.round(e!.contentRect.width)));
    ro.observe(el);
  };

  const fitOf = (zone: string) => (o.fit ? o.fit(zone, widthCell.get()) : zone);
  const zone = (id: string) => o.area.zones.find((z) => z.id === id);
  const widgets = () => o.widgets().filter((w) => (!w.when || w.when()) && widgetVerdict(w, o.area).ok);
  const typeOf = (p: WidgetPlacement) => widgets().find((w) => w.id === widgetPlacementType(p));
  const configOf = (p: WidgetPlacement) => widgetConfig(typeOf(p), p.cfg);
  const shown = (p: WidgetPlacement) => {
    const x = o.context();
    const t = typeOf(p);
    if (x === undefined || !t) return false;
    // While editing an empty widget shows too, so it can be moved and set up.
    return !o.hideEmpty || editingCell.get() || (t.live?.(x, configOf(p)) ?? true);
  };
  const visible = (z: WidgetZoneDef) => fitOf(z.id) === z.id;
  const itemsIn = (z: WidgetZoneDef) => layoutCell.get().filter((p) => fitOf(p.zone) === z.id && shown(p));
  const isRow = (p: WidgetPlacement, z: WidgetZoneDef) => {
    const x = o.context();
    return !!z.grow && x !== undefined && !!typeOf(p)?.expands?.(x, configOf(p));
  };
  const formOf = (p: WidgetPlacement, z: WidgetZoneDef): WidgetForm => {
    if (isRow(p, z)) return 'row';
    const can = widgetFormsIn(typeOf(p), z);
    if (p.form && can.includes(p.form)) return p.form;
    const own = can[0] ?? z.forms[0] ?? 'card';
    return o.collapsible && own === 'card' && z.layout !== 'grid' && !p.open ? 'line' : own;
  };

  let movingId: string | undefined;
  const moveTo = (id: string, to: string, before?: string) => {
    movingId = id;
    setTimeout(() => {
      if (movingId === id) movingId = undefined;
    }, 0);
    setLayout(moveWidget(layoutCell.peek(), id, to, before, (p) => fitOf(p.zone) === to));
  };
  const step = (id: string, by: -1 | 1) => {
    const p = layoutCell.peek().find((x) => x.id === id);
    const z = p ? zone(fitOf(p.zone)) : undefined;
    if (z) setLayout(stepWidget(layoutCell.peek(), itemsIn(z), id, by));
  };
  const remove = (id: string) => {
    if (settingsCell.peek() === id) openSettings(null);
    setLayout(layoutCell.peek().filter((p) => p.id !== id));
  };
  const takes = (type: string, z: string): Verdict => {
    const w = o.widgets().find((x) => x.id === type);
    const def = zone(z);
    return w && def ? widgetVerdict(w, o.area, def) : refuse('Not here');
  };
  /** A new instance, last in `to`, else in the zone the initial layout first had it in, else the first it fits. */
  const add = (type: string, to?: string) => {
    const cur = layoutCell.peek();
    const id = newWidgetId(cur, type);
    const z =
      (to && takes(type, to).ok ? to : undefined) ??
      initial().find((p) => widgetPlacementType(p) === type && takes(type, p.zone).ok)?.zone ??
      o.area.zones.find((x) => takes(type, x.id).ok)?.id ??
      o.area.zones[0]!.id;
    setLayout(moveWidget([...cur, { id, type, zone: z }], id, z, undefined, (p) => fitOf(p.zone) === z));
    return id;
  };
  const patch = (id: string, change: Partial<WidgetPlacement>) => setLayout(layoutCell.peek().map((p) => (p.id === id ? { ...p, ...change } : p)));
  const addable = (z: string) =>
    widgets()
      .filter((w) => w.multiple || !layoutCell.get().some((p) => widgetPlacementType(p) === w.id))
      .filter((w) => takes(w.id, z).ok)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.label.localeCompare(b.label));

  // Dragging between row and column zones. A sortable: the widget lifts into a ghost held where it was grabbed, a
  // gap of its size opens where it will land and the source closes up. Over a zone of another form the ghost takes
  // that zone's form, and a zone that can't take it says so. Esc cancels; a drop is never also a click. A finger drags
  // from the widget's grip, and scrolls anywhere else.
  const zoneEls = new Map<string, HTMLElement>();
  const dragCell = cell<Drag | null>(null, hub.notify);
  const targetCell = cell<{ zone: string; before?: string } | null>(null, hub.notify);
  const refusalCell = cell<string | undefined>(undefined, hub.notify);
  const ghostForm = (): WidgetForm => {
    const d = dragCell.get();
    const t = targetCell.get();
    const z = t ? zone(t.zone) : undefined;
    const p = d ? layoutCell.get().find((x) => x.id === d.id) : undefined;
    return d && z && p ? formOf({ ...p, form: undefined }, z) : (d?.form ?? 'card');
  };
  const findTarget = (x: number, y: number, id: string): { zone: string; before?: string } | { refused: string } | null => {
    // Zones may overlap: the smallest under the pointer wins, then the nearest within a margin.
    let best: { zid: string; el: HTMLElement; z: WidgetZoneDef; score: number } | undefined;
    const p = layoutCell.peek().find((q) => q.id === id);
    for (const [zid, el] of zoneEls) {
      const z = zone(zid);
      if (!z || z.layout === 'grid' || !el.isConnected || !visible(z)) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const dist = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
      if (dist > 16) continue;
      const score = dist > 0 ? 1e9 + dist : r.width * r.height;
      if (!best || score < best.score) best = { zid, el, z, score };
    }
    if (!best) return null;
    const verdict = p ? takes(widgetPlacementType(p), best.zid) : refuse('Not here');
    if (!verdict.ok) return { refused: verdict.reason };
    const across = best.z.layout === 'row';
    const kids = Array.from(best.el.querySelectorAll<HTMLElement>(':scope > [data-widget-id]')).filter((k) => k.dataset.widgetId !== id);
    const before = kids.find((k) => {
      const kr = k.getBoundingClientRect();
      return across ? x < kr.left + kr.width / 2 : y < kr.top + kr.height / 2;
    });
    return { zone: best.zid, before: before?.dataset.widgetId };
  };
  const swallowClick = () => {
    // The press ends in a click on whatever is under it; a drag isn't one. Where no click comes, the next press clears
    // the trap before its own click.
    const swallow = (c: MouseEvent) => {
      c.stopPropagation();
      c.preventDefault();
    };
    window.addEventListener('click', swallow, { capture: true, once: true });
    window.addEventListener('pointerdown', () => window.removeEventListener('click', swallow, { capture: true }), { capture: true, once: true });
  };
  const startDrag = (e: PointerEvent, id: string, item: HTMLElement, form: WidgetForm) => {
    if (e.button !== 0 || (e.pointerType === 'touch' && !(e.target as Element | null)?.closest?.('[data-widget-grip]'))) return;
    e.preventDefault();
    const sx = e.clientX;
    const sy = e.clientY;
    const box = item.getBoundingClientRect();
    let moved = false;
    const move = (m: PointerEvent) => {
      if (!moved && Math.hypot(m.clientX - sx, m.clientY - sy) < 4) return;
      moved = true;
      dragCell.set({
        id,
        x: m.clientX,
        y: m.clientY,
        dx: sx - box.left,
        dy: sy - box.top,
        w: box.width,
        h: box.height,
        form,
      });
      const t = findTarget(m.clientX, m.clientY, id);
      targetCell.set(t && 'zone' in t ? t : null);
      refusalCell.set(t && 'refused' in t ? t.refused : undefined);
    };
    const end = (drop: boolean) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key, true);
      const t = targetCell.peek();
      if (moved && drop && t) moveTo(id, t.zone, t.before);
      if (moved) swallowClick();
      dragCell.set(null);
      targetCell.set(null);
      refusalCell.set(undefined);
    };
    const up = () => end(true);
    const cancel = () => end(false);
    const key = (k: KeyboardEvent) => {
      if (k.key !== 'Escape' || !moved) return;
      k.preventDefault();
      k.stopPropagation();
      end(false);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key, true);
  };

  const actions = (): WidgetBoardAction[] =>
    editingCell.get()
      ? [
          { id: 'widgets-reset', label: 'Reset', icon: 'rotate-ccw', overflow: true, run: () => setLayout(initial()) },
          ...(o.store?.share
            ? [
                { id: 'widgets-share' as const, label: `Share with ${o.store.share.label}`, icon: 'share-2', overflow: true, run: () => void o.store?.share?.set(layoutCell.peek()) },
                ...(o.store.share.differs()
                  ? [{ id: 'widgets-unshare' as const, label: `Use ${o.store.share.label}’s`, icon: 'users', overflow: true, run: () => void o.store?.share?.use() }]
                  : []),
              ]
            : []),
          { id: 'widgets-done', label: 'Done', primary: true, run: () => setEditing(false) },
        ]
      : [{ id: 'widgets-edit', label: 'Edit widgets', icon: 'layout-dashboard', run: () => setEditing(true) }];

  return {
    options: o,
    subscribe: hub.subscribe,
    version: hub.version,
    layout: () => layoutCell.get(),
    setLayout,
    editing: () => editingCell.get(),
    setEditing,
    settingsOf: () => settingsCell.get(),
    openSettings,
    width: () => widthCell.get(),
    measure,
    zone,
    visible,
    itemsIn,
    rowsIn: (z) => itemsIn(z).filter((p) => isRow(p, z)),
    setSize: (id, form, height) => patch(id, { form, height }),
    widgets,
    typeOf,
    configOf,
    formOf,
    isRow,
    moveTo,
    step,
    remove,
    add,
    setForm: (id, form) => patch(id, { form }),
    setConfig: (id, config) => patch(id, { cfg: config }),
    toggleOpen: (id) => patch(id, { open: !layoutCell.peek().find((p) => p.id === id)?.open }),
    reset: () => setLayout(initial()),
    addable,
    takes,
    actions,
    drag: () => dragCell.get(),
    target: () => targetCell.get(),
    refusal: () => refusalCell.get(),
    startDrag,
    zoneEls,
    ghostForm,
    moving: () => movingId,
    dispose: () => {
      ro?.disconnect();
      unfollow?.();
    },
  };
}

// biome-ignore lint/suspicious/noExplicitAny: a part's props are erased to the board's context type
type AnyBoard = WidgetBoardState<any>;

/**
 * A widget drawn in a form, with its settings and its area's context. A widget that throws shows its own failure, with
 * a retry, in its place: the board and the other widgets carry on. `onFail` tells the item that draws around it.
 */
function drawWidget(b: AnyBoard, p: WidgetPlacement, form: WidgetForm, onFail?: (error: unknown) => void): ReactNode {
  const w = b.typeOf(p);
  const x = b.options.context();
  if (!w || x === undefined) return null;
  return (
    <ErrorBoundary what={w.label} resetKey={w.render} look={form === 'chip' || form === 'line' ? 'inline' : 'box'} onFail={onFail}>
      {createElement(w.render as ComponentType<{ form: WidgetForm; config: WidgetConfig; context: unknown }>, { form, config: b.configOf(p), context: x })}
    </ErrorBoundary>
  );
}

/**
 * Hosts a board around the view's content: its zones can sit anywhere inside. It draws the widget being dragged, and
 * while editing Esc ends editing (an open settings popover or menu closes first, on its own).
 */
export const WidgetBoard = def('sparrow.widget-board@1', (props) => {
  const b = props.board as AnyBoard;
  useVersion(b);
  const ghostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || !b.editing() || b.drag()) return;
      const active = document.activeElement as HTMLElement | null;
      if (active?.closest('[role="dialog"], [role="menu"], [role="listbox"]')) return;
      e.preventDefault();
      if (b.settingsOf()) b.openSettings(null);
      else b.setEditing(false);
    };
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('keydown', key);
      b.measure(null);
    };
  }, [b]);

  const d = b.drag();
  const p = d ? b.layout().find((x) => x.id === d.id) : undefined;
  const ghostForm = b.ghostForm();
  const refused = d && !b.target() ? b.refusal() : undefined;

  const ghostAt = () => {
    if (!d) return undefined;
    const same = ghostForm === d.form;
    const w = ghostRef.current?.offsetWidth ?? d.w;
    const h = ghostRef.current?.offsetHeight ?? d.h;
    const x = same ? d.x - d.dx : d.x - Math.min(24, w / 2);
    const y = same ? d.y - d.dy : d.y - Math.min(14, h / 2);
    return {
      left: `${Math.max(4, Math.min(window.innerWidth - w - 4, x))}px`,
      top: `${Math.max(4, Math.min(window.innerHeight - h - 4, y))}px`,
      width: same && (d.form === 'card' || d.form === 'line') ? `${d.w}px` : undefined,
    };
  };

  return (
    <div data-part="widget-board" className="sp-wboard" data-editing={b.editing() ? '' : undefined} data-dragging={d ? '' : undefined}>
      {props.children}
      {d && typeof document !== 'undefined'
        ? createPortal(
            <div className="sp-ui sp-wboard__ghost" data-form={ghostForm} ref={ghostRef} style={ghostAt()}>
              {p ? drawWidget(b, p, ghostForm) : null}
              {refused ? (
                <span className="sp-wboard__refused" role="status">
                  {refused}
                </span>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}) as unknown as <X>(props: WidgetBoardProps<X>) => ReactNode;

/** The board's actions as buttons, for a view without a header of its own: Edit widgets, and while editing Reset, Share and Done. */
export const WidgetBoardActions = def('sparrow.widget-board-actions@1', (props) => {
  const b = props.board as AnyBoard;
  useVersion(b);
  return (
    <div className="sp-wboard-actions" data-part="widget-board-actions">
      {b.actions().map((a) => (
        <Button key={a.id} icon={a.icon} variant={a.primary ? 'primary' : a.overflow ? 'ghost' : 'default'} onClick={() => a.run()}>
          {a.label}
        </Button>
      ))}
    </div>
  );
}) as unknown as <X>(props: WidgetBoardActionsProps<X>) => ReactNode;

/**
 * The widgets of one zone, where the view puts it: a bar, a column or a grid. Outside editing they just work; while
 * editing it is marked as a place to drop, a press drags a widget, a click opens its settings, and its Add offers the
 * widgets that fit it.
 */
export const WidgetZone = def('sparrow.widget-zone@1', (props) => {
  const b = props.board as AnyBoard;
  useVersion(b);
  const z = b.zone(props.zone);
  if (!z || !b.visible(z)) return null;
  return z.layout === 'grid' ? <GridZone {...props} board={b} def={z} /> : <ListZone {...props} board={b} def={z} />;
}) as unknown as <X>(props: WidgetZoneProps<X>) => ReactNode;

/** A zone's Add while editing: the widgets that fit it and aren't there yet, as a menu (a sheet on a phone). */
function ZoneAdd(p: { board: AnyBoard; zone: WidgetZoneDef }) {
  const b = p.board;
  const list = b.addable(p.zone.id);
  if (!b.editing() || !list.length) return null;
  const items: MenuItem[] = list.map((w) => ({
    label: w.label,
    icon: w.icon ?? 'layout-dashboard',
    run: () => {
      const id = b.add(w.id, p.zone.id);
      // A widget with settings opens them, after the menu that chose it has closed and given focus back.
      if (w.settings?.length) setTimeout(() => b.openSettings(id), 0);
    },
  }));
  return (
    <span className="sp-wzone__add" data-part="widget-zone-add">
      <Menu items={items} label={`Add to ${p.zone.label}`} icon="plus" className="sp-btn sp-btn--ghost sp-btn--sm">
        <Icon name="plus" size="sm" />
        <span>Add</span>
      </Menu>
    </span>
  );
}

/** While a widget is dragged, whether this zone takes it: marked on the zone, as the navigation's groups are. */
function takesDrag(b: AnyBoard, zone: WidgetZoneDef): 'yes' | 'no' | undefined {
  const d = b.drag();
  if (!d) return undefined;
  const p = b.layout().find((x) => x.id === d.id);
  return p && b.takes(widgetPlacementType(p), zone.id).ok ? 'yes' : 'no';
}

type Entry = { key: string; placed?: WidgetPlacement };
type ZoneProps = WidgetZoneProps<unknown> & { board: AnyBoard; def: WidgetZoneDef };

function ListZone(props: ZoneProps) {
  const b = props.board;
  const d = b.drag();
  const t = b.target();
  // A widget grown to a row draws in WidgetRows, so the zone keeps its place and size.
  const list = b.itemsIn(props.def).filter((x) => !(d && t && x.id === d.id) && !b.isRow(x, props.def));
  const entries: Entry[] = list.map((x) => ({ key: x.id, placed: x }));
  if (d && t?.zone === props.def.id) {
    const at = t.before ? list.findIndex((x) => x.id === t.before) : -1;
    entries.splice(at < 0 ? outLength(entries) : at, 0, { key: '__gap' });
  }

  const ghostForm = b.ghostForm();
  /** The gap's size: the widget's own where it keeps its form; else the form's usual size, from the stylesheet. */
  const gap = d && ghostForm === d.form ? { w: ghostForm === 'chip' || ghostForm === 'tile' ? d.w : undefined, h: d.h } : undefined;

  return (
    <div
      data-part="widget-zone"
      className={cx('sp-wzone', props.className)}
      data-zone={props.def.id}
      data-layout={props.def.layout ?? 'column'}
      data-target={t?.zone === props.def.id ? '' : undefined}
      data-takes={takesDrag(b, props.def)}
      data-empty={entries.length ? undefined : ''}
      data-label={props.def.label}
      aria-label={props.def.label}
      role="group"
      ref={(el) => {
        if (el) b.zoneEls.set(props.def.id, el);
        else b.zoneEls.delete(props.def.id);
      }}
    >
      {entries.map((e) =>
        e.placed ? (
          <WidgetItem key={e.key} board={b} placed={e.placed} zone={props.def} side={props.side} />
        ) : (
          <div
            key="__gap"
            className="sp-wzone__gap"
            data-form={ghostForm}
            style={gap ? { width: gap.w ? `${gap.w}px` : undefined, height: `${gap.h}px` } : undefined}
          />
        ),
      )}
      <ZoneAdd board={b} zone={props.def} />
    </div>
  );
}

function outLength(arr: unknown[]) {
  return arr.length;
}

type Cell = WidgetPlacement & GridItem;

function GridZone(props: ZoneProps) {
  const b = props.board;
  // Placements without a cell yet (added, or moved in from another zone) get the first free one of their size.
  const placed: Cell[] = [];
  for (const p of b.itemsIn(props.def)) {
    const g = b.typeOf(p)?.size ?? { w: 4, h: 2 };
    const w = p.w ?? g.w;
    const h = p.h ?? g.h;
    const at = p.x !== undefined && p.y !== undefined ? { x: p.x, y: p.y } : placeInGrid(placed, { w, h });
    placed.push({
      ...p,
      ...at,
      w,
      h,
      minW: p.minW ?? g.minW,
      minH: p.minH ?? g.minH,
      maxW: p.maxW ?? g.maxW,
      maxH: p.maxH ?? g.maxH,
    });
  }
  // A stored layout may overlap (another version wrote it, or two widgets came back at once).
  const cells = normalizeGrid(placed);

  const x = b.options.context();
  const empty =
    b.editing() || x === undefined
      ? []
      : b
          .itemsIn(props.def)
          .filter((p) => !(b.typeOf(p)?.live?.(x, b.configOf(p)) ?? true))
          .map((p) => p.id);

  return (
    <div className="sp-wzone sp-wzone--grid" data-part="widget-zone" data-zone={props.def.id} data-layout="grid" data-label={props.def.label} data-empty={cells.length ? undefined : ''} data-takes={takesDrag(b, props.def)}>
    <WidgetGrid
      label={props.def.label}
      className={props.className}
      items={cells}
      editing={b.editing()}
      rowHeight={props.rowHeight}
      empty={empty}
      itemLabel={(p) => b.typeOf(p)?.label ?? p.id}
      menu={(p) => editItems(b, p)}
      onChange={(next) =>
        b.setLayout(
          b.layout().map((p) => {
            const n = next.find((c) => c.id === p.id);
            return n ? { ...p, x: n.x, y: n.y, w: n.w, h: n.h } : p;
          }),
        )
      }
    >
      {(cell) => <WidgetItem board={b} placed={cell} zone={props.def} side={props.side} />}
    </WidgetGrid>
    <ZoneAdd board={b} zone={props.def} />
    </div>
  );
}

/**
 * The widgets of some zones that grew to a full row while they have something to act on, such as an approval over
 * the composer. They draw here, over the zones, so the zones themselves never move or shrink for them.
 */
export const WidgetRows = def('sparrow.widget-rows@1', (props) => {
  const b = props.board as AnyBoard;
  useVersion(b);
  const rows = props.zones.flatMap((id) => {
    const z = b.zone(id);
    return z && b.visible(z) ? b.rowsIn(z).map((p) => ({ p, z })) : [];
  });
  if (!rows.length) return null;
  return (
    <div data-part="widget-rows" className={cx('sp-wrows', props.className)}>
      {rows.map((r) => (
        <WidgetItem key={r.p.id} board={b} placed={r.p} zone={r.z} side={props.side} />
      ))}
    </div>
  );
}) as unknown as <X>(props: WidgetRowsProps<X>) => ReactNode;

const sideFor = (zone: WidgetZoneDef) => (zone.layout === 'row' ? 'top' : 'right');

type Size = { form: WidgetForm; height?: number };

/**
 * A widget's entries while editing: its settings, its order, moving it to another zone and removing it. Its menu button
 * and its context menu both show them.
 */
function editItems(b: AnyBoard, placed: WidgetPlacement): MenuItem[] {
  const type = widgetPlacementType(placed);
  return [
    {
      label: 'Settings',
      icon: 'settings',
      run: () => {
        b.setEditing(true);
        // After the menu that chose it has closed and given focus back, or its closing would close the settings too.
        setTimeout(() => b.openSettings(placed.id), 0);
      },
    },
    { label: 'Move earlier', icon: 'arrow-up', run: () => b.step(placed.id, -1) },
    { label: 'Move later', icon: 'arrow-down', run: () => b.step(placed.id, 1) },
    ...b.options.area.zones
      .filter((z) => z.id !== placed.zone && b.visible(z) && b.takes(type, z.id).ok)
      .map((z) => ({ label: `Move to ${z.label}`, icon: 'arrow-right', run: () => b.moveTo(placed.id, z.id) })),
    { label: 'Remove', icon: 'trash-2', danger: true, run: () => b.remove(placed.id) },
  ];
}

function WidgetItem(props: { board: AnyBoard; placed: WidgetPlacement; zone: WidgetZoneDef; side?: 'top' | 'right' | 'bottom' | 'left' }) {
  const isPhone = usePhone();
  const b = props.board;
  const type = b.typeOf(props.placed)!;
  const cfg = b.configOf(props.placed);
  const x = b.options.context();
  const grid = props.zone.layout === 'grid';
  const [pop, setPop] = useState(false);
  const [itemEl, setItemEl] = useState<HTMLDivElement | null>(null);
  // While resizing, the form and height the handle shows, committed when it lets go.
  const [sizing, setSizing] = useState<Size | null>(null);
  const sizingRef = useRef<Size | null>(null);
  sizingRef.current = sizing;

  const form = sizing?.form ?? b.formOf(props.placed, props.zone);
  const height = (() => {
    if (props.zone.layout !== 'column' || form !== 'card') return undefined;
    const h = sizing ? sizing.height : props.placed.height;
    return h !== undefined && type.heights?.includes(h) ? h : undefined;
  })();

  const forms: WidgetForm[] = widgetFormsIn(type, props.zone).filter((f) => f !== 'row');
  /**
   * The sizes a widget steps through, smallest first: in a column a line, its card, then its type's taller
   * `heights`; in a bar a chip, then a line. Only what the zone allows and the type supports.
   */
  const steps = (): Size[] => {
    if (props.zone.layout === 'row') return (['chip', 'line'] as WidgetForm[]).filter((f) => forms.includes(f)).map((f) => ({ form: f }));
    const out: Size[] = (['line', 'card'] as WidgetForm[]).filter((f) => forms.includes(f)).map((f) => ({ form: f }));
    if (forms.includes('card')) for (const h of type.heights ?? []) out.push({ form: 'card', height: h });
    return out;
  };
  const stepOf = (s: Size, all: Size[]) => {
    const i = all.findIndex((k) => k.form === s.form && k.height === s.height);
    return i < 0
      ? Math.max(
          0,
          all.findIndex((k) => k.form === s.form),
        )
      : i;
  };
  const resizable = !grid && form !== 'row' && steps().length > 1;
  /** Dragging moves one step per 40px, down in a column and across in a bar; it never sets a size of its own. */
  const startResize = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const sx = e.clientX;
    const sy = e.clientY;
    const column = props.zone.layout !== 'row';
    const all = steps();
    const from = stepOf({ form, height }, all);
    const move = (m: PointerEvent) => {
      const by = Math.round((column ? m.clientY - sy : m.clientX - sx) / 40);
      setSizing(all[Math.max(0, Math.min(all.length - 1, from + by))]!);
    };
    const end = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      const s = sizingRef.current;
      if (s) b.setSize(props.placed.id, s.form, s.height);
      setSizing(null);
      const swallow = (c: MouseEvent) => {
        c.stopPropagation();
        c.preventDefault();
      };
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };

  const collapsed = !!b.options.collapsible && !grid && form === 'line' && !props.placed.form;
  // A chip or tile opens its card; so does a line in a bar, where there is no room for the card.
  const opens = !type.interactive && (form === 'chip' || form === 'tile' || (form === 'line' && props.zone.layout === 'row'));
  const side = props.side ?? sideFor(props.zone);
  const setting = b.settingsOf() === props.placed.id;
  const title = type.label;

  // The context menu (right-click, long press, Shift+F10): while editing the same as the widget's menu button;
  // otherwise its own actions, then the board's, and Edit widgets.
  const contextItems = (): MenuItem[] =>
    b.editing()
      ? editItems(b, props.placed)
      : [...(type.menu?.(x, cfg) ?? []), ...editItems(b, props.placed), { label: 'Edit widgets', icon: 'layout-dashboard', run: () => b.setEditing(true) }];
  const contextRef = useRef(contextItems);
  contextRef.current = contextItems;
  useEffect(() => (itemEl ? itemMenu(() => contextRef.current(), { label: () => `${type.label} widget` })(itemEl) : undefined), [itemEl, type.label]);
  const mark = type.mark?.(x, cfg);
  /** Events from the item's portaled menus and popovers may bubble here; only its own element counts. */
  const own = (e: { target: EventTarget | null; currentTarget: EventTarget | null }) => {
    const t = e.target as HTMLElement | null;
    return !!t && (e.currentTarget as Node).contains(t) && !t.closest('[role="menu"], [role="listbox"], [role="dialog"], .sp-witem__more');
  };

  // A failed widget is drawn bare: its retry must not sit inside the trigger button that opens it.
  const [failed, setFailed] = useState(false);
  const body = drawWidget(b, props.placed, form, (e) => setFailed(e !== null));
  const triggerBtn = (t: Record<string, unknown>) => (
    <button {...t} type="button" className="sp-witem__body sp-witem__press" tabIndex={b.editing() ? -1 : undefined} aria-label={title}>
      {body}
      {mark ? <span className="sp-witem__mark" data-tone={mark} aria-hidden="true" /> : null}
    </button>
  );

  // While editing a card's grip, resize handle and menu go in a row under it, so they cover none of it; a chip or a
  // line has them beside it. In a grid the grid draws its items' tools.
  const tools = b.editing() && !grid && form === 'card';
  const grip = (
    <span className="sp-witem__grip" data-widget-grip="" aria-hidden="true">
      <Icon name="grip-vertical" size="sm" />
    </span>
  );
  const more = (
    <span className="sp-witem__more">
      <Menu label={`${title} widget`} items={editItems(b, props.placed)} />
    </span>
  );
  const resize = <span className="sp-witem__resize" data-part="widget-item-resize" aria-hidden="true" onPointerDown={startResize} onClick={(e) => e.stopPropagation()} />;

  return (
    <div
      data-part="widget-item"
      role="group"
      aria-label={title}
      className="sp-witem"
      ref={setItemEl}
      data-widget-id={props.placed.id}
      data-form={form}
      data-tools={tools ? '' : undefined}
      data-sized={height ? '' : undefined}
      data-resizing={sizing ? '' : undefined}
      style={height ? { height: `${height}px` } : undefined}
      data-lifted={b.drag()?.id === props.placed.id ? '' : undefined}
      data-selected={setting ? '' : undefined}
      onPointerDown={(e) => {
        // While editing the whole widget drags, past 4px. A grid zone drags its own cells.
        if (!b.editing() || grid || !own(e)) return;
        b.startDrag(e.nativeEvent, props.placed.id, e.currentTarget, form);
      }}
      onClick={(e) => {
        if (!b.editing() || grid || !own(e)) return;
        e.preventDefault();
        b.openSettings(setting ? null : props.placed.id);
      }}
    >
      {(opens || collapsed) && !failed ? (
        opens ? (
          isPhone ? (
            <Drawer.Root open={pop && !b.editing()} onOpenChange={(open) => setPop(open && !b.editing())} swipeDirection="down">
              <Drawer.Trigger render={(t) => triggerBtn(t as Record<string, unknown>) as ReactElement} />
              <Drawer.Portal>
                <Drawer.Backdrop className="sp-ui sp-scrim" />
                <Drawer.Viewport>
                  <Drawer.Popup className="sp-ui sp-sheet sp-pop sp-witem__pop" data-presentation="sheet">
                    <Drawer.Content>
                      <Drawer.Title className="sp-sr-only">{title}</Drawer.Title>
                      {drawWidget(b, props.placed, 'card')}
                    </Drawer.Content>
                  </Drawer.Popup>
                </Drawer.Viewport>
              </Drawer.Portal>
            </Drawer.Root>
          ) : (
            <Popover.Root open={pop && !b.editing()} onOpenChange={(open) => setPop(open && !b.editing())}>
              <Popover.Trigger render={(t) => triggerBtn(t as Record<string, unknown>) as ReactElement} />
              <Popover.Portal>
                <Popover.Positioner side={side} align="start" sideOffset={6} collisionPadding={8}>
                  <Popover.Popup className="sp-ui sp-pop sp-witem__pop" data-presentation="popover">
                    <Popover.Title className="sp-sr-only">{title}</Popover.Title>
                    {drawWidget(b, props.placed, 'card')}
                  </Popover.Popup>
                </Popover.Positioner>
              </Popover.Portal>
            </Popover.Root>
          )
        ) : (
          <button
            type="button"
            className="sp-witem__body sp-witem__press"
            tabIndex={b.editing() ? -1 : undefined}
            aria-expanded="false"
            aria-label={title}
            onClick={() => {
              if (!b.editing()) b.toggleOpen(props.placed.id);
            }}
          >
            {body}
          </button>
        )
      ) : (
        <div className="sp-witem__body">{body}</div>
      )}
      {b.editing() && resizable && !tools ? resize : null}
      {!b.editing() && b.options.collapsible && !grid && props.placed.open && form === 'card' ? (
        <span className="sp-witem__fold">
          <IconButton size="sm" icon="chevron-up" label={`Collapse ${title}`} onClick={() => b.toggleOpen(props.placed.id)} />
        </span>
      ) : null}
      {b.editing() ? (
        <>
          {tools ? (
            <div className="sp-witem__tools" data-part="widget-item-tools">
              {grip}
              {resizable ? resize : null}
              {more}
            </div>
          ) : grid ? null : (
            <>
              {grip}
              {more}
            </>
          )}
          {isPhone ? (
            <Drawer.Root
              open={setting}
              swipeDirection="down"
              onOpenChange={(open) => {
                if (!open && b.moving() !== props.placed.id && setting) b.openSettings(null);
              }}
            >
              <Drawer.Portal>
                <Drawer.Backdrop className="sp-ui sp-scrim" />
                <Drawer.Viewport>
                  <Drawer.Popup className="sp-ui sp-sheet sp-pop sp-wsettings" data-part="widget-settings" data-presentation="sheet">
                    <Drawer.Content>
                      <WidgetSettings board={b} placed={props.placed} zone={props.zone} Title={Drawer.Title} />
                    </Drawer.Content>
                  </Drawer.Popup>
                </Drawer.Viewport>
              </Drawer.Portal>
            </Drawer.Root>
          ) : (
            <Popover.Root
              open={setting}
              onOpenChange={(open) => {
                if (!open && b.moving() !== props.placed.id && setting) b.openSettings(null);
              }}
            >
              <Popover.Portal>
                <Popover.Positioner anchor={itemEl} side={side} align="start" sideOffset={6} collisionPadding={8}>
                  <Popover.Popup className="sp-ui sp-pop sp-wsettings" data-part="widget-settings" data-presentation="popover">
                    <WidgetSettings board={b} placed={props.placed} zone={props.zone} Title={Popover.Title} />
                  </Popover.Popup>
                </Popover.Positioner>
              </Popover.Portal>
            </Popover.Root>
          )}
        </>
      ) : null}
    </div>
  );
}

/** A widget's settings, while editing: where it sits, its form, the settings it declares (the kit's form), and Remove. */
function WidgetSettings(props: { board: AnyBoard; placed: WidgetPlacement; zone: WidgetZoneDef; Title: typeof Popover.Title | typeof Drawer.Title }) {
  const b = props.board;
  const type = b.typeOf(props.placed)!;
  const forms: WidgetForm[] = widgetFormsIn(type, props.zone).filter((f) => f !== 'row');
  const places = b.options.area.zones.filter((z) => b.visible(z) && b.takes(type.id, z.id).ok);
  const Title = props.Title;
  return (
    <div className="sp-wsettings__body">
      <div className="sp-wsettings__head">
        <Icon name={type.icon ?? 'layout-dashboard'} size="sm" />
        <Title className="sp-wsettings__title">{type.label}</Title>
        <IconButton size="sm" icon="trash-2" label={`Remove ${type.label}`} onClick={() => b.remove(props.placed.id)} />
      </div>
      {places.length > 1 ? (
        <SettingRow label="Place">
          <Select
            label="Place"
            options={places.map((z) => ({ value: z.id, label: z.label }))}
            value={props.zone.id}
            onChange={(z) => b.moveTo(props.placed.id, z)}
          />
        </SettingRow>
      ) : null}
      {forms.length > 1 ? (
        <SettingRow label="Size">
          <Select
            label="Size"
            options={forms.map((f, i) => ({
              value: i === 0 ? 'auto' : f,
              label: i === 0 ? `${WIDGET_FORM_LABEL[f]} (default)` : WIDGET_FORM_LABEL[f],
            }))}
            value={props.placed.form && forms.indexOf(props.placed.form) > 0 ? props.placed.form : 'auto'}
            onChange={(f) => b.setForm(props.placed.id, f === 'auto' ? undefined : (f as WidgetForm))}
          />
        </SettingRow>
      ) : null}
      {type.settings?.length ? <Form fields={[...type.settings]} value={b.configOf(props.placed)} onChange={(v) => b.setConfig(props.placed.id, v)} /> : null}
    </div>
  );
}

function SettingRow(props: { label: string; htmlFor?: string; children: ReactNode }) {
  // A div, not a label: a Select's list draws inside the row, and a click in a label clicks its control again. A select
  // is named by its hidden label, so the visible word is not read twice.
  return (
    <div className="sp-wsettings__row">
      {props.htmlFor ? (
        <label className="sp-wsettings__label" htmlFor={props.htmlFor}>
          {props.label}
        </label>
      ) : (
        <span className="sp-wsettings__label" aria-hidden="true">
          {props.label}
        </span>
      )}
      {props.children}
    </div>
  );
}

/**
 * A whole area as one view, for a dashboard (Home, a project's overview): the board around its zones in order, and
 * while editing the one bar with the board's actions (Reset, Share, Done), at the top of the area and kept in view as
 * it scrolls. A view with a head of its own offers Edit widgets there only while the board isn't edited.
 */
export const WidgetDashboard = def('sparrow.widget-dashboard@1', (props) => {
  const b = props.board as AnyBoard;
  useVersion(b);
  const zones = b.options.area.zones;
  const placed = zones.some((z) => b.visible(z) && b.itemsIn(z).length > 0);
  const acts = b.actions().filter((a) => a.id !== 'widgets-edit');
  return (
    <WidgetBoard board={b}>
      {b.editing() ? (
        <div className="sp-arrange-bar sp-wdash__bar" data-part="widget-edit-bar" role="toolbar" aria-label={`Edit ${b.options.area.label}`}>
          <span className="sp-arrange-bar__title">Edit widgets</span>
          {acts.map((a) => (
            <Button key={a.id} size="sm" icon={a.icon} variant={a.primary ? 'primary' : 'ghost'} onClick={() => a.run()}>
              {a.label}
            </Button>
          ))}
        </div>
      ) : null}
      <div className="sp-wdash" data-part="widget-dashboard" data-editing={b.editing() ? '' : undefined} ref={b.measure}>
        {!placed && !b.editing() && props.empty
          ? props.empty
          : zones.map((z) => <WidgetZone key={z.id} board={b} zone={z.id} {...(props.rowHeight ? { rowHeight: props.rowHeight } : {})} />)}
      </div>
    </WidgetBoard>
  );
}) as unknown as <X>(props: WidgetDashboardProps<X>) => ReactNode;
