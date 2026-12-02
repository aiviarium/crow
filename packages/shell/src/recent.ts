// Places visited, newest first, kept on the device: the immersive home's Recent shelf and the workbench's Recent view.

import { useEffect, useState } from 'react';
import { root } from '@crow/kit/root.js';
import type { Segment } from '@crow/kit/nav.js';

export interface Recent {
  key: string;
  label: string;
  icon?: string;
  stack: Segment[];
}

const KEY = 'sparrow.ui.recent.v2';
const LIMIT = 8;
const nav = root.nav;

export function loadRecent(): Recent[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v.filter((r) => r && typeof r.key === 'string' && Array.isArray(r.stack)).slice(0, LIMIT) : [];
  } catch {
    return [];
  }
}

/** A location's path, without its page or query: two visits of the same thing are one entry. */
export const stackKey = (stack: readonly Segment[]): string =>
  stack.map((x) => `${x.node}|${x.ref ? `${x.ref.kind}:${x.ref.id}` : ''}`).join('/');

/** The recent places, with the current location added as it changes. Call it once per layout. */
export function useRecent(): Recent[] {
  const [recent, setRecent] = useState<Recent[]>(loadRecent);
  const stack = nav.location().stack;
  const key = stack.length ? stackKey(stack) : '';
  useEffect(() => {
    if (!key) return;
    const st = nav.location().stack;
    if (!st.length) return;
    const i = st.length - 1;
    const r: Recent = { key, label: nav.labelAt(st, i), icon: nav.iconAt(st, i), stack: st.map(({ q: _q, ...x }) => x) };
    setRecent((prev) => {
      const next = [r, ...prev.filter((x) => x.key !== key)].slice(0, LIMIT);
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, [key]);
  return recent;
}

export function openRecent(r: Recent): void {
  if (!nav.node(r.stack[0]?.node ?? '')) {
    root.overlays.toast({ title: `${r.label} is not available on this hub` });
    return;
  }
  nav.restore({ stack: r.stack });
}
