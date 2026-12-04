/// <reference lib="dom" />
// The board: columns of cards, such as issues by state. While a person arranges it, a card moves with a drag (a finger
// by its grip) or with Alt and the arrows, and where it would go is marked.

import { useCallback, useEffect, useMemo, useRef, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { cx } from './common.js';
import { def } from './def.js';
import { Badge, DOT, Icon, Menu } from './kit.js';
import { itemMenu } from './menus.js';
import { AvatarStack } from './primitives.js';
import type { BoardCard, BoardColumn, BoardDrop } from './types.js';

// ---------- where a card goes ----------

/**
 * Where card `id` goes when it is put before or after `target` in `column`, or (no target) last in it: its column and
 * new neighbours. Undefined where it already is.
 */
export function boardDropAt(columns: readonly BoardColumn[], id: string, column: string, target?: { id: string; after: boolean }): BoardDrop | undefined {
  const col = columns.find((c) => c.id === column);
  const from = columns.find((c) => c.cards.some((x) => x.id === id));
  if (!col || !from || target?.id === id) return undefined;
  const before = col.cards.map((x) => x.id);
  const rest = before.filter((k) => k !== id);
  const i = target ? rest.indexOf(target.id) : -1;
  const at = target && i >= 0 ? i + (target.after ? 1 : 0) : rest.length;
  const now = [...rest.slice(0, at), id, ...rest.slice(at)];
  if (from.id === col.id && now.every((k, j) => k === before[j])) return undefined;
  const after = rest[at - 1];
  const next = rest[at];
  return { column, ...(after !== undefined ? { after } : {}), ...(next !== undefined ? { before: next } : {}) };
}

/** Where Alt and an arrow move a card: up or down in its column, or to the column beside it at the same height. */
export function boardNudge(columns: readonly BoardColumn[], id: string, dir: 'up' | 'down' | 'left' | 'right'): BoardDrop | undefined {
  const ci = columns.findIndex((c) => c.cards.some((x) => x.id === id));
  if (ci < 0) return undefined;
  const cards = columns[ci]!.cards;
  const i = cards.findIndex((x) => x.id === id);
  if (dir === 'up') return i > 0 ? boardDropAt(columns, id, columns[ci]!.id, { id: cards[i - 1]!.id, after: false }) : undefined;
  if (dir === 'down') return i + 1 < cards.length ? boardDropAt(columns, id, columns[ci]!.id, { id: cards[i + 1]!.id, after: true }) : undefined;
  const to = columns[ci + (dir === 'left' ? -1 : 1)];
  if (!to) return undefined;
  const target = to.cards[Math.min(i, to.cards.length - 1)];
  return boardDropAt(columns, id, to.id, target ? { id: target.id, after: i >= to.cards.length } : undefined);
}

/** How far a pointer moves before a press on a card becomes a drag, in px. */
const DRAG_SLOP = 4;
/** How near the board's side a drag scrolls it, and how far each frame, in px. */
const EDGE = 48;
const EDGE_STEP = 12;

const NUDGE: Record<string, 'up' | 'down' | 'left' | 'right'> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

const cardSel = (id: string) => `[data-card="${CSS.escape(id)}"]`;

export const Board = def('sparrow.board@1', (p) => {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const movable = !!p.arranging && !!p.onMove;
  const byId = useMemo(() => {
    const m = new Map<string, BoardCard>();
    for (const c of p.columns) for (const x of c.cards) m.set(x.id, x);
    return m;
  }, [p.columns]);
  const live = useRef({ p, byId });
  live.current = { p, byId };
  const refocus = useRef<string | undefined>(undefined);
  const dragOff = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => dragOff.current?.(), []);

  /** True where a card may go there, else why not ('' with no reason). */
  const verdict = (id: string, to: BoardDrop): true | string => {
    const v = live.current.p.canMove?.(id, to);
    return v === undefined || v === true ? true : typeof v === 'string' ? v : '';
  };
  const moveCard = (id: string, to: BoardDrop) => {
    refocus.current = id;
    live.current.p.onMove?.(id, to);
  };

  // A moved card is drawn anew in its column: focus follows it there.
  useEffect(() => {
    const id = refocus.current;
    if (!id) return;
    const el = boxRef.current?.querySelector<HTMLElement>(cardSel(id));
    if (!el) return;
    refocus.current = undefined;
    if (boxRef.current?.contains(document.activeElement) || document.activeElement === document.body) el.focus({ preventScroll: true });
  }, [p.columns]);

  // A board opens on its first column with cards when that one is out of view, as on a phone, one column wide.
  const started = useRef(false);
  useEffect(() => {
    const box = boxRef.current;
    if (started.current || !box) return;
    const first = p.columns.find((c) => c.cards.length > 0);
    if (!first) return;
    started.current = true;
    const col = box.querySelector<HTMLElement>(`[data-column="${CSS.escape(first.id)}"]`);
    if (!col) return;
    const b = box.getBoundingClientRect();
    const r = col.getBoundingClientRect();
    if (r.left < b.left || r.right > b.right) box.scrollLeft += r.left - b.left;
  }, [p.columns]);

  /** Where a drop at a point would go: before or after the card under it by its half, else last in the column. */
  const dropAt = (x: number, y: number): { mark: HTMLElement; column: string; target?: { id: string; after: boolean }; place: 'before' | 'after' | 'into' } | undefined => {
    const box = boxRef.current;
    const under = document.elementFromPoint(x, y);
    const colEl = under?.closest<HTMLElement>('[data-column]');
    if (!box || !colEl || !box.contains(colEl)) return undefined;
    const column = colEl.dataset.column!;
    const card = under?.closest<HTMLElement>('[data-card]');
    if (card && colEl.contains(card)) {
      const r = card.getBoundingClientRect();
      const after = y > r.top + r.height / 2;
      return { mark: card, column, target: { id: card.dataset.card!, after }, place: after ? 'after' : 'before' };
    }
    return { mark: colEl, column, place: 'into' };
  };

  const startDrag = (id: string, el: HTMLElement, x0: number, y0: number) => {
    const box = boxRef.current;
    if (!box) return;
    let moving = false;
    let ghost: HTMLElement | undefined;
    let to: BoardDrop | undefined;
    const label = live.current.byId.get(id)?.label ?? id;
    const clearMarks = () => {
      for (const m of Array.from(box.querySelectorAll<HTMLElement>('[data-drop], [data-drop-refused]'))) {
        delete m.dataset.drop;
        delete m.dataset.dropRefused;
      }
    };
    // Near the board's edge a drag scrolls it, so a column out of view can take the card; the marks follow.
    let last: { clientX: number; clientY: number } | undefined;
    let frame = 0;
    const edgeScroll = () => {
      frame = 0;
      if (!last || !moving) return;
      const r = box.getBoundingClientRect();
      const dx = last.clientX < r.left + EDGE ? -1 : last.clientX > r.right - EDGE ? 1 : 0;
      if (!dx) return;
      const before = box.scrollLeft;
      box.scrollLeft += dx * EDGE_STEP;
      if (box.scrollLeft === before) return;
      mark(last);
      frame = requestAnimationFrame(edgeScroll);
    };
    const mark = (e: { clientX: number; clientY: number }) => {
      clearMarks();
      const over = dropAt(e.clientX, e.clientY);
      const drop = over ? boardDropAt(live.current.p.columns, id, over.column, over.target) : undefined;
      const v = drop ? verdict(id, drop) : '';
      to = v === true ? drop : undefined;
      if (over && (drop || over.target?.id !== id)) {
        over.mark.dataset.drop = over.place;
        if (v !== true) over.mark.dataset.dropRefused = '';
      }
      ghost!.style.transform = `translate(${e.clientX + 12}px, ${e.clientY + 12}px)`;
      ghost!.toggleAttribute('data-refused', !!over && v !== true);
      ghost!.textContent = typeof v === 'string' && v ? v : label;
    };
    const move = (e: PointerEvent) => {
      if (!moving) {
        if (Math.hypot(e.clientX - x0, e.clientY - y0) < DRAG_SLOP) return;
        moving = true;
        el.dataset.dragging = '';
        box.dataset.dragging = '';
        ghost = document.createElement('div');
        ghost.className = 'sp-ui sp-arrange-ghost';
        ghost.setAttribute('aria-hidden', 'true');
        document.body.append(ghost);
      }
      e.preventDefault();
      last = { clientX: e.clientX, clientY: e.clientY };
      mark(last);
      if (!frame) frame = requestAnimationFrame(edgeScroll);
    };
    const swallow = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
    };
    const end = (dropIt: boolean) => {
      dragOff.current = undefined;
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', esc, true);
      ghost?.remove();
      clearMarks();
      delete el.dataset.dragging;
      delete box.dataset.dragging;
      if (!moving) return;
      // The click that ends a drag is not a press on the card.
      window.addEventListener('click', swallow, { capture: true, once: true });
      window.addEventListener('pointerdown', () => window.removeEventListener('click', swallow, { capture: true }), { capture: true, once: true });
      if (dropIt && to) moveCard(id, to);
    };
    const up = () => end(true);
    const cancel = () => end(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !moving) return;
      e.preventDefault();
      e.stopPropagation();
      end(false);
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', esc, true);
    dragOff.current = () => end(false);
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!movable || e.button !== 0 || dragOff.current) return;
    const t = e.target as Element;
    if (t.closest('[data-part="menu"]')) return;
    const card = t.closest<HTMLElement>('[data-card]');
    const id = card?.dataset.card;
    if (!card || !id || byId.get(id)?.fixed) return;
    // A finger scrolls the board unless it starts on a grip.
    if (e.pointerType === 'touch' && !t.closest('.sp-board__grip')) return;
    startDrag(id, card, e.clientX, e.clientY);
  };

  /** The arrows move between cards: up and down in a column, left and right to the column beside it. */
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const card = (e.target as Element).closest<HTMLElement>('[data-card]');
    const id = card?.dataset.card;
    const dir = NUDGE[e.key];
    if (!id || !dir || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    if (e.altKey) {
      if (!movable) return;
      const to = boardNudge(p.columns, id, dir);
      if (to && verdict(id, to) === true) moveCard(id, to);
      return;
    }
    const ci = p.columns.findIndex((c) => c.cards.some((x) => x.id === id));
    const i = p.columns[ci]!.cards.findIndex((x) => x.id === id);
    let next: BoardCard | undefined;
    if (dir === 'up') next = p.columns[ci]!.cards[i - 1];
    else if (dir === 'down') next = p.columns[ci]!.cards[i + 1];
    else {
      const step = dir === 'left' ? -1 : 1;
      for (let j = ci + step; j >= 0 && j < p.columns.length && !next; j += step) {
        const cs = p.columns[j]!.cards;
        next = cs[Math.min(i, cs.length - 1)];
      }
    }
    if (next) boxRef.current?.querySelector<HTMLElement>(cardSel(next.id))?.focus();
  };

  const menuFor = useCallback((target: Element) => {
    const id = target.closest<HTMLElement>('[data-card]')?.dataset.card;
    const card = id ? live.current.byId.get(id) : undefined;
    return card && live.current.p.menu ? live.current.p.menu(card) : [];
  }, []);
  const attach = useCallback(
    (el: HTMLDivElement | null) => {
      boxRef.current = el;
      return el ? itemMenu(menuFor)(el) : undefined;
    },
    [menuFor],
  );

  return (
    <div
      ref={attach}
      className="sp-board"
      data-part="board"
      role="group"
      aria-label={p.label}
      aria-description={movable ? 'Alt with the arrow keys moves the focused card' : undefined}
      aria-busy={p.loading ? 'true' : undefined}
      data-arranging={movable ? '' : undefined}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
    >
      {p.columns.map((c) => {
        const acts = p.columnMenu?.(c) ?? [];
        return (
          <section key={c.id} className="sp-board__col" data-column={c.id} aria-label={`${c.label}, ${c.cards.length}`}>
            <header className="sp-board__head">
              {c.color ? <span className="sp-board__dot" style={{ background: c.color }} aria-hidden="true" /> : c.icon ? <Icon name={c.icon} size="sm" /> : null}
              <h3 className="sp-board__name">{c.label}</h3>
              <span className="sp-board__count">{c.cards.length}</span>
              {acts.length > 0 && <Menu items={acts} label={`${c.label} actions`} />}
            </header>
            <ul className="sp-board__cards">
              {c.cards.map((x) => (
                <li key={x.id} className="sp-board__slot">
                  <button
                    type="button"
                    className="sp-board__card"
                    data-card={x.id}
                    data-current={p.current === x.id ? '' : undefined}
                    aria-current={p.current === x.id ? 'true' : undefined}
                    onClick={() => p.onOpen?.(x.id)}
                  >
                    {movable && !x.fixed && (
                      <span className="sp-board__grip" aria-hidden="true">
                        <Icon name="grip" size="sm" />
                      </span>
                    )}
                    {(x.kicker || x.status) && (
                      <span className="sp-board__kicker">
                        {x.status && <span className={cx('sp-dot', DOT[x.status.tone])} />}
                        {x.kicker}
                        {x.status?.label && <span className="sp-sr-only">{x.status.label}</span>}
                      </span>
                    )}
                    <span className="sp-board__title">
                      {x.icon && <Icon name={x.icon} size="sm" />}
                      {x.label}
                    </span>
                    {(x.badges?.length || x.marks?.length || x.people?.length) && (
                      <span className="sp-board__foot">
                        {x.badges?.map((b) => (
                          <Badge key={b.label} {...(b.tone ? { tone: b.tone } : {})}>
                            {b.label}
                          </Badge>
                        ))}
                        {x.marks
                          ?.filter((m) => m.value !== 0)
                          .map((m) => (
                            <span key={m.label} className="sp-item-mark" data-tone={m.tone}>
                              {m.icon && <Icon name={m.icon} size="sm" />}
                              {m.value !== undefined && <span aria-hidden="true">{m.value}</span>}
                              <span className="sp-sr-only">{m.label}</span>
                            </span>
                          ))}
                        {x.people?.length ? <AvatarStack people={x.people} size="sm" max={3} /> : null}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
});
