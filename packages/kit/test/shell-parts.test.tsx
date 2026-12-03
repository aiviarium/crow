// @vitest-environment happy-dom
// The shell parts (the app bar, the palette), the Esc stack (layers.ts) and the appearance store (appearance.ts).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppBar, CommandPalette, paletteScore, rankPalette } from '../src/shell.js';
import { cell, useCell } from '../src/cell.js';
import { escLayer, openLayers } from '../src/layers.js';
import { applyAppearance, createAppearance } from '../src/appearance.js';
import type { PaletteSection } from '../src/types.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach((c) => c());
  document.body.innerHTML = '';
});
const tick = async () => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
};
function draw(view: () => ReactNode): HTMLElement {
  const el = document.createElement('div');
  document.body.append(el);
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
const esc = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));

describe('app bar', () => {
  it('draws the mark, the trail and the end at the sides and the middle between them, and marks a window bar', () => {
    const clicked = vi.fn();
    const el = draw(() => (
      <AppBar
        size="sm"
        label="Box one"
        mark={<button type="button" aria-label="Home" onClick={clicked} />}
        trail={<nav aria-label="Where this is">Hosts</nav>}
        center={<button type="button">Search</button>}
        end={<button type="button" aria-label="Immersive layout" />}
      />
    ));
    const bar = el.querySelector<HTMLElement>('[data-part="app-bar"]')!;
    expect(bar.getAttribute('aria-label')).toBe('Box one');
    expect(bar.className).toContain('sp-appbar--sm');
    expect(bar.hasAttribute('data-window')).toBe(false);
    const start = bar.querySelector('.sp-appbar__start')!;
    expect([...start.children].map((c) => c.getAttribute('aria-label'))).toEqual(['Home', 'Where this is']);
    expect(bar.querySelector('.sp-appbar__center')?.textContent).toBe('Search');
    expect(bar.querySelector('.sp-appbar__end [aria-label="Immersive layout"]')).not.toBeNull();
    act(() => start.querySelector<HTMLButtonElement>('[aria-label="Home"]')!.click());
    expect(clicked).toHaveBeenCalledOnce();

    const win = draw(() => <AppBar window mark={<span />} />).querySelector('[data-part="app-bar"]')!;
    expect(win.hasAttribute('data-window')).toBe(true);
    expect(win.querySelector('.sp-appbar__center')).toBeNull();
  });
});

describe('palette ranking', () => {
  it('puts a label that starts with the query first, then a word start, then anywhere, then hints', () => {
    expect(paletteScore('db', { label: 'db-primary' })).toBe(4);
    expect(paletteScore('pri', { label: 'db primary' })).toBe(3);
    expect(paletteScore('mar', { label: 'db-primary' })).toBe(2);
    expect(paletteScore('machine', { label: 'gpu-lab', hint: 'Machine' })).toBe(1);
    expect(paletteScore('zzz', { label: 'gpu-lab' })).toBe(0);
    const run = () => {};
    const sections: PaletteSection[] = [
      { title: 'A', commands: [{ id: '1', label: 'staging-db', run }, { id: '2', label: 'db-primary', run }, { id: '3', label: 'web', run }] },
      { title: 'B', commands: [{ id: '4', label: 'web', run }] },
    ];
    expect(rankPalette('db', sections, 8)).toEqual([{ title: 'A', commands: [sections[0]!.commands[1], sections[0]!.commands[0]] }]);
  });
});

describe('command palette', () => {
  it('searches, lists actions after >, and runs the one picked', async () => {
    const go = vi.fn();
    const runAction = vi.fn();
    const open = cell(true);
    draw(() => (
      <CommandPalette
        open={useCell(open)}
        onClose={() => open.set(false)}
        search={() => [{ title: 'Machines', commands: ['build-01', 'db-primary'].map((h) => ({ id: h, label: h, run: () => go(h) })) }]}
        actions={[{ title: 'Actions', commands: [{ id: 'theme', label: 'Switch theme', run: runAction }] }]}
      />
    ));
    await tick();
    const input = document.querySelector<HTMLInputElement>('.sp-palette__input')!;
    const setQuery = (q: string) => {
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, q);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    };
    expect(document.querySelectorAll('.sp-palette__item').length).toBe(2);
    setQuery('db');
    await tick();
    expect([...document.querySelectorAll('.sp-palette__label')].map((e) => e.textContent)).toEqual(['db-primary']);
    setQuery('>');
    await tick();
    expect(document.querySelector('.sp-palette__list')!.textContent).toContain('Switch theme');
    act(() => {
      (document.querySelector('.sp-palette__item') as HTMLElement).click();
    });
    await tick();
    expect(runAction).toHaveBeenCalled();
    expect(open.peek()).toBe(false);
  });
});

describe('Esc stack', () => {
  it('closes the newest layer only, and leaves a key something else took', () => {
    const first = vi.fn();
    const second = vi.fn();
    const off1 = escLayer(first);
    const off2 = escLayer(second);
    expect(openLayers()).toBe(2);
    esc();
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
    off2();
    const taken = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    taken.preventDefault();
    window.dispatchEvent(taken);
    expect(first).not.toHaveBeenCalled();
    esc();
    expect(first).toHaveBeenCalledTimes(1);
    off1();
    expect(openLayers()).toBe(0);
  });

  it('leaves Escape to an open menu', () => {
    const close = vi.fn();
    const off = escLayer(close);
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('data-open', '');
    document.body.append(menu);
    esc();
    expect(close).not.toHaveBeenCalled();
    menu.remove();
    esc();
    expect(close).toHaveBeenCalledTimes(1);
    off();
  });
});

describe('appearance', () => {
  it('applies the theme and accent, scales the tokens, and keeps the choice', () => {
    const saved = new Map<string, string>();
    const store = { get: (k: string) => saved.get(k) ?? null, set: (k: string, v: string) => void saved.set(k, v) };
    const root = document.documentElement;
    root.style.setProperty('--sp-radius', '6px');
    const a = createAppearance(store);
    a.set({ theme: 'light', accent: '#3366ff' });
    expect(root.dataset.theme).toBe('light');
    expect(root.style.getPropertyValue('--sp-accent')).toBe('#3366ff');
    a.toggleTheme();
    expect(root.dataset.theme).toBe('dark');
    expect(JSON.parse(saved.get('sparrow.ui.appearance')!)).toMatchObject({ theme: 'dark', accent: '#3366ff' });
    expect(createAppearance(store).get().accent).toBe('#3366ff');
    a.reset();
    expect(a.get()).toMatchObject({ theme: 'dark', accent: '', radius: 1, density: 1 });
    applyAppearance({ accent: '', radius: 1, density: 1 });
    root.style.removeProperty('--sp-radius');
  });
});

describe('nav section headings', () => {
  it('draw the same fold button whether or not the section holds the current page', async () => {
    const { NavSection } = await import('../src/nav-parts.js');
    const heading = (current: boolean) => {
      const el = draw(() => (
        <NavSection entry={{ kind: 'section', id: 's', label: 'Team', fold: 'open', current, entries: [] } as never} form="sidebar" folded={false} onFold={() => {}}>
          <div />
        </NavSection>
      ));
      return el.querySelector('.sp-side__heading')!.innerHTML;
    };
    expect(heading(true)).toBe(heading(false));
    expect(heading(true)).toContain('sp-side__fold');
  });
});
