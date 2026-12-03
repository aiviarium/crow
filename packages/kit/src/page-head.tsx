/// <reference lib="dom" />
// A page's own controls in the head the shell gives it. A page that keeps state of its own (a folder, view settings)
// can't hand its controls over as node `actions`; it draws them in `PageHead` instead, and the shell decides where
// they go: a side bar's head line, the end of the editor's tab bar, the immersive bar. Outside a shell, or where the
// shell gives the page no head, they are drawn in place.
//
// A head's actions are icons while there is room and a "more" menu for the rest (`HeadActions`): the one or two
// `primary` ones show as icons, fewer when the head is narrow, and everything else is in the menu.

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { SearchField } from './controls.js';
import { IconButton, Menu } from './kit.js';
import type { MenuItem } from './nav.js';
import type { ActionItem } from './types.js';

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
}

/** A page's search: what it filters is the page's own business. */
export interface HeadSearch {
  value: string;
  onChange: (value: string) => void;
  /** Names the field and is its placeholder, as "Find a file". */
  placeholder: string;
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
  /** Anything else for the head, drawn before the actions. Prefer `actions`. */
  children?: ReactNode;
}

/** A page's controls in the head the shell gives it. Keep it to one line's worth. */
export function PageHead(p: PageHeadProps): ReactNode {
  const slots = useContext(Slots);
  const takes = slots?.actions;
  // The shell's own head holds the actions: hand them over, kept current, and take them back on unmount. The list
  // goes again only when what it shows changes, so a page that draws each time doesn't loop through the shell.
  const latest = useRef(p.actions);
  latest.current = p.actions;
  const shape = p.actions?.map((a) => [a.label, a.icon, a.group, a.primary, a.danger, a.disabled, a.busy].join('\u0001')).join('\u0002');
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
  const ownSearch = p.search && !takesSearch;
  const tools = (
    <>
      {ownSearch ? <SearchField value={p.search!.value} onChange={p.search!.onChange} label={p.search!.placeholder} placeholder={p.search!.placeholder} /> : null}
      {p.children}
      {p.actions?.length && !takes ? <HeadActions items={p.actions} label={p.label ?? 'More actions'} /> : null}
    </>
  );
  const hasTools = !!p.children || !!ownSearch || (!!p.actions?.length && !takes);
  if (slots === undefined) {
    return (
      <div className="sp-page-head" data-part="page-head">
        {p.title ? <div className="sp-page-head__title">{p.title}</div> : null}
        {hasTools ? <div className="sp-page-head__tools">{tools}</div> : null}
      </div>
    );
  }
  if (slots === null) return null;
  return (
    <>
      {p.title && slots.title ? createPortal(p.title, slots.title) : null}
      {hasTools && slots.tools ? createPortal(tools, slots.tools) : null}
    </>
  );
}

/** The room an icon takes in a head, and what a head keeps for its title before the icons go into the menu. */
const ICON = 28;
const TITLE_ROOM = 140;

/**
 * A head's actions: the `primary` ones that are not `danger` as icons (at most `max`, fewer while the head is too
 * narrow for them), the rest in a "more" menu named `label`, followed by `menu` (view options, Open as a tab).
 * `children` go between the icons and the menu (a search button). `reserve` counts other icons on the head's line.
 */
export function HeadActions(p: { items: ActionItem[]; menu?: MenuItem[]; label: string; max?: number; reserve?: number; children?: ReactNode }): ReactNode {
  const ref = useRef<HTMLSpanElement | null>(null);
  const room = useHeadRoom(ref);
  const wanted = p.items.filter((a) => a.primary && !a.danger).slice(0, p.max ?? 2);
  const fits = room === undefined ? wanted.length : Math.max(0, Math.floor((room - TITLE_ROOM) / ICON) - 1 - (p.reserve ?? 0));
  const icons = wanted.slice(0, fits);
  const rest = p.items.filter((a) => !icons.includes(a));
  const items: MenuItem[] = [...rest.filter((a) => !a.danger), ...(p.menu ?? []), ...rest.filter((a) => a.danger)];
  return (
    <span className="sp-head-acts" data-part="head-actions" ref={ref}>
      {icons.map((a) => (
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
