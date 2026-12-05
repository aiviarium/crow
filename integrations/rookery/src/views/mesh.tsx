// The mesh: its certificate authority, the machines that hold certificates, invites for people's machines, and
// revocation. The mesh itself is a page; its members and its invites are collections of their own.

import type { CertificateInfo, InviteInfo } from "@crow/console/api"
import {
  type Ctx,
  createAction,
  Loading,
  Missing,
  Page,
  peopleOf,
  Section,
  useNotifyCollection,
  usePeople,
} from "@crow/console/common"
import { ago, shortHex, when } from "@crow/console/format"
import { MeshInviteFlow } from "@crow/console/invites"
import { load, useLoad } from "@crow/console/load"
import type { Column, Filter, Item } from "@crow/kit"
import { Badge, cell, Stat, Table, useCell, useVersion } from "@crow/kit"
import { useEffect } from "react"

const field = (it: Item, key: string) => String(it.fields?.[key] ?? "")

/** The mesh as a whole: its network, how many machines are on it, and its certificate authorities. */
export function meshPlace(ctx: Ctx) {
  function MeshInner() {
    const status = useLoad(() => ctx.api.mesh.status(), [])
    const certs = useLoad(async () => (await ctx.api.mesh.certificates()).certificates, [])
    const current = (certs.value() ?? []).filter((c) => !c.revoked)
    return (
      <Page label="Network">
        <Loading data={status} what="the mesh">
          {(s) => (
            <>
              <div className="sp-stats">
                <Stat label="Network" value={s.network} />
                <Stat label="Members" value={certs.value() ? String(current.length) : "…"} />
                <Stat label="Blocked until they expire" value={String(s.revoked)} />
              </div>
              <Section title="Certificate authorities">
                <Table
                  rows={s.cas}
                  rowKey={(c) => shortHex(c.fingerprint, 16)}
                  columns={[
                    { key: "name", title: "CA" },
                    {
                      key: "role",
                      title: "Role",
                      render: (c) => <Badge tone={c.role === "online" ? "info" : "neutral"}>{c.role}</Badge>,
                    },
                    { key: "signing", title: "Signs", value: (c) => (c.signing ? "yes" : "no") },
                    { key: "notAfter", title: "Expires", value: (c) => when(c.notAfter) },
                    { key: "fingerprint", title: "Fingerprint", value: (c) => shortHex(c.fingerprint) },
                  ]}
                />
              </Section>
            </>
          )}
        </Loading>
      </Page>
    )
  }
  return function Mesh() {
    if (!ctx.api.has("rookery.mesh")) return <Missing api={ctx.api} facet="rookery.mesh" what="The mesh" />
    return <MeshInner />
  }
}

/** The machines that hold a certificate, as a navigation collection; the revoked ones behind a toggle. */
export function meshMembersPlace(ctx: Ctx) {
  const has = () => ctx.api.has("rookery.mesh")
  const certs = load(async () => (has() ? (await ctx.api.mesh.certificates()).certificates : []))
  const act = createAction(ctx)
  const key = (c: CertificateInfo) => shortHex(c.fingerprint, 32)
  const revoke = async (c: CertificateInfo) => {
    const reason = await ctx.ui.prompt<string>({
      title: `Revoke ${c.address}?`,
      body: "The machine drops off the mesh at once, until it is enrolled again.",
      field: { key: "reason", kind: "text", title: "Why (for the record)" },
      confirm: "Revoke",
    })
    if (reason === undefined) return
    await act.run(
      "Revoking",
      async () => {
        await ctx.api.mesh.revoke({ variant: "certificate", value: c.fingerprint }, reason)
        await certs.reload()
      },
      "Revoked",
    )
  }
  const items = (): Item[] => {
    const people = peopleOf(ctx)
    const who = (c: CertificateInfo) => (c.principal ? people(c.principal) : c.host ? `host ${c.host}` : "")
    return (certs.value() ?? []).map((c) => ({
      id: key(c),
      label: c.address,
      icon: "nodes",
      meta: who(c),
      ...(c.groups.length ? { description: c.groups.join(", ") } : {}),
      facts: [
        ...(c.groups.length ? [{ label: "Groups", value: c.groups.join(", ") }] : []),
        ...(c.notAfter ? [{ label: "Expires", value: c.notAfter.toLocaleDateString() }] : []),
      ],
      ...(c.revoked ? { status: { tone: "warn" as const, label: "revoked" } } : {}),
      menu: c.revoked ? [] : [{ label: "Revoke", danger: true, run: () => void revoke(c) }],
      fields: {
        who: who(c),
        groups: c.groups.join(", "),
        expires: c.notAfter?.getTime() ?? 0,
        expiresAt: when(c.notAfter),
        revoked: c.revoked,
      },
    }))
  }
  const columns: Column<Item>[] = [
    { key: "address", title: "Address", value: (it) => it.label },
    { key: "who", title: "Whose", value: (it) => field(it, "who") },
    { key: "groups", title: "Groups", value: (it) => field(it, "groups") },
    {
      key: "expires",
      title: "Expires",
      sortValue: (it) => it.fields?.expires,
      render: (it) =>
        it.fields?.revoked ? (
          <span>
            {field(it, "expiresAt")} <Badge tone="warn">revoked</Badge>
          </span>
        ) : (
          field(it, "expiresAt")
        ),
    },
  ]
  const filters: Filter[] = [{ kind: "toggle", id: "revoked", label: "Revoked", reveals: (it) => !!it.fields?.revoked }]
  const error = () => {
    const e = certs.error()
    return e ? { title: "Could not load the certificates", detail: e, retry: () => void certs.reload() } : undefined
  }
  function Layer() {
    const ver = useVersion(certs)
    const people = usePeople(ctx)
    useEffect(() => {
      void certs.reload()
    }, [])
    const names = (certs.value() ?? []).map((c) => (c.principal ? people(c.principal) : "")).join()
    useNotifyCollection(ctx, Layer, [ver, names])
    return null
  }
  return { has, items, columns, filters, layer: Layer, loading: certs.loading, error }
}

/** The open invites for people's machines, as a navigation collection, and making one. */
export function meshInvitesPlace(ctx: Ctx) {
  const has = () => ctx.api.has("rookery.mesh")
  const invites = load(async () => (has() ? ctx.api.mesh.invites() : ([] as InviteInfo[])))
  const act = createAction(ctx)
  const inviting = cell(false)
  const withdraw = async (i: InviteInfo) => {
    const ok = await ctx.ui.confirm({ title: `Withdraw the invite for ${i.label}?`, confirm: "Withdraw", danger: true })
    if (ok)
      await act.run("Withdrawing", async () => {
        await ctx.api.mesh.revokeInvite(i.id)
        await invites.reload()
      })
  }
  const items = (): Item[] => {
    const people = peopleOf(ctx)
    return (invites.value() ?? []).map((i) => ({
      id: i.id,
      label: i.label,
      icon: "key",
      meta: [i.kind, `${i.uses} left`].join(" · "),
      menu: [{ label: "Withdraw", danger: true, run: () => void withdraw(i) }],
      fields: {
        kind: i.kind,
        uses: i.uses,
        expires: i.expiresAt?.getTime() ?? 0,
        expiresAt: when(i.expiresAt),
        by: `${people(i.createdBy)}, ${ago(i.createdAt)}`,
      },
    }))
  }
  const columns: Column<Item>[] = [
    { key: "label", title: "For", value: (it) => it.label },
    { key: "kind", title: "Kind", value: (it) => field(it, "kind") },
    { key: "uses", title: "Uses left", align: "end", value: (it) => field(it, "uses"), sortValue: (it) => it.fields?.uses },
    { key: "expires", title: "Expires", value: (it) => field(it, "expiresAt"), sortValue: (it) => it.fields?.expires },
    { key: "by", title: "Made by", value: (it) => field(it, "by") },
  ]
  const filters: Filter[] = [{ kind: "facet", id: "kind", label: "Kind", field: "kind" }]
  const error = () => {
    const e = invites.error()
    return e ? { title: "Could not load the invites", detail: e, retry: () => void invites.reload() } : undefined
  }
  const actions = () => (has() ? [{ label: "Invite a machine", icon: "plus", primary: true, run: () => inviting.set(true) }] : [])
  function Layer() {
    const ver = useVersion(invites)
    const open = useCell(inviting)
    const people = usePeople(ctx)
    useEffect(() => {
      void invites.reload()
    }, [])
    useNotifyCollection(ctx, Layer, [ver, (invites.value() ?? []).map((i) => people(i.createdBy)).join()])
    return <MeshInviteFlow ctx={ctx} open={open} onClose={() => inviting.set(false)} onMade={() => void invites.reload()} />
  }
  return { has, items, columns, filters, actions, layer: Layer, loading: invites.loading, error }
}
