// A session's terminal, next to its chat: the host terminal that carries the session's label, joined live. A session
// whose agent Parrot drives in a terminal has one from the start; for any other the pane offers a shell in the folder
// the session works in, which the label ties to it from then on.

import type { Session } from "@aiviarium/parrot-api"
import { Button, Empty, Terminal as KitTerminal, Loading, State, useLoad } from "@crow/kit"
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

/**
 * The pane: finds the session's terminal, joins it, and joins it again a while after it dropped while it still runs.
 * `reread` is a counter the view bumps to look again, such as after opening a terminal.
 */
export function TerminalPane(p: { terminals: HostTerminals; session: Session; machine: string }): ReactNode {
  const { terminals, session } = p
  // Read again when the terminal ended (a prompt may have opened another) and after opening one.
  const found = useLoad(async () => terminalOf(await terminals.list(), session.id), [terminals, session.id], undefined, {
    describe,
  })
  const [opening, setOpening] = useState(false)
  const [problem, setProblem] = useState<string>()

  const open = useCallback(async () => {
    setOpening(true)
    setProblem(undefined)
    try {
      found.set(
        await terminals.open({
          cwd: session.workspace.path,
          title: `${folderName(session.workspace.path)}`,
          labels: { [TERMINAL_LABEL]: session.id },
        }),
      )
    } catch (e) {
      setProblem(describe(e))
    } finally {
      setOpening(false)
    }
  }, [found, terminals, session.id, session.workspace.path])

  const joined = !found.loading() && found.error() === undefined && !!found.value()
  const body = (
    <Loading
      data={found}
      what="the terminals"
      isEmpty={(t) => !t}
      empty={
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
      }
    >
      {(t) =>
        t ? (
          <Joining key={t.id} terminals={terminals} terminal={t} machine={p.machine} onEnded={() => void found.reload()} />
        ) : null
      }
    </Loading>
  )
  // A joined terminal is its own pane; everything else sits centred in one.
  if (joined) return body
  return (
    <div className="pa-term" data-state={found.loading() ? "loading" : found.error() !== undefined ? "failed" : "none"}>
      {body}
    </div>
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
