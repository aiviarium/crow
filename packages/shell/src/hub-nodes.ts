// The hub's own screens as navigation nodes: subjects in the root's "manage" slot, or sections of the root, that
// modules can add pages to with `in`; and Home, the root's dashboard.

import { createElement, useSyncExternalStore, type ReactNode } from 'react';
import { cell, useCell, type Cell } from '@crow/kit/cell.js';
import { root } from '@crow/kit/root.js';
import type { HubContext } from './hub-ui.js';
import type { ScreenComponent } from './hub-screens.js';
import { HomeBoard, homeActions } from './home.js';

/** A screen of the hub itself, drawn as a subject with its own page. */
export interface HubScreen {
  id: string;
  title: string;
  icon: string;
  sub: string;
  /** Its own page's name among the pages modules add to it. */
  tab?: string;
  /** Its own page's icon, where it differs from the subject's. */
  tabIcon?: string;
  /** Its page's heading among the subject's pages. */
  group?: string;
  /** What its page holds, for a search to find it by. */
  keywords?: string[];
  /** Another screen it is a page of, instead of a subject of its own: the hub's details are a page of Settings. */
  under?: string;
  /** A section of the root it heads instead of a subject, its page the section's first: Mesh holds the peers. */
  section?: boolean;
  /** Where its page goes among the others. Default 0. */
  order?: number;
  /** Draws it. It loads again when `version` changes. */
  view: ScreenComponent;
}

/** The subject id of a screen, as modules name it in `in`. */
export const screenKey = (id: string): string => (id === 'secrets' ? 'access' : id);
/** The id of a screen's own page. */
export const screenPage = (id: string): string => `hub.${screenKey(id)}`;

export interface HubSource {
  ctx: HubContext;
  /** The screens the person may open now. */
  screens: () => HubScreen[];
  /** Bumped to load the screen shown again. */
  version: Cell<number>;
}

const source = cell<HubSource | undefined>(undefined);
const registered = new Set<string>();

/** Home, the root's dashboard: the activity bar's first item and where the app opens. */
export const HOME = 'hub.home';

function HubPage({ view }: { view: ScreenComponent }): ReactNode {
  const src = useCell(source);
  const ver = useSyncExternalStore(
    (l) => (src ? src.version.subscribe(l) : () => {}),
    () => src?.version.peek() ?? 0,
    () => src?.version.peek() ?? 0,
  );
  if (!src) return null;
  return createElement(view, {
    ctx: src.ctx,
    // A screen that is a page of another (Hubs, of Settings) opens at its page.
    open: (id: string) => root.nav.go(root.nav.node(screenKey(id)) ? screenKey(id) : screenPage(id)),
    version: ver,
  });
}

/**
 * Registers the subjects and pages of every screen in `all`, listed while the latest source offers them, and makes
 * `src` the one they draw from. Returns the undo of the source; the nodes stay for the page's life.
 */
export function useHubNodes(all: readonly HubScreen[], src: HubSource): () => void {
  source.set(src);
  const offered = (id: string) => !!source.peek()?.screens().some((s) => s.id === id);
  if (!registered.has(HOME)) {
    registered.add(HOME);
    root.contributions.nodes.add({ kind: 'page', id: HOME, label: 'Home', icon: 'home', in: 'manage', purpose: 'home', order: -1, render: () => createElement(HomeBoard), actions: homeActions });
  }
  all.forEach((s, i) => {
    const key = screenKey(s.id);
    if (registered.has(key)) return;
    registered.add(key);
    const c = root.contributions;
    // A screen is listed while it, or a screen that is a page of it, is offered.
    if (s.section) c.nodes.add({ kind: 'section', id: key, label: s.title, icon: s.icon, order: i });
    else if (!s.under) {
      const pages = all.filter((x) => x.under === s.id);
      // Settings is the app's own: opened from a workspace it is a tab there, and the workspace stays.
      c.nodes.add({ kind: 'subject', id: key, label: s.title, icon: s.icon, in: 'manage', order: i, ...(s.id === 'settings' ? { purpose: 'configure' as const } : {}), when: () => offered(s.id) || pages.some((x) => offered(x.id)) });
    }
    c.nodes.add({
      kind: 'page',
      id: screenPage(s.id),
      label: s.tab ?? s.title,
      icon: s.tabIcon ?? s.icon,
      ...(s.group ? { group: s.group } : {}),
      ...(s.keywords ? { keywords: s.keywords } : {}),
      in: s.under ? screenKey(s.under) : key,
      order: s.order ?? 0,
      when: () => offered(s.id),
      render: () => createElement(HubPage, { view: s.view }),
    });
  });
  return () => {
    if (source.peek() === src) source.set(undefined);
  };
}
