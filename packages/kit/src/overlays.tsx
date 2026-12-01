/// <reference lib="dom" />
// Overlays (docs/ui.md section 3): popovers, hover cards, context menus and sheets. ui-sdk opens, places, traps
// focus and dismisses them; these give them Sparrow's look. On a phone a popover becomes a bottom sheet; a context
// menu stays by the finger, as ui-sdk keeps it.

import { Show, onCleanup } from 'solid-js';
import type { JSX } from '@solidjs/web';
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerHandle,
  DrawerTitle,
} from '@ui-sdk/solid/drawer';
import { HoverCard as HoverCardRoot, HoverCardContent, HoverCardTrigger } from '@ui-sdk/solid/hover-card';
import { MenuContent, Menu as MenuRoot, createMenuController } from '@ui-sdk/solid/menu';
import { Popover as PopoverRoot, PopoverContent, PopoverTitle, PopoverTrigger } from '@ui-sdk/solid/popover';
import { def } from './def.js';
import { Icon, Menu, MenuEntries, entryJustRan, ordered, runLater } from './kit.js';
import type { MenuItem } from './nav.js';
import { sheetOr } from './phone.js';

export const Popover = def('sparrow.popover@1', (p) => (
  <PopoverRoot open={p.open} onOpenChange={(open: boolean) => p.onOpenChange?.(open)} presentation={sheetOr('popover')}>
    <PopoverTrigger render={(t: Record<string, unknown>) => p.trigger(t)} />
    <PopoverContent class="sp-ui sp-pop" data-part="popover" side={p.side ?? 'bottom'} align="start" sideOffset={6} collisionPadding={8}>
      <Show when={p.title}>
        <PopoverTitle class="sp-pop__title">{p.title}</PopoverTitle>
      </Show>
      {p.children}
    </PopoverContent>
  </PopoverRoot>
));

export const HoverCard = def('sparrow.hover-card@1', (p) => (
  <HoverCardRoot delay={p.delay ?? 500} closeDelay={150}>
    <HoverCardTrigger render={(t: Record<string, unknown>) => p.trigger(t)} />
    <HoverCardContent class="sp-ui sp-pop sp-hover-card" data-part="hover-card" side={p.side ?? 'bottom'} align="start" sideOffset={6} collisionPadding={8}>
      {p.children}
    </HoverCardContent>
  </HoverCardRoot>
));

// The context trigger of sparrow.menu@1 under its own name, so overriding the menu restyles both.
export const ContextMenu = def('sparrow.context-menu@1', (p) => (
  <Menu items={p.items} label={p.label} trigger="context">
    {p.children}
  </Menu>
));

type PointAt = { x: number; y: number; items: MenuItem[]; back?: HTMLElement | null };

/**
 * A menu opened at a point by code, for a surface that finds its actions itself (the immersive shell's rows and
 * rails, an editor). It takes focus when it opens, so the arrows and Escape reach it from a text field too, and
 * focus goes back to `back` (default: what had focus) when it closes. Escape closes it and goes no further. Each
 * opening draws a menu of its own, so one opened while the last is still closing (a group opened from an entry)
 * starts from nothing of the old one's.
 */
export function PointMenu(p: { at?: PointAt; onClose: () => void; label?: string }): JSX.Element {
  return (
    <Show when={p.at} keyed>
      {(at: PointAt) => (
        <OnePointMenu
          at={at}
          label={p.label ?? 'Actions'}
          onClose={() => {
            // A menu that a newer opening replaced closes without closing that one.
            if (p.at === at) p.onClose();
          }}
        />
      )}
    </Show>
  );
}

function OnePointMenu(p: { at: PointAt; label: string; onClose: () => void }): JSX.Element {
  const ctl = createMenuController();
  const items = () => ordered(p.at.items);
  const back = p.at.back !== undefined ? p.at.back : (document.activeElement as HTMLElement | null);
  const presentation = sheetOr('popover');
  // A sheet opened by an entry of the one that just closed (a group, as an editor's "Turn into…") takes its place
  // at once rather than sliding up again: it is drawn open, which ui-sdk shows without the slide. A sheet still
  // sliding in sits below the screen for its first frames, and a tap or a test aimed at an entry then misses it.
  const inPlace = presentation === 'sheet' && entryJustRan();
  if (!inPlace) {
    // After the flush, so the entries are drawn when it opens and focus can land in it.
    const timer = setTimeout(() => void ctl.open({ anchor: { x: p.at.x, y: p.at.y }, focus: 'popup' }), 0);
    onCleanup(() => clearTimeout(timer));
  }
  const takeFocus = (el: HTMLElement) => {
    // Drawn open, ui-sdk leaves focus where it is; the menu takes it, as an opened one does.
    if (inPlace) requestAnimationFrame(() => el.isConnected && el.focus({ preventScroll: true }));
  };
  return (
    <MenuRoot
      controller={ctl}
      defaultOpen={inPlace}
      presentation={presentation}
      onOpenChange={(open: boolean) => {
        if (!open) p.onClose();
      }}
      onAction={runLater(items)}
    >
      <MenuContent
        class="sp-ui sp-menu"
        data-part="point-menu"
        aria-label={p.label}
        anchor={{ x: p.at.x, y: p.at.y }}
        collisionPadding={8}
        finalFocus={() => back}
        ref={(el: HTMLElement) => {
          holdEscape(() => ctl.close({ reason: 'escape-key' }))(el);
          takeFocus(el);
        }}
      >
        <MenuEntries items={items()} />
      </MenuContent>
    </MenuRoot>
  );
}

/**
 * Escape in a menu closes it and stops there (docs/ui.md 5.14): the key is marked handled and goes no further than
 * the menu, so neither a shell nor a module's own handler on the page also takes it as "back". A ref for the
 * menu's content.
 */
export const holdEscape =
  (close: () => void) =>
  (el: HTMLElement): void => {
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      close();
    });
  };

export const Sheet = def('sparrow.sheet@1', (p) => (
  <Drawer
    open={p.open}
    side={p.side ?? 'bottom'}
    snapPoints={p.snapPoints}
    onOpenChange={(open: boolean) => {
      if (!open) p.onClose();
    }}
  >
    <DrawerBackdrop class="sp-ui sp-scrim" />
    <DrawerContent class="sp-ui sp-sheet" data-part="sheet" data-side={p.side ?? 'bottom'}>
      <Show when={(p.snapPoints?.length ?? 0) > 1} fallback={<span class="sp-sheet__grip" aria-hidden="true" />}>
        <DrawerHandle class="sp-sheet__handle" aria-label="Resize" />
      </Show>
      <div class="sp-sheet__head">
        <div class="sp-dialog__titles">
          <DrawerTitle class="sp-dialog__title">{p.title}</DrawerTitle>
          <Show when={p.description}>
            <DrawerDescription class="sp-dialog__sub">{p.description}</DrawerDescription>
          </Show>
        </div>
        <DrawerClose class="sp-icon-btn" aria-label="Close">
          <Icon name="x" />
        </DrawerClose>
      </div>
      <div class="sp-sheet__body">{p.children}</div>
      <Show when={p.footer}>
        <div class="sp-sheet__foot">{p.footer}</div>
      </Show>
    </DrawerContent>
  </Drawer>
));
