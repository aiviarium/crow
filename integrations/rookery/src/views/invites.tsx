// Inviting, as flows (sparrow.flow@1): a person's machine to the mesh (Invites.invite, what rookery mesh invite
// makes), with the command to run and live waiting until it joins; and a person to the identity provider
// (Directory.invite), with their groups, then the set-up link and the offer to invite their machine too.

import { Button, Callout, Control, CopyBlock, Field, Flow, Props, State, useSteps } from "@crow/kit"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { Group, Invite, Invited } from "../api"
import { meshJoinCommand } from "../format"
import { describe } from "../rpc"
import type { Ctx } from "./common"

/** How often a flow asks whether an invite was used. */
export const INVITE_POLL_MS = 3_000

function Text(p: {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  help?: string
  error?: string
  required?: boolean
  kind?: "text" | "number"
  placeholder?: string
}) {
  return (
    <Field label={p.label} required={p.required} error={p.error} help={p.help} for={p.id}>
      <Control
        id={p.id}
        spec={{ key: p.id, kind: p.kind ?? "text", title: p.label, required: p.required, placeholder: p.placeholder }}
        value={p.kind === "number" ? (p.value === "" ? undefined : Number(p.value)) : p.value}
        invalid={!!p.error}
        onChange={(v) => p.onChange(v === undefined || v === null ? "" : String(v))}
      />
    </Field>
  )
}

function Switchy(p: { id: string; label: string; help?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Field label={p.label} help={p.help} for={p.id} inline>
      <Control
        id={p.id}
        spec={{ key: p.id, kind: "boolean", title: p.label }}
        value={p.value}
        onChange={(v) => p.onChange(v === true)}
      />
    </Field>
  )
}

type MeshStep = "who" | "join"

/** Inviting a person's machine to the mesh, then waiting until it joins. */
export function MeshInviteFlow(p: { ctx: Ctx; open: boolean; onClose: () => void; onMade?: () => void; name?: string }) {
  const [typed, setWho] = useState<string | undefined>()
  const who = typed ?? p.name ?? ""
  const [hours, setHours] = useState("24")
  const [uses, setUses] = useState("1")
  const [errors, setErrors] = useState<{ hours?: string; uses?: string }>({})
  const [made, setMade] = useState<Invite | undefined>()
  const [joined, setJoined] = useState(0)
  const [expired, setExpired] = useState(false)
  const s = useSteps<MeshStep>({
    steps: () => ["who", "join"],
    label: (x) => (x === "who" ? "Who" : "Join"),
    final: ["join"],
    describe,
  })
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const stop = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = undefined
  }, [])
  useEffect(() => stop, [stop])

  const watch = (inv: Invite) => {
    const end = new Date(inv.expiresAt).getTime()
    const poll = async () => {
      timerRef.current = undefined
      try {
        const open = (await p.ctx.api.mesh.invites()).find((x) => x.id === inv.id)
        const used = open ? inv.uses - open.uses : inv.uses
        setJoined(used)
        if (used >= inv.uses) return
      } catch {
        // Asked again below.
      }
      if (Date.now() < end) timerRef.current = setTimeout(() => void poll(), INVITE_POLL_MS)
      else setExpired(true)
    }
    timerRef.current = setTimeout(() => void poll(), INVITE_POLL_MS)
  }
  const reset = () => {
    stop()
    setWho(undefined)
    setHours("24")
    setUses("1")
    setErrors({})
    setMade(undefined)
    setJoined(0)
    setExpired(false)
    s.reset()
  }
  const close = () => {
    reset()
    p.onClose()
  }
  const make = () =>
    s.run(async () => {
      const h = Number(hours)
      const u = Number(uses)
      const errs: { hours?: string; uses?: string } = {}
      if (!Number.isInteger(h) || h < 1 || h > 24) errs.hours = "1 to 24 hours."
      if (!Number.isInteger(u) || u < 1 || u > 20) errs.uses = "1 to 20 machines."
      setErrors(errs)
      if (Object.keys(errs).length) return
      const inv = await p.ctx.api.mesh.invite({ name: who.trim() || undefined, expiresInMs: h * 3600_000, uses: u })
      setMade(inv)
      p.onMade?.()
      s.go("join")
      watch(inv)
    })
  const all = !!made && joined >= made.uses
  const heading = (() => {
    if (s.is("who")) return "Invite a person's machine"
    if (all) return made!.uses === 1 ? "It joined" : "They all joined"
    return "Run this on the machine"
  })()
  return (
    <Flow
      open={p.open}
      onClose={close}
      title="Invite a machine"
      steps={s.flowSteps()}
      step={s.step()}
      heading={heading}
      onBack={s.onBack()}
      closeLabel={s.closeLabel()}
      size="sm"
      footer={
        s.is("who") ? (
          <Button variant="primary" busy={s.busy()} onClick={() => void make()}>
            Make the invite
          </Button>
        ) : undefined
      }
    >
      {s.error() ? <Callout tone="danger">{s.error()}</Callout> : null}
      {s.is("who") ? (
        <>
          <Text id="mesh-invite-who" label="Who it is for" value={who} onChange={setWho} placeholder="Ada's laptop" />
          <Text
            id="mesh-invite-hours"
            label="Works for (hours)"
            kind="number"
            value={hours}
            onChange={setHours}
            error={errors.hours}
          />
          <Text id="mesh-invite-uses" label="Machines" kind="number" value={uses} onChange={setUses} error={errors.uses} />
        </>
      ) : null}
      {s.is("join") && made ? (
        <>
          {!all ? <CopyBlock text={meshJoinCommand(made)} label="Join command" /> : null}
          <div className="rk-row">
            <State tone={all ? "ok" : "info"}>
              {all ? "joined" : made.uses > 1 ? `${joined} of ${made.uses} joined` : "waiting"}
            </State>
            {expired && !all ? <span className="sp-muted">Expired</span> : null}
          </div>
        </>
      ) : null}
    </Flow>
  )
}

type PersonStep = "who" | "access" | "done"

/** Adding a person at the identity provider: who, their groups, then the link to pass on. */
export function AddPersonFlow(p: {
  ctx: Ctx
  open: boolean
  groups: Group[]
  provider?: string
  onClose: () => void
  /** After the flow is left, when someone was added. */
  onAdded: () => void
}) {
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [errors, setErrors] = useState<{ name?: string; email?: string }>({})
  const [groups, setGroups] = useState<string[]>([])
  const [mail, setMail] = useState(false)
  const [invited, setInvited] = useState<Invited | undefined>()
  const [inviting, setInviting] = useState(false)
  const s = useSteps<PersonStep>({
    steps: () => ["who", "access", "done"],
    label: (x) => ({ who: "Who", access: "Access", done: "Invited" })[x],
    final: ["done"],
    describe,
  })
  const reset = () => {
    setName("")
    setEmail("")
    setErrors({})
    setGroups([])
    setMail(false)
    setInvited(undefined)
    s.reset()
  }
  // The list is read again once the flow is left: the flow is drawn inside it.
  const close = () => {
    const added = !!invited
    reset()
    p.onClose()
    if (added) p.onAdded()
  }
  const checkWho = () => {
    const errs: { name?: string; email?: string } = {}
    if (!name.trim()) errs.name = "Their name."
    if (!/^[^@\s]+@[^@\s]+$/.test(email.trim())) errs.email = "An email address."
    setErrors(errs)
    setName(name.trim())
    setEmail(email.trim())
    return Object.keys(errs).length === 0
  }
  const add = () =>
    s.run(async () => {
      setInvited(await p.ctx.api.users.invite(email, name, groups, mail))
      s.go("done")
    })
  const groupNames = useMemo(
    () => groups.map((id) => p.groups.find((g) => g.id === id)?.name ?? id).join(", "),
    [groups, p.groups],
  )
  const canMesh = p.ctx.api.has("rookery.mesh")

  const footer = (() => {
    if (s.is("who")) {
      return (
        <Button variant="primary" onClick={() => void s.next(checkWho)}>
          Next
        </Button>
      )
    }
    if (s.is("access")) {
      return (
        <Button variant="primary" busy={s.busy()} onClick={() => void add()}>
          Add them
        </Button>
      )
    }
    if (s.is("done") && canMesh) {
      return <Button onClick={() => setInviting(true)}>Invite their machine</Button>
    }
    return undefined
  })()

  return (
    <>
      <Flow
        open={p.open && !inviting}
        onClose={close}
        title="Add a person"
        steps={s.flowSteps()}
        step={s.step()}
        heading={
          s.is("who") ? "Who are they?" : s.is("access") ? "What may they do?" : `${invited?.account.name ?? ""} is invited`
        }
        onBack={s.onBack()}
        closeLabel={s.closeLabel()}
        size="sm"
        footer={footer}
      >
        {s.error() ? <Callout tone="danger">{s.error()}</Callout> : null}
        {s.is("who") ? (
          <>
            <Text id="add-person-name" label="Name" required value={name} onChange={setName} error={errors.name} />
            <Text id="add-person-email" label="Email" required value={email} onChange={setEmail} error={errors.email} />
          </>
        ) : null}
        {s.is("access") ? (
          <>
            {p.groups.length > 0 ? (
              <>
                <div className="sp-section__title">Groups</div>
                {p.groups.map((g) => (
                  <Switchy
                    key={g.id}
                    id={`add-person-group-${g.id}`}
                    label={g.name}
                    help={g.description}
                    value={groups.includes(g.id)}
                    onChange={(on) => setGroups((l) => (on ? [...l, g.id] : l.filter((x) => x !== g.id)))}
                  />
                ))}
              </>
            ) : null}
            <Switchy id="add-person-mail" label="Email the invitation" value={mail} onChange={setMail} />
          </>
        ) : null}
        {s.is("done") ? (
          <>
            {invited?.link ? <CopyBlock text={invited.link} label="Link" /> : null}
            <Props
              items={[
                { label: "Sign-in", value: invited?.account.login ?? email },
                { label: "Groups", value: groupNames || "none" },
              ]}
            />
          </>
        ) : null}
      </Flow>
      {canMesh ? (
        <MeshInviteFlow
          ctx={p.ctx}
          open={p.open && inviting}
          name={`${name}'s machine`}
          onClose={() => {
            setInviting(false)
            close()
          }}
        />
      ) : null}
    </>
  )
}
