// The mesh: its certificate authority, the machines that hold certificates, invites for people's machines, and
// revocation.

import { Badge, Button, Empty, Stat, Table } from "@crow/kit"
import { useState } from "react"
import type { CertificateInfo, InviteInfo } from "../api"
import { ago, shortHex, when } from "../format"
import { useLoad } from "../load"
import { type Ctx, Loading, Missing, Page, Section, useAction, usePeople } from "./common"
import { MeshInviteFlow } from "./invites"

export function meshPlace(ctx: Ctx) {
  function MeshInner() {
    const status = useLoad(() => ctx.api.mesh.status(), [])
    const certs = useLoad(async () => (await ctx.api.mesh.certificates()).certificates, [])
    const invites = useLoad(() => ctx.api.mesh.invites(), [])
    const act = useAction(ctx)
    const people = usePeople(ctx)
    const [inviting, setInviting] = useState(false)
    const [showRevoked, setShowRevoked] = useState(false)
    const allCerts = certs.value() ?? []
    const current = allCerts.filter((c) => !c.revoked)
    const revoked = allCerts.filter((c) => c.revoked)
    const who = (c: CertificateInfo) => (c.principal ? people(c.principal) : c.host ? `host ${c.host}` : "")
    const revokeCert = async (c: CertificateInfo) => {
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
          await status.reload()
        },
        "Revoked",
      )
    }
    const revokeInvite = async (i: InviteInfo) => {
      const ok = await ctx.ui.confirm({ title: `Withdraw the invite for ${i.label}?`, confirm: "Withdraw", danger: true })
      if (ok)
        await act.run("Withdrawing", async () => {
          await ctx.api.mesh.revokeInvite(i.id)
          await invites.reload()
        })
    }
    return (
      <Page label="Mesh">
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
        <Section title="Members">
          <Loading data={certs} what="the certificates">
            {() => (
              <Table
                rows={current}
                rowKey={(c: CertificateInfo) => shortHex(c.fingerprint, 32)}
                columns={[
                  { key: "address", title: "Address", sortable: true },
                  { key: "who", title: "Whose", value: who },
                  { key: "groups", title: "Groups", value: (c: CertificateInfo) => c.groups.join(", ") },
                  { key: "notAfter", title: "Expires", value: (c: CertificateInfo) => when(c.notAfter) },
                ]}
                menu={(c: CertificateInfo) => [{ label: "Revoke", danger: true, run: () => void revokeCert(c) }]}
                empty={<Empty title="No machines yet" />}
              />
            )}
          </Loading>
        </Section>
        {revoked.length > 0 ? (
          <Section
            title={`Revoked (${revoked.length})`}
            end={
              <Button size="sm" onClick={() => setShowRevoked(!showRevoked)}>
                {showRevoked ? "Hide" : "Show"}
              </Button>
            }
          >
            {showRevoked ? (
              <Table
                rows={revoked}
                rowKey={(c: CertificateInfo) => shortHex(c.fingerprint, 32)}
                columns={[
                  { key: "address", title: "Address", sortable: true },
                  { key: "who", title: "Whose", value: who },
                  { key: "groups", title: "Groups", value: (c: CertificateInfo) => c.groups.join(", ") },
                  { key: "notAfter", title: "Blocked until", value: (c: CertificateInfo) => when(c.notAfter) },
                ]}
              />
            ) : null}
          </Section>
        ) : null}
        <Section
          title="Invites"
          end={
            <Button size="sm" variant="primary" icon="plus" onClick={() => setInviting(true)}>
              Invite a machine
            </Button>
          }
        >
          <Loading data={invites} what="the invites">
            {(list) => (
              <Table
                rows={list}
                rowKey={(i: InviteInfo) => i.id}
                columns={[
                  { key: "label", title: "For" },
                  { key: "kind", title: "Kind" },
                  { key: "uses", title: "Uses left", align: "end" },
                  { key: "expiresAt", title: "Expires", value: (i: InviteInfo) => when(i.expiresAt) },
                  {
                    key: "createdBy",
                    title: "Made by",
                    value: (i: InviteInfo) => `${people(i.createdBy)}, ${ago(i.createdAt)}`,
                  },
                ]}
                menu={(i: InviteInfo) => [{ label: "Withdraw", danger: true, run: () => void revokeInvite(i) }]}
                empty={<Empty title="No open invites" />}
              />
            )}
          </Loading>
        </Section>
        <MeshInviteFlow ctx={ctx} open={inviting} onClose={() => setInviting(false)} onMade={() => void invites.reload()} />
      </Page>
    )
  }
  return function Mesh() {
    if (!ctx.api.has("rookery.mesh")) return <Missing facet="rookery.mesh" what="The mesh" />
    return <MeshInner />
  }
}
