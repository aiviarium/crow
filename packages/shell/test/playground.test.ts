// @vitest-environment happy-dom
// The playground: every part has a page, the props tables match kit/types.ts, and the pages and shells draw.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { run, tick } from './react.js';
import { render as renderProps, OUT } from '../scripts/gen-props.mjs';
import { forcePhone, root } from '@crow/kit';
import { mountShell } from '../src/hub-ui.js';
import { FAKE_CONTEXT } from '../src/playground/fake-hub.js';
import { DEFAULTS, MODULE_PAGE, PAGES, applySettings, mountPlayground, parseRoute, resolvePart } from '../src/playground/playground.js';

const cleanups: (() => void)[] = [];
afterEach(() => {
  run(() => {
    for (const c of cleanups.splice(0)) c();
  });
  document.body.innerHTML = '';
  location.hash = '';
});

describe('playground', () => {
  it('has a page for every part the kit registers', () => {
    const parts = [...new Set(root.parts.list().filter((l) => l.owner === 'sparrow' && l.rank === 'default').map((l) => l.name))];
    expect(parts.length).toBeGreaterThan(20);
    expect(parts.filter((n) => !(n in PAGES))).toEqual([]);
  });

  it('keeps props-data.ts in step with kit/types.ts (npm run gen:props)', () => {
    expect(readFileSync(OUT, 'utf8')).toBe(renderProps());
  });

  it('lists module pages by name', () => {
    expect(MODULE_PAGE.test('rookery.playground.machines@1')).toBe(true);
    expect(MODULE_PAGE.test('rookery.machines@1')).toBe(false);
  });

  it('reads routes from the hash', () => {
    expect(parseRoute('')).toEqual({ kind: 'index' });
    expect(parseRoute('#/part/sparrow.button%401')).toEqual({ kind: 'part', name: 'sparrow.button@1' });
    expect(parseRoute('#/shell/console')).toEqual({ kind: 'shell', layout: 'workbench' });
    expect(parseRoute('#/shell/workbench')).toEqual({ kind: 'shell', layout: 'workbench' });
  });

  it('applies the theme and an accent override to the document', () => {
    applySettings({ ...DEFAULTS, theme: 'light', accent: 'rgb(1, 2, 3)' });
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.style.getPropertyValue('--sp-accent')).toBe('rgb(1, 2, 3)');
    applySettings(DEFAULTS);
    expect(document.documentElement.style.getPropertyValue('--sp-accent')).toBe('');
  });

  it('takes short part names, and shows a page for one that does not exist', () => {
    expect(resolvePart('sparrow.button@1')).toBe('sparrow.button@1');
    expect(resolvePart('button')).toBe('sparrow.button@1');
    expect(resolvePart('button@1')).toBe('sparrow.button@1');
    expect(resolvePart('field.boolean')).toBe('sparrow.field.boolean@1');
    expect(resolvePart('nope')).toBeUndefined();
    const el = document.createElement('div');
    document.body.append(el);
    cleanups.push(run(() => mountPlayground(el)));
    for (const bad of ['nope', 'field.nope', 'not a name', '%E0%A4%A']) {
      location.hash = `#/part/${bad}`;
      run(() => window.dispatchEvent(new HashChangeEvent('hashchange')));
      expect(el.querySelector('[data-page="not-found"]'), bad).not.toBeNull();
    }
    location.hash = '#/part/button';
    run(() => window.dispatchEvent(new HashChangeEvent('hashchange')));
    expect(el.querySelector('[data-page="sparrow.button@1"]')).not.toBeNull();
  });

  it('draws every part page without throwing', () => {
    const el = document.createElement('div');
    document.body.append(el);
    cleanups.push(run(() => mountPlayground(el)));
    for (const name of Object.keys(PAGES)) {
      location.hash = `#/part/${encodeURIComponent(name)}`;
      run(() => window.dispatchEvent(new HashChangeEvent('hashchange')));
      expect(el.querySelector(`[data-page="${name}"]`), name).not.toBeNull();
      expect(el.querySelectorAll('.pg-demo').length, name).toBeGreaterThan(0);
    }
  });

  it('shows a workbench window as the immersive layout while it is phone-sized', async () => {
    const el = document.createElement('div');
    document.body.append(el);
    const shell = run(() => mountShell(el, FAKE_CONTEXT, { layout: 'workbench' }));
    cleanups.push(() => {
      shell.dispose();
      forcePhone(null);
    });
    const settle = tick;
    run(() => forcePhone(false));
    await settle();
    expect(shell.layout()).toBe('workbench');
    run(() => forcePhone(true));
    await settle();
    expect(shell.layout()).toBe('immersive');
    expect(el.querySelector('.sp-imm')).not.toBeNull();
    run(() => forcePhone(false));
    await settle();
    expect(shell.layout()).toBe('workbench');
  });
});
