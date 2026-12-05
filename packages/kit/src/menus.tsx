/// <reference lib="dom" />
// Context menus: an item declares its actions once (`itemMenu` or a part's `menu` prop) and a right-click, long
// press, Shift+F10 or the menu key opens them. `bindContextMenus` replaces the browser's menu page-wide.

import { useEffect, useMemo, useRef, type ReactElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Menu as MenuBase } from '@base-ui/react/menu';
import { openWeb, webUrl } from './external.js';
import { cell, useCell } from './cell.js';
import { LONG_PRESS_MS } from './gestures.js';
import { MenuEntries, ordered } from './kit.js';
import type { MenuItem } from './nav.js';
import { holdEscape } from './overlays.js';
import { root } from './root.js';
import { liftOverModal } from './tips.js';
import { positionerStyle, usePhone } from './phone.js';
import { spellChecker, wordAt } from './spelling.js';

// ---------------------------------------------------------------------------------------------------------------
// The page's one point menu
// ---------------------------------------------------------------------------------------------------------------

type Shown = { items: MenuItem[]; label: string; point: { x: number; y: number }; first: boolean; seq: number; sheet?: boolean };

const shown = cell<Shown>({ items: [], label: 'Actions', point: { x: 0, y: 0 }, first: false, seq: 0 });
const opened = cell(false);
let back: HTMLElement | null = null;
let hostRoot: Root | undefined;
let hostEl: HTMLDivElement | undefined;
let hostSeq = 0;

let popupEl: HTMLElement | null = null;

/**
 * Puts focus back where the menu was opened from, as the menu starts to close rather than after it fades: a late
 * return would undo what happened meanwhile (a selection made, the next menu opened). An item that moved focus
 * (Find focuses its field) keeps it; only focus in the menu or on the page goes back.
 */
function returnFocus(): void {
  const active = document.activeElement;
  if (active && active !== document.body && !popupEl?.contains(active)) return;
  back?.focus({ preventScroll: true });
}

function MenuHost(): ReactElement {
  const s = useCell(shown);
  const open = useCell(opened);
  const actionsRef = useRef<MenuBase.Root.Actions | null>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);
  const items = useMemo(() => ordered(s.items), [s.items]);
  const sheet = usePhone() && !!s.sheet;

  const anchor = useMemo(
    () => ({
      getBoundingClientRect: () => ({
        x: s.point.x,
        y: s.point.y,
        top: s.point.y,
        left: s.point.x,
        right: s.point.x,
        bottom: s.point.y,
        width: 0,
        height: 0,
        toJSON() {
          return this;
        },
      }),
    }),
    [s.point.x, s.point.y],
  );

  useEffect(() => {
    if (!open || !s.first) return;
    const t = setTimeout(() => {
      const firstItem = popupRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])');
      firstItem?.focus();
    }, 0);
    return () => clearTimeout(t);
  }, [open, s.seq, s.first]);

  return (
    <MenuBase.Root
      open={open}
      actionsRef={actionsRef}
      onOpenChange={(next) => {
        if (!next) returnFocus();
        opened.set(next);
      }}
    >
      <MenuBase.Portal container={hostEl}>
        <MenuBase.Positioner anchor={anchor} side="bottom" align="start" collisionPadding={8} {...(sheet ? { style: positionerStyle(true) } : {})}>
          <MenuBase.Popup
            className="sp-ui sp-menu"
            data-part="context-menu"
            data-presentation={sheet ? 'sheet' : 'popover'}
            aria-label={s.label}
            finalFocus={() => false}
            ref={(el) => {
              popupRef.current = el;
              popupEl = el;
              return holdEscape(() => {
                returnFocus();
                actionsRef.current?.close();
                opened.set(false);
              })(el);
            }}
          >
            <MenuEntries items={items} />
          </MenuBase.Popup>
        </MenuBase.Positioner>
      </MenuBase.Portal>
    </MenuBase.Root>
  );
}

function ensureHost(): void {
  // A page that replaced the body took the host with it; React listens on the host, so it goes back.
  if (hostEl && !hostEl.isConnected && typeof document !== 'undefined') document.body.appendChild(hostEl);
  if (hostRoot || typeof document === 'undefined') return;
  hostEl = document.createElement('div');
  hostEl.dataset.sparrowMenu = '';
  hostEl.classList.add('sp-ui');
  document.body.appendChild(hostEl);
  hostRoot = createRoot(hostEl);
  hostRoot.render(<MenuHost />);
}

export interface OpenMenuOptions {
  /** The menu's accessible name. Default "Actions". */
  label?: string;
  /** Where focus goes when the menu closes. Default: the element that had focus. */
  back?: HTMLElement | null;
  /** Focus the first item, as when the keyboard opened it. Default: focus the menu, as a pointer does. */
  first?: boolean;
  /** On a phone, a bottom sheet rather than a menu by the finger: for a menu a tap opens, as a menu button's does. */
  sheet?: boolean;
}

/**
 * Opens the kit's menu with `items` at a point, or under an element (as the menu key does). One menu is open at a
 * time; opening another moves it. Does nothing for an empty list.
 */
export function openMenu(at: { x: number; y: number } | Element, items: readonly MenuItem[], opts: OpenMenuOptions = {}): void {
  if (items.length === 0) return;
  ensureHost();
  if (hostEl) liftOverModal(hostEl);
  let point: { x: number; y: number };
  if (at instanceof Element) {
    const r = at.getBoundingClientRect();
    point = { x: r.left + Math.min(16, r.width / 2), y: r.bottom };
  } else point = at;
  back = opts.back !== undefined ? opts.back : (document.activeElement as HTMLElement | null);
  shown.set({ items: [...items], label: opts.label ?? 'Actions', point, first: !!opts.first, seq: ++hostSeq, ...(opts.sheet ? { sheet: true } : {}) });
  opened.set(true);
}

/** Closes the menu `openMenu` opened, if it is open. */
export function closeMenu(): void {
  if (!opened.peek()) return;
  returnFocus();
  opened.set(false);
}

/** Whether the menu `openMenu` opened is showing. */
export const menuOpen = (): boolean => opened.get();

// ---------------------------------------------------------------------------------------------------------------
// Items
// ---------------------------------------------------------------------------------------------------------------

type Entry = { items: (target: Element) => readonly MenuItem[]; label?: string | (() => string) };
const entries = new WeakMap<Element, Entry>();

export interface ItemMenuOptions {
  /** The menu's accessible name. Default "Actions". A function is read when the menu opens. */
  label?: string | (() => string);
}

/**
 * Gives an element an item's actions, as a ref: `<div ref={itemMenu(() => actions(row))}>`. The list is read when the
 * menu opens; an empty list opens nothing, and the innermost item wins.
 */
export function itemMenu(
  items: readonly MenuItem[] | ((target: Element) => readonly MenuItem[]),
  opts: ItemMenuOptions = {},
): (el: HTMLElement | null) => () => void {
  const read = typeof items === 'function' ? items : () => items;
  return (el) => {
    if (!el) return () => {};
    entries.set(el, { items: read, ...(opts.label ? { label: opts.label } : {}) });
    el.setAttribute('data-menu', '');
    listen();
    return () => {
      entries.delete(el);
    };
  };
}

const extras = new Set<(target: Element) => { el: HTMLElement; items: readonly MenuItem[] } | undefined>();

/**
 * Adds entries to the context menus a shell opens: `fn` gets what was pressed and returns the element it is about and
 * the entries, or nothing. They go after the item's own, as a group of their own, and open a menu by themselves where
 * no item answers. The workbench adds "Open in new tab" this way to whatever opens a place. Returns the removal.
 */
export function menuExtras(fn: (target: Element) => { el: HTMLElement; items: readonly MenuItem[] } | undefined): () => void {
  extras.add(fn);
  return () => extras.delete(fn);
}

function extrasAt(from: Element): { el: HTMLElement; items: MenuItem[] } | undefined {
  let el: HTMLElement | undefined;
  const items: MenuItem[] = [];
  for (const fn of extras) {
    const x = fn(from);
    if (!x?.items.length) continue;
    el ??= x.el;
    items.push(...x.items.map((m) => ({ ...m, group: m.group ?? 'sp-extra' })));
  }
  return el ? { el, items } : undefined;
}

/** The innermost item at or above `from`, with its element and its actions now, and the shell's extra entries. */
function itemAt(from: Element | null): { el: HTMLElement; items: readonly MenuItem[]; label?: string } | undefined {
  const more = from ? extrasAt(from) : undefined;
  for (let el = from; el; el = el.parentElement) {
    const e = entries.get(el);
    if (!e) continue;
    const items = e.items(from!);
    const label = typeof e.label === 'function' ? e.label() : e.label;
    if (items.length) return { el: el as HTMLElement, items: more ? [...items, ...more.items] : items, ...(label ? { label } : {}) };
    // An item with nothing to offer now lets one around it answer.
  }
  return more;
}

const FOCUSABLE = 'button:not([disabled]), a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

/** Where focus goes after an item's menu: what was pressed, else the item's own menu button, else the item. */
function backFor(item: HTMLElement, target: Element | null): HTMLElement | null {
  const hit = target?.closest<HTMLElement>(FOCUSABLE);
  if (hit && item.contains(hit)) return hit;
  return item.querySelector<HTMLElement>('[data-part="menu"]') ?? item.querySelector<HTMLElement>(FOCUSABLE) ?? (item.matches(FOCUSABLE) ? item : null);
}

// ---------------------------------------------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------------------------------------------

const NOT_TEXT = /^(checkbox|radio|range|color|file|button|submit|reset|image|hidden)$/;

type Field = HTMLInputElement | HTMLTextAreaElement;

/** A text field, a text area or an editable root at or above `from`. */
export function editableAt(from: Element | null): Field | HTMLElement | undefined {
  const el = from?.closest<HTMLElement>('input, textarea, [contenteditable]');
  if (!el) return undefined;
  if (el.tagName === 'INPUT') return NOT_TEXT.test((el as HTMLInputElement).type) ? undefined : (el as Field);
  if (el.tagName === 'TEXTAREA') return el as Field;
  if (!el.isContentEditable && el.getAttribute('contenteditable') === 'false') return undefined;
  // The editable root, so Select all takes the whole of it.
  let top = el;
  while (top.parentElement?.isContentEditable) top = top.parentElement;
  return top;
}

const isField = (el: Element): el is Field => el.tagName === 'INPUT' || el.tagName === 'TEXTAREA';

/** What a text menu can do where it was opened. */
export interface TextState {
  /** The text can be changed here (a field that is not read-only or disabled, or an editable). */
  editable: boolean;
  /** Some text is selected. */
  selected: boolean;
  /** There is text to select. */
  text: boolean;
  /** A password: nothing in it is cut or copied. */
  secret?: boolean;
}

/** The text menu's entries for a state, without their actions: shown ones only, with whether each is enabled. */
export function textMenuEntries(s: TextState): { id: 'cut' | 'copy' | 'paste' | 'select-all'; label: string; disabled: boolean }[] {
  const out: { id: 'cut' | 'copy' | 'paste' | 'select-all'; label: string; disabled: boolean }[] = [];
  if (s.editable && !s.secret) out.push({ id: 'cut', label: 'Cut', disabled: !s.selected });
  if (!s.secret) out.push({ id: 'copy', label: 'Copy', disabled: !s.selected });
  if (s.editable) out.push({ id: 'paste', label: 'Paste', disabled: false });
  out.push({ id: 'select-all', label: 'Select all', disabled: !s.text });
  return out;
}

const mac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function pasteByHand(): void {
  root.overlays.toast({ title: `Press ${mac() ? '⌘V' : 'Ctrl+V'} to paste`, tone: 'info', duration: 4000 });
}

async function readClipboard(): Promise<string | undefined> {
  try {
    if (!navigator.clipboard?.readText) return undefined;
    return await navigator.clipboard.readText();
  } catch {
    return undefined;
  }
}

/** Puts text in a field over its selection, keeping the field's undo where the browser can. */
function insertInto(el: Field, text: string, start: number, end: number): void {
  el.focus();
  el.setSelectionRange(start, end);
  if (document.execCommand?.('insertText', false, text)) return;
  el.setRangeText(text, start, end, 'end');
  el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: text ? 'insertFromPaste' : 'deleteByCut', data: text || null }));
}

/** The most corrections a menu lists. */
const SUGGESTIONS = 5;

/** The entries for a misspelt word: corrections, then keeping the word. Nothing where no checker is registered or the word is fine. */
function spellingEntries(word: string, replace: (to: string) => void): MenuItem[] {
  const sp = spellChecker();
  if (!sp || !sp.misspelled(word)) return [];
  const fixes = sp.suggest(word).slice(0, SUGGESTIONS);
  return [
    ...(fixes.length ? fixes.map((to) => ({ label: to, group: 'spelling', run: () => replace(to) })) : [{ label: 'No suggestions', disabled: true, group: 'spelling', run: () => {} }]),
    { label: 'Add to dictionary', group: 'spelling', run: () => sp.add(word) },
  ];
}

/** The word a field's selection is, or that its caret is in. */
function fieldWord(el: Field, start: number, end: number): { start: number; end: number } | undefined {
  const w = wordAt(el.value, start);
  if (!w) return undefined;
  return end === start || (w.start === start && w.end === end) ? w : undefined;
}

/** The range of the word at a point of an editable, else at its selection. */
function editableWord(scope: HTMLElement, sel: Range | undefined, at?: { x: number; y: number }): Range | undefined {
  let node: Node | null | undefined;
  let offset = 0;
  if (at) {
    const d = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null; caretRangeFromPoint?: (x: number, y: number) => Range | null };
    const pos = d.caretPositionFromPoint?.(at.x, at.y);
    const r = pos ? undefined : d.caretRangeFromPoint?.(at.x, at.y);
    node = pos?.offsetNode ?? r?.startContainer;
    offset = pos?.offset ?? r?.startOffset ?? 0;
  }
  if (!node && sel) {
    node = sel.startContainer;
    offset = sel.startOffset;
    if (!sel.collapsed && (sel.endContainer !== node || !(node instanceof Text))) return undefined;
  }
  if (!(node instanceof Text) || !scope.contains(node)) return undefined;
  const w = wordAt(node.data, offset);
  if (!w) return undefined;
  if (sel && !sel.collapsed && !at && (sel.startOffset !== w.start || sel.endOffset !== w.end)) return undefined;
  const r = document.createRange();
  r.setStart(node, w.start);
  r.setEnd(node, w.end);
  return r;
}

/** The text menu for a field, at the selection it had when the menu opened. */
function fieldMenu(el: Field): MenuItem[] {
  const start = el.selectionStart ?? 0;
  const end = el.selectionEnd ?? start;
  const ro = el.readOnly || el.disabled;
  const secret = el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'password';
  const restore = () => {
    el.focus();
    try {
      el.setSelectionRange(start, end);
    } catch {
      // Some input types have no selection.
    }
  };
  const chosen = () => el.value.slice(start, end);
  const run = {
    cut: async () => {
      restore();
      if (document.execCommand?.('cut')) return;
      if (await writeClipboard(chosen())) insertInto(el, '', start, end);
    },
    copy: async () => {
      restore();
      if (!(await writeClipboard(chosen()))) document.execCommand?.('copy');
    },
    paste: async () => {
      const text = await readClipboard();
      if (text === undefined) {
        restore();
        pasteByHand();
        return;
      }
      insertInto(el, text, start, end);
    },
    'select-all': () => {
      el.focus();
      el.select();
    },
  };
  const w = !ro && !secret ? fieldWord(el, start, end) : undefined;
  const spelling = w ? spellingEntries(el.value.slice(w.start, w.end), (to) => insertInto(el, to, w.start, w.end)) : [];
  return [
    ...spelling,
    ...textMenuEntries({ editable: !ro, selected: end > start, text: el.value.length > 0, secret }).map((e) => ({
      label: e.label,
      disabled: e.disabled,
      group: e.id === 'select-all' ? 'select' : 'edit',
      run: () => void run[e.id](),
    })),
  ];
}

/** The text menu for an editable or for selected text on the page, at the selection it had when it opened. */
function rangeMenu(scope: HTMLElement, editable: boolean, at?: { x: number; y: number }): MenuItem[] {
  const sel = document.getSelection();
  const range = sel && sel.rangeCount && scope.contains(sel.getRangeAt(0).commonAncestorContainer) ? sel.getRangeAt(0).cloneRange() : undefined;
  const restore = () => {
    if (editable) scope.focus();
    if (range && sel) {
      sel.removeAllRanges();
      sel.addRange(range);
    }
  };
  const chosen = () => range?.toString() ?? '';
  const run = {
    cut: async () => {
      restore();
      if (document.execCommand?.('cut')) return;
      if (await writeClipboard(chosen())) document.execCommand?.('delete');
    },
    copy: async () => {
      restore();
      // The browser's copy keeps the formatting; the clipboard API is the way when it won't.
      if (!document.execCommand?.('copy')) await writeClipboard(chosen());
    },
    paste: async () => {
      const text = await readClipboard();
      restore();
      if (text === undefined) pasteByHand();
      else document.execCommand?.('insertText', false, text);
    },
    'select-all': () => {
      if (editable) scope.focus();
      sel?.selectAllChildren(scope);
    },
  };
  const word = editable ? editableWord(scope, range, at) : undefined;
  const spelling = word
    ? spellingEntries(word.toString(), (to) => {
        scope.focus();
        sel?.removeAllRanges();
        sel?.addRange(word);
        document.execCommand?.('insertText', false, to);
      })
    : [];
  return [
    ...spelling,
    ...textMenuEntries({ editable, selected: !!range && !range.collapsed, text: (scope.textContent ?? '').trim().length > 0 }).map((e) => ({
      label: e.label,
      disabled: e.disabled,
      group: e.id === 'select-all' ? 'select' : 'edit',
      run: () => void run[e.id](),
    })),
  ];
}

/** Whether the point (or, without one, the element) is on the page's selected text. */
function onSelection(target: Element, at?: { x: number; y: number }): boolean {
  const sel = document.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount || !sel.containsNode(target, true)) return false;
  if (!at) return true;
  const rects = Array.from(sel.getRangeAt(0).getClientRects?.() ?? []);
  if (!rects.some((r) => r.width || r.height)) return true;
  return rects.some((r) => at.x >= r.left - 1 && at.x <= r.right + 1 && at.y >= r.top - 1 && at.y <= r.bottom + 1);
}

/** Where Select all reaches for selected text outside a field: the view it is in. */
function selectScope(target: Element): HTMLElement {
  return target.closest<HTMLElement>('main, [role="main"], .sp-area__main, [role="dialog"], [data-part]') ?? document.body;
}

/** The text menu at a target, or nothing when the target is not text. */
export function textMenuFor(target: Element | null, at?: { x: number; y: number }): MenuItem[] | undefined {
  if (!target) return undefined;
  const ed = editableAt(target);
  if (ed) return isField(ed) ? fieldMenu(ed) : rangeMenu(ed, true, at);
  if (onSelection(target, at)) return rangeMenu(selectScope(target), false);
  return undefined;
}

function linkMenu(a: HTMLAnchorElement): MenuItem[] {
  return [
    // Only the web: a link can be anything its page was written with, a script included.
    ...(webUrl(a.href) ? [{ label: 'Open in a new tab', run: () => void openWeb(a.href) }] : []),
    { label: 'Copy link', run: () => void writeClipboard(a.href) },
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// The page's listeners
// ---------------------------------------------------------------------------------------------------------------

let listening = false;
let shells = 0;
/** The last pointer to go down: a long press by touch keeps the OS's own behaviour on text. */
let lastPointer: { type: string; at: number } = { type: 'mouse', at: -Infinity };
let press: { timer: ReturnType<typeof setTimeout>; x: number; y: number; target: Element } | undefined;
/** A long press opened a menu: the click and the browser's menu that follow it are swallowed. */
let pressed = false;
/** The menu key opened a menu: the contextmenu event the browser sends after it is swallowed. */
let keyAt = -Infinity;

const touchy = (e: Event): boolean => {
  const t = (e as PointerEvent).pointerType;
  if (t) return t !== 'mouse';
  return lastPointer.type !== 'mouse' && performance.now() - lastPointer.at < 2000;
};

/** Elements whose browser menu stays: a module's canvas or frame that needs it can say so. */
const NATIVE = '[data-browser-menu]';

function onContextMenu(e: MouseEvent): void {
  if (e.defaultPrevented) return;
  const target = (e.composedPath?.()[0] ?? e.target) as Element | null;
  if (!(target instanceof Element) || target.closest(NATIVE)) return;
  if (pressed || performance.now() - keyAt < 500) {
    e.preventDefault();
    return;
  }
  const at = { x: e.clientX, y: e.clientY };
  const touch = touchy(e);
  const keyed = !touch && e.button === 0 && e.clientX === 0 && e.clientY === 0 && e.detail === 0;
  // A long press on text keeps the OS's selection, its handles and its own menu: they work better under a finger.
  if (touch && (editableAt(target) || onSelection(target))) return;
  if (!touch && shells > 0) {
    const text = textMenuFor(target, keyed ? undefined : at);
    if (text) {
      e.preventDefault();
      openMenu(keyed ? (editableAt(target) ?? target) : at, text, { label: 'Edit', back: editableAt(target) ?? (document.activeElement as HTMLElement | null), first: keyed });
      return;
    }
  }
  const item = itemAt(target);
  if (item) {
    e.preventDefault();
    cancelPress();
    if (touch) pressed = true;
    openMenu(keyed ? item.el : at, item.items, { label: item.label, back: backFor(item.el, target), first: keyed });
    return;
  }
  if (shells === 0) return;
  if (touch) {
    // Elsewhere a finger keeps the OS's text selection; links and images lose the browser's menu.
    if (target.closest('a, img, button, [role="button"]')) e.preventDefault();
    return;
  }
  e.preventDefault();
  const a = target.closest<HTMLAnchorElement>('a[href]');
  if (a && /^https?:/.test(a.href)) openMenu(at, linkMenu(a), { label: 'Link', back: a });
}

function onKeyDown(e: KeyboardEvent): void {
  if (e.defaultPrevented || e.isComposing) return;
  if (!(e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10' && !e.ctrlKey && !e.metaKey && !e.altKey))) return;
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || active.closest(NATIVE)) return;
  const ed = editableAt(active);
  if (ed && shells > 0) {
    const text = textMenuFor(active);
    if (text) {
      e.preventDefault();
      keyAt = performance.now();
      openMenu(ed, text, { label: 'Edit', back: active, first: true });
    }
    return;
  }
  const item = itemAt(active);
  if (item) {
    e.preventDefault();
    keyAt = performance.now();
    openMenu(active, item.items, { label: item.label, back: active, first: true });
  }
  // Otherwise the key is left alone: the browser turns it into a contextmenu event at the focused element, which a
  // context trigger there (sparrow.context-menu@1) answers, and which is suppressed like any other.
}

function cancelPress(): void {
  if (press) clearTimeout(press.timer);
  press = undefined;
}

// iOS sends no contextmenu for a long press, so the kit times one itself; where the browser sends one first
// (Android), that opens the menu and the timer is dropped.
function onPointerDown(e: PointerEvent): void {
  lastPointer = { type: e.pointerType, at: performance.now() };
  pressed = false;
  keyAt = -Infinity;
  cancelPress();
  if (e.pointerType === 'mouse' || !e.isPrimary) return;
  const target = e.target as Element | null;
  if (!(target instanceof Element) || editableAt(target) || target.closest(NATIVE) || !itemAt(target)) return;
  const x = e.clientX;
  const y = e.clientY;
  press = {
    x,
    y,
    target,
    timer: setTimeout(() => {
      const p = press;
      press = undefined;
      const item = p && itemAt(p.target);
      if (!p || !item) return;
      pressed = true;
      openMenu({ x, y }, item.items, { label: item.label, back: backFor(item.el, p.target) });
    }, LONG_PRESS_MS),
  };
}

function onPointerMove(e: PointerEvent): void {
  if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) cancelPress();
}

function onClick(e: MouseEvent): void {
  if (!pressed) return;
  pressed = false;
  e.preventDefault();
  e.stopPropagation();
}

// A long press that opened a menu (the kit's own, or a context trigger's) ends with a finger lifted over the menu,
// and Base UI's menus take a mouse release over an item as choosing it. The touch's end is claimed, so the browser
// sends no mouse events or click for it.
let touch: { at: number; x: number; y: number; menus: number } | undefined;
const openMenus = (): number => document.querySelectorAll('[role="menu"]').length;

function onTouchStart(e: TouchEvent): void {
  const t = e.touches[0];
  touch = e.touches.length === 1 && t ? { at: performance.now(), x: t.clientX, y: t.clientY, menus: openMenus() } : undefined;
}

function onTouchMove(e: TouchEvent): void {
  const t = e.touches[0];
  if (touch && t && Math.hypot(t.clientX - touch.x, t.clientY - touch.y) > 8) touch = undefined;
}

function onTouchEnd(e: TouchEvent): void {
  const t = touch;
  touch = undefined;
  if (!t || !e.cancelable) return;
  if (pressed || (performance.now() - t.at >= LONG_PRESS_MS && openMenus() > t.menus)) e.preventDefault();
}

function listen(): void {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  setTimeout(ensureHost, 0);
  // The bubble phase on window, after React's handlers on the root: a handler that claimed the event first wins.
  window.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('pointermove', onPointerMove, true);
  window.addEventListener('pointerup', cancelPress, true);
  window.addEventListener('pointercancel', cancelPress, true);
  window.addEventListener('click', onClick, true);
  window.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
  window.addEventListener('touchmove', onTouchMove, { capture: true, passive: true });
  window.addEventListener('touchend', onTouchEnd, { capture: true, passive: false });
}

/**
 * Replaces the browser's context menu page-wide: text fields and selected text get the kit's text menu, links one of
 * their own, anything else nothing. Items' menus work without it. Returns the disposer.
 */
export function bindContextMenus(): () => void {
  listen();
  shells++;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    shells--;
  };
}

/**
 * Wraps content in an item with actions, for a part that has no `menu` prop of its own: the same as `itemMenu` on
 * an element that takes no room of its own (`display: contents`).
 */
export function WithMenu(p: { items: readonly MenuItem[] | ((target: Element) => readonly MenuItem[]); label?: string; children?: ReactNode }): ReactElement {
  return (
    <span className="sp-with-menu" ref={itemMenu((t) => (typeof p.items === 'function' ? p.items(t) : p.items), { label: p.label })}>
      {p.children}
    </span>
  );
}
