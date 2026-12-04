// @vitest-environment happy-dom
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { afterEach, describe, expect, it } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { itemTip, type Item } from '../src/index.js';

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((c) => c()));

function draw(node: ReactNode): HTMLElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const r = createRoot(el);
  act(() => r.render(node));
  cleanups.push(() => {
    act(() => r.unmount());
    el.remove();
  });
  return el;
}

const group: Item = {
  id: 'admins',
  label: 'admins',
  meta: '1 member',
  description: 'People who manage the installation.',
  badges: [{ label: 'built in' }],
  facts: [{ label: 'Members', value: 'ada' }],
};

describe('itemTip', () => {
  it('names the item even when the form shows all of it', () => {
    const shown = document.createElement('span');
    const el = draw(itemTip({ id: 'a', label: 'alpha', meta: 'x', description: 'y' }, { meta: shown, description: shown, badges: true }));
    expect(el.querySelector('.sp-tip-card__title')?.textContent).toBe('alpha');
    expect(el.querySelector('.sp-tip-card__text')).toBeNull();
    expect(el.querySelector('.sp-tip-card__meta')).toBeNull();
  });

  it('holds what the form leaves out: the sentence, the marks and the facts', () => {
    const el = draw(itemTip(group, { meta: document.createElement('span') }));
    expect(el.querySelector('.sp-tip-card__title')?.textContent).toBe('admins');
    expect(el.querySelector('.sp-tip-card__text')?.textContent).toBe('People who manage the installation.');
    expect(el.querySelector('.sp-badge')?.textContent).toBe('built in');
    expect(el.querySelector('.sp-tip-card__facts')?.textContent).toBe('Membersada');
  });

  it('names the marks a row draws as icons, and states the row marks with dots', () => {
    const el = draw(itemTip({ id: 'g', label: 'g', dirty: true, marks: [{ icon: 'users', value: 3, label: '3 members' }] }, { badges: true }));
    expect(el.querySelector('.sp-tip-card__meta')?.textContent).toBe('3 members');
    expect(el.querySelector('.sp-tip-card__marks')?.textContent).toContain('Not saved');
  });
});
