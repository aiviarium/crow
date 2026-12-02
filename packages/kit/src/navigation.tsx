/// <reference lib="dom" />
// The trail and the history arrows (docs/ui.md 5.7 and 5.8). Each draws what Nav computes (nav.trail(), nav.stops())
// and moves through the callbacks in it, so a shell passes the model and a playground can pass a made-up one. The
// levels, sections, entries and collections are in nav-parts.tsx.

import { For, Show, createSignal } from 'solid-js';
import { def } from './def.js';
import { Icon, IconButton } from './kit.js';
import type { MenuItem } from './nav.js';
import { SwitchMenu } from './nav-parts.js';
import { PointMenu } from './overlays.js';

export const Trail = def('sparrow.trail@1', (p) => {
  const last = () => p.crumbs[p.crumbs.length - 1];
  const up = () => [...p.crumbs].reverse().find((c) => c.go);
  return (
    <nav class="sp-trail" data-part="trail" aria-label={p.label ?? 'Trail'}>
      <Show when={up()}>
        {(u) => (
          <span class="sp-trail__back">
            <IconButton icon="arrow-left" label={`Back to ${u().label}`} size="sm" onClick={() => u().go!()} />
          </span>
        )}
      </Show>
      <ol class="sp-trail__list">
        <For each={p.crumbs}>
          {(c) => (
            <li class="sp-trail__crumb" data-current={c.current ? '' : undefined}>
              <Show
                when={c.go}
                fallback={
                  <span class="sp-trail__here" aria-current="page">
                    <Show when={c.icon}>{(n) => <Icon name={n()} size="sm" />}</Show>
                    <span class="sp-trail__label">{c.label}</span>
                  </span>
                }
              >
                <button type="button" class="sp-trail__link" onClick={() => c.go!()}>
                  <Show when={c.icon}>{(n) => <Icon name={n()} size="sm" />}</Show>
                  <span class="sp-trail__label">{c.label}</span>
                </button>
              </Show>
              <Show when={c.siblings}>{(sib) => <SwitchMenu state={sib()} noun={c.noun ?? 'item'} class="sp-trail__switch" />}</Show>
            </li>
          )}
        </For>
      </ol>
      <span class="sp-trail__title" aria-hidden="true">
        {last()?.label}
      </span>
    </nav>
  );
});

export const HistoryArrows = def('sparrow.history-arrows@1', (p) => {
  const [at, setAt] = createSignal<{ x: number; y: number; items: MenuItem[]; back?: HTMLElement | null }>();
  const list = (ev: MouseEvent, which: 'behind' | 'ahead') => {
    const stops = p[which];
    if (stops.length === 0) return;
    ev.preventDefault();
    const el = ev.currentTarget as HTMLElement;
    const box = el.getBoundingClientRect();
    setAt({ x: box.left, y: box.bottom + 4, back: el, items: stops.map((s) => ({ label: s.label, ...(s.icon ? { icon: s.icon } : {}), run: s.go })) });
  };
  return (
    <span class="sp-history" data-part="history-arrows">
      <span onContextMenu={(e) => list(e, 'behind')}>
        <IconButton icon="arrow-left" size="sm" label="Back" shortcut="mod+[" disabled={p.behind.length === 0} onClick={() => p.onBack()} />
      </span>
      <span onContextMenu={(e) => list(e, 'ahead')}>
        <IconButton icon="arrow-right" size="sm" label="Forward" shortcut="mod+]" disabled={p.ahead.length === 0} onClick={() => p.onForward()} />
      </span>
      <PointMenu at={at()} onClose={() => setAt(undefined)} label="History" />
    </span>
  );
});
