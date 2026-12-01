/// <reference lib="dom" />
// The immersive renderer: Sparrow's default look, a quiet full-screen home layer in the manner of a TV's. One stage
// shows one thing at a time and depth replaces navigation: home, a place, a thing's card, then a lens or the dense
// sheet. It draws the same places, views and commands as the console (docs/ui.md section 5), which stays the
// fallback for screens that are not used this way; Ctrl+B swaps between the two.

import { For, Show, createComponent, createEffect, createMemo, createSignal, onCleanup, onSettled, untrack } from 'solid-js';
import { type JSX } from '@solidjs/web';
import { BRAND, ICONS } from '@crow/kit/common.js';
import { Guarded, PlaceLayer, SegmentView } from '@crow/kit/area.js';
import { bindNavKeys, keyTaken, keyTarget, type HubScreenId, type MenuItem, type Place, type PlaceRecord, type Ref, type Segment, type Tone } from '@crow/kit/nav.js';
import { root } from '@crow/kit/root.js';
import { phone } from '@crow/kit/phone.js';
import { Avatar, Kbd, Tooltip } from '@crow/kit/primitives.js';
import { Dialog } from '@crow/kit/kit.js';
import { Sheet } from '@crow/kit/overlays.js';
import { bindContextMenus, itemMenu } from '@crow/kit/menus.js';
import { NavSidebar } from '@crow/kit/navigation.js';
import { Rows } from '@crow/kit/data.js';
import { CommandPalette } from '@crow/kit/shell.js';
import type { NavRow, NavSection, Sidebar } from '@crow/kit/nav.js';
import { paletteActions, paletteLenses, paletteSearch, type PaletteHooks } from './palette-sources.js';
import { Command, CommandEmpty, CommandGroup, CommandGroupLabel, CommandInput, CommandItem, CommandList } from '@ui-sdk/solid/command';
import { MenuContent, MenuGroup, MenuGroupLabel, MenuItem as MenuEntry, Menu as MenuRoot, MenuSeparator, MenuTrigger } from '@ui-sdk/solid/menu';
import { sheetOr } from '@crow/kit/phone.js';
import { edgeSwipe } from '@crow/kit/gestures.js';
import type { HubContext } from './hub-ui.js';
import type { ScreenComponent } from './hub-screens.js';

const nav = root.nav;
const c = root.contributions;

/** A screen of the hub itself (overview, nodes, access, settings), drawn by the console's renderers. */
export interface HubScreen {
  id: string;
  title: string;
  icon: string;
  sub: string;
  /** Its name among the tabs of the places that extend it. */
  tab?: string;
  /** Draws it. It loads again when `version` changes. */
  view: ScreenComponent;
}

export interface ImmersiveOptions {
  ctx: HubContext;
  /** The hub's own screens the person may open. */
  screens: () => HubScreen[];
  /** Ctrl+B and the Console button. */
  onConsole: () => void;
  /** Set when the immersive layer is shown over an app (tab-out): a way back to it. */
  app?: { name: string; back: () => void };
}

export interface ImmersiveHandle {
  /** The context changed: status redraws, and the open hub screen too when `data` is set. */
  refresh(data: boolean): void;
}

type Screen = { kind: 'home' } | { kind: 'hub'; id: string } | { kind: 'nav' };

interface Recent {
  key: string;
  label: string;
  icon?: string;
  place: string;
  ref?: Ref;
}

const RECENT_KEY = 'sparrow.ui.recent';
const loadRecent = (): Recent[] => {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(v) ? v.slice(0, 8) : [];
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

/** An icon if the name is one we draw, else the label's first letter. */
function Mark(props: { icon?: string; label: string; tone?: Tone }): JSX.Element {
  return (
    <span class="sp-imm-mark" data-tone={props.tone}>
      <Show when={props.icon && ICONS[props.icon]} fallback={<span class="sp-imm-mark__letter">{(props.label || '?').slice(0, 1).toUpperCase()}</span>}>
        <Ic name={props.icon} />
      </Show>
    </span>
  );
}

const dotClass = (tone?: Tone | string) => `sp-imm-dot${tone && tone !== 'neutral' ? ` sp-imm-dot--${tone}` : ''}`;
const statusTone = (s: string): Tone => (s === 'connected' ? 'ok' : s === 'connecting' || s === 'reconnecting' ? 'warn' : 'danger');


/** Moves focus to the nearest [data-nav] element in a direction, by the centres of their boxes. */
function spatial(scope: HTMLElement, dir: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'): boolean {
  const items = Array.from(scope.querySelectorAll<HTMLElement>('[data-nav], [data-row-key][tabindex="0"]')).filter((e) => e.offsetParent !== null && !e.hasAttribute('disabled'));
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

/** A group of views in a menu: a thing's "more" lists them under their lenses' names, a place's title its views. */
interface PickGroup {
  title?: string;
  items: { label: string; icon?: string; current?: boolean; run: () => void }[];
}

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
  const [dataTick, setDataTick] = createSignal(0);
  const live = () => (tick(), ctx);
  props.handle({
    refresh(data) {
      setTick((n) => n + 1);
      if (data) setDataTick((n) => n + 1);
    },
  });

  const placeExists = () => {
    const id = nav.current()?.place;
    return !!id && !!c.places.get(id);
  };
  const [screen, setScreen] = createSignal<Screen>(untrack(placeExists) ? { kind: 'nav' } : { kind: 'home' });
  const [query, setQuery] = createSignal('');
  const [lens, setLens] = createSignal<string | undefined>(untrack(() => nav.current()?.view));
  const [details, setDetails] = createSignal(false);
  const [recent, setRecent] = createSignal<Recent[]>(loadRecent());
  let rootEl!: HTMLDivElement;
  let omni: HTMLInputElement | undefined;

  const remember = (r: Recent) => {
    const next = [r, ...recent().filter((x) => x.key !== r.key)].slice(0, 8);
    setRecent(next);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {}
  };

  // Navigation that modules start (nav.go, nav.open) brings the stage to it.
  createEffect(
    () => {
      const seg = nav.current();
      return seg && c.places.get(seg.place) ? `${seg.place}\u0000${seg.ref?.kind ?? ''}\u0000${seg.ref?.id ?? ''}` : '';
    },
    (key) => {
      if (!key) {
        if (screen().kind === 'nav') setScreen({ kind: 'home' });
        return;
      }
      setScreen({ kind: 'nav' });
      setLens(nav.current()?.view);
      setDetails(false);
      const seg = nav.current()!;
      const place = c.places.get(seg.place)!;
      remember(
        seg.ref
          ? { key: `r:${seg.place}:${seg.ref.kind}:${seg.ref.id}`, label: seg.ref.label ?? seg.ref.id, icon: place.icon, place: seg.place, ref: seg.ref }
          : { key: `p:${seg.place}`, label: place.label, icon: place.icon, place: seg.place },
      );
    },
  );

  // A view chosen through nav (a lens key, the palette, a module's setView) is the one the stage shows.
  createEffect(
    () => nav.current()?.view,
    (v) => {
      if (v !== undefined) setLens(v);
    },
  );
  /** Shows one of a thing's views, through nav, so the history and the trail know it. */
  const pickView = (id: string) => {
    setLens(id);
    nav.setView(id);
  };

  const goHome = () => {
    setScreen({ kind: 'home' });
    setQuery('');
  };
  const goPlace = (id: string) => {
    nav.go(id);
    setScreen({ kind: 'nav' });
    setLens(undefined);
    setDetails(false);
  };
  const openRef = (ref: Ref, place: string) => {
    nav.open(ref, { place });
    setScreen({ kind: 'nav' });
  };
  const openHub = (id: string) => {
    setScreen({ kind: 'hub', id });
    setQuery('');
    const s = props.screens().find((x) => x.id === id);
    if (s) remember({ key: `h:${id}`, label: s.title, icon: s.icon, place: `hub:${id}` });
  };

  // Places that extend one of Sparrow's own screens (docs/ui.md 5.6) are tabs of it, not apps of their own.
  const screenKey = (id: string): HubScreenId => (id === 'secrets' ? 'access' : (id as HubScreenId));
  type Member = { kind: 'hub'; id: string; label: string } | { kind: 'place'; id: string; label: string };
  /** A screen of Sparrow's and the places that extend it, in the order their tabs show. */
  const family = (key: HubScreenId): Member[] => {
    const h = props.screens().find((x) => screenKey(x.id) === key);
    const ext = c.places
      .list()
      .filter((p) => p.extends === key)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const before = ext.filter((p) => (p.order ?? 0) < 0).map((p): Member => ({ kind: 'place', id: p.id, label: p.label }));
    const after = ext.filter((p) => (p.order ?? 0) >= 0).map((p): Member => ({ kind: 'place', id: p.id, label: p.label }));
    return [...before, ...(h ? [{ kind: 'hub' as const, id: h.id, label: h.tab ?? h.title }] : []), ...after];
  };
  const openMember = (m: Member) => (m.kind === 'hub' ? openHub(m.id) : goPlace(m.id));
  /** Opens a screen of Sparrow's at its first tab. */
  const openScreen = (key: HubScreenId) => {
    const first = family(key)[0];
    if (first) openMember(first);
  };

  const seg = () => (screen().kind === 'nav' ? nav.current() : undefined);
  const place = () => {
    const s = seg();
    return s ? c.places.get(s.place) : undefined;
  };
  const views = createMemo(() => nav.viewsFor(seg()));
  const records = createMemo(() => place()?.records?.() ?? []);
  const record = createMemo(() => {
    const r = seg()?.ref;
    return r ? records().find((x) => x.ref.kind === r.kind && x.ref.id === r.id) : undefined;
  });

  /** One step up the depth: lens to card, card to place, place to home. */
  const up = (): boolean => {
    if (query()) {
      setQuery('');
      return true;
    }
    const sc = screen();
    if (sc.kind === 'hub') {
      goHome();
      return true;
    }
    if (sc.kind === 'nav') {
      if (details()) {
        setDetails(false);
        return true;
      }
      if (nav.location().stack.length > 1) {
        nav.up();
        return true;
      }
      goHome();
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
    const raw = query().trim();
    const s = raw.toLowerCase();
    if (!s) return [];
    const has = (x?: string) => !!x && x.toLowerCase().includes(s);
    const out: Result[] = [];
    for (const p of c.places.list()) if (has(p.label)) out.push({ group: 'Places', label: p.label, sub: p.group, icon: p.icon, run: () => goPlace(p.id) });
    for (const p of c.places.list()) {
      for (const r of p.records?.() ?? []) {
        if (has(r.label) || has(r.meta)) out.push({ group: p.label, label: r.label, sub: r.meta, icon: r.icon ?? p.icon, run: () => openRef(r.ref, p.id) });
      }
    }
    for (const h of props.screens()) if (has(h.title)) out.push({ group: 'Hub', label: h.title, sub: h.sub, icon: h.icon, run: () => openHub(h.id) });
    for (const cmd of c.commands.list()) {
      if (cmd.when?.() !== false && has(cmd.label)) out.push({ group: 'Commands', label: cmd.label, sub: cmd.shortcut, icon: cmd.icon ?? 'command', run: () => cmd.run() });
    }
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
    if (phone()) {
      setPalette(true);
      return;
    }
    if (screen().kind !== 'home') goHome();
    queueMicrotask(() => omni?.focus());
  };

  // ---------- actions menu ----------

  // A record's actions open where it was right-clicked or long-pressed, or with the menu key or Shift F10 on it
  // (kit/menus.tsx). Nothing shows them otherwise, so rows and rails stay quiet. A module's own content keeps its
  // own menus: the thing's actions are on its rails, not over its view.
  onCleanup(bindContextMenus());
  /** A place's actions, run from its tile: its dialogs live in its layer, drawn once the place is shown. */
  const placeActions = (p: Place): MenuItem[] =>
    (p.actions?.() ?? []).map((a) => ({
      ...a,
      run: () => {
        goPlace(p.id);
        setTimeout(() => a.run(), 0);
      },
    }));

  // ---------- keys ----------

  const [keysShown, setKeysShown] = createSignal(false);
  const [palette, setPalette] = createSignal(false);
  const [drawer, setDrawer] = createSignal(false);
  const onThing = () => !!seg()?.ref;

  const onKey = (e: KeyboardEvent) => {
    const active = document.activeElement;
    // Only while the stage has focus: a dialog or flow that took it handles its own keys.
    if (active && active !== document.body && !rootEl.contains(active)) return;
    // A key a module's editor, a field, a menu or a dialog took is theirs, and so are Ctrl+B and Ctrl+K in a text
    // field (5.14). Escape that closed a menu has already put focus back here, so the check is on the event.
    if (keyTaken(e)) return;
    const mod = e.ctrlKey || e.metaKey;
    const inText = typing(keyTarget(e));
    if (mod && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p') {
      e.preventDefault();
      setPalette(true);
      return;
    }
    if (mod && !e.shiftKey && !inText && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      props.onConsole();
      return;
    }
    if (mod && !e.shiftKey && !inText && e.key.toLowerCase() === 'k') {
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
    const s = seg();
    if (e.key.startsWith('Arrow')) {
      if (spatial(rootEl, e.key as 'ArrowUp')) e.preventDefault();
      return;
    }
    if (onThing() && /^[1-9]$/.test(e.key)) {
      const v = views()[Number(e.key) - 1];
      if (v) {
        e.preventDefault();
        pickView(v.id);
      }
      return;
    }
    if (s && !s.ref && (e.key === 'd' || e.key === 'D')) {
      e.preventDefault();
      setDetails((x) => !x);
      return;
    }
    if (screen().kind === 'home' && e.key.length === 1 && /\S/.test(e.key)) {
      // Typing on home starts a search.
      omni?.focus();
    }
  };
  window.addEventListener('keydown', onKey);
  // History and lenses (docs/ui.md 5.10), as in the console.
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
  onCleanup(() => window.removeEventListener('keydown', onKey));
  onSettled(() => {
    if (props.app) omni?.focus();
  });

  // ---------- chrome ----------

  const crumbs = createMemo(() => {
    const out: { label: string; run?: () => void }[] = [];
    const sc = screen();
    if (sc.kind === 'hub') out.push({ label: props.screens().find((x) => x.id === sc.id)?.title ?? sc.id });
    if (sc.kind === 'nav') {
      const stack = nav.location().stack;
      const ext = stack[0] ? c.places.get(stack[0].place)?.extends : undefined;
      const h = ext ? props.screens().find((x) => screenKey(x.id) === ext) : undefined;
      const own = stack[0] ? c.places.get(stack[0].place)?.label : undefined;
      if (ext && (h?.title ?? ext) !== own) out.push({ label: h?.title ?? ext, run: () => openScreen(ext) });
      for (const cr of nav.trail()) out.push({ label: cr.view ? `${cr.label}: ${cr.view}` : cr.label, run: cr.go });
    }
    return out;
  });

  const keyList = createMemo(() => {
    const s = seg();
    const out: string[][] = [['Ctrl K', 'Search'], ['Arrows', 'Move'], ['Enter', 'Open'], ['Esc', 'Up']];
    out.push(['Menu', 'Actions (or right-click)']);
    if (s?.ref) out.push(['1–9', 'A view']);
    else if (s) out.push(['D', 'Everything in the place']);
    out.push(['Ctrl B', 'Console']);
    if (props.app) out.push(['Ctrl .', `Back to ${props.app.name}`]);
    out.push(['?', 'These keys']);
    return out;
  });

  // The view a thing shows is not part of the key: switching views changes the content, not the screen.
  const stageKey = createMemo(() => {
    const sc = screen();
    const s = seg();
    return sc.kind === 'nav' ? `n:${s?.place}:${s?.ref?.kind ?? ''}:${s?.ref?.id ?? ''}:${details()}` : sc.kind === 'hub' ? `h:${sc.id}` : 'home';
  });

  const hub = () => live().hub;
  const status = () => live().status;
  const onPhone = () => phone();

  /**
   * A thing's views for the rail's "more" menu: under their lenses' names, so a lens is put on by picking one of its
   * views, then the views in no lens. Hidden lenses are left out unless one is on.
   */
  const viewGroups = createMemo((): PickGroup[] => {
    if (screen().kind !== 'nav') return [];
    const s = seg();
    if (!s?.ref) return [];
    const kind = s.ref.kind;
    const lenses = nav.lensesOf(kind);
    if (!lenses.length) return [];
    const shown = views().find((x) => x.id === lens()) ?? views()[0];
    const all = c.views.list().filter((x) => x.for === kind);
    const item = (x: { id: string; label: string; icon?: string }) => ({ label: x.label, icon: x.icon, current: x.id === shown?.id, run: () => pickView(x.id) });
    const hidden = nav.lensPrefs(kind).hidden;
    const on = nav.lensOf(s)?.id;
    const groups: PickGroup[] = [];
    for (const l of lenses) {
      if (hidden.includes(l.id) && l.id !== on) continue;
      const items = l.views.map((id) => all.find((x) => x.id === id)).filter((x): x is (typeof all)[number] => !!x).map(item);
      if (items.length) groups.push({ title: l.label, items });
    }
    const lensed = new Set(lenses.flatMap((l) => l.views));
    const loose = all.filter((x) => !lensed.has(x.id));
    if (loose.length) groups.push({ items: loose.map(item) });
    return groups;
  });
  /** Whether some of a thing's views are off its rail (those of the lenses that are off), so the rail ends in "more". */
  const moreViews = createMemo(() => viewGroups().reduce((n, g) => n + g.items.length, 0) > views().length);

  /**
   * The head's title: on a thing, the view shown over the thing's name (its views are on the rail); on a place root
   * with several views, a button that opens them. Never the thing's actions: those are in its context menu.
   */
  const picker = createMemo((): { title: string; sub?: string; groups: PickGroup[] } | undefined => {
    if (screen().kind !== 'nav') return undefined;
    const s = seg();
    if (!s) return undefined;
    if (s.ref) {
      const shown = views().find((x) => x.id === lens()) ?? views()[0];
      return { title: shown?.label ?? '', sub: record()?.label ?? s.ref.label ?? s.ref.id, groups: [] };
    }
    const choices = nav.lenses().filter((l) => !l.hidden || l.current);
    if (choices.length < 2) return undefined;
    return {
      title: choices.find((l) => l.current)?.label ?? '',
      sub: place()?.label,
      groups: [{ items: choices.map((l) => ({ label: l.label, icon: l.icon, current: l.current, run: () => l.put() })) }],
    };
  });

  /** Where the phone's bottom bar marks you: home, a hub screen's family, or nothing (a place of its own). */
  const tabAt = createMemo(() => {
    const sc = screen();
    if (sc.kind === 'home') return 'home';
    if (sc.kind === 'hub') return screenKey(sc.id);
    const ext = c.places.get(nav.location().stack[0]?.place ?? '')?.extends;
    return ext ?? '';
  });
  // ---------- phone: search, the drawer, panels, pushed screens ----------
  const hooks: PaletteHooks = {
    ctx,
    screens: () => props.screens(),
    openScreen: (id) => openScreen(screenKey(id)),
    openPlace: (id) => goPlace(id),
    openRecord: (ref, place) => openRef(ref, place),
    get swap() {
      return phone() ? undefined : { label: 'Console', icon: 'sidebar', run: () => props.onConsole() };
    },
    panels: () => screen().kind === 'nav',
  };
  const paletteSearchFn = paletteSearch(hooks);

  /** The console's sidebar as the phone's drawer: Sparrow's screens, then the places (docs/ui.md 5.12). */
  const toNav = (r: NavRow): NavRow => ({
    ...r,
    open: () => {
      r.open();
      setScreen({ kind: 'nav' });
    },
  });
  const drawerSidebar = createMemo((): Sidebar => {
    const sb = nav.sidebar();
    return { ...sb, sections: sb.sections.map((sec, i) => ({ ...sec, title: sec.title ?? (i === 0 && !sb.up ? 'Apps' : undefined), rows: sec.rows.map(toNav) })) };
  });
  const drawerTop = createMemo((): NavSection[] => [
    {
      id: 'sparrow',
      rows: [
        { id: 'home', label: 'Home', icon: 'home', current: screen().kind === 'home', open: goHome },
        ...props.screens()
          .filter((h) => screenKey(h.id) === h.id || !props.screens().some((x) => x !== h && screenKey(x.id) === screenKey(h.id)))
          .map((h) => ({ id: h.id, label: h.title, icon: h.icon, current: tabAt() === screenKey(h.id), open: () => openScreen(screenKey(h.id)) })),
      ],
    },
  ]);
  const closeDrawerOnPick = (e: MouseEvent) => {
    if ((e.target as Element).closest('.sp-side__open, .sp-side__heading-open, .sp-side__up')) setDrawer(false);
  };

  // A panel opens as a sheet: from the bottom on a phone, at the end elsewhere (docs/ui.md 5.13).
  const openPanel = createMemo(() => {
    const id = nav.panel();
    return id ? c.panels.get(id) : undefined;
  });

  // Going deeper pushes the new screen in from the side, and going up pops it back.
  const depth = createMemo(() => {
    const sc = screen();
    if (sc.kind === 'home') return 0;
    if (sc.kind === 'hub') return 1;
    return nav.location().stack.length + (details() ? 1 : 0);
  });
  let lastDepth = 0;
  const direction = createMemo(() => {
    const d = depth();
    const out = d > lastDepth ? 'push' : d < lastDepth ? 'pop' : 'none';
    lastDepth = d;
    return out;
  });
  let stageEl!: HTMLElement;
  const [swipe, setSwipe] = createSignal(0);
  onSettled(() =>
    edgeSwipe(stageEl, {
      enabled: () => onPhone() && screen().kind !== 'home',
      onProgress: setSwipe,
      onBack: () => up(),
    }),
  );

  return (
    <div class={['sp-imm', { 'sp-imm--over': !!props.app, 'sp-imm--phone': onPhone() }]} ref={rootEl}>
      <div class="sp-imm__glow" aria-hidden="true" />
      <header class="sp-imm__top">
        <div class="sp-imm__corner">
          {/* One way out: back (Escape too) anywhere but home; at home a phone has its menu. */}
          <Show
            when={screen().kind !== 'home'}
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
          <Show when={screen().kind === 'home'}>
            <span class="sp-imm__logo">
              <img src={BRAND.icon} alt="Sparrow" />
            </span>
          </Show>
          <Show when={!picker()}>
            <nav class="sp-imm__crumbs" aria-label="Location">
              <For each={crumbs()}>
                {(cr, i) => (
                  <>
                    <Show when={i() > 0}>
                      <Ic name="chevron-right" />
                    </Show>
                    <Show when={cr.run} fallback={<span aria-current="page">{cr.label}</span>}>
                      <button type="button" onClick={() => cr.run!()}>
                        {cr.label}
                      </button>
                    </Show>
                  </>
                )}
              </For>
            </nav>
          </Show>
        </div>
        <Show when={picker()}>
          {(t) => (
            <div class="sp-imm__title">
              <Show when={t().groups.length} fallback={<TitleText title={t().title} sub={t().sub} />}>
                <Picker title={t().title} sub={t().sub} groups={t().groups} />
              </Show>
            </div>
          )}
        </Show>
        <div class="sp-imm__corner sp-imm__corner--end">
          <Show when={screen().kind === 'home' && !onPhone()}>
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
        class={['sp-imm__stage', { 'sp-imm__stage--fill': screen().kind === 'nav' && onThing(), 'sp-imm__stage--swiping': swipe() > 0 }]}
        ref={stageEl}
        style={swipe() > 0 ? { '--imm-swipe': `${swipe()}px` } : undefined}
      >
        <Show when={stageKey()} keyed>
          {(_key) => (
            // Each screen starts at the top, as a new page does.
            <div class="sp-imm__in" data-dir={untrack(direction)} ref={(el) => queueMicrotask(() => el.parentElement?.scrollTo(0, 0))}>
              <Show when={screen().kind === 'home'}>
                <Home />
              </Show>
              <Show when={screen().kind === 'hub' ? (screen() as { id: string }).id : undefined} keyed>
                {(id) => <HubSheet id={id} />}
              </Show>
              <Show when={screen().kind === 'nav' && seg()}>
                {(s) => (
                  <Show when={s().ref} fallback={<PlaceStage />}>
                    <Thing />
                  </Show>
                )}
              </Show>
            </div>
          )}
        </Show>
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
      <Show when={onPhone()}>
        <nav class="sp-imm-tabbar" aria-label="Main">
          <button type="button" class="sp-imm-tabbar__item" aria-current={tabAt() === 'home' && !query() ? 'page' : undefined} onClick={goHome}>
            <Ic name="home" lg />
            <span>Home</span>
          </button>
          <button type="button" class="sp-imm-tabbar__item" onClick={focusOmni}>
            <Ic name="search" lg />
            <span>Search</span>
          </button>
          <For each={props.screens().filter((h) => screenKey(h.id) === h.id).slice(0, 3)}>
            {(h) => (
              <button type="button" class="sp-imm-tabbar__item" aria-current={tabAt() === h.id ? 'page' : undefined} onClick={() => openScreen(screenKey(h.id))}>
                <Ic name={h.icon} lg />
                <span>{h.title}</span>
              </button>
            )}
          </For>
        </nav>
      </Show>
      <CommandPalette open={palette()} onClose={() => setPalette(false)} search={paletteSearchFn} actions={paletteActions(hooks)} lenses={paletteLenses()} placeholder="Go to or search" label="Search" />
      <Sheet open={drawer()} onClose={() => setDrawer(false)} side="start" title={hub()?.name ?? 'Sparrow'}>
        <div class="sp-imm-drawer" onClick={closeDrawerOnPick}>
          <NavSidebar sidebar={drawerSidebar()} top={drawerTop()} label="Navigation" />
        </div>
      </Sheet>
      <Sheet open={!!openPanel()} onClose={() => nav.closePanel()} side={onPhone() ? 'bottom' : 'end'} snapPoints={onPhone() ? [0.6, 1] : undefined} title={openPanel()?.label ?? ''}>
        <Show when={openPanel()} keyed>
          {(pn) => <Guarded component={pn.render} props={{ target: nav.panelTarget() }} what={pn.label} />}
        </Show>
      </Sheet>
    </div>
  );

  // ---------- screens ----------

  function Home(): JSX.Element {
    const apps = () => c.places.list().filter((p) => !p.extends && p.section !== 'manage');
    // The hub's own screens, then the places listed with them, and a place extending a screen this shell does not
    // offer (settings in a browser) in its stead.
    const manage = () => {
      const keys = new Set(props.screens().map((h) => screenKey(h.id)));
      const places = c.places.list();
      const orphans = new Map<string, Place>();
      for (const p of places) if (p.extends && !keys.has(p.extends) && !orphans.has(p.extends)) orphans.set(p.extends, p);
      return [
        ...props.screens().map((h) => ({ id: h.id, title: h.title, sub: h.sub, icon: h.icon, run: () => openScreen(screenKey(h.id)) })),
        ...[...orphans.values(), ...places.filter((p) => p.section === 'manage' && !p.extends)].map((p) => ({
          id: p.id,
          title: p.label,
          sub: p.count?.() !== undefined ? `${p.count!()} ${p.count!() === 1 ? 'item' : 'items'}` : '',
          icon: p.icon ?? 'grid',
          run: () => goPlace(p.id),
        })),
      ];
    };
    return (
      <div class="sp-imm-home">
        <div class="sp-imm-hero">
          <img class="sp-imm-hero__mark" src={BRAND.icon} alt="" />
          <h1>{hub()?.name ?? 'Sparrow'}</h1>
          <p>
            <span class={dotClass(statusTone(status()))} />
            {status()}
            <span class="sp-faint">·</span>
            {live().transport}
            <Show when={hub()?.principal}>
              <span class="sp-faint">·</span>
              <span class="sp-imm-who" title={hub()!.principal}>
                <Show when={hub()?.user?.name || hub()?.user?.avatar}>
                  <Avatar name={hub()?.user?.name ?? hub()?.principal ?? ""} src={hub()?.user?.avatar} size="sm" decorative />
                </Show>
                {hub()?.user?.name ?? hub()!.principal}
              </span>
            </Show>
          </p>
        </div>

        <Command
          class="sp-imm-omni"
          query={query()}
          onQueryChange={(q: string) => setQuery(q)}
          filter={false}
          autoHighlight
          onAction={(v: string) => runResult(results()[Number(v)])}
        >
          <label class="sp-imm-omni__box">
            <Ic name="search" />
            <CommandInput
              ref={(el: HTMLInputElement) => (omni = el)}
              placeholder="Go to or search"
              aria-label="Search"
              spellcheck={false}
              onKeyDown={onOmniKey}
            />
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
          <Show when={apps().length}>
            <section class="sp-imm-shelf">
              <h2>Apps</h2>
              <div class="sp-imm-tiles">
                <For each={apps()}>
                  {(p) => (
                    <button type="button" class="sp-imm-tile" data-nav onClick={() => goPlace(p.id)} ref={itemMenu(() => placeActions(p), { label: `${p.label} actions` })}>
                      <Mark icon={p.icon} label={p.label} />
                      <span class="sp-imm-tile__label">{p.label}</span>
                      <span class="sp-imm-tile__sub">
                        <Show when={p.count?.() !== undefined}>
                          {p.count!()} {p.count!() === 1 ? 'item' : 'items'}
                        </Show>
                      </span>
                    </button>
                  )}
                </For>
              </div>
            </section>
          </Show>

          <section class="sp-imm-shelf">
            <h2>Manage</h2>
            <div class="sp-imm-tiles sp-imm-tiles--small">
              <For each={manage()}>
                {(h) => (
                  <button type="button" class="sp-imm-tile sp-imm-tile--small" data-nav onClick={h.run}>
                    <Mark icon={h.icon} label={h.title} />
                    <span class="sp-imm-tile__label">{h.title}</span>
                    <span class="sp-imm-tile__sub">{h.sub}</span>
                  </button>
                )}
              </For>
            </div>
          </section>

          <Show when={recent().length}>
            <section class="sp-imm-shelf">
              <h2>Recent</h2>
              <div class="sp-imm-chips">
                <For each={recent()}>
                  {(r) => (
                    <button
                      type="button"
                      class="sp-imm-chip"
                      data-nav
                      onClick={() => {
                        if (r.place.startsWith('hub:')) openHub(r.place.slice(4));
                        else if (!c.places.get(r.place)) root.overlays.toast({ title: `${r.label} is not available on this hub` });
                        else if (r.ref) {
                          // A thing made again has a new id: find it by its name when the old id is gone.
                          const recs = c.places.get(r.place)!.records?.() ?? [];
                          const now = recs.find((x) => x.ref.kind === r.ref!.kind && x.ref.id === r.ref!.id) ?? recs.find((x) => x.ref.kind === r.ref!.kind && x.label === r.label);
                          openRef(now?.ref ?? r.ref, r.place);
                        }
                        else goPlace(r.place);
                      }}
                    >
                      <Ic name={r.icon && ICONS[r.icon] ? r.icon : r.ref ? 'file' : 'apps'} />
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

  /** The tabs of a screen of Sparrow's and the places that extend it, when there is more than one. */
  function FamilyTabs(p: { of?: HubScreenId; current: string }): JSX.Element {
    const members = () => (p.of ? family(p.of) : []);
    return (
      <Show when={members().length > 1}>
        <div class="sp-tabs sp-imm-tabs" role="tablist">
          <For each={members()}>
            {(m) => (
              <button type="button" class="sp-tab" role="tab" data-nav aria-selected={m.id === p.current ? 'true' : 'false'} onClick={() => m.id !== p.current && openMember(m)}>
                {m.label}
              </button>
            )}
          </For>
        </div>
      </Show>
    );
  }

  /** A hub screen in a wide sheet. */
  function HubSheet(p: { id: string }): JSX.Element {
    const s = () => props.screens().find((x) => x.id === p.id);
    return (
      <div class="sp-imm-col sp-imm-col--wide">
        <div class="sp-imm-sheet">
          <div class="sp-imm-sheet__head">
            <Mark icon={s()?.icon} label={s()?.title ?? ''} />
            <h2>{s()?.title}</h2>
          </div>
          <FamilyTabs of={screenKey(p.id)} current={p.id} />
          <div class="sp-imm-surface">
            <Show when={s()} keyed>
              {(sc) =>
                createComponent(sc.view, {
                  ctx,
                  get version() {
                    return dataTick();
                  },
                })
              }
            </Show>
          </div>
        </div>
      </div>
    );
  }

  /** Menu items as quiet buttons: a record's or a place's actions. */
  function Acts(p: { items: MenuItem[]; cls?: string }): JSX.Element {
    return (
      <For each={p.items}>
        {(m) => (
          <button
            type="button"
            class={[p.cls ?? 'sp-imm-act', { [`${p.cls ?? 'sp-imm-act'}--danger`]: !!m.danger }]}
            data-nav
            disabled={m.disabled}
            onClick={(e) => {
              e.stopPropagation();
              m.run();
            }}
          >
            <Show when={m.icon && ICONS[m.icon]}>
              <Ic name={m.icon} />
            </Show>
            <span>{m.label}</span>
          </button>
        )}
      </For>
    );
  }

  /** A place: its actions, its records as rows, or its own view when it lists none. D shows the view instead. */
  function PlaceStage(): JSX.Element {
    const p = () => place();
    const actions = () => p()?.actions?.() ?? [];
    // A place whose root has several views shows them, with its lenses over them (docs/ui.md 5.9).
    const lensed = () => !!p() && nav.placeViews(p()!.id).length > 0;
    const rows = () => (lensed() ? [] : records());
    return (
      <div class={['sp-imm-col', { 'sp-imm-col--wide': !rows().length || details() || !!p()?.extends }]}>
        <div class="sp-imm-place">
          <Mark icon={p()?.icon} label={p()?.label ?? ''} />
          <h2>{p()?.extends ? (props.screens().find((x) => screenKey(x.id) === p()?.extends)?.title ?? p()?.label) : p()?.label}</h2>
          <Show when={p()?.count?.() !== undefined}>
            <span class="sp-faint">{p()!.count!()}</span>
          </Show>
          <Show when={rows().length && !details() && actions().length}>
            <div class="sp-imm-place__actions">
              <Acts items={actions()} cls="sp-imm-act" />
            </div>
          </Show>
        </div>
        <FamilyTabs of={p()?.extends} current={p()?.id ?? ''} />
        <Show when={rows().length && !details()}>
          <div class="sp-imm-rows">
            <RecordRows records={records()} place={seg()!.place} />
          </div>
          <button type="button" class="sp-imm-more" data-nav onClick={() => setDetails(true)}>
            <Ic name="expand" />
            Everything in {p()?.label}
            <Kbd>D</Kbd>
          </button>
          <PlaceLayer seg={seg()} />
        </Show>
        <Show when={!rows().length || details()}>
          <div class="sp-imm-sheet">
            <div class="sp-imm-surface">
              <SegmentView seg={seg()} />
            </div>
          </div>
        </Show>
      </div>
    );
  }

  /** A place's records in the kit's list layout (docs/ui.md 3.5): its keys, its virtual window, its menus. */
  function RecordRows(p: { records: PlaceRecord[]; place: string }): JSX.Element {
    return (
      <Rows
        plain
        label={place()?.label}
        items={p.records.map((r) => ({
          id: `${r.ref.kind}:${r.ref.id}`,
          label: r.label,
          text: r.label,
          sub: r.meta,
          lead: <Mark icon={r.icon} label={r.label} tone={r.tone} />,
          end: r.tone ? <span class={dotClass(r.tone)} /> : undefined,
          menu: r.menu,
          onOpen: () => openRef(r.ref, p.place),
        }))}
      />
    );
  }

  /**
   * A thing: its views as a rail of icon tiles at the start edge, the chosen view filling the rest, and the view's own
   * tools (a desktop's keys and clipboard) on a rail at the end edge, which shows only when a view puts some there.
   * The start rail holds the views of the lens that is on and ends in "more" when other lenses have views.
   */
  function Thing(): JSX.Element {
    const view = () => views().find((x) => x.id === lens()) ?? views()[0];
    const target = () => ({ ...seg()!, view: view()?.id }).ref;
    const menu = () => record()?.menu ?? [];
    const railed = () => views().length > 1 || moreViews();
    const tipSide = () => (onPhone() ? 'bottom' : 'right');
    let rail: HTMLElement | undefined;
    let endRail: HTMLDivElement | undefined;
    onCleanup(() => {
      if (endRail && root.railEnd.peek() === endRail) root.railEnd.set(undefined);
    });
    // Keys start on the view shown, so the arrows move along the rail.
    onSettled(() => {
      if (!rootEl.contains(document.activeElement) || document.activeElement === document.body) rail?.querySelector<HTMLElement>('[aria-current="true"]')?.focus({ preventScroll: true });
    });
    return (
      <div class="sp-imm-thing" ref={(el) => itemMenu(menu)(el)}>
        <Show when={railed()}>
          <nav class="sp-imm-rail sp-imm-rail--start" aria-label="Views" ref={(el) => (rail = el)}>
            {/* Keyed by id, so a pick keeps the tiles (and the focus on one) when the views come back as new objects. */}
            <For each={views()} keyed={(v) => v.id}>
              {(v, i) => (
                <Tooltip content={v().label} type="label" side={tipSide()} shortcut={i() < 9 ? String(i() + 1) : undefined}>
                  {(t) => (
                    <button
                      {...t}
                      type="button"
                      class="sp-imm-tab"
                      data-nav
                      aria-label={v().label}
                      aria-current={v().id === view()?.id ? 'true' : undefined}
                      onClick={() => pickView(v().id)}
                      onFocus={(e) => e.currentTarget.matches(':focus-visible') && v().id !== view()?.id && pickView(v().id)}
                    >
                      <Ic name={v().icon && ICONS[v().icon!] ? v().icon : 'file'} />
                    </button>
                  )}
                </Tooltip>
              )}
            </For>
            <Show when={moreViews()}>
              <Tooltip content="More views" type="label" side={tipSide()}>
                {(t) => (
                  <PickMenu groups={viewGroups()} label="More views" with={t}>
                    {(m) => (
                      <button {...m} type="button" class="sp-imm-tab sp-imm-tab--more" data-nav aria-label="More views">
                        <Ic name="more" />
                      </button>
                    )}
                  </PickMenu>
                )}
              </Tooltip>
            </Show>
          </nav>
        </Show>
        <section class="sp-imm-view">
          <Show when={view()} keyed fallback={<div class="sp-imm-view__empty">Nothing more to show for this.</div>}>
            {(v) => (
              <div class={['sp-imm-view__col', { 'sp-imm-view__col--fill': !!v.fill }]}>
                <div class="sp-imm-view__body sp-imm-surface">
                  <Guarded component={v.render} props={{ target: target()! }} what={v.label} />
                </div>
              </div>
            )}
          </Show>
        </section>
        <div
          class="sp-imm-rail sp-imm-rail--end"
          aria-label="View tools"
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

  /** The head's title as text, when there is nothing to pick. */
  function TitleText(p: { title: string; sub?: string }): JSX.Element {
    return (
      <span class="sp-imm__name">
        <b>{p.title}</b>
        <Show when={p.sub}>
          <span>{p.sub}</span>
        </Show>
      </span>
    );
  }

  /** The head's title as a button: it opens the place's views to pick from. */
  function Picker(p: { title: string; sub?: string; groups: PickGroup[] }): JSX.Element {
    return (
      <PickMenu groups={p.groups} label="Views">
        {(t) => (
          <button {...t} type="button" class="sp-imm__pick" data-nav aria-label={p.sub ? `${p.title}, ${p.sub}` : p.title}>
            <span class="sp-imm__name">
              <b>{p.title}</b>
              <Show when={p.sub}>
                <span>{p.sub}</span>
              </Show>
            </span>
            <Ic name="chevron-down" />
          </button>
        )}
      </PickMenu>
    );
  }

  /** A menu of views in groups, the one shown checked; `children` draws its trigger, `with` adds props to it. */
  function PickMenu(p: { groups: PickGroup[]; label: string; with?: Record<string, unknown>; children: (trigger: Record<string, unknown>) => JSX.Element }): JSX.Element {
    const indexed = () => {
      let n = 0;
      return p.groups.map((g) => ({ ...g, items: g.items.map((it) => ({ ...it, i: n++ })) }));
    };
    const flat = () => p.groups.flatMap((g) => g.items);
    return (
      <MenuRoot presentation={sheetOr('popover')} onAction={(v: string) => setTimeout(() => flat()[Number(v)]?.run(), 0)}>
        <MenuTrigger {...(p.with ?? {})} render={(t: Record<string, unknown>) => p.children(t)} />
        <MenuContent class="sp-ui sp-menu sp-pick" sideOffset={6} aria-label={p.label}>
          <For each={indexed()}>
            {(g, gi) => (
              <>
                <Show when={gi() > 0}>
                  <MenuSeparator class="sp-menu__sep" />
                </Show>
                <MenuGroup class="sp-menu__group">
                  <Show when={g.title}>
                    <MenuGroupLabel class="sp-menu__label">{g.title}</MenuGroupLabel>
                  </Show>
                  <For each={g.items}>
                    {(it) => (
                      <MenuEntry value={String(it.i)} label={it.label} class="sp-menu__item" data-current={it.current ? '' : undefined}>
                        <Ic name={it.icon && ICONS[it.icon] ? it.icon : 'file'} />
                        <span>{it.label}</span>
                        <Show when={it.current}>
                          <Ic name="check" />
                        </Show>
                      </MenuEntry>
                    )}
                  </For>
                </MenuGroup>
              </>
            )}
          </For>
        </MenuContent>
      </MenuRoot>
    );
  }
}
