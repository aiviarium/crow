// @vitest-environment happy-dom
// The primitives (kit/primitives.tsx): avatars, identicons, counts, chips, keys, truncation, loading marks and
// tooltips.
import { afterEach, describe, expect, it } from 'vitest';
import { act, createElement, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Avatar,
  AvatarStack,
  Chip,
  Count,
  HUES,
  IconButton,
  Identicon,
  InfoTip,
  Kbd,
  Progress,
  Skeleton,
  Spinner,
  StatusDot,
  Truncate,
  hueOf,
  identiconCells,
  initialsOf,
  middleText,
} from '../src/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((c) => c()));

function mountInto<P extends Record<string, any>>(C: ComponentType<P>, props: P): HTMLElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  act(() => {
    root.render(createElement(C, props));
  });
  cleanups.push(() => {
    act(() => {
      root.unmount();
    });
    el.remove();
  });
  return el;
}

describe('primitive helpers', () => {
  it('takes initials from a name', () => {
    expect(initialsOf('Ada Lovelace')).toBe('AL');
    expect(initialsOf('Grace Brewster Hopper')).toBe('GH');
    expect(initialsOf('linus')).toBe('LI');
    expect(initialsOf('build-bot')).toBe('BB');
    expect(initialsOf('  ')).toBe('?');
  });

  it('picks the same hue for the same name, from the hue tokens', () => {
    expect(hueOf('Ada Lovelace')).toBe(hueOf(' ada lovelace '));
    expect(HUES).toContain(hueOf('Grace Hopper'));
  });

  it('draws a mirrored identicon that is never empty', () => {
    for (const seed of ['', 'a', 'm1', 'db-primary']) {
      const { cells } = identiconCells(seed);
      expect(cells.length).toBeGreaterThan(0);
      for (const [x, y] of cells) expect(cells.some(([x2, y2]) => x2 === 4 - x && y2 === y)).toBe(true);
    }
    expect(identiconCells('m1')).toEqual(identiconCells('m1'));
  });

  it('keeps the head and the tail of a long id', () => {
    expect(middleText('short')).toBe('short');
    const id = 'sha256:3f9a7c0e5b1d2a4c6e8f0a1b3c5d7e9f';
    const cut = middleText(id);
    expect(cut).toContain('…');
    expect(cut.startsWith('sha256:3f9')).toBe(true);
    expect(cut.endsWith(id.slice(-8))).toBe(true);
  });
});

describe('primitives', () => {
  it('draws an avatar named for its person, with initials until a picture loads', () => {
    const el = mountInto(Avatar, { name: 'Ada Lovelace', size: 'lg' });
    const a = el.querySelector('[data-part="avatar"]')!;
    expect(a.getAttribute('role')).toBe('img');
    expect(a.getAttribute('aria-label')).toBe('Ada Lovelace');
    expect(a.getAttribute('data-hue')).toBe(hueOf('Ada Lovelace'));
    expect(a.textContent).toBe('AL');
  });

  it('leaves a decorative avatar out of the accessibility tree', () => {
    const el = mountInto(Avatar, { name: 'Ada', decorative: true });
    const a = el.querySelector('[data-part="avatar"]')!;
    expect(a.getAttribute('role')).toBeNull();
    expect(a.getAttribute('aria-hidden')).toBe('true');
  });

  it('stacks avatars up to the limit, then +N, and names the group', () => {
    const people = ['A One', 'B Two', 'C Three', 'D Four', 'E Five', 'F Six'].map((name) => ({ name }));
    const el = mountInto(AvatarStack, { people, max: 4 });
    const g = el.querySelector('[data-part="avatar-stack"]')!;
    expect(g.querySelectorAll('[data-part="avatar"]').length).toBe(3);
    expect(g.textContent).toContain('+3');
    expect(g.getAttribute('aria-label')).toBe(people.map((p) => p.name).join(', '));
  });

  it('draws an identicon as an image only when it has a label', () => {
    expect(mountInto(Identicon, { seed: 'm1' }).querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
    expect(mountInto(Identicon, { seed: 'm1', label: 'build-01' }).querySelector('svg')!.getAttribute('role')).toBe('img');
  });

  it('caps a count', () => {
    expect(mountInto(Count, { value: 7 }).textContent).toBe('7');
    const el = mountInto(Count, { value: 150, tone: 'danger' });
    expect(el.textContent).toBe('99+');
    expect(el.querySelector('[data-part="count"]')!.getAttribute('data-tone')).toBe('danger');
  });

  it('names a chip remove button after the chip and calls back', () => {
    let removed = 0;
    const el = mountInto(Chip, { children: 'linux', onRemove: () => removed++ });
    const btn = el.querySelector<HTMLButtonElement>('.sp-chip__remove')!;
    const ids = btn.getAttribute('aria-labelledby')!.split(' ');
    expect(ids.map((id) => (id === btn.id ? btn.getAttribute('aria-label') : document.getElementById(id)!.textContent)).join(' ')).toBe('Remove linux');
    btn.click();
    expect(removed).toBe(1);
  });

  it('names a status dot only when it has a label', () => {
    expect(mountInto(StatusDot, { tone: 'ok' }).querySelector('[data-part="status-dot"]')!.getAttribute('aria-hidden')).toBe('true');
    const dot = mountInto(StatusDot, { tone: 'danger', label: 'Failing', pulse: true }).querySelector('[data-part="status-dot"]')!;
    expect(dot.getAttribute('aria-label')).toBe('Failing');
    expect(dot.hasAttribute('data-pulse')).toBe(true);
  });

  it('draws a shortcut for the platform, or its text as given', () => {
    expect(mountInto(Kbd, { keys: 'mod+k' }).textContent).toMatch(/K/);
    expect(mountInto(Kbd, { children: 'Esc' }).textContent).toBe('Esc');
  });

  it('truncates in the middle and keeps the whole text in the title', () => {
    const text = 'sha256:3f9a7c0e5b1d2a4c6e8f0a1b3c5d7e9f';
    const t = mountInto(Truncate, { text, middle: true }).querySelector('[data-part="truncate"]')!;
    expect(t.getAttribute('title')).toBe(text);
    expect(t.textContent).toBe(middleText(text));
  });

  it('draws skeleton lines and loading marks with names', () => {
    expect(mountInto(Skeleton, { lines: 3 }).querySelectorAll('.sp-skeleton').length).toBe(3);
    expect(mountInto(Spinner, { label: 'Connecting' }).querySelector('[role="status"]')!.getAttribute('aria-label')).toBe('Connecting');
  });

  it('reports progress, and none while it is unknown', () => {
    const bar = mountInto(Progress, { value: 40, label: 'Upload' }).querySelector('[role="progressbar"]')!;
    expect(bar.getAttribute('aria-valuenow')).toBe('40');
    const unknown = mountInto(Progress, { value: null }).querySelector('[data-part="progress"]')!;
    expect(unknown.hasAttribute('data-indeterminate')).toBe(true);
  });

  it('gives an icon button a tooltip from its label', () => {
    const el = mountInto(IconButton, { icon: 'refresh', label: 'Refresh' });
    const btn = el.querySelector('button')!;
    expect(btn.getAttribute('aria-label')).toBe('Refresh');
    const tip = document.querySelector('[data-part="tooltip"]');
    expect(tip?.textContent).toContain('Refresh');
  });

  it('draws an info tip as a named button', () => {
    const el = mountInto(InfoTip, { children: 'Deleted at midnight.' });
    expect(el.querySelector('button')!.getAttribute('aria-label')).toBe('More information');
  });
});
