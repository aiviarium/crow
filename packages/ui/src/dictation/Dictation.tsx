// crow.dictation@1: the dictation strip (recording with timer, waveform and live text, transcribing, microphone
// blocked, the last error), and the transcriber the app supplies through TranscriberProvider. Crow does no network
// or microphone work: the transcriber records and transcribes, a test or the playground supplies a pretend one.

import { Button, StatusDot } from "@crow/kit"
import {
  type CSSProperties,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { part } from "../part"
import { ensureCrowStyles } from "../styles"
import { formatElapsed, HOLD_MS, isBlocked, isDictationKey, pushLevel, quietWave, WAVE_SAMPLES } from "./logic"

/** Speech to text, supplied by the app through `TranscriberProvider`. */
export interface Transcriber {
  /** Whether dictation is offered now (the transcription service is set up). */
  available(): boolean
  /** Optional subscription for reactive availability changes. */
  subscribe?: (listener: () => void) => () => void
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
export function TranscriberProvider(props: { transcriber: Transcriber | undefined; children?: ReactNode }): ReactNode {
  return <TranscriberContext.Provider value={props.transcriber ?? null}>{props.children}</TranscriberContext.Provider>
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
const noopSubscribe = () => () => {}

/**
 * Dictation for one input, with the transcriber from `TranscriberProvider`: the states, the timer and level, live
 * text, push-to-talk, and the transcript put at the caret when recording stops.
 */
export function useDictation(options: DictationOptions): DictationControl {
  const transcriber = useTranscriber()
  const [phase, setPhase] = useState<DictationPhase>("idle")
  const [elapsed, setElapsed] = useState(0)
  const [level, setLevel] = useState(0)
  const [partial, setPartial] = useState("")
  const [error, setError] = useState<string | undefined>(undefined)

  const transcriberAvailable = useSyncExternalStore(
    transcriber?.subscribe ?? noopSubscribe,
    () => Boolean(transcriber?.available()),
    () => false,
  )
  const isAvailable = transcriberAvailable && (options.enabled?.() ?? true)

  const optionsRef = useRef(options)
  optionsRef.current = options
  const transcriberRef = useRef(transcriber)
  transcriberRef.current = transcriber
  const availableRef = useRef(isAvailable)
  availableRef.current = isAvailable

  const nowRef = useRef<DictationPhase>("idle")
  const go = useCallback((next: DictationPhase) => {
    nowRef.current = next
    setPhase(next)
  }, [])

  const sessionRef = useRef<TranscriberSession | undefined>(undefined)
  const startedAtRef = useRef(0)
  const timerRef = useRef<ReturnType<typeof setInterval> | undefined>(undefined)
  const keyDownAtRef = useRef(0)
  const keyStartedRef = useRef(false)
  const startingRef = useRef<Promise<void> | undefined>(undefined)

  const stopTimer = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current)
    timerRef.current = undefined
  }, [])

  const start = useCallback(async () => {
    const t = transcriberRef.current
    if (!t || nowRef.current === "recording" || nowRef.current === "transcribing" || startingRef.current) return
    setError(undefined)
    setPartial("")
    setLevel(0)
    setElapsed(0)
    const p = (async () => {
      try {
        sessionRef.current = await t.start({ onLevel: (l) => setLevel(l), onPartial: (txt) => setPartial(txt) })
        startedAtRef.current = Date.now()
        go("recording")
        stopTimer()
        timerRef.current = setInterval(() => setElapsed((Date.now() - startedAtRef.current) / 1000), 250)
      } catch (e) {
        sessionRef.current = undefined
        if (isBlocked(e)) go("blocked")
        else {
          go("idle")
          setError(message(e))
        }
      } finally {
        startingRef.current = undefined
      }
    })()
    startingRef.current = p
    return p
  }, [go, stopTimer])

  const finish = useCallback(async () => {
    if (startingRef.current) await startingRef.current
    const s = sessionRef.current
    if (!s || nowRef.current !== "recording") return
    sessionRef.current = undefined
    stopTimer()
    go("transcribing")
    try {
      const text = (await s.finish()).trim()
      if (text) optionsRef.current.insert(text)
      go("idle")
    } catch (e) {
      go("idle")
      setError(message(e))
    } finally {
      setPartial("")
    }
  }, [go, stopTimer])

  const cancel = useCallback(() => {
    sessionRef.current?.cancel()
    sessionRef.current = undefined
    stopTimer()
    setPartial("")
    go("idle")
  }, [go, stopTimer])

  const onKeyUpRef = useRef<(e: KeyboardEvent) => void>(() => {})
  onKeyUpRef.current = (e: KeyboardEvent) => {
    if (e.code !== "Space" || !keyStartedRef.current) return
    keyStartedRef.current = false
    window.removeEventListener("keyup", stableOnKeyUp, true)
    // Held: push-to-talk, letting go transcribes. A tap leaves it recording until the next press.
    if (Date.now() - keyDownAtRef.current >= HOLD_MS) void finish()
  }
  const [stableOnKeyUp] = useState(() => (e: KeyboardEvent) => onKeyUpRef.current(e))

  const onKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (!isDictationKey(e) || !availableRef.current) return false
      e.preventDefault()
      if (e.repeat) return true
      if (nowRef.current === "recording") {
        void finish()
        return true
      }
      keyDownAtRef.current = Date.now()
      keyStartedRef.current = true
      // The input may lose focus while recording (the composer hides its text), so listen on the window.
      window.addEventListener("keyup", stableOnKeyUp, true)
      void start()
      return true
    },
    [finish, stableOnKeyUp, start],
  )

  useEffect(() => {
    return () => {
      sessionRef.current?.cancel()
      stopTimer()
      window.removeEventListener("keyup", stableOnKeyUp, true)
    }
  }, [stableOnKeyUp, stopTimer])

  return {
    available: () => isAvailable,
    state: () => ({
      state: phase,
      elapsed,
      level,
      partial,
      error,
      onStart: () => void start(),
      onFinish: () => void finish(),
      onCancel: cancel,
      onOpenSettings: () => {
        transcriberRef.current?.openSettings?.()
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
function Wave(props: { level: number | undefined; compact?: boolean }): ReactNode {
  const [samples, setSamples] = useState<number[]>(() => quietWave())
  useEffect(() => {
    if (props.level !== undefined) setSamples((list) => pushLevel(list, props.level!))
  }, [props.level])
  const shown = props.compact ? samples.slice(-24) : samples.slice(-WAVE_SAMPLES)
  return (
    <div className="cr-dictation__wave" aria-hidden="true">
      {shown.map((v, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: bars are fixed slots the samples scroll through; a key per sample would move every bar on each level
        <span key={i} className="cr-dictation__bar" style={{ "--level": String(v) } as CSSProperties} />
      ))}
    </div>
  )
}

export const Dictation = part<DictationProps>("crow.dictation@1", (props) => {
  ensureCrowStyles()
  const shows = (piece: "status" | "live" | "notice") => !props.piece || props.piece === piece
  const d = props.dictation
  return (
    <>
      {d.state === "recording" && shows("status") ? (
        <div className="cr-dictation" data-part="dictation" data-state="recording" role="status" aria-label="Recording">
          <StatusDot tone="danger" pulse />
          <span className="cr-dictation__time">{formatElapsed(d.elapsed ?? 0)}</span>
          <Wave level={d.level} compact={props.compact} />
        </div>
      ) : null}
      {d.state === "recording" && shows("live") ? (
        d.partial ? (
          <p className="cr-dictation__live" data-part="dictation-live" aria-live="polite">
            {d.partial}
          </p>
        ) : props.piece === "live" ? (
          <p className="cr-dictation__live" data-part="dictation-live" data-empty="">
            Listening…
          </p>
        ) : null
      ) : null}
      {d.state === "transcribing" && shows("status") ? (
        <div className="cr-dictation" data-part="dictation" data-state="transcribing" role="status">
          <span className="sp-spinner sp-spinner--sm" aria-hidden="true" />
          <span className="cr-dictation__muted">Transcribing…</span>
        </div>
      ) : null}
      {d.state === "blocked" && shows("notice") ? (
        <div className="cr-dictation" data-part="dictation" data-state="blocked" role="alert">
          <span>Microphone access is blocked.</span>
          <Button variant="ghost" size="sm" onClick={() => d.onOpenSettings?.()}>
            Open settings
          </Button>
        </div>
      ) : null}
      {d.state === "idle" && d.error && shows("notice") ? (
        <div className="cr-dictation" data-part="dictation" data-state="error" role="alert">
          <span>Dictation failed: {d.error}</span>
        </div>
      ) : null}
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
