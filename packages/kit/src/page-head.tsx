/// <reference lib="dom" />
// A page's own controls in the head the shell gives it. A page that keeps state of its own (a folder, view settings)
// can't hand its controls over as node `actions`; it draws them in `PageHead` instead, and the shell decides where
// they go: a side bar's head line, the end of the editor's tab bar, the immersive bar. Outside a shell, or where the
// shell gives the page no head, they are drawn in place.
//
// Each action and tool may say where it would like to go (`Placement`): its order, which keeps the line longest, the
// end it keeps to, and whether it wants width of its own. `placeHead` turns those wishes and the room a head has into
// places: its line, the row under it, or its "more" menu. A shell that places tools takes them as elements (`place`
// in `HeadSlots`) and puts each where its layout wants, so a tool keeps the page's React context wherever it lands.

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cx } from './common.js';
import { SearchField } from './controls.js';
import { Button, IconButton, Menu } from './kit.js';
import type { MenuItem } from './nav.js';
import type { ActionItem, Placement } from './types.js';

/** A page's tool in a shell that places it: where it would like to go, and the element it is drawn in. */
export interface PlacedTool {
  id: string;
  place: Placement;
  /** Holds the tool. The shell puts it in the line or the row with `ToolHost`. */
  el: HTMLElement;
}

/**
 * Where the page's head goes: its title (in place of the page's name) and its tools. `actions`, when the shell sets
 * it, takes the page's actions into the shell's own icons and menu; without it they are drawn in `tools`. `null`
 * slots draw nothing.
 */
export interface HeadSlots {
  title: HTMLElement | null;
  tools: HTMLElement | null;
  actions?: (items: ActionItem[] | undefined) => void;
  /** Takes the page's search into the shell's own (a pane's search behind its icon and Ctrl+F). */
  search?: (search: HeadSearch | undefined) => void;
  /** Takes the page's tools (and its other head content) to place them itself; without it they are drawn in `tools`. */
  place?: (tools: PlacedTool[] | undefined) => void;
}

/** A page's search: what it filters is the page's own business. */
export interface HeadSearch {
  value: string;
  onChange: (value: string) => void;
  /** Names the field and is its placeholder, as "Find a file". */
  placeholder: string;
}

/** A control of the page's own for its head: a picker, a switch, a filter. The shell places it by `place`. */
export interface HeadTool {
  /** Tells it from the page's other tools. */
  id: string;
  node: ReactNode;
  place?: Placement;
}

const Slots = createContext<HeadSlots | null | undefined>(undefined);

/** Gives the pages drawn inside it a head: the shell's. `null` for a page that shows without one (a group not focused). */
export function PageHeadSlots(p: { slots: HeadSlots | null; children: ReactNode }): ReactElement {
  return <Slots.Provider value={p.slots}>{p.children}</Slots.Provider>;
}

export interface PageHeadProps {
  /** Takes the place of the page's name: a switcher, a picker. Keep it short; it gives way to the actions. */
  title?: ReactNode;
  /** The page's actions: `primary` ones are icons where there is room, the rest are in the head's "more" menu. */
  actions?: ActionItem[];
  /** Names the "more" menu where the page draws it itself. Default "More actions". */
  label?: string;
  /** The page's search (a filter of what it shows): the shell's pane puts it behind its search icon and Ctrl+F. */
  search?: HeadSearch;
  /** Controls of the page's own (a switch, a filter), each placed by the shell as its `place` asks. */
  tools?: HeadTool[];
  /** Anything else for the head, drawn before the actions, kept on the line. Prefer `actions` and `tools`. */
  children?: ReactNode;
}

/** The id `children` go by when a shell places them as a tool. */
const CHILDREN = '\u0000children';

/** A page's controls in the head the shell gives it. Keep it to one line's worth. */
export function PageHead(p: PageHeadProps): ReactNode {
  const slots = useContext(Slots);
  const takes = slots?.actions;
  // The shell's own head holds the actions: hand them over, kept current, and take them back on unmount. The list
  // goes again only when what it shows changes, so a page that draws each time doesn't loop through the shell.
  const latest = useRef(p.actions);
  latest.current = p.actions;
  const shape = p.actions ? itemsKey(p.actions) : undefined;
  useEffect(() => {
    if (!takes) return;
    takes(shape === undefined ? undefined : (latest.current ?? []).map((a, i) => ({ ...a, run: () => latest.current?.[i]?.run() })));
    return () => takes(undefined);
  }, [takes, shape]);
  // The search is handed over the same way, its value kept current.
  const takesSearch = slots?.search;
  const latestSearch = useRef(p.search);
  latestSearch.current = p.search;
  const searchShape = p.search ? `${p.search.placeholder}\u0001${p.search.value}` : undefined;
  useEffect(() => {
    if (!takesSearch) return;
    const cur = latestSearch.current;
    takesSearch(cur ? { value: cur.value, placeholder: cur.placeholder, onChange: (v) => latestSearch.current?.onChange(v) } : undefined);
  }, [takesSearch, searchShape]);
  useEffect(() => (takesSearch ? () => takesSearch(undefined) : undefined), [takesSearch]);
  // Tools a shell places are drawn into elements of their own, which the shell moves into its line or row.
  const takesTools = slots?.place;
  const tools: HeadTool[] = [...(p.tools ?? []), ...(takesTools && p.children ? [{ id: CHILDREN, node: p.children }] : [])];
  const hosts = useRef(new Map<string, HTMLElement>());
  const hostFor = (id: string): HTMLElement => {
    let el = hosts.current.get(id);
    if (!el) {
      el = document.createElement('span');
      el.className = 'sp-head-tool';
      el.dataset.tool = id === CHILDREN ? 'page' : id;
      hosts.current.set(id, el);
    }
    return el;
  };
  const toolShape = tools.map((t) => `${t.id}\u0001${placeKey(t.place)}`).join('\u0002');
  const latestTools = useRef(tools);
  latestTools.current = tools;
  useEffect(() => {
    if (!takesTools) return;
    const list = latestTools.current;
    takesTools(list.length ? list.map((t) => ({ id: t.id, place: t.place ?? {}, el: hostFor(t.id) })) : undefined);
    return () => takesTools(undefined);
    // biome-ignore lint/correctness/useExhaustiveDependencies: the list goes again only when its shape changes
  }, [takesTools, toolShape]);

  const ownSearch = p.search && !takesSearch;
  const inPlace = (
    <>
      {ownSearch ? <SearchField value={p.search!.value} onChange={p.search!.onChange} label={p.search!.placeholder} placeholder={p.search!.placeholder} /> : null}
      {!takesTools ? sortPlaced(p.tools ?? [], (t) => t.place).map((t) => <span key={t.id} className="sp-head-tool" data-tool={t.id}>{t.node}</span>) : null}
      {!takesTools ? p.children : null}
      {p.actions?.length && !takes ? <HeadActions items={p.actions} label={p.label ?? 'More actions'} /> : null}
    </>
  );
  const hasTools = (!takesTools && (!!p.children || !!p.tools?.length)) || !!ownSearch || (!!p.actions?.length && !takes);
  const placed = takesTools ? tools.map((t) => createPortal(t.node, hostFor(t.id), t.id)) : null;
  if (slots === undefined) {
    return (
      <div className="sp-page-head" data-part="page-head">
        {p.title ? <div className="sp-page-head__title">{p.title}</div> : null}
        {hasTools ? <div className="sp-page-head__tools">{inPlace}</div> : null}
      </div>
    );
  }
  if (slots === null) return null;
  return (
    <>
      {p.title && slots.title ? createPortal(p.title, slots.title) : null}
      {hasTools && slots.tools ? createPortal(inPlace, slots.tools) : null}
      {placed}
    </>
  );
}

/** What a list of items shows, submenus and checks included: the list goes to the shell again when it changes. */
const itemsKey = (items: readonly (ActionItem | MenuItem)[]): string =>
  items.map((a) => `[${[a.label, a.icon, a.group, a.primary, a.danger, a.disabled, (a as ActionItem).busy, a.checked, placeKey(a.place), a.items ? itemsKey(a.items) : ''].join('\u0001')}]`).join('');

const placeKey = (p?: Placement): string => (p ? [p.order, p.priority, p.anchor, p.layout, p.minWidth].join(',') : '');

// ---------- placing ----------

/** Where a control in a head goes: the head's line, the row under it, or its "more" menu. */
export type HeadSpot = 'line' | 'row' | 'menu';

/** Something to place in a head. */
export interface HeadEntry {
  place?: Placement | undefined;
  /** What it takes on the line, in px. */
  width: number;
  /** It can go into the "more" menu (an action). A tool can't. */
  menu?: boolean;
}

/** The room a head has for what it places. */
export interface HeadRoom {
  /** What its line has left for them, in px; unknown means all of them fit. */
  room?: number | undefined;
  /**
   * The head's row under its line: `always` puts what wants width (`layout: "row"`) there (immersive's line under
   * the title), `fit` uses it only for what doesn't fit on the line (the workbench), `none` has no row.
   */
  row: 'always' | 'fit' | 'none';
}

const rankOf = (p?: Placement) => p?.priority ?? 0;
const orderOf = (p?: Placement) => p?.order ?? 0;

/**
 * Places a head's controls, one spot per entry in the order given. The ones that keep the line longest go first
 * (highest `priority`, then lowest `order`); each takes the line while what it needs (its width, at least its
 * `minWidth`) is left. The others go into the menu when they can and are `inline`, else to the row; with no row,
 * a tool stays on the line, squeezed.
 */
export function placeHead(entries: readonly HeadEntry[], at: HeadRoom): HeadSpot[] {
  const spots: HeadSpot[] = entries.map(() => 'line');
  const contenders: number[] = [];
  entries.forEach((e, i) => {
    if (at.row === 'always' && e.place?.layout === 'row') spots[i] = 'row';
    else contenders.push(i);
  });
  if (at.room === undefined) return spots;
  let left = at.room;
  const ranked = contenders.sort((a, b) => rankOf(entries[b]!.place) - rankOf(entries[a]!.place) || orderOf(entries[a]!.place) - orderOf(entries[b]!.place) || a - b);
  for (const i of ranked) {
    const e = entries[i]!;
    const need = Math.max(e.width, e.place?.minWidth ?? 0);
    if (need <= left) {
      left -= need;
      continue;
    }
    const wide = e.place?.layout === 'row';
    if (e.menu && (!wide || at.row === 'none')) spots[i] = 'menu';
    else if (at.row !== 'none') spots[i] = 'row';
    else spots[i] = e.menu ? 'menu' : 'line';
  }
  return spots;
}

/** Items in the order their placement asks: lowest `order` first, equal ones as given. */
export function sortPlaced<T>(items: readonly T[], place: (t: T) => Placement | undefined): T[] {
  return items
    .map((t, i) => ({ t, i }))
    .sort((a, b) => orderOf(place(a.t)) - orderOf(place(b.t)) || a.i - b.i)
    .map((x) => x.t);
}

/** The items that keep to one end. */
export function anchored<T>(items: readonly T[], place: (t: T) => Placement | undefined, end: 'start' | 'end'): T[] {
  return items.filter((t) => (place(t)?.anchor ?? 'end') === end);
}

/** The room an icon takes in a head, and what a head keeps for its title before the icons go into the menu. */
export const ICON = 28;
export const TITLE_ROOM = 140;

/** The actions that may show on a head's line: the primary ones (at most `max`) and those that want room of their own; never a destructive one. */
function contenders(items: readonly ActionItem[], max: number): ActionItem[] {
  const safe = items.filter((a) => !a.danger);
  const primary = sortPlaced(safe.filter((a) => a.primary), (a) => a.place).sort((a, b) => rankOf(b.place) - rankOf(a.place)).slice(0, max);
  return safe.filter((a) => primary.includes(a) || a.place?.layout === 'row');
}

/** What a head shows: the actions drawn as icons, on the row and in the menu, and the page's tools on the line and on the row. */
export interface HeadLayout {
  icons: ActionItem[];
  rowActions: ActionItem[];
  menu: ActionItem[];
  line: PlacedTool[];
  row: PlacedTool[];
}

/**
 * Lays a head out: watches its line's width and the width of each tool, and places the actions and tools in it.
 * `reserve` is what the line keeps for itself in px (its title, the pane's own buttons and the menu button).
 */
export function useHeadLayout(o: { line: HTMLElement | null; reserve: number; actions: readonly ActionItem[]; tools?: readonly PlacedTool[]; row: HeadRoom['row']; max?: number }): HeadLayout {
  const lineWidth = useElementWidth(o.line);
  const tools = o.tools ?? [];
  const widths = useWidths(tools.map((t) => t.el));
  const cands = contenders(o.actions, o.max ?? 2);
  const entries: HeadEntry[] = [
    ...cands.map((a) => ({ place: a.place, width: ICON, menu: true })),
    ...tools.map((t, i) => ({ place: t.place, width: widths[i] ?? 0 })),
  ];
  const spots = placeHead(entries, { room: lineWidth === undefined ? undefined : lineWidth - o.reserve, row: o.row });
  const icons = cands.filter((_, i) => spots[i] === 'line');
  const rowActions = cands.filter((_, i) => spots[i] === 'row');
  const menu = o.actions.filter((a) => !icons.includes(a) && !rowActions.includes(a));
  return {
    icons: sortPlaced(icons, (a) => a.place),
    rowActions: sortPlaced(rowActions, (a) => a.place),
    menu,
    line: sortPlaced(tools.filter((_, i) => spots[cands.length + i] === 'line'), (t) => t.place),
    row: sortPlaced(tools.filter((_, i) => spots[cands.length + i] === 'row'), (t) => t.place),
  };
}

/** An element's width, kept current; undefined while it has none (not laid out). */
export function useElementWidth(el: HTMLElement | null): number | undefined {
  const [width, setWidth] = useState<number>();
  useLayoutEffect(() => {
    if (!el || typeof ResizeObserver === 'undefined') return;
    const read = () => setWidth(el.clientWidth || undefined);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return width;
}

/** The widths of elements, kept current. One not laid out keeps the width it last had. */
function useWidths(els: readonly HTMLElement[]): number[] {
  const known = useRef(new WeakMap<HTMLElement, number>());
  const [, bump] = useState(0);
  const key = els.map((e) => e.dataset.tool ?? '').join('\u0001');
  useLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined' || !els.length) return;
    const read = () => {
      let changed = false;
      for (const el of els) {
        const w = el.offsetWidth;
        if (w && known.current.get(el) !== w) {
          known.current.set(el, w);
          changed = true;
        }
      }
      if (changed) bump((n) => n + 1);
    };
    read();
    const ro = new ResizeObserver(read);
    for (const el of els) ro.observe(el);
    return () => ro.disconnect();
    // biome-ignore lint/correctness/useExhaustiveDependencies: the elements are named by `key`
  }, [key]);
  return els.map((e) => known.current.get(e) ?? 0);
}

/** Puts a placed tool's element where it is drawn. */
export function ToolHost(p: { tool: PlacedTool }): ReactElement {
  const el = p.tool.el;
  return (
    <span
      className="sp-head-tool-host"
      ref={(box) => {
        if (box && el.parentNode !== box) box.appendChild(el);
      }}
    />
  );
}

/**
 * The row a compact head attaches under its line, sticky over what scrolls under it: what it shows (a search, the
 * folders and filters) first, then the tools and actions that didn't fit the line, from the start, and the ones that
 * keep to the end at its end. Nothing to show draws nothing.
 */
export function HeadRow(p: { tools?: readonly PlacedTool[]; actions?: readonly ActionItem[]; children?: ReactNode; label?: string; className?: string }): ReactNode {
  const tools = p.tools ?? [];
  const actions = p.actions ?? [];
  if (!tools.length && !actions.length && !p.children) return null;
  const at = (end: 'start' | 'end') => (
    <>
      {anchored(tools, (t) => t.place, end).map((t) => (
        <ToolHost key={t.id} tool={t} />
      ))}
      {anchored(actions, (a) => a.place, end).map((a) => (
        <Button key={a.label} size="sm" icon={a.icon} busy={a.busy} disabled={a.disabled} onClick={() => a.run()}>
          {a.label}
        </Button>
      ))}
    </>
  );
  const ends = anchored(tools, (t) => t.place, 'end').length + anchored(actions, (a) => a.place, 'end').length > 0;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of controls, not a form
    <div className={cx('sp-head-row', p.className)} data-part="head-row" role="group" aria-label={p.label}>
      {p.children}
      {at('start')}
      {ends ? (
        <span className="sp-head-row__end">{at('end')}</span>
      ) : null}
    </div>
  );
}

/**
 * A head's actions: the `primary` ones that are not `danger` as icons (at most `max`, fewer while the head is too
 * narrow for them), the rest in a "more" menu named `label`, followed by `menu` (view options, Open as a tab).
 * `children` go between the icons and the menu (a search button). `reserve` counts other icons on the head's line.
 * A shell that lays its head out itself (`useHeadLayout`) hands over the `icons` it chose.
 */
export function HeadActions(p: { items: ActionItem[]; menu?: MenuItem[]; label: string; max?: number; reserve?: number; icons?: ActionItem[]; children?: ReactNode }): ReactNode {
  const ref = useRef<HTMLSpanElement | null>(null);
  const room = useHeadRoom(ref);
  const chosen = (() => {
    if (p.icons) return p.icons;
    const wanted = contenders(p.items, p.max ?? 2).filter((a) => a.primary);
    const spots = placeHead(
      wanted.map((a) => ({ place: a.place, width: ICON, menu: true })),
      { room: room === undefined ? undefined : room - TITLE_ROOM - ICON * (1 + (p.reserve ?? 0)), row: 'none' },
    );
    return sortPlaced(wanted.filter((_, i) => spots[i] === 'line'), (a) => a.place);
  })();
  const rest = p.items.filter((a) => !chosen.includes(a));
  const items: MenuItem[] = [...rest.filter((a) => !a.danger), ...(p.menu ?? []), ...rest.filter((a) => a.danger)];
  return (
    <span className="sp-head-acts" data-part="head-actions" ref={ref}>
      {chosen.map((a) => (
        <IconButton key={a.label} icon={a.icon ?? 'circle'} size="sm" label={a.label} busy={a.busy} disabled={a.disabled} onClick={() => a.run()} />
      ))}
      {p.children}
      {items.length ? <Menu items={items} label={p.label} /> : null}
    </span>
  );
}

/** The width of the head line `ref` is in (a side bar's head, a page head), kept current; undefined in any other place. */
function useHeadRoom(ref: { current: HTMLElement | null }): number | undefined {
  const [width, setWidth] = useState<number>();
  useLayoutEffect(() => {
    const head = ref.current?.closest<HTMLElement>('.sp-bench__vhead, .sp-page-head');
    if (!head || typeof ResizeObserver === 'undefined') return;
    const read = () => setWidth(head.clientWidth || undefined);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(head);
    return () => ro.disconnect();
  }, [ref]);
  return width;
}
