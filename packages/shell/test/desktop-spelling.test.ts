// @vitest-environment happy-dom
// The desktop app's spell checker, as the kit's text menus see it.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { spellChecker } from '@crow/kit';
import { bindDesktopSpelling, setSpelling, useSpellingPrefs } from '../src/desktop-spelling.js';

afterEach(() => {
  delete (window as { sparrowElectron?: object }).sparrowElectron;
});

describe('desktop spelling', () => {
  it('registers nothing where the window has no checker', () => {
    (window as { sparrowElectron?: object }).sparrowElectron = {};
    bindDesktopSpelling();
    expect(spellChecker()).toBeUndefined();
  });

  it('checks through the window, and stops when it is switched off', async () => {
    const add = vi.fn(async () => true);
    (window as { sparrowElectron?: object }).sparrowElectron = {
      spelling: { misspelled: (w: string) => w === 'helo', suggest: () => ['hello'], add, state: async () => ({ enabled: false, languages: [], custom: false, available: [] }), set: async () => null },
    };
    bindDesktopSpelling();
    bindDesktopSpelling();
    const sp = spellChecker()!;
    expect(sp.misspelled('helo')).toBe(true);
    expect(sp.suggest('helo')).toEqual(['hello']);
    sp.add('helo');
    expect(add).toHaveBeenCalledWith('helo');
    await new Promise((r) => setTimeout(r, 0));
    expect(sp.misspelled('helo')).toBe(false);
  });

  const fake = (state: object) => {
    const set = vi.fn(async (p: object) => ({ ...state, ...p }));
    (window as { sparrowElectron?: object }).sparrowElectron = {
      spelling: { misspelled: () => false, suggest: () => [], add: async () => true, state: async () => state, set },
    };
    return set;
  };
  const prefs = (value: unknown) => ({ has: () => true, get: vi.fn(async () => value), set: vi.fn(async () => {}) });
  const device = { enabled: true, languages: ['en-US'], custom: false, system: ['en-US'], available: ['en-US', 'de'] };

  it("applies the hub's choice to the device", async () => {
    const set = fake(device);
    useSpellingPrefs(prefs({ enabled: false, languages: ['de'] }));
    await vi.waitFor(() => expect(set).toHaveBeenCalledWith({ enabled: false, languages: ['de'] }));
    useSpellingPrefs(undefined);
  });

  it("sends the device's choice to a hub that has none, and keeps later changes there", async () => {
    fake({ ...device, enabled: false });
    const p = prefs(undefined);
    useSpellingPrefs(p);
    await vi.waitFor(() => expect(p.set).toHaveBeenCalledWith('spelling', { enabled: false, languages: null }));
    await setSpelling({ languages: ['de'] });
    expect(p.set).toHaveBeenLastCalledWith('spelling', { enabled: false, languages: null });
    useSpellingPrefs(undefined);
  });

  it('leaves a hub alone when both are the default', async () => {
    const set = fake(device);
    const p = prefs(undefined);
    useSpellingPrefs(p);
    await new Promise((r) => setTimeout(r, 0));
    expect(p.set).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
    useSpellingPrefs(undefined);
  });
});
