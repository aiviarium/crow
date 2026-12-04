// A session's terminal, next to its chat: the host terminal that carries the session's label, joined live. A session
// whose agent Parrot drives in a terminal has one from the start; for any other the pane offers a shell in the folder
// the session works in, which the label ties to it from then on.

import type { Session } from "@aiviarium/parrot-api"
import { Button, Empty, Terminal as KitTerminal, State } from "@crow/kit"
import { type ReactNode, useCallback, useEffect, useState } from "react"
import { RETRY_MS } from "../follow"
import type { HostTerminal, HostTerminals, Joined } from "../host"
import { describe } from "../hub"
import { folderName, TERMINAL_LABEL } from "../names"

/** The terminal a session shows: its labelled ones that still run, the newest started last. */
export function terminalOf(list: readonly HostTerminal[], session: string): HostTerminal | undefined {
  return list.filter((t) => t.labels[TERMINAL_LABEL] === session && t.running).at(-1)
}

/** What a terminal's agent is doing, as a word. */
const agentWord = (t: HostTerminal) => (t.agent ? ` · ${t.agent}` : "")

type Read = { phase: "loading" } | { phase: "ready"; terminal: HostTerminal | undefined } | { phase: "failed"; error: string }

/**
 * The pane: finds the session's terminal, joins it, and joins it again a while after it dropped while it still runs.
 * `reread` is a counter the view bumps to look again, such as after opening a terminal.
 */
export function TerminalPane(p: { terminals: HostTerminals; session: Session; machine: string }): ReactNode {
  const { terminals, session } = p
  const [read, setRead] = useState<Read>({ phase: "loading" })
  const [again, setAgain] = useState(0)
  const [opening, setOpening] = useState(false)
  const [problem, setProblem] = useState<string>()

  // `again` only asks to look again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a counter that restarts the read
  useEffect(() => {
    let stopped = false
    terminals.list().then(
      (list) => !stopped && setRead({ phase: "ready", terminal: terminalOf(list, session.id) }),
      (e) => !stopped && setRead({ phase: "failed", error: describe(e) }),
    )
    return () => {
      stopped = true
    }
  }, [terminals, session.id, again])

  const open = useCallback(async () => {
    setOpening(true)
    setProblem(undefined)
    try {
      const t = await terminals.open({
        cwd: session.workspace.path,
        title: `${folderName(session.workspace.path)}`,
        labels: { [TERMINAL_LABEL]: session.id },
      })
      setRead({ phase: "ready", terminal: t })
    } catch (e) {
      setProblem(describe(e))
    } finally {
      setOpening(false)
    }
  }, [terminals, session.id, session.workspace.path])

  if (read.phase === "loading") return <div className="pa-term" data-state="loading" />
  if (read.phase === "failed")
    return (
      <div className="pa-term" data-state="failed">
        <Empty
          title="The terminals could not be listed"
          icon="terminal"
          actions={<Button onClick={() => setAgain((n) => n + 1)}>Try again</Button>}
        >
          {read.error}
        </Empty>
      </div>
    )
  if (!read.terminal)
    return (
      <div className="pa-term" data-state="none">
        <Empty
          title="No terminal for this session"
          icon="terminal"
          actions={
            <Button onClick={() => void open()} disabled={opening}>
              {opening ? "Opening…" : `Open a terminal in ${folderName(session.workspace.path)}`}
            </Button>
          }
        >
          {problem}
        </Empty>
      </div>
    )
  return (
    <Joining
      key={read.terminal.id}
      terminals={terminals}
      terminal={read.terminal}
      machine={p.machine}
      onEnded={() => setAgain((n) => n + 1)}
    />
  )
}

/** One terminal, joined: the kit's Terminal on the host's stream, and a way to the next one when it ended. */
function Joining(p: { terminals: HostTerminals; terminal: HostTerminal; machine: string; onEnded: () => void }): ReactNode {
  const { terminals, terminal } = p
  const [joined, setJoined] = useState<{ j: Joined; n: number }>()
  const [ended, setEnded] = useState(false)

  useEffect(() => {
    let stopped = false
    let current: Joined | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let n = 0
    const join = () => {
      if (stopped) return
      const j = terminals.join(terminal.id)
      current = j
      j.stream.onClose?.(() => {
        if (stopped || current !== j) return
        // The program may still run (the connection dropped): look again, and join again if it does.
        void terminals.list().then(
          (list) => {
            if (stopped) return
            if (list.some((t) => t.id === terminal.id && t.running)) timer = setTimeout(join, RETRY_MS)
            else setEnded(true)
          },
          () => {
            if (!stopped) timer = setTimeout(join, RETRY_MS)
          },
        )
      })
      setJoined({ j, n: ++n })
    }
    join()
    return () => {
      stopped = true
      clearTimeout(timer)
      current?.leave()
    }
  }, [terminals, terminal.id])

  return (
    <div className="pa-term" data-state={ended ? "ended" : "live"} data-terminal={terminal.id}>
      <div className="pa-term__head">
        <span className="pa-term__title">
          {terminal.title}
          {agentWord(terminal)}
        </span>
        {ended ? <State tone="neutral">Ended</State> : null}
        {ended ? (
          <Button size="sm" onClick={p.onEnded}>
            Find another
          </Button>
        ) : null}
      </div>
      <div className="pa-term__body">
        {joined ? (
          <KitTerminal
            key={joined.n}
            label={`Terminal of ${terminal.title} on ${p.machine}`}
            stream={joined.j.stream}
            autoFocus
          />
        ) : null}
      </div>
    </div>
  )
}
