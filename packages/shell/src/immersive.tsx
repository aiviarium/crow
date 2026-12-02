/// <reference lib="dom" />
// The immersive renderer: Crow's default look, a quiet full-screen home layer in the manner of a TV's. One stage
// shows one thing at a time and depth replaces navigation: home, then a subject or a thing with its pages on a rail at
// the start edge. One bar over it: back and the way here at the start, the title in the middle, the actions of what is
// shown at the end. It draws the same navigation tree as the console (docs/ui.md section 5) through the same parts;
// Ctrl+B swaps between the two.

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactElement, type RefObject } from 'react';
import { Command } from 'cmdk';
import { BRAND, ICONS, cx } from '@crow/kit/common.js';
import { useCell, type Cell } from '@crow/kit/cell.js';
import { Guarded, Layers, ShownView } from '@crow/kit/area.js';
import { bindNavKeys, keyTaken, keyTarget, type Level, type Segment, type Tone } from '@crow/kit/nav.js';
import { CollectionQuery, NavLevel, SwitchMenu } from '@crow/kit/nav-parts.js';
import { flatten, folderOf, type QueryShape } from '@crow/kit/collection.js';
import { root, useContributions, useNav } from '@crow/kit/root.js';
import { phone, usePhone } from '@crow/kit/phone.js';
import { Avatar, Kbd } from '@crow/kit/primitives.js';
import { Dialog, Icon, IconButton, Menu } from '@crow/kit/kit.js';
import { Sheet } from '@crow/kit/overlays.js';
import { appearance } from '@crow/kit/appearance.js';
import type { CollectionState, MenuItem } from '@crow/kit/nav.js';
import { bindContextMenus } from '@crow/kit/menus.js';
import { CommandPalette } from '@crow/kit/shell.js';
import { edgeSwipe } from '@crow/kit/gestures.js';
import { paletteActions, paletteSearch, paletteViews, type PaletteHooks } from './palette-sources.js';
import type { HubContext } from './hub-ui.js';

export type { HubScreen } from './hub-nodes.js';

const nav = root.nav;
const c = root.contributions;

export interface ImmersiveOptions {
  ctx: HubContext;
  /** Ctrl+B and the Console button. */
  onConsole: () => void;
  /** Set when the immersive layer is shown over an app (tab-out): a way back to it. */
  app?: { name: string; back: () => void };
}

/** A location visited, for the Recent shelf at home. */
interface Recent {
  key: string;
  label: string;
  icon?: string;
  stack: Segment[];
}

const RECENT_KEY = 'sparrow.ui.recent.v2';
const loadRecent = (): Recent[] => {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(v) ? v.filter((r) => r && typeof r.key === 'string' && Array.isArray(r.stack)).slice(0, 8) : [];
  } catch {
    return [];
  }
};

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

export function Immersive(props: ImmersiveOptions & { tick: Cell<number> }): ReactElement {
  useCell(props.tick);
  useNav(nav);
  useContributions(c);
  const onPhone = usePhone();
  const ctx = props.ctx;

  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState<Recent[]>(loadRecent);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const omniRef = useRef<HTMLInputElement | null>(null);
  const stageRef = useRef<HTMLElement | null>(null);

  const stack = nav.location().stack;
  const atHome = stack.length === 0;
  const level = nav.level();
  /** Inside a subject or a thing with several pages: its pages are a rail at the start edge. */
  const railed = level.depth >= 0;

  // Every location reached goes on the Recent shelf, by its path (not its page or query).
  const stackKey = stack.length ? stack.map((x) => `${x.node}|${x.ref ? `${x.ref.kind}:${x.ref.id}` : ''}`).join('/') : '';
  useEffect(() => {
    if (!stackKey) return;
    const st = nav.location().stack;
    if (!st.length) return;
    const i = st.length - 1;
    const r: Recent = { key: stackKey, label: nav.labelAt(st, i), icon: nav.iconAt(st, i), stack: st.map(({ q: _q, ...x }) => x) };
    setRecent((prev) => {
      const next = [r, ...prev.filter((x) => x.key !== stackKey)].slice(0, 8);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, [stackKey]);

  const openRecent = (r: Recent) => {
    if (!nav.node(r.stack[0]?.node ?? '')) {
      root.overlays.toast({ title: `${r.label} is not available on this hub` });
      return;
    }
    nav.restore({ stack: r.stack });
  };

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
  const [palette, setPalette] = useState(false);
  const [drawer, setDrawer] = useState(false);

  const focusOmni = useCallback(() => {
    // A phone searches in a screen of its own; the omnibar is for a keyboard.
    if (phone() || nav.location().stack.length > 0) {
      setPalette(true);
      return;
    }
    queueMicrotask(() => omniRef.current?.focus());
  }, []);

  // Items' actions open where they were right-clicked or long-pressed, or with the menu key or Shift F10 on them.
  useEffect(() => bindContextMenus(), []);
  // History and pages (docs/ui.md 5.10), as in the console.
  useEffect(() => bindNavKeys(nav), []);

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
    if (mod && e.shiftKey && !e.altKey && k === 'p') {
      e.preventDefault();
      setPalette(true);
      return;
    }
    if (mod && !e.shiftKey && !inText && k === 'b') {
      e.preventDefault();
      props.onConsole();
      return;
    }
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
    ...(onPhone ? [] : [{ label: 'Console', icon: 'sidebar', run: () => props.onConsole() }, { label: 'Keys', icon: 'keyboard', run: () => setKeysShown(true) }]),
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
    out.push(['Ctrl B', 'Console']);
    if (props.app) out.push(['Ctrl .', `Back to ${props.app.name}`]);
    out.push(['?', 'These keys']);
    return out;
  }, [railed, props.app]);

  // A new level or, at the root, a new page is a new screen; another page of the same level changes only the content.
  const stageKey = atHome ? 'home' : railed ? `level:${level.key}` : `shown:${nav.shown().key}`;

  const hub = ctx.hub;
  const status = ctx.status;

  const hooks: PaletteHooks = useMemo(
    () => ({
      ctx,
      get swap() {
        return phone() ? undefined : { label: 'Console', icon: 'sidebar', run: () => props.onConsole() };
      },
    }),
    [ctx, props.onConsole],
  );
  const paletteSearchFn = useMemo(() => paletteSearch(hooks), [hooks]);

  // A panel opens as a sheet: from the bottom on a phone, at the end elsewhere (docs/ui.md 5.9).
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
      <div className="sp-imm__glow" aria-hidden="true" />
      <header className="sp-imm__top">
        <div className="sp-imm__corner">
          {/* A phone has no trail, so back (Escape too) is its way up; a desktop goes up by the trail or Escape. */}
          {!atHome && onPhone ? (
            <button type="button" className="sp-imm__back" aria-label="Back" title="Back (Esc)" onClick={() => up()} data-nav="">
              <Ic name="chevron-left" lg />
            </button>
          ) : null}
          {/* The app's mark opens the app's own menu, on every screen: home, settings and the like. */}
          <Menu items={appMenu} label="Crow menu" className="sp-imm__logo" align="start">
            <img src={BRAND.icon} alt="" />
          </Menu>
          {!atHome && !onPhone ? (
            // The way here after the app's mark, down to the crumb above the title. Each slash cuts the path after
            // what is before it and goes there: the first one home, the last one to the crumb above the title.
            <nav className="sp-trail sp-imm__crumbs" aria-label="Location">
              <Slash to="Home" go={() => nav.home()} />
              <ol className="sp-trail__list">
                {crumbs.map((cr) => (
                  <li key={cr.depth} className="sp-trail__crumb">
                    {cr.go ? (
                      <button type="button" className="sp-trail__link" onClick={() => cr.go!()} data-nav="">
                        {cr.icon ? <Icon name={cr.icon} size="sm" /> : null}
                        <span className="sp-trail__label">{cr.label}</span>
                      </button>
                    ) : (
                      <span className="sp-trail__here">
                        {cr.icon ? <Icon name={cr.icon} size="sm" /> : null}
                        <span className="sp-trail__label">{cr.label}</span>
                      </span>
                    )}
                    {cr.siblings ? <SwitchMenu state={cr.siblings} noun={cr.noun ?? 'item'} className="sp-trail__switch" /> : null}
                    <Slash to={cr.label} go={cr.go ?? (cr.current ? firstPage : undefined)} />
                  </li>
                ))}
              </ol>
            </nav>
          ) : null}
        </div>
        {heading ? (
          <BarTitle
            key={barQuery?.key ?? 'page'}
            title={heading.title}
            sub={heading.sub && !identityInTrail ? heading.sub : undefined}
            query={barQuery}
            switcher={titled?.siblings ? <SwitchMenu state={titled.siblings} noun={titled.noun ?? 'item'} className="sp-trail__switch sp-imm__switch" /> : null}
          />
        ) : null}
        <div className="sp-imm__corner sp-imm__corner--end">
          {!onPhone ? <BarActions items={barActions} label={`${heading?.title ?? 'Page'} actions`} /> : null}
          {/* A phone's bar has room for the title only: the actions go in a menu. */}
          {onPhone && barActions.length > 0 ? (
            <div className="sp-imm__actions">
              <Menu items={barActions} label={`${heading?.title ?? 'Page'} actions`} />
            </div>
          ) : null}
          {/* A phone has no keyboard for the palette, so its bar opens it; a desktop opens it with Ctrl K. */}
          {onPhone ? (
            <button type="button" className="sp-imm__icon" aria-label="Search" onClick={() => setPalette(true)} data-nav="">
              <Ic name="search" lg />
            </button>
          ) : null}
          {atHome && !onPhone ? (
            <button type="button" className="sp-btn sp-btn--ghost sp-btn--sm" onClick={() => props.onConsole()} title="Console (Ctrl B)">
              <Ic name="sidebar" />
              Console
            </button>
          ) : null}
          {props.app ? (
            <button type="button" className="sp-btn sp-btn--primary sp-btn--sm" onClick={() => props.app!.back()}>
              Back to {props.app.name}
              <span className="sp-kbd sp-imm-kbd--on">Esc</span>
            </button>
          ) : null}
        </div>
      </header>

      <main
        className={cx('sp-imm__stage', { 'sp-imm__stage--fill': railed, 'sp-imm__stage--swiping': swipe > 0 })}
        ref={stageRef}
        style={swipe > 0 ? ({ '--imm-swipe': `${swipe}px` } as CSSProperties) : undefined}
      >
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
      <CommandPalette
        open={palette}
        onClose={() => setPalette(false)}
        search={paletteSearchFn}
        actions={paletteActions(hooks)}
        views={paletteViews()}
        placeholder="Go to or search"
        label="Search"
      />
      <Sheet open={drawer} onClose={() => setDrawer(false)} side="start" title={hub?.name ?? 'Crow'}>
        <div className="sp-imm-drawer">
          <NavLevel level={level} form="drawer" label="Navigation" onPick={() => setDrawer(false)} />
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
  const first = p.items.find((a) => a.primary) ?? p.items[0]!;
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

/** Whether anything narrows or orders the items: a search, a filter, a folder other than the first, a grouping or a sort. */
function querySet(state: CollectionState): boolean {
  const q = state.query();
  return (
    !!q.text?.trim() ||
    Object.values(q.facets ?? {}).some((v) => v.length > 0) ||
    (q.toggles?.length ?? 0) > 0 ||
    !!q.group ||
    q.sort !== undefined ||
    (q.folder !== undefined && q.folder !== folderOf(state.node() as QueryShape, {})?.id)
  );
}

/**
 * The bar's title: the name, its switcher and, for a collection, a search icon. The collection's search and filters
 * are the title's second line while the icon has them open or any of them is set.
 */
function BarTitle(p: { title: string; sub?: string; switcher: ReactNode; query?: CollectionState }): ReactElement {
  const s = p.query;
  useSyncExternalStore(s?.subscribe ?? noSubscribe, s?.version ?? noVersion, s?.version ?? noVersion);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const set = !!s && querySet(s);
  const shown = !!s && (open || set);
  const focusSearch = () => queueMicrotask(() => boxRef.current?.querySelector<HTMLInputElement>('input')?.focus());
  return (
    <div className="sp-imm__title">
      <div className="sp-imm__line">
        <h1 className="sp-imm__name" aria-live="polite">
          <b>{p.title}</b>
          {p.sub ? <span>{p.sub}</span> : null}
        </h1>
        {p.switcher}
        {s ? (
          <IconButton
            icon="search"
            size="sm"
            label={`Search ${p.title}`}
            variant={shown ? 'default' : 'ghost'}
            onClick={() => {
              if (!shown) {
                setOpen(true);
                focusSearch();
              } else if (set) focusSearch();
              else setOpen(false);
            }}
          />
        ) : null}
      </div>
      {s && shown ? (
        <div
          className="sp-imm__query"
          ref={boxRef}
          onKeyDown={(e) => {
            // Escape with nothing set folds the line away, and leaves the place as it is.
            if (e.key === 'Escape' && !querySet(s)) {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
            }
          }}
        >
          <CollectionQuery state={s} form="compact" />
          {/* One way back to every item: the search, the filters, the folder, the grouping and the sort at once. */}
          {set ? (
            <button
              type="button"
              className="sp-btn sp-btn--ghost sp-btn--sm"
              onClick={() => {
                setOpen(true);
                s.setQuery({ text: '', folder: undefined, facets: {}, toggles: [], sort: undefined, group: undefined });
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
function Slash(p: { to: string; go?: () => void }): ReactElement {
  if (!p.go)
    return (
      <span className="sp-imm__slash" aria-hidden="true">
        /
      </span>
    );
  const go = p.go;
  return (
    <button type="button" className="sp-imm__slash" tabIndex={-1} aria-label={`Go to ${p.to}`} title={p.to} onClick={() => go()} data-nav="">
      /
    </button>
  );
}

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
    for (const cmd of c.commands.list())
      if (cmd.when?.() !== false && has(cmd.label)) out.push({ group: 'Commands', label: cmd.label, sub: cmd.shortcut, icon: cmd.icon ?? 'command', run: () => cmd.run() });
    return out.slice(0, 40);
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
              <span className="sp-imm-who" title={hub.principal}>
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
          <NavLevel level={nav.rootLevel()} form="home" label="Home" />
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
        <ShownView shown={s} collectionForm="tiles" collectionQuery={onPhone} />
      ) : (
        <div className="sp-imm-sheet">
          <div className="sp-imm-surface">
            <ShownView shown={s} collectionForm="tiles" collectionQuery={onPhone} />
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
        <NavLevel level={p.level} form="rail" label="Pages" />
      </div>
      <section className="sp-imm-view">
        <div className={cx('sp-imm-view__col', { 'sp-imm-view__col--fill': fill })}>
          <div className="sp-imm-view__body sp-imm-surface">
            <ShownView shown={s} collectionForm="tiles" collectionQuery={onPhone} />
          </div>
        </div>
      </section>
      <div className="sp-imm-rail sp-imm-rail--end" aria-label="Page tools" role="toolbar" aria-orientation="vertical" ref={endRailRef} />
    </div>
  );
}
