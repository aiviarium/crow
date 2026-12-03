// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { applyAppearance, createAppearance, layerOf, APPEARANCE_DEFAULTS } from '../src/appearance.js';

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

  it('turns the panels’ transparency into a veil, with their blur and darkening only while something shows through', () => {
    applyAppearance({ ...APPEARANCE_DEFAULTS, panels: { transparency: 1 } });
    expect(root().hasAttribute('data-translucent')).toBe(true);
    expect(prop('--sp-veil')).toBe('55%');
    expect(prop('--sp-blur')).toBe('24px');
    expect(prop('--sp-shade')).toBe('');
    applyAppearance({ ...APPEARANCE_DEFAULTS, panels: { transparency: 0.5, blur: 0, darken: 0.25 } });
    expect(prop('--sp-veil')).toBe('78%');
    expect(prop('--sp-blur')).toBe('');
    expect(prop('--sp-shade')).toBe('0.75');
    applyAppearance({ ...APPEARANCE_DEFAULTS, panels: { transparency: 0, blur: 30, darken: 0.5 } });
    expect(root().hasAttribute('data-translucent')).toBe(false);
    expect(prop('--sp-blur')).toBe('');
    expect(prop('--sp-shade')).toBe('');
  });

  it('blurs and darkens the backdrop under the ground, and lets as much of it through as chosen', () => {
    applyAppearance({ ...APPEARANCE_DEFAULTS, ground: { blur: 12, darken: 0.4 } });
    expect(prop('--sp-ground-blur')).toBe('12px');
    expect(prop('--sp-ground-shade')).toBe('0.6');
    // Unchosen, the stylesheet's dim stays (none for a built-in backdrop, most of the ground over a wallpaper).
    expect(prop('--sp-dim')).toBe('');
    expect(layerOf({ ...APPEARANCE_DEFAULTS, backdrop: { kind: 'builtin', id: 'tide' } }, 'ground').transparency).toBe(1);
    expect(layerOf({ ...APPEARANCE_DEFAULTS, backdrop: { kind: 'image', url: 'a.png' } }, 'ground').transparency).toBe(0.3);
    applyAppearance({ ...APPEARANCE_DEFAULTS, ground: { transparency: 0.8 } });
    expect(prop('--sp-dim')).toBe('20%');
    applyAppearance(APPEARANCE_DEFAULTS);
    expect(prop('--sp-ground-blur')).toBe('');
    expect(prop('--sp-dim')).toBe('');
  });

  it('raises the chrome over the content, through the ground and the panels both', () => {
    applyAppearance({ ...APPEARANCE_DEFAULTS, raiseChrome: true, ground: { blur: 6, darken: 0.5 }, panels: { transparency: 0.5, blur: 8, darken: 0.5 } });
    expect(root().dataset.chrome).toBe('raised');
    expect(prop('--sp-chrome-blur')).toBe('10px');
    expect(prop('--sp-chrome-shade')).toBe('0.25');
    // Opaque panels hide what is under them, so only the ground's blur is left.
    applyAppearance({ ...APPEARANCE_DEFAULTS, raiseChrome: true, ground: { blur: 6 }, panels: { blur: 8 } });
    expect(prop('--sp-chrome-blur')).toBe('6px');
    applyAppearance(APPEARANCE_DEFAULTS);
    expect(root().dataset.chrome).toBeUndefined();
    expect(prop('--sp-chrome-blur')).toBe('');
  });

  it('keeps the surface choice in the store', () => {
    const m = new Map<string, string>();
    const store = { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v) };
    createAppearance(store, document).set({ backdrop: { kind: 'builtin', id: 'tide' }, panels: { transparency: 0.4 }, raiseChrome: true });
    expect(createAppearance(store, document).get()).toMatchObject({ backdrop: { kind: 'builtin', id: 'tide' }, panels: { transparency: 0.4 }, raiseChrome: true });
    applyAppearance(APPEARANCE_DEFAULTS);
  });

  it('reads a choice kept before the layers as the panels’', () => {
    const m = new Map<string, string>([['sparrow.ui.appearance', JSON.stringify({ accent: '', radius: 1, density: 1, transparency: 0.6, blur: false })]]);
    const store = { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v) };
    const got = createAppearance(store, document).get();
    expect(got.panels).toEqual({ transparency: 0.6, blur: 0 });
    expect(got).not.toHaveProperty('transparency');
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
