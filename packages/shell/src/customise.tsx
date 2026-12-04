/// <reference lib="dom" />
// Customising the navigation in place, as an IDE lets one arrange its tool windows: customise mode turns the
// navigation the layout draws (the workbench's activity bar and side bar, the immersive home, rail and drawer) into an
// arrangement to drag, and whose entries and groups have menus of how they open and where they go, with an Add at
// each group. Everything it changes is the person's arrangement (`nav.custom()`), data over what modules contribute,
// which the frame keeps on the device and on the hub.

import { useEffect, type ReactElement } from 'react';
import { ArrangeBar, arrangeMenu, bindArrange, sectionMenu } from '@crow/kit/arrange.js';
import { escLayer } from '@crow/kit/layers.js';
import { menuExtras } from '@crow/kit/menus.js';
import type { MenuItem } from '@crow/kit/nav.js';
import { root, useNav } from '@crow/kit/root.js';

const nav = root.nav;

/** Starts customising the navigation in place. */
export function openCustomise(): void {
  nav.setCustomising(true);
}

/** The menu entries for what the shell drew for an entry or a group (its `data-slot-in` and `data-slot-key`). */
export function slotMenu(container: string, key: string): MenuItem[] {
  if (!nav.customising()) return [{ label: 'Customise navigation', icon: 'sliders-horizontal', run: openCustomise }];
  const n = nav.node(key);
  return !n || n.kind === 'section' ? sectionMenu(nav, { in: container, key }) : arrangeMenu(nav, { in: container, key });
}

/**
 * Adds to the context menu of every entry and group the layouts draw: the way into customise mode, and while in it,
 * the entry's or group's own arrange menu.
 */
export function useCustomiseMenus(): void {
  useEffect(
    () =>
      menuExtras((target) => {
        const el = target.closest<HTMLElement>('[data-slot-key]');
        const container = el?.dataset.slotIn;
        const key = el?.dataset.slotKey;
        if (!el || !container || !key) return undefined;
        return { el, items: slotMenu(container, key).map((m) => ({ ...m, group: m.group ?? 'sp-custom' })) };
      }),
    [],
  );
}

/**
 * While customising: the dragging and its keys over the whole page, Escape to stop, and the bar with Reset all and
 * Done. Draws nothing otherwise.
 */
export function CustomiseBar(): ReactElement | null {
  useNav(nav);
  const on = nav.customising();
  useEffect(() => {
    if (!on) return;
    const unbind = bindArrange(nav);
    const unEsc = escLayer(() => nav.setCustomising(false));
    return () => {
      unbind();
      unEsc();
    };
  }, [on]);
  // A hub going away ends it, so the next one starts in normal use.
  useEffect(() => () => nav.setCustomising(false), []);
  return on ? <ArrangeBar nav={nav} /> : null;
}
