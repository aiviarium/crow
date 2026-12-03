/// <reference lib="dom" />
// The shell: one frame on the backdrop, the same for every layout. It holds what layouts share (the palette, Ctrl+B
// to the next layout, the context menus and the history keys) and draws the layout chosen inside it. Switching layout
// redraws the arrangement only: the location, the palette and the hub stay as they are.

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import { useCell, type Cell } from '@crow/kit/cell.js';
import { bindNavKeys, keyTaken, keyTarget, typingIn } from '@crow/kit/nav.js';
import { bindContextMenus } from '@crow/kit/menus.js';
import { CommandPalette } from '@crow/kit/shell.js';
import { phone, usePhone } from '@crow/kit/phone.js';
import { root } from '@crow/kit/root.js';
import { paletteActions, paletteSearch, paletteViews, type PaletteHooks } from './palette-sources.js';
import { LAYOUTS, LAYOUT_ORDER, nextLayout, type LayoutId } from './layouts.js';
import { Immersive } from './immersive.js';
import { Workbench } from './workbench.js';
import type { HubContext } from './hub-ui.js';

const nav = root.nav;

/** What a layout gets from the frame. */
export interface LayoutProps {
  ctx: HubContext;
  tick: Cell<number>;
  /** Opens the command palette. */
  openPalette: () => void;
  /** The next layout, for the layout's own switch button; unset on a phone, which has one layout. */
  next?: { label: string; icon: string; run: () => void };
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
  /** The layout chosen. A phone shows the immersive one whatever it is. */
  layout: Cell<LayoutId>;
  setLayout: (id: LayoutId) => void;
  onRefresh: () => void;
  app?: { name: string; back: () => void };
}

export function Shell(p: ShellProps): ReactElement {
  useCell(p.tick);
  const chosen = useCell(p.layout);
  const onPhone = usePhone();
  const titleBar = useTitleBar();
  const layout: LayoutId = onPhone ? 'immersive' : chosen;
  const [palette, setPalette] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => root.renderer.set(LAYOUTS[layout].renderer), [layout]);
  useEffect(() => {
    root.layout.set({ current: chosen, choices: LAYOUT_ORDER.map((id) => LAYOUTS[id]), choose: (id) => p.setLayout(id as LayoutId) });
    return () => root.layout.set(undefined);
  }, [chosen, p.setLayout]);

  // Right-click and long press open the kit's menus instead of the browser's; history and pages have their keys.
  useEffect(() => bindContextMenus(), []);
  useEffect(() => bindNavKeys(nav), []);

  const toNext = nextLayout(chosen);
  const switchLayout = () => p.setLayout(nextLayout(p.layout.peek()));

  // Ctrl+Shift+P opens the palette everywhere. Ctrl+B goes to the next layout, except in a text field or editable
  // (bold there) and from focus outside the shell, such as a dialog. A key a field, editor or open menu took is theirs.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (keyTaken(e)) return;
      const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (e.shiftKey && k === 'p') {
        e.preventDefault();
        setPalette(true);
        return;
      }
      if (e.shiftKey || k !== 'b' || phone() || typingIn(keyTarget(e))) return;
      const a = document.activeElement;
      if (a && a !== document.body && rootRef.current && !rootRef.current.contains(a)) return;
      e.preventDefault();
      switchLayout();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const next = onPhone ? undefined : { label: LAYOUTS[toNext].label, icon: LAYOUTS[toNext].icon, run: switchLayout };
  const hooks: PaletteHooks = useMemo(
    () => ({ ctx: p.ctx, ...(next ? { swap: { label: `${next.label} layout`, icon: next.icon, run: next.run } } : {}), onRefresh: p.onRefresh }),
    [p.ctx, next?.label, p.onRefresh],
  );
  const search = useMemo(() => paletteSearch(hooks), [hooks]);

  const props: LayoutProps = { ctx: p.ctx, tick: p.tick, openPalette: () => setPalette(true), next, onRefresh: p.onRefresh, ...(p.app ? { app: p.app } : {}), ...(titleBar ? { titleBar } : {}) };
  return (
    <div className="sp-shell" data-layout={layout} ref={rootRef}>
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
    </div>
  );
}
