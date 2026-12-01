/// <reference lib="dom" />
// Tabs (spec/ui.md 3): a strip of tabs on ui-sdk's Tabs, with the chosen tab's panel under it, or the strip alone
// for a caller that draws what the tab shows itself. When the tabs don't fit, the strip scrolls sideways with the
// chosen tab kept in view, and a menu at its end lists the tabs that are out of sight.

import { For, Show, createEffect, createMemo, createSignal, onCleanup, untrack } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { TabsList, TabsPanel, Tabs as TabsRoot, TabsTab } from '@ui-sdk/solid/tabs';
import { def } from './def.js';
import { Icon, Menu } from './kit.js';
import { itemMenu } from './menus.js';
import { Count } from './primitives.js';
import type { MenuItem } from './nav.js';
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
  const [inner, setInner] = createSignal(untrack(() => p.defaultValue));
  const current = () => shownTab(p.tabs, p.value !== undefined ? p.value : inner());
  const choose = (id: string) => {
    if (id === current() || p.tabs.find((t) => t.id === id)?.disabled) return;
    setInner(id);
    p.onChange?.(id);
  };
  const panels = () => p.tabs.some((t) => t.render);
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
  const [out, setOut] = createSignal<string[]>([], { equals: (a, b) => a.join('\u0000') === b.join('\u0000') });
  const [overflow, setOverflow] = createSignal(false);
  let list: HTMLElement | undefined;
  let ro: ResizeObserver | undefined;
  onCleanup(() => ro?.disconnect());
  const tabEls = () => (list ? Array.from(list.querySelectorAll<HTMLElement>('[data-tab]')) : []);
  const measure = () => {
    if (!list) return;
    const over = list.scrollWidth > list.clientWidth + 1;
    setOverflow(over);
    const view = list.getBoundingClientRect();
    setOut(over ? tabsOutOfView(view, tabEls().map((el) => ({ id: el.dataset.tab!, left: el.getBoundingClientRect().left, right: el.getBoundingClientRect().right }))) : []);
  };
  const reveal = () => {
    const el = tabEls().find((e) => e.dataset.tab === current());
    if (!list || !el) return;
    const d = scrollToReveal(list.getBoundingClientRect(), el.getBoundingClientRect());
    if (d) list.scrollLeft += d;
  };
  const attach = (el: HTMLElement) => {
    list = el;
    ro?.disconnect();
    if (typeof ResizeObserver === 'undefined') return;
    ro = new ResizeObserver(() => {
      reveal();
      measure();
    });
    ro.observe(el);
  };
  createEffect(
    () => [current(), p.tabs.map((t) => `${t.id}\u0000${t.label}\u0000${t.count ?? ''}`).join('\u0001')],
    () => {
      requestAnimationFrame(() => {
        reveal();
        measure();
      });
    },
  );
  // A wheel turned up or down scrolls an overflowing strip sideways, toward its end in either direction of text.
  const onWheel = (ev: WheelEvent) => {
    if (!list || list.scrollWidth <= list.clientWidth || Math.abs(ev.deltaY) <= Math.abs(ev.deltaX)) return;
    ev.preventDefault();
    list.scrollLeft += getComputedStyle(list).direction === 'rtl' ? -ev.deltaY : ev.deltaY;
  };
  // The menu's items keep their identity while their tab is unchanged, so an open menu isn't redrawn under the pointer.
  const itemCache = new Map<string, { key: string; item: MenuItem }>();
  const hiddenItems = createMemo(() =>
    p.tabs
      .filter((t) => out().includes(t.id))
      .map((t) => {
        const key = `${t.label}\u0000${t.icon ?? ''}\u0000${t.disabled ? 1 : 0}`;
        const known = itemCache.get(t.id);
        if (known?.key === key) return known.item;
        const item: MenuItem = { label: t.label, ...(t.icon ? { icon: t.icon } : {}), ...(t.disabled ? { disabled: true } : {}), run: () => choose(t.id) };
        itemCache.set(t.id, { key, item });
        return item;
      }),
  );

  const content = (t: TabItem) => (
    <>
      <Show when={t.icon}>{(n) => <Icon name={n()} size="sm" />}</Show>
      <span class="sp-tabset__label">{t.label}</span>
      <Show when={(t.count ?? 0) > 0}>
        <Count value={t.count!} />
      </Show>
    </>
  );

  const strip = () => (
    <div class="sp-tabset__strip" data-overflow={overflow() ? '' : undefined}>
      <TabsList ref={attach} class="sp-tabset__list" aria-label={p.label} onScroll={measure} onWheel={onWheel}>
        <For each={p.tabs}>
          {(t) => (
            <Show
              when={p.onClose}
              fallback={
                <TabsTab value={t.id} disabled={t.disabled} class="sp-tabset__tab" data-tab={t.id} ref={itemMenu(() => tabMenu(t), { label: `${t.label} actions` })}>
                  {content(t)}
                </TabsTab>
              }
            >
              <span
                class="sp-tabset__item"
                data-tab={t.id}
                ref={itemMenu(() => tabMenu(t), { label: `${t.label} actions` })}
                data-selected={current() === t.id ? '' : undefined}
                onKeyDown={(ev: KeyboardEvent) => {
                  if (ev.key !== 'Delete' || ev.altKey || ev.ctrlKey || ev.metaKey) return;
                  ev.preventDefault();
                  p.onClose?.(t.id);
                }}
                onMouseDown={(ev: MouseEvent) => ev.button === 1 && ev.preventDefault()}
                onAuxClick={(ev: MouseEvent) => {
                  if (ev.button !== 1) return;
                  ev.preventDefault();
                  p.onClose?.(t.id);
                }}
              >
                <TabsTab value={t.id} disabled={t.disabled} class="sp-tabset__tab">
                  {content(t)}
                </TabsTab>
                <button type="button" class="sp-tabset__close" tabindex={-1} aria-label={label(t)} title={label(t)} onClick={() => p.onClose?.(t.id)}>
                  <Icon name="close" size="sm" />
                </button>
              </span>
            </Show>
          )}
        </For>
      </TabsList>
      <Show when={overflow() && out().length > 0}>
        <span class="sp-tabset__more">
          <Menu items={hiddenItems()} icon="chevron-down" label="More tabs" />
        </span>
      </Show>
      <Show when={p.end}>
        <span class="sp-tabset__end">{p.end}</span>
      </Show>
    </div>
  );

  return (
    <div class="sp-tabset" data-part="tabs" data-variant={p.variant ?? 'tabs'} data-fill={p.fill ? '' : undefined} data-closable={p.onClose ? '' : undefined}>
      <Show
        when={p.tabs.length > 1 || p.onClose || p.end}
        fallback={
          <Show when={panels() && p.tabs[0]?.render}>
            {(r) => <div class="sp-tabset__panel">{r()()}</div>}
          </Show>
        }
      >
        <TabsRoot
          value={current() ?? null}
          activation={p.activation ?? 'automatic'}
          onValueChange={(v: string | null) => v !== null && choose(v)}
        >
          {strip()}
          <Show when={panels()}>
            <For each={p.tabs}>
              {(t) => (
                <Show when={t.render}>
                  {(r) => (
                    <TabsPanel value={t.id} keepMounted={p.keepMounted} class="sp-tabset__panel">
                      {r()()}
                    </TabsPanel>
                  )}
                </Show>
              )}
            </For>
          </Show>
        </TabsRoot>
      </Show>
    </div>
  );
});
