// What the agent asks a person, at the end of the chat while the turn waits: an approval as Crow's approval card,
// questions as a short form, a request for text, and a sign-in.

import type { AnswerChoice, AnswerInput, Approval, Questions, Request, Subject } from "@aiviarium/parrot-api"
import { Button, Checkbox, Field, RadioGroup, TextArea, TextField } from "@crow/kit"
import { ApprovalCard } from "@crow/ui"
import { type ReactNode, useId, useState } from "react"

/** Answers the request drawn; it reports failures itself and resolves once the answer is taken or refused. */
export type Answer = (a: Omit<AnswerInput, "session" | "request">) => Promise<unknown>

/** The approval's choices as the card's three buttons: allow once, allow for longer, deny. */
export function approvalButtons(a: Approval): { allow?: AnswerChoice; longer?: AnswerChoice; deny?: AnswerChoice } {
  const allows = a.choices.filter((c) => c.intent === "allow")
  const allow = allows.find((c) => c.scope === "once") ?? allows[0]
  const longer = allows.find((c) => c !== allow && c.scope === "session") ?? allows.find((c) => c !== allow)
  const deny = a.choices.find((c) => c.intent === "deny")
  return { allow, longer, deny }
}

/** What an approval touches, one line each, in mono on the card. */
export function subjectLines(s: Subject): string[] {
  const out: string[] = []
  if (s.command) out.push(s.command)
  out.push(...s.paths)
  if (s.host) out.push(s.host)
  if (!out.length && s.tool) out.push(s.tool)
  return out
}

function ApprovalRequest(p: { body: Approval; answer: Answer }): ReactNode {
  const { body } = p
  const b = approvalButtons(body)
  const [busy, setBusy] = useState(false)
  const choose = (c: AnswerChoice | undefined) => {
    if (!c || busy) return
    setBusy(true)
    void p.answer({ choice: c.id }).finally(() => setBusy(false))
  }
  // Choices the three buttons leave out (a provider may offer more) are buttons of their own under the card.
  const shown = new Set([b.allow, b.longer, b.deny])
  const rest = body.choices.filter((c) => !shown.has(c))
  return (
    <div className="pa-request" data-kind="approval">
      <ApprovalCard
        summary={body.title}
        items={subjectLines(body.subject)}
        allowLabel={b.allow?.label}
        denyLabel={b.deny?.label}
        onAllow={b.allow ? () => choose(b.allow) : undefined}
        onDeny={b.deny ? () => choose(b.deny) : undefined}
        extra={b.longer ? { label: b.longer.label, onClick: () => choose(b.longer) } : undefined}
      />
      {body.detail ? <p className="pa-request__detail">{body.detail}</p> : null}
      {rest.length ? (
        <div className="pa-request__actions">
          {rest.map((c) => (
            <Button key={c.id} size="sm" variant="ghost" disabled={busy} onClick={() => choose(c)}>
              {c.label}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

/** The answer to one question as the form holds it: options picked and an answer of one's own. */
interface Picked {
  options: string[]
  own: string
}

/** The answers to send: the options picked, or the answer of one's own when there is one. */
export function answersOf(q: Questions, picked: Record<string, Picked>) {
  return q.questions.map((x) => {
    const a = picked[x.id] ?? { options: [], own: "" }
    const own = a.own.trim()
    return { question: x.id, values: own ? (x.multiple ? [...a.options, own] : [own]) : a.options }
  })
}

function QuestionsRequest(p: { body: Questions; answer: Answer }): ReactNode {
  const id = useId()
  const [picked, setPicked] = useState<Record<string, Picked>>({})
  const [busy, setBusy] = useState(false)
  const answers = answersOf(p.body, picked)
  const complete = answers.every((a) => a.values.length > 0)
  const set = (q: string, change: Partial<Picked>) =>
    setPicked((was) => ({ ...was, [q]: { ...(was[q] ?? { options: [], own: "" }), ...change } }))
  return (
    <form
      className="pa-request pa-request--box"
      data-kind="question"
      onSubmit={(ev) => {
        ev.preventDefault()
        if (!complete || busy) return
        setBusy(true)
        void p.answer({ answers }).finally(() => setBusy(false))
      }}
    >
      {p.body.questions.map((q, i) => {
        const a = picked[q.id] ?? { options: [], own: "" }
        const fid = `${id}-${i}`
        return (
          <Field key={q.id} label={q.header ? `${q.header}: ${q.text}` : q.text} for={fid}>
            <div className="pa-request__options">
              {q.multiple ? (
                q.options.map((o) => (
                  <Checkbox
                    key={o.label}
                    label={o.description ? `${o.label} (${o.description})` : o.label}
                    checked={a.options.includes(o.label)}
                    onChange={(on) =>
                      set(q.id, { options: on ? [...a.options, o.label] : a.options.filter((x) => x !== o.label) })
                    }
                  />
                ))
              ) : q.options.length ? (
                <RadioGroup
                  id={fid}
                  label={q.text}
                  value={a.own.trim() ? undefined : a.options[0]}
                  onChange={(v) => set(q.id, { options: [v], own: "" })}
                  options={q.options.map((o) => ({ value: o.label, label: o.label, help: o.description }))}
                />
              ) : null}
              {q.free || !q.options.length ? (
                <TextField
                  id={q.options.length ? undefined : fid}
                  label={q.options.length ? "Your own answer" : q.text}
                  placeholder={q.options.length ? "Or your own answer" : "Your answer"}
                  value={a.own}
                  onChange={(v) => set(q.id, { own: v })}
                />
              ) : null}
            </div>
          </Field>
        )
      })}
      <div className="pa-request__actions">
        <Button type="submit" variant="primary" size="sm" disabled={!complete || busy}>
          Answer
        </Button>
      </div>
    </form>
  )
}

function TextRequest(p: { title: ReactNode; detail?: ReactNode; label: string; answer: Answer; kind: string }): ReactNode {
  const id = useId()
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const send = () => {
    if (!text.trim() || busy) return
    setBusy(true)
    void p.answer({ text: text.trim() }).finally(() => setBusy(false))
  }
  return (
    <form
      className="pa-request pa-request--box"
      data-kind={p.kind}
      onSubmit={(ev) => {
        ev.preventDefault()
        send()
      }}
    >
      <span className="pa-request__title">{p.title}</span>
      {p.detail}
      <Field label={p.label} for={id}>
        <TextArea id={id} value={text} onChange={setText} rows={2} autoResize onSubmit={send} />
      </Field>
      <div className="pa-request__actions">
        <Button type="submit" variant="primary" size="sm" disabled={!text.trim() || busy}>
          Send
        </Button>
      </div>
    </form>
  )
}

/** One open request, drawn by what it asks. */
export function RequestView(p: { request: Request; answer: Answer }): ReactNode {
  const b = p.request.body
  switch (b.variant) {
    case "approval":
      return <ApprovalRequest body={b.value} answer={p.answer} />
    case "question":
      return <QuestionsRequest body={b.value} answer={p.answer} />
    case "input":
      return <TextRequest kind="input" title={b.value.prompt} label="Your answer" answer={p.answer} />
    case "auth":
      return (
        <TextRequest
          kind="auth"
          title="The agent asks you to sign in"
          detail={
            <span className="pa-request__detail">
              {b.value.text}
              {b.value.url && /^https?:\/\//i.test(b.value.url) ? (
                <>
                  {" "}
                  <a href={b.value.url} target="_blank" rel="noreferrer noopener">
                    Open the sign-in page
                  </a>
                </>
              ) : null}
              {b.value.code ? (
                <>
                  {" "}
                  Code: <code className="pa-md__code">{b.value.code}</code>
                </>
              ) : null}
            </span>
          }
          label="What the sign-in page shows, if it asks you to paste it back"
          answer={p.answer}
        />
      )
    default:
      // A kind a newer service asks: its free-text answer only.
      return (
        <TextRequest kind="other" title="The agent asks something this app does not know" label="Your answer" answer={p.answer} />
      )
  }
}

/** The open requests of a session, oldest first. */
export function Requests(p: {
  requests: Request[]
  answer: (request: string, a: Omit<AnswerInput, "session" | "request">) => Promise<unknown>
}): ReactNode {
  if (!p.requests.length) return null
  const sorted = [...p.requests].sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt))
  return (
    <div className="pa-requests">
      {sorted.map((r) => (
        <RequestView key={r.id} request={r} answer={(a) => p.answer(r.id, a)} />
      ))}
    </div>
  )
}
