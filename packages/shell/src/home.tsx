/// <reference lib="dom" />
// Home: the root's dashboard, a widget area of what modules contribute, on a grid the person arranges in place. Until
// they do, it holds every widget that fits, in the modules' order; their layout is kept on the device and in their
// settings on the hub.

import { createElement, type ReactElement } from 'react';
import { cell, useCell } from '@crow/kit/cell.js';
import { Button, Empty } from '@crow/kit/kit.js';
import type { Entry, MenuItem } from '@crow/kit/nav.js';
import { root, useContributions } from '@crow/kit/root.js';
import { WidgetDashboard, createWidgetBoard, type WidgetBoardState } from '@crow/kit/widget-board.js';
import { widgetVerdict, type WidgetArea, type WidgetPlacement } from '@crow/kit/widget-model.js';
import type { WidgetLayoutStore } from '@crow/kit/widget-store.js';

/** Home's area: one grid of dashboard widgets. */
export const HOME_AREA: WidgetArea = { id: 'home', label: 'Home', zones: [{ id: 'grid', label: 'Home', forms: ['card'], layout: 'grid' }] };

/** The board Home shows, while a hub is mounted. */
export const homeBoard = cell<WidgetBoardState<true> | undefined>(undefined);

/** Every dashboard widget there is, as Home holds them until the person arranges it. */
function everyWidget(): WidgetPlacement[] {
  return root.contributions.widgets
    .list()
    .filter((w) => (!w.when || w.when()) && widgetVerdict(w, HOME_AREA).ok)
    .map((w) => ({ id: w.id, zone: 'grid' }));
}

/** Home's board for a hub, keeping its layout in `store`. */
export function createHomeBoard(store?: WidgetLayoutStore): WidgetBoardState<true> {
  return createWidgetBoard<true>({
    area: HOME_AREA,
    widgets: () => root.contributions.widgets.list(),
    initial: everyWidget,
    context: () => true,
    ...(store ? { store } : {}),
  });
}

/** Home's page action, Edit widgets, which the shell draws in its head; while editing, the edit bar has the rest. */
export function homeActions(): MenuItem[] {
  const b = homeBoard.peek();
  return b && !b.editing() ? b.actions().map((a) => ({ label: a.label, ...(a.icon ? { icon: a.icon } : {}), run: a.run })) : [];
}

/** The dashboard Home shows. `quiet` draws nothing while there is nothing on it, where Home has more under it. */
export function HomeBoard(p: { quiet?: boolean }): ReactElement | null {
  useContributions(root.contributions);
  const b = useCell(homeBoard);
  if (!b) return null;
  const empty = p.quiet ? undefined : createElement(Empty, { icon: 'home', title: 'Nothing on Home yet', actions: createElement(Button, { onClick: () => b.setEditing(true) }, 'Add widgets') });
  return (
    <div className="sp-home" data-part="home">
      <WidgetDashboard board={b} {...(empty ? { empty } : {})} />
    </div>
  );
}

/** Entries without Home's own page, for a home that is the root itself (immersive's). */
export function withoutHome(entries: readonly Entry[]): Entry[] {
  return entries.flatMap((e): Entry[] => {
    if (e.kind === 'section') {
      const rest = withoutHome(e.entries);
      return rest.length ? [{ ...e, entries: rest }] : [];
    }
    return e.kind === 'page' && e.purpose === 'home' ? [] : [e];
  });
}
