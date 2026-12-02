/// <reference lib="dom" />
// Overlays (docs/ui.md section 3): popovers, hover cards, context menus and sheets. Base UI opens, places, traps
// focus and dismisses them; these give them Sparrow's look. On a phone a popover becomes a bottom sheet; a context
// menu stays by the finger.

import { useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Drawer } from '@base-ui/react/drawer';
import { Menu as MenuBase } from '@base-ui/react/menu';
import { Popover as PopoverBase } from '@base-ui/react/popover';
import { PreviewCard } from '@base-ui/react/preview-card';
import { def } from './def.js';
import { Icon, Menu, MenuEntries, ordered } from './kit.js';
import type { MenuItem } from './nav.js';
import { usePhone } from './phone.js';

export const Popover = def('sparrow.popover@1', (p) => {
  const isPhone = usePhone();
  if (isPhone) {
    return (
      <Drawer.Root open={p.open} onOpenChange={(open) => p.onOpenChange?.(open)} swipeDirection="down">
        <Drawer.Trigger render={(props) => p.trigger(props as Record<string, unknown>) as ReactElement} />
        <Drawer.Portal>
          <Drawer.Backdrop className="sp-ui sp-scrim" />
          <Drawer.Viewport>
            <Drawer.Popup className="sp-ui sp-pop" data-part="popover" data-presentation="sheet">
              <Drawer.Content>
                {p.title ? <Drawer.Title className="sp-pop__title">{p.title}</Drawer.Title> : null}
                {p.children}
              </Drawer.Content>
            </Drawer.Popup>
          </Drawer.Viewport>
        </Drawer.Portal>
      </Drawer.Root>
    );
  }
  return (
    <PopoverBase.Root open={p.open} onOpenChange={(open) => p.onOpenChange?.(open)}>
      <PopoverBase.Trigger render={(props) => p.trigger(props as Record<string, unknown>) as ReactElement} />
      <PopoverBase.Portal>
        <PopoverBase.Positioner side={p.side ?? 'bottom'} align="start" sideOffset={6} collisionPadding={8}>
          <PopoverBase.Popup className="sp-ui sp-pop" data-part="popover">
            {p.title ? <PopoverBase.Title className="sp-pop__title">{p.title}</PopoverBase.Title> : null}
            {p.children}
          </PopoverBase.Popup>
        </PopoverBase.Positioner>
      </PopoverBase.Portal>
    </PopoverBase.Root>
  );
});

export const HoverCard = def('sparrow.hover-card@1', (p) => (
  <PreviewCard.Root>
    <PreviewCard.Trigger delay={p.delay ?? 500} closeDelay={150} render={(props) => p.trigger(props as Record<string, unknown>) as ReactElement} />
    <PreviewCard.Portal>
      <PreviewCard.Positioner side={p.side ?? 'bottom'} align="start" sideOffset={6} collisionPadding={8}>
        <PreviewCard.Popup className="sp-ui sp-pop sp-hover-card" data-part="hover-card">
          {p.children}
        </PreviewCard.Popup>
      </PreviewCard.Positioner>
    </PreviewCard.Portal>
  </PreviewCard.Root>
));

// The context trigger of sparrow.menu@1 under its own name, so overriding the menu restyles both.
export const ContextMenu = def('sparrow.context-menu@1', (p) => (
  <Menu items={p.items} label={p.label} trigger="context">
    {p.children}
  </Menu>
));

type PointAt = { x: number; y: number; items: MenuItem[]; back?: HTMLElement | null };

const pointIds = new WeakMap<PointAt, number>();
let nextPointId = 1;
const idOfPoint = (at: PointAt): number => {
  let id = pointIds.get(at);
  if (!id) {
    id = nextPointId++;
    pointIds.set(at, id);
  }
  return id;
};

/**
 * A menu opened at a point by code, for a surface that finds its actions itself (the immersive shell's rows and
 * rails, an editor). It takes focus when it opens, so the arrows and Escape reach it from a text field too, and
 * focus goes back to `back` (default: what had focus) when it closes. Escape closes it and goes no further. Each
 * opening draws a menu of its own, so one opened while the last is still closing (a group opened from an entry)
 * starts from nothing of the old one's.
 */
export function PointMenu(p: { at?: PointAt; onClose: () => void; label?: string }): ReactNode {
  const latestRef = useRef(p.at);
  latestRef.current = p.at;
  if (!p.at) return null;
  const at = p.at;
  return (
    <OnePointMenu
      key={idOfPoint(at)}
      at={at}
      label={p.label ?? 'Actions'}
      onClose={() => {
        // A menu that a newer opening replaced closes without closing that one.
        if (latestRef.current === at) p.onClose();
      }}
    />
  );
}

function OnePointMenu(p: { at: PointAt; label: string; onClose: () => void }): ReactElement {
  const isPhone = usePhone();
  const [open, setOpen] = useState(true);
  const closedRef = useRef(false);
  const actionsRef = useRef<MenuBase.Root.Actions | null>(null);
  const backRef = useRef<HTMLElement | null>(
    p.at.back !== undefined ? p.at.back : typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null,
  );
  const items = ordered(p.at.items);

  const closeOnce = () => {
    if (closedRef.current) return;
    closedRef.current = true;
    setOpen(false);
    p.onClose();
  };

  const anchor = useMemo(
    () => ({
      getBoundingClientRect: () => ({
        x: p.at.x,
        y: p.at.y,
        top: p.at.y,
        left: p.at.x,
        right: p.at.x,
        bottom: p.at.y,
        width: 0,
        height: 0,
        toJSON() {
          return this;
        },
      }),
    }),
    [p.at.x, p.at.y],
  );

  return (
    <MenuBase.Root
      open={open}
      actionsRef={actionsRef}
      onOpenChange={(next) => {
        if (!next) closeOnce();
      }}
    >
      <MenuBase.Portal>
        <MenuBase.Positioner anchor={anchor} side="bottom" align="start" collisionPadding={8}>
          <MenuBase.Popup
            className="sp-ui sp-menu"
            data-part="point-menu"
            data-presentation={isPhone ? 'sheet' : 'popover'}
            aria-label={p.label}
            finalFocus={() => backRef.current}
            ref={holdEscape(() => {
              actionsRef.current?.close();
              closeOnce();
            })}
          >
            <MenuEntries items={items} />
          </MenuBase.Popup>
        </MenuBase.Positioner>
      </MenuBase.Portal>
    </MenuBase.Root>
  );
}

/**
 * Escape in a menu closes it and stops there (docs/ui.md 5.14): the key is marked handled and goes no further than
 * the menu, so neither a shell nor a module's own handler on the page also takes it as "back". A ref for the
 * menu's content.
 */
export const holdEscape =
  (close: () => void) =>
  (el: HTMLElement | null): (() => void) | void => {
    if (!el) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    el.addEventListener('keydown', onKeyDown);
    return () => el.removeEventListener('keydown', onKeyDown);
  };

export const Sheet = def('sparrow.sheet@1', (p) => {
  const swipeDirection = p.side === 'start' ? 'left' : p.side === 'end' ? 'right' : 'down';
  return (
    <Drawer.Root
      open={p.open}
      swipeDirection={swipeDirection}
      snapPoints={p.snapPoints as Drawer.Root.Props['snapPoints']}
      onOpenChange={(open) => {
        if (!open) p.onClose();
      }}
    >
      <Drawer.Portal>
        <Drawer.Backdrop className="sp-ui sp-scrim" />
        <Drawer.Viewport>
          <Drawer.Popup className="sp-ui sp-sheet" data-part="sheet" data-side={p.side ?? 'bottom'}>
            <Drawer.Content>
              {(p.snapPoints?.length ?? 0) > 1 ? (
                <span className="sp-sheet__handle" aria-label="Resize" />
              ) : (
                <span className="sp-sheet__grip" aria-hidden="true" />
              )}
              <div className="sp-sheet__head">
                <div className="sp-dialog__titles">
                  <Drawer.Title className="sp-dialog__title">{p.title}</Drawer.Title>
                  {p.description ? <Drawer.Description className="sp-dialog__sub">{p.description}</Drawer.Description> : null}
                </div>
                <Drawer.Close className="sp-icon-btn" aria-label="Close">
                  <Icon name="x" />
                </Drawer.Close>
              </div>
              <div className="sp-sheet__body">{p.children}</div>
              {p.footer ? <div className="sp-sheet__foot">{p.footer}</div> : null}
            </Drawer.Content>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
});
