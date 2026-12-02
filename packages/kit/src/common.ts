/// <reference lib="dom" />
// Helpers shared by the hub UI modules: asset URLs, the stylesheet, icons, escaping and small DOM helpers.

import { ICON_ALIASES, ICON_SVG } from './icon-data.js';

export const asset = (path: string): string => new URL(path, import.meta.url).href;

/** URL of sparrow-ui.css. */
export const STYLESHEET = asset('./sparrow-ui.css');

/** URLs of Crow's marks (from aiviarium/.github brand/). */
export const BRAND = {
  icon: asset('./brand/crow-icon.svg'),
  pixel: asset('./brand/crow-16.svg'),
  lockup: asset('./brand/lockup-crow-text.svg'),
} as const;

/** Loads sparrow-ui.css into the document once. A shell that brings its own styles can skip it. */
export function ensureStyles(doc: Document = document): void {
  if (doc.querySelector('link[data-sparrow-ui]')) return;
  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = STYLESHEET;
  link.dataset.sparrowUi = '';
  doc.head.appendChild(link);
}

/** The icon table: Lucide icons by name (icon-data.ts, generated), and Sparrow's older names for some of them. */
export const ICONS: Readonly<Record<string, string>> = {
  ...ICON_SVG,
  ...Object.fromEntries(Object.entries(ICON_ALIASES).map(([alias, name]) => [alias, ICON_SVG[name]!])),
};
export const icon = (name: string, cls = ''): string =>
  `<svg class="sp-icon ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] ?? ''}</svg>`;

/** Escapes text for HTML content and attribute values. */
export function esc(s: unknown): string {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function note(kind: 'info' | 'danger' | 'ok', text: string): string {
  const ic = kind === 'danger' ? 'alert' : kind === 'ok' ? 'check' : 'info';
  return `<div class="sp-note${kind === 'info' ? '' : ` sp-note--${kind}`}">${icon(ic)}<div class="sp-note__body">${esc(text)}</div></div>`;
}

export const q = <T extends Element = HTMLElement>(root: ParentNode, sel: string): T | null => root.querySelector<T>(sel);
export const qa = <T extends Element = HTMLElement>(root: ParentNode, sel: string): T[] => Array.from(root.querySelectorAll<T>(sel));
export const errText = (e: unknown): string => String(e instanceof Error ? e.message : e);

/** Joins class names from strings, conditional maps, and nested arrays. */
export function cx(...inputs: Array<string | false | null | undefined | Record<string, boolean | undefined> | unknown[]>): string {
  const out: string[] = [];
  const push = (v: unknown): void => {
    if (!v) return;
    if (typeof v === 'string') {
      const s = v.trim();
      if (s) out.push(s);
    } else if (Array.isArray(v)) {
      for (const item of v) push(item);
    } else if (typeof v === 'object') {
      for (const [k, on] of Object.entries(v as Record<string, unknown>)) if (on && k) out.push(k);
    }
  };
  for (const input of inputs) push(input);
  return out.join(' ');
}
