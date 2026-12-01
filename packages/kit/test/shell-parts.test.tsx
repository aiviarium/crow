// @vitest-environment happy-dom
// The shell parts (kit/shell.tsx), the Esc stack (kit/layers.ts) and the appearance (kit/appearance.ts).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSignal, flush } from 'solid-js';
import { render } from '@solidjs/web';
import { CommandPalette, paletteScore, rankPalette } from '../src/shell.js';
import { escLayer, openLayers } from '../src/layers.js';
import { applyAppearance, createAppearance } from '../src/appearance.js';
import type { PaletteSection } from '../src/types.js';

const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach((c) => c());
  document.body.innerHTML = '';
});
const tick = async () => {
  flush();
  await new Promise((r) => setTimeout(r, 0));
  flush();
};
function draw(view: () => any): HTMLElement {
  const el = document.createElement('div');
  document.body.append(el);
  cleanups.push(render(view, el));
  return el;
}
const esc = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));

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
    const act = vi.fn();
    const [open, setOpen] = createSignal(true);
    draw(() => (
      <CommandPalette
        open={open()}
        onClose={() => setOpen(false)}
        search={() => [{ title: 'Machines', commands: ['build-01', 'db-primary'].map((h) => ({ id: h, label: h, run: () => go(h) })) }]}
        actions={[{ title: 'Actions', commands: [{ id: 'theme', label: 'Switch theme', run: act }] }]}
      />
    ));
    await tick();
    const input = document.querySelector<HTMLInputElement>('.sp-palette__input')!;
    expect(document.querySelectorAll('.sp-palette__item').length).toBe(2);
    input.value = 'db';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    expect([...document.querySelectorAll('.sp-palette__label')].map((e) => e.textContent)).toEqual(['db-primary']);
    input.value = '>';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    expect(document.querySelector('.sp-palette__list')!.textContent).toContain('Switch theme');
    (document.querySelector('.sp-palette__item') as HTMLElement).click();
    await tick();
    expect(act).toHaveBeenCalled();
    expect(open()).toBe(false);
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
