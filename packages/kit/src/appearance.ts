/// <reference lib="dom" />
// The person's appearance: theme, accent, corner radius, density and icon labels. Applied to the document element (so overlays
// take it too) as data-theme and token overrides scaled from the stylesheet's own values, and kept on the device.
// The playground's controls and the client's Appearance settings both go through here.

import { useSyncExternalStore } from 'react';
import { cell } from './cell.js';
import type { NavStore } from './nav.js';

export type ThemeChoice = 'system' | 'light' | 'dark';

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
}

export const APPEARANCE_DEFAULTS: AppearanceChoice = { accent: '', radius: 1, density: 1, labels: false };

const RADIUS = ['--sp-radius-2xs', '--sp-radius-xs', '--sp-radius-sm', '--sp-radius', '--sp-radius-md', '--sp-radius-lg', '--sp-radius-xl', '--sp-radius-2xl'];
const DENSITY = ['--sp-control-sm', '--sp-control', '--sp-control-lg', '--sp-input', '--sp-input-lg', '--sp-row-sm', '--sp-row', '--sp-row-lg'];
const KEY = 'sparrow.ui.appearance';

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
  for (const t of ['--sp-accent', ...RADIUS, ...DENSITY]) el.style.removeProperty(t);
  if (s.accent) el.style.setProperty('--sp-accent', s.accent);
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
    saved = JSON.parse(store?.get(KEY) ?? '{}') as Partial<AppearanceChoice>;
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
