/// <reference lib="dom" />
// The navigation parts (docs/ui.md 5.12): the only way a shell draws navigation. Each takes the model Nav computes (a
// level, its entries, a collection's state) and a `form` that says where it is drawn, so a custom shell or style
// overrides these and changes all of navigation at once.

import { For, Show, createEffect, createMemo, createSignal, untrack } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { MenuContent, MenuItem as MenuEntry, Menu as MenuRoot, MenuTrigger } from '@ui-sdk/solid/menu';
import { appearance } from './appearance.js';
import { cell } from './cell.js';
import { facetOptions, flatten, folderOf, type Item, type ItemGroup } from './collection.js';
import { Segmented } from './controls.js';
import { FilterBar, Rows, SelectionBar, Table } from './data.js';
import { def } from './def.js';
import { Button, Callout, Empty, Icon, IconButton, Menu } from './kit.js';
import { itemMenu } from './menus.js';
import type { Badge as BadgeValue, CollectionEntry, CollectionState, Entry, MenuItem, PageEntry, SectionEntry, SetEntry } from './nav.js';
import { phone, sheetOr } from './phone.js';
import { Avatar, Count, Tooltip } from './primitives.js';
import { foldToFit } from './rail-fold.js';
import type { Column, NavForm, RowItem } from './types.js';

const DOT: Record<string, string> = { info: 'sp-dot--live', ok: 'sp-dot--ok', warn: 'sp-dot--warn', danger: 'sp-dot--error' };
const narrow = (f: NavForm) => f === 'sidebar' || f === 'drawer';
const byId = (x: { id: string }) => x.id;
const entryKey = (e: Entry) => `${e.kind}:${e.id}`;

/** What a badge says, for a screen reader where the badge itself is hidden. */
const badgeText = (b?: BadgeValue): string | undefined => (b === undefined ? undefined : typeof b === 'number' ? String(b) : b.label);

/** A badge: a count, or a dot with its words for a state. */
function BadgeMark(p: { badge?: BadgeValue }): JSX.Element {
  return (
    <Show when={p.badge}>
      {(b) => (
        <Show when={typeof b() === 'number' ? (b() as number) : undefined} fallback={<span class={['sp-dot', 'sp-nav-badge', DOT[(b() as { tone: string }).tone] ?? 'sp-dot--idle']} role="img" aria-label={(b() as { label: string }).label} title={(b() as { label: string }).label} />}>
          {(n) => <Count value={n()} />}
        </Show>
      )}
    </Show>
  );
}

/** An item's mark: its avatar, else its icon, with its status as a dot. */
function ItemMark(p: { item: Item; size?: 'sm' | 'md' }): JSX.Element {
  return (
    <span class="sp-side__icon">
      <Show when={p.item.avatar} fallback={<Icon name={p.item.icon ?? 'file'} size={p.size === 'md' ? 'md' : 'sm'} />}>
        {(a) => <Avatar name={a().name} src={a().src} size={p.size === 'md' ? 'md' : 'xs'} kind="thing" decorative />}
      </Show>
      <Show when={p.item.status && p.item.status.tone !== 'neutral'}>
        <span class={['sp-dot', 'sp-side__status', DOT[p.item.status!.tone]]} />
      </Show>
    </span>
  );
}

/** A button that opens a collection's items to switch to one: a thing's siblings. */
export function SwitchMenu(p: { state: CollectionState; noun: string; class: string }): JSX.Element {
  const items = () => flatten(p.state.all());
  return (
    <MenuRoot presentation={sheetOr('popover')} onAction={(v: string) => setTimeout(() => { const it = items()[Number(v)]; if (it) p.state.open(it); }, 0)}>
      <MenuTrigger
        render={(t: Record<string, unknown>) => (
          <button {...t} type="button" class={p.class} aria-label={`Switch ${p.noun}`} title={`Switch ${p.noun}`}>
            <Icon name="chevrons-up-down" size="sm" />
          </button>
        )}
      />
      <MenuContent class="sp-ui sp-menu" sideOffset={4} aria-label={`Switch ${p.noun}`}>
        <For each={items()}>
          {(it, i) => (
            <MenuEntry value={String(i())} label={it.label} class="sp-menu__item" data-current={p.state.current() === it.id ? '' : undefined}>
              <ItemMark item={it} />
              <span>{it.label}</span>
              <Show when={p.state.current() === it.id}>
                <Icon name="check" size="sm" />
              </Show>
            </MenuEntry>
          )}
        </For>
      </MenuContent>
    </MenuRoot>
  );
}

// ---------- sections, entries, items ----------

export const NavSection = def('sparrow.nav-section@1', (p) => {
  const canFold = () => p.entry.fold !== 'never' && !p.entry.current && !!p.onFold;
  return (
    <section class="sp-side__section" data-section={p.entry.id} data-folded={p.folded ? '' : undefined}>
      <Show when={p.entry.label}>
        <h3 class="sp-side__heading" data-current={p.entry.current ? '' : undefined}>
          <Show when={canFold()} fallback={<span>{p.entry.label}</span>}>
            <button type="button" class="sp-side__fold" aria-expanded={p.folded ? 'false' : 'true'} onClick={() => p.onFold?.(!p.folded)}>
              <span>{p.entry.label}</span>
              <Icon name={p.folded ? 'chevron-right' : 'chevron-down'} size="sm" />
            </button>
          </Show>
        </h3>
      </Show>
      <Show when={!p.folded}>{p.children}</Show>
    </section>
  );
});

export const NavEntry = def('sparrow.nav-entry@1', (p) => {
  const e = () => p.entry;
  const go = () => {
    e().open();
    p.onPick?.();
  };
  return (
    <Show
      when={narrow(p.form)}
      fallback={
        <button
          type="button"
          class="sp-imm-tile"
          data-nav
          aria-current={e().current ? 'page' : undefined}
          onClick={go}
          ref={itemMenu(() => e().menu ?? [], { label: () => `${e().label} actions` })}
        >
          <span class="sp-imm-mark">
            <Icon name={e().icon ?? 'grid'} />
            <Show when={e().badge}>
              <span class="sp-imm-mark__badge" aria-hidden="true">
                <BadgeMark badge={e().badge} />
              </span>
            </Show>
          </span>
          <span class="sp-imm-tile__label">{e().label}</span>
          <Show when={badgeText(e().badge)}>{(t) => <span class="sp-sr-only">{t()}</span>}</Show>
        </button>
      }
    >
      <li class="sp-side__item">
        <div class="sp-side__row" data-current={e().current ? '' : undefined} data-within={e().within ? '' : undefined} ref={itemMenu(() => e().menu ?? [], { label: () => `${e().label} actions` })}>
          <button type="button" class="sp-side__open" aria-current={e().current ? 'page' : undefined} onClick={go}>
            <Show when={e().icon} fallback={<span class="sp-dot sp-dot--idle" />}>
              {(n) => (
                <span class="sp-side__icon">
                  <Icon name={n()} size="sm" />
                </span>
              )}
            </Show>
            <span class="sp-side__label">{e().label}</span>
            <BadgeMark badge={e().badge} />
          </button>
          <Show when={e().menu?.length}>
            <span class="sp-side__menu">
              <Menu items={e().menu as MenuItem[]} label={`${e().label} actions`} />
            </span>
          </Show>
        </div>
      </li>
    </Show>
  );
});

export const NavItem = def('sparrow.nav-item@1', (p) => {
  const it = () => p.item;
  const on = () => p.state.current() === it().id;
  const menu = () => p.state.itemMenu(it());
  const go = () => {
    p.state.open(it());
    p.onPick?.();
  };
  const renaming = () => p.state.renaming() === it().id;
  return (
    <Show
      when={narrow(p.form)}
      fallback={
        <button type="button" class="sp-imm-tile" data-nav aria-current={on() ? 'page' : undefined} onClick={go} ref={itemMenu(menu, { label: () => `Actions for ${it().label}` })}>
          <span class="sp-imm-mark" data-tone={it().status?.tone}>
            <Show when={it().avatar} fallback={<Icon name={it().icon ?? 'file'} />}>
              {(a) => <Avatar name={a().name} src={a().src} size="md" kind="thing" decorative />}
            </Show>
          </span>
          <span class="sp-imm-tile__label">{it().label}</span>
          <span class="sp-imm-tile__sub">{it().meta}</span>
        </button>
      }
    >
      <li class="sp-side__item">
        <div class="sp-side__row" data-current={on() ? '' : undefined} data-depth={p.depth ?? 0} ref={itemMenu(menu, { label: () => `Actions for ${it().label}` })}>
          <Show
            when={renaming()}
            fallback={
              <button type="button" class="sp-side__open" aria-current={on() ? 'page' : undefined} onClick={go}>
                <ItemMark item={it()} />
                <span class="sp-side__label">{it().label}</span>
                <Show when={it().dirty}>
                  <span class="sp-dot sp-dot--warn" title="Not saved" />
                </Show>
                <Show when={it().unread}>
                  {(u) => <Show when={typeof u() === 'number' ? (u() as number) : undefined} fallback={<span class="sp-dot sp-dot--live" title="Unread" />}>{(n) => <Count value={n()} />}</Show>}
                </Show>
                <Show when={it().meta}>
                  <span class="sp-side__meta">{it().meta}</span>
                </Show>
              </button>
            }
          >
            <input
              class="sp-input sp-side__rename"
              value={it().label}
              aria-label={`Rename ${it().label}`}
              ref={(el) => queueMicrotask(() => (el.focus(), el.select()))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') p.state.commitRename(it(), e.currentTarget.value);
                else if (e.key === 'Escape') {
                  e.preventDefault();
                  p.state.cancelRename();
                }
              }}
              onBlur={(e) => p.state.commitRename(it(), e.currentTarget.value)}
            />
          </Show>
          <Show when={menu().length && !renaming()}>
            <span class="sp-side__menu">
              <Menu items={menu()} label={`Actions for ${it().label}`} />
            </span>
          </Show>
        </div>
        <Show when={it().children?.length}>
          <ul class="sp-side__rows" data-depth={(p.depth ?? 0) + 1}>
            <For each={it().children} keyed={byId}>{(child) => <NavItem item={child()} state={p.state} form={p.form} depth={(p.depth ?? 0) + 1} onPick={p.onPick} />}</For>
          </ul>
        </Show>
      </li>
    </Show>
  );
});

// ---------- collections in the navigation ----------

/** The items that show of a folded list: the first `limit`, and the one shown wherever it is. */
export function foldItems(items: readonly Item[], limit: number, open: boolean, current?: string): { shown: Item[]; more: number } {
  if (open || items.length <= limit) return { shown: [...items], more: 0 };
  const shown = items.slice(0, limit);
  const cur = items.findIndex((i) => i.id === current);
  if (cur >= limit) shown.push(items[cur]!);
  return { shown, more: items.length - shown.length };
}

const unfoldedLists = cell<readonly string[]>([]);

export const NavCollection = def('sparrow.nav-collection@1', (p) => {
  const s = () => p.entry.state;
  const node = () => s().node();
  const acts = () => s().actions();
  const primary = () => acts().find((a) => a.primary) ?? undefined;
  const rest = () => acts().filter((a) => a !== primary());
  const folders = () => (node().filters ?? []).filter((f) => f.kind === 'folder');
  const [searching, setSearching] = createSignal(false);
  const open = () => unfoldedLists.get().includes(s().key);
  const toggle = () => unfoldedLists.set(open() ? unfoldedLists.peek().filter((k) => k !== s().key) : [...unfoldedLists.peek(), s().key]);
  const groups = () => s().groups();
  const List = (l: { items: Item[] }) => {
    const folded = () => foldItems(l.items, node().limit ?? 8, open() || !!s().query().text, s().current());
    return (
      <ul class="sp-side__rows" data-depth="1">
        <For each={folded().shown} keyed={byId}>{(it) => <NavItem item={it()} state={s()} form={p.form} depth={0} onPick={p.onPick} />}</For>
        <Show when={folded().more > 0 || (open() && l.items.length > (node().limit ?? 8))}>
          <li>
            <button type="button" class="sp-side__more" aria-expanded={open() ? 'true' : 'false'} onClick={toggle}>
              {open() ? 'Show fewer' : `Show ${folded().more} more`}
            </button>
          </li>
        </Show>
      </ul>
    );
  };
  return (
    <section class="sp-side__section sp-nav-coll" data-section={p.entry.id} data-part="nav-collection">
      <h3 class="sp-side__heading sp-nav-coll__head" data-current={p.entry.current ? '' : undefined}>
        <button type="button" class="sp-side__heading-open" aria-current={p.entry.current ? 'page' : undefined} onClick={() => (p.entry.open(), p.onPick?.())}>
          <Show when={p.entry.icon}>{(n) => <Icon name={n()} size="sm" />}</Show>
          <span>{p.entry.label}</span>
          <BadgeMark badge={p.entry.badge} />
        </button>
        <span class="sp-nav-coll__tools">
          <Show when={node().search}>
            <IconButton icon="search" size="sm" label={`Search ${p.entry.label}`} variant={searching() ? 'default' : 'ghost'} onClick={() => setSearching(!searching())} />
          </Show>
          <Show when={rest().length}>
            <Menu items={rest()} label={`${p.entry.label} actions`} />
          </Show>
          <Show when={primary()}>{(a) => <IconButton icon={a().icon ?? 'plus'} size="sm" label={a().label} onClick={() => a().run()} />}</Show>
        </span>
      </h3>
      <Show when={searching()}>
        <div class="sp-nav-coll__search">
          <input
            class="sp-input sp-input--sm"
            type="search"
            placeholder={typeof node().search === 'object' ? ((node().search as { placeholder?: string }).placeholder ?? `Find a ${node().noun}`) : `Find a ${node().noun}`}
            aria-label={`Search ${p.entry.label}`}
            value={s().query().text ?? ''}
            ref={(el) => queueMicrotask(() => el.focus())}
            onInput={(e) => s().setQuery({ text: e.currentTarget.value })}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                s().setQuery({ text: '' });
                setSearching(false);
              }
            }}
          />
        </div>
      </Show>
      <Show when={folders().length > 1}>
        <div class="sp-nav-coll__folders" role="group" aria-label={`${p.entry.label} folders`}>
          <For each={folders()}>
            {(f) => (
              <button
                type="button"
                class="sp-nav-coll__folder"
                aria-pressed={folderOf(node(), s().query())?.id === f.id ? 'true' : 'false'}
                onClick={() => s().setQuery({ folder: f.id })}
              >
                {f.label}
                <Show when={s().counts()[f.id]}>{(n) => <span class="sp-nav-coll__count">{n()}</span>}</Show>
              </button>
            )}
          </For>
        </div>
      </Show>
      <Show when={groups()} fallback={<List items={s().items()} />}>
        {(gs) => (
          <For each={gs()} keyed={byId}>
            {(g) => (
              <div class="sp-nav-coll__group" data-group={g().id}>
                <h4 class="sp-nav-coll__group-head">
                  <span>{g().label}</span>
                  <Show when={s().groupMenu(g()).length}>
                    <Menu items={s().groupMenu(g())} label={`${g().label} actions`} />
                  </Show>
                </h4>
                <List items={g().items} />
              </div>
            )}
          </For>
        )}
      </Show>
      <Show when={s().items().length === 0 && !s().loading()}>
        <p class="sp-side__empty">{s().error()?.title ?? (s().query().text ? `No ${node().noun} matches` : `No ${node().noun}s yet`)}</p>
      </Show>
    </section>
  );
});

export const NavSet = def('sparrow.nav-set@1', (p) => {
  const e = () => p.entry;
  return (
    <div class={['sp-nav-set', { 'sp-nav-set--list': narrow(p.form) }]} data-part="nav-set" role="tablist" aria-label={e().label}>
      <For each={e().items}>
        {(it) => (
          <div class="sp-nav-set__tab" role="presentation" data-active={e().active === it.id ? '' : undefined}>
            <button type="button" role="tab" class="sp-nav-set__open" aria-selected={e().active === it.id ? 'true' : 'false'} onClick={() => e().open(it)} ref={itemMenu(() => it.menu ?? [], { label: () => `Actions for ${it.label}` })}>
              <Show when={it.icon}>{(n) => <Icon name={n()} size="sm" />}</Show>
              <span class="sp-nav-set__label">{it.label}</span>
              <Show when={it.dirty}>
                <span class="sp-dot sp-dot--warn" title="Not saved" />
              </Show>
            </button>
            <Show when={e().close}>
              <button type="button" class="sp-nav-set__close" aria-label={`Close ${it.label}`} onClick={() => e().close!(it)}>
                <Icon name="x" size="sm" />
              </button>
            </Show>
          </div>
        )}
      </For>
    </div>
  );
});

// ---------- the level ----------

/** Draws the entries of a level in a narrow form: sections with their folds, then rows. Kept by id across moves. */
function NarrowEntries(p: { entries: Entry[]; form: NavForm; levelKey: string; onPick?: () => void }): JSX.Element {
  const [folds, setFolds] = createSignal<Record<string, boolean>>({});
  const foldedOf = (s: SectionEntry) => folds()[`${p.levelKey}/${s.id}`] ?? s.fold === 'closed';
  const setFold = (s: SectionEntry, f: boolean) => setFolds({ ...folds(), [`${p.levelKey}/${s.id}`]: f });
  const Section = (o: { entry: SectionEntry }) => (
    <NavSection entry={o.entry} form={p.form} folded={foldedOf(o.entry)} onFold={(f) => setFold(o.entry, f)}>
      <Loose entries={o.entry.entries} />
    </NavSection>
  );
  // An entry's key holds its kind, so the kind is read once: a new entry object of the same id redraws nothing.
  const One = (o: { entry: Entry }): JSX.Element => {
    const kind = untrack(() => (o.entry.kind === 'collection' && o.entry.show === 'inline' ? 'inline' : o.entry.kind));
    if (kind === 'section')
      return (
        <li class="sp-side__nest">
          <Section entry={o.entry as SectionEntry} />
        </li>
      );
    if (kind === 'set')
      return (
        <li>
          <NavSet entry={o.entry as SetEntry} form={p.form} />
        </li>
      );
    if (kind === 'inline')
      return (
        <li class="sp-side__nest">
          <NavCollection entry={o.entry as CollectionEntry} form={p.form} onPick={p.onPick} />
        </li>
      );
    return <NavEntry entry={o.entry as PageEntry | CollectionEntry} form={p.form} onPick={p.onPick} />;
  };
  function Loose(l: { entries: Entry[] }): JSX.Element {
    return (
      <ul class="sp-side__rows" data-depth="0">
        <For each={l.entries} keyed={entryKey}>{(e) => <One entry={e()} />}</For>
      </ul>
    );
  }
  // Top-level sections and inline collections draw as sections; loose entries between them as an untitled list.
  type Run = { key: string; loose?: Entry[]; entry?: SectionEntry | CollectionEntry };
  const runs = createMemo((): Run[] => {
    const out: Run[] = [];
    for (const e of p.entries) {
      if (e.kind === 'section' || (e.kind === 'collection' && e.show === 'inline')) out.push({ key: entryKey(e), entry: e });
      else {
        const last = out[out.length - 1];
        if (last?.loose) last.loose.push(e);
        else out.push({ key: `loose:${entryKey(e)}`, loose: [e] });
      }
    }
    return out;
  });
  return (
    <For each={runs()} keyed={(r: Run) => r.key}>
      {(r) => (
        <Show when={r().entry} fallback={<section class="sp-side__section"><Loose entries={r().loose!} /></section>}>
          {(v) => (
            <Show when={v().kind === 'collection' ? (v() as CollectionEntry) : undefined} fallback={<Section entry={v() as SectionEntry} />}>
              {(ce) => <NavCollection entry={ce()} form={p.form} onPick={p.onPick} />}
            </Show>
          )}
        </Show>
      )}
    </For>
  );
}

/** A shelf at home: a section's destinations, or an inline collection's items with its primary action. */
type Shelf = { id: string; label?: string; entries: Entry[]; small?: boolean; coll?: CollectionEntry };

const isInline = (e: Entry): e is CollectionEntry => e.kind === 'collection' && e.show === 'inline';

/**
 * The shelves of the home form: one per section, its inline collections each a shelf of their own named after them
 * (before the section's when they come first in it), and the hub's own screens last.
 */
export function homeShelves(entries: readonly Entry[]): Shelf[] {
  const out: Shelf[] = [];
  const loose = (e: Entry) => {
    const last = out[out.length - 1];
    if (last && !last.label && !last.coll) last.entries.push(e);
    else out.push({ id: `loose:${out.length}`, entries: [e] });
  };
  for (const e of entries) {
    if (isInline(e)) out.push({ id: e.id, label: e.label, entries: [], coll: e });
    else if (e.kind !== 'section') loose(e);
    else {
      const flat = flatEntries(e.entries);
      const first = flat.findIndex((x) => !isInline(x));
      const before = first < 0 ? flat : flat.slice(0, first);
      const rest = first < 0 ? [] : flat.slice(first);
      for (const c of before as CollectionEntry[]) out.push({ id: c.id, label: c.label, entries: [], coll: c });
      const own = rest.filter((x) => !isInline(x) && x.kind !== 'set');
      if (own.length) out.push({ id: e.id, label: e.label ?? (e.id === 'manage' ? 'Manage' : undefined), entries: own, small: e.id === 'manage' });
      for (const c of rest.filter(isInline)) out.push({ id: c.id, label: c.label, entries: [], coll: c });
    }
  }
  const manage = out.findIndex((s) => s.id === 'manage');
  if (manage >= 0) out.push(...out.splice(manage, 1));
  return out;
}

/** The home form: a shelf of tiles per section, and an inline collection's latest items as a shelf of their own. */
function HomeEntries(p: { entries: Entry[]; onPick?: () => void }): JSX.Element {
  const shelves = createMemo(() => homeShelves(p.entries));
  const CollShelf = (c: { entry: CollectionEntry }) => {
    const s = () => c.entry.state;
    const shown = () => foldItems(s().items(), s().node().limit ?? 8, false, s().current()).shown;
    const primary = () => s().actions().find((a) => a.primary);
    return (
      <>
        <For each={shown()} keyed={byId}>{(it) => <NavItem item={it()} state={s()} form="home" onPick={p.onPick} />}</For>
        <Show when={primary()}>
          {(a) => (
            <button type="button" class="sp-imm-tile sp-imm-tile--add" data-nav onClick={() => (a().run(), p.onPick?.())}>
              <span class="sp-imm-mark">
                <Icon name={a().icon ?? 'plus'} />
              </span>
              <span class="sp-imm-tile__label">{a().label}</span>
            </button>
          )}
        </Show>
      </>
    );
  };
  return (
    <For each={shelves()} keyed={byId}>
      {(shelf) => (
        <section class="sp-imm-shelf" data-section={shelf().id}>
          <Show when={shelf().label}>
            <h2>{shelf().label}</h2>
          </Show>
          <div class={['sp-imm-tiles', { 'sp-imm-tiles--small': !!shelf().small }]} role="list" aria-label={shelf().label}>
            <Show when={shelf().coll} fallback={<For each={shelf().entries} keyed={entryKey}>{(e) => <NavEntry entry={e() as PageEntry | CollectionEntry} form="home" onPick={p.onPick} />}</For>}>
              {(c) => <CollShelf entry={c()} />}
            </Show>
          </div>
        </section>
      )}
    </For>
  );
}

const flatEntries = (list: readonly Entry[]): Entry[] => list.flatMap((e) => (e.kind === 'section' ? flatEntries(e.entries) : [e]));

/** A run on the rail: a section's or an inline collection's tiles in a box, or a loose destination. */
type RailRun =
  | { key: string; group: ''; entry: PageEntry | CollectionEntry }
  | { key: string; group: string; label: string; icon?: string; tiles: (PageEntry | CollectionEntry)[]; coll?: CollectionEntry; holds: boolean };

/** The rail form: icon tiles at the start edge, each section a box that folds, least recently used first. */
function RailEntries(p: { entries: Entry[]; levelKey: string; label?: string }): JSX.Element {
  const onPhone = () => phone();
  const tipSide = () => (onPhone() ? 'bottom' : 'right');
  const runs = createMemo((): RailRun[] => {
    const out: RailRun[] = [];
    for (const e of p.entries) {
      if (e.kind === 'set') continue;
      if (e.kind === 'section') {
        const tiles = flatEntries(e.entries).filter((x): x is PageEntry | CollectionEntry => x.kind !== 'set' && x.kind !== 'section');
        out.push({ key: `s:${e.id}`, group: e.id, label: e.label ?? '', ...(e.icon ? { icon: e.icon } : {}), tiles, holds: e.current });
      } else if (e.kind === 'collection' && e.show === 'inline') {
        out.push({ key: `c:${e.id}`, group: e.id, label: e.label, ...(e.icon ? { icon: e.icon } : {}), tiles: [], coll: e, holds: e.current || e.within || !!e.state.current() });
      } else out.push({ key: `e:${e.id}`, group: '', entry: e });
    }
    return out;
  });
  const countOf = (r: RailRun) => ('entry' in r ? 1 : r.coll ? r.coll.state.items().length + (r.coll.state.actions().some((a) => a.primary) ? 1 : 0) : r.tiles.length);
  // A cell, not a signal: unfold sets it and fit reads it at once (kit/cell.ts).
  const folded = cell<ReadonlySet<string>>(new Set());
  const used = new Map<string, number>();
  let clock = 0;
  let room = 0;
  const tileLength = () => (untrack(() => appearance().get().labels) ? 64 : 44);
  const fit = (keep?: string) => {
    const list = untrack(runs).map((r) => ({ group: r.group, count: untrack(() => countOf(r)) }));
    const next = foldToFit(list, folded.peek(), room, used, new Set(keep ? [keep] : []), tileLength());
    if (next.size !== folded.peek().size) folded.set(next);
  };
  const unfold = (g: string) => {
    used.set(g, ++clock);
    const next = new Set(folded.peek());
    next.delete(g);
    folded.set(next);
    fit(g);
  };
  const fold = (g: string) => folded.set(new Set([...folded.peek(), g]));
  // The section of the entry shown is the one used last, and opens when a key or the palette picks one of its pages.
  createEffect(
    () => runs().find((r) => r.group && 'holds' in r && r.holds)?.group,
    (g) => {
      if (!g) return;
      used.set(g, ++clock);
      if (folded.peek().has(g)) unfold(g);
    },
  );
  createEffect(
    () => [runs().length, appearance().get().labels],
    () => fit(),
  );
  const [railEl, setRailEl] = createSignal<HTMLElement>();
  createEffect(railEl, (el) => {
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      room = onPhone() ? el.clientWidth - 16 : el.clientHeight - 32;
      fit();
    });
    ro.observe(el);
    return () => ro.disconnect();
  });
  const Tile = (t: { e: PageEntry | CollectionEntry; section?: string }) => (
    <Tooltip content={t.section ? `${t.e.label} · ${t.section}` : t.e.label} type="label" side={tipSide()} shortcut={t.e.key ? String(t.e.key) : undefined}>
      {(tp) => (
        <button
          {...tp}
          type="button"
          class="sp-imm-tab"
          data-nav
          aria-label={t.e.label}
          aria-current={t.e.current || t.e.within ? 'true' : undefined}
          onClick={() => t.e.open()}
          onFocus={(ev) => ev.currentTarget.matches(':focus-visible') && !t.e.current && t.e.open()}
        >
          <Icon name={t.e.icon ?? 'file'} />
          <span class="sp-imm-tab__label" aria-hidden="true">
            {t.e.label}
          </span>
          <Show when={t.e.badge}>
            <span class="sp-imm-tab__badge">
              <BadgeMark badge={t.e.badge} />
            </span>
          </Show>
        </button>
      )}
    </Tooltip>
  );
  const ItemTile = (t: { it: Item; state: CollectionState; section: string }) => (
    <Tooltip content={`${t.it.label} · ${t.section}`} type="label" side={tipSide()}>
      {(tp) => (
        <button
          {...tp}
          type="button"
          class="sp-imm-tab"
          data-nav
          aria-label={t.it.label}
          aria-current={t.state.current() === t.it.id ? 'true' : undefined}
          onClick={() => t.state.open(t.it)}
          ref={itemMenu(() => t.state.itemMenu(t.it), { label: () => `Actions for ${t.it.label}` })}
        >
          <Show when={t.it.avatar} fallback={<Icon name={t.it.icon ?? 'file'} />}>
            {(a) => <Avatar name={a().name} src={a().src} size="sm" kind="thing" decorative />}
          </Show>
          <span class="sp-imm-tab__label" aria-hidden="true">
            {t.it.label}
          </span>
        </button>
      )}
    </Tooltip>
  );
  return (
    <nav class="sp-imm-rail sp-imm-rail--start" aria-label={p.label ?? 'Pages'} data-part="nav-level" data-form="rail" ref={setRailEl}>
      <For each={runs()} keyed={(r) => r.key}>
        {(r) => {
          const run = r;
          return (
            <Show when={run().group ? run() : undefined} fallback={<Tile e={(run() as Extract<RailRun, { group: '' }>).entry} />}>
              {(g) => {
                const box = () => g() as Extract<RailRun, { label: string }>;
                return (
                  <Show
                    when={!folded.get().has(box().group)}
                    fallback={
                      <Tooltip content={box().label} type="label" side={tipSide()}>
                        {(tp) => (
                          <button
                            {...tp}
                            type="button"
                            class="sp-imm-tab sp-imm-tab--folder"
                            data-nav
                            aria-label={box().label}
                            aria-expanded="false"
                            aria-current={box().holds ? 'true' : undefined}
                            onClick={() => unfold(box().group)}
                          >
                            <span class="sp-imm-folder" aria-hidden="true">
                              <For each={box().coll ? box().coll!.state.items().slice(0, 4) : box().tiles.slice(0, 4)}>{(x) => <Icon name={x.icon ?? 'file'} />}</For>
                            </span>
                            <span class="sp-imm-tab__label" aria-hidden="true">
                              {box().label}
                            </span>
                          </button>
                        )}
                      </Tooltip>
                    }
                  >
                    <div class="sp-imm-rail__group" role="group" aria-label={box().label}>
                      <Tooltip content={`Fold ${box().label}`} type="label" side={tipSide()}>
                        {(tp) => (
                          <button {...tp} type="button" class="sp-imm-rail__fold" data-nav aria-label={`Fold ${box().label}`} aria-expanded="true" onClick={() => fold(box().group)}>
                            <Icon name={onPhone() ? 'chevron-left' : 'chevron-up'} size="sm" />
                          </button>
                        )}
                      </Tooltip>
                      <Show when={box().coll} fallback={<For each={box().tiles} keyed={entryKey}>{(t) => <Tile e={t()} section={box().label} />}</For>}>
                        {(ce) => (
                          <>
                            <For each={ce().state.items()} keyed={byId}>{(it) => <ItemTile it={it()} state={ce().state} section={box().label} />}</For>
                            <Show when={ce().state.actions().find((a) => a.primary)}>
                              {(a) => (
                                <Tooltip content={a().label} type="label" side={tipSide()}>
                                  {(tp) => (
                                    <button {...tp} type="button" class="sp-imm-tab sp-imm-tab--add" data-nav aria-label={a().label} onClick={() => a().run()}>
                                      <Icon name={a().icon ?? 'plus'} />
                                    </button>
                                  )}
                                </Tooltip>
                              )}
                            </Show>
                          </>
                        )}
                      </Show>
                    </div>
                  </Show>
                );
              }}
            </Show>
          );
        }}
      </For>
    </nav>
  );
}

export const NavLevel = def('sparrow.nav-level@1', (p) => {
  const lv = () => p.level;
  return (
    <Show
      when={narrow(p.form)}
      fallback={
        <Show when={p.form === 'home'} fallback={<RailEntries entries={lv().entries} levelKey={lv().key} label={p.label} />}>
          <div class="sp-nav-home" data-part="nav-level" data-form="home">
            <HomeEntries entries={lv().entries} onPick={p.onPick} />
          </div>
        </Show>
      }
    >
      <nav class="sp-side" data-part="nav-level" data-form={p.form} data-scope={lv().up ? '' : undefined} aria-label={p.label ?? 'Navigation'}>
        <Show when={lv().up}>
          {(u) => (
            <div class="sp-side__scope">
              <button type="button" class="sp-side__up" onClick={() => (u().go(), p.onPick?.())}>
                <Icon name="arrow-left" size="sm" />
                <span>{u().label}</span>
              </button>
              <div class="sp-side__title">
                <Show when={lv().icon}>{(n) => <Icon name={n()} />}</Show>
                <strong class="sp-side__name">{lv().title}</strong>
                <Show when={lv().switcher}>{(sw) => <SwitchMenu state={sw().collection} noun={sw().noun} class="sp-side__switch" />}</Show>
              </div>
            </div>
          )}
        </Show>
        {p.header}
        <Show when={lv().key} keyed>
          {(k) => <NarrowEntries entries={lv().entries} form={p.form} levelKey={k} onPick={p.onPick} />}
        </Show>
      </nav>
    </Show>
  );
});

// ---------- a collection as a page's body ----------

export const CollectionQuery = def('sparrow.collection-query@1', (p) => {
  const s = () => p.state;
  const node = () => s().node();
  const folders = () => (node().filters ?? []).filter((f) => f.kind === 'folder');
  const facets = () => (node().filters ?? []).filter((f): f is Extract<typeof f, { kind: 'facet' }> => f.kind === 'facet');
  const toggles = () => (node().filters ?? []).filter((f): f is Extract<typeof f, { kind: 'toggle' }> => f.kind === 'toggle');
  const defs = () => [
    ...facets().map((f) => ({ key: f.id, label: f.label, options: facetOptions(s().all(), f), ...(f.multi === false ? { single: true } : {}) })),
    ...(toggles().length ? [{ key: '\u0000toggles', label: 'Show', options: toggles().map((t) => ({ value: t.id, label: t.label })) }] : []),
  ];
  const value = () => ({ ...(s().query().facets ?? {}), ...(toggles().length ? { '\u0000toggles': s().query().toggles ?? [] } : {}) });
  const onChange = (v: Record<string, string[]>) => {
    const { '\u0000toggles': t, ...f } = v;
    s().setQuery({ facets: f, ...(t ? { toggles: t } : {}) });
  };
  const sortItems = (): MenuItem[] => {
    const q = s().query().sort;
    const keys = [{ key: 'label', label: 'Name' }, ...(node().sort ?? [])];
    return [
      { label: 'Their own order', icon: !q ? 'check' : undefined, run: () => s().setQuery({ sort: null }) },
      ...keys.map((k) => ({
        label: q?.key === k.key ? `${k.label} (${q.dir === 'asc' ? 'ascending' : 'descending'})` : k.label,
        ...(q?.key === k.key ? { icon: 'check' } : {}),
        run: () => s().setQuery({ sort: { key: k.key, dir: q?.key === k.key && q.dir === 'asc' ? 'desc' : 'asc' } }),
      })),
    ];
  };
  const groupMenu = (): MenuItem[] => [
    { label: 'No grouping', ...(!s().query().group ? { icon: 'check' } : {}), run: () => s().setQuery({ group: undefined }) },
    ...(node().groupBy ?? []).map((g) => ({ label: g.label, ...(s().query().group === g.id ? { icon: 'check' } : {}), run: () => s().setQuery({ group: g.id }) })),
  ];
  const hasAny = () => !!node().search || folders().length > 1 || defs().length > 0 || !!node().sort?.length || !!node().groupBy?.length;
  return (
    <Show when={hasAny()}>
      <div class={['sp-coll-query', { 'sp-coll-query--compact': p.form === 'compact' }]} data-part="collection-query">
        <Show when={folders().length > 1}>
          <Segmented
            size="sm"
            label="Folders"
            value={folderOf(node(), s().query())?.id}
            options={folders().map((f) => ({ value: f.id, label: s().counts()[f.id] ? `${f.label} ${s().counts()[f.id]}` : f.label, ...(f.icon ? { icon: f.icon } : {}) }))}
            onChange={(v) => s().setQuery({ folder: v })}
          />
        </Show>
        <FilterBar
          filters={defs()}
          value={value()}
          onChange={onChange}
          {...(node().search ? { search: { value: s().query().text ?? '', onChange: (t: string) => s().setQuery({ text: t }), placeholder: typeof node().search === 'object' ? ((node().search as { placeholder?: string }).placeholder ?? `Find a ${node().noun}`) : `Find a ${node().noun}` } } : {})}
          end={
            <>
              <Show when={node().groupBy?.length}>
                <Menu items={groupMenu()} label="Group by" icon="layers" />
              </Show>
              <Show when={node().sort?.length}>
                <Menu items={sortItems()} label="Sort" icon="arrow-down-up" />
              </Show>
            </>
          }
        />
      </div>
    </Show>
  );
});

/** The default columns of a collection with none: the name, then its meta and state. */
const defaultColumns: Column<Item>[] = [
  { key: 'label', title: 'Name', value: (it) => it.label },
  { key: 'meta', title: 'Details', value: (it) => it.meta ?? '' },
];

export const Collection = def('sparrow.collection@1', (p) => {
  const s = () => p.state;
  const node = () => s().node();
  const sel = () => [...s().selected()];
  const selectable = () => (s().bulk().length > 0 ? true : undefined);
  const empty = () => (
    <Empty
      title={s().query().text ? `No ${node().noun} matches` : `No ${node().noun}s yet`}
      actions={s().actions().find((a) => a.primary) ? <Button variant="primary" onClick={() => s().actions().find((a) => a.primary)!.run()}>{s().actions().find((a) => a.primary)!.label}</Button> : undefined}
    />
  );
  const rowItem = (it: Item): RowItem => ({
    id: it.id,
    label: it.label,
    ...(it.meta ? { sub: it.meta } : {}),
    ...(it.avatar ? { avatar: it.avatar } : { icon: it.icon ?? 'file' }),
    ...(it.status ? { tone: it.status.tone } : {}),
    onOpen: () => s().open(it),
    menu: s().itemMenu(it),
  });
  const Tiles = (t: { items: Item[] }) => (
    <Show
      when={s().error()}
      fallback={
        <Show when={t.items.length || s().loading()} fallback={empty()}>
          <div class="sp-imm-tiles" role="list" aria-label={p.label ?? node().label}>
            <For each={t.items}>{(it) => <NavItem item={it} state={s()} form="home" />}</For>
          </div>
        </Show>
      }
    >
      {(e) => (
        <Callout tone="danger" title={e().title} actions={e().retry ? <Button size="sm" onClick={() => e().retry!()}>Retry</Button> : undefined}>
          {e().detail}
        </Callout>
      )}
    </Show>
  );
  const Body = (b: { items: Item[]; group?: ItemGroup }) => (
    <Show
      when={p.form === 'table'}
      fallback={
        <Show when={p.form === 'tiles' || p.form === 'board'} fallback={<Rows items={b.items.map(rowItem)} label={b.group?.label ?? p.label ?? node().label} selected={selectable() && sel()} onSelect={selectable() && ((ids: string[]) => s().select(ids))} empty={empty()} loading={s().loading()} error={s().error()} />}>
          <Tiles items={b.items} />
        </Show>
      }
    >
      <Table
        rows={b.items}
        key={(it: Item) => it.id}
        columns={node().columns ?? defaultColumns}
        onOpen={(it: Item) => s().open(it)}
        menu={(it: Item) => s().itemMenu(it)}
        label={b.group?.label ?? p.label ?? node().label}
        persist={p.persist ?? node().id}
        empty={empty()}
        loading={s().loading()}
        error={s().error()}
        {...(selectable() ? { selected: sel(), onSelect: (ids: string[]) => s().select(ids) } : {})}
        {...(s().reorder && !s().query().sort ? { onReorder: (ids: string[]) => s().reorder!(ids) } : {})}
      />
    </Show>
  );
  return (
    <div class={['sp-coll', `sp-coll--${p.form}`]} data-part="collection">
      <CollectionQuery state={s()} form="bar" />
      <SelectionBar count={sel().length} actions={s().bulk()} onClear={() => s().select([])} noun={(n) => (n === 1 ? `1 ${node().noun} selected` : `${n} ${node().noun}s selected`)} />
      <Show when={s().groups()} fallback={<Body items={s().items()} />}>
        {(gs) => (
          <div class={['sp-coll__groups', { 'sp-coll__board': p.form === 'board' }]}>
            <For each={gs()}>
              {(g) => (
                <section class="sp-coll__group" data-group={g.id}>
                  <header class="sp-coll__group-head">
                    <h3>{g.label}</h3>
                    <span class="sp-coll__group-count">{g.items.length}</span>
                    <Show when={s().groupMenu(g).length}>
                      <Menu items={s().groupMenu(g)} label={`${g.label} actions`} />
                    </Show>
                  </header>
                  <Body items={g.items} group={g} />
                </section>
              )}
            </For>
          </div>
        )}
      </Show>
    </div>
  );
});
