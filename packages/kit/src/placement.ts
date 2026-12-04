// Whether something may be placed somewhere, for what a person arranges: navigation entries in groups, widgets in a
// dashboard's areas. Both sides say it as data: a thing names what it fits (tags), a place names what it accepts.

/** The answer to "may it go there?": yes, or no with the words a drop target shows. */
export type Verdict = { ok: true } | { ok: false; reason: string };

export const OK: Verdict = { ok: true };

/** A refusal, with why. */
export const refuse = (reason: string): Verdict => ({ ok: false, reason });

/** Whether something tagged `fits` goes where `accepts` says: anywhere when `accepts` is unset, else with a tag in common. */
export function fitsIn(fits: readonly string[], accepts: readonly string[] | undefined): boolean {
  return !accepts || fits.some((t) => accepts.includes(t));
}
