// How a session's state and times read.

import type { Session, SessionState } from "@aiviarium/parrot-api"
import type { Tone } from "@crow/kit"

/** A state worth marking, with its tone and word; the quiet ones (idle, stopped) have none. */
export function stateMark(s: Pick<Session, "state" | "error" | "waiting">): { tone: Tone; label: string } | undefined {
  // Its prompt waits for a free turn on the provider's account: nothing runs yet, and it starts when another ends.
  if (s.waiting && s.state !== "waiting") return { tone: "info", label: "Waiting for a free turn" }
  switch (s.state as SessionState | number) {
    case "starting":
      return { tone: "info", label: "Starting" }
    case "running":
      return { tone: "info", label: "Working" }
    case "waiting":
      return { tone: "warn", label: "Needs you" }
    case "lost":
      return { tone: "danger", label: "Ended" }
    case "stopped":
    case "idle":
      return s.error ? { tone: "danger", label: "Failed" } : undefined
    default:
      // A state a newer service has and this client doesn't know.
      return undefined
  }
}

/** A state's word for a column or a filter. */
export function stateWord(state: SessionState | number): string {
  switch (state) {
    case "starting":
      return "Starting"
    case "idle":
      return "Idle"
    case "running":
      return "Working"
    case "waiting":
      return "Needs you"
    case "stopped":
      return "Stopped"
    case "lost":
      return "Ended"
    default:
      return "Unknown"
  }
}

/** Whether a turn runs, or waits for a person. */
export const busy = (s: Pick<Session, "state">) => s.state === "running" || s.state === "waiting" || s.state === "starting"

/** How long ago, in a word or two. */
export function ago(at: Date, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - at.getTime()) / 1000))
  if (s < 60) return "now"
  const m = Math.round(s / 60)
  if (m < 60) return `${m}m`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}h`
  const d = Math.round(h / 24)
  if (d < 30) return `${d}d`
  return at.toLocaleDateString()
}
