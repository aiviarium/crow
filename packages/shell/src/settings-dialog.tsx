/// <reference lib="dom" />
// Settings as a window over the workbench, as an IDE has it: the places of Settings on the left under a search of
// their names and of the settings they hold, the place picked on the right under its own head. Every move into
// Settings (the gear, the palette, a link in a page) comes here rather than to a tab, and the workspace under it stays
// as it was, so a page of Settings can tell what the person was in.

import { memo, useEffect, useRef, useState, type ComponentType, type ReactElement } from 'react';
import { cell, useCell } from '@crow/kit/cell.js';
import { Guarded, ShownView } from '@crow/kit/area.js';
import { Button, Dialog, Empty, IconButton, splitActions } from '@crow/kit/kit.js';
import { SearchField } from '@crow/kit/controls.js';
import { NavLevel } from '@crow/kit/nav-parts.js';
import { HeadActions, ICON, PageHeadSlots, TITLE_ROOM, ToolHost, useElementWidth } from '@crow/kit/page-head.js';
import type { ActionItem } from '@crow/kit/types.js';
import { matchEntries, refKey, type Entry, type Ref, type Segment } from '@crow/kit/nav.js';
import { root, useNav } from '@crow/kit/root.js';
import { usePaneHead } from './pane-head.js';
import { usePhone } from '@crow/kit/phone.js';

const nav = root.nav;
export const SETTINGS = 'settings';

/** Where Settings is in its window, or nothing while it is closed. */
export const settingsAt = cell<readonly Segment[] | undefined>(undefined);

const same = (a: readonly Segment[] | undefined, b: readonly Segment[] | undefined) => JSON.stringify(a ?? []) === JSON.stringify(b ?? []);

/** Opens Settings at its first place, or at the one given. */
export function openSettings(id?: string): void {
  nav.go(id ?? SETTINGS);
}

export function closeSettings(): void {
  settingsAt.set(undefined);
}

/**
 * Takes the moves into Settings into its window while the layout draws it. A move anywhere else (a link in a page of
 * Settings to a machine) closes it.
 */
export function useSettingsWindow(): void {
  useEffect(() => {
    let under = nav.location();
    const drop = nav.claim((loc) => {
      if (loc.stack[0]?.node !== SETTINGS) return false;
      under = nav.location();
      if (!same(settingsAt.peek(), loc.stack)) settingsAt.set(loc.stack);
      return true;
    });
    const stop = nav.subscribe(() => {
      const now = nav.location();
      if (now === under) return;
      under = now;
      if (settingsAt.peek()) settingsAt.set(undefined);
    });
    return () => {
      drop();
      stop();
    };
  }, []);
}

/** The first place among entries, inside sections too. */
function firstPlace(entries: readonly Entry[]): Entry | undefined {
  for (const e of entries) {
    if (e.kind === 'section') {
      const inner = firstPlace(e.entries);
      if (inner) return inner;
    } else if (e.kind !== 'set') return e;
  }
  return undefined;
}

/** Settings' window, drawn while it is open. */
export function SettingsWindow(): ReactElement | null {
  useNav(nav);
  const at = useCell(settingsAt);
  const phone = usePhone();
  const [query, setQuery] = useState('');
  // On a phone the list and the place take turns: the place shows once one is picked.
  const [picked, setPicked] = useState(false);
  const open = !!at && !!nav.node(SETTINGS);
  useEffect(() => {
    if (!open) {
      setQuery('');
      setPicked(false);
    }
  }, [open]);
  if (!open || !at) return null;
  const level = nav.levelOf(at, 0);
  const entries = matchEntries(level.entries, query);
  const deep = at.length - 1;
  const shown = nav.shownAt(at, deep);
  const showPlace = !phone || picked;
  return (
    <Dialog open onClose={closeSettings} title="Settings" size="xl">
      <div className="sp-settings-win" data-phone={phone ? '' : undefined}>
        {!phone || !picked ? (
          <nav className="sp-settings-win__nav" aria-label="Settings">
            <div className="sp-settings-win__search">
              <SearchField
                value={query}
                onChange={setQuery}
                label="Search settings"
                placeholder="Search settings"
                onSubmit={() => {
                  const first = firstPlace(entries);
                  if (!first || first.kind === 'section' || first.kind === 'set') return;
                  first.open();
                  setPicked(true);
                }}
              />
            </div>
            <div className="sp-settings-win__list">
              {entries.length ? <NavLevel level={{ ...level, entries }} form="sidebar" scope={false} label="Settings" onPick={() => setPicked(true)} /> : <Empty title="Nothing matches" />}
            </div>
          </nav>
        ) : null}
        {showPlace ? <Place at={at} shown={shown} deep={deep} {...(phone ? { onList: () => setPicked(false) } : {})} /> : null}
      </div>
    </Dialog>
  );
}

/**
 * The layers of the place, apart from its head: the head redraws when the collection shown changes, and a layer that
 * tells its collection it changed after each draw would redraw with it, without end. Kept while the same ones show.
 */
const PlaceLayers = memo(
  function PlaceLayers(p: { layers: ReturnType<typeof nav.layers> }): ReactElement {
    return (
      <>
        {p.layers.map((l) => (
          <Guarded key={l.id} component={l.layer as ComponentType<{ target?: Ref }>} props={l.target ? { target: l.target } : {}} what="its dialogs" />
        ))}
      </>
    );
  },
  (a, b) => a.layers.length === b.layers.length && a.layers.every((l, i) => l.layer === b.layers[i]!.layer && l.id === b.layers[i]!.id && refKey(l.target) === refKey(b.layers[i]!.target)),
);

/**
 * The place picked under its head, as an editor's tab bar has it: its name (or the page's own title), its tools, the
 * main actions of what it shows as buttons, and the rest with the page's own in one menu. The page's search is a
 * field on the head's line while there is room; what doesn't fit goes to the row under the head.
 */
function Place(p: { at: readonly Segment[]; shown: ReturnType<typeof nav.shownAt>; deep: number; onList?: () => void }): ReactElement {
  const [titleEl, setTitleEl] = useState<HTMLElement | null>(null);
  const [toolsEl, setToolsEl] = useState<HTMLElement | null>(null);
  const [headEl, setHeadEl] = useState<HTMLElement | null>(null);
  const [ownEl, setOwnEl] = useState<HTMLElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const s = p.shown;
  const key = s.key;
  useEffect(() => {
    if (key && bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [key]);
  const label = s.kind === 'empty' ? '' : p.at[p.deep]?.ref ? nav.labelAt(p.at, p.deep) : s.node.label;
  // A thing opened from a place of Settings (a plugin) goes back to that place.
  const back = p.onList ?? (p.deep > 0 ? () => settingsAt.set(p.at.slice(0, -1)) : undefined);
  const layers = nav.layers(p.at);
  const fill = s.kind === 'page' && !!s.node.fill;
  const acts: ActionItem[] = s.kind === 'page' ? (s.node.actions?.(s.target) ?? []) : s.kind === 'collection' ? s.state.actions() : [];
  const nodeActs = splitActions(acts, 2);
  const ownW = useElementWidth(ownEl) ?? 0;
  const ph = usePaneHead({
    shown: s.kind === 'empty' ? undefined : s,
    line: headEl,
    reserve: TITLE_ROOM + ownW + ICON * (back ? 2 : 1),
    active: true,
    className: 'sp-settings-win__row',
    inlineSearch: true,
  });
  const menu = [...ph.pageActions.filter((a) => !ph.layout.icons.includes(a) && !ph.layout.rowActions.includes(a)), ...nodeActs.menu];
  return (
    <section className="sp-settings-win__place" aria-label={label}>
      <div className="sp-settings-win__head" ref={setHeadEl}>
        {back ? <IconButton icon="arrow-left" size="sm" label={p.onList ? 'All settings' : 'Back'} onClick={back} /> : null}
        {/* The page's own title (PageHead) takes the place of its name. */}
        <div className="sp-settings-win__title" ref={setTitleEl} />
        <span className="sp-settings-win__name">{label}</span>
        <div className="sp-settings-win__tools" ref={setToolsEl}>
          {ph.layout.line.map((t) => (
            <ToolHost key={t.id} tool={t} />
          ))}
        </div>
        <span className="sp-settings-win__own" ref={setOwnEl}>
          {nodeActs.buttons.map((a, i) => (
            <Button key={`${i}-${a.label}`} size="sm" variant={i === 0 && a.primary ? 'primary' : undefined} icon={a.icon} busy={a.busy} disabled={a.disabled} onClick={() => a.run()}>
              {a.label}
            </Button>
          ))}
        </span>
        {menu.length || ph.layout.icons.length || ph.search || ph.view.length ? (
          <HeadActions items={[...ph.layout.icons, ...menu]} icons={ph.layout.icons} menu={ph.view} label="More actions">
            {ph.search}
          </HeadActions>
        ) : null}
      </div>
      {ph.row}
      <div className="sp-settings-win__body sp-inspector" ref={bodyRef} data-fill={fill ? '' : undefined}>
        <PlaceLayers layers={layers} />
        {s.kind === 'empty' ? (
          <Empty title="Nothing here" />
        ) : (
          <PageHeadSlots slots={{ title: titleEl, tools: toolsEl, ...ph.takes }}>
            <ShownView shown={s} layout="workbench" collectionQuery={false} />
          </PageHeadSlots>
        )}
      </div>
    </section>
  );
}
