/// <reference lib="dom" />
// The console: the dense renderer, as a Solid component. A sidebar with the hub, Sparrow's own screens and the places
// modules register (nav.sidebar(), spec/ui.md 5.12); a head with the history arrows, the trail and search; and the
// open screen or place. Hubs are switched and added in Settings, nowhere else. The logic that decides what it shows stays in hub-ui.ts and kit/nav.ts.

import { Show, createComponent, createEffect, createMemo, createSignal, onCleanup, onSettled, untrack } from 'solid-js';
import { type JSX } from '@solidjs/web';
import { BRAND } from '@crow/kit/common.js';
import { PlaceArea } from '@crow/kit/area.js';
import { Button, IconButton } from '@crow/kit/kit.js';
import { Kbd } from '@crow/kit/primitives.js';
import { HistoryArrows, NavSidebar, Trail } from '@crow/kit/navigation.js';
import { CommandPalette, Split } from '@crow/kit/shell.js';
import { escLayer } from '@crow/kit/layers.js';
import { bindContextMenus } from '@crow/kit/menus.js';
import { paletteActions, paletteLenses, paletteSearch, type PaletteHooks } from './palette-sources.js';
import { bindNavKeys, keyTaken, keyTarget, typingIn, type Crumb, type HubScreenId, type NavRow, type NavSection, type Sidebar } from '@crow/kit/nav.js';
import { root } from '@crow/kit/root.js';
import { mountPerf } from './perf.js';
import type { HubScreen } from './immersive.js';
import type { HubContext } from './hub-ui.js';

const nav = root.nav;
const c = root.contributions;

export interface ConsoleProps {
  ctx: HubContext;
  /** The hub's own screens the person may open. */
  screens: () => HubScreen[];
  /** Bumped when the status may have changed: dots, transport, the hub list. */
  tick: () => number;
  /** Bumped when the open screen should load again. */
  version: () => number;
  /** The palette's Refresh. */
  onRefresh: () => void;
  /** The Immersive button; without it there is none. */
  onImmersive?: () => void;
  /** Set when the console is shown over an app (tab-out): a way back to it. */
  app?: { name: string; back: () => void };
}

export const dotFor = (status: string): string =>
  status === 'connected' ? 'sp-dot--live' : status === 'connecting' ? 'sp-dot--warn' : 'sp-dot--error';

/** The place ids of Sparrow's screens, as places name them in `extends`. */
const screenKey = (id: string): HubScreenId => (id === 'secrets' ? 'access' : (id as HubScreenId));

export function Console(props: ConsoleProps): JSX.Element {
  const ctx = props.ctx;
  const live = () => (props.tick(), ctx);
  const placeOpen = () => {
    const id = nav.current()?.place;
    return !!id && !!c.places.get(id);
  };
  const [view, setView] = createSignal<string>(untrack(placeOpen) ? 'place' : 'overview');
  // A screen that is no longer offered (access after losing admin) falls back to the overview.
  const shown = createMemo(() => {
    const v = view();
    return v === 'place' || props.screens().some((s) => s.id === v) ? v : 'overview';
  });
  let scroller: HTMLDivElement | undefined;
  const show = (next: string) => {
    if (next === untrack(view)) return;
    setView(next);
    if (scroller) scroller.scrollTop = 0;
  };

  // A place opened from anywhere (a module's nav.go, a link) brings the console to it, and leaving it for good
  // (its module went away) goes back to the overview.
  createEffect(placeOpen, (exists) => {
    const v = untrack(view);
    if (exists && v !== 'place') show('place');
    else if (!exists && v === 'place') show('overview');
  });
  // A new location starts at the top, as a page does.
  createEffect(
    () => nav.location(),
    () => {
      if (untrack(view) === 'place' && scroller) scroller.scrollTop = 0;
    },
  );

  const inPlace = () => shown() === 'place';
  const wrapRow = (r: NavRow): NavRow => ({
    ...r,
    current: r.current && inPlace(),
    within: r.within && inPlace(),
    open: () => {
      r.open();
      show('place');
    },
  });
  /**
   * The modules' places, marked only while the console shows a place. Untitled first section: Apps. A scope's views
   * are listed under its lenses' names, and a place root's views under its row, so the head needs no lens switch.
   */
  const sidebar = createMemo((): Sidebar => {
    const s = nav.sidebar();
    return {
      ...s,
      lenses: [],
      sections: s.sections.map((sec, i) => ({
        ...sec,
        title: sec.title ?? (i === 0 && !s.up ? 'Apps' : undefined),
        current: sec.current && inPlace(),
        open: sec.open
          ? () => {
              sec.open!();
              show('place');
            }
          : undefined,
        rows: sec.rows.map(wrapRow),
      })),
    };
  });
  const wrapEntries = (e: { entries?: NavRow[] }) => (e.entries ? { entries: e.entries.map(wrapRow) } : {});
  /** Sparrow's screens, each with the places that extend it under it (spec/ui.md 5.6). */
  const top = createMemo((): NavSection[] => [
    {
      id: 'sparrow',
      rows: props.screens().map((s) => ({
        id: s.id,
        label: s.title,
        icon: s.icon,
        current: shown() === s.id,
        open: () => show(s.id),
        entries: c.places
          .list()
          .filter((p) => p.extends === screenKey(s.id))
          .map((p) => ({
            id: p.id,
            label: p.label,
            icon: p.icon,
            current: inPlace() && nav.location().stack.length === 1 && nav.current()?.place === p.id && nav.placeViews(p.id).length < 2,
            within: inPlace() && nav.location().stack[0]?.place === p.id && (nav.location().stack.length > 1 || nav.placeViews(p.id).length > 1),
            open: () => {
              nav.go(p.id);
              show('place');
            },
            ...(inPlace() ? wrapEntries(nav.rootViewEntries(p.id)) : {}),
          })),
      })),
    },
  ]);

  /**
   * Where the person is (spec/ui.md 5.11), drawn in the head for every place: the screen a place extends (5.6), then
   * the place and each thing drilled into.
   */
  const crumbs = createMemo((): Crumb[] => {
    if (!inPlace()) return [];
    // Only the path: a scope's siblings are in the sidebar's switcher, and every record is in the palette.
    const trail = nav.trail().map(({ siblings: _s, ...c }) => c);
    const ext = c.places.get(nav.location().stack[0]?.place ?? '')?.extends;
    const s = ext ? props.screens().find((x) => screenKey(x.id) === ext) : undefined;
    if (!s || s.title === trail[0]?.label) return trail;
    return [{ depth: -1, label: s.title, icon: s.icon, current: false, go: () => show(s.id) }, ...trail];
  });

  const title = () => {
    if (inPlace()) {
      const here = nav.trail().at(-1);
      return here ? (here.view ? `${here.label}: ${here.view}` : here.label) : 'Apps';
    }
    return props.screens().find((s) => s.id === shown())?.title ?? '';
  };
  const screen = () => props.screens().find((s) => s.id === shown());
  let perfEl: HTMLElement | undefined;
  let stopPerf: (() => void) | undefined;
  onSettled(() => {
    if (perfEl) stopPerf = mountPerf(perfEl, { roundTrip: () => ctx.session?.roundTrip?.(), transport: () => ctx.transport });
  });
  onCleanup(() => stopPerf?.());

  // ---------- keys ----------
  // History and lenses (spec/ui.md 5.10), and the palette on Ctrl+K and Ctrl+Shift+P. In a text field or editable,
  // Ctrl+K is the field's; Ctrl+Shift+P works everywhere (5.14). What the console opens beside the view goes on the Esc stack, so Escape closes the newest first and
  // leaves a dialog's own Escape alone.
  const [palette, setPalette] = createSignal(false);
  onCleanup(bindNavKeys(nav));
  // Right-click and long press open the kit's menus, never the browser's (spec/ui.md 3.4).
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
    () => (inPlace() ? nav.panel() : undefined),
    (id) => (id ? escLayer(() => nav.closePanel()) : undefined),
  );
  createEffect(
    () => (inPlace() && nav.side() ? 1 : 0),
    (on) => (on ? escLayer(() => nav.closeSide()) : undefined),
  );

  // ---------- the palette ----------
  const hooks: PaletteHooks = {
    ctx,
    screens: () => props.screens(),
    openScreen: (id) => show(id),
    openPlace: (id) => (nav.go(id), show('place')),
    openRecord: (ref, place) => (nav.open(ref, { place }), show('place')),
    swap: props.onImmersive ? { label: 'Immersive view', icon: 'expand', run: () => props.onImmersive!() } : undefined,
    onRefresh: () => props.onRefresh(),
    panels: () => inPlace(),
  };
  const search = paletteSearch(hooks);
  const actions = () => paletteActions(hooks);

  const sidebarEl = (
    <aside class="sp-sidebar">
      <HubMark live={live} />
      <div class="sp-perf" hidden ref={(el) => (perfEl = el)} />
      <div class="sp-sidebar__body">
        <NavSidebar sidebar={sidebar()} top={sidebar().up ? undefined : top()} label="Views" />
      </div>
    </aside>
  );
  const mainEl = (
      <section class="sp-main">
        <header class="sp-main__head">
          <HistoryArrows behind={nav.stops().behind} ahead={nav.stops().ahead} onBack={() => nav.back()} onForward={() => nav.forward()} />
          <Show when={inPlace()} fallback={<h1 class="sp-main__title">{title()}</h1>}>
            <h1 class="sp-sr-only">{title()}</h1>
            <Trail crumbs={crumbs()} label="Location" />
          </Show>
          <div class="sp-main__end">
            {/* Search, and the other renderer. Refresh and everything else are in the palette. */}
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
            <Show
              when={inPlace()}
              fallback={
                <Show when={screen()} keyed>
                  {(s) =>
                    createComponent(s.view, {
                      ctx,
                      open: (id: string) => show(id),
                      get version() {
                        return props.version();
                      },
                    })
                  }
                </Show>
              }
            >
              <PlaceArea />
            </Show>
          </div>
        </div>
        </div>
      </section>
  );

  return (
    <div class="sp-workspace__row">
      <Split id="console" size="240px" min="200px" max="420px" label="Resize the sidebar" first={sidebarEl} second={mainEl} />
      <CommandPalette open={palette()} onClose={() => setPalette(false)} search={search} actions={actions()} lenses={paletteLenses()} placeholder="Go to, search, or > for commands" />
    </div>
  );
}

/** The hub in use and its status: the sidebar's one line about it. Hubs are switched in Settings. */
function HubMark(p: { live: () => HubContext }): JSX.Element {
  const hub = () => p.live().hub;
  return (
    <div class="sp-sidebar__hub" title={`${hub()?.name ?? 'Sparrow'}: ${p.live().status}`}>
      <span class="sp-hub__mark">
        <img src={BRAND.icon} alt="" />
        <span class={['sp-dot', dotFor(p.live().status)]} />
      </span>
      <span class="sp-sidebar__hub-name">{hub()?.name ?? 'Sparrow'}</span>
    </div>
  );
}

export interface PillProps {
  status: () => string;
  /** While Sparrow is in front. */
  hidden?: () => boolean;
  onOpen: () => void;
}

/** The corner pill of an app that owns the window: Sparrow, its status, and Ctrl+. to tab out. */
export function SwitcherPill(p: PillProps): JSX.Element {
  return (
    <button type="button" class="sp-ui sp-fab" title="Sparrow (Ctrl+.)" hidden={p.hidden?.()} onClick={() => p.onOpen()}>
      <img src={BRAND.pixel} alt="" />
      <span class={['sp-dot', dotFor(p.status())]} />
      <span>Sparrow</span>
      <Kbd keys="mod+." />
    </button>
  );
}
