/// <reference lib="dom" />
// Tooltips for the whole page. An element says what its tip holds, with `tip()` or a `data-tip` attribute, and one
// host shows it: page-wide listeners do the hovering and grouping, so a row, a tab or an element made outside React
// has a tip without a tooltip component of its own.
//
// Base UI's tooltip needs a React trigger per element and positions only against it, so the host places its one
// popup itself. A tip closes when its trigger scrolls, is pressed or is left, so a flip and a clamp to the window is
// all the placement it needs.

import { useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { cell, useCell } from './cell.js';
import { phone, touchScreen } from './phone.js';

const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

const KEY_LABELS: Record<string, string> = {
  up: '↑',
  arrowup: '↑',
  down: '↓',
  arrowdown: '↓',
  left: '←',
  arrowleft: '←',
  right: '→',
  arrowright: '→',
  enter: '↵',
  return: '↵',
  esc: 'Esc',
  escape: 'Esc',
  backspace: '⌫',
  delete: 'Del',
  del: 'Del',
  space: 'Space',
  tab: 'Tab',
};

/** Formats a shortcut like "mod+k" for the current platform ("⌘K" on Mac, "Ctrl+K" elsewhere). */
export function formatShortcut(keys: string): string {
  const mac = isMac();
  const parts = keys.split('+').map((raw) => {
    const k = raw.trim().toLowerCase();
    if (k === 'mod') return mac ? '⌘' : 'Ctrl';
    if (k === 'meta' || k === 'cmd' || k === 'command') return mac ? '⌘' : 'Meta';
    if (k === 'ctrl' || k === 'control') return mac ? '⌃' : 'Ctrl';
    if (k === 'alt' || k === 'option' || k === 'opt') return mac ? '⌥' : 'Alt';
    if (k === 'shift') return mac ? '⇧' : 'Shift';
    if (KEY_LABELS[k]) return KEY_LABELS[k];
    return raw.trim().length === 1 ? raw.trim().toUpperCase() : raw.trim();
  });
  return mac ? parts.join('') : parts.join('+');
}

/** The side of its trigger a tip opens on. */
export type TipSide = 'top' | 'right' | 'bottom' | 'left';

/** What a tip holds: text, or a function of its trigger read when it opens, which keeps it shut by giving nothing. */
export type TipContent = ReactNode | ((trigger: Element) => ReactNode);

/** Whether an element's text is cut short where it is drawn. */
export const isCut = (el: Element): boolean => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;

/** A tip of the whole text, shown only while the trigger cuts it short: a field's value, by default. */
export const whenCut = (text?: string) => (el: Element): ReactNode => (isCut(el) ? (text ?? (el as HTMLInputElement).value ?? el.textContent) : null);

export interface TipOptions {
  /** Where it opens: below by default, and on the other side only when there is no room. */
  side?: TipSide;
  /** A shortcut such as "mod+k", shown after the hint. */
  shortcut?: string;
  /** The hint is the trigger's name (an icon button's label), so it doesn't describe the trigger again. */
  label?: boolean;
}

interface Entry extends TipOptions {
  content: TipContent;
}

/**
 * The page's tips as one group: the first waits for the pointer to rest, and while one is open, or just closed, the
 * next opens at once, so moving along a toolbar or down a list reads each hint without waiting again. A press ends
 * the group and keeps the pressed trigger's tip shut until the pointer leaves it.
 */
export const tipGroup = {
  /** How long the pointer rests on a trigger before the first tip opens. */
  rest: 500,
  /** How long after a tip closes the next one still opens at once. */
  warm: 600,
  warmUntil: 0,
  pressed: undefined as Element | undefined,
  isWarm(): boolean {
    return !!shown.peek() || Date.now() < this.warmUntil;
  },
};

const entries = new WeakMap<Element, Entry>();

/**
 * A ref that gives an element a tip. For plain text an element can carry `data-tip="…"` instead, with
 * `data-tip-side` and `data-tip-keys`, which also works for elements made outside React.
 */
export function tip(content: TipContent, opts: TipOptions = {}): (el: Element | null) => (() => void) | undefined {
  return (el) => {
    if (!el) return undefined;
    entries.set(el, { content, ...opts });
    el.setAttribute('data-tip', '');
    listen();
    return () => {
      entries.delete(el);
      el.removeAttribute('data-tip');
    };
  };
}

/** The side the nearest container asks for (`data-tip-side`), so a vertical bar says it once for all its buttons. */
const sideOf = (el: Element): TipSide | undefined => (el.closest('[data-tip-side]')?.getAttribute('data-tip-side') as TipSide | null) ?? undefined;

/** Controls that get a tip of their own when their name isn't all there to read. */
const CONTROL = 'button, a[href], summary, [role="button"], [role="link"], [role="tab"], [role="menuitem"]';

/** Whether an element or a line of text in it is cut short. */
const wider = (el: Element) => el.scrollWidth > el.clientWidth + 1;
const cutWithin = (el: HTMLElement): boolean => wider(el) || Array.from(el.querySelectorAll<HTMLElement>('*')).some((c) => c.childElementCount === 0 && !!c.textContent?.trim() && wider(c));

/**
 * The tip a control has without asking for one: its name when it doesn't show it (an icon button named by
 * `aria-label`) or cuts it short, with its shortcut (`aria-keyshortcuts`). A control whose whole name is visible and
 * that has no shortcut has none.
 */
function derived(el: Element): Entry | undefined {
  if (!(el instanceof HTMLElement) || !el.matches(CONTROL) || el.closest('[data-no-tip]')) return undefined;
  const text = el.innerText?.trim() ?? '';
  const name = el.getAttribute('aria-label')?.trim() || text;
  // Keys the control shows already (a menu item's) aren't a reason for a tip.
  const keys = el.querySelector('kbd') ? undefined : (el.getAttribute('aria-keyshortcuts') ?? undefined);
  const hidden = !text || cutWithin(el);
  if (!name || (!hidden && !keys)) return undefined;
  return { content: name, label: true, ...(keys ? { shortcut: keys } : {}) };
}

function entryOf(el: Element): Entry | undefined {
  const own = entries.get(el);
  const side = el.getAttribute('data-tip-side') as TipSide | null;
  const inherited = side ?? sideOf(el);
  if (own) return own.side || !inherited ? own : { ...own, side: inherited };
  const text = el.getAttribute('data-tip');
  if (!text) {
    const d = derived(el);
    return d && inherited ? { ...d, side: inherited } : d;
  }
  const keys = el.getAttribute('data-tip-keys');
  // A tip that only repeats the trigger's name labels it rather than describing it.
  return { content: text, ...(inherited ? { side: inherited } : {}), ...(keys ? { shortcut: keys } : {}), label: el.getAttribute('aria-label') === text || el.textContent?.trim() === text };
}

const nothing = (n: ReactNode) => n === null || n === undefined || n === false || n === '';

/**
 * The trigger under a pointer: the nearest element that asks for a tip, or a control inside it that has one of its own
 * (a row's menu button), else the nearest control that has a tip without asking.
 */
function tipAt(target: EventTarget | null): Element | null {
  if (!(target instanceof Element) || target.closest('[data-part="tooltip"]')) return null;
  const asked = target.closest('[data-tip]');
  const control = target.closest(CONTROL);
  if (control && control !== asked && (!asked || asked.contains(control)) && (control.hasAttribute('data-tip') || derived(control))) return control;
  return asked ?? (control && derived(control) ? control : null);
}
// A tip needs hover: none shows on a phone or a touch screen, where it would stay over the content after a tap.
const usable = () => !phone() && !touchScreen();

interface Shown {
  el: Element;
  content: ReactNode;
  side: TipSide;
  shortcut?: string;
  label: boolean;
}
const shown = cell<Shown | null>(null);

let hover: Element | null = null;
let focused: Element | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

function clearTimer(): void {
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
}

function open(el: Element): void {
  clearTimer();
  if (tipGroup.pressed === el || !el.isConnected) return;
  const e = entryOf(el);
  const content = e ? (typeof e.content === 'function' ? (e.content as (t: Element) => ReactNode)(el) : e.content) : null;
  if (!e || nothing(content)) {
    close(true);
    return;
  }
  ensureHost();
  shown.set({ el, content, side: e.side ?? 'bottom', ...(e.shortcut ? { shortcut: e.shortcut } : {}), label: !!e.label });
}

/** Closes the open tip; `warm` lets the next one open at once. */
export function closeTip(warm = false): void {
  clearTimer();
  if (shown.peek()) shown.set(null);
  tipGroup.warmUntil = warm ? Date.now() + tipGroup.warm : 0;
}
const close = closeTip;

function arm(el: Element, still: () => boolean): void {
  if (!usable()) return;
  if (tipGroup.isWarm()) {
    open(el);
    return;
  }
  clearTimer();
  timer = setTimeout(() => {
    timer = undefined;
    if (still()) open(el);
  }, tipGroup.rest);
}

/** Whether an element has the keyboard's focus, not focus a press gave it. */
function keyboardFocused(el: Element): boolean {
  if (el.ownerDocument.activeElement !== el) return false;
  try {
    return el.matches(':focus-visible');
  } catch {
    return true;
  }
}

function onOver(ev: PointerEvent): void {
  if (ev.pointerType && ev.pointerType !== 'mouse') return;
  const el = tipAt(ev.target);
  if (el === hover) return;
  if (hover && tipGroup.pressed === hover) tipGroup.pressed = undefined;
  hover = el;
  if (el) arm(el, () => hover === el);
  else if (shown.peek() && shown.peek()!.el !== focused) close(true);
  else clearTimer();
}

function onOut(ev: PointerEvent): void {
  // Leaving the window.
  if (ev.relatedTarget) return;
  if (hover && tipGroup.pressed === hover) tipGroup.pressed = undefined;
  hover = null;
  if (shown.peek()?.el !== focused) close(true);
}

function onDown(ev: PointerEvent): void {
  tipGroup.pressed = tipAt(ev.target) ?? undefined;
  close(false);
}

function onKey(ev: KeyboardEvent): void {
  if (!shown.peek() && timer === undefined) return;
  if (ev.key === 'Escape') close(false);
  else if (!['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(ev.key)) close(true);
}

function onFocusIn(ev: FocusEvent): void {
  const t = ev.target instanceof Element ? ev.target : null;
  const el = t && (t.hasAttribute('data-tip') || derived(t)) ? t : null;
  focused = el;
  if (el && keyboardFocused(el)) arm(el, () => focused === el && keyboardFocused(el));
}

function onFocusOut(ev: FocusEvent): void {
  if (focused !== ev.target) return;
  focused = null;
  if (shown.peek()?.el === ev.target && hover !== ev.target) close(true);
}

function onScroll(ev: Event): void {
  const s = shown.peek();
  if (!s) return;
  const t = ev.target;
  // Only a scroll that moves the trigger: a log streaming elsewhere leaves the tip.
  if (t === document || (t instanceof Node && t.contains(s.el))) close(false);
}

function onLeaveWindow(): void {
  hover = null;
  close(false);
}

let listening = false;
function listen(): void {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('pointerover', onOver, true);
  window.addEventListener('pointerout', onOut, true);
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('focusin', onFocusIn, true);
  window.addEventListener('focusout', onFocusOut, true);
  window.addEventListener('scroll', onScroll, { capture: true, passive: true });
  window.addEventListener('wheel', () => shown.peek() && close(false), { capture: true, passive: true });
  window.addEventListener('resize', onLeaveWindow);
  window.addEventListener('blur', onLeaveWindow);
}

/**
 * Over a modal dialog a popup the kit keeps in its own root belongs to it: last in the page, so it is drawn over the
 * dialog, and without the marks the dialog put on the rest of the page when it opened.
 */
export function liftOverModal(el: HTMLElement): void {
  if (!el.hasAttribute('data-base-ui-inert') && el.getAttribute('aria-hidden') !== 'true') return;
  if (el.nextElementSibling) document.body.appendChild(el);
  el.removeAttribute('aria-hidden');
  el.removeAttribute('data-base-ui-inert');
}

const GAP = 6;
const EDGE = 8;
const OPPOSITE: Record<TipSide, TipSide> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, Math.max(lo, hi)));

/**
 * Where a tip of size `t` goes beside `a`: on `side`, else the first of the opposite side and the two across that has
 * room, kept in the window.
 */
export function placeTip(a: { top: number; left: number; right: number; bottom: number; width: number; height: number }, t: { width: number; height: number }, side: TipSide, view: { width: number; height: number }): { x: number; y: number; side: TipSide } {
  const room: Record<TipSide, boolean> = {
    top: a.top - GAP - t.height >= EDGE,
    bottom: a.bottom + GAP + t.height <= view.height - EDGE,
    left: a.left - GAP - t.width >= EDGE,
    right: a.right + GAP + t.width <= view.width - EDGE,
  };
  const across: TipSide[] = side === 'top' || side === 'bottom' ? ['right', 'left'] : ['bottom', 'top'];
  const s = [side, OPPOSITE[side], ...across].find((x) => room[x]) ?? side;
  const vertical = s === 'top' || s === 'bottom';
  let x = vertical ? a.left + a.width / 2 - t.width / 2 : s === 'left' ? a.left - GAP - t.width : a.right + GAP;
  let y = vertical ? (s === 'top' ? a.top - GAP - t.height : a.bottom + GAP) : a.top + a.height / 2 - t.height / 2;
  x = clamp(x, EDGE, view.width - EDGE - t.width);
  y = clamp(y, EDGE, view.height - EDGE - t.height);
  return { x: Math.round(x), y: Math.round(y), side: s };
}

/**
 * What a tip opens beside: its trigger, or for a tip to the side the row it is in (`data-tip-box`), so every row's
 * tip starts at the row's end whatever part of it the trigger fills.
 */
function anchorOf(el: Element, side: TipSide): DOMRect {
  const r = el.getBoundingClientRect();
  if (side === 'top' || side === 'bottom') return r;
  const box = el.closest('[data-tip-box]')?.getBoundingClientRect();
  return box ? new DOMRect(box.left, r.top, box.width, r.height) : r;
}

const TIP_ID = 'sp-tip';

function TipHost(): ReactElement | null {
  const s = useCell(shown);
  const ref = useRef<HTMLDivElement | null>(null);
  const [at, setAt] = useState<{ x: number; y: number; side: TipSide } | null>(null);

  useLayoutEffect(() => {
    if (!s || !ref.current) {
      setAt(null);
      return;
    }
    if (hostEl) liftOverModal(hostEl);
    // Its size doesn't depend on where it is (it is as wide as its text, up to its max-width), so it can be measured
    // wherever the last tip left it.
    setAt(placeTip(anchorOf(s.el, s.side), ref.current.getBoundingClientRect(), s.side, { width: window.innerWidth, height: window.innerHeight }));
  }, [s]);

  useEffect(() => {
    if (!s) return;
    // A trigger that went away (a row that was removed under the pointer) takes its tip with it.
    const gone = setInterval(() => {
      if (!s.el.isConnected) close(false);
    }, 250);
    // A description is the trigger's while it shows; a label already is its name.
    const before = s.el.getAttribute('aria-describedby');
    if (!s.label) s.el.setAttribute('aria-describedby', before ? `${before} ${TIP_ID}` : TIP_ID);
    return () => {
      clearInterval(gone);
      if (s.label) return;
      if (before === null) s.el.removeAttribute('aria-describedby');
      else s.el.setAttribute('aria-describedby', before);
    };
  }, [s]);

  if (!s) return null;
  return (
    <div
      ref={ref}
      id={TIP_ID}
      role="tooltip"
      className="sp-tooltip"
      data-part="tooltip"
      data-open=""
      data-side={at?.side ?? s.side}
      style={{ position: 'fixed', left: at?.x ?? 0, top: at?.y ?? 0, visibility: at ? undefined : 'hidden' }}
    >
      {s.content}
      {s.shortcut ? <span className="sp-tooltip__keys">{formatShortcut(s.shortcut)}</span> : null}
    </div>
  );
}

let hostEl: HTMLElement | null = null;
let hostRoot: Root | null = null;

function ensureHost(): void {
  if (typeof document === 'undefined') return;
  if (hostEl && !hostEl.isConnected) document.body.appendChild(hostEl);
  if (hostRoot) return;
  hostEl = document.createElement('div');
  hostEl.dataset.sparrowTips = '';
  hostEl.classList.add('sp-ui');
  document.body.appendChild(hostEl);
  hostRoot = createRoot(hostEl);
  hostRoot.render(<TipHost />);
}

/** Starts the page's tips. `tip()` starts them by itself; this is for a page that only uses `data-tip`. */
export function bindTips(): void {
  listen();
}

/** The open tip's trigger and content, for tests and shells that draw around it. */
export const openTip = (): { el: Element; content: ReactNode } | null => {
  const s = shown.peek();
  return s ? { el: s.el, content: s.content } : null;
};
