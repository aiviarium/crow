// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { applyAppearance, createAppearance, APPEARANCE_DEFAULTS } from '../src/appearance.js';

const root = () => document.documentElement;
const prop = (name: string) => root().style.getPropertyValue(name);

describe('appearance surface', () => {
  it('leaves the backdrop and layers alone by default', () => {
    applyAppearance(APPEARANCE_DEFAULTS);
    expect(root().dataset.backdrop).toBeUndefined();
    expect(prop('--sp-veil')).toBe('');
    expect(prop('--sp-blur')).toBe('');
  });

  it('sets a built-in backdrop, a flat colour and a wallpaper', () => {
    applyAppearance({ ...APPEARANCE_DEFAULTS, backdrop: { kind: 'builtin', id: 'dusk' } });
    expect(root().dataset.backdrop).toBe('dusk');
    applyAppearance({ ...APPEARANCE_DEFAULTS, backdrop: { kind: 'none', color: '#202020' } });
    expect(root().dataset.backdrop).toBe('none');
    expect(prop('--sp-backdrop-color')).toBe('#202020');
    applyAppearance({ ...APPEARANCE_DEFAULTS, backdrop: { kind: 'image', url: 'https://x.test/a "b".png' } });
    expect(root().dataset.backdrop).toBe('image');
    expect(prop('--sp-backdrop-color')).toBe('');
    expect(prop('--sp-backdrop-image')).toContain('%22b%22');
    applyAppearance(APPEARANCE_DEFAULTS);
    expect(root().dataset.backdrop).toBeUndefined();
    expect(prop('--sp-backdrop-image')).toBe('');
  });

  it('turns transparency into a veil, with blur unless it is off', () => {
    applyAppearance({ ...APPEARANCE_DEFAULTS, transparency: 1 });
    expect(prop('--sp-veil')).toBe('55%');
    expect(prop('--sp-blur')).toBe('24px');
    applyAppearance({ ...APPEARANCE_DEFAULTS, transparency: 0.5, blur: false });
    expect(prop('--sp-veil')).toBe('78%');
    expect(prop('--sp-blur')).toBe('');
  });

  it('keeps the surface choice in the store', () => {
    const m = new Map<string, string>();
    const store = { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v) };
    createAppearance(store, document).set({ backdrop: { kind: 'builtin', id: 'tide' }, transparency: 0.4 });
    expect(createAppearance(store, document).get()).toMatchObject({ backdrop: { kind: 'builtin', id: 'tide' }, transparency: 0.4, blur: true });
    applyAppearance(APPEARANCE_DEFAULTS);
  });
});

import { formFor } from '../src/collection.js';

describe('collection form', () => {
  it('comes from the layout and the place, with the collection’s own layout winning', () => {
    expect(formFor({}, { layout: 'immersive' })).toBe('tiles');
    expect(formFor({}, { layout: 'workbench' })).toBe('table');
    expect(formFor({}, { layout: 'workbench', place: 'side' })).toBe('list');
    expect(formFor({}, { layout: 'immersive', place: 'nav' })).toBe('list');
    expect(formFor({}, {})).toBe('list');
    expect(formFor({ layout: 'board' }, { layout: 'immersive' })).toBe('board');
  });
});
