// crow.dictation@1: the dictation strip (recording with timer, waveform and live text, transcribing, microphone
// blocked, the last error), and the transcriber the app supplies through TranscriberProvider. Crow does no network
// or microphone work: the transcriber records and transcribes, a test or the playground supplies a pretend one.

import { Button, StatusDot } from "@aiviarium/sparrow-client/ui"
import type { JSX } from "@solidjs/web"
import { createContext, createEffect, createSignal, For, onCleanup, type ParentProps, Show, untrack, useContext } from "solid-js"
import { part } from "../part"
import { ensureCrowStyles } from "../styles"
import { formatElapsed, HOLD_MS, isBlocked, isDictationKey, pushLevel, quietWave, WAVE_SAMPLES } from "./logic"

/** Speech to text, supplied by the app through `TranscriberProvider`. */
export interface Transcriber {
  /** Whether dictation is offered now (the transcription service is set up). Read in a tracking scope. */
  available(): boolean
  /** Starts recording. Rejects with a `DictationBlockedError` when the microphone is not allowed. */
  start(options: TranscriberStartOptions): Promise<TranscriberSession>
  /** Tells the person how to allow the microphone again (browsers can't open their own settings). */
  openSettings?(): void
}

export interface TranscriberStartOptions {
  /** The input level from 0 to 1, as often as the transcriber likes. */
  onLevel?: (level: number) => void
  /** The transcript so far, where the service has live text. Each call replaces the last. */
  onPartial?: (text: string) => void
}

export interface TranscriberSession {
  /** Stops recording and resolves with the text. */
  finish(): Promise<string>
  /** Stops recording and drops the audio. */
  cancel(): void
}

/** What a transcriber throws when the microphone is blocked. */
export class DictationBlockedError extends Error {
  readonly blocked = true
  constructor(message = "Microphone access is blocked.") {
    super(message)
    this.name = "DictationBlockedError"
  }
}

const TranscriberContext = createContext<Transcriber | null>(null)

/** Makes dictation available to every composer below it. */
export function TranscriberProvider(props: ParentProps<{ transcriber: Transcriber | undefined }>): JSX.Element {
  return <TranscriberContext value={props.transcriber ?? null}>{props.children}</TranscriberContext>
}

export function useTranscriber(): Transcriber | undefined {
  return useContext(TranscriberContext) ?? undefined
}

export type DictationPhase = "idle" | "recording" | "transcribing" | "blocked"

export interface DictationState {
  /** `idle` shows the mic, `recording` the waveform and timer, `transcribing` a working line, `blocked` an error. */
  state: DictationPhase
  /** Seconds recorded so far. Only displayed. */
  elapsed?: number
  /** The current input level from 0 to 1. Feed it as often as you like; the waveform keeps the last samples. */
  level?: number
  /** The live transcript while recording, where the service has one. */
  partial?: string
  /** Why the last dictation failed, shown until the next one starts. */
  error?: string
  /** Start recording (the mic pressed). */
  onStart?: () => void
  /** Finish and transcribe. The text comes back through the input's value; it is never sent by itself. */
  onFinish?: () => void
  /** Cancel and drop it. */
  onCancel?: () => void
  /** Open the system setting when the microphone is blocked. */
  onOpenSettings?: () => void
}

export interface DictationOptions {
  /** Puts the transcript where the caret is. */
  insert: (text: string) => void
  /** Turns dictation off for this input. */
  enabled?: () => boolean
}

export interface DictationControl {
  /** Whether to show the mic at all. */
  available(): boolean
  /** The state for the composer's `dictation` prop and crow.dictation@1. */
  state(): DictationState
  start(): Promise<void>
  finish(): Promise<void>
  cancel(): void
  /** Push-to-talk: call it from the input's keydown. Returns whether it took the event. */
  onKeyDown(e: KeyboardEvent): boolean
}

const message = (e: unknown) => String((e as { message?: string } | null)?.message ?? e)

/**
 * Dictation for one input, with the transcriber from `TranscriberProvider`: the states, the timer and level, live
 * text, push-to-talk, and the transcript put at the caret when recording stops.
 */
export function useDictation(options: DictationOptions): DictationControl {
  const transcriber = useTranscriber()
  const [phase, setPhase] = createSignal<DictationPhase>("idle")
  const [elapsed, setElapsed] = createSignal(0)
  const [level, setLevel] = createSignal(0)
  const [partial, setPartial] = createSignal("")
  const [error, setError] = createSignal<string>()
  // The phase as it is now, for start, finish and the keys: a write shows in the signal only after the flush.
  let now: DictationPhase = "idle"
  const go = (next: DictationPhase) => {
    now = next
    setPhase(next)
  }
  let session: TranscriberSession | undefined
  let startedAt = 0
  let timer: ReturnType<typeof setInterval> | undefined
  let keyDownAt = 0
  let keyStarted = false
  let starting: Promise<void> | undefined
  const stopTimer = () => {
    if (timer) clearInterval(timer)
    timer = undefined
  }

  const available = () => Boolean(transcriber?.available()) && (options.enabled?.() ?? true)

  const start = async () => {
    if (!transcriber || now === "recording" || now === "transcribing" || starting) return
    setError(undefined)
    setPartial("")
    setLevel(0)
    setElapsed(0)
    starting = (async () => {
      try {
        session = await transcriber.start({ onLevel: (l) => setLevel(l), onPartial: (t) => setPartial(t) })
        startedAt = Date.now()
        go("recording")
        stopTimer()
        timer = setInterval(() => setElapsed((Date.now() - startedAt) / 1000), 250)
      } catch (e) {
        session = undefined
        if (isBlocked(e)) go("blocked")
        else {
          go("idle")
          setError(message(e))
        }
      } finally {
        starting = undefined
      }
    })()
    return starting
  }

  const finish = async () => {
    if (starting) await starting
    const s = session
    if (!s || now !== "recording") return
    session = undefined
    stopTimer()
    go("transcribing")
    try {
      const text = (await s.finish()).trim()
      if (text) options.insert(text)
      go("idle")
    } catch (e) {
      go("idle")
      setError(message(e))
    } finally {
      setPartial("")
    }
  }

  const cancel = () => {
    session?.cancel()
    session = undefined
    stopTimer()
    setPartial("")
    go("idle")
  }

  const onKeyUp = (e: KeyboardEvent) => {
    if (e.code !== "Space" || !keyStarted) return
    keyStarted = false
    window.removeEventListener("keyup", onKeyUp, true)
    // Held: push-to-talk, letting go transcribes. A tap leaves it recording until the next press.
    if (Date.now() - keyDownAt >= HOLD_MS) void finish()
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (!isDictationKey(e) || !untrack(available)) return false
    e.preventDefault()
    if (e.repeat) return true
    if (now === "recording") {
      void finish()
      return true
    }
    keyDownAt = Date.now()
    keyStarted = true
    // The input may lose focus while recording (the composer hides its text), so listen on the window.
    window.addEventListener("keyup", onKeyUp, true)
    void start()
    return true
  }

  onCleanup(() => {
    session?.cancel()
    stopTimer()
    window.removeEventListener("keyup", onKeyUp, true)
  })

  return {
    available,
    state: () => ({
      state: phase(),
      elapsed: elapsed(),
      level: level(),
      partial: partial(),
      error: error(),
      onStart: () => void start(),
      onFinish: () => void finish(),
      onCancel: cancel,
      onOpenSettings: () => {
        transcriber?.openSettings?.()
        go("idle")
      },
    }),
    start,
    finish,
    cancel,
    onKeyDown,
  }
}

export interface DictationProps {
  dictation: DictationState
  /**
   * One piece, for an input that places them apart: `status` (the dot, time and wave, or "Transcribing"), `live`
   * (the text heard so far, or "Listening…" before there is any) and `notice` (blocked, or the last error). Without
   * it, all three in a column.
   */
  piece?: "status" | "live" | "notice"
  /** A short waveform, for a narrow place. */
  compact?: boolean
}

/** The waveform: the last levels as bars, newest on the right. */
function Wave(props: { level: number | undefined; compact?: boolean }): JSX.Element {
  const [samples, setSamples] = createSignal<number[]>(quietWave())
  createEffect(
    () => props.level,
    (level) => {
      if (level !== undefined) setSamples((list) => pushLevel(list, level))
    },
  )
  const shown = () => (props.compact ? samples().slice(-24) : samples().slice(-WAVE_SAMPLES))
  return (
    <div class="cr-dictation__wave" aria-hidden="true">
      <For each={shown()} keyed={false}>
        {(v) => <span class="cr-dictation__bar" style={{ "--level": String(v()) }} />}
      </For>
    </div>
  )
}

export const Dictation = part<DictationProps>("crow.dictation@1", (props) => {
  ensureCrowStyles()
  const shows = (piece: "status" | "live" | "notice") => !props.piece || props.piece === piece
  const d = () => props.dictation
  return (
    <>
      <Show when={d().state === "recording" && shows("status")}>
        <div class="cr-dictation" data-part="dictation" data-state="recording" role="status" aria-label="Recording">
          <StatusDot tone="danger" pulse />
          <span class="cr-dictation__time">{formatElapsed(d().elapsed ?? 0)}</span>
          <Wave level={d().level} compact={props.compact} />
        </div>
      </Show>
      <Show when={d().state === "recording" && shows("live")}>
        <Show
          when={d().partial}
          fallback={
            <Show when={props.piece === "live"}>
              <p class="cr-dictation__live" data-part="dictation-live" data-empty="">
                Listening…
              </p>
            </Show>
          }
        >
          <p class="cr-dictation__live" data-part="dictation-live" aria-live="polite">
            {d().partial}
          </p>
        </Show>
      </Show>
      <Show when={d().state === "transcribing" && shows("status")}>
        <div class="cr-dictation" data-part="dictation" data-state="transcribing" role="status">
          <span class="sp-spinner sp-spinner--sm" aria-hidden="true" />
          <span class="cr-dictation__muted">Transcribing…</span>
        </div>
      </Show>
      <Show when={d().state === "blocked" && shows("notice")}>
        <div class="cr-dictation" data-part="dictation" data-state="blocked" role="alert">
          <span>Microphone access is blocked.</span>
          <Button variant="ghost" size="sm" onClick={() => d().onOpenSettings?.()}>
            Open settings
          </Button>
        </div>
      </Show>
      <Show when={d().state === "idle" && d().error && shows("notice")}>
        <div class="cr-dictation" data-part="dictation" data-state="error" role="alert">
          <span>Dictation failed: {d().error}</span>
        </div>
      </Show>
    </>
  )
})

/**
 * A pretend transcriber for the playground and tests: no microphone, no network. It "hears" `text` word by word as
 * live text and moves the level, and finishes with what it heard so far.
 */
export function demoTranscriber(text = "Summarise the open bugs and group them by area."): Transcriber {
  const words = text.split(" ")
  return {
    available: () => true,
    async start(o) {
      let i = 0
      const timer = setInterval(() => {
        i++
        o.onLevel?.(0.2 + 0.8 * Math.abs(Math.sin(Date.now() / 140) * Math.cos(Date.now() / 370)))
        if (i % 4 === 0) o.onPartial?.(words.slice(0, Math.min(words.length, i / 4)).join(" "))
      }, 120)
      return {
        finish: () => {
          clearInterval(timer)
          return new Promise((r) => setTimeout(() => r(words.slice(0, Math.max(1, Math.floor(i / 4))).join(" ")), 900))
        },
        cancel: () => clearInterval(timer),
      }
    },
    openSettings: () => {},
  }
}
