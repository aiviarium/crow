// @vitest-environment happy-dom
// The navigation parts over a demo Nav (playground/nav-pages.tsx): the trail, a thing's level in the sidebar with its
// pages by group, the root with an inline collection, and the history arrows.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush } from 'solid-js';
import { render, type JSX } from '@solidjs/web';
import { HistoryArrows, NavLevel, Trail, bindNavKeys } from '@crow/kit';
import { forcePhone } from '@crow/kit/phone.js';
import { demoNav, inJob } from '../src/playground/nav-pages.js';

// Node's own localStorage shadows happy-dom's and does nothing without a file, so the tests use a map.
const kept = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), clear: () => kept.clear() });

const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach((c) => c());
  forcePhone(null);
  localStorage.clear();
});

function mount(view: () => JSX.Element): HTMLElement {
  const el = document.createElement('div');
  el.className = 'sp-ui';
  document.body.appendChild(el);
  const dispose = render(view, el);
  cleanups.push(() => {
    dispose();
    el.remove();
  });
  flush();
  return el;
}

const texts = (el: Element, sel: string) => [...el.querySelectorAll(sel)].map((e) => e.textContent?.trim());
const where = (nav: ReturnType<typeof demoNav>) => nav.location().stack.map((s) => s.ref?.label ?? s.ref?.id ?? s.node);

describe('navigation parts', () => {
  it('draws the trail with switchers and no stepper', () => {
    const nav = inJob();
    const el = mount(() => <Trail crumbs={nav.trail()} />);
    expect(texts(el, '.sp-trail__label')).toEqual(['Hosts', 'db-primary', '#402']);
    expect(el.querySelector('[aria-current="page"]')?.textContent).toBe('#402');
    expect(el.querySelectorAll('.sp-trail__switch').length).toBe(2);
    expect(el.querySelector('[data-part="stepper"]')).toBeNull();
    (el.querySelector('.sp-trail__link') as HTMLButtonElement).click();
    flush();
    expect(where(nav)).toEqual(['demo.hosts']);
  });

  it('draws a thing’s level: up, title, switcher and its pages by group', () => {
    const nav = inJob();
    const el = mount(() => <NavLevel level={nav.level()} form="sidebar" />);
    expect(el.querySelector('.sp-side__name')?.textContent).toBe('db-primary');
    expect(el.querySelector('.sp-side__up')?.textContent).toBe('Hosts');
    expect(el.querySelector('[aria-label="Switch host"]')).not.toBeNull();
    expect(texts(el, '.sp-side__heading')).toEqual(['Run', 'Storage']);
    expect(texts(el, '.sp-side__open')).toEqual(['Overview', 'Jobs', 'Logs', 'Files', 'Disks']);
    expect(el.querySelector('[data-within] .sp-side__label')?.textContent).toBe('Jobs');
    (el.querySelector('.sp-side__up') as HTMLButtonElement).click();
    flush();
    expect(where(nav)).toEqual(['demo.hosts']);
    // Hosts has no level of its own: the root again, Hosts marked, the chats inline under Apps.
    expect(el.querySelector('.sp-side__up')).toBeNull();
    expect(texts(el, '.sp-side__heading')).toEqual(['Apps', 'Chats', 'Access']);
    expect(el.querySelector('[aria-current="page"] .sp-side__label')?.textContent).toBe('Hosts');
  });

  it('goes back and forward, and leaves Alt+Up and Alt+Down alone', () => {
    const nav = inJob();
    const el = mount(() => <HistoryArrows behind={nav.stops().behind} ahead={nav.stops().ahead} onBack={() => nav.back()} onForward={() => nav.forward()} />);
    const [back, fwd] = [...el.querySelectorAll('button')] as HTMLButtonElement[];
    expect(fwd!.disabled).toBe(true);
    back!.click();
    flush();
    expect(where(nav)).toEqual(['demo.hosts', 'db-primary']);
    expect(fwd!.disabled).toBe(false);
    nav.forward();
    const off = bindNavKeys(nav, window);
    cleanups.push(off);
    const down = new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, cancelable: true });
    window.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(false);
    expect(where(nav)).toEqual(['demo.hosts', 'db-primary', '#402']);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true, cancelable: true }));
    expect(where(nav)).toEqual(['demo.hosts', 'db-primary']);
  });

  it('collapses the trail to back and a title on a phone', () => {
    forcePhone(true);
    const nav = inJob();
    const el = mount(() => <Trail crumbs={nav.trail()} />);
    expect(el.querySelector('.sp-trail__back [aria-label="Back to db-primary"]')).not.toBeNull();
    expect(el.querySelector('.sp-trail__title')?.textContent).toBe('#402');
  });
});
