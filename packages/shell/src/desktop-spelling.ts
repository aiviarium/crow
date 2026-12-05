// Spell checking in the desktop app: the window's browser engine checks the words, and the app keeps whether it is on
// and in which languages. The kit's text menus read the checker registered here.
import { setSpellChecker, type HubPrefs } from '@crow/kit';

/** What the desktop app says about spell checking. */
export interface SpellingState {
  enabled: boolean;
  /** The languages checked now. */
  languages: string[];
  /** The languages were chosen, rather than the system's. */
  custom: boolean;
  /** The languages that can be checked. None where the system checks for itself. */
  available: string[];
}

/** What the desktop app's window offers the page (the preload's `spelling`). */
interface Bridge {
  misspelled(word: string): boolean;
  suggest(word: string): string[];
  state(): Promise<SpellingState | null>;
  set(patch: { enabled?: boolean; languages?: string[] }): Promise<SpellingState | null>;
  add(word: string): Promise<boolean>;
}

const bridge = (): Bridge | undefined => {
  const b = typeof window === 'undefined' ? undefined : (window as { sparrowElectron?: { spelling?: Bridge } }).sparrowElectron?.spelling;
  return b && typeof b.misspelled === 'function' ? b : undefined;
};

/** Whether the app can check spelling (it can in the desktop app only). */
export const canCheckSpelling = (): boolean => !!bridge();

// Until the app says otherwise, checking is on, as it starts.
let on = true;
let bound = false;

/** Registers the app's checker for the kit's text menus. Safe to call again. */
export function bindDesktopSpelling(): void {
  const b = bridge();
  if (!b || bound) return;
  bound = true;
  setSpellChecker({
    misspelled: (w) => on && safely(() => b.misspelled(w), false),
    suggest: (w) => safely(() => b.suggest(w), []),
    add: (w) => void b.add(w).catch(() => {}),
  });
  void b.state().then((s) => {
    if (s) on = s.enabled;
  }, () => {});
}

function safely<T>(f: () => T, otherwise: T): T {
  try {
    return f();
  } catch {
    return otherwise;
  }
}

/** The app's spelling settings. */
export async function spellingState(): Promise<SpellingState | undefined> {
  return (await bridge()?.state().catch(() => null)) ?? undefined;
}

/** The key the person's spelling choice is kept under on the hub (client.crow.spelling). */
export const SPELLING_PREFS_KEY = 'spelling';

/** What the hub keeps: on or off, and the languages (null for the system's). */
interface Kept {
  enabled: boolean;
  languages: string[] | null;
}

const keptOf = (s: SpellingState): Kept => ({ enabled: s.enabled, languages: s.custom ? s.languages : null });

function cleanKept(v: unknown): Kept | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  if (typeof o.enabled !== 'boolean') return undefined;
  const languages = Array.isArray(o.languages) ? o.languages.filter((l): l is string => typeof l === 'string') : null;
  return { enabled: o.enabled, languages: languages?.length ? languages : null };
}

let remote: HubPrefs | undefined;
let asked = 0;

/**
 * Keeps the choice on the hub as well as on the device, so it follows the person to another machine. The device
 * applies its own at start, before any hub answers. The hub's copy wins once it has one; a hub with none takes what
 * the device has when that isn't the default. Call again with the hub's prefs when they change.
 */
export function useSpellingPrefs(prefs: HubPrefs | undefined): void {
  const b = bridge();
  const next = b && prefs?.has(SPELLING_PREFS_KEY) ? prefs : undefined;
  if (next === remote) return;
  remote = next;
  const n = ++asked;
  if (!b || !next) return;
  void Promise.all([next.get(SPELLING_PREFS_KEY), b.state()]).then(
    ([v, s]) => {
      if (n !== asked || !s) return;
      const kept = cleanKept(v);
      if (kept) {
        const mine = keptOf(s);
        if (kept.enabled !== mine.enabled || JSON.stringify(kept.languages) !== JSON.stringify(mine.languages)) {
          void b.set({ enabled: kept.enabled, languages: kept.languages ?? [] }).then((r) => r && (on = r.enabled), () => {});
        }
      } else if (!s.enabled || s.custom) {
        void next.set(SPELLING_PREFS_KEY, keptOf(s)).catch(() => {});
      }
    },
    () => {},
  );
}

/** Changes the app's spelling settings, on the device and on the hub; the result is what they are now. */
export async function setSpelling(patch: { enabled?: boolean; languages?: string[] }): Promise<SpellingState | undefined> {
  const s = (await bridge()?.set(patch).catch(() => null)) ?? undefined;
  if (s) {
    on = s.enabled;
    void remote?.set(SPELLING_PREFS_KEY, keptOf(s)).catch(() => {});
  }
  return s;
}
