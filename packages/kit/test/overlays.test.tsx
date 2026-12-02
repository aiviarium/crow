// @vitest-environment happy-dom
// The overlays (kit/overlays.tsx): what opens them, what they hold, and what closing them hands back.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ContextMenu, Menu, Popover, PointMenu, Sheet, cell, ordered, useCell, type MenuItem } from '../src/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((c) => c()));

function mount(view: () => ReactNode): HTMLElement {
  const el = document.createElement('div');
  el.className = 'sp-ui';
  document.body.appendChild(el);
  const root = createRoot(el);
  const Host = () => view();
  act(() => {
    root.render(<Host />);
  });
  cleanups.push(() => {
    act(() => {
      root.unmount();
    });
    el.remove();
  });
  return el;
}

const tick = async () => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
};

const items = (run: (label: string) => void): MenuItem[] => [
  { label: 'Delete', icon: 'trash', danger: true, run: () => run('Delete') },
  { label: 'Open', run: () => run('Open') },
  { label: 'Rename', run: () => run('Rename') },
];

describe('overlays', () => {
  it('puts destructive actions last', () => {
    expect(ordered(items(() => {})).map((m) => m.label)).toEqual(['Open', 'Rename', 'Delete']);
  });

  it('opens a popover from its trigger and names it by its title', async () => {
    const el = mount(() => (
      <Popover title="Filter" trigger={(t) => <button {...t} type="button">Filter</button>}>
        <p>Only mine</p>
      </Popover>
    ));
    const trigger = el.querySelector('button')!;
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    act(() => {
      trigger.click();
    });
    await tick();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const pop = document.querySelector('[data-part="popover"]')!;
    expect(pop.textContent).toContain('Only mine');
    const by = pop.getAttribute('aria-labelledby');
    expect(by && document.getElementById(by)?.textContent).toBe('Filter');
  });

  it('opens a context menu on right-click, in order, and runs the chosen action', async () => {
    const ran = vi.fn();
    const el = mount(() => (
      <ContextMenu items={items(ran)} label="Machine actions">
        <div>build-01</div>
      </ContextMenu>
    ));
    const area = el.querySelector('[data-part="menu"][data-trigger="context"]')!;
    expect(el.querySelector('button')).toBeNull();
    act(() => {
      area.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 40 }));
    });
    await tick();
    const menu = document.querySelector('[role="menu"][aria-label="Machine actions"]')!;
    expect(menu).not.toBeNull();
    const entries = Array.from(menu.querySelectorAll('[role="menuitem"]'));
    expect(entries.map((e) => e.textContent)).toEqual(['Open', 'Rename', 'Delete']);
    expect(menu.querySelector('[role="separator"]')).not.toBeNull();
    act(() => {
      (entries[1] as HTMLElement).click();
    });
    await tick();
    expect(ran).toHaveBeenCalledWith('Rename');
  });

  it('opens a menu from the item itself with trigger "context", from the keyboard too', async () => {
    const ran = vi.fn();
    const el = mount(() => (
      <Menu items={items(ran)} label="Row actions" trigger="context">
        <span>build-01</span>
      </Menu>
    ));
    const area = el.querySelector<HTMLElement>('[data-part="menu"][data-trigger="context"]')!;
    expect(area.textContent).toBe('build-01');
    expect(area.tabIndex).toBe(0);
    act(() => {
      area.focus();
      // Shift+F10 and the menu key reach the page as a contextmenu event from the keyboard: button 0, no pointer.
      area.dispatchEvent(new MouseEvent('contextmenu', { button: 0, bubbles: true, cancelable: true }));
    });
    await tick();
    const menu = document.querySelector('[role="menu"][aria-label="Row actions"]')!;
    expect(menu).not.toBeNull();
    act(() => {
      (Array.from(menu.querySelectorAll('[role="menuitem"]')).find((e) => e.textContent === 'Open') as HTMLElement).click();
    });
    await tick();
    expect(ran).toHaveBeenCalledWith('Open');
  });

  it('draws a line between groups and before destructive items, and lines up labels when some have icons', async () => {
    const run = () => {};
    const grouped: MenuItem[] = [
      { label: 'Open', icon: 'external', group: 'go', run },
      { label: 'Open in new tab', group: 'go', run },
      { label: 'Copy', icon: 'copy', group: 'edit', run },
      { label: 'Delete', icon: 'trash', danger: true, group: 'edit', run },
    ];
    const el = mount(() => <Menu items={grouped} label="Actions" />);
    act(() => {
      el.querySelector<HTMLButtonElement>('button[data-part="menu"]')!.click();
    });
    await tick();
    const menu = document.querySelector('[role="menu"]')!;
    const kinds = Array.from(menu.querySelectorAll('[role="menuitem"], [role="separator"]')).map((e) => (e.getAttribute('role') === 'separator' ? '|' : e.textContent));
    expect(kinds).toEqual(['Open', 'Open in new tab', '|', 'Copy', '|', 'Delete']);
    expect(Array.from(menu.querySelectorAll('[role="menuitem"]')).map((e) => e.querySelectorAll('[data-part="icon"]').length)).toEqual([1, 1, 1, 1]);
  });

  it('draws no line in a menu without groups or destructive items', async () => {
    const run = () => {};
    const el = mount(() => <Menu items={[{ label: 'Open', run }, { label: 'Rename', run }]} />);
    act(() => {
      el.querySelector<HTMLButtonElement>('button[data-part="menu"]')!.click();
    });
    await tick();
    const menu = document.querySelector('[role="menu"]')!;
    expect(menu.querySelector('[role="separator"]')).toBeNull();
    expect(menu.querySelector('[data-part="icon"]')).toBeNull();
  });

  it('opens a point menu from code and reports when it closes', async () => {
    const at = cell<{ x: number; y: number; items: MenuItem[] } | undefined>(undefined);
    const closed = vi.fn(() => at.set(undefined));
    const ran = vi.fn();
    mount(() => <PointMenu at={useCell(at)} onClose={closed} />);
    expect(document.querySelector('[role="menu"]')).toBeNull();
    act(() => {
      at.set({ x: 10, y: 10, items: items(ran) });
    });
    await tick();
    const entry = Array.from(document.querySelectorAll('[role="menuitem"]')).find((e) => e.textContent === 'Open') as HTMLElement;
    act(() => {
      entry.click();
    });
    await tick();
    expect(ran).toHaveBeenCalledWith('Open');
    expect(closed).toHaveBeenCalled();
  });

  it('takes focus into a point menu opened from a text field, and gives it back when Escape closes it', async () => {
    const at = cell<{ x: number; y: number; items: MenuItem[] } | undefined>(undefined);
    const closed = vi.fn(() => at.set(undefined));
    const field = document.createElement('input');
    document.body.append(field);
    cleanups.push(() => field.remove());
    mount(() => <PointMenu at={useCell(at)} onClose={closed} label="Field actions" />);
    act(() => {
      field.focus();
      at.set({ x: 10, y: 10, items: items(() => {}) });
    });
    await tick();
    await tick();
    const menu = document.querySelector<HTMLElement>('[role="menu"][aria-label="Field actions"]')!;
    expect(menu.contains(document.activeElement)).toBe(true);
    // Escape closes the menu and goes no further than it.
    const seen = vi.fn();
    window.addEventListener('keydown', seen);
    cleanups.push(() => window.removeEventListener('keydown', seen));
    const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => {
      (document.activeElement as HTMLElement).dispatchEvent(ev);
    });
    await tick();
    expect(ev.defaultPrevented).toBe(true);
    expect(seen).not.toHaveBeenCalled();
    expect(closed).toHaveBeenCalled();
    expect(document.activeElement).toBe(field);
  });

  it('draws a new point menu for an opening made while the last one closes', async () => {
    type At = { x: number; y: number; items: MenuItem[] };
    const at = cell<At | undefined>(undefined);
    const closed = vi.fn(() => at.set(undefined));
    const group: At = { x: 20, y: 20, items: [{ label: 'Heading', run: () => {} }] };
    mount(() => <PointMenu at={useCell(at)} onClose={closed} />);
    act(() => {
      at.set({ x: 10, y: 10, items: [{ label: 'Turn into', run: () => at.set(group) }] });
    });
    await tick();
    act(() => {
      (document.querySelector('[role="menuitem"]') as HTMLElement).click();
    });
    await tick();
    await tick();
    expect(at.peek()).toBe(group);
    const open = Array.from(document.querySelectorAll('[role="menu"]')).filter((m) => m.hasAttribute('data-open'));
    expect(open.map((m) => m.textContent)).toEqual(['Heading']);
    // The first menu's closing did not close the second.
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('shows a sheet while open, with its title, and closes from its button', async () => {
    const open = cell(true);
    const onClose = vi.fn(() => open.set(false));
    mount(() => (
      <Sheet open={useCell(open)} onClose={onClose} title="Logs" snapPoints={[0.5, 1]}>
        <pre>step 1 ok</pre>
      </Sheet>
    ));
    await tick();
    const sheet = document.querySelector('[data-part="sheet"]')!;
    expect(sheet.getAttribute('role')).toBe('dialog');
    const by = sheet.getAttribute('aria-labelledby');
    expect(by && document.getElementById(by)?.textContent).toBe('Logs');
    expect(sheet.querySelector('.sp-sheet__handle')).not.toBeNull();
    act(() => {
      sheet.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();
    });
    await tick();
    expect(onClose).toHaveBeenCalled();
  });
});
