/// <reference lib="dom" />
// The immersive renderer: Crow's default look, a quiet full-screen home layer in the manner of a TV's. One stage
// shows one thing at a time and depth replaces navigation: home, then a subject or a thing with its pages on a rail at
// the start edge. One bar over it: back and the way here at the start, the title in the middle, the actions of what is
// shown at the end. It draws the same navigation tree as the console (docs/ui.md section 5) through the same parts;
// Ctrl+B swaps between the two.

import { For, Show, createEffect, createMemo, createSignal, onCleanup, onSettled, untrack } from 'solid-js';
import { type JSX } from '@solidjs/web';
import { BRAND, ICONS } from '@crow/kit/common.js';
import { Guarded, Layers, ShownView } from '@crow/kit/area.js';
import { bindNavKeys, keyTaken, keyTarget, type Segment, type Tone } from '@crow/kit/nav.js';
import { NavLevel } from '@crow/kit/nav-parts.js';
import { flatten } from '@crow/kit/collection.js';
import { root } from '@crow/kit/root.js';
import { phone } from '@crow/kit/phone.js';
import { Avatar, Kbd } from '@crow/kit/primitives.js';
import { Actions, Dialog, Menu } from '@crow/kit/kit.js';
import { Sheet } from '@crow/kit/overlays.js';
import { bindContextMenus } from '@crow/kit/menus.js';
import { CommandPalette } from '@crow/kit/shell.js';
import { paletteActions, paletteSearch, paletteViews, type PaletteHooks } from './palette-sources.js';
import { Command, CommandEmpty, CommandGroup, CommandGroupLabel, CommandInput, CommandItem, CommandList } from '@ui-sdk/solid/command';
import { edgeSwipe } from '@crow/kit/gestures.js';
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

export interface ImmersiveHandle {
  /** The context changed: the status redraws. */
  refresh(data: boolean): void;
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

function Ic(props: { name?: string; lg?: boolean }): JSX.Element {
  return (
    <svg
      class={['sp-icon', { 'sp-imm-icon--lg': props.lg }]}
      viewBox="0 0 24 24"
      aria-hidden="true"
      innerHTML={ICONS[props.name ?? ''] ?? ICONS.circle ?? '<circle cx="12" cy="12" r="9"/>'}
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
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  let best: HTMLElement | undefined;
  let bestScore = Infinity;
  for (const e of items) {
    if (e === cur) continue;
    const b = e.getBoundingClientRect();
    const dx = b.left + b.width / 2 - cx;
    const dy = b.top + b.height / 2 - cy;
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

export function Immersive(props: ImmersiveOptions & { handle: (h: ImmersiveHandle) => void }): JSX.Element {
  const ctx = props.ctx;
  const [tick, setTick] = createSignal(0);
  const live = () => (tick(), ctx);
  props.handle({ refresh: () => setTick((n) => n + 1) });

  const [query, setQuery] = createSignal('');
  const [recent, setRecent] = createSignal<Recent[]>(loadRecent());
  let rootEl!: HTMLDivElement;
  let omni: HTMLInputElement | undefined;

  const stack = () => nav.location().stack;
  const atHome = () => stack().length === 0;
  const level = createMemo(() => nav.level());
  /** Inside a subject or a thing with several pages: its pages are a rail at the start edge. */
  const railed = () => level().depth >= 0;

  // Every location reached goes on the Recent shelf, by its path (not its page or query).
  createEffect(
    () => {
      const st = stack();
      return st.length ? st.map((x) => `${x.node}|${x.ref ? `${x.ref.kind}:${x.ref.id}` : ''}`).join('/') : '';
    },
    (key) => {
      if (!key) return;
      const st = untrack(stack);
      const i = st.length - 1;
      const r: Recent = { key, label: nav.labelAt(st, i), icon: nav.iconAt(st, i), stack: st.map(({ q: _q, ...x }) => x) };
      const next = [r, ...untrack(recent).filter((x) => x.key !== key)].slice(0, 8);
      setRecent(next);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {}
    },
  );
  const openRecent = (r: Recent) => {
    if (!nav.node(r.stack[0]?.node ?? '')) {
      root.overlays.toast({ title: `${r.label} is not available on this hub` });
      return;
    }
    nav.restore({ stack: r.stack });
  };

  /** One step up the depth: the search first, then the location, then the app the layer is over. */
  const up = (): boolean => {
    if (query()) {
      setQuery('');
      return true;
    }
    if (!atHome()) {
      nav.up();
      return true;
    }
    if (props.app) {
      props.app.back();
      return true;
    }
    return false;
  };

  // ---------- omnibar ----------

  const results = createMemo<Result[]>(() => {
    const s = query().trim().toLowerCase();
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
  });
  const runResult = (r: Result | undefined) => {
    if (!r) return;
    setQuery('');
    r.run();
  };
  // Results grouped in the order they were found; each one's value is its index in results().
  const resultGroups = createMemo(() => {
    const out: { name: string; items: { r: Result; i: number }[] }[] = [];
    results().forEach((r, i) => {
      const last = out[out.length - 1];
      if (last?.name === r.group) last.items.push({ r, i });
      else out.push({ name: r.group, items: [{ r, i }] });
    });
    return out;
  });
  const onOmniKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    if (query()) setQuery('');
    else omni?.blur();
  };
  const focusOmni = () => {
    // A phone searches in a screen of its own; the omnibar is for a keyboard.
    if (phone() || !atHome()) {
      setPalette(true);
      return;
    }
    queueMicrotask(() => omni?.focus());
  };

  // Items' actions open where they were right-clicked or long-pressed, or with the menu key or Shift F10 on them.
  onCleanup(bindContextMenus());

  // ---------- keys ----------

  const [keysShown, setKeysShown] = createSignal(false);
  const [palette, setPalette] = createSignal(false);
  const [drawer, setDrawer] = createSignal(false);

  const onKey = (e: KeyboardEvent) => {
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
    if (keysShown()) {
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
    if (railed() && /^[1-9]$/.test(e.key)) {
      if (nav.putPage(Number(e.key))) e.preventDefault();
      return;
    }
    if (atHome() && e.key.length === 1 && /\S/.test(e.key)) {
      // Typing on home starts a search.
      omni?.focus();
    }
  };
  window.addEventListener('keydown', onKey);
  onCleanup(() => window.removeEventListener('keydown', onKey));
  // History and pages (docs/ui.md 5.10), as in the console.
  onCleanup(bindNavKeys(nav));
  // Marks the area that scrolls for a moment, so its scrollbar shows only then.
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
  onCleanup(() => {
    document.removeEventListener('scroll', onScroll, true);
    for (const t of scrolling.values()) clearTimeout(t);
  });
  onSettled(() => {
    if (props.app) omni?.focus();
  });

  // ---------- chrome ----------

  /** The way here, at the start of the bar: every crumb above the one shown, which the title names. */
  const crumbs = createMemo(() => nav.trail().slice(0, -1));
  const heading = () => (atHome() ? undefined : nav.here());
  const barActions = createMemo(() => (atHome() ? [] : nav.actions()));

  const keyList = createMemo(() => {
    const out: string[][] = [
      ['Ctrl K', 'Search'],
      ['Arrows', 'Move'],
      ['Enter', 'Open'],
      ['Esc', 'Up'],
      ['Menu', 'Actions (or right-click)'],
    ];
    if (railed()) out.push(['1–9', 'A page']);
    out.push(['Ctrl B', 'Console']);
    if (props.app) out.push(['Ctrl .', `Back to ${props.app.name}`]);
    out.push(['?', 'These keys']);
    return out;
  });

  // A new level or, at the root, a new page is a new screen; another page of the same level changes only the content.
  const stageKey = createMemo(() => (atHome() ? 'home' : railed() ? `level:${level().key}` : `shown:${nav.shown().key}`));

  const hub = () => live().hub;
  const status = () => live().status;
  const onPhone = () => phone();

  const hooks: PaletteHooks = {
    ctx,
    get swap() {
      return phone() ? undefined : { label: 'Console', icon: 'sidebar', run: () => props.onConsole() };
    },
  };
  const paletteSearchFn = paletteSearch(hooks);

  // A panel opens as a sheet: from the bottom on a phone, at the end elsewhere (docs/ui.md 5.9).
  const openPanel = createMemo(() => {
    const id = nav.panel();
    return id ? c.panels.get(id) : undefined;
  });

  // Going deeper pushes the new screen in from the side, and going up pops it back.
  let lastDepth = 0;
  const direction = createMemo(() => {
    const d = stack().length;
    const out = d > lastDepth ? 'push' : d < lastDepth ? 'pop' : 'none';
    lastDepth = d;
    return out;
  });
  let stageEl!: HTMLElement;
  const [swipe, setSwipe] = createSignal(0);
  onSettled(() =>
    edgeSwipe(stageEl, {
      enabled: () => onPhone() && !atHome(),
      onProgress: setSwipe,
      onBack: () => up(),
    }),
  );

  return (
    <div class={['sp-imm', { 'sp-imm--over': !!props.app, 'sp-imm--phone': onPhone() }]} ref={rootEl}>
      <div class="sp-imm__glow" aria-hidden="true" />
      <header class="sp-imm__top">
        <div class="sp-imm__corner">
          {/* One way out: back (Escape too) anywhere but home; a phone has its menu at home. */}
          <Show
            when={!atHome()}
            fallback={
              <Show when={onPhone()}>
                <button type="button" class="sp-imm__icon" aria-label="Menu" aria-expanded={drawer() ? 'true' : 'false'} onClick={() => setDrawer(true)} data-nav>
                  <Ic name="menu" lg />
                </button>
              </Show>
            }
          >
            <button type="button" class="sp-imm__back" aria-label="Back" title="Back (Esc)" onClick={() => up()} data-nav>
              <Ic name="chevron-left" lg />
            </button>
          </Show>
          <Show when={atHome()}>
            <span class="sp-imm__logo">
              <img src={BRAND.icon} alt="Crow" />
            </span>
          </Show>
          <Show when={crumbs().length && !onPhone()}>
            <nav class="sp-imm__crumbs" aria-label="Location">
              <For each={crumbs()}>
                {(cr, i) => (
                  <>
                    <Show when={i() > 0}>
                      <Ic name="chevron-right" />
                    </Show>
                    <Show when={cr.go} fallback={<span>{cr.label}</span>}>
                      <button type="button" onClick={() => cr.go!()} data-nav>
                        {cr.label}
                      </button>
                    </Show>
                  </>
                )}
              </For>
            </nav>
          </Show>
        </div>
        <Show when={heading()}>
          {(t) => (
            <h1 class="sp-imm__title" aria-live="polite">
              <span class="sp-imm__name">
                <b>{t().title}</b>
                <Show when={t().sub}>
                  <span>{t().sub}</span>
                </Show>
              </span>
            </h1>
          )}
        </Show>
        <div class="sp-imm__corner sp-imm__corner--end">
          <Show when={barActions().length}>
            <div class="sp-imm__actions">
              {/* A phone's bar has room for the title only: the actions go in a menu. */}
              <Show when={onPhone()} fallback={<Actions items={barActions()} label={`${heading()?.title ?? 'Page'} actions`} />}>
                <Menu items={barActions()} label={`${heading()?.title ?? 'Page'} actions`} />
              </Show>
            </div>
          </Show>
          <Show when={onPhone() || !atHome()}>
            <button type="button" class="sp-imm__icon" aria-label="Search" onClick={() => setPalette(true)} data-nav>
              <Ic name="search" lg />
            </button>
          </Show>
          <Show when={atHome() && !onPhone()}>
            <button type="button" class="sp-btn sp-btn--ghost sp-btn--sm" onClick={() => props.onConsole()} title="Console (Ctrl B)">
              <Ic name="sidebar" />
              Console
            </button>
          </Show>
          <Show when={props.app}>
            {(app) => (
              <button type="button" class="sp-btn sp-btn--primary sp-btn--sm" onClick={() => app().back()}>
                Back to {app().name}
                <span class="sp-kbd sp-imm-kbd--on">Esc</span>
              </button>
            )}
          </Show>
        </div>
      </header>

      <main
        class={['sp-imm__stage', { 'sp-imm__stage--fill': railed(), 'sp-imm__stage--swiping': swipe() > 0 }]}
        ref={stageEl}
        style={swipe() > 0 ? { '--imm-swipe': `${swipe()}px` } : undefined}
      >
        <Show when={stageKey()} keyed>
          {(_key) => (
            // Each screen starts at the top, as a new page does.
            <div class="sp-imm__in" data-dir={untrack(direction)} ref={(el) => queueMicrotask(() => el.parentElement?.scrollTo(0, 0))}>
              <Show when={atHome()} fallback={<Show when={railed()} fallback={<Page />}><Leveled /></Show>}>
                <Home />
              </Show>
            </div>
          )}
        </Show>
        <Layers />
        <Dialog open={keysShown()} onClose={() => setKeysShown(false)} title="Keys" size="sm">
          <div class="sp-imm-keys">
            <For each={keyList()}>
              {(k) => (
                <>
                  <Kbd>{k[0]}</Kbd>
                  <span>{k[1]}</span>
                </>
              )}
            </For>
          </div>
        </Dialog>
      </main>
      <CommandPalette
        open={palette()}
        onClose={() => setPalette(false)}
        search={paletteSearchFn}
        actions={paletteActions(hooks)}
        views={paletteViews()}
        placeholder="Go to or search"
        label="Search"
      />
      <Sheet open={drawer()} onClose={() => setDrawer(false)} side="start" title={hub()?.name ?? 'Crow'}>
        <div class="sp-imm-drawer">
          <NavLevel level={level()} form="drawer" label="Navigation" onPick={() => setDrawer(false)} />
        </div>
      </Sheet>
      <Sheet
        open={!!openPanel()}
        onClose={() => nav.closePanel()}
        side={onPhone() ? 'bottom' : 'end'}
        snapPoints={onPhone() ? [0.6, 1] : undefined}
        title={openPanel()?.label ?? ''}
      >
        <Show when={openPanel()} keyed>
          {(pn) => <Guarded component={pn.render} props={{ target: nav.panelTarget() }} what={pn.label} />}
        </Show>
      </Sheet>
    </div>
  );

  // ---------- screens ----------

  function Home(): JSX.Element {
    return (
      <div class="sp-imm-home">
        <div class="sp-imm-hero">
          <img class="sp-imm-hero__mark" src={BRAND.icon} alt="" />
          <h1>{hub()?.name ?? 'Crow'}</h1>
          <p>
            <span class={dotClass(statusTone(status()))} />
            {status()}
            <span class="sp-faint">·</span>
            {live().transport}
            <Show when={hub()?.principal}>
              <span class="sp-faint">·</span>
              <span class="sp-imm-who" title={hub()!.principal}>
                <Show when={hub()?.user?.name || hub()?.user?.avatar}>
                  <Avatar name={hub()?.user?.name ?? hub()?.principal ?? ''} src={hub()?.user?.avatar} size="sm" decorative />
                </Show>
                {hub()?.user?.name ?? hub()!.principal}
              </span>
            </Show>
          </p>
        </div>

        <Command class="sp-imm-omni" query={query()} onQueryChange={(q: string) => setQuery(q)} filter={false} autoHighlight onAction={(v: string) => runResult(results()[Number(v)])}>
          <label class="sp-imm-omni__box">
            <Ic name="search" />
            <CommandInput ref={(el: HTMLInputElement) => (omni = el)} placeholder="Go to or search" aria-label="Search" spellcheck={false} onKeyDown={onOmniKey} />
            <Show when={!onPhone()}>
              <Kbd keys="mod+k" />
            </Show>
          </label>
          <CommandList class="sp-imm-omni__results" hidden={!query().trim()}>
            <For each={resultGroups()}>
              {(g) => (
                <CommandGroup class="sp-imm-omni__section">
                  <CommandGroupLabel class="sp-imm-omni__group">{g.name}</CommandGroupLabel>
                  <For each={g.items}>
                    {(x) => (
                      <CommandItem class="sp-imm-omni__item" value={String(x.i)} label={x.r.label}>
                        <Ic name={x.r.icon} />
                        <span class="sp-imm-omni__label">{x.r.label}</span>
                        <Show when={x.r.sub}>
                          <span class="sp-imm-omni__sub">{x.r.sub}</span>
                        </Show>
                      </CommandItem>
                    )}
                  </For>
                </CommandGroup>
              )}
            </For>
            <CommandEmpty class="sp-imm-omni__none">Nothing matches “{query().trim()}”.</CommandEmpty>
          </CommandList>
        </Command>

        <Show when={!query().trim()}>
          <NavLevel level={nav.rootLevel()} form="home" label="Home" />
          <Show when={recent().length}>
            <section class="sp-imm-shelf">
              <h2>Recent</h2>
              <div class="sp-imm-chips">
                <For each={recent()}>
                  {(r) => (
                    <button type="button" class="sp-imm-chip" data-nav onClick={() => openRecent(r)}>
                      <Ic name={r.icon && ICONS[r.icon] ? r.icon : 'apps'} />
                      {r.label}
                    </button>
                  )}
                </For>
              </div>
            </section>
          </Show>
        </Show>
      </div>
    );
  }

  /** What a top-level page or collection shows, with no level of its own: the content alone, in a column. */
  function Page(): JSX.Element {
    const s = () => nav.shown();
    const fill = () => s().kind === 'page' && !!(s() as { node: { fill?: boolean } }).node.fill;
    const tiles = () => s().kind === 'collection';
    return (
      <div class={['sp-imm-col', { 'sp-imm-col--wide': !tiles(), 'sp-imm-col--fill': fill() }]}>
        <Show when={tiles()} fallback={<div class="sp-imm-sheet"><div class="sp-imm-surface"><ShownView shown={s()} collectionForm="tiles" /></div></div>}>
          <ShownView shown={s()} collectionForm="tiles" />
        </Show>
      </div>
    );
  }

  /**
   * A subject or a thing with several pages: the level as a rail of icon tiles at the start edge, the page shown
   * filling the rest, and the page's own tools (a desktop's keys and clipboard) on a rail at the end edge, which shows
   * only when a page puts some there.
   */
  function Leveled(): JSX.Element {
    let endRail: HTMLDivElement | undefined;
    let railBox: HTMLDivElement | undefined;
    onCleanup(() => {
      if (endRail && root.railEnd.peek() === endRail) root.railEnd.set(undefined);
    });
    // Keys start on the page shown, so the arrows move along the rail.
    onSettled(() => {
      if (!rootEl.contains(document.activeElement) || document.activeElement === document.body)
        railBox?.querySelector<HTMLElement>('[aria-current="true"]')?.focus({ preventScroll: true });
    });
    const s = () => nav.shown();
    const fill = () => s().kind === 'page' && !!(s() as { node: { fill?: boolean } }).node.fill;
    return (
      <div class="sp-imm-thing">
        <div class="sp-imm-rail-box" ref={(el) => (railBox = el)}>
          <NavLevel level={level()} form="rail" label="Pages" />
        </div>
        <section class="sp-imm-view">
          <div class={['sp-imm-view__col', { 'sp-imm-view__col--fill': fill() }]}>
            <div class="sp-imm-view__body sp-imm-surface">
              <ShownView shown={s()} collectionForm="tiles" />
            </div>
          </div>
        </section>
        <div
          class="sp-imm-rail sp-imm-rail--end"
          aria-label="Page tools"
          role="toolbar"
          aria-orientation="vertical"
          ref={(el) => {
            endRail = el;
            root.railEnd.set(el);
          }}
        />
      </div>
    );
  }
}
