// Touch gestures for phones, after Nocturne's lib/gestures.ts and lib/swipe.ts: the decisions as pure functions, so
// they are tested without a finger, and small pointer helpers built on them and on ui-sdk's velocity tracker.
// Distances are px, velocities px per ms (positive: right or down). Sheets and their snap points are ui-sdk's.

import { createVelocityTracker, rubberBand } from '@ui-sdk/solid/gesture';

/** Movement before a gesture picks a direction; until then a scroll can still win. */
export const LOCK_DISTANCE = 10;
/** The strip at the left edge of a screen where a swipe back starts. */
export const EDGE_WIDTH = 24;
/** How long a finger rests before a press opens a menu. */
export const LONG_PRESS_MS = 500;

/** Which way a drag goes once it has moved far enough, or null while it is undecided. */
export function lockDirection(dx: number, dy: number): 'x' | 'y' | null {
  if (Math.hypot(dx, dy) < LOCK_DISTANCE) return null;
  return Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
}

/**
 * Whether a swipe from the left edge goes back when the finger lifts: past 35% of the width, or a flick to the right
 * faster than 0.5 px/ms that moved at least 24px. A flick back to the left cancels however far it went.
 */
export function swipeBack(g: { dx: number; vx: number; width: number }): 'back' | 'cancel' {
  if (g.vx < -0.3) return 'cancel';
  if (g.dx >= g.width * 0.35) return 'back';
  if (g.vx > 0.5 && g.dx >= 24) return 'back';
  return 'cancel';
}

/** What a list row does when let go after a sideways swipe. */
export type RowSwipe = 'close' | 'leading' | 'trailing' | 'full-leading' | 'full-trailing';

/**
 * A row reveals its trailing actions when dragged left past half their width, its leading ones when dragged right; a
 * drag past 60% of the row, or a fast flick past the actions, runs the first action on that side (a full swipe). A
 * side without actions does not open.
 */
export function rowSwipe(g: { dx: number; vx: number; width: number; leading: number; trailing: number }): RowSwipe {
  const left = g.dx < 0;
  const reveal = left ? g.trailing : g.leading;
  if (!reveal) return 'close';
  const d = Math.abs(g.dx);
  const fast = left ? g.vx < -0.8 : g.vx > 0.8;
  if (d >= g.width * 0.6 || (fast && d > reveal)) return left ? 'full-trailing' : 'full-leading';
  if (d >= reveal / 2 || (fast && d > 16)) return left ? 'trailing' : 'leading';
  return 'close';
}

/** How far the screen follows an edge swipe: with the finger, then slower past the width (a rubber band). */
export function edgeFollow(dx: number, width: number): number {
  if (dx <= 0) return 0;
  return dx <= width ? dx : width + rubberBand(dx - width, width);
}

/**
 * A long press on a touch screen: `onPress` runs when a finger rests 500ms without moving more than 8px. A mouse
 * never long-presses; it right-clicks. The click that ends the press is swallowed. Returns the remover.
 */
export function longPress(el: HTMLElement, onPress: (at: { x: number; y: number }, target: EventTarget | null) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let start: { x: number; y: number } | undefined;
  let fired = false;
  const end = () => {
    clearTimeout(timer);
    timer = undefined;
    start = undefined;
  };
  const down = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    fired = false;
    start = { x: e.clientX, y: e.clientY };
    const target = e.target;
    timer = setTimeout(() => {
      fired = true;
      const at = start!;
      end();
      onPress(at, target);
    }, LONG_PRESS_MS);
  };
  const move = (e: PointerEvent) => {
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) end();
  };
  const click = (e: MouseEvent) => {
    if (!fired) return;
    fired = false;
    e.preventDefault();
    e.stopPropagation();
  };
  // A long press would also open the browser's own menu.
  const menu = (e: Event) => {
    if (fired || timer) e.preventDefault();
  };
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('click', click, true);
  el.addEventListener('contextmenu', menu);
  return () => {
    end();
    el.removeEventListener('pointerdown', down);
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', end);
    el.removeEventListener('pointercancel', end);
    el.removeEventListener('click', click, true);
    el.removeEventListener('contextmenu', menu);
  };
}

export interface EdgeSwipeOptions {
  /** Whether a swipe may start now (there is somewhere to go back to). */
  enabled: () => boolean;
  /** How far the screen follows, while the finger moves: 0 when it lets go or cancels. */
  onProgress?: (dx: number) => void;
  /** The swipe went back. */
  onBack: () => void;
}

/**
 * The back gesture: a touch that starts within 24px of the left edge and moves right goes back when let go far
 * enough or fast enough (swipeBack). A vertical move first leaves the page to scroll. Returns the remover.
 */
export function edgeSwipe(el: HTMLElement, o: EdgeSwipeOptions): () => void {
  let g: { x: number; y: number; id: number; locked: 'x' | 'y' | null } | undefined;
  const vx = createVelocityTracker();
  const down = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' || !o.enabled()) return;
    const box = el.getBoundingClientRect();
    if (e.clientX - box.left > EDGE_WIDTH) return;
    g = { x: e.clientX, y: e.clientY, id: e.pointerId, locked: null };
    vx.reset();
    vx.add(e.timeStamp, e.clientX);
  };
  const move = (e: PointerEvent) => {
    if (!g || e.pointerId !== g.id) return;
    const dx = e.clientX - g.x;
    if (!g.locked) {
      g.locked = lockDirection(dx, e.clientY - g.y);
      if (g.locked === 'y') {
        g = undefined;
        return;
      }
      if (!g.locked) return;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {}
    }
    vx.add(e.timeStamp, e.clientX);
    o.onProgress?.(edgeFollow(dx, el.clientWidth));
  };
  const up = (e: PointerEvent) => {
    if (!g || e.pointerId !== g.id) return;
    const moved = g.locked === 'x';
    const dx = e.clientX - g.x;
    g = undefined;
    o.onProgress?.(0);
    if (moved && swipeBack({ dx, vx: vx.velocity(e.timeStamp), width: el.clientWidth }) === 'back') o.onBack();
  };
  const cancel = () => {
    g = undefined;
    o.onProgress?.(0);
  };
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', cancel);
  return () => {
    el.removeEventListener('pointerdown', down);
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', cancel);
  };
}
