// What the console's flows (sparrow.flow@1, stepped with the kit's useSteps) share: following a job to its end,
// waiting for a host to come online, and the progress step that shows both.

import { Callout, LogViewer, State } from "@crow/kit"
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import type { HostInfo, Job, JobEvent, LogItem } from "../api"
import { jobDone, jobTone } from "../format"
import type { Ctx } from "./common"

/** How long a flow waits for a host to come online once it should. */
export const ONLINE_WAIT_MS = 120_000
/** How often it asks. */
export const ONLINE_POLL_MS = 2_000

/** A job as a flow follows it: its state and the last of its log. */
export interface Followed {
  job?: Job
  log: LogItem[]
}

/**
 * Follows a job: its state and log from Jobs.watch, then Jobs.get when the watch ends early or is not offered.
 * The result is reactive; stop ends it, and it ends by itself with the component.
 */
export function useFollowJob(ctx: Ctx) {
  const [state, setState] = useState<Followed | undefined>()
  const stopRef = useRef<() => void>(() => {})

  const start = useCallback(
    (id: string, onEnd?: (j: Job) => void) => {
      stopRef.current()
      setState({ log: [] })
      const call = ctx.api.jobs.watch(id)
      let stopped = false
      stopRef.current = () => {
        stopped = true
        call.cancel()
      }
      const update = (f: (x: Followed) => Followed) => {
        setState((cur) => (!stopped && cur ? f(cur) : cur))
      }
      let last: Job | undefined
      const ended = (j: Job) => {
        if (!stopped && jobDone(j.state)) onEnd?.(j)
      }
      void (async () => {
        try {
          for await (const ev of call as AsyncIterable<JobEvent>) {
            if (stopped) return
            if (ev.variant === "state") {
              last = ev.value
              update((x) => ({ ...x, job: ev.value }))
              ended(ev.value)
            } else if (ev.variant === "log") update((x) => ({ ...x, log: [...x.log, ev.value].slice(-200) }))
          }
        } catch {
          // The watch ended or is not offered: the job is read below instead.
        }
        if (stopped || (last && jobDone(last.state))) return
        try {
          const j = await ctx.api.jobs.get(id)
          update((x) => ({ ...x, job: j }))
          ended(j)
        } catch {
          // What was shown stays.
        }
      })()
    },
    [ctx],
  )

  const stop = useCallback(() => {
    stopRef.current()
    stopRef.current = () => {}
    setState(undefined)
  }, [])

  useEffect(() => () => stopRef.current(), [])

  return {
    state: () => state,
    start,
    stop,
  }
}

/** Waits for a host to come online, asking every ONLINE_POLL_MS for ONLINE_WAIT_MS at most. */
export function useWaitOnline(ctx: Ctx) {
  const [host, setHost] = useState<HostInfo | undefined>()
  const [gaveUp, setGaveUp] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const stoppedRef = useRef(true)

  const clear = useCallback(() => {
    stoppedRef.current = true
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = undefined
  }, [])

  const start = useCallback(
    (id: string, onOnline?: (h: HostInfo) => void, waitMs = ONLINE_WAIT_MS) => {
      clear()
      stoppedRef.current = false
      setGaveUp(false)
      const end = Date.now() + waitMs
      const poll = async () => {
        if (stoppedRef.current) return
        try {
          const h = await ctx.api.hosts.get(id)
          if (stoppedRef.current) return
          setHost(h)
          if (h.state === "online") {
            stoppedRef.current = true
            onOnline?.(h)
            return
          }
        } catch {
          // Asked again below.
        }
        if (stoppedRef.current) return
        if (Date.now() < end) timerRef.current = setTimeout(() => void poll(), ONLINE_POLL_MS)
        else setGaveUp(true)
      }
      void poll()
    },
    [ctx, clear],
  )

  const stop = useCallback(() => {
    clear()
    setHost(undefined)
    setGaveUp(false)
  }, [clear])

  useEffect(() => clear, [clear])

  return {
    host: () => host,
    gaveUp: () => gaveUp,
    start,
    stop,
  }
}

/** A followed job: its state, its failure and its log. */
export function JobProgress(p: { job?: Followed; extra?: ReactNode; waiting?: string }) {
  const failure = p.job?.job?.failure?.message
  // The failure is shown once: lines of the log that only repeat it are left out.
  const lines = (p.job?.log ?? []).map((l) => l.text).filter((t) => !failure || !t.endsWith(failure))
  return (
    <>
      <div className="rk-row">
        <State tone={p.job?.job ? jobTone(p.job.job.state) : "info"}>{p.job?.job?.state ?? "queued"}</State>
        {p.extra}
      </div>
      {failure ? <Callout tone="danger">{failure}</Callout> : null}
      {lines.length > 0 || !failure ? (
        <LogViewer
          label="Job log"
          title="Log"
          entries={lines.map((text, id) => ({ id, text }))}
          wrap
          empty={p.waiting ?? "Waiting for the job…"}
        />
      ) : null}
    </>
  )
}

/** A choice in a flow's step: a title and a line, pressed when chosen. */
export function Choice(p: { title: ReactNode; text?: ReactNode; pressed?: boolean; disabled?: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      className="sp-flow__choice"
      aria-pressed={p.pressed ? "true" : "false"}
      disabled={p.disabled}
      onClick={() => p.onPick()}
    >
      <span className="sp-flow__choice-title">{p.title}</span>
      {p.text ? <span className="sp-flow__choice-text">{p.text}</span> : null}
    </button>
  )
}
