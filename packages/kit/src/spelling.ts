// Spelling help for text menus: a host that can check words (the desktop app, through its browser engine) registers a
// checker, and the text menu offers corrections and "Add to dictionary" on a misspelt word.

/** What a host offers for checking spelling. */
export interface SpellChecker {
  /** Whether the word is misspelt in the languages the host checks. */
  misspelled(word: string): boolean;
  /** Corrections for a misspelt word, the likeliest first. */
  suggest(word: string): string[];
  /** Keeps the word, so it isn't marked again. */
  add(word: string): void;
}

let checker: SpellChecker | undefined;

/** Registers the host's checker; the result removes it. */
export function setSpellChecker(c: SpellChecker | undefined): () => void {
  checker = c;
  return () => {
    if (checker === c) checker = undefined;
  };
}

/** The registered checker, if the host has one. */
export const spellChecker = (): SpellChecker | undefined => checker;

// Letters, marks and digits, with an apostrophe inside ("don't"): a quote around a word isn't part of it.
const WORDS = /[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}\p{N}]+)*/gu;

/** The word at an offset of a text, as UTF-16 offsets: a caret at a word's end belongs to it. Nothing between words. */
export function wordAt(text: string, offset: number): { start: number; end: number } | undefined {
  for (const m of text.matchAll(WORDS)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (offset >= start && offset <= end) return { start, end };
  }
  return undefined;
}
