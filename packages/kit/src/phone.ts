/// <reference lib="dom" />
// The phone layout's facts in one place, after Nocturne's lib/phone.ts: when a window counts as a phone, the phone
// scale, and the visual viewport (the on-screen keyboard). Parts read phone() / usePhone(); CSS reads :root[data-phone]
// and the --sp-phone-* tokens, which take over the density and type tokens. A narrow desktop window is a phone too:
// the same layout, without touch.

import { cell, useCell } from './cell.js';

/**
 * A phone: a window up to 720px wide, or a touch screen in landscape less than 500px tall (a phone on its side is
 * wider than 720px but still a phone). A short, wide desktop window with a mouse is not.
 */
export const PHONE_QUERY = '(max-width: 720px), (max-height: 500px) and (hover: none) and (pointer: coarse)';

/** A touch screen, where nothing may be revealed by hover alone. */
export const TOUCH_QUERY = '(hover: none) and (pointer: coarse)';

/**
 * The phone scale, in CSS px. The same numbers are the --sp-phone-* tokens in tokens.css; change both together.
 * Type is [size, line height].
 */
export const PHONE_SCALE = {
  /** The bar at the top of a screen. */
  bar: 44,
  /** The smallest hit area of anything tapped. The visible control may be smaller. */
  hit: 44,
  /** The visible size of a compact control (a bar button's glyph, a chip). */
  control: 32,
  /** A one-line row, and a two-line one. */
  row: 44,
  rowTwoLine: 58,
  /** The side gutter of a screen. */
  gutter: 16,
  type: {
    largeTitle: [26, 32],
    barTitle: [15, 20],
    body: [15, 20],
    secondary: [13, 18],
    caption: [11, 14],
    tabLabel: [10, 12],
    /** Every text field: Safari zooms into a field whose text is under 16px. */
    input: [16, 22],
  },
} as const;

/**
 * Proportions a phone screen keeps, for browser tests: with the keyboard closed, the bars at the top and bottom
 * together take at most `chromeShare` of the height (safe areas not counted), and a bar's title is no larger than
 * the body text.
 */
export const PHONE_BOUNDS = { chromeShare: 0.14, titleToBody: 1 } as const;

const matches = cell(false);
const forced = cell<boolean | null>(null);
const touch = cell(false);
let watching = false;

function apply(): void {
  if (typeof document === 'undefined') return;
  const on = forced.peek() ?? matches.peek();
  if (on) document.documentElement.dataset.phone = '';
  else delete document.documentElement.dataset.phone;
}

/** Starts following the media query, once per page, and keeps data-phone on the document element. */
export function watchPhone(): void {
  if (watching || typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
  watching = true;
  const mq = window.matchMedia(PHONE_QUERY);
  const tq = window.matchMedia(TOUCH_QUERY);
  const update = () => {
    matches.set(mq.matches);
    touch.set(tq.matches);
    apply();
  };
  mq.addEventListener?.('change', update);
  tq.addEventListener?.('change', update);
  update();
}

/** Whether the window is laid out as a phone. Tracked in reactive scopes. */
export function phone(): boolean {
  watchPhone();
  return forced.get() ?? matches.get();
}

/** Whether the primary pointer is a finger, so nothing may be revealed by hover. Tracked. */
export function touchScreen(): boolean {
  watchPhone();
  return touch.get();
}

/** Forces the phone layout on or off (tests and the playground), or back to the media query with null. */
export function forcePhone(on: boolean | null): void {
  forced.set(on);
  apply();
}

/**
 * How an overlay presents (ui-sdk's `presentation`): as a bottom sheet on a phone, else as itself. Read when it
 * opens, so a window that becomes a phone gets sheets from then on.
 */
export function sheetOr<T extends string>(otherwise: T): T | 'sheet' {
  return phone() ? 'sheet' : otherwise;
}

/**
 * The style for a Base UI Positioner whose popup presents as a sheet: the positioner stops placing it (its transform
 * would hold the fixed sheet where the anchor is), so the sheet's own CSS puts it on the bottom edge.
 */
export const SHEET_POSITIONER = { transform: 'none', willChange: 'auto' } as const;

/** The positioner style for an overlay: `SHEET_POSITIONER` when it presents as a sheet, else none. */
export const positionerStyle = (sheet: boolean) => (sheet ? SHEET_POSITIONER : undefined);

// ---------- the visual viewport ----------

const keyboard = cell(0);
let tracking = false;

/** How many px the on-screen keyboard covers; 0 when it is closed. Tracked. */
export function keyboardInset(): number {
  trackViewport();
  return keyboard.get();
}

/**
 * Follows the visual viewport, which shrinks when the on-screen keyboard opens, and keeps --sp-keyboard and
 * --sp-vv-height on the document element, with data-keyboard while it is open.
 */
export function trackViewport(): void {
  if (tracking || typeof window === 'undefined') return;
  tracking = true;
  const update = () => {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement;
    const covered = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    keyboard.set(covered);
    root.style.setProperty('--sp-vv-height', `${Math.round(vv.height)}px`);
    root.style.setProperty('--sp-keyboard', `${covered}px`);
    if (covered > 80) root.dataset.keyboard = '';
    else delete root.dataset.keyboard;
  };
  window.visualViewport?.addEventListener('resize', update);
  window.visualViewport?.addEventListener('scroll', update);
  window.addEventListener('resize', update);
  update();
}

/** Subscribes a React component to whether the window is laid out as a phone. */
export function usePhone(): boolean {
  watchPhone();
  const f = useCell(forced);
  const m = useCell(matches);
  return f ?? m;
}

/** Subscribes a React component to whether the primary pointer is touch. */
export function useTouchScreen(): boolean {
  watchPhone();
  return useCell(touch);
}

/** Subscribes a React component to how many px the on-screen keyboard covers. */
export function useKeyboardInset(): number {
  trackViewport();
  return useCell(keyboard);
}
