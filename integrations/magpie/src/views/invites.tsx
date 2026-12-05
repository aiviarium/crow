// Adding a person as a flow: the identity provider's account, their record in Magpie and their groups.

import type { Group, Invited, User } from "@crow/console/api"
import { MeshInviteFlow, Switchy, Text } from "@crow/console/invites"
import { describe } from "@crow/console/rpc"
import { Button, Callout, CopyBlock, Flow, Props, useSteps } from "@crow/kit"
import { useMemo, useState } from "react"
import type { Ctx } from "../ctx"

/** The issuer ID of a person's principal, user:<subject>@<issuer ID>; none for another principal. */
export function issuerOf(principal: string): string | undefined {
  const m = /^user:[^@]+@([^@]+)$/.exec(principal)
  return m?.[1]
}

/** A person's principal from their subject at an issuer, its bytes outside A-Z, a-z, 0-9, . _ - as %XX (Sparrow's). */
export function personPrincipal(issuer: string, subject: string): string {
  const enc = Array.from(new TextEncoder().encode(subject), (b) => {
    const c = String.fromCharCode(b)
    return /[A-Za-z0-9._-]/.test(c) ? c : `%${b.toString(16).toUpperCase().padStart(2, "0")}`
  }).join("")
  return `user:${enc}@${issuer}`
}

/** The identity provider's issuer ID, from the principal of someone who signed in through it. */
export function issuerAmong(people: readonly Pick<User, "principal">[]): string | undefined {
  for (const u of people) {
    const i = issuerOf(u.principal)
    if (i) return i
  }
  return undefined
}

type PersonStep = "who" | "access" | "done"

/**
 * Adding a person: who, their groups, then the link to pass on. The identity provider makes the account; Magpie then
 * records the person under the principal they will sign in with, so the groups take them before they first sign in.
 */
export function AddPersonFlow(p: {
  ctx: Ctx
  open: boolean
  groups: readonly Group[]
  /** The people Magpie has, whose principals name the identity provider's issuer. */
  people: readonly User[]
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
      const api = p.ctx.api
      // The account first, so a person whose groups fail can still sign in; the groups need their record.
      const inv = invited ?? (await api.accounts.invite(email, name, mail))
      setInvited(inv)
      if (groups.length) {
        const me = await api.users.me().then(
          (m) => [m.user],
          () => [],
        )
        const issuer = issuerAmong([...me, ...p.people])
        if (!issuer) throw new Error("No one here has signed in through the identity provider, so its issuer is not known")
        const user = await api.users.ensure({
          principal: personPrincipal(issuer, inv.account.subject),
          name: inv.account.name || undefined,
          email: inv.account.email || undefined,
        })
        for (const g of groups) await api.users.addMember(g, user.id)
      }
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
