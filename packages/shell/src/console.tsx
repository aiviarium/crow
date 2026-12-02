/// <reference lib="dom" />
// The console: the dense renderer, as a Solid component. A sidebar with the hub and the current level of the navigation
// tree (sparrow.nav-level@1 in its sidebar form, docs/ui.md 5.12); a head with the history arrows, the trail, the
// actions of what is shown and search; and the stage. Hubs are switched and added in Settings, nowhere else.

import { Show, createEffect, createMemo, createSignal, onCleanup, onSettled, untrack } from 'solid-js';
import { type JSX } from '@solidjs/web';
import { BRAND } from '@crow/kit/common.js';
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
import { root } from '@crow/kit/root.js';
import { mountPerf } from './perf.js';
import type { HubContext } from './hub-ui.js';

const nav = root.nav;

export interface ConsoleProps {
  ctx: HubContext;
  /** Bumped when the status may have changed: dots, transport, the hub list. */
  tick: () => number;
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

export function Console(props: ConsoleProps): JSX.Element {
  const ctx = props.ctx;
  const live = () => (props.tick(), ctx);
  let scroller: HTMLDivElement | undefined;

  // The console starts on the first destination, the hub's overview, once there is one. Going home later shows the
  // root level, in the sidebar and as the main view.
  let started = untrack(() => nav.location().stack.length) > 0;
  const openFirst = () => {
    if (started) return;
    const id = firstDestination(nav.rootLevel().entries);
    if (!id) return;
    started = true;
    if (untrack(() => nav.location().stack.length) === 0) nav.go(id);
  };
  untrack(openFirst);
  createEffect(
    () => !started && !!firstDestination(nav.rootLevel().entries),
    (ready) => {
      if (ready) queueMicrotask(openFirst);
    },
  );
  // A new location starts at the top, as a page does.
  createEffect(
    () => nav.shown().key,
    () => {
      if (scroller) scroller.scrollTop = 0;
    },
  );

  const title = () => nav.here().title || 'Crow';
  let perfEl: HTMLElement | undefined;
  let stopPerf: (() => void) | undefined;
  onSettled(() => {
    if (perfEl)
      stopPerf = mountPerf(perfEl, {
        roundTrip: () => ctx.session?.roundTrip?.(),
        transport: () => ctx.transport,
      });
  });
  onCleanup(() => stopPerf?.());

  // ---------- keys ----------
  // History and pages (docs/ui.md 5.10), and the palette on Ctrl+K and Ctrl+Shift+P. In a text field or editable,
  // Ctrl+K is the field's; Ctrl+Shift+P works everywhere. What the console opens beside the page goes on the Esc
  // stack, so Escape closes the newest first and leaves a dialog's own Escape alone.
  const [palette, setPalette] = createSignal(false);
  onCleanup(bindNavKeys(nav));
  // Right-click and long press open the kit's menus, never the browser's (docs/ui.md 3.4).
  onCleanup(bindContextMenus());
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
  onCleanup(() => window.removeEventListener('keydown', onKey));
  createEffect(
    () => nav.panel(),
    (id) => (id ? escLayer(() => nav.closePanel()) : undefined),
  );
  createEffect(
    () => (nav.side() ? 1 : 0),
    (on) => (on ? escLayer(() => nav.closeSide()) : undefined),
  );

  // ---------- the palette ----------
  const hooks: PaletteHooks = {
    ctx,
    swap: props.onImmersive ? { label: 'Immersive view', icon: 'expand', run: () => props.onImmersive!() } : undefined,
    onRefresh: () => props.onRefresh(),
  };
  const search = paletteSearch(hooks);
  const actions = createMemo(() => nav.actions());

  const sidebarEl = (
    <aside class="sp-sidebar">
      <HubMark live={live} />
      <div class="sp-perf" hidden ref={(el) => (perfEl = el)} />
      <div class="sp-sidebar__body">
        <NavLevel level={nav.level()} form="sidebar" label="Navigation" />
      </div>
    </aside>
  );
  const mainEl = (
    <section class="sp-main">
      <header class="sp-main__head">
        <HistoryArrows behind={nav.stops().behind} ahead={nav.stops().ahead} onBack={() => nav.back()} onForward={() => nav.forward()} />
        <h1 class="sp-sr-only">{title()}</h1>
        <Trail crumbs={nav.trail()} label="Location" />
        <div class="sp-main__end">
          {/* What can be done here, then Search and the other renderer. Refresh and everything else are in the palette. */}
          <Show when={actions().length}>
            <Actions items={actions()} label={`${title()} actions`} />
          </Show>
          <IconButton icon="search" size="sm" label="Search" shortcut="mod+k" onClick={() => setPalette(true)} />
          <Show when={props.onImmersive}>
            <IconButton icon="expand" size="sm" label="Immersive" shortcut="mod+b" onClick={() => props.onImmersive!()} />
          </Show>
          <Show when={props.app}>
            {(app) => (
              <Button variant="primary" size="sm" onClick={() => app().back()}>
                Back to {app().name} <Kbd>Esc</Kbd>
              </Button>
            )}
          </Show>
        </div>
      </header>
      <div class="sp-main__row">
        <div class="sp-main__body" ref={(el) => (scroller = el)}>
          <div class="sp-main__inner">
            <Stage collectionForm="table" home={() => <NavLevel level={nav.level()} form="home" label="Home" />} />
          </div>
        </div>
      </div>
    </section>
  );

  return (
    <div class="sp-workspace__row">
      <Split id="console" size="240px" min="200px" max="420px" label="Resize the sidebar" first={sidebarEl} second={mainEl} />
      <CommandPalette
        open={palette()}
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
function HubMark(p: { live: () => HubContext }): JSX.Element {
  const hub = () => p.live().hub;
  return (
    <div class="sp-sidebar__hub" title={`${hub()?.name ?? 'Crow'}: ${p.live().status}`}>
      <span class="sp-hub__mark">
        <img src={BRAND.icon} alt="" />
        <span class={['sp-dot', dotFor(p.live().status)]} />
      </span>
      <span class="sp-sidebar__hub-name">{hub()?.name ?? 'Crow'}</span>
    </div>
  );
}

export interface PillProps {
  status: () => string;
  /** While the shell is in front. */
  hidden?: () => boolean;
  onOpen: () => void;
}

/** The corner pill of an app that owns the window: Crow, its status, and Ctrl+. to tab out. */
export function SwitcherPill(p: PillProps): JSX.Element {
  return (
    <button type="button" class="sp-ui sp-fab" title="Crow (Ctrl+.)" hidden={p.hidden?.()} onClick={() => p.onOpen()}>
      <img src={BRAND.pixel} alt="" />
      <span class={['sp-dot', dotFor(p.status())]} />
      <span>Crow</span>
      <Kbd keys="mod+." />
    </button>
  );
}
