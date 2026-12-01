/// <reference lib="dom" />
// Navigation parts (spec/ui.md 5.8 to 5.13): the trail, the lens switch, the sidebar and the history
// arrows. Each draws what Nav computes (nav.trail(), nav.lenses(), nav.sidebar(), nav.stops()) and moves through
// the callbacks in it, so a shell passes the model and a playground can pass a made-up one.

import { For, Show, createMemo, createSignal } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { MenuContent, MenuItem as MenuEntry, Menu as MenuRoot, MenuTrigger } from '@ui-sdk/solid/menu';
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from '@ui-sdk/solid/segmented-control';
import { def } from './def.js';
import { Icon, IconButton, Menu } from './kit.js';
import { itemMenu } from './menus.js';
import { PointMenu } from './overlays.js';
import { Count } from './primitives.js';
import { sheetOr } from './phone.js';
import type { MenuItem, NavRow, NavSection } from './nav.js';

const DOT: Record<string, string> = { info: 'sp-dot--live', ok: 'sp-dot--ok', warn: 'sp-dot--warn', danger: 'sp-dot--error' };

/** A button that opens a list of rows to pick from: a crumb's siblings, a scope's switcher. */
function PickMenu(p: { rows: () => NavRow[]; label: string; trigger: (t: Record<string, unknown>) => JSX.Element }): JSX.Element {
  return (
    <MenuRoot presentation={sheetOr('popover')} onAction={(v: string) => setTimeout(() => p.rows()[Number(v)]?.open(), 0)}>
      <MenuTrigger render={p.trigger} />
      <MenuContent class="sp-ui sp-menu sp-pick" sideOffset={4} aria-label={p.label}>
        <For each={p.rows()}>
          {(r, i) => (
            <MenuEntry value={String(i())} label={r.label} class="sp-menu__item" data-current={r.current ? '' : undefined}>
              <Show when={r.icon}>{(n) => <Icon name={n()} size="sm" />}</Show>
              <span>{r.label}</span>
              <Show when={r.current}>
                <Icon name="check" size="sm" />
              </Show>
            </MenuEntry>
          )}
        </For>
      </MenuContent>
    </MenuRoot>
  );
}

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
                    <Show when={c.view}>
                      <span class="sp-trail__view">{c.view}</span>
                    </Show>
                  </span>
                }
              >
                <button type="button" class="sp-trail__link" onClick={() => c.go!()}>
                  <Show when={c.icon}>{(n) => <Icon name={n()} size="sm" />}</Show>
                  <span class="sp-trail__label">{c.label}</span>
                  <Show when={c.view}>
                    <span class="sp-trail__view">{c.view}</span>
                  </Show>
                </button>
              </Show>
              <Show when={c.siblings}>
                {(sib) => (
                  <PickMenu
                    rows={sib()}
                    label={`Switch ${c.noun ?? 'item'}`}
                    trigger={(t) => (
                      <button {...t} type="button" class="sp-trail__switch" aria-label={`Switch ${c.noun ?? 'item'}`} title={`Switch ${c.noun ?? 'item'}`}>
                        <Icon name="chevrons-up-down" size="sm" />
                      </button>
                    )}
                  />
                )}
              </Show>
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

export const LensSwitch = def('sparrow.lens-switch@1', (p) => {
  const shown = () => p.lenses.filter((l) => !l.hidden || l.current);
  const current = () => p.lenses.find((l) => l.current)?.id ?? null;
  return (
    <Show when={shown().length > 1}>
      <SegmentedControl
        class="sp-segmented sp-lenses"
        data-part="lens-switch"
        data-size="sm"
        value={current()}
        aria-label={p.label ?? 'Lens'}
        onValueChange={(v: string | null) => v !== null && v !== current() && p.lenses.find((l) => l.id === v)?.put()}
      >
        <SegmentedControlIndicator class="sp-segmented__indicator" />
        <For each={shown()}>
          {(l) => (
            <SegmentedControlItem value={l.id} class="sp-segmented__item sp-lens" data-hue={l.hue} title={l.key ? `${l.label} (${l.key})` : l.label}>
              <Show when={l.icon}>{(n) => <Icon name={n()} size="sm" />}</Show>
              <span>{l.label}</span>
            </SegmentedControlItem>
          )}
        </For>
      </SegmentedControl>
    </Show>
  );
});

const FOLD_KEY = 'sparrow.ui.unfolded';
const loadUnfolded = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(FOLD_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

/** The rows that show of a folded list: the first `limit`, and the current one wherever it is. */
export function foldRows(rows: readonly NavRow[], limit: number | undefined, open: boolean): { shown: NavRow[]; more: number } {
  if (open || limit === undefined || rows.length <= limit) return { shown: [...rows], more: 0 };
  const shown = rows.slice(0, limit);
  const cur = rows.findIndex((r) => r.current || r.within);
  if (cur >= limit) shown.push(rows[cur]!);
  return { shown, more: rows.length - shown.length };
}

export const NavSidebar = def('sparrow.nav-sidebar@1', (p) => {
  const [unfolded, setUnfolded] = createSignal(loadUnfolded());
  const toggle = (key: string) => {
    const next = unfolded().includes(key) ? unfolded().filter((k) => k !== key) : [...unfolded(), key];
    setUnfolded(next);
    try {
      localStorage.setItem(FOLD_KEY, JSON.stringify(next));
    } catch {
      // Kept for this page only.
    }
  };
  const sections = createMemo(() => [...(p.top ?? []), ...p.sidebar.sections]);

  function Rows(r: { rows: NavRow[]; limit?: number; fold: string; depth: number }): JSX.Element {
    const open = () => unfolded().includes(r.fold);
    const folded = () => foldRows(r.rows, r.limit, open());
    return (
      <ul class="sp-side__rows" data-depth={r.depth}>
        <For each={folded().shown}>{(row) => <Row row={row} fold={`${r.fold}/${row.id}`} depth={r.depth} />}</For>
        <Show when={folded().more > 0 || (open() && r.limit !== undefined && r.rows.length > r.limit)}>
          <li>
            <button type="button" class="sp-side__more" aria-expanded={open() ? 'true' : 'false'} onClick={() => toggle(r.fold)}>
              {open() ? 'Show fewer' : `Show ${folded().more} more`}
            </button>
          </li>
        </Show>
      </ul>
    );
  }

  function Row(r: { row: NavRow; fold: string; depth: number }): JSX.Element {
    const row = () => r.row;
    return (
      <li class="sp-side__item">
        <div
          class="sp-side__row"
          data-current={row().current ? '' : undefined}
          data-within={row().within ? '' : undefined}
          ref={itemMenu(() => row().menu ?? [], { label: `${row().label} actions` })}
        >
          <button type="button" class="sp-side__open" aria-current={row().current ? 'page' : undefined} onClick={() => row().open()}>
            <Show when={row().icon} fallback={<span class={['sp-dot', DOT[row().tone ?? ''] ?? 'sp-dot--idle']} />}>
              {(n) => (
                <span class="sp-side__icon">
                  <Icon name={n()} size="sm" />
                  <Show when={row().tone && row().tone !== 'neutral'}>
                    <span class={['sp-dot', 'sp-side__status', DOT[row().tone!]]} />
                  </Show>
                </span>
              )}
            </Show>
            <span class="sp-side__label">{row().label}</span>
            <Show when={row().count}>{(n) => <Count value={n()} />}</Show>
            <Show when={row().meta}>
              <span class="sp-side__meta">{row().meta}</span>
            </Show>
          </button>
          <Show when={row().menu?.length}>
            <span class="sp-side__menu">
              <Menu items={row().menu as MenuItem[]} label={`${row().label} actions`} />
            </span>
          </Show>
        </div>
        <Show when={row().entries?.length}>
          <Rows rows={row().entries!} limit={row().limit} fold={r.fold} depth={r.depth + 1} />
        </Show>
      </li>
    );
  }

  function Section(s: { section: NavSection }): JSX.Element {
    const sec = () => s.section;
    const fold = () => `${p.sidebar.key}/${sec().id}`;
    return (
      <section class="sp-side__section" data-section={sec().id}>
        <Show when={sec().title}>
          <h3 class="sp-side__heading" data-current={sec().current ? '' : undefined}>
            <Show when={sec().open} fallback={<span>{sec().title}</span>}>
              <button type="button" class="sp-side__heading-open" aria-current={sec().current ? 'page' : undefined} onClick={() => sec().open!()}>
                <Show when={sec().icon}>{(n) => <Icon name={n()} size="sm" />}</Show>
                <span>{sec().title}</span>
              </button>
            </Show>
          </h3>
        </Show>
        <Rows rows={sec().rows} limit={sec().limit} fold={fold()} depth={0} />
      </section>
    );
  }

  return (
    <nav class="sp-side" data-part="nav-sidebar" data-scope={p.sidebar.up ? '' : undefined} aria-label={p.label ?? 'Navigation'}>
      <Show when={p.sidebar.up}>
        {(u) => (
          <div class="sp-side__scope">
            <button type="button" class="sp-side__up" onClick={() => u().go()}>
              <Icon name="arrow-left" size="sm" />
              <span>{u().label}</span>
            </button>
            <div class="sp-side__title">
              <Show when={p.sidebar.icon}>{(n) => <Icon name={n()} />}</Show>
              <strong class="sp-side__name">{p.sidebar.title}</strong>
              <Show when={p.sidebar.switcher}>
                {(sw) => (
                  <PickMenu
                    rows={() => sw().rows}
                    label={`Switch ${sw().noun}`}
                    trigger={(t) => (
                      <button {...t} type="button" class="sp-side__switch" aria-label={`Switch ${sw().noun}`} title={`Switch ${sw().noun}`}>
                        <Icon name="chevrons-up-down" size="sm" />
                      </button>
                    )}
                  />
                )}
              </Show>
            </div>
          </div>
        )}
      </Show>
      {p.header}
      <For each={sections()}>{(s) => <Section section={s} />}</For>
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
    setAt({ x: box.left, y: box.bottom + 4, back: el, items: stops.map((s) => ({ label: s.view ? `${s.label}: ${s.view}` : s.label, ...(s.icon ? { icon: s.icon } : {}), run: s.go })) });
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
