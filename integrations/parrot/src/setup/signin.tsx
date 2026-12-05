// Signing an agent CLI in on a host, through Parrot's service: the steps the CLI needs a person for, one at a time. A
// page to open, a code to enter there or to paste back, or an API key to give; the sign-in ends with the agent's new
// status. Nothing the person pastes or types is kept, shown again or logged, and it goes to the service in the answer
// alone. A key is taken in a password input.

import { copyText } from "@crow/console/clipboard"
import { type Ctx, useAction, usePeople } from "@crow/console/common"
import { asRpcError, Code, describe } from "@crow/console/rpc"
import { Button, Callout, Control, Dialog, Field, Icon } from "@crow/kit"
import { Choice } from "@crow/rookery/console"
import { useEffect, useRef, useState } from "react"

/** A step of a sign-in, as Parrot sends it. */
export interface SignInStep {
  id: string
  auth: { text: string; url?: string; code?: string }
  expectsCode: boolean
  /** What the person gives is a secret, such as an API key. */
  secret?: boolean
}

/** What a sign-in tells: a step for a person, or its end with the agent as it is now. */
export type SignInEvent =
  | { variant: "step"; value: SignInStep }
  | { variant: "finished"; value: { id: string; label: string; status: unknown; detail?: string } }
  | { variant: string; value?: unknown }

/** The link of a step's page: only a web address, so a service can't make it run anything. */
export function safeUrl(url: string | undefined): string | undefined {
  if (!url) return undefined
  try {
    const u = new URL(url)
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : undefined
  } catch {
    return undefined
  }
}

/** What a sign-in is doing, as the dialog draws it. */
export interface SignInState {
  /** The steps so far: an earlier one stays on the screen (its page, its code) while the next asks for the paste. */
  steps: SignInStep[]
  /** The step a person has to do, until the service goes on or ends. */
  step?: SignInStep
  /** The agent's status once the sign-in ended well or not. */
  finished?: { status: string; detail?: string }
  error?: string
  /** The status of that error, as `Code` names it. */
  errorCode?: number
  /** A pasted code is on its way to the service. */
  answering: boolean
}

/** The state after one more event. A variant it doesn't know changes nothing. */
export function signInReduce(s: SignInState, ev: SignInEvent): SignInState {
  if (ev.variant === "step") {
    const step = ev.value as SignInStep
    return { ...s, steps: [...s.steps.filter((x) => x.id !== step.id), step], step, answering: false }
  }
  if (ev.variant === "finished") {
    const p = ev.value as { status: unknown; detail?: string }
    return {
      ...s,
      step: undefined,
      answering: false,
      finished: { status: typeof p.status === "string" ? p.status : "error", detail: p.detail },
    }
  }
  return s
}

function Step(p: {
  ctx: Ctx
  step: SignInStep
  before: SignInStep[]
  active: boolean
  answering: boolean
  onAnswer: (code: string) => void
}) {
  const [code, setCode] = useState("")
  const secret = p.step.secret === true
  // What an earlier step showed stays where it was: the same page or code is not drawn twice.
  const url = p.before.some((b) => b.auth.url === p.step.auth.url) ? undefined : safeUrl(p.step.auth.url)
  const shown = p.before.some((b) => b.auth.code === p.step.auth.code) ? undefined : p.step.auth.code
  const copy = async () => {
    p.ctx.ui.toast((await copyText(shown ?? "")) ? { title: "Copied", tone: "ok" } : { title: "Could not copy", tone: "danger" })
  }
  return (
    <div className="sp-stack">
      <p>{p.step.auth.text}</p>
      {url ? (
        <p>
          <a href={url} target="_blank" rel="noreferrer noopener">
            Open the sign-in page <Icon name="external-link" size="sm" />
          </a>
        </p>
      ) : null}
      {shown ? (
        <Field label="Code to enter there" for="signin-code-shown">
          <span className="pa-inline">
            <code id="signin-code-shown" className="sp-mono">
              {shown}
            </code>
            <Button size="sm" icon="copy" onClick={() => void copy()}>
              Copy
            </Button>
          </span>
        </Field>
      ) : null}
      {p.active && p.step.expectsCode ? (
        <form
          className="sp-stack"
          onSubmit={(e) => {
            e.preventDefault()
            const v = code.trim()
            if (!v) return
            setCode("")
            p.onAnswer(v)
          }}
        >
          <Field label={secret ? "API key" : "Code the page shows"} for="signin-code">
            <Control
              id="signin-code"
              spec={
                secret
                  ? { key: "code", kind: "secret", required: true, placeholder: "Paste the key" }
                  : { key: "code", kind: "text", mono: true, required: true }
              }
              value={code}
              onChange={(v) => setCode(String(v ?? ""))}
            />
          </Field>
          <Button type="submit" variant="primary" busy={p.answering} disabled={!code.trim()}>
            Continue
          </Button>
        </form>
      ) : null}
    </div>
  )
}

/**
 * The sign-in of one agent, started when it opens and cancelled when it closes: the steps, then the end. onDone is
 * called when the service ended it with the agent's new status.
 */
export function SignInDialog(p: {
  ctx: Ctx
  facet: string
  provider: string
  label: string
  /** The ways the agent signs in, when it has several: the person picks one before the first step. */
  methods?: { id: string; label: string; help?: string }[]
  /**
   * Who signed in to the account the agent runs on now. The dialog is only offered to managers, so when the service
   * refuses to sign in over that person it offers to do so anyway.
   */
  owner?: string
  onDone: () => void
  onClose: () => void
}) {
  const [state, setState] = useState<SignInState>({ steps: [], answering: false })
  const choices = p.methods ?? []
  // Without a choice to make, the sign-in starts at once.
  const [method, setMethod] = useState<string | undefined>(choices.length ? undefined : "")
  const started = method !== undefined
  // A sign-in that replaces the account of another person, which a manager chose after the service refused.
  const [replace, setReplace] = useState(false)
  const person = usePeople(p.ctx)
  const act = useAction(p.ctx)
  const callRef = useRef<{ cancel(): void } | undefined>(undefined)
  const onDone = useRef(p.onDone)
  onDone.current = p.onDone

  // biome-ignore lint/correctness/useExhaustiveDependencies: one sign-in for the dialog's life
  useEffect(() => {
    if (!started) return
    let live = true
    const call = p.ctx.api.rpc.open(p.facet, "Providers.signIn", {
      provider: p.provider,
      ...(method ? { method } : {}),
      ...(replace ? { replace: true } : {}),
    })
    callRef.current = call
    void (async () => {
      try {
        for await (const ev of call as AsyncIterable<SignInEvent>) {
          if (!live) return
          setState((s) => signInReduce(s, ev))
          if (ev.variant === "finished") onDone.current()
        }
        if (live)
          setState((s) =>
            s.finished || s.error ? s : { ...s, steps: [], step: undefined, error: "The sign-in ended before it finished." },
          )
      } catch (e) {
        if (live) setState((s) => ({ ...s, steps: [], step: undefined, error: describe(e), errorCode: asRpcError(e).code }))
      }
    })()
    return () => {
      live = false
      call.cancel()
    }
  }, [started, replace])

  const answer = (code: string) =>
    act.run("Sending the code", async () => {
      setState((s) => ({ ...s, answering: true }))
      try {
        const step = state.step
        if (step) await p.ctx.api.rpc.call(p.facet, "Providers.answerSignIn", { provider: p.provider, step: step.id, code })
      } catch (e) {
        setState((s) => ({ ...s, answering: false }))
        throw e
      }
    })

  const done = state.finished
  const ready = done?.status === "ready"
  return (
    <Dialog
      open
      size="sm"
      title={ready ? `Signed in to ${p.label}` : `Sign in to ${p.label}`}
      onClose={p.onClose}
      footer={
        <Button variant={done ? "primary" : undefined} onClick={p.onClose}>
          {done || state.error ? "Close" : "Cancel"}
        </Button>
      }
    >
      {state.error ? (
        <Callout
          tone="danger"
          title="The sign-in failed"
          actions={
            // The service says why, naming the person whose account it is; a manager may sign in over it.
            state.errorCode === Code.failedPrecondition && p.owner && !replace ? (
              <Button
                size="sm"
                title={`Replaces the account of ${person(p.owner)} on this machine`}
                onClick={() => {
                  setState({ steps: [], answering: false })
                  setReplace(true)
                }}
              >
                Sign in anyway
              </Button>
            ) : undefined
          }
        >
          {state.error}
        </Callout>
      ) : done ? (
        ready ? (
          <Callout tone="ok">{p.label} is ready.</Callout>
        ) : (
          <Callout tone="warn" title={`${p.label} is not ready`}>
            {done.detail ?? done.status}
          </Callout>
        )
      ) : !started ? (
        <div className="sp-stack" role="group" aria-label="How to sign in">
          {choices.map((m) => (
            <Choice key={m.id} title={m.label} text={m.help} onPick={() => setMethod(m.id)} />
          ))}
        </div>
      ) : state.step ? (
        <div className="sp-stack">
          {state.steps.map((step, i) => (
            <Step
              key={step.id}
              ctx={p.ctx}
              step={step}
              before={state.steps.slice(0, i)}
              active={step === state.step}
              answering={state.answering}
              onAnswer={(c) => void answer(c)}
            />
          ))}
        </div>
      ) : (
        <div className="sp-muted" role="status">
          Starting the sign-in…
        </div>
      )}
    </Dialog>
  )
}
