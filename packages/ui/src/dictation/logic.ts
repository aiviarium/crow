// Dictation's pure parts: the push-to-talk key, how dictated text joins what is around the caret, the timer's text and
// the waveform's samples.

/** The push-to-talk key: hold it to record, let go to transcribe; a short press starts and a second one finishes. */
export const DICTATION_KEY = { keys: "ctrl+shift+space", ctrl: true, shift: true, code: "Space" } as const

/** How long a press must be held to count as push-to-talk rather than a tap, in ms. */
export const HOLD_MS = 400

/** How many level samples the waveform keeps. */
export const WAVE_SAMPLES = 120

export function isDictationKey(e: Pick<KeyboardEvent, "code" | "ctrlKey" | "shiftKey" | "altKey">): boolean {
  return e.code === DICTATION_KEY.code && e.ctrlKey === DICTATION_KEY.ctrl && e.shiftKey === DICTATION_KEY.shift && !e.altKey
}

/** Joins dictated text to what is around the caret with single spaces. */
export function joinDictated(before: string, text: string, after: string): string {
  const lead = before && !/\s$/.test(before) ? " " : ""
  const trail = after && !/^[\s.,;:!?)]/.test(after) ? " " : ""
  return `${lead}${text}${trail}`
}

/** Seconds as m:ss. */
export function formatElapsed(seconds: number): string {
  const s = Math.max(0, seconds)
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`
}

/** A flat waveform to start from. */
export function quietWave(count = WAVE_SAMPLES): number[] {
  return Array.from({ length: count }, () => 0.08)
}

/** The waveform with one more level at its end, the oldest dropped. Levels are clamped to 0.08..1 so a bar shows. */
export function pushLevel(samples: readonly number[], level: number): number[] {
  return [...samples.slice(1), Math.max(0.08, Math.min(1, level))]
}

/** Whether an error from a transcriber's start means the microphone is not allowed. */
export function isBlocked(e: unknown): boolean {
  const err = e as { blocked?: boolean; name?: string } | null | undefined
  return Boolean(err?.blocked) || err?.name === "NotAllowedError" || err?.name === "SecurityError"
}
