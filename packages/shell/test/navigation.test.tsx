// @vitest-environment happy-dom
// The navigation parts over a demo Nav: the trail, a thing's level in the sidebar with its
// pages by group, the root with an inline collection, and the history arrows.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { HistoryArrows, NavLevel, Trail, bindNavKeys, useNav, type Nav } from '@crow/kit';
import { forcePhone } from '@crow/kit/phone.js';
import { demoNav, inJob } from '../src/playground/nav-pages.js';
import { run } from './react.js';

// Node's own localStorage shadows happy-dom's and does nothing without a file, so the tests use a map.
const kept = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), clear: () => kept.clear() });

const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach((c) => c());
  run(() => forcePhone(null));
  localStorage.clear();
});

function mount(view: () => ReactNode): HTMLElement {
  const el = document.createElement('div');
  el.className = 'sp-ui';
  document.body.appendChild(el);
  const r = createRoot(el);
  act(() => {
    r.render(view());
  });
  cleanups.push(() => {
    act(() => {
      r.unmount();
    });
    el.remove();
  });
  return el;
}

// The parts over a nav that draw again as it moves.
const LiveTrail = ({ nav }: { nav: Nav }) => <Trail crumbs={useNav(nav).trail()} />;
const LiveLevel = ({ nav }: { nav: Nav }) => <NavLevel level={useNav(nav).level()} form="sidebar" />;
const LiveArrows = ({ nav }: { nav: Nav }) => {
  const n = useNav(nav);
  return <HistoryArrows behind={n.stops().behind} ahead={n.stops().ahead} onBack={() => n.back()} onForward={() => n.forward()} />;
};

const texts = (el: Element, sel: string) => [...el.querySelectorAll(sel)].map((e) => e.textContent?.trim());
const where = (nav: ReturnType<typeof demoNav>) => nav.location().stack.map((s) => s.ref?.label ?? s.ref?.id ?? s.node);

describe('navigation parts', () => {
  it('draws the trail with switchers and no stepper', () => {
    const nav = inJob();
    const el = mount(() => <LiveTrail nav={nav} />);
    expect(texts(el, '.sp-trail__label')).toEqual(['Hosts', 'db-primary', '#402']);
    expect(el.querySelector('[aria-current="page"]')?.textContent).toBe('#402');
    expect(el.querySelectorAll('.sp-trail__switch').length).toBe(2);
    expect(el.querySelector('[data-part="stepper"]')).toBeNull();
    run(() => (el.querySelector('.sp-trail__link') as HTMLButtonElement).click());
    expect(where(nav)).toEqual(['demo.hosts']);
  });

  it('draws a thing’s level: up, title, switcher and its pages by group', () => {
    const nav = inJob();
    const el = mount(() => <LiveLevel nav={nav} />);
    expect(el.querySelector('.sp-side__name')?.textContent).toBe('db-primary');
    expect(el.querySelector('.sp-side__up')?.textContent).toBe('Hosts');
    expect(el.querySelector('[aria-label="Switch host"]')).not.toBeNull();
    expect(texts(el, '.sp-side__heading')).toEqual(['Run', 'Storage']);
    const rows = Array.from(el.querySelectorAll('.sp-side__open')).filter((b) => !b.closest('.sp-side__fold-out'));
    expect(rows.map((b) => b.textContent?.trim())).toEqual(['Overview', 'Jobs', 'Logs', 'Files', 'Disks']);
    expect(el.querySelector('[data-within] .sp-side__label')?.textContent).toBe('Jobs');
    // Jobs holds the job shown, so it is folded out with the job marked.
    expect(el.querySelector('.sp-side__fold-out .sp-side__row[data-current]')).not.toBeNull();
    run(() => (el.querySelector('.sp-side__up') as HTMLButtonElement).click());
    expect(where(nav)).toEqual(['demo.hosts']);
    // Hosts has no level of its own: the root again, Hosts marked, the chats inline under Apps.
    expect(el.querySelector('.sp-side__up')).toBeNull();
    expect(texts(el, '.sp-side__heading')).toEqual(['Apps', 'Chats', 'Access']);
    expect(el.querySelector('[aria-current="page"] .sp-side__label')?.textContent).toBe('Hosts');
  });

  it('goes back and forward, and leaves Alt+Up and Alt+Down alone', () => {
    const nav = inJob();
    const el = mount(() => <LiveArrows nav={nav} />);
    const [back, fwd] = [...el.querySelectorAll('button')] as HTMLButtonElement[];
    expect(fwd!.disabled).toBe(true);
    run(() => back!.click());
    expect(where(nav)).toEqual(['demo.hosts', 'db-primary']);
    expect(fwd!.disabled).toBe(false);
    run(() => nav.forward());
    const off = bindNavKeys(nav, window);
    cleanups.push(off);
    const down = new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, cancelable: true });
    run(() => window.dispatchEvent(down));
    expect(down.defaultPrevented).toBe(false);
    expect(where(nav)).toEqual(['demo.hosts', 'db-primary', '#402']);
    run(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true, cancelable: true })));
    expect(where(nav)).toEqual(['demo.hosts', 'db-primary']);
  });

  it('collapses the trail to back and a title on a phone', () => {
    run(() => forcePhone(true));
    const nav = inJob();
    const el = mount(() => <LiveTrail nav={nav} />);
    expect(el.querySelector('.sp-trail__back [aria-label="Back to db-primary"]')).not.toBeNull();
    expect(el.querySelector('.sp-trail__title')?.textContent).toBe('#402');
  });
});
