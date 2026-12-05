/// <reference lib="dom" />
// The navigation parts. Each takes the model Nav computes and a `form` that says where it is drawn, so overriding
// them restyles all of a shell's navigation at once.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ButtonHTMLAttributes, type ComponentType, type ReactNode } from 'react';
import { Menu as BaseMenu } from '@base-ui/react/menu';
import { useAppearance } from './appearance.js';
import { cell, useCell } from './cell.js';
import { cx } from './common.js';
import { facetOptions, flatten, folderOf, formFor, groupingOf, type CollectionForm, type Item, type ItemGroup, type ItemMark } from './collection.js';
import { Board } from './board.js';
import { Segmented } from './controls.js';
import { FilterBar, Rows, SelectionBar, Table } from './data.js';
import { def } from './def.js';
import { Badge, Button, Callout, Empty, Icon, IconButton, Menu, State } from './kit.js';
import { itemMenu } from './menus.js';
import { ArrangeLevel, slotData } from './arrange.js';
import { useCollection, type Badge as BadgeValue, type CollectionEntry, type CollectionState, type Entry, type MenuItem, type PageEntry, type SectionEntry, type SetEntry } from './nav.js';
import { positionerStyle, usePhone } from './phone.js';
import { Avatar, Count, Tooltip } from './primitives.js';
import { foldToFit } from './rail-fold.js';
import type { BoardCard, BoardColumn, BoardDrop, Column, NavForm, RowItem, TableProps } from './types.js';

const DOT: Record<string, string> = { info: 'sp-dot--live', ok: 'sp-dot--ok', warn: 'sp-dot--warn', danger: 'sp-dot--error' };
const narrow = (f: NavForm) => f === 'sidebar' || f === 'drawer';
const entryKey = (e: Entry) => `${e.kind}:${e.id}`;

/** What a badge says, for a screen reader where the badge itself is hidden. */
export const badgeText = (b?: BadgeValue): string | undefined => (b === undefined ? undefined : typeof b === 'number' ? String(b) : b.label);

/** A badge: a count, or a dot with its words for a state. */
export function BadgeMark(p: { badge?: BadgeValue }): ReactNode {
  const b = p.badge;
  if (!b) return null;
  if (typeof b === 'number') return <Count value={b} />;
  return <span className={cx('sp-dot', 'sp-nav-badge', DOT[b.tone] ?? 'sp-dot--idle')} role="img" aria-label={b.label} />;
}

/** A place's tip: its name, with the words of a badge drawn as a dot. */
const entryTip = (e: { label: string; badge?: BadgeValue }): string => (e.badge && typeof e.badge === 'object' ? `${e.label} · ${e.badge.label}` : e.label);

/** An item's mark: its avatar, else its icon, with its status as a dot. */
/** An item's leading mark: its picture or icon, with its state as a dot on it. */
function ItemLead(p: { item: Item; size?: 'sm' | 'md' }): ReactNode {
  return (
    <span className="sp-side__icon">
      {p.item.avatar ? (
        <Avatar name={p.item.avatar.name} src={p.item.avatar.src} size={p.size === 'md' ? 'md' : 'xs'} kind="thing" decorative />
      ) : (
        <Icon name={p.item.icon ?? 'file'} size={p.size === 'md' ? 'md' : 'sm'} />
      )}
      {p.item.status && p.item.status.tone !== 'neutral' && <span className={cx('sp-dot', 'sp-side__status', DOT[p.item.status.tone])} />}
    </span>
  );
}

/** An item's suffixes: each an icon and a value, its label the words for a screen reader. */
export function ItemMarks(p: { marks: readonly ItemMark[] }): ReactNode {
  // A count of nothing isn't drawn: indicators show the unusual. Its words stay in the tip.
  return p.marks.filter((m) => m.value !== 0).map((m) => (
    <span key={m.label} className="sp-item-mark" data-tone={m.tone}>
      {m.icon && <Icon name={m.icon} size="sm" />}
      {m.value !== undefined && <span aria-hidden="true">{m.value}</span>}
      <span className="sp-sr-only">{m.label}</span>
    </span>
  ));
}

/** Whether a line of text is cut short where it is drawn. */
const cut = (el: Element | null | undefined): boolean => !!el && el.scrollWidth > el.clientWidth + 1;

/** What a form draws of an item, so its tip holds only the rest. */
interface ItemDrawn {
  description?: Element | null;
  meta?: Element | null;
  /** The form draws the item's badges and its state's word. */
  badges?: boolean;
}

/**
 * An item's tip: its name, then what its form leaves out or cuts short (lines that don't fit, the words of its marks,
 * the state and facts it has no room for).
 */
export function itemTip(it: Item, drawn: ItemDrawn): ReactNode {
  const description = it.description && (!drawn.description || cut(drawn.description)) ? it.description : undefined;
  // Marks are drawn as icons, so their words are the tip's.
  const meta = [it.meta && (!drawn.meta || cut(drawn.meta)) ? it.meta : '', ...(it.marks ?? []).map((m) => m.label)].filter(Boolean).join(' · ') || undefined;
  const status = !drawn.badges && it.status?.label ? it.status : undefined;
  const badges = drawn.badges ? [] : (it.badges ?? []);
  const facts = it.facts ?? [];
  const unread = it.unread !== undefined && it.unread !== false && it.unread !== 0;
  return (
    <div className="sp-tip-card">
      <div className="sp-tip-card__head">
        <span className="sp-tip-card__title">{it.label}</span>
        {meta && <span className="sp-tip-card__meta">{meta}</span>}
      </div>
      {description && <div className="sp-tip-card__text">{description}</div>}
      {status || badges.length > 0 || it.dirty || unread ? (
        <div className="sp-tip-card__marks">
          {status && <State tone={status.tone}>{status.label}</State>}
          {it.dirty && <State tone="warn">Not saved</State>}
          {unread && <State tone="info">{typeof it.unread === 'number' ? `${it.unread} unread` : 'Unread'}</State>}
          {badges.map((b) => (
            <Badge key={b.label} {...(b.tone ? { tone: b.tone } : {})}>
              {b.label}
            </Badge>
          ))}
        </div>
      ) : null}
      {facts.length > 0 && (
        <dl className="sp-tip-card__facts">
          {facts.map((f) => (
            <div key={f.label}>
              <dt>{f.label}</dt>
              <dd>{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

/** A button that opens a collection's items to switch to one: a thing's siblings. */
export function SwitchMenu(p: { state: CollectionState; noun: string; className?: string; class?: string }): ReactNode {
  const s = useCollection(p.state);
  const onPhone = usePhone();
  const items = flatten(s.all());
  return (
    <BaseMenu.Root>
      <BaseMenu.Trigger type="button" className={p.className ?? p.class} aria-label={`Switch ${p.noun}`} data-tip={`Switch ${p.noun}`}>
        <Icon name="chevrons-up-down" size="sm" />
      </BaseMenu.Trigger>
      <BaseMenu.Portal>
        <BaseMenu.Positioner sideOffset={4} style={positionerStyle(onPhone)}>
          <BaseMenu.Popup className="sp-ui sp-menu" data-presentation={onPhone ? 'sheet' : 'popover'} aria-label={`Switch ${p.noun}`}>
            {items.map((it) => (
              <BaseMenu.Item
                key={it.id}
                label={it.label}
                className="sp-menu__item"
                data-slot="menu-item"
                data-current={s.current() === it.id ? '' : undefined}
                onClick={() => setTimeout(() => s.open(it), 0)}
              >
                <ItemLead item={it} />
                <span>{it.label}</span>
                {s.current() === it.id && <Icon name="check" size="sm" />}
              </BaseMenu.Item>
            ))}
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  );
}

// ---------- sections, entries, items ----------


export const NavSection = def('sparrow.nav-section@1', (p) => {
  // The section with the current page folds like any other, so headings look the same wherever the person is.
  const canFold = p.entry.fold !== 'never' && !!p.onFold;
  return (
    <section className="sp-side__section" data-section={p.entry.id} data-folded={p.folded ? '' : undefined}>
      {p.entry.label && (
        <h3 className="sp-side__heading" data-current={p.entry.current ? '' : undefined} {...slotData(p.entry.slot)}>
          {canFold ? (
            <button type="button" className="sp-side__fold" aria-expanded={p.folded ? 'false' : 'true'} data-tip={p.folded ? `Show ${p.entry.label}` : `Fold ${p.entry.label}`} onClick={() => p.onFold?.(!p.folded)}>
              <span>{p.entry.label}</span>
              <Icon name={p.folded ? 'chevron-right' : 'chevron-down'} size="sm" />
            </button>
          ) : (
            <span>{p.entry.label}</span>
          )}
        </h3>
      )}
      {!p.folded && p.children}
    </section>
  );
});

export const NavEntry = def('sparrow.nav-entry@1', (p) => {
  const e = p.entry;
  const go = () => {
    e.open();
    p.onPick?.();
  };
  const entryRef = useRef(e);
  entryRef.current = e;
  const attachMenu = useCallback((el: HTMLElement | null) => {
    if (el) itemMenu(() => entryRef.current.menu ?? [], { label: () => `${entryRef.current.label} actions` })(el);
  }, []);

  if (!narrow(p.form)) {
    const bt = badgeText(e.badge);
    return (
      <button type="button" className="sp-imm-tile" data-nav="" aria-current={e.current ? 'page' : undefined} data-tip={entryTip(e)} data-tip-side="bottom" onClick={go} ref={attachMenu} {...slotData(e.slot)}>
        <span className="sp-imm-mark">
          <Icon name={e.icon ?? 'grid'} />
          {e.badge !== undefined && (
            <span className="sp-imm-mark__badge" aria-hidden="true">
              <BadgeMark badge={e.badge} />
            </span>
          )}
        </span>
        <span className="sp-imm-tile__label">{e.label}</span>
        {bt && <span className="sp-sr-only">{bt}</span>}
      </button>
    );
  }
  // A collection with a page of its own folds out under its row in the side bar: its items, so they open from here. A
  // subject with pages of its own folds out its pages, as a folder does: the side bar never drills into it.
  const subject = p.form === 'sidebar' && e.kind !== 'collection' && !!e.inner;
  const folds = (e.kind === 'collection' && e.show === 'own' && p.form === 'sidebar') || subject;
  const foldKey = e.kind === 'collection' ? (folds ? e.state.key : '') : `subject:${e.id}`;
  // Only a collection whose items go somewhere folds out: a list of grants or units opens nothing, so its row only
  // opens its page.
  const leads = useLeads(folds && e.kind === 'collection' ? e.state : undefined) || subject;
  const foldMap = useCell(foldedOut);
  const holds = e.current || !!e.within;
  const out = leads && (foldMap[foldKey] ?? holds);
  // Going to it or to something in it folds it out again, whatever was chosen before.
  useEffect(() => {
    if (!folds || !holds || foldedOut.peek()[foldKey] === undefined) return;
    const { [foldKey]: _, ...rest } = foldedOut.peek();
    foldedOut.set(rest);
  }, [folds, holds, foldKey]);
  return (
    <li className="sp-side__item" data-open={folds ? (out ? 'true' : 'false') : undefined}>
      <div className="sp-side__row" data-tip-box="" data-current={e.current ? '' : undefined} data-within={e.within ? '' : undefined} data-twist={leads ? '' : undefined} ref={attachMenu} {...slotData(e.slot)}>
        <button type="button" className="sp-side__open" aria-current={e.current ? 'page' : undefined} data-tip={entryTip(e)} data-tip-side="right" data-tip-keys={e.key ? `mod+${e.key}` : undefined} onClick={go}>
          {e.icon ? (
            <span className="sp-side__icon">
              <Icon name={e.icon} size="sm" />
            </span>
          ) : (
            <span className="sp-dot sp-dot--idle" />
          )}
          <span className="sp-side__label">{e.label}</span>
          <BadgeMark badge={e.badge} />
          {e.kind !== 'collection' && e.drills && !subject ? (
            <span className="sp-side__drill" aria-hidden="true">
              <Icon name="chevron-right" size="sm" />
            </span>
          ) : null}
        </button>
        {/* Right after the label, as a tree's disclosure: the open button's overlay keeps the rest of the row its own. */}
        {leads && (
          <button
            type="button"
            className="sp-side__twist"
            aria-expanded={out ? 'true' : 'false'}
            aria-label={out ? `Fold ${e.label}` : `Show ${e.label}`}
            data-tip={out ? `Fold ${e.label}` : `Show ${e.label}`}
            onClick={() => foldedOut.set({ ...foldedOut.peek(), [foldKey]: !out })}
          >
            <Icon name="chevron-right" size="sm" />
          </button>
        )}
        {e.menu && e.menu.length > 0 && (
          <span className="sp-side__menu">
            <Menu items={e.menu as MenuItem[]} label={`${e.label} actions`} />
          </span>
        )}
      </div>
      {out && e.kind === 'collection' && <FoldedItems state={e.state} form={p.form} onPick={p.onPick} />}
      {out && e.kind !== 'collection' && e.inner && subject ? (
        <ul className="sp-side__rows sp-side__fold-out" data-depth="1">
          {flatPlaces(e.inner()).map((x) => (
            <NavEntry key={entryKey(x)} entry={x} form={p.form} onPick={p.onPick} />
          ))}
        </ul>
      ) : null}
    </li>
  );
});

/** The pages, subjects and collections among entries, through their sections. */
const flatPlaces = (entries: readonly Entry[]): (PageEntry | CollectionEntry)[] =>
  entries.flatMap((x) => (x.kind === 'section' ? flatPlaces(x.entries) : x.kind === 'set' ? [] : [x]));

/** Which collections are folded out in the side bar, by key; one not here is out while it or an item of it is shown. */
const foldedOut = cell<Readonly<Record<string, boolean>>>({});

const noop = () => () => {};
const zero = () => 0;
/** Whether a collection has items that go somewhere, kept up to date; false without one. */
function useLeads(state: CollectionState | undefined): boolean {
  useSyncExternalStore(state ? state.subscribe : noop, state ? state.version : zero, state ? state.version : zero);
  return !!state && state.items().some((it) => state.leads(it));
}

/** A collection's items folded out under its row: the ones that go somewhere, the first `limit` of them and the one shown, then "Show N more". */
function FoldedItems(p: { state: CollectionState; form: NavForm; onPick?: () => void }): ReactNode {
  const s = useCollection(p.state);
  const openIds = useCell(unfoldedLists);
  const open = openIds.includes(s.key);
  const items = s.items().filter((it) => s.leads(it));
  const limit = s.node().limit ?? 8;
  const folded = foldItems(items, limit, open, s.current());
  const toggle = () => unfoldedLists.set(open ? unfoldedLists.peek().filter((k) => k !== s.key) : [...unfoldedLists.peek(), s.key]);
  return (
    <ul className="sp-side__rows sp-side__fold-out" data-depth="1">
      {folded.shown.map((it) => (
        <NavItem key={it.id} item={it} state={p.state} form={p.form} depth={0} onPick={p.onPick} />
      ))}
      {(folded.more > 0 || (open && items.length > limit)) && (
        <li>
          <button type="button" className="sp-side__more" aria-expanded={open ? 'true' : 'false'} onClick={toggle}>
            {open ? 'Show fewer' : `Show ${folded.more} more`}
          </button>
        </li>
      )}
    </ul>
  );
}

export const NavItem = def('sparrow.nav-item@1', (p) => {
  const s = useCollection(p.state);
  const it = p.item;
  const on = s.current() === it.id;
  const menu = s.itemMenu(it);
  const go = () => {
    s.open(it);
    p.onPick?.();
  };
  const renaming = s.renaming() === it.id;

  const menuRef = useRef(menu);
  menuRef.current = menu;
  const labelRef = useRef(it.label);
  labelRef.current = it.label;
  const attachMenu = useCallback((el: HTMLElement | null) => {
    if (el) itemMenu(() => menuRef.current, { label: () => `Actions for ${labelRef.current}` })(el);
  }, []);

  const metaEl = useRef<HTMLSpanElement>(null);
  const descEl = useRef<HTMLSpanElement>(null);
  const subEl = useRef<HTMLSpanElement>(null);
  const renameRef = useRef<HTMLInputElement>(null);
  const renameDoneRef = useRef(false);
  useEffect(() => {
    if (!renaming) {
      renameDoneRef.current = false;
      return;
    }
    renameDoneRef.current = false;
    queueMicrotask(() => {
      renameRef.current?.focus();
      renameRef.current?.select();
    });
  }, [renaming]);

  if (!narrow(p.form)) {
    // A tile has room for a word under its name: the short fact, else the sentence.
    const sub = it.description ?? it.meta ?? (it.marks?.length ? <ItemMarks marks={it.marks.slice(0, 2)} /> : undefined);
    return (
      <Tooltip content={() => itemTip(it, { description: it.description ? subEl.current : null, meta: !it.description && it.meta ? subEl.current : null })} side="bottom">
        {(tip) => (
          <button
            {...tip}
            type="button"
            className="sp-imm-tile"
            data-nav=""
            aria-current={on ? 'page' : undefined}
            onClick={(ev) => {
              (tip.onClick as ((e: unknown) => void) | undefined)?.(ev);
              go();
            }}
            ref={(el) => {
              (tip.ref as ((n: Element | null) => void) | undefined)?.(el);
              attachMenu(el);
            }}
          >
            <span className="sp-imm-mark" data-tone={it.status?.tone}>
              {it.avatar ? <Avatar name={it.avatar.name} src={it.avatar.src} size="md" kind="thing" decorative /> : <Icon name={it.icon ?? 'file'} />}
            </span>
            <span className="sp-imm-tile__label">
              {it.label}
            </span>
            <span className="sp-imm-tile__sub" ref={subEl}>
              {sub}
            </span>
            {/* The phone's tile has no subtitle, so a status with a word shows it, in its tone. */}
            {it.status?.label && it.status.tone !== 'neutral' ? (
              <span className="sp-imm-tile__status" data-tone={it.status.tone}>
                <span className={cx('sp-dot', DOT[it.status.tone])} />
                {it.status.label}
              </span>
            ) : null}
          </button>
        )}
      </Tooltip>
    );
  }
  const depth = p.depth ?? 0;
  // The first mark ends the name's line and the second the subtitle's; with no subtitle both end the name's line.
  const marks = it.marks ?? [];
  const firstMarks = it.description ? marks.slice(0, 1) : marks.slice(0, 2);
  const secondMarks = it.description ? marks.slice(1, 2) : [];
  return (
    <li className="sp-side__item">
      <div className="sp-side__row" data-tip-box="" data-current={on ? '' : undefined} data-depth={depth} ref={attachMenu}>
        {renaming ? (
          <input
            ref={renameRef}
            className="sp-input sp-side__rename"
            defaultValue={it.label}
            aria-label={`Rename ${it.label}`}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                renameDoneRef.current = true;
                s.commitRename(it, e.currentTarget.value);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                renameDoneRef.current = true;
                s.cancelRename();
              }
            }}
            onBlur={(e) => {
              if (renameDoneRef.current) return;
              renameDoneRef.current = true;
              s.commitRename(it, e.currentTarget.value);
            }}
          />
        ) : (
          <Tooltip content={() => itemTip(it, { meta: metaEl.current, description: descEl.current })} side="right">
            {(tip) => (
              <button
                {...tip}
                type="button"
                className="sp-side__open"
                data-lines={it.description ? '2' : undefined}
                aria-current={on ? 'page' : undefined}
                onClick={(ev) => {
                  (tip.onClick as ((e: unknown) => void) | undefined)?.(ev);
                  go();
                }}
              >
                {it.icon || it.avatar ? (
                  <ItemLead item={it} />
                ) : it.status && it.status.tone !== 'neutral' ? (
                  <span className={cx('sp-dot', DOT[it.status.tone])} />
                ) : null}
                <span className="sp-side__text">
                  <span className="sp-side__line">
                    <span className="sp-side__label">
                      {it.label}
                    </span>
                    {it.dirty && <span className="sp-dot sp-dot--warn" role="img" aria-label="Not saved" />}
                    {it.unread !== undefined && it.unread !== false && it.unread !== 0 && (
                      typeof it.unread === 'number' ? <Count value={it.unread} /> : <span className="sp-dot sp-dot--live" role="img" aria-label="Unread" />
                    )}
                    {firstMarks.length > 0 ? (
                      <ItemMarks marks={firstMarks} />
                    ) : it.meta ? (
                      <span className="sp-side__meta" ref={metaEl}>
                        {it.meta}
                      </span>
                    ) : null}
                  </span>
                  {it.description && (
                    <span className="sp-side__line">
                      <span className="sp-side__desc" ref={descEl}>
                        {it.description}
                      </span>
                      {secondMarks.length > 0 && <ItemMarks marks={secondMarks} />}
                    </span>
                  )}
                </span>
              </button>
            )}
          </Tooltip>
        )}
        {menu.length > 0 && !renaming && (
          <span className="sp-side__menu">
            <Menu items={menu} label={`Actions for ${it.label}`} />
          </span>
        )}
      </div>
      {it.children && it.children.length > 0 && (
        <ul className="sp-side__rows" data-depth={depth + 1}>
          {it.children.map((child) => (
            <NavItem key={child.id} item={child} state={s} form={p.form} depth={depth + 1} onPick={p.onPick} />
          ))}
        </ul>
      )}
    </li>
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
  const s = useCollection(p.entry.state);
  const node = s.node();
  const acts = s.actions();
  const primary = acts.find((a) => a.primary);
  const rest = acts.filter((a) => a !== primary);
  const folders = (node.filters ?? []).filter((f) => f.kind === 'folder');
  const [searchOn, setSearching] = useState(false);
  // A pane that draws the query in its own head (`query: false`) leaves out the search and the folders here.
  const own = p.query !== false;
  const searching = own && (searchOn || (!!p.bare && !!node.search));
  const searchRef = useRef<HTMLInputElement>(null);
  const openIds = useCell(unfoldedLists);
  const open = !!p.bare || openIds.includes(s.key);
  const toggle = () => unfoldedLists.set(open ? unfoldedLists.peek().filter((k) => k !== s.key) : [...unfoldedLists.peek(), s.key]);
  const groups = s.groups();
  const limit = node.limit ?? 8;

  useEffect(() => {
    if (!searchOn) return;
    queueMicrotask(() => searchRef.current?.focus());
  }, [searchOn]);

  const renderList = (items: Item[]) => {
    const folded = foldItems(items, limit, open || !!s.query().text, s.current());
    return (
      <ul className="sp-side__rows" data-depth="1">
        {folded.shown.map((it) => (
          <NavItem key={it.id} item={it} state={s} form={p.form} depth={0} onPick={p.onPick} />
        ))}
        {!p.bare && (folded.more > 0 || (open && items.length > limit)) && (
          <li>
            <button type="button" className="sp-side__more" aria-expanded={open ? 'true' : 'false'} onClick={toggle}>
              {open ? 'Show fewer' : `Show ${folded.more} more`}
            </button>
          </li>
        )}
      </ul>
    );
  };

  const err = s.error();
  const listItems = s.items();
  const activeFolder = folderOf(node, s.query())?.id;
  const counts = s.counts();

  const onSearchValue = (v: string) => {
    if ((s.query().text ?? '') !== v) s.setQuery({ text: v });
  };
  const search = (
    <input
      ref={searchRef}
      className="sp-input sp-input--sm"
      type="search"
      placeholder={typeof node.search === 'object' ? (node.search.placeholder ?? `Find a ${node.noun}`) : `Find a ${node.noun}`}
      aria-label={`Search ${p.entry.label}`}
      value={s.query().text ?? ''}
      onChange={(e) => onSearchValue(e.currentTarget.value)}
      onInput={(e) => onSearchValue(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          s.setQuery({ text: '' });
          setSearching(false);
        }
      }}
    />
  );

  return (
    <section className={cx('sp-side__section', 'sp-nav-coll', { 'sp-nav-coll--bare': p.bare })} data-section={p.entry.id} data-part="nav-collection">
      {!p.bare && (
      <h3 className="sp-side__heading sp-nav-coll__head" data-tip-box="" data-current={p.entry.current ? '' : undefined} {...slotData(p.entry.slot)}>
        <button
          type="button"
          className="sp-side__heading-open"
          aria-current={p.entry.current ? 'page' : undefined}
          data-tip={entryTip(p.entry)}
          data-tip-side="right"
          onClick={() => {
            p.entry.open();
            p.onPick?.();
          }}
        >
          {p.entry.icon && <Icon name={p.entry.icon} size="sm" />}
          <span>{p.entry.label}</span>
          <BadgeMark badge={p.entry.badge} />
        </button>
        <span className="sp-nav-coll__tools">
          {node.search && <IconButton icon="search" size="sm" label={`Search ${p.entry.label}`} variant={searching ? 'default' : 'ghost'} onClick={() => setSearching(!searching)} />}
          {rest.length > 0 && <Menu items={rest} label={`${p.entry.label} actions`} />}
          {primary && <IconButton icon={primary.icon ?? 'plus'} size="sm" label={primary.label} onClick={() => primary.run()} />}
        </span>
      </h3>
      )}
      {searching && <div className="sp-nav-coll__search">{search}</div>}
      {own && folders.length > 1 && (
        <div className="sp-nav-coll__folders" role="group" aria-label={`${p.entry.label} folders`}>
          {folders.map((f) => (
            <button
              key={f.id}
              type="button"
              className="sp-nav-coll__folder"
              data-tip={f.label}
              aria-pressed={activeFolder === f.id ? 'true' : 'false'}
              onClick={() => s.setQuery({ folder: f.id })}
            >
              {f.label}
              {!!counts[f.id] && <span className="sp-nav-coll__count">{counts[f.id]}</span>}
            </button>
          ))}
        </div>
      )}
      {groups
        ? groups.map((g) => (
            <div key={g.id} className="sp-nav-coll__group" data-group={g.id}>
              <h4 className="sp-nav-coll__group-head">
                <span>{g.label}</span>
                {s.groupMenu(g).length > 0 && <Menu items={s.groupMenu(g)} label={`${g.label} actions`} />}
              </h4>
              {renderList(g.items)}
            </div>
          ))
        : renderList(listItems)}
      {listItems.length === 0 && !s.loading() && (
        <p className="sp-side__empty">{err?.title ?? (s.query().text ? `No ${node.noun} matches` : `No ${node.noun}s yet`)}</p>
      )}
    </section>
  );
});

export const NavSet = def('sparrow.nav-set@1', (p) => {
  const e = p.entry;
  return (
    <div className={cx('sp-nav-set', { 'sp-nav-set--list': narrow(p.form) })} data-part="nav-set" role="tablist" aria-label={e.label}>
      {e.items.map((it) => (
        <div key={it.id} className="sp-nav-set__tab" role="presentation" data-active={e.active === it.id ? '' : undefined}>
          <button
            type="button"
            role="tab"
            className="sp-nav-set__open"
            data-tip={it.dirty ? `${it.label} · Not saved` : it.label}
            data-tip-side="bottom"
            aria-selected={e.active === it.id ? 'true' : 'false'}
            onClick={() => e.open(it)}
            ref={(el) => {
              if (el) itemMenu(() => it.menu ?? [], { label: () => `Actions for ${it.label}` })(el);
            }}
          >
            {it.icon && <Icon name={it.icon} size="sm" />}
            <span className="sp-nav-set__label">{it.label}</span>
            {it.dirty && <span className="sp-dot sp-dot--warn" role="img" aria-label="Not saved" />}
          </button>
          {e.close && (
            <button type="button" className="sp-nav-set__close" aria-label={`Close ${it.label}`} data-tip={`Close ${it.label}`} onClick={() => e.close!(it)}>
              <Icon name="x" size="sm" />
            </button>
          )}
        </div>
      ))}
    </div>
  );
});

// ---------- the level ----------

/** Draws the entries of a level in a narrow form: sections with their folds, then rows. Kept by id across moves. */
function NarrowEntries(p: { entries: Entry[]; form: NavForm; levelKey: string; onPick?: () => void }): ReactNode {
  const [folds, setFolds] = useState<Record<string, boolean>>({});
  const foldedOf = (s: SectionEntry) => folds[`${p.levelKey}/${s.id}`] ?? s.fold === 'closed';
  const setFold = (s: SectionEntry, f: boolean) => setFolds((prev) => ({ ...prev, [`${p.levelKey}/${s.id}`]: f }));

  const renderOne = (entry: Entry): ReactNode => {
    if (entry.kind === 'section') {
      return (
        <li key={entryKey(entry)} className="sp-side__nest">
          {renderSection(entry)}
        </li>
      );
    }
    if (entry.kind === 'set') {
      return (
        <li key={entryKey(entry)}>
          <NavSet entry={entry} form={p.form} />
        </li>
      );
    }
    if (entry.kind === 'collection' && entry.show === 'inline') {
      return (
        <li key={entryKey(entry)} className="sp-side__nest">
          <NavCollection entry={entry} form={p.form} onPick={p.onPick} />
        </li>
      );
    }
    return <NavEntry key={entryKey(entry)} entry={entry as PageEntry | CollectionEntry} form={p.form} onPick={p.onPick} />;
  };

  const renderLoose = (entries: Entry[]) => (
    <ul className="sp-side__rows" data-depth="0">
      {entries.map((e) => renderOne(e))}
    </ul>
  );

  const renderSection = (entry: SectionEntry) => (
    <NavSection entry={entry} form={p.form} folded={foldedOf(entry)} onFold={(f) => setFold(entry, f)}>
      {renderLoose(entry.entries)}
    </NavSection>
  );

  // Top-level sections and inline collections draw as sections; loose entries between them as an untitled list.
  type Run = { key: string; loose?: Entry[]; entry?: SectionEntry | CollectionEntry };
  const runs = useMemo((): Run[] => {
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
  }, [p.entries]);

  return (
    <>
      {runs.map((r) => {
        if (!r.entry) {
          return (
            <section key={r.key} className="sp-side__section">
              {renderLoose(r.loose!)}
            </section>
          );
        }
        if (r.entry.kind === 'collection') {
          return <NavCollection key={r.key} entry={r.entry} form={p.form} onPick={p.onPick} />;
        }
        return <FragmentSection key={r.key}>{renderSection(r.entry)}</FragmentSection>;
      })}
    </>
  );
}

function FragmentSection(p: { children: ReactNode }): ReactNode {
  return p.children;
}

/** A shelf at home: a section's destinations, or an inline collection's items with its primary action. */
type Shelf = { id: string; label?: string; entries: Entry[]; small?: boolean; coll?: CollectionEntry };

const isInline = (e: Entry): e is CollectionEntry => e.kind === 'collection' && e.show === 'inline';

const flatEntries = (list: readonly Entry[]): Entry[] => list.flatMap((e) => (e.kind === 'section' ? flatEntries(e.entries) : [e]));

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

function CollShelf(c: { entry: CollectionEntry; onPick?: () => void }): ReactNode {
  const s = useCollection(c.entry.state);
  const shown = foldItems(s.items(), s.node().limit ?? 8, false, s.current()).shown;
  const primary = s.actions().find((a) => a.primary);
  return (
    <>
      {shown.map((it) => (
        <NavItem key={it.id} item={it} state={s} form="home" onPick={c.onPick} />
      ))}
      {primary && (
        <button
          type="button"
          className="sp-imm-tile sp-imm-tile--add"
          data-nav=""
          onClick={() => {
            primary.run();
            c.onPick?.();
          }}
        >
          <span className="sp-imm-mark">
            <Icon name={primary.icon ?? 'plus'} />
          </span>
          <span className="sp-imm-tile__label">{primary.label}</span>
        </button>
      )}
    </>
  );
}

/** The home form: a shelf of tiles per section, and an inline collection's latest items as a shelf of their own. */
function HomeEntries(p: { entries: Entry[]; onPick?: () => void }): ReactNode {
  const shelves = useMemo(() => homeShelves(p.entries), [p.entries]);
  return (
    <>
      {shelves.map((shelf) => (
        <section key={shelf.id} className="sp-imm-shelf" data-section={shelf.id}>
          {shelf.label && <h2>{shelf.label}</h2>}
          <div className={cx('sp-imm-tiles', { 'sp-imm-tiles--small': !!shelf.small })} role="list" aria-label={shelf.label}>
            {shelf.coll ? (
              <CollShelf entry={shelf.coll} onPick={p.onPick} />
            ) : (
              shelf.entries.map((e) => <NavEntry key={entryKey(e)} entry={e as PageEntry | CollectionEntry} form="home" onPick={p.onPick} />)
            )}
          </div>
        </section>
      ))}
    </>
  );
}

/** A run on the rail: a section's or an inline collection's tiles in a box, or a loose destination. */
type RailRun =
  | { key: string; group: ''; entry: PageEntry | CollectionEntry }
  | { key: string; group: string; label: string; icon?: string; tiles: (PageEntry | CollectionEntry)[]; coll?: CollectionEntry; holds: boolean };

function RailTile(t: { e: PageEntry | CollectionEntry; section?: string; tipSide: 'bottom' | 'right' }): ReactNode {
  return (
    <Tooltip content={t.section ? `${t.e.label} · ${t.section}` : t.e.label} type="label" side={t.tipSide} shortcut={t.e.key ? `mod+${t.e.key}` : undefined}>
      {(tp) => (
        <button
          {...(tp as ButtonHTMLAttributes<HTMLButtonElement>)}
          type="button"
          className="sp-imm-tab"
          data-nav=""
          aria-label={t.e.label}
          aria-current={t.e.current || t.e.within ? 'true' : undefined}
          {...slotData(t.e.slot)}
          onClick={() => t.e.open()}
          onFocus={(ev) => ev.currentTarget.matches(':focus-visible') && !t.e.current && t.e.open()}
        >
          <Icon name={t.e.icon ?? 'file'} />
          <span className="sp-imm-tab__label" aria-hidden="true">
            {t.e.label}
          </span>
          {t.e.badge !== undefined && (
            <span className="sp-imm-tab__badge">
              <BadgeMark badge={t.e.badge} />
            </span>
          )}
        </button>
      )}
    </Tooltip>
  );
}

function RailItemTile(t: { it: Item; state: CollectionState; section: string; tipSide: 'bottom' | 'right' }): ReactNode {
  const s = useCollection(t.state);
  const itemRef = useRef(t.it);
  itemRef.current = t.it;
  const attachMenu = useCallback(
    (el: HTMLButtonElement | null) => {
      if (el) itemMenu(() => s.itemMenu(itemRef.current), { label: () => `Actions for ${itemRef.current.label}` })(el);
    },
    [s],
  );
  return (
    <Tooltip content={`${t.it.label} · ${t.section}`} type="label" side={t.tipSide}>
      {(tp) => (
        <button
          {...(tp as ButtonHTMLAttributes<HTMLButtonElement>)}
          type="button"
          className="sp-imm-tab"
          data-nav=""
          aria-label={t.it.label}
          aria-current={s.current() === t.it.id ? 'true' : undefined}
          onClick={() => s.open(t.it)}
          ref={attachMenu}
        >
          {t.it.avatar ? <Avatar name={t.it.avatar.name} src={t.it.avatar.src} size="sm" kind="thing" decorative /> : <Icon name={t.it.icon ?? 'file'} />}
          <span className="sp-imm-tab__label" aria-hidden="true">
            {t.it.label}
          </span>
        </button>
      )}
    </Tooltip>
  );
}

function RailCollGroup(p: { box: Extract<RailRun, { label: string }>; ce: CollectionEntry; tipSide: 'bottom' | 'right'; onPhone: boolean; folded: boolean; onFold: () => void; onUnfold: () => void }): ReactNode {
  const s = useCollection(p.ce.state);
  const items = s.items();
  const primary = s.actions().find((a) => a.primary);

  if (p.folded) {
    return (
      <Tooltip content={p.box.label} type="label" side={p.tipSide}>
        {(tp) => (
          <button
            {...(tp as ButtonHTMLAttributes<HTMLButtonElement>)}
            type="button"
            className="sp-imm-tab sp-imm-tab--folder"
            data-nav=""
            aria-label={p.box.label}
            aria-expanded="false"
            aria-current={p.box.holds ? 'true' : undefined}
            onClick={p.onUnfold}
          >
            <Icon name={p.box.icon ?? items[0]?.icon ?? 'folder'} />
            <span className="sp-imm-tab__label" aria-hidden="true">
              {p.box.label}
            </span>
          </button>
        )}
      </Tooltip>
    );
  }
  return (
    <div className="sp-imm-rail__group" role="group" aria-label={p.box.label}>
      <Tooltip content={`Fold ${p.box.label}`} type="label" side={p.tipSide}>
        {(tp) => (
          <button
            {...(tp as ButtonHTMLAttributes<HTMLButtonElement>)}
            type="button"
            className="sp-imm-rail__fold"
            data-nav=""
            aria-label={`Fold ${p.box.label}`}
            aria-expanded="true"
            onClick={p.onFold}
          >
            <Icon name={p.onPhone ? 'chevron-left' : 'chevron-up'} size="sm" />
          </button>
        )}
      </Tooltip>
      {items.map((it) => (
        <RailItemTile key={it.id} it={it} state={s} section={p.box.label} tipSide={p.tipSide} />
      ))}
      {primary && (
        <Tooltip content={primary.label} type="label" side={p.tipSide}>
          {(tp) => (
            <button {...(tp as ButtonHTMLAttributes<HTMLButtonElement>)} type="button" className="sp-imm-tab sp-imm-tab--add" data-nav="" aria-label={primary.label} onClick={() => primary.run()}>
              <Icon name={primary.icon ?? 'plus'} />
            </button>
          )}
        </Tooltip>
      )}
    </div>
  );
}

/** The rail form: icon tiles at the start edge, each section a box that folds, least recently used first. */
function RailEntries(p: { entries: Entry[]; levelKey: string; label?: string }): ReactNode {
  const onPhone = usePhone();
  const app = useAppearance();
  const tipSide: 'bottom' | 'right' = onPhone ? 'bottom' : 'right';

  const runs = useMemo((): RailRun[] => {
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
  }, [p.entries]);

  const countOf = (r: RailRun) => ('entry' in r ? 1 : r.coll ? r.coll.state.items().length + (r.coll.state.actions().some((a) => a.primary) ? 1 : 0) : r.tiles.length);

  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set());
  const foldedRef = useRef<ReadonlySet<string>>(folded);
  const usedRef = useRef<Map<string, number>>(new Map());
  const clockRef = useRef(0);
  const roomRef = useRef(0);
  const runsRef = useRef(runs);
  runsRef.current = runs;
  const onPhoneRef = useRef(onPhone);
  onPhoneRef.current = onPhone;
  const tileLengthRef = useRef(app.labels ? 64 : 44);
  tileLengthRef.current = app.labels ? 64 : 44;

  const commitFolded = useCallback((next: ReadonlySet<string>) => {
    foldedRef.current = next;
    setFolded(next);
  }, []);

  const fit = useCallback(
    (keep?: string) => {
      const list = runsRef.current.map((r) => ({ group: r.group, count: countOf(r) }));
      const next = foldToFit(list, foldedRef.current, roomRef.current, usedRef.current, new Set(keep ? [keep] : []), tileLengthRef.current);
      if (next.size !== foldedRef.current.size) commitFolded(next);
    },
    [commitFolded],
  );

  const unfold = useCallback(
    (g: string) => {
      usedRef.current.set(g, ++clockRef.current);
      const next = new Set(foldedRef.current);
      next.delete(g);
      const list = runsRef.current.map((r) => ({ group: r.group, count: countOf(r) }));
      const fitted = foldToFit(list, next, roomRef.current, usedRef.current, new Set([g]), tileLengthRef.current);
      commitFolded(fitted);
    },
    [commitFolded],
  );

  const fold = useCallback(
    (g: string) => {
      commitFolded(new Set([...foldedRef.current, g]));
    },
    [commitFolded],
  );

  const activeGroup = runs.find((r) => r.group && 'holds' in r && r.holds)?.group;
  useEffect(() => {
    if (!activeGroup) return;
    usedRef.current.set(activeGroup, ++clockRef.current);
    if (foldedRef.current.has(activeGroup)) unfold(activeGroup);
  }, [activeGroup, unfold]);

  useEffect(() => {
    fit();
  }, [runs.length, app.labels, fit]);

  const railRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = railRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      roomRef.current = onPhoneRef.current ? el.clientWidth - 16 : el.clientHeight - 32;
      fit();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit]);

  return (
    <nav className="sp-imm-rail sp-imm-rail--start" aria-label={p.label ?? 'Pages'} data-part="nav-level" data-form="rail" ref={railRef}>
      {runs.map((run) => {
        if (!run.group) {
          return <RailTile key={run.key} e={(run as Extract<RailRun, { group: '' }>).entry} tipSide={tipSide} />;
        }
        const box = run as Extract<RailRun, { label: string }>;
        if (box.coll) {
          return (
            <RailCollGroup
              key={run.key}
              box={box}
              ce={box.coll}
              tipSide={tipSide}
              onPhone={onPhone}
              folded={folded.has(box.group)}
              onFold={() => fold(box.group)}
              onUnfold={() => unfold(box.group)}
            />
          );
        }
        if (folded.has(box.group)) {
          return (
            <Tooltip key={run.key} content={box.label} type="label" side={tipSide}>
              {(tp) => (
                <button
                  {...(tp as ButtonHTMLAttributes<HTMLButtonElement>)}
                  type="button"
                  className="sp-imm-tab sp-imm-tab--folder"
                  data-nav=""
                  aria-label={box.label}
                  aria-expanded="false"
                  aria-current={box.holds ? 'true' : undefined}
                  onClick={() => unfold(box.group)}
                >
                  <Icon name={box.icon ?? box.tiles[0]?.icon ?? 'folder'} />
                  <span className="sp-imm-tab__label" aria-hidden="true">
                    {box.label}
                  </span>
                </button>
              )}
            </Tooltip>
          );
        }
        return (
          <div key={run.key} className="sp-imm-rail__group" role="group" aria-label={box.label}>
            <Tooltip content={`Fold ${box.label}`} type="label" side={tipSide}>
              {(tp) => (
                <button
                  {...(tp as ButtonHTMLAttributes<HTMLButtonElement>)}
                  type="button"
                  className="sp-imm-rail__fold"
                  data-nav=""
                  aria-label={`Fold ${box.label}`}
                  aria-expanded="true"
                  onClick={() => fold(box.group)}
                >
                  <Icon name={onPhone ? 'chevron-left' : 'chevron-up'} size="sm" />
                </button>
              )}
            </Tooltip>
            {box.tiles.map((t) => (
              <RailTile key={entryKey(t)} e={t} section={box.label} tipSide={tipSide} />
            ))}
          </div>
        );
      })}
    </nav>
  );
}

export const NavLevel = def('sparrow.nav-level@1', (p) => {
  const lv = p.level;
  if (p.arrange) return <ArrangeLevel nav={p.arrange} level={lv} form={p.form} {...(p.label ? { label: p.label } : {})} />;
  if (!narrow(p.form)) {
    if (p.form === 'home') {
      return (
        <div className="sp-nav-home" data-part="nav-level" data-form="home">
          <HomeEntries entries={lv.entries} onPick={p.onPick} />
        </div>
      );
    }
    return <RailEntries entries={lv.entries} levelKey={lv.key} label={p.label} />;
  }
  return (
    <nav className="sp-side" data-part="nav-level" data-form={p.form} data-scope={lv.up && p.scope !== false ? '' : undefined} aria-label={p.label ?? 'Navigation'}>
      {lv.up && p.scope !== false && (
        <div className="sp-side__scope">
          <button
            type="button"
            className="sp-side__up"
            onClick={() => {
              lv.up!.go();
              p.onPick?.();
            }}
          >
            <Icon name="arrow-left" size="sm" />
            <span>{lv.up.label}</span>
          </button>
          <div className="sp-side__title">
            {lv.icon && <Icon name={lv.icon} />}
            <strong className="sp-side__name">{lv.title}</strong>
            {lv.switcher && <SwitchMenu state={lv.switcher.collection} noun={lv.switcher.noun} className="sp-side__switch" />}
          </div>
        </div>
      )}
      {p.header}
      {lv.key && <NarrowEntries key={lv.key} entries={lv.entries} form={p.form} levelKey={lv.key} onPick={p.onPick} />}
    </nav>
  );
});

// ---------- a collection as a page's body ----------

const FORM_LABEL: Record<CollectionForm, string> = { list: 'List', table: 'Table', tiles: 'Tiles', board: 'Board' };
const FORM_ICON: Record<CollectionForm, string> = { list: 'list', table: 'table', tiles: 'layout-grid', board: 'square-kanban' };

/**
 * A collection's view options as menu items: the forms it offers, its folders, what it shows (toggles), its grouping
 * and its sort. A pane with a menu in its head lists them there, so its query needs no row of its own until the
 * person searches.
 */
export function queryMenu(s: CollectionState): MenuItem[] {
  const node = s.node();
  const q = s.query();
  const on = (yes: boolean) => (yes ? { icon: 'check' } : {});
  const folders = (node.filters ?? []).filter((f) => f.kind === 'folder');
  const toggles = (node.filters ?? []).filter((f): f is Extract<typeof f, { kind: 'toggle' }> => f.kind === 'toggle');
  const current = folderOf(node, q)?.id;
  const sortKeys = node.sort?.length ? [{ key: 'label', label: 'Name' }, ...node.sort] : [];
  const forms = node.forms ?? [];
  const form = formFor(node, { query: q });
  return [
    ...(forms.length > 1
      ? forms.map((f) => ({ label: `Show as ${FORM_LABEL[f].toLowerCase()}`, group: 'form', ...on(form === f), run: () => s.setQuery({ form: f }) }))
      : []),
    ...(folders.length > 1 ? folders.map((f) => ({ label: f.label, group: 'folders', ...on(current === f.id), run: () => s.setQuery({ folder: f.id }) })) : []),
    ...toggles.map((t) => {
      const shown = (q.toggles ?? []).includes(t.id);
      return { label: t.label, group: 'show', ...on(shown), run: () => s.setQuery({ toggles: shown ? (q.toggles ?? []).filter((x) => x !== t.id) : [...(q.toggles ?? []), t.id] }) };
    }),
    ...(node.groupBy?.length
      ? [{ label: 'No grouping', group: 'group', ...on(!q.group), run: () => s.setQuery({ group: undefined }) }, ...node.groupBy.map((g) => ({ label: `Group by ${g.label.toLowerCase()}`, group: 'group', ...on(q.group === g.id), run: () => s.setQuery({ group: g.id }) }))]
      : []),
    ...(sortKeys.length
      ? [
          { label: 'Their own order', group: 'sort', ...on(!q.sort), run: () => s.setQuery({ sort: null }) },
          ...sortKeys.map((k) => ({
            label: q.sort?.key === k.key ? `Sort by ${k.label.toLowerCase()} (${q.sort.dir === 'asc' ? 'ascending' : 'descending'})` : `Sort by ${k.label.toLowerCase()}`,
            group: 'sort',
            ...on(q.sort?.key === k.key),
            run: () => s.setQuery({ sort: { key: k.key, dir: q.sort?.key === k.key && q.sort.dir === 'asc' ? 'desc' : 'asc' } }),
          })),
        ]
      : []),
  ];
}

/** Whether anything narrows or orders a collection's items: a search, a filter, a folder other than the first, a grouping or a sort. */
export function queryNarrowed(state: CollectionState): boolean {
  const q = state.query();
  return (
    !!q.text?.trim() ||
    Object.values(q.facets ?? {}).some((v) => v.length > 0) ||
    (q.toggles?.length ?? 0) > 0 ||
    !!q.group ||
    q.sort !== undefined ||
    (q.folder !== undefined && q.folder !== folderOf(state.node(), {})?.id)
  );
}


export const CollectionQuery = def('sparrow.collection-query@1', (p) => {
  const s = useCollection(p.state);
  const node = s.node();
  const folders = (node.filters ?? []).filter((f) => f.kind === 'folder');
  const facets = (node.filters ?? []).filter((f): f is Extract<typeof f, { kind: 'facet' }> => f.kind === 'facet');
  const toggles = (node.filters ?? []).filter((f): f is Extract<typeof f, { kind: 'toggle' }> => f.kind === 'toggle');
  const defs = [
    ...facets.map((f) => ({ key: f.id, label: f.label, options: facetOptions(s.all(), f), ...(f.multi === false ? { single: true } : {}) })),
    ...(toggles.length ? [{ key: '\u0000toggles', label: 'Show', options: toggles.map((t) => ({ value: t.id, label: t.label })) }] : []),
  ];
  const value = { ...(s.query().facets ?? {}), ...(toggles.length ? { '\u0000toggles': s.query().toggles ?? [] } : {}) };
  const onChange = (v: Record<string, string[]>) => {
    const { '\u0000toggles': t, ...f } = v;
    s.setQuery({ facets: f, ...(t ? { toggles: t } : {}) });
  };
  const sortItems: MenuItem[] = (() => {
    const q = s.query().sort;
    const keys = [{ key: 'label', label: 'Name' }, ...(node.sort ?? [])];
    return [
      { label: 'Their own order', icon: !q ? 'check' : undefined, run: () => s.setQuery({ sort: null }) },
      ...keys.map((k) => ({
        label: q?.key === k.key ? `${k.label} (${q.dir === 'asc' ? 'ascending' : 'descending'})` : k.label,
        ...(q?.key === k.key ? { icon: 'check' } : {}),
        run: () => s.setQuery({ sort: { key: k.key, dir: q?.key === k.key && q.dir === 'asc' ? 'desc' : 'asc' } }),
      })),
    ];
  })();
  const groupMenu: MenuItem[] = [
    { label: 'No grouping', ...(!s.query().group ? { icon: 'check' } : {}), run: () => s.setQuery({ group: undefined }) },
    ...(node.groupBy ?? []).map((g) => ({ label: g.label, ...(s.query().group === g.id ? { icon: 'check' } : {}), run: () => s.setQuery({ group: g.id }) })),
  ];
  const forms = node.forms ?? [];
  const hasAny =
    !!node.search || folders.length > 1 || defs.length > 0 || !!(node.sort && node.sort.length > 0) || !!(node.groupBy && node.groupBy.length > 0) || forms.length > 1;
  if (!hasAny) return null;

  const counts = s.counts();
  return (
    <div className={cx('sp-coll-query', { 'sp-coll-query--compact': p.form === 'compact' })} data-part="collection-query">
      {folders.length > 1 && (
        <Segmented
          size="sm"
          label="Folders"
          value={folderOf(node, s.query())?.id}
          options={folders.map((f) => ({ value: f.id, label: counts[f.id] ? `${f.label} ${counts[f.id]}` : f.label, ...(f.icon ? { icon: f.icon } : {}) }))}
          onChange={(v) => s.setQuery({ folder: v })}
        />
      )}
      <FilterBar
        filters={defs}
        value={value}
        onChange={onChange}
        compact={p.form === 'compact'}
        {...(node.search
          ? {
              search: {
                value: s.query().text ?? '',
                onChange: (t: string) => s.setQuery({ text: t }),
                placeholder: typeof node.search === 'object' ? (node.search.placeholder ?? `Find a ${node.noun}`) : `Find a ${node.noun}`,
              },
            }
          : {})}
        end={
          <>
            {forms.length > 1 && (
              <Segmented
                size="sm"
                label="Show as"
                value={formFor(node, { query: s.query() })}
                options={forms.map((f) => ({ value: f, label: FORM_LABEL[f], icon: FORM_ICON[f] }))}
                onChange={(v) => s.setQuery({ form: v as CollectionForm })}
              />
            )}
            {node.groupBy && node.groupBy.length > 0 && <Menu items={groupMenu} label="Group by" icon="layers" />}
            {node.sort && node.sort.length > 0 && <Menu items={sortItems} label="Sort" icon="arrow-down-up" />}
          </>
        }
      />
    </div>
  );
});

/** An item as a board's card: its short fact (an issue's key) over its title, its people and marks at its foot. */
const boardCard = (it: Item): BoardCard => {
  const people = it.people ?? (it.avatar ? [it.avatar] : undefined);
  return {
    id: it.id,
    label: it.label,
    ...(it.meta ? { kicker: it.meta } : {}),
    ...(it.icon && !it.meta ? { icon: it.icon } : {}),
    ...(people?.length ? { people } : {}),
    ...(it.marks?.length ? { marks: it.marks } : {}),
    ...(it.badges?.length ? { badges: it.badges } : {}),
    ...(it.status ? { status: it.status } : {}),
  };
};

/** The default columns of a collection with none: the name, what it is when items say, then its short fact. */
const nameColumn: Column<Item> = { key: 'label', title: 'Name', value: (it) => it.label };
const aboutColumn: Column<Item> = { key: 'description', title: 'About', value: (it) => it.description ?? '' };
const metaColumn: Column<Item> = { key: 'meta', title: 'Details', value: (it) => it.meta ?? '' };
const defaultColumns = (items: readonly Item[]): Column<Item>[] =>
  items.some((it) => it.description) ? [nameColumn, aboutColumn, metaColumn] : [nameColumn, metaColumn];

export const Collection = def('sparrow.collection@1', (p) => {
  const s = useCollection(p.state);
  const node = s.node();
  const sel = [...s.selected()];
  const selectable = s.bulk().length > 0;
  const primary = s.actions().find((a) => a.primary);

  // When the item beside the collection closes, focus goes back to its row, so the keys carry on from there.
  const current = s.current();
  const boxRef = useRef<HTMLDivElement | null>(null);
  const shownBeside = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!p.openAs) return;
    const was = shownBeside.current;
    shownBeside.current = current;
    if (was && !current) boxRef.current?.querySelector<HTMLElement>(`[data-row-key="${CSS.escape(was)}"]`)?.focus();
  }, [current, p.openAs]);

  const own = s.query().text ? undefined : node.empty?.(s.target);
  const empty = (
    <Empty
      {...(own?.icon ? { icon: own.icon } : {})}
      title={own?.title ?? (s.query().text ? `No ${node.noun} matches` : `No ${node.noun}s yet`)}
      actions={
        primary ? (
          <Button variant="primary" onClick={() => primary.run()}>
            {primary.label}
          </Button>
        ) : undefined
      }
    />
  );

  // A list row has a line under its title and room at its end: the sentence goes under it when there is one, the
  // short fact and the marks at the end.
  const rowEnd = (it: Item): ReactNode => {
    const meta = it.description ? it.meta : undefined;
    if (!meta && !it.badges?.length && !it.marks?.length) return undefined;
    return (
      <span className="sp-row-marks">
        {it.badges?.map((b) => (
          <Badge key={b.label} {...(b.tone ? { tone: b.tone } : {})}>
            {b.label}
          </Badge>
        ))}
        {it.marks?.length ? <ItemMarks marks={it.marks.slice(0, 2)} /> : null}
        {meta && <span className="sp-row-marks__meta">{meta}</span>}
      </span>
    );
  };
  const rowItem = (it: Item): RowItem => ({
    id: it.id,
    label: it.label,
    ...(it.description || it.meta ? { sub: it.description ?? it.meta } : {}),
    ...(rowEnd(it) ? { end: rowEnd(it) } : {}),
    ...(it.avatar ? { avatar: it.avatar } : { icon: it.icon ?? 'file' }),
    ...(it.status ? { tone: it.status.tone } : {}),
    onOpen: () => s.open(it),
    menu: s.itemMenu(it),
  });

  const err = s.error();
  const isLoading = s.loading();

  const renderTiles = (items: Item[]) => {
    if (err) {
      return (
        <Callout tone="danger" title={err.title} actions={err.retry ? <Button size="sm" onClick={() => err.retry!()}>Retry</Button> : undefined}>
          {err.detail}
        </Callout>
      );
    }
    if (items.length === 0 && !isLoading) return empty;
    return (
      <div className="sp-imm-tiles" role="list" aria-label={p.label ?? node.label}>
        {items.map((it) => (
          <NavItem key={it.id} item={it} state={s} form="home" />
        ))}
      </div>
    );
  };

  const renderBody = (items: Item[], group?: ItemGroup) => {
    if (p.form === 'table') {
      return (
        <Table
          rows={items}
          rowKey={(it: Item) => it.id}
          columns={(typeof node.columns === 'function' ? node.columns(s.target) : node.columns) ?? defaultColumns(items)}
          onOpen={(it: Item) => s.open(it, p.openAs ? { as: p.openAs } : undefined)}
          menu={(it: Item) => s.itemMenu(it)}
          {...(p.openAs && current ? { current } : {})}
          label={group?.label ?? p.label ?? node.label}
          persist={p.persist ?? node.id}
          empty={empty}
          loading={isLoading}
          error={err}
          {...(selectable ? { selected: sel, onSelect: (ids: string[]) => s.select(ids) } : {})}
          {...(s.reorder && !s.query().sort ? { onReorder: (ids: string[]) => s.reorder!(ids) } : {})}
        />
      );
    }
    if (p.form === 'tiles') {
      return renderTiles(items);
    }
    return (
      <Rows
        items={items.map(rowItem)}
        label={group?.label ?? p.label ?? node.label}
        selected={selectable ? sel : undefined}
        onSelect={selectable ? (ids: string[]) => s.select(ids) : undefined}
        empty={empty}
        loading={isLoading}
        error={err}
      />
    );
  };

  // A board's columns are the groups of the grouping shown (the first when none is picked); a move between columns
  // takes the item into that group.
  const renderBoard = () => {
    if (err) return renderTiles([]);
    const grouping = groupingOf(node, s.query(), 'board');
    const groups = s.groups('board') ?? [{ id: '', label: p.label ?? node.label, items: s.items() }];
    // Lanes stay as empty columns to move cards into; without them, an empty board is the collection's empty state.
    if (!isLoading && !grouping?.lanes && groups.every((g) => g.items.length === 0)) return empty;
    const byId = new Map(s.items().map((it) => [it.id, it]));
    const groupOf = new Map(groups.map((g) => [g.id, g]));
    const columns: BoardColumn[] = groups.map((g) => ({
      id: g.id,
      label: g.label,
      ...(g.color ? { color: g.color } : {}),
      ...(g.icon ? { icon: g.icon } : {}),
      cards: g.items.map(boardCard),
    }));
    const moveOf = (to: BoardDrop) => {
      const g = groupOf.get(to.column);
      return {
        ...(grouping && g?.value !== undefined ? { grouping: grouping.id, group: g.value } : {}),
        ...(to.after ? { after: to.after } : {}),
        ...(to.before ? { before: to.before } : {}),
      };
    };
    const arranging = !!s.move && s.arranging() && !s.query().sort;
    return (
      <Board
        columns={columns}
        label={p.label ?? node.label}
        onOpen={(id) => {
          const it = byId.get(id);
          if (it) s.open(it, p.openAs ? { as: p.openAs } : undefined);
        }}
        menu={(c) => {
          const it = byId.get(c.id);
          return it ? s.itemMenu(it) : [];
        }}
        columnMenu={(c) => {
          const g = groupOf.get(c.id);
          return g ? s.groupMenu(g) : [];
        }}
        {...(p.openAs && current ? { current } : {})}
        loading={isLoading}
        {...(arranging
          ? {
              arranging: true,
              onMove: (id: string, to: BoardDrop) => {
                const it = byId.get(id);
                if (it) s.move!(it, moveOf(to));
              },
              canMove: (id: string, to: BoardDrop) => {
                const it = byId.get(id);
                return it ? s.canMove!(it, moveOf(to)) : false;
              },
            }
          : {})}
      />
    );
  };

  const board = p.form === 'board';
  const groups = board ? undefined : s.groups();
  // A sorted board shows the sort, not its order, so it can't be arranged until the sort is cleared.
  const sorted = !!s.query().sort;

  return (
    <div ref={boxRef} className={cx('sp-coll', `sp-coll--${p.form}`)} data-part="collection">
      {p.query !== false && <CollectionQuery state={s} form="bar" />}
      {board && s.move && (
        <div className="sp-coll__arrange">
          {s.arranging() && !sorted ? (
            <Button size="sm" variant="primary" onClick={() => s.setArranging(false)}>
              Done
            </Button>
          ) : (
            <Button
              size="sm"
              icon="move"
              disabled={sorted}
              {...(sorted ? { title: 'Clear the sort to arrange' } : {})}
              onClick={() => s.setArranging(true)}
            >
              Arrange
            </Button>
          )}
        </div>
      )}
      <SelectionBar count={sel.length} actions={s.bulk()} onClear={() => s.select([])} noun={(n) => (n === 1 ? `1 ${node.noun} selected` : `${n} ${node.noun}s selected`)} />
      {board ? (
        renderBoard()
      ) : groups ? (
        <div className="sp-coll__groups">
          {groups.map((g) => (
            <section key={g.id} className="sp-coll__group" data-group={g.id}>
              <header className="sp-coll__group-head">
                <h3>{g.label}</h3>
                <span className="sp-coll__group-count">{g.items.length}</span>
                {s.groupMenu(g).length > 0 && <Menu items={s.groupMenu(g)} label={`${g.label} actions`} />}
              </header>
              {renderBody(g.items, g)}
            </section>
          ))}
        </div>
      ) : (
        renderBody(s.items())
      )}
    </div>
  );
});
