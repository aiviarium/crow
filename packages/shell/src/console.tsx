/// <reference lib="dom" />
// The console: the dense renderer, as a React component. A sidebar with the hub and the current level of the navigation
// tree (sparrow.nav-level@1 in its sidebar form, docs/ui.md 5.12); a head with the history arrows, the trail, the
// actions of what is shown and search; and the stage. Hubs are switched and added in Settings, nowhere else.

import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { BRAND, cx } from '@crow/kit/common.js';
import { cell, useCell, type Cell } from '@crow/kit/cell.js';
import { Stage } from '@crow/kit/area.js';
import { Actions, Button, IconButton } from '@crow/kit/kit.js';
import { Kbd } from '@crow/kit/primitives.js';
import { HistoryArrows, Trail } from '@crow/kit/navigation.js';
import { NavLevel } from '@crow/kit/nav-parts.js';
import { CommandPalette, Split } from '@crow/kit/shell.js';
import { escLayer } from '@crow/kit/layers.js';
import { bindContextMenus } from '@crow/kit/menus.js';
import { paletteActions, paletteSearch, paletteViews, type PaletteHooks } from './palette-sources.js';
import { bindNavKeys, keyTaken, keyTarget, typingIn, type Entry } from '@crow/kit/nav.js';
import { root, useContributions, useNav } from '@crow/kit/root.js';
import { mountPerf } from './perf.js';
import type { HubContext } from './hub-ui.js';

const nav = root.nav;
const NOT_HIDDEN = cell(false);

export interface ConsoleProps {
  ctx: HubContext;
  /** Bumped when the status may have changed: dots, transport, the hub list. */
  tick: Cell<number>;
  /** The palette's Refresh. */
  onRefresh: () => void;
  /** The Immersive button; without it there is none. */
  onImmersive?: () => void;
  /** Set when the console is shown over an app (tab-out): a way back to it. */
  app?: { name: string; back: () => void };
}

export const dotFor = (status: string): string => (status === 'connected' ? 'sp-dot--live' : status === 'connecting' ? 'sp-dot--warn' : 'sp-dot--error');

/** The first destination of the root level: what the console opens on when nothing is open. */
function firstDestination(entries: readonly Entry[]): string | undefined {
  for (const e of entries) {
    if (e.kind === 'section') {
      const id = firstDestination(e.entries);
      if (id) return id;
    } else if (e.kind !== 'set') return e.id;
  }
  return undefined;
}

export function Console(props: ConsoleProps): ReactElement {
  useCell(props.tick);
  useNav(nav);
  useContributions(root.contributions);
  const ctx = props.ctx;
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const perfRef = useRef<HTMLDivElement | null>(null);

  // The console starts on the first destination, the hub's overview, once there is one. Going home later shows the
  // root level, in the sidebar and as the main view.
  const startedRef = useRef(nav.location().stack.length > 0);
  const ready = !startedRef.current && !!firstDestination(nav.rootLevel().entries);
  useEffect(() => {
    if (startedRef.current) return;
    const id = firstDestination(nav.rootLevel().entries);
    if (!id) return;
    startedRef.current = true;
    if (nav.location().stack.length === 0) nav.go(id);
  }, [ready]);

  // A new location starts at the top, as a page does.
  const shownKey = nav.shown().key;
  useEffect(() => {
    if (scrollerRef.current) scrollerRef.current.scrollTop = 0;
  }, [shownKey]);

  const title = nav.here().title || 'Crow';

  useEffect(() => {
    const el = perfRef.current;
    if (!el) return;
    return mountPerf(el, {
      roundTrip: () => ctx.session?.roundTrip?.(),
      transport: () => ctx.transport,
    });
  }, [ctx]);

  // ---------- keys ----------
  // History and pages (docs/ui.md 5.10), and the palette on Ctrl+K and Ctrl+Shift+P. In a text field or editable,
  // Ctrl+K is the field's; Ctrl+Shift+P works everywhere. What the console opens beside the page goes on the Esc
  // stack, so Escape closes the newest first and leaves a dialog's own Escape alone.
  const [palette, setPalette] = useState(false);
  useEffect(() => bindNavKeys(nav), []);
  // Right-click and long press open the kit's menus, never the browser's (docs/ui.md 3.4).
  useEffect(() => bindContextMenus(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
      if (!mod || keyTaken(e)) return;
      const k = e.key.toLowerCase();
      if (e.shiftKey && k === 'p') {
        e.preventDefault();
        setPalette(true);
      } else if (k === 'k' && !e.shiftKey && !typingIn(keyTarget(e))) {
        e.preventDefault();
        setPalette(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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

  // ---------- the palette ----------
  const hooks: PaletteHooks = useMemo(
    () => ({
      ctx,
      swap: props.onImmersive ? { label: 'Immersive view', icon: 'expand', run: () => props.onImmersive!() } : undefined,
      onRefresh: () => props.onRefresh(),
    }),
    [ctx, props.onImmersive, props.onRefresh],
  );
  const search = useMemo(() => paletteSearch(hooks), [hooks]);
  const actions = nav.actions();
  const stops = nav.stops();
  const level = nav.level();

  const sidebarEl = (
    <aside className="sp-sidebar">
      <HubMark ctx={ctx} />
      <div className="sp-perf" hidden ref={perfRef} />
      <div className="sp-sidebar__body">
        <NavLevel level={level} form="sidebar" label="Navigation" />
      </div>
    </aside>
  );
  const mainEl = (
    <section className="sp-main">
      <header className="sp-main__head">
        <HistoryArrows behind={stops.behind} ahead={stops.ahead} onBack={() => nav.back()} onForward={() => nav.forward()} />
        <h1 className="sp-sr-only">{title}</h1>
        <Trail crumbs={nav.trail()} label="Location" />
        <div className="sp-main__end">
          {/* What can be done here, then Search and the other renderer. Refresh and everything else are in the palette. */}
          {actions.length > 0 ? <Actions items={actions} label={`${title} actions`} /> : null}
          <IconButton icon="search" size="sm" label="Search" shortcut="mod+k" onClick={() => setPalette(true)} />
          {props.onImmersive ? (
            <IconButton icon="expand" size="sm" label="Immersive" shortcut="mod+b" onClick={() => props.onImmersive!()} />
          ) : null}
          {props.app ? (
            <Button variant="primary" size="sm" onClick={() => props.app!.back()}>
              Back to {props.app.name} <Kbd>Esc</Kbd>
            </Button>
          ) : null}
        </div>
      </header>
      <div className="sp-main__row">
        <div className="sp-main__body" ref={scrollerRef}>
          <div className="sp-main__inner">
            <Stage collectionForm="table" home={() => <NavLevel level={nav.level()} form="home" label="Home" />} />
          </div>
        </div>
      </div>
    </section>
  );

  return (
    <div className="sp-workspace__row">
      <Split id="console" size="240px" min="200px" max="420px" label="Resize the sidebar" first={sidebarEl} second={mainEl} />
      <CommandPalette
        open={palette}
        onClose={() => setPalette(false)}
        search={search}
        actions={paletteActions(hooks)}
        views={paletteViews()}
        placeholder="Go to, search, or > for commands"
      />
    </div>
  );
}

/** The hub in use and its status: the sidebar's one line about it. Hubs are switched in Settings. */
function HubMark(p: { ctx: HubContext }): ReactElement {
  const hub = p.ctx.hub;
  return (
    <div className="sp-sidebar__hub" title={`${hub?.name ?? 'Crow'}: ${p.ctx.status}`}>
      <span className="sp-hub__mark">
        <img src={BRAND.icon} alt="" />
        <span className={cx('sp-dot', dotFor(p.ctx.status))} />
      </span>
      <span className="sp-sidebar__hub-name">{hub?.name ?? 'Crow'}</span>
    </div>
  );
}

export interface PillProps {
  status: Cell<string>;
  /** While the shell is in front. */
  hidden?: Cell<boolean>;
  onOpen: () => void;
}

/** The corner pill of an app that owns the window: Crow, its status, and Ctrl+. to tab out. */
export function SwitcherPill(p: PillProps): ReactElement {
  const status = useCell(p.status);
  const hidden = useCell(p.hidden ?? NOT_HIDDEN);
  return (
    <button type="button" className="sp-ui sp-fab" title="Crow (Ctrl+.)" hidden={hidden} onClick={() => p.onOpen()}>
      <img src={BRAND.pixel} alt="" />
      <span className={cx('sp-dot', dotFor(status))} />
      <span>Crow</span>
      <Kbd keys="mod+." />
    </button>
  );
}
