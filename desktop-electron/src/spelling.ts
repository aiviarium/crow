// Spell checking in the app window. Chromium checks the words; this keeps what the person chose (on or off, and the
// languages) and applies it to the session. The page draws the corrections in its own text menu, so the window's
// native menu, which also offered them, is never reached.

/** The part of Electron's session that spell checking uses. */
export interface SpellSession {
  availableSpellCheckerLanguages: string[];
  getSpellCheckerLanguages(): string[];
  setSpellCheckerLanguages(languages: string[]): void;
  setSpellCheckerEnabled(enabled: boolean): void;
  addWordToSpellCheckerDictionary(word: string): boolean;
}

/** What is kept between runs. A null languages means the system's. */
export interface SpellingSettings {
  enabled: boolean;
  languages: string[] | null;
}

/** What the page sees. */
export interface SpellingState {
  enabled: boolean;
  /** The languages checked now. */
  languages: string[];
  /** Whether they were chosen, rather than the system's. */
  custom: boolean;
  /** The languages the system asks for. */
  system: string[];
  /** The languages that can be checked; none where the system checks (macOS). */
  available: string[];
}

export interface Spelling {
  state(): SpellingState;
  /** Changes what is given and keeps it. Anything else, and languages that can't be checked, are dropped. */
  set(patch: unknown): SpellingState;
  /** Keeps a word in the person's dictionary. */
  add(word: unknown): boolean;
  /** Applies what was kept to the session. */
  apply(): void;
}

/** The most languages checked at once; each one loads a dictionary. */
const MOST = 5;
const LONGEST_WORD = 100;

export function createSpelling(o: { session: SpellSession; saved?: Partial<SpellingSettings>; save: (s: SpellingSettings) => void }): Spelling {
  const available = [...o.session.availableSpellCheckerLanguages];
  // Read before anything is applied: it is what the system asked for.
  const system = [...o.session.getSpellCheckerLanguages()];
  const pick = (v: unknown): string[] | null => {
    if (!Array.isArray(v)) return null;
    const out = [...new Set(v.filter((l): l is string => typeof l === 'string' && available.includes(l)))].slice(0, MOST);
    return out.length ? out : null;
  };
  let enabled = o.saved?.enabled !== false;
  let languages = pick(o.saved?.languages);
  const state = (): SpellingState => ({ enabled, languages: languages ?? system, custom: !!languages, system, available });
  const apply = () => {
    o.session.setSpellCheckerEnabled(enabled);
    if (languages) o.session.setSpellCheckerLanguages(languages);
    else if (system.length && available.length) o.session.setSpellCheckerLanguages(system);
  };
  return {
    state,
    apply,
    set(patch) {
      const p = patch && typeof patch === 'object' ? (patch as Record<string, unknown>) : {};
      if (typeof p.enabled === 'boolean') enabled = p.enabled;
      if ('languages' in p) languages = pick(p.languages);
      apply();
      o.save({ enabled, languages });
      return state();
    },
    add(word) {
      if (typeof word !== 'string') return false;
      const w = word.trim();
      if (!w || w.length > LONGEST_WORD || /\s/.test(w)) return false;
      return o.session.addWordToSpellCheckerDictionary(w);
    },
  };
}
