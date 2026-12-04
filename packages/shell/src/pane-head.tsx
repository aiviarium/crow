/// <reference lib="dom" />
// The head of a pane whose line is not the page's own (an editor group's tab bar, the Settings window's head): the
// page's tools and icons that fit the line, a search button (Ctrl+F) and view options for its menu, and the row
// attached under the line with the search and filters while they are open or narrow what is shown, and whatever
// didn't fit the line. A collection shown there is searched and filtered from it, as a side bar's list is, so it
// draws no query bar of its own.

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { SearchField } from '@crow/kit/controls.js';
import { IconButton } from '@crow/kit/kit.js';
import { CollectionQuery, queryMenu } from '@crow/kit/nav-parts.js';
import type { CollectionState, MenuItem, Shown } from '@crow/kit/nav.js';
import { HeadRow, ICON, useHeadLayout, type HeadLayout, type HeadSearch, type HeadSlots, type PlacedTool } from '@crow/kit/page-head.js';
import type { ActionItem } from '@crow/kit/types.js';

/** Whether a collection has anything for the search row: a search, or filters. */
export function hasQueryRow(s: CollectionState): boolean {
  const n = s.node();
  return !!n.search || (n.filters ?? []).some((f) => f.kind === 'facet');
}

/** Whether a collection's search or filters narrow what it shows: what the search row edits. */
export function filtered(s: CollectionState): boolean {
  const q = s.query();
  return !!q.text?.trim() || Object.values(q.facets ?? {}).some((v) => v.length > 0);
}

const noSub = () => () => {};
const noVersion = () => 0;

export interface PaneHead {
  /** What the pane hands its `PageHeadSlots`, with the title and tools slots of its own. */
  takes: Pick<HeadSlots, 'actions' | 'search' | 'place'>;
  /** The page's actions (PageHead), for the pane's menu. */
  pageActions: ActionItem[];
  /** Where the page's tools and icons go. */
  layout: HeadLayout;
  /** The search button for the line, when there is something to search. */
  search: ReactNode;
  /** The collection's view options (folders, what it shows, grouping, sort) for the pane's menu. */
  view: MenuItem[];
  /** The row under the line. */
  row: ReactNode;
}

/** What a search field needs on a head's line before it goes to the row under it. */
const SEARCH_ROOM = 200;

/**
 * Lays out a pane's head for `shown`. `line` is the head's line, `reserve` what the line keeps for itself (the search
 * button is added when there is one); `active` is false for a pane that has no head while another is focused. With
 * `inlineSearch` a page's search is a field on the line while it fits (a wide window's head) rather than behind an icon.
 */
export function usePaneHead(o: { shown: Shown | undefined; line: HTMLElement | null; reserve: number; active: boolean; className?: string; inlineSearch?: boolean }): PaneHead {
  const [pageActs, setPageActs] = useState<ActionItem[] | undefined>(undefined);
  const [pageSearch, setPageSearch] = useState<HeadSearch | undefined>(undefined);
  const [pageTools, setPageTools] = useState<PlacedTool[] | undefined>(undefined);
  const [searching, setSearching] = useState(false);
  const rowRef = useRef<HTMLDivElement | null>(null);
  const shown = o.shown;
  const coll = shown?.kind === 'collection' && !shown.node.page ? shown.state : undefined;
  useSyncExternalStore(coll?.subscribe ?? noSub, coll?.version ?? noVersion, coll?.version ?? noVersion);
  const label = shown?.kind === 'page' || shown?.kind === 'collection' ? shown.node.label : 'this';
  // A page's search as a field of its own, placed like the page's tools: on the line while it fits, else on the row.
  const fieldEl = useMemo(() => {
    const el = document.createElement('span');
    el.className = 'sp-head-tool sp-head-tool--search';
    el.dataset.tool = 'search';
    return el;
  }, []);
  const field = !coll && !!pageSearch && !!o.inlineSearch;
  const searchable = coll ? hasQueryRow(coll) : !!pageSearch && !field;
  const narrowing = coll ? filtered(coll) : !!pageSearch?.value && !field;
  const rowOpen = searchable && ((o.active && searching) || narrowing);
  const tools = [
    ...(field ? [{ id: 'search', place: { layout: 'row' as const, minWidth: SEARCH_ROOM, order: -1 }, el: fieldEl }] : []),
    ...(pageTools ?? []),
  ];
  const layout = useHeadLayout({
    line: o.active ? o.line : null,
    reserve: o.reserve + (searchable ? ICON : 0),
    actions: o.active ? (pageActs ?? []) : [],
    tools: o.active ? tools : [],
    row: 'fit',
  });
  const close = () => {
    coll?.setQuery({ text: '', facets: {} });
    pageSearch?.onChange('');
    setSearching(false);
  };
  const focus = () => queueMicrotask(() => rowRef.current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus());
  useEffect(() => {
    if (searching) focus();
  }, [searching]);
  // Another place shown here starts with the search closed.
  const key = shown?.key;
  // biome-ignore lint/correctness/useExhaustiveDependencies: closes on a new place
  useEffect(() => setSearching(false), [key]);
  const filterOnly = !!coll && !coll.node().search;
  return {
    takes: { actions: setPageActs, search: setPageSearch, place: setPageTools },
    pageActions: pageActs ?? [],
    layout,
    search: searchable ? (
      <span className="sp-bench__vsearch-btn" data-pane-search="">
        <IconButton
          icon={filterOnly ? 'filter' : 'search'}
          size="sm"
          label={`${filterOnly ? 'Filter' : 'Search'} ${label}`}
          shortcut="mod+f"
          variant={narrowing ? 'default' : 'ghost'}
          onClick={() => (rowOpen ? focus() : setSearching(true))}
        />
      </span>
    ) : null,
    view: coll ? queryMenu(coll) : [],
    row: (
      <>
      {field ? createPortal(<SearchField value={pageSearch!.value} onChange={pageSearch!.onChange} label={pageSearch!.placeholder} placeholder={pageSearch!.placeholder} />, fieldEl) : null}
      {/* The open search fills the row under the line, before what didn't fit the line. */}
      <HeadRow {...(o.className ? { className: o.className } : {})} tools={layout.row} actions={layout.rowActions} label={`${label} tools`}>
        {rowOpen ? (
          // biome-ignore lint/a11y/noStaticElementInteractions: Escape from the search inside closes it
          <div
            className="sp-head-row__search"
            ref={rowRef}
            onKeyDown={(ev) => {
              if (ev.key !== 'Escape') return;
              ev.preventDefault();
              ev.stopPropagation();
              close();
            }}
          >
            {coll ? (
              <CollectionQuery state={coll} form="compact" />
            ) : (
              <SearchField value={pageSearch!.value} onChange={pageSearch!.onChange} label={pageSearch!.placeholder} placeholder={pageSearch!.placeholder} />
            )}
            <IconButton icon="x" size="sm" label="Close the search" shortcut="escape" onClick={close} />
          </div>
        ) : null}
      </HeadRow>
      </>
    ),
  };
}
