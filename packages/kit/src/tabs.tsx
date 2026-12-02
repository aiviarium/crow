/// <reference lib="dom" />
// Tabs (docs/ui.md 3): a strip of tabs on Base UI's Tabs, with the chosen tab's panel under it, or the strip alone
// for a caller that draws what the tab shows itself. When the tabs don't fit, the strip scrolls sideways with the
// chosen tab kept in view, and a menu at its end lists the tabs that are out of sight.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { DirectionProvider } from '@base-ui/react/direction-provider';
import { Tabs as TabsBase } from '@base-ui/react/tabs';
import { def } from './def.js';
import { Icon, Menu } from './kit.js';
import { itemMenu } from './menus.js';
import type { MenuItem } from './nav.js';
import { Count } from './primitives.js';
import type { TabItem } from './types.js';

type Span = { left: number; right: number };

/** The tab that shows: `value` when it is there and enabled, else the first enabled tab. */
export function shownTab(tabs: readonly TabItem[], value: string | undefined): string | undefined {
  return (tabs.find((t) => t.id === value && !t.disabled) ?? tabs.find((t) => !t.disabled))?.id;
}

/** The ids of the tabs that are out of the strip's view, wholly or in part. */
export function tabsOutOfView(view: Span, tabs: readonly (Span & { id: string })[]): string[] {
  return tabs.filter((t) => t.left < view.left - 1 || t.right > view.right + 1).map((t) => t.id);
}

/** How far to scroll the strip to bring a tab into view with a margin: negative to the left, 0 when it is in view. */
export function scrollToReveal(view: Span, tab: Span, margin = 8): number {
  if (tab.left < view.left + margin) return tab.left - view.left - margin;
  if (tab.right > view.right - margin) return tab.right - view.right + margin;
  return 0;
}

export const Tabs = def('sparrow.tabs@1', (p) => {
  const [inner, setInner] = useState<string | undefined>(() => p.defaultValue);
  const current = shownTab(p.tabs, p.value !== undefined ? p.value : inner);
  const choose = (id: string) => {
    if (id === current || p.tabs.find((t) => t.id === id)?.disabled) return;
    setInner(id);
    p.onChange?.(id);
  };
  const panels = p.tabs.some((t) => t.render);
  const label = (t: TabItem) => p.closeLabel?.(t) ?? `Close ${t.label}`;

  // A tab's context menu: the caller's actions for it, then Close and Close others when tabs close.
  const tabMenu = (t: TabItem): MenuItem[] => {
    const own = p.menu?.(t) ?? [];
    if (!p.onClose) return own;
    const others = p.tabs.filter((o) => o.id !== t.id);
    return [
      ...own,
      { label: 'Close', group: '\u0000close', run: () => p.onClose?.(t.id) },
      ...(others.length ? [{ label: 'Close others', group: '\u0000close', run: () => others.forEach((o) => p.onClose?.(o.id)) }] : []),
    ];
  };

  // Overflow: which tabs are out of view, measured from their boxes whenever the strip scrolls or changes size.
  const [out, setOut] = useState<string[]>([]);
  const [overflow, setOverflow] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);

  // The reading direction where the strip is drawn, so the arrow keys follow it (Base UI reads it from context).
  const [dir, setDir] = useState<'ltr' | 'rtl'>('ltr');
  const rootRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const d = getComputedStyle(el).direction === 'rtl' ? 'rtl' : 'ltr';
    setDir((prev) => (prev === d ? prev : d));
  });

  const tabEls = () => (listRef.current ? Array.from(listRef.current.querySelectorAll<HTMLElement>('[data-tab]')) : []);
  const measure = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    const over = list.scrollWidth > list.clientWidth + 1;
    setOverflow(over);
    const view = list.getBoundingClientRect();
    const next = over
      ? tabsOutOfView(
          view,
          tabEls().map((el) => ({
            id: el.dataset.tab!,
            left: el.getBoundingClientRect().left,
            right: el.getBoundingClientRect().right,
          })),
        )
      : [];
    setOut((prev) => (prev.join('\u0000') === next.join('\u0000') ? prev : next));
  }, []);

  const reveal = useCallback(() => {
    const list = listRef.current;
    const el = tabEls().find((e) => e.dataset.tab === current);
    if (!list || !el) return;
    const d = scrollToReveal(list.getBoundingClientRect(), el.getBoundingClientRect());
    if (d) list.scrollLeft += d;
  }, [current]);

  useEffect(() => {
    const el = listRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      reveal();
      measure();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [reveal, measure]);

  const tabSig = p.tabs.map((t) => `${t.id}\u0000${t.label}\u0000${t.count ?? ''}`).join('\u0001');
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      reveal();
      measure();
    });
    return () => cancelAnimationFrame(raf);
  }, [current, tabSig, reveal, measure]);

  const hasStrip = p.tabs.length > 1 || !!p.onClose || !!p.end;
  // A wheel turned up or down scrolls an overflowing strip sideways, toward its end in either direction of text. A
  // listener of its own, since React's wheel handlers are passive and could not keep the page from scrolling.
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const onWheel = (ev: WheelEvent) => {
      if (list.scrollWidth <= list.clientWidth || Math.abs(ev.deltaY) <= Math.abs(ev.deltaX)) return;
      ev.preventDefault();
      list.scrollLeft += getComputedStyle(list).direction === 'rtl' ? -ev.deltaY : ev.deltaY;
    };
    list.addEventListener('wheel', onWheel, { passive: false });
    return () => list.removeEventListener('wheel', onWheel);
  }, [hasStrip]);


  // The menu's items keep their identity while their tab is unchanged, so an open menu isn't redrawn under the pointer.
  const itemCacheRef = useRef(new Map<string, { key: string; item: MenuItem }>());
  const hiddenItems = useMemo(
    () =>
      p.tabs
        .filter((t) => out.includes(t.id))
        .map((t) => {
          const key = `${t.label}\u0000${t.icon ?? ''}\u0000${t.disabled ? 1 : 0}`;
          const known = itemCacheRef.current.get(t.id);
          if (known?.key === key) return known.item;
          const item: MenuItem = {
            label: t.label,
            ...(t.icon ? { icon: t.icon } : {}),
            ...(t.disabled ? { disabled: true } : {}),
            run: () => choose(t.id),
          };
          itemCacheRef.current.set(t.id, { key, item });
          return item;
        }),
    [p.tabs, out],
  );

  const content = (t: TabItem) => (
    <>
      {t.icon ? <Icon name={t.icon} size="sm" /> : null}
      <span className="sp-tabset__label">{t.label}</span>
      {(t.count ?? 0) > 0 ? <Count value={t.count!} /> : null}
    </>
  );

  const strip = (
    <div className="sp-tabset__strip" data-overflow={overflow ? '' : undefined}>
      <TabsBase.List
        ref={listRef}
        className="sp-tabset__list"
        aria-label={p.label}
        activateOnFocus={(p.activation ?? 'automatic') === 'automatic'}
        onScroll={measure}
      >
        {p.tabs.map((t) =>
          p.onClose ? (
            <span
              key={t.id}
              className="sp-tabset__item"
              data-tab={t.id}
              ref={itemMenu(() => tabMenu(t), { label: `${t.label} actions` })}
              data-selected={current === t.id ? '' : undefined}
              onKeyDown={(ev: ReactKeyboardEvent<HTMLSpanElement>) => {
                if (ev.key !== 'Delete' || ev.altKey || ev.ctrlKey || ev.metaKey) return;
                ev.preventDefault();
                p.onClose?.(t.id);
              }}
              onMouseDown={(ev: ReactMouseEvent<HTMLSpanElement>) => {
                if (ev.button === 1) ev.preventDefault();
              }}
              onAuxClick={(ev: ReactMouseEvent<HTMLSpanElement>) => {
                if (ev.button !== 1) return;
                ev.preventDefault();
                p.onClose?.(t.id);
              }}
            >
              <TabsBase.Tab value={t.id} disabled={t.disabled} className="sp-tabset__tab">
                {content(t)}
              </TabsBase.Tab>
              <button type="button" className="sp-tabset__close" tabIndex={-1} aria-label={label(t)} title={label(t)} onClick={() => p.onClose?.(t.id)}>
                <Icon name="close" size="sm" />
              </button>
            </span>
          ) : (
            <TabsBase.Tab
              key={t.id}
              value={t.id}
              disabled={t.disabled}
              className="sp-tabset__tab"
              data-tab={t.id}
              ref={itemMenu(() => tabMenu(t), { label: `${t.label} actions` })}
            >
              {content(t)}
            </TabsBase.Tab>
          ),
        )}
      </TabsBase.List>
      {overflow && out.length > 0 ? (
        <span className="sp-tabset__more">
          <Menu items={hiddenItems} icon="chevron-down" label="More tabs" />
        </span>
      ) : null}
      {p.end ? <span className="sp-tabset__end">{p.end}</span> : null}
    </div>
  );

  return (
    <div ref={rootRef} className="sp-tabset" data-part="tabs" data-variant={p.variant ?? 'tabs'} data-fill={p.fill ? '' : undefined} data-closable={p.onClose ? '' : undefined}>
      {hasStrip ? (
        <DirectionProvider direction={dir}>
        <TabsBase.Root
          value={current ?? null}
          onValueChange={(v) => {
            if (typeof v === 'string') choose(v);
          }}
        >
          {strip}
          {panels
            ? p.tabs.map((t) =>
                t.render ? (
                  <TabsBase.Panel key={t.id} value={t.id} keepMounted={p.keepMounted} className="sp-tabset__panel">
                    {t.render()}
                  </TabsBase.Panel>
                ) : null,
              )
            : null}
        </TabsBase.Root>
        </DirectionProvider>
      ) : panels && p.tabs[0]?.render ? (
        <div className="sp-tabset__panel">{p.tabs[0].render()}</div>
      ) : null}
    </div>
  );
});
