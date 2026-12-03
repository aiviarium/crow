/// <reference lib="dom" />
// The person's appearance: theme, accent, corner radius, density, icon labels, and what the shell sits on: the backdrop
// and the layers over it. Applied to the document element (so overlays take it too) as data-theme and token overrides
// scaled from the stylesheet's own values, and kept on the device.
// The playground's controls and the client's Appearance settings both go through here.

import { useSyncExternalStore } from 'react';
import { cell } from './cell.js';
import type { NavStore } from './nav.js';

export type ThemeChoice = 'system' | 'light' | 'dark';

/** The built-in backdrops, drawn from tokens (tokens.css, data-backdrop). */
export const BACKDROPS = ['glow', 'dusk', 'tide', 'moss'] as const;

/**
 * What the shell sits on. Unset: each shell's own default. `none` is a flat ground, in the theme's colour or `color`;
 * `image` is a wallpaper inside the app (a URL or data URL). The window itself is never see-through.
 */
export type Backdrop =
  | { kind: 'none'; color?: string }
  | { kind: 'builtin'; id: (typeof BACKDROPS)[number] }
  | { kind: 'image'; url: string };

/**
 * How a layer over the backdrop shows what is under it. The ground is the lowest layer and shows the backdrop itself;
 * the panels over it show the ground.
 */
export interface SurfaceLayer {
  /** How much darker what shows through gets: 0 unchanged, 1 black. */
  darken: number;
  /** How far what shows through is blurred, in px. */
  blur: number;
  /** How much shows through the layer's own colour: 0 none (opaque), 1 the most the layer allows. */
  transparency: number;
}

export interface AppearanceChoice {
  /** Unset: the document keeps the theme it has (the host page's, or the default dark). */
  theme?: ThemeChoice;
  /** A CSS colour, or '' for the theme's own. */
  accent: string;
  /** Multiplies every radius token. */
  radius: number;
  /** Multiplies the control, input and row heights. */
  density: number;
  /** Names under the icons of the immersive rail, like desktop icons. Unset: left as the document has it. */
  labels?: boolean;
  backdrop?: Backdrop;
  /** The lowest layer, on the backdrop. Its transparency unset: all of a built-in backdrop shows, 30% of a wallpaper. */
  ground?: Partial<SurfaceLayer>;
  /** The layers over the ground: panels, and what floats over them. */
  panels?: Partial<SurfaceLayer>;
  /** The shell's chrome (its bars and rails) is a layer over its content, which lies on the ground, rather than under it. */
  raiseChrome?: boolean;
}

/** What a layer is with nothing chosen. The ground's transparency depends on the backdrop (see `ground`). */
export const LAYER_DEFAULTS: { ground: SurfaceLayer; panels: SurfaceLayer } = {
  ground: { darken: 0, blur: 0, transparency: 1 },
  panels: { darken: 0, blur: 24, transparency: 0 },
};

export const APPEARANCE_DEFAULTS: AppearanceChoice = { accent: '', radius: 1, density: 1, labels: false };

/** The opacity a panel keeps at full transparency. Lower than this and text over a busy wallpaper stops reading. */
const MIN_VEIL = 0.55;
/** How much of a wallpaper shows through the ground when the person has not chosen: enough for text drawn on it to read. */
const WALLPAPER_SHOWS = 0.3;
/** The most a layer blurs, in px. */
export const MAX_BLUR = 48;

const clamp = (v: number | undefined, lo: number, hi: number, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** A layer's settings with the defaults filled in. */
export function layerOf(c: AppearanceChoice, which: 'ground' | 'panels'): SurfaceLayer {
  const l = c[which] ?? {};
  const d = LAYER_DEFAULTS[which];
  const t = which === 'ground' && c.backdrop?.kind === 'image' ? WALLPAPER_SHOWS : d.transparency;
  return { darken: clamp(l.darken, 0, 1, d.darken), blur: clamp(l.blur, 0, MAX_BLUR, d.blur), transparency: clamp(l.transparency, 0, 1, t) };
}

/** A choice kept before the layers: one transparency and a blur switch, both the panels'. */
function migrate(saved: Partial<AppearanceChoice> & { transparency?: unknown; blur?: unknown }): Partial<AppearanceChoice> {
  const { transparency, blur, ...rest } = saved;
  if (rest.panels || (transparency === undefined && blur === undefined)) return rest;
  return { ...rest, panels: { ...(typeof transparency === 'number' ? { transparency } : {}), ...(blur === false ? { blur: 0 } : {}) } };
}

const RADIUS = ['--sp-radius-2xs', '--sp-radius-xs', '--sp-radius-sm', '--sp-radius', '--sp-radius-md', '--sp-radius-lg', '--sp-radius-xl', '--sp-radius-2xl'];
const DENSITY = ['--sp-control-sm', '--sp-control', '--sp-control-lg', '--sp-input', '--sp-input-lg', '--sp-row-sm', '--sp-row', '--sp-row-lg'];
const SURFACE = ['--sp-veil', '--sp-blur', '--sp-shade', '--sp-dim', '--sp-ground-blur', '--sp-ground-shade', '--sp-chrome-blur', '--sp-chrome-shade', '--sp-backdrop-image', '--sp-backdrop-color'];
const KEY = 'sparrow.ui.appearance';

const cssUrl = (url: string): string => `url("${url.replace(/["\\\n\r]/g, (c) => encodeURIComponent(c))}")`;

const pct = (v: number): string => `${Math.round(v * 100)}%`;

/**
 * The backdrop and the layers: data-backdrop, data-translucent, data-chrome and the surface tokens (tokens.css,
 * Layers). Only what differs from the stylesheet's defaults is written.
 */
function applySurface(s: AppearanceChoice, el: HTMLElement): void {
  const b = s.backdrop;
  if (!b) delete el.dataset.backdrop;
  else el.dataset.backdrop = b.kind === 'builtin' ? b.id : b.kind;
  if (b?.kind === 'none' && b.color) el.style.setProperty('--sp-backdrop-color', b.color);
  if (b?.kind === 'image' && b.url) el.style.setProperty('--sp-backdrop-image', cssUrl(b.url));
  const ground = layerOf(s, 'ground');
  const panels = layerOf(s, 'panels');
  // The ground: how much of its colour lies over the backdrop, and the backdrop blurred and darkened under it.
  if (s.ground?.transparency !== undefined) el.style.setProperty('--sp-dim', pct(1 - ground.transparency));
  if (ground.blur > 0) el.style.setProperty('--sp-ground-blur', `${ground.blur}px`);
  if (ground.darken > 0) el.style.setProperty('--sp-ground-shade', String(1 - ground.darken));
  // The panels: their colour let through, and what they blur and darken behind them. Nothing shows through an opaque one.
  const t = panels.transparency;
  el.toggleAttribute('data-translucent', t > 0);
  if (t > 0) {
    el.style.setProperty('--sp-veil', pct(1 - t * (1 - MIN_VEIL)));
    if (panels.blur > 0) el.style.setProperty('--sp-blur', `${panels.blur}px`);
    if (panels.darken > 0) el.style.setProperty('--sp-shade', String(1 - panels.darken));
  }
  // Raised chrome is a panel over the ground with no ground of its own under it, so it shows the backdrop through both:
  // the blurs add as variances do, the darkenings multiply.
  if (s.raiseChrome) {
    el.dataset.chrome = 'raised';
    const blur = Math.hypot(ground.blur, t > 0 ? panels.blur : 0);
    const shade = (1 - ground.darken) * (t > 0 ? 1 - panels.darken : 1);
    if (blur > 0) el.style.setProperty('--sp-chrome-blur', `${Math.round(blur * 10) / 10}px`);
    if (shade < 1) el.style.setProperty('--sp-chrome-shade', String(Math.round(shade * 1000) / 1000));
  } else delete el.dataset.chrome;
}

const systemLight = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: light)').matches;

/** The theme a choice shows: `system` resolved, unset read from the document. */
export function resolveTheme(theme: ThemeChoice | undefined, doc: Document = document): 'light' | 'dark' {
  if (theme === 'light' || theme === 'dark') return theme;
  if (theme === 'system') return systemLight() ? 'light' : 'dark';
  return doc.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

/** Writes a choice to a document: data-theme, data-icon-labels, and the accent, radius and density overrides on its root. */
export function applyAppearance(s: AppearanceChoice, doc: Document = document): void {
  const el = doc.documentElement;
  if (s.theme) el.dataset.theme = resolveTheme(s.theme, doc);
  if (s.labels !== undefined) el.toggleAttribute('data-icon-labels', s.labels);
  for (const t of ['--sp-accent', ...RADIUS, ...DENSITY, ...SURFACE]) el.style.removeProperty(t);
  if (s.accent) el.style.setProperty('--sp-accent', s.accent);
  applySurface(s, el);
  const css = doc.defaultView?.getComputedStyle(el);
  const scale = (tokens: string[], k: number) => {
    if (k === 1 || !css) return;
    for (const t of tokens) {
      const px = parseFloat(css.getPropertyValue(t));
      if (Number.isFinite(px)) el.style.setProperty(t, `${Math.round(px * k * 2) / 2}px`);
    }
  };
  scale(RADIUS, s.radius);
  scale(DENSITY, s.density);
}

export interface Appearance {
  /** The choice now. Tracked. */
  get(): AppearanceChoice;
  /** Changes part of it, applies it and keeps it. */
  set(patch: Partial<AppearanceChoice>): void;
  /** The theme on screen. Tracked. */
  resolved(): 'light' | 'dark';
  /** Flips between light and dark. */
  toggleTheme(): void;
  /** Back to the defaults, keeping the theme. */
  reset(): void;
  subscribe(listener: () => void): () => void;
}

/** An appearance kept in `store` (localStorage by default) and applied to `doc` at once. */
export function createAppearance(store: NavStore | undefined = localStore(), doc: Document = document): Appearance {
  let saved: Partial<AppearanceChoice> = {};
  try {
    saved = migrate(JSON.parse(store?.get(KEY) ?? '{}') as Partial<AppearanceChoice>);
  } catch {
    // A broken entry is forgotten.
  }
  const state = cell<AppearanceChoice>({ ...APPEARANCE_DEFAULTS, ...saved });
  const put = (next: AppearanceChoice) => {
    state.set(next);
    applyAppearance(next, doc);
    try {
      store?.set(KEY, JSON.stringify(next));
    } catch {
      // Kept for this page only.
    }
  };
  if (typeof matchMedia === 'function') {
    matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', () => {
      if (state.peek().theme === 'system') put({ ...state.peek() });
    });
  }
  applyAppearance(state.peek(), doc);
  const get = () => state.get();
  return {
    get,
    set: (patch) => put({ ...state.peek(), ...patch }),
    resolved: () => resolveTheme(state.get().theme, doc),
    toggleTheme: () => put({ ...state.peek(), theme: resolveTheme(state.peek().theme, doc) === 'light' ? 'dark' : 'light' }),
    reset: () => put({ ...APPEARANCE_DEFAULTS, theme: state.peek().theme }),
    subscribe: state.subscribe,
  };
}

function localStore(): NavStore | undefined {
  try {
    const ls = typeof localStorage === 'undefined' ? undefined : localStorage;
    return ls && { get: (k) => ls.getItem(k), set: (k, v) => ls.setItem(k, v) };
  } catch {
    return undefined;
  }
}

let shared: Appearance | undefined;
/** The page's appearance, created and applied on first use. */
export function appearance(): Appearance {
  return (shared ??= createAppearance());
}

/** Subscribes a React component to an `Appearance` store (default: `appearance()`) and returns its `AppearanceChoice`. */
export function useAppearance(app: Appearance = appearance()): AppearanceChoice {
  return useSyncExternalStore(app.subscribe, app.get, app.get);
}
