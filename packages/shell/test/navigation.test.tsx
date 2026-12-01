// @vitest-environment happy-dom
// The navigation parts (kit/navigation.tsx) over a demo Nav: the trail, the lens switch, the sidebar's scope with its
// views under their lenses and folded entries, and the history arrows.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush } from 'solid-js';
import { render, type JSX } from '@solidjs/web';
import { HistoryArrows, LensSwitch, NavSidebar, Trail, bindNavKeys, foldRows, type NavRow } from '@crow/kit';
import { forcePhone } from '@crow/kit/phone.js';
import { demoNav } from '../src/playground/nav-pages.js';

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
const where = (nav: ReturnType<typeof demoNav>) => nav.location().stack.map((s) => s.ref?.label ?? s.ref?.id ?? s.place);

describe('navigation parts', () => {
  it('draws the trail with switchers and no stepper', () => {
    const nav = demoNav();
    const el = mount(() => <Trail crumbs={nav.trail()} />);
    expect(texts(el, '.sp-trail__label')).toEqual(['Hosts', 'db-primary', '#402']);
    expect(el.querySelector('[aria-current="page"]')?.textContent).toBe('#402');
    expect(el.querySelectorAll('.sp-trail__switch').length).toBe(2);
    expect(el.querySelector('[data-part="stepper"]')).toBeNull();
    (el.querySelector('.sp-trail__link') as HTMLButtonElement).click();
    flush();
    expect(where(nav)).toEqual(['demo.hosts']);
  });

  it('switches lens and gets the drill back', () => {
    const nav = demoNav();
    const el = mount(() => <LensSwitch lenses={nav.lenses()} />);
    expect(texts(el, '.sp-lens')).toEqual(['Run', 'Storage']);
    (el.querySelectorAll('.sp-lens')[1] as HTMLElement).click();
    flush();
    expect(nav.current()?.view).toBe('demo.host.files');
    (el.querySelectorAll('.sp-lens')[0] as HTMLElement).click();
    flush();
    expect(where(nav)).toEqual(['demo.hosts', 'db-primary', '#402']);
  });

  it('draws a scope: up, title, views and folded entries', () => {
    const nav = demoNav();
    const el = mount(() => <NavSidebar sidebar={nav.sidebar()} />);
    expect(el.querySelector('.sp-side__name')?.textContent).toBe('db-primary');
    expect(el.querySelector('.sp-side__up')?.textContent).toBe('Hosts');
    // The views under their lenses' names, the current lens's first; no lens switch.
    expect(texts(el, '.sp-side__heading')).toEqual(['Run', 'Storage']);
    expect(el.querySelector('[data-part="lens-switch"]')).toBeNull();
    expect(texts(el, '.sp-side__rows[data-depth="0"] > li > .sp-side__row .sp-side__label')).toEqual(['Overview', 'Jobs', 'Logs', 'Files', 'Disks']);
    expect(texts(el, '.sp-side__rows[data-depth="1"] .sp-side__label')).toEqual(['#401', '#402', '#403', '#404']);
    expect(el.querySelector('[data-within] .sp-side__label')?.textContent).toBe('Jobs');
    expect(el.querySelector('[aria-current="page"] .sp-side__label')?.textContent).toBe('#402');
    const more = el.querySelector('.sp-side__more') as HTMLButtonElement;
    expect(more.textContent).toBe('Show 2 more');
    more.click();
    flush();
    expect(texts(el, '.sp-side__rows[data-depth="1"] .sp-side__label').length).toBe(6);
    expect(el.querySelector('.sp-side__more')?.textContent).toBe('Show fewer');
    expect(localStorage.getItem('sparrow.ui.unfolded')).toContain('demo.host.jobs');
    (el.querySelector('.sp-side__up') as HTMLButtonElement).click();
    flush();
    expect(where(nav)).toEqual(['demo.hosts']);
    expect(el.querySelector('.sp-side__up')).toBeNull();
    expect(texts(el, '.sp-side__heading')).toEqual(['Access', 'Pinned hosts']);
  });

  it('keeps the current entry when the list folds', () => {
    const rows = ['a', 'b', 'c', 'd'].map((id): NavRow => ({ id, label: id, current: id === 'd', open: () => {} }));
    expect(foldRows(rows, 2, false)).toMatchObject({ more: 1, shown: [{ id: 'a' }, { id: 'b' }, { id: 'd' }] });
    expect(foldRows(rows, 2, true).more).toBe(0);
    expect(foldRows(rows, undefined, false).shown.length).toBe(4);
  });

  it('goes back and forward, and leaves Alt+Up and Alt+Down alone', () => {
    const nav = demoNav();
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
    const nav = demoNav();
    const el = mount(() => <Trail crumbs={nav.trail()} />);
    expect(el.querySelector('.sp-trail__back [aria-label="Back to db-primary"]')).not.toBeNull();
    expect(el.querySelector('.sp-trail__title')?.textContent).toBe('#402');
  });
});
