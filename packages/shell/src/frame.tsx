/// <reference lib="dom" />
// The shell: one frame on the backdrop, the same for every layout. It holds what layouts share (the palette, the
// context menus and the history keys) and draws the layout inside it: the workbench, or immersive on a phone. Turning
// the phone redraws the arrangement only: the location, the palette and the hub stay as they are.

import { useEffect, useMemo, useState, useSyncExternalStore, type ReactElement } from 'react';
import { useCell, type Cell } from '@crow/kit/cell.js';
import { bindNavKeys, keyTaken } from '@crow/kit/nav.js';
import { bindContextMenus } from '@crow/kit/menus.js';
import { CommandPalette } from '@crow/kit/shell.js';
import { usePhone } from '@crow/kit/phone.js';
import { root } from '@crow/kit/root.js';
import { paletteActions, paletteSearch, paletteViews, type PaletteHooks } from './palette-sources.js';
import { LAYOUTS, type LayoutId } from './layouts.js';
import { Immersive } from './immersive.js';
import { Workbench } from './workbench.js';
import type { HubContext } from './hub-ui.js';
import { CustomiseBar, useCustomiseMenus } from './customise.js';

const nav = root.nav;

/** What a layout gets from the frame. */
export interface LayoutProps {
  ctx: HubContext;
  tick: Cell<number>;
  /** Opens the command palette. */
  openPalette: () => void;
  onRefresh: () => void;
  /** Set when the shell is shown over an app (tab-out): a way back to it. */
  app?: { name: string; back: () => void };
  /** The window has no frame (a desktop app): the layout's app bar is its title bar. */
  titleBar?: boolean;
}

/** The window's own controls drawn over the page (Window Controls Overlay), while they show. */
type Overlay = EventTarget & { visible: boolean };
const overlay = (): Overlay | undefined => (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { windowControlsOverlay?: Overlay }).windowControlsOverlay);
const overlaySub = (fn: () => void) => {
  const o = overlay();
  o?.addEventListener('geometrychange', fn);
  return () => o?.removeEventListener('geometrychange', fn);
};
/** Crow's desktop app, which draws its window without a frame (other hosts of the page may have an overlay of their own). */
const desktopApp = (): boolean => typeof window !== 'undefined' && 'sparrowElectron' in window;
/**
 * True in Crow's desktop app, whose window has no frame: the app bar is the title bar. Where the window's own controls
 * are drawn over the page (macOS's traffic lights), the bar leaves room for them.
 */
export const useTitleBar = (): boolean => useSyncExternalStore(overlaySub, () => desktopApp(), () => false);

export interface ShellProps {
  ctx: HubContext;
  tick: Cell<number>;
  /** The layout asked for. A phone shows the immersive one whatever it is. */
  layout: LayoutId;
  onRefresh: () => void;
  app?: { name: string; back: () => void };
}

export function Shell(p: ShellProps): ReactElement {
  useCell(p.tick);
  const onPhone = usePhone();
  const titleBar = useTitleBar();
  const layout: LayoutId = onPhone ? 'immersive' : p.layout;
  const [palette, setPalette] = useState(false);

  useEffect(() => root.renderer.set(LAYOUTS[layout].renderer), [layout]);

  // Right-click and long press open the kit's menus instead of the browser's; history and pages have their keys.
  useEffect(() => bindContextMenus(), []);
  useEffect(() => bindNavKeys(nav), []);
  // Every entry the layouts draw can be pinned, hidden and moved from its context menu.
  useCustomiseMenus();

  // Ctrl+Shift+P opens the palette everywhere, unless a field, editor or open menu took the key.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (keyTaken(e) || !(e.ctrlKey || e.metaKey) || e.altKey || !e.shiftKey || e.key.toLowerCase() !== 'p') return;
      e.preventDefault();
      setPalette(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const hooks: PaletteHooks = useMemo(() => ({ ctx: p.ctx, onRefresh: p.onRefresh }), [p.ctx, p.onRefresh]);
  const search = useMemo(() => paletteSearch(hooks), [hooks]);

  const props: LayoutProps = { ctx: p.ctx, tick: p.tick, openPalette: () => setPalette(true), onRefresh: p.onRefresh, ...(p.app ? { app: p.app } : {}), ...(titleBar ? { titleBar } : {}) };
  return (
    <div className="sp-shell" data-layout={layout}>
      {layout === 'immersive' ? <Immersive {...props} /> : <Workbench {...props} />}
      <CommandPalette
        open={palette}
        onClose={() => setPalette(false)}
        search={search}
        actions={paletteActions(hooks)}
        views={paletteViews()}
        placeholder="Go to, search, or > for commands"
        label="Search"
      />
      <CustomiseBar />
    </div>
  );
}
