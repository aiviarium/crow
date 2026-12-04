/// <reference lib="dom" />
// Arranging the navigation in place (customise mode): while `nav.customising()` is on, the entries and sections the
// shell draws (each marked with `slotData`) can be dragged, with a pointer or with Alt and the arrows, to another place
// of their level, and each has a menu of how it opens and where it goes; each group has an Add of what it takes. A
// drag marks the places that take what is dragged and those that don't, and a refused drop says why. Outside
// customise mode none of this is there: a press opens, selects or scrolls as always.

import { type ReactNode } from 'react';
import { Button, Icon, Menu } from './kit.js';
import { openMenu } from './menus.js';
import { submenu, type Entry, type EntrySlot, type Level, type MenuItem, type Nav, type SectionEntry } from './nav.js';
import { withGroup, withGroupLabel, withoutGroup } from './nav-custom.js';
import { root } from './root.js';
import type { OpenMode } from './nav-custom.js';
import type { NavForm } from './types.js';

/**
 * Marks the element of an entry or section with its place in the person's arrangement (`data-slot-in`,
 * `data-slot-key`), so arranging (`bindArrange`) and a shell's menus know what it is.
 */
export const slotData = (slot: EntrySlot | undefined): Record<string, string> => (slot ? { 'data-slot-in': slot.in, 'data-slot-key': slot.key } : {});

/** How far a pointer moves before a press becomes a drag, in px: less is a click. */
export const DRAG_SLOP = 4;

const OPEN_LABELS: Record<OpenMode, string> = { tab: 'In the tab shown', keep: 'In a new tab', split: 'Beside' };
const SHOW_LABELS = { inline: 'Its items here', own: 'A page of its own' } as const;

/** An entry's menu while arranging: how it opens and shows, where it goes, its pin, and removing it. */
export function arrangeMenu(nav: Nav, slot: EntrySlot): MenuItem[] {
  const { in: container, key } = slot;
  const n = nav.node(key);
  if (!n) return [];
  const out: MenuItem[] = [];
  const opening = nav.opening(key);
  if (opening) out.push(submenu('Opens', opening.modes.map((m) => ({ label: OPEN_LABELS[m], checked: opening.mode === m, run: () => nav.setOpening(key, m) })), { icon: 'external-link' }));
  const showing = nav.showing(key);
  if (showing) out.push(submenu('Shows', showing.shows.map((s) => ({ label: SHOW_LABELS[s], checked: showing.show === s, run: () => nav.setShowing(key, s) })), { icon: 'list' }));
  if (container !== 'pinned' && !nav.isFixed(key)) {
    const to = nav
      .arrangement(nav.levelOfSlot(container))
      .targets.filter((t) => t.key !== container && nav.canPlace(key, t.key).ok)
      .map((t) => ({ label: t.label, run: () => void nav.moveNode(key, t.key) }));
    if (to.length) out.push(submenu('Move to', to, { icon: 'move' }));
  }
  if (container === 'pinned' || nav.pinned(key)) out.push({ label: 'Unpin', icon: 'pin-off', run: () => nav.pin(key, false) });
  else if (nav.canPin(key)) out.push({ label: 'Pin to the top', icon: 'pin', run: () => nav.pin(key, true) });
  if (container !== 'pinned' && nav.canHide(key) && !nav.isFixed(key)) out.push({ label: 'Remove', icon: 'x', danger: true, run: () => nav.hide(key, true) });
  return out;
}

/** What can be added to a container, as menu entries; a group of the person's can be made at a level's end. */
export function addMenu(nav: Nav, container: string): MenuItem[] {
  return nav.candidates(container).map((n) => ({ label: n.label, icon: n.icon ?? 'file', run: () => nav.addTo(n.id, container) }));
}

/** A section's menu while arranging: moving it, resetting it, and naming or removing a group of the person's. */
export function sectionMenu(nav: Nav, slot: EntrySlot): MenuItem[] {
  const key = slot.key;
  const mine = key.includes('#mine:');
  const out: MenuItem[] = [
    { label: 'Move up', icon: 'arrow-up', disabled: !nav.canMoveSlot(slot.in, key, -1), run: () => void nav.moveSlot(slot.in, key, -1) },
    { label: 'Move down', icon: 'arrow-down', disabled: !nav.canMoveSlot(slot.in, key, 1), run: () => void nav.moveSlot(slot.in, key, 1) },
  ];
  if (mine) {
    out.push({
      label: 'Rename',
      icon: 'pencil',
      group: 'mine',
      run: () =>
        void root.overlays
          .ask<string | undefined>('prompt', { title: 'Rename group', field: { key: 'label', kind: 'text', title: 'Name', required: true }, value: nav.slotLabel(key), confirm: 'Rename' })
          .then((label) => label?.trim() && nav.setCustom(withGroupLabel(nav.custom(), key, label))),
    });
  }
  out.push({ label: 'Reset group', icon: 'rotate-ccw', group: 'reset', run: () => nav.resetSlot(key) });
  if (mine) out.push({ label: 'Remove group', icon: 'trash', danger: true, run: () => nav.setCustom(withoutGroup(nav.custom(), key)) });
  else if (nav.canHide(key)) out.push({ label: 'Remove group', icon: 'x', danger: true, run: () => nav.hide(key, true) });
  return out;
}

/** What a finger drags an entry or group by, and where Alt with the arrows moves it from. */
function Grip(p: { label: string }): ReactNode {
  return (
    <button type="button" className="sp-arrange__grip" data-arrange-grip="" aria-label={`Move ${p.label}`} aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown" data-tip="Drag, or Alt and the arrows">
      <Icon name="grip-vertical" size="sm" />
    </button>
  );
}

/** A group's Add: what it takes and doesn't have yet; nothing while there is nothing to add. */
export function ArrangeAdd(p: { nav: Nav; container: string; label?: string; tile?: boolean }): ReactNode {
  const items = addMenu(p.nav, p.container);
  if (!items.length) return null;
  const name = `Add to ${p.label ?? p.nav.slotLabel(p.container)}`;
  return (
    <span className={p.tile ? 'sp-arrange__add sp-arrange__add--tile' : 'sp-arrange__add'} data-arrange-add="">
      <Menu items={items} label={name} icon="plus">
        {p.tile ? undefined : (
          <>
            <Icon name="plus" size="sm" />
            <span>Add</span>
          </>
        )}
      </Menu>
    </span>
  );
}

/** Makes a group of the person's in a container and asks its name. */
async function newGroup(nav: Nav, container: string): Promise<void> {
  const label = await root.overlays.ask<string | undefined>('prompt', { title: 'New group', field: { key: 'label', kind: 'text', title: 'Name', required: true }, confirm: 'Add' });
  if (label?.trim()) nav.setCustom(withGroup(nav.custom(), container, label)[0]);
}

/** The container a level's own entries and groups go in, when it has one (the root has only groups). */
const topOf = (level: Level): string | undefined => (level.container && level.container !== 'root' ? level.container : undefined);
/** The container a section's entries go in: Pinned, or its key. */
const holdOf = (e: SectionEntry): string => (e.id === 'pinned' ? 'pinned' : (e.slot?.key ?? e.id));
const sectionLabel = (nav: Nav, e: SectionEntry): string => e.label ?? nav.slotLabel(holdOf(e));

/**
 * A level drawn for arranging, in the form the shell draws it: rows in a side bar or drawer, shelves of tiles at
 * home, boxes of tiles on a rail. Each group takes drops (`data-drop-into`) and has an Add.
 */
export function ArrangeLevel(p: { nav: Nav; level: Level; form: NavForm; label?: string }): ReactNode {
  if (p.form === 'home') return <ArrangeShelves {...p} />;
  if (p.form === 'rail') return <ArrangeRail {...p} />;
  const top = topOf(p.level);
  return (
    <nav className="sp-side sp-arrange" data-part="nav-level" data-form={p.form} data-arranging="" aria-label={p.label ?? 'Navigation'}>
      <ul className="sp-arrange__list" {...(top ? { 'data-drop-into': top } : {})}>
        {p.level.entries.map((e) => (
          <ArrangeItem key={`${e.kind}:${e.id}`} nav={p.nav} entry={e} />
        ))}
      </ul>
      <div className="sp-arrange__foot">
        {top ? <ArrangeAdd nav={p.nav} container={top} label={p.level.title} /> : null}
        <Button size="sm" variant="ghost" icon="folder-plus" onClick={() => void newGroup(p.nav, top ?? 'apps')}>
          New group
        </Button>
      </div>
    </nav>
  );
}

function ArrangeItem(p: { nav: Nav; entry: Entry }): ReactNode {
  const e = p.entry;
  if (e.kind === 'section') {
    const hold = holdOf(e);
    const label = sectionLabel(p.nav, e);
    return (
      <li className="sp-arrange__section" data-drop-into={hold}>
        <div className="sp-arrange__head" {...slotData(e.slot)}>
          {e.slot ? <Grip label={label} /> : null}
          <span className="sp-arrange__label" data-arrange-label="">
            {label}
          </span>
          {e.slot ? <Menu items={sectionMenu(p.nav, e.slot)} label={`Arrange ${label}`} /> : null}
        </div>
        <ul className="sp-arrange__list">
          {e.entries.map((x) => (
            <ArrangeItem key={`${x.kind}:${x.id}`} nav={p.nav} entry={x} />
          ))}
        </ul>
        <ArrangeAdd nav={p.nav} container={hold} label={label} />
      </li>
    );
  }
  const fixed = !e.slot || p.nav.isFixed(e.slot.key);
  const items = e.slot ? arrangeMenu(p.nav, e.slot) : [];
  return (
    <li className="sp-arrange__item" {...slotData(e.slot)} data-fixed={fixed ? '' : undefined}>
      <div className="sp-side__row sp-arrange__row">
        {fixed ? <span className="sp-arrange__grip" aria-hidden="true" /> : <Grip label={e.label} />}
        <span className="sp-side__icon">
          <Icon name={e.icon ?? 'file'} size="sm" />
        </span>
        <span className="sp-side__label" data-arrange-label="">
          {e.label}
        </span>
        {items.length ? <Menu items={items} label={`Arrange ${e.label}`} /> : null}
      </div>
    </li>
  );
}

/** A tile while arranging: a press opens its menu (a sheet on a phone), a drag moves it. */
function ArrangeTile(p: { nav: Nav; entry: Exclude<Entry, SectionEntry>; rail?: boolean }): ReactNode {
  const e = p.entry;
  const items = e.slot ? arrangeMenu(p.nav, e.slot) : [];
  const fixed = !e.slot || p.nav.isFixed(e.slot.key);
  return (
    <button
      type="button"
      className={p.rail ? 'sp-imm-tab sp-arrange__tile' : 'sp-imm-tile sp-arrange__tile'}
      aria-label={e.label}
      aria-haspopup={items.length ? 'menu' : undefined}
      aria-keyshortcuts={fixed ? undefined : 'Alt+ArrowLeft Alt+ArrowRight'}
      data-fixed={fixed ? '' : undefined}
      data-tip={e.label}
      {...slotData(e.slot)}
      onClick={(ev) => items.length && openMenu(ev.currentTarget, items, { label: `Arrange ${e.label}`, sheet: true })}
    >
      {p.rail ? (
        <Icon name={e.icon ?? 'file'} />
      ) : (
        <>
          <span className="sp-imm-mark">
            <Icon name={e.icon ?? 'grid'} />
          </span>
          <span className="sp-imm-tile__label">{e.label}</span>
        </>
      )}
    </button>
  );
}

/** Home's shelves while arranging: a shelf per group, its tiles in a row, and an Add tile at its end. */
function ArrangeShelves(p: { nav: Nav; level: Level; label?: string }): ReactNode {
  const top = topOf(p.level);
  const loose = p.level.entries.filter((e): e is Exclude<Entry, SectionEntry> => e.kind !== 'section');
  const shelf = (key: string, hold: string, label: string | undefined, entries: readonly Entry[], slot?: EntrySlot) => (
    <section key={key} className="sp-imm-shelf sp-arrange__shelf" data-drop-into={hold} aria-label={label}>
      {label ? (
        <h2 className="sp-arrange__head" {...slotData(slot)}>
          {slot ? <Grip label={label} /> : null}
          <span className="sp-arrange__label" data-arrange-label="">
            {label}
          </span>
          {slot ? <Menu items={sectionMenu(p.nav, slot)} label={`Arrange ${label}`} /> : null}
        </h2>
      ) : null}
      <div className="sp-imm-tiles" data-arrange-axis="x" role="list">
        {entries.flatMap((x) => (x.kind === 'section' ? x.entries : [x])).map((x) =>
          x.kind === 'section' ? null : (
            <span key={`${x.kind}:${x.id}`} role="listitem" className="sp-arrange__cell">
              <ArrangeTile nav={p.nav} entry={x} />
            </span>
          ),
        )}
        <ArrangeAdd nav={p.nav} container={hold} {...(label ? { label } : {})} tile />
      </div>
    </section>
  );
  return (
    <div className="sp-nav-home sp-arrange" data-part="nav-level" data-form="home" data-arranging="">
      {top && loose.length ? shelf('loose', top, undefined, loose) : null}
      {p.level.entries.map((e) => (e.kind === 'section' ? shelf(e.id, holdOf(e), sectionLabel(p.nav, e), e.entries, e.slot) : null))}
      <div className="sp-arrange__foot">
        <Button size="sm" variant="ghost" icon="folder-plus" onClick={() => void newGroup(p.nav, top ?? 'apps')}>
          New group
        </Button>
      </div>
    </div>
  );
}

/** The rail while arranging: its boxes open, each with its menu and an Add tile, and its tiles to drag. */
function ArrangeRail(p: { nav: Nav; level: Level; label?: string }): ReactNode {
  const top = topOf(p.level);
  return (
    <nav className="sp-imm-rail sp-imm-rail--start sp-arrange" aria-label={p.label ?? 'Pages'} data-part="nav-level" data-form="rail" data-arranging="" {...(top ? { 'data-drop-into': top } : {})}>
      {p.level.entries.map((e) => {
        if (e.kind !== 'section') return <ArrangeTile key={`${e.kind}:${e.id}`} nav={p.nav} entry={e} rail />;
        const label = sectionLabel(p.nav, e);
        return (
          <div key={e.id} className="sp-imm-rail__group sp-arrange__box" role="group" aria-label={label} data-drop-into={holdOf(e)}>
            {e.slot ? (
              <span className="sp-arrange__box-head" {...slotData(e.slot)}>
                <Menu items={sectionMenu(p.nav, e.slot)} label={`Arrange ${label}`} />
              </span>
            ) : null}
            {e.entries.map((x) => (x.kind === 'section' ? null : <ArrangeTile key={`${x.kind}:${x.id}`} nav={p.nav} entry={x} rail />))}
            <ArrangeAdd nav={p.nav} container={holdOf(e)} label={label} tile />
          </div>
        );
      })}
      {top ? <ArrangeAdd nav={p.nav} container={top} {...(p.level.title ? { label: p.level.title } : {})} tile /> : null}
    </nav>
  );
}

/** The arrangement's own controls, for a shell's customise bar: a new group, reset all, done. */
export function ArrangeBar(p: { nav: Nav }): ReactNode {
  const reset = async () => {
    const ok = await root.overlays.ask<boolean>('confirm', { title: 'Reset the navigation?', body: 'Its order, groups, pins and removed entries go back to the default.', confirm: 'Reset', danger: true });
    if (ok) p.nav.setCustom({});
  };
  return (
    <div className="sp-arrange-bar" data-part="arrange-bar" role="toolbar" aria-label="Customise navigation">
      <span className="sp-arrange-bar__title">Customise</span>
      <Button size="sm" variant="ghost" icon="rotate-ccw" onClick={() => void reset()}>
        Reset all
      </Button>
      <Button size="sm" variant="primary" onClick={() => p.nav.setCustomising(false)}>
        Done
      </Button>
    </div>
  );
}

// ---------- dragging ----------

/** What a pointer is over during a drag: an entry or section (`key`, before or after it), or a container to go into. */
interface Over {
  el: HTMLElement;
  in: string;
  key?: string;
  after?: boolean;
}

const slotOf = (el: Element | null): EntrySlot | undefined => {
  const s = el?.closest<HTMLElement>('[data-slot-key]');
  return s?.dataset.slotIn && s.dataset.slotKey ? { in: s.dataset.slotIn, key: s.dataset.slotKey } : undefined;
};

/**
 * Where a drop at an element would go: an entry dragged onto a group's own head or icon goes into the group, and onto
 * an entry next to it, before or after by the half it is over; anywhere else in a group (`data-drop-into`), last in it.
 * A section only goes next to another.
 */
export function overAt(el: Element | null, pos: { x: number; y: number }, isSection: boolean): Over | undefined {
  if (!el) return undefined;
  const entry = el.closest<HTMLElement>('[data-slot-key]');
  const into = el.closest<HTMLElement>('[data-drop-into]');
  if (entry && !isSection) {
    if (entry.dataset.dropInto) return { el: entry, in: entry.dataset.dropInto };
    if (into?.dataset.dropInto && into.dataset.dropInto === entry.dataset.slotKey) return { el: into, in: into.dataset.dropInto };
  }
  if (entry && (!into || into.contains(entry))) {
    const r = entry.getBoundingClientRect();
    const x = entry.closest<HTMLElement>('[data-arrange-axis]')?.dataset.arrangeAxis === 'x';
    return { el: entry, in: entry.dataset.slotIn!, key: entry.dataset.slotKey!, after: x ? pos.x > r.left + r.width / 2 : pos.y > r.top + r.height / 2 };
  }
  if (into && !isSection) return { el: into, in: into.dataset.dropInto! };
  return undefined;
}

/**
 * Makes the shell's navigation arrangeable while `nav.customising()` is on: drags of what `slotData` marks (with a
 * mouse from anywhere on it, with a finger from its grip or a tile), and Alt with the arrows on what has focus. Every
 * container (`data-drop-into`) is marked while a drag is on, as taking it or not. Returns the disposer.
 */
export function bindArrange(nav: Nav): () => void {
  let drag: { slot: EntrySlot; el: HTMLElement; label: string; x: number; y: number; moving: boolean; section: boolean; over?: Over; ghost?: HTMLElement } | undefined;

  const clearMarks = () => {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-drop], [data-drop-refused], [data-takes], [data-dragging]'))) {
      delete el.dataset.drop;
      delete el.dataset.dropRefused;
      delete el.dataset.takes;
      delete el.dataset.dragging;
    }
    document.documentElement.removeAttribute('data-arranging');
  };

  const begin = () => {
    if (!drag) return;
    drag.moving = true;
    drag.el.dataset.dragging = '';
    document.documentElement.setAttribute('data-arranging', '');
    // Every group says whether it takes the entry dragged; a section only moves among its siblings.
    if (!drag.section) for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-drop-into]'))) {
      const ok = nav.canDrop(drag.slot, { in: el.dataset.dropInto! }).ok;
      el.dataset.takes = ok || el.dataset.dropInto === drag.slot.in ? 'yes' : 'no';
    }
    const ghost = document.createElement('div');
    ghost.className = 'sp-ui sp-arrange-ghost';
    ghost.setAttribute('aria-hidden', 'true');
    ghost.textContent = drag.label;
    document.body.append(ghost);
    drag.ghost = ghost;
  };

  const move = (e: PointerEvent) => {
    if (!drag) return;
    if (!drag.moving) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < DRAG_SLOP) return;
      begin();
    }
    e.preventDefault();
    const ghost = drag.ghost!;
    ghost.style.transform = `translate(${e.clientX + 12}px, ${e.clientY + 12}px)`;
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-drop], [data-drop-refused]'))) {
      delete el.dataset.drop;
      delete el.dataset.dropRefused;
    }
    const over = overAt(document.elementFromPoint(e.clientX, e.clientY), { x: e.clientX, y: e.clientY }, drag.section);
    drag.over = over;
    const verdict = over ? nav.canDrop(drag.slot, over) : undefined;
    if (over) {
      over.el.dataset.drop = over.key ? (over.after ? 'after' : 'before') : 'into';
      if (!verdict?.ok) over.el.dataset.dropRefused = '';
    }
    // A refused drop says why, where the pointer is.
    ghost.toggleAttribute('data-refused', verdict?.ok === false);
    ghost.textContent = verdict && !verdict.ok ? verdict.reason : drag.label;
  };

  const swallow = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const end = (dropIt: boolean) => {
    const d = drag;
    drag = undefined;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', cancel);
    if (!d) return;
    d.ghost?.remove();
    clearMarks();
    if (!d.moving) return;
    // The click that ends a drag is not a click on what was dragged; where none comes, the next press clears it.
    window.addEventListener('click', swallow, { capture: true, once: true });
    window.addEventListener('pointerdown', () => window.removeEventListener('click', swallow, { capture: true }), { capture: true, once: true });
    if (dropIt && d.over) {
      const { in: c, key, after } = d.over;
      nav.drop(d.slot, { in: c, ...(key ? { key, after: !!after } : {}) });
    }
  };
  const up = () => end(true);
  const cancel = () => end(false);

  const down = (e: PointerEvent) => {
    if (!nav.customising() || e.button !== 0 || drag) return;
    const t = e.target as Element | null;
    // Controls inside an entry (its menu, the Add) stay controls.
    if (!t || t.closest('[data-part="menu"], [data-arrange-add], input, textarea, [role="menuitem"]')) return;
    const el = t.closest<HTMLElement>('[data-slot-key]');
    const slot = slotOf(el);
    if (!el || !slot || nav.isFixed(slot.key)) return;
    // A finger scrolls the navigation unless it starts on a grip, or on a tile, which is a grip of its own.
    if (e.pointerType === 'touch' && !t.closest('[data-arrange-grip], .sp-imm-tile, .sp-imm-tab, .sp-bench__act')) return;
    const n = nav.node(slot.key);
    const label = el.getAttribute('aria-label') || el.querySelector('[data-arrange-label]')?.textContent?.trim() || el.textContent?.trim() || slot.key;
    drag = { slot, el, label, x: e.clientX, y: e.clientY, moving: false, section: !n || n.kind === 'section' };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  };

  const key = (e: KeyboardEvent) => {
    if (!nav.customising()) return;
    if (e.key === 'Escape' && drag?.moving) {
      e.preventDefault();
      e.stopPropagation();
      end(false);
      return;
    }
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const back = e.key === 'ArrowUp' || e.key === 'ArrowLeft';
    if (!back && e.key !== 'ArrowDown' && e.key !== 'ArrowRight') return;
    const slot = slotOf(e.target as Element | null);
    if (!slot) return;
    e.preventDefault();
    if (!nav.nudge(slot.in, slot.key, back ? -1 : 1)) return;
    // What had focus is drawn anew where it went: focus follows it there.
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-slot-key="${CSS.escape(slot.key)}"]`);
      (el?.matches('button, [tabindex]') ? el : el?.querySelector<HTMLElement>('button, [tabindex]'))?.focus();
    });
  };

  document.addEventListener('pointerdown', down, true);
  window.addEventListener('keydown', key, true);
  return () => {
    end(false);
    document.removeEventListener('pointerdown', down, true);
    window.removeEventListener('keydown', key, true);
  };
}
