/// <reference lib="dom" />
// The immersive layout: one stage that shows one thing at a time, under a single bar. The phone's shell, and a
// full-screen one where a mount asks for it; it draws the same navigation tree as the workbench.

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactElement, type RefObject } from 'react';
import { Command } from 'cmdk';
import { BRAND, ICONS, cx } from '@crow/kit/common.js';
import { useCell } from '@crow/kit/cell.js';
import { Guarded, Layers, ShownView } from '@crow/kit/area.js';
import { keyTaken, keyTarget, type Level, type Tone } from '@crow/kit/nav.js';
import { CollectionQuery, NavLevel, SwitchMenu, queryNarrowed } from '@crow/kit/nav-parts.js';
import { flatten } from '@crow/kit/collection.js';
import { root, useContributions, useNav } from '@crow/kit/root.js';
import { phone, usePhone } from '@crow/kit/phone.js';
import { Avatar, Kbd } from '@crow/kit/primitives.js';
import { Button, Dialog, Icon, IconButton, Menu } from '@crow/kit/kit.js';
import { Sheet } from '@crow/kit/overlays.js';
import { AppBar } from '@crow/kit/shell.js';
import { HeadRow, PageHeadSlots, ToolHost, anchored, sortPlaced, type HeadSearch, type PlacedTool } from '@crow/kit/page-head.js';
import { SearchField } from '@crow/kit/controls.js';
import { appearance } from '@crow/kit/appearance.js';
import type { CollectionState, MenuItem } from '@crow/kit/nav.js';
import type { ActionItem } from '@crow/kit/types.js';
import { edgeSwipe } from '@crow/kit/gestures.js';
import type { HubContext } from './hub-ui.js';
import type { LayoutProps } from './frame.js';
import { HomeBoard, homeBoard, withoutHome } from './home.js';
import { openRecent, useRecent, type Recent } from './recent.js';
import { SlashTrail } from './slash-trail.js';
import { openCustomise } from './customise.js';

export type { HubScreen } from './hub-nodes.js';

const nav = root.nav;
const c = root.contributions;


function Ic(props: { name?: string; lg?: boolean }): ReactElement {
  return (
    <svg
      className={cx('sp-icon', { 'sp-imm-icon--lg': !!props.lg })}
      viewBox="0 0 24 24"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: ICONS[props.name ?? ''] ?? ICONS.circle ?? '<circle cx="12" cy="12" r="9"/>' }}
    />
  );
}

const dotClass = (tone?: Tone | string) => `sp-imm-dot${tone && tone !== 'neutral' ? ` sp-imm-dot--${tone}` : ''}`;
const statusTone = (s: string): Tone => (s === 'connected' ? 'ok' : s === 'connecting' || s === 'reconnecting' ? 'warn' : 'danger');

/** Moves focus to the nearest [data-nav] element in a direction, by the centres of their boxes. */
function spatial(scope: HTMLElement, dir: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'): boolean {
  const items = Array.from(scope.querySelectorAll<HTMLElement>('[data-nav], [data-row-key][tabindex="0"]')).filter(
    (e) => e.offsetParent !== null && !e.hasAttribute('disabled'),
  );
  if (!items.length) return false;
  const cur = document.activeElement as HTMLElement | null;
  if (!cur || !items.includes(cur)) {
    items[0]!.focus();
    return true;
  }
  const r = cur.getBoundingClientRect();
  const cxPos = r.left + r.width / 2;
  const cyPos = r.top + r.height / 2;
  let best: HTMLElement | undefined;
  let bestScore = Infinity;
  for (const e of items) {
    if (e === cur) continue;
    const b = e.getBoundingClientRect();
    const dx = b.left + b.width / 2 - cxPos;
    const dy = b.top + b.height / 2 - cyPos;
    const ok = dir === 'ArrowUp' ? dy < -4 : dir === 'ArrowDown' ? dy > 4 : dir === 'ArrowLeft' ? dx < -4 : dx > 4;
    if (!ok) continue;
    const along = dir === 'ArrowUp' || dir === 'ArrowDown' ? Math.abs(dy) : Math.abs(dx);
    const across = dir === 'ArrowUp' || dir === 'ArrowDown' ? Math.abs(dx) : Math.abs(dy);
    const score = along + across * 2;
    if (score < bestScore) {
      bestScore = score;
      best = e;
    }
  }
  best?.focus();
  return !!best;
}

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

interface Result {
  group: string;
  label: string;
  sub?: string;
  icon?: string;
  run: () => void;
}

export function Immersive(props: LayoutProps): ReactElement {
  useCell(props.tick);
  useNav(nav);
  useContributions(c);
  const onPhone = usePhone();
  const ctx = props.ctx;

  const [query, setQuery] = useState('');
  const recent = useRecent();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const omniRef = useRef<HTMLInputElement | null>(null);
  const stageRef = useRef<HTMLElement | null>(null);

  const stack = nav.location().stack;
  const atHome = stack.length === 0;
  const level = nav.level();
  /** Inside a subject or a thing with several pages: its pages are a rail at the start edge. */
  const railed = level.depth >= 0;

  /** One step up the depth: the search first, then the location, then the app the layer is over. */
  const up = useCallback((): boolean => {
    if (query) {
      setQuery('');
      return true;
    }
    if (nav.location().stack.length > 0) {
      nav.up();
      return true;
    }
    if (props.app) {
      props.app.back();
      return true;
    }
    return false;
  }, [query, props.app]);

  // ---------- keys ----------

  const [keysShown, setKeysShown] = useState(false);
  const [drawer, setDrawer] = useState(false);

  const focusOmni = useCallback(() => {
    // A phone searches in a screen of its own; the omnibar is for a keyboard.
    if (phone() || nav.location().stack.length > 0) {
      props.openPalette();
      return;
    }
    queueMicrotask(() => omniRef.current?.focus());
  }, []);

  const onKeyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  onKeyRef.current = (e: KeyboardEvent) => {
    const rootEl = rootRef.current;
    if (!rootEl) return;
    const active = document.activeElement;
    // Only while the stage has focus: a dialog or flow that took it handles its own keys.
    if (active && active !== document.body && !rootEl.contains(active)) return;
    // A key a module's editor, a field, a menu or a dialog took is theirs, and so are Ctrl+B and Ctrl+K in a text
    // field. Escape that closed a menu has already put focus back here, so the check is on the event.
    if (keyTaken(e)) return;
    const mod = e.ctrlKey || e.metaKey;
    const inText = typing(keyTarget(e));
    const k = e.key.toLowerCase();
    if (mod && !e.shiftKey && !inText && k === 'k') {
      e.preventDefault();
      focusOmni();
      return;
    }
    if (props.app && mod && e.key === '.') {
      e.preventDefault();
      props.app.back();
      return;
    }
    if (inText || mod || e.altKey) return;
    if (keysShown) {
      if (e.key === 'Escape' || e.key === '?') {
        e.preventDefault();
        setKeysShown(false);
      }
      return;
    }
    // Inside a module's or the hub's own content, keys are theirs.
    if (active instanceof HTMLElement && active.closest('.sp-imm-surface')) {
      if (e.key === 'Escape' && up()) e.preventDefault();
      return;
    }
    if (e.key === '?') {
      e.preventDefault();
      setKeysShown(true);
      return;
    }
    if (e.key === 'Escape' || e.key === 'Backspace') {
      if (up()) e.preventDefault();
      return;
    }
    if (e.key.startsWith('Arrow')) {
      if (spatial(rootEl, e.key as 'ArrowUp')) e.preventDefault();
      return;
    }
    if (railed && /^[1-9]$/.test(e.key)) {
      if (nav.putPage(Number(e.key))) e.preventDefault();
      return;
    }
    if (atHome && e.key.length === 1 && /\S/.test(e.key)) {
      // Typing on home starts a search.
      omniRef.current?.focus();
    }
  };

  useEffect(() => {
    const h = (e: KeyboardEvent) => onKeyRef.current(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  // Marks the area that scrolls for a moment, so its scrollbar shows only then.
  useEffect(() => {
    const scrolling = new Map<Element, ReturnType<typeof setTimeout>>();
    const onScroll = (e: Event) => {
      const el = e.target;
      if (!(el instanceof HTMLElement) || !el.matches('.sp-imm__stage, .sp-imm-view')) return;
      el.classList.add('sp-imm--scrolling');
      clearTimeout(scrolling.get(el));
      scrolling.set(
        el,
        setTimeout(() => {
          el.classList.remove('sp-imm--scrolling');
          scrolling.delete(el);
        }, 900),
      );
    };
    document.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('scroll', onScroll, true);
      for (const t of scrolling.values()) clearTimeout(t);
    };
  }, []);

  useEffect(() => {
    if (props.app) omniRef.current?.focus();
  }, [props.app]);

  // ---------- chrome ----------

  const heading = atHome ? undefined : nav.here();
  /**
   * The way here, at the start of the bar. When the title's subtitle names the last crumb (the thing a page
   * belongs to), a desktop bar draws that crumb in the trail, switcher and all, and the title keeps only the
   * page. Otherwise the title names the last crumb and the trail stops above it.
   */
  const trail = nav.trail();
  const last = trail[trail.length - 1];
  const identityInTrail = !onPhone && !!heading?.sub && last?.label === heading.sub;
  const crumbs = identityInTrail ? trail : trail.slice(0, -1);
  /** The crumb the title names, if any: its siblings give the title a switcher, as in the console's trail. */
  const titled = identityInTrail ? undefined : last;
  const barActions = atHome ? [] : nav.actions();
  /** The thing the title's page belongs to, as a place: its first page, unless that is the one shown. */
  const first = identityInTrail ? nav.pages()[0] : undefined;
  const firstPage = first && !first.current ? () => first.open() : undefined;
  /** The collection shown, when a desktop bar draws its search and filters under the title. */
  const shownNow = atHome || onPhone ? undefined : nav.shown();
  const barQuery = shownNow?.kind === 'collection' && !shownNow.node.page ? shownNow.state : undefined;
  /** The app's menu, behind its mark at the start of the bar. */
  const appMenu: MenuItem[] = [
    ...(atHome ? [] : [{ label: 'Home', icon: 'home', run: () => nav.home() }]),
    ...(onPhone ? [{ label: 'Browse', icon: 'menu', run: () => setDrawer(true) }] : []),
    ...(nav.node('settings') ? [{ label: 'Settings', icon: 'settings', run: () => nav.go('settings') }] : []),
    { label: 'Switch theme', icon: 'sun', run: () => appearance().toggleTheme() },
    { label: 'Customise navigation', icon: 'sliders-horizontal', run: openCustomise },
    // Home's widgets are edited on the home itself, which has no head of its own here.
    ...(atHome && homeBoard.peek() ? [{ label: 'Edit widgets', icon: 'layout-dashboard', run: () => homeBoard.peek()?.setEditing(true) }] : []),
    ...(onPhone ? [] : [{ label: 'Keys', icon: 'keyboard', run: () => setKeysShown(true) }]),
  ];

  const keyList = useMemo(() => {
    const out: string[][] = [
      ['Ctrl K', 'Search'],
      ['Arrows', 'Move'],
      ['Enter', 'Open'],
      ['Esc', 'Up'],
      ['Menu', 'Actions (or right-click)'],
    ];
    if (railed) out.push(['1–9', 'A page']);
    if (props.app) out.push(['Ctrl .', `Back to ${props.app.name}`]);
    out.push(['?', 'These keys']);
    return out;
  }, [railed, props.app]);

  // A new level or, at the root, a new page is a new screen; another page of the same level changes only the content.
  const stageKey = atHome ? 'home' : railed ? `level:${level.key}` : `shown:${nav.shown().key}`;
  // A page that fills (an editor, a terminal, a chat) gets the stage's height whether a rail is beside it or not, so
  // what sits at its foot (a composer) stays on the screen.
  const shownPage = nav.shown();
  const fillStage = !atHome && (railed || (shownPage.kind === 'page' && !!(shownPage as { node: { fill?: boolean } }).node.fill));

  const hub = ctx.hub;
  const status = ctx.status;

  // A panel opens as a sheet: from the bottom on a phone, at the end elsewhere.
  const panelId = nav.panel();
  const openPanel = panelId ? c.panels.get(panelId) : undefined;

  // Going deeper pushes the new screen in from the side, and going up pops it back.
  const depthRef = useRef({ key: stageKey, depth: stack.length, dir: 'none' as 'push' | 'pop' | 'none' });
  if (depthRef.current.key !== stageKey) {
    const prev = depthRef.current.depth;
    const d = stack.length;
    depthRef.current = { key: stageKey, depth: d, dir: d > prev ? 'push' : d < prev ? 'pop' : 'none' };
  }
  const direction = depthRef.current.dir;

  // Each screen starts at the top, as a new page does.
  useEffect(() => {
    const el = stageRef.current;
    if (el) el.scrollTop = 0;
  }, [stageKey]);

  // Where a page's own head (PageHead) goes: the bar's end.
  const [headTitle, setHeadTitle] = useState<HTMLElement | null>(null);
  const [headTools, setHeadTools] = useState<HTMLElement | null>(null);
  // The page's search and tools (PageHead): on a desktop what wants width (`layout: "row"`) and the search are the
  // title's second line and the rest the bar's end; a phone's bar has room for neither, so they are a row over the page.
  const [pageSearch, setPageSearch] = useState<HeadSearch | undefined>(undefined);
  const [pageTools, setPageTools] = useState<PlacedTool[] | undefined>(undefined);
  // A phone's bar has room for one menu: the page's actions join it.
  const [pageActs, setPageActs] = useState<ActionItem[] | undefined>(undefined);
  const wide = (t: { place?: { layout?: string } }) => t.place?.layout === 'row';
  const tools = sortPlaced(pageTools ?? [], (t) => t.place);
  const lineTools = onPhone ? [] : tools.filter((t) => !wide(t));
  const rowTools = onPhone ? tools : tools.filter(wide);
  const rowActions = onPhone ? [] : sortPlaced(barActions.filter((a) => wide(a) && !a.danger), (a) => a.place);
  const endActions = barActions.filter((a) => !rowActions.includes(a));
  const rowExtra =
    rowTools.length || rowActions.length ? (
      <>
        {anchored(rowTools, (t) => t.place, 'start').map((t) => (
          <ToolHost key={t.id} tool={t} />
        ))}
        {rowActions.map((a) => (
          <Button key={a.label} size="sm" icon={a.icon} disabled={a.disabled} onClick={() => a.run()}>
            {a.label}
          </Button>
        ))}
        {anchored(rowTools, (t) => t.place, 'end').map((t) => (
          <ToolHost key={t.id} tool={t} />
        ))}
      </>
    ) : undefined;
  const [swipe, setSwipe] = useState(0);
  const onPhoneRef = useRef(onPhone);
  onPhoneRef.current = onPhone;
  const atHomeRef = useRef(atHome);
  atHomeRef.current = atHome;
  const upRef = useRef(up);
  upRef.current = up;
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    return edgeSwipe(el, {
      enabled: () => onPhoneRef.current && !atHomeRef.current,
      onProgress: setSwipe,
      onBack: () => upRef.current(),
    });
  }, []);

  return (
    <div className={cx('sp-imm', { 'sp-imm--over': !!props.app, 'sp-imm--phone': onPhone })} ref={rootRef}>
      <AppBar
        className="sp-imm__top"
        {...(props.titleBar ? { window: true } : {})}
        // A phone has no trail, so back (Escape too) is its way up; a desktop goes up by the trail or Escape.
        lead={
          !atHome && onPhone ? (
            <button type="button" className="sp-imm__back" aria-label="Back" data-tip="Back" data-tip-keys="esc" onClick={() => up()} data-nav="">
              <Ic name="chevron-left" lg />
            </button>
          ) : null
        }
        // The app's mark opens the app's own menu, on every screen: home, settings and the like.
        mark={
          <Menu items={appMenu} label="Crow menu" className="sp-imm__logo" align="start">
            <img src={BRAND.icon} alt="" />
          </Menu>
        }
        // The way here after the app's mark, down to the crumb above the title. Each slash cuts the path after what is
        // before it and goes there: the first one home, the last one to the crumb above the title.
        trail={!atHome && !onPhone ? <SlashTrail crumbs={crumbs} home={() => nav.home()} last={firstPage} /> : null}
        center={
          heading ? (
            <BarTitle
              key={barQuery?.key ?? 'page'}
              title={heading.title}
              sub={heading.sub && !identityInTrail ? heading.sub : undefined}
              query={barQuery}
              {...(!onPhone && pageSearch ? { search: pageSearch } : {})}
              {...(!onPhone && rowExtra ? { extra: rowExtra } : {})}
              switcher={titled?.siblings ? <SwitchMenu state={titled.siblings} noun={titled.noun ?? 'item'} className="sp-trail__switch sp-imm__switch" /> : null}
            />
          ) : null
        }
        end={
          <>
            {/* The page's own head (PageHead): its title and tools, before its actions. */}
            <span className="sp-imm__slot" ref={setHeadTitle} />
            {lineTools.map((t) => (
              <ToolHost key={t.id} tool={t} />
            ))}
            <span className="sp-imm__slot" ref={setHeadTools} />
            {!onPhone ? <BarActions items={endActions} label={`${heading?.title ?? 'Page'} actions`} /> : null}
            {/* A phone's bar has room for the title only: the actions go in a menu. */}
            {onPhone && barActions.length + (pageActs?.length ?? 0) > 0 ? (
              <div className="sp-imm__actions">
                <Menu items={[...(pageActs ?? []), ...barActions]} label={`${heading?.title ?? 'Page'} actions`} />
              </div>
            ) : null}
            {/* A phone has no keyboard for the palette, so its bar opens it; a desktop opens it with Ctrl K. */}
            {onPhone ? (
              <button type="button" className="sp-imm__icon" aria-label="Search" onClick={() => props.openPalette()} data-nav="">
                <Ic name="search" lg />
              </button>
            ) : null}
            {props.app ? (
              <button type="button" className="sp-btn sp-btn--primary sp-btn--sm" onClick={() => props.app!.back()}>
                Back to {props.app.name}
                <span className="sp-kbd sp-imm-kbd--on">Esc</span>
              </button>
            ) : null}
          </>
        }
      />

      <main
        className={cx('sp-imm__stage', { 'sp-imm__stage--fill': fillStage, 'sp-imm__stage--swiping': swipe > 0 })}
        ref={stageRef}
        style={swipe > 0 ? ({ '--imm-swipe': `${swipe}px` } as CSSProperties) : undefined}
      >
        {onPhone && !atHome ? (
          <HeadRow className="sp-imm__row" tools={rowTools} label="Page tools">
            {pageSearch ? <SearchField value={pageSearch.value} onChange={pageSearch.onChange} label={pageSearch.placeholder} placeholder={pageSearch.placeholder} /> : null}
          </HeadRow>
        ) : null}
        <PageHeadSlots slots={{ title: headTitle, tools: headTools, search: setPageSearch, place: setPageTools, ...(onPhone ? { actions: setPageActs } : {}) }}>
        <div key={stageKey} className="sp-imm__in" data-dir={direction}>
          {atHome ? (
            <ImmersiveHome
              ctx={ctx}
              onPhone={onPhone}
              query={query}
              setQuery={setQuery}
              recent={recent}
              openRecent={openRecent}
              omniRef={omniRef}
            />
          ) : railed ? (
            <ImmersiveLeveled level={level} rootRef={rootRef} />
          ) : (
            <ImmersivePage />
          )}
        </div>
        </PageHeadSlots>
        <Layers />
        <Dialog open={keysShown} onClose={() => setKeysShown(false)} title="Keys" size="sm">
          <div className="sp-imm-keys">
            {keyList.map((k) => (
              <Fragment key={k[0]}>
                <Kbd>{k[0]}</Kbd>
                <span>{k[1]}</span>
              </Fragment>
            ))}
          </div>
        </Dialog>
      </main>
      <Sheet open={drawer} onClose={() => setDrawer(false)} side="start" title={hub?.name ?? 'Crow'}>
        <div className="sp-imm-drawer">
          <NavLevel level={level} form="drawer" label="Navigation" onPick={() => setDrawer(false)} {...(nav.customising() ? { arrange: nav } : {})} />
        </div>
      </Sheet>
      <Sheet
        open={!!openPanel}
        onClose={() => nav.closePanel()}
        side={onPhone ? 'bottom' : 'end'}
        snapPoints={onPhone ? [0.6, 1] : undefined}
        title={openPanel?.label ?? ''}
      >
        {openPanel ? <Guarded key={openPanel.id} component={openPanel.render} props={{ target: nav.panelTarget() }} what={openPanel.label} /> : null}
      </Sheet>
    </div>
  );
}

/** The actions of what is shown, as icons at the end of the bar: the first (the primary one, when there is one), then a menu of the rest. */
function BarActions(p: { items: MenuItem[]; label: string }): ReactElement | null {
  if (!p.items.length) return null;
  // The one that keeps the icon: the primary one with the highest priority, then the lowest order.
  const rank = (a: MenuItem) => a.place?.priority ?? 0;
  const primaries = sortPlaced(p.items.filter((a) => a.primary && !a.danger), (a) => a.place).sort((a, b) => rank(b) - rank(a));
  const first = primaries[0] ?? p.items[0]!;
  const rest = p.items.filter((a) => a !== first);
  return (
    <span className="sp-imm__actions" data-part="actions">
      <IconButton icon={first.icon ?? 'plus'} label={first.label} size="sm" disabled={first.disabled} onClick={() => first.run()} />
      {rest.length ? <Menu items={rest} label={p.label} /> : null}
    </span>
  );
}

const noSubscribe = () => () => {};
const noVersion = () => 0;


/**
 * The bar's title: the name, its switcher and, for a collection or a page with a search, a search icon. The search
 * and filters are the title's second line while the icon has them open or any of them is set; the page's controls
 * that want width (`extra`) are on that line too, and keep it open.
 */
function BarTitle(p: { title: string; sub?: string; switcher: ReactNode; query?: CollectionState; search?: HeadSearch; extra?: ReactNode }): ReactElement {
  const s = p.query;
  useSyncExternalStore(s?.subscribe ?? noSubscribe, s?.version ?? noVersion, s?.version ?? noVersion);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const searchable = !!s || !!p.search;
  const set = s ? queryNarrowed(s) : !!p.search?.value;
  const searchOn = searchable && (open || set || !!p.extra);
  const shown = searchOn || !!p.extra;
  const focusSearch = () => queueMicrotask(() => boxRef.current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus());
  return (
    <div className="sp-imm__title">
      <div className="sp-imm__line">
        <h1 className="sp-imm__name" aria-live="polite">
          <b>{p.title}</b>
          {p.sub ? <span>{p.sub}</span> : null}
        </h1>
        <span className="sp-imm__line-end">
          {p.switcher}
          {searchable ? (
            <IconButton
              icon="search"
              size="sm"
              label={`Search ${p.title}`}
              variant={searchOn ? 'default' : 'ghost'}
              onClick={() => {
                if (!searchOn) {
                  setOpen(true);
                  focusSearch();
                } else if (set || p.extra) focusSearch();
                else setOpen(false);
              }}
            />
          ) : null}
        </span>
      </div>
      {shown ? (
        <div
          className="sp-imm__query"
          ref={boxRef}
          onKeyDown={(e) => {
            // Escape with nothing set folds the line away, and leaves the place as it is.
            if (e.key === 'Escape' && !set) {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
            }
          }}
        >
          {searchOn && s ? <CollectionQuery state={s} form="compact" /> : null}
          {searchOn && !s && p.search ? <SearchField value={p.search.value} onChange={p.search.onChange} label={p.search.placeholder} placeholder={p.search.placeholder} /> : null}
          {p.extra}
          {/* One way back to every item: the search, the filters, the folder, the grouping and the sort at once. */}
          {set ? (
            <button
              type="button"
              className="sp-btn sp-btn--ghost sp-btn--sm"
              onClick={() => {
                setOpen(true);
                if (s) s.setQuery({ text: '', folder: undefined, facets: {}, toggles: [], sort: undefined, group: undefined });
                else p.search?.onChange('');
              }}
            >
              Clear
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** A slash in the bar's trail: it goes to what is before it. The crumb itself is the keyboard's way there. */

// ---------- screens ----------

function ImmersiveHome(p: {
  ctx: HubContext;
  onPhone: boolean;
  query: string;
  setQuery: (q: string) => void;
  recent: Recent[];
  openRecent: (r: Recent) => void;
  omniRef: RefObject<HTMLInputElement | null>;
}): ReactElement {
  useNav(nav);
  useContributions(c);
  const hub = p.ctx.hub;
  const status = p.ctx.status;

  const results = useMemo<Result[]>(() => {
    const s = p.query.trim().toLowerCase();
    if (!s) return [];
    const has = (x?: string) => !!x && x.toLowerCase().includes(s);
    const out: Result[] = [];
    const walk = (slot: string, parent?: string) => {
      for (const n of nav.childrenOf(slot)) {
        if (n.kind === 'section') walk(n.id, parent);
        else if (n.kind === 'page' || n.kind === 'subject' || n.kind === 'collection') {
          if (has(n.label)) out.push({ group: 'Go to', label: n.label, sub: parent, icon: n.icon, run: () => nav.go(n.id) });
          if (n.kind === 'subject') walk(n.id, n.label);
          if (n.kind === 'collection') {
            const st = nav.collection(n.id);
            for (const it of st ? flatten(st.all()) : [])
              if ((it.ref || it.open) && (has(it.label) || has(it.meta))) out.push({ group: n.label, label: it.label, sub: it.meta, icon: it.icon ?? n.icon, run: () => st!.open(it) });
          }
        }
      }
    };
    walk('manage');
    walk('apps');
    // Places lead, so a name typed whole goes there with Enter, ahead of things that only mention it.
    const places = out.filter((r) => r.group === 'Go to');
    const things = out.filter((r) => r.group !== 'Go to');
    const cmds: Result[] = [];
    for (const cmd of c.commands.list())
      if (cmd.when?.() !== false && has(cmd.label)) cmds.push({ group: 'Commands', label: cmd.label, sub: cmd.shortcut, icon: cmd.icon ?? 'command', run: () => cmd.run() });
    return [...places, ...things, ...cmds].slice(0, 40);
  }, [p.query]);

  const resultGroups = useMemo(() => {
    const out: { name: string; items: { r: Result; i: number }[] }[] = [];
    results.forEach((r, i) => {
      const last = out[out.length - 1];
      if (last?.name === r.group) last.items.push({ r, i });
      else out.push({ name: r.group, items: [{ r, i }] });
    });
    return out;
  }, [results]);

  const runResult = (r: Result | undefined) => {
    if (!r) return;
    p.setQuery('');
    r.run();
  };

  const onOmniKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    if (p.query) p.setQuery('');
    else p.omniRef.current?.blur();
  };

  return (
    <div className="sp-imm-home">
      <div className="sp-imm-hero">
        <img className="sp-imm-hero__mark" src={BRAND.icon} alt="" />
        <h1>{hub?.name ?? 'Crow'}</h1>
        <p>
          <span className={dotClass(statusTone(status))} />
          {status}
          <span className="sp-faint">·</span>
          {p.ctx.transport}
          {hub?.principal ? (
            <>
              <span className="sp-faint">·</span>
              <span className="sp-imm-who" data-tip={hub.principal}>
                {hub.user?.name || hub.user?.avatar ? <Avatar name={hub.user?.name ?? hub.principal ?? ''} src={hub.user?.avatar} size="sm" decorative /> : null}
                {hub.user?.name ?? hub.principal}
              </span>
            </>
          ) : null}
        </p>
      </div>

      <Command className="sp-imm-omni" shouldFilter={false} loop label="Search">
        <label className="sp-imm-omni__box">
          <Ic name="search" />
          <Command.Input
            ref={p.omniRef}
            value={p.query}
            onValueChange={p.setQuery}
            placeholder="Go to or search"
            aria-label="Search"
            spellCheck={false}
            onKeyDown={onOmniKey}
          />
          {!p.onPhone ? <Kbd keys="mod+k" /> : null}
        </label>
        <Command.List className="sp-imm-omni__results" hidden={!p.query.trim()}>
          {resultGroups.map((g) => (
            <Command.Group key={g.name} className="sp-imm-omni__section" heading={<div className="sp-imm-omni__group">{g.name}</div>}>
              {g.items.map((x) => (
                <Command.Item key={x.i} className="sp-imm-omni__item" value={String(x.i)} onSelect={() => runResult(x.r)}>
                  <Ic name={x.r.icon} />
                  <span className="sp-imm-omni__label">{x.r.label}</span>
                  {x.r.sub ? <span className="sp-imm-omni__sub">{x.r.sub}</span> : null}
                </Command.Item>
              ))}
            </Command.Group>
          ))}
          <Command.Empty className="sp-imm-omni__none" data-empty="">
            Nothing matches “{p.query.trim()}”.
          </Command.Empty>
        </Command.List>
      </Command>

      {!p.query.trim() ? (
        <>
          {/* Home's board, then the root's places; Home's own page is this. */}
          <HomeBoard quiet />
          <NavLevel level={{ ...nav.rootLevel(), entries: withoutHome(nav.rootLevel().entries) }} form="home" label="Home" {...(nav.customising() ? { arrange: nav } : {})} />
          {p.recent.length > 0 ? (
            <section className="sp-imm-shelf">
              <h2>Recent</h2>
              <div className="sp-imm-chips">
                {p.recent.map((r) => (
                  <button key={r.key} type="button" className="sp-imm-chip" data-nav="" onClick={() => p.openRecent(r)}>
                    <Ic name={r.icon && ICONS[r.icon] ? r.icon : 'apps'} />
                    {r.label}
                  </button>
                ))}
              </div>
            </section>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/** What a top-level page or collection shows, with no level of its own: the content alone, in a column. */
function ImmersivePage(): ReactElement {
  useNav(nav);
  const onPhone = usePhone();
  const s = nav.shown();
  const fill = s.kind === 'page' && !!(s as { node: { fill?: boolean } }).node.fill;
  const tiles = s.kind === 'collection';
  return (
    <div className={cx('sp-imm-col', { 'sp-imm-col--wide': !tiles, 'sp-imm-col--fill': fill })}>
      {tiles ? (
        <ShownView shown={s} layout="immersive" collectionQuery={onPhone} />
      ) : (
        <div className="sp-imm-sheet">
          <div className="sp-imm-surface">
            <ShownView shown={s} layout="immersive" collectionQuery={onPhone} />
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * A subject or a thing with several pages: the level as a rail of icon tiles at the start edge, the page shown
 * filling the rest, and the page's own tools (a desktop's keys and clipboard) on a rail at the end edge, which shows
 * only when a page puts some there.
 */
function ImmersiveLeveled(p: { level: Level; rootRef: RefObject<HTMLDivElement | null> }): ReactElement {
  useNav(nav);
  const onPhone = usePhone();
  const endRailRef = useRef<HTMLDivElement | null>(null);
  const railBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = endRailRef.current;
    if (!el) return;
    root.railEnd.set(el);
    return () => {
      if (root.railEnd.peek() === el) root.railEnd.set(undefined);
    };
  }, []);

  // Keys start on the page shown, so the arrows move along the rail.
  useEffect(() => {
    const rootEl = p.rootRef.current;
    if (!rootEl || !rootEl.contains(document.activeElement) || document.activeElement === document.body) {
      railBoxRef.current?.querySelector<HTMLElement>('[aria-current="true"]')?.focus({ preventScroll: true });
    }
  }, [p.rootRef]);

  const s = nav.shown();
  const fill = s.kind === 'page' && !!(s as { node: { fill?: boolean } }).node.fill;
  return (
    <div className="sp-imm-thing">
      <div className="sp-imm-rail-box" ref={railBoxRef}>
        <NavLevel level={p.level} form="rail" label="Pages" {...(nav.customising() ? { arrange: nav } : {})} />
      </div>
      <section className="sp-imm-view">
        <div className={cx('sp-imm-view__col', { 'sp-imm-view__col--fill': fill })}>
          <div className="sp-imm-view__body sp-imm-surface">
            <ShownView shown={s} layout="immersive" collectionQuery={onPhone} />
          </div>
        </div>
      </section>
      <div className="sp-imm-rail sp-imm-rail--end" aria-label="Page tools" role="toolbar" aria-orientation="vertical" ref={endRailRef} />
    </div>
  );
}
