// You: the signed-in person's picture, handle and pronouns. Name and email come from the identity provider.

import { Loading, Missing, Page, Section, useAction } from "@crow/console/common"
import { ago } from "@crow/console/format"
import { useLoad } from "@crow/console/load"
import { Badge, Button, Form, type MenuItem, Props } from "@crow/kit"
import { useRef } from "react"
import { avatarProblem, avatarUrl } from "../avatar"
import type { Ctx } from "../ctx"

function MeInner(p: { ctx: Ctx }) {
  const ctx = p.ctx
  const me = useLoad(() => ctx.api.users.me(), [])
  const act = useAction(ctx)
  return (
    <Loading data={me} what="your profile">
      {(m) => (
        <Page label="You">
          <Section
            title={m.user.name}
            sub={m.user.handle ? `@${m.user.handle}` : undefined}
            end={m.admin ? <Badge tone="warn">administrator</Badge> : undefined}
          >
            <Props
              items={[
                { label: "Signs in as", value: m.user.login ?? "" },
                { label: "Email", value: m.user.email ?? "" },
                { label: "Principal", value: m.user.principal, mono: true },
                { label: "Since", value: ago(m.user.createdAt) },
              ]}
            />
          </Section>
          <Section title="Picture">
            <Picture ctx={ctx} avatar={m.user.avatar} onChange={() => void me.reload().then(() => ctx.describeMe?.())} />
          </Section>
          <Section title="How others see you">
            <Form
              fields={[
                {
                  key: "handle",
                  kind: "text",
                  title: "Handle",
                  mono: true,
                  placeholder: "ada",
                },
                { key: "pronouns", kind: "text", title: "Pronouns", placeholder: "she/her, they/them, …" },
              ]}
              value={{ handle: m.user.handle ?? "", pronouns: m.user.pronouns ?? "" }}
              submit="Save"
              onSubmit={(v) =>
                act.run(
                  "Saving your profile",
                  async () => {
                    await ctx.api.users.updateMe({
                      handle: String(v.handle ?? "").trim(),
                      pronouns: String(v.pronouns ?? "").trim(),
                    })
                    await me.reload()
                    ctx.describeMe?.()
                  },
                  "Saved",
                )
              }
            />
          </Section>
        </Page>
      )}
    </Loading>
  )
}

/** What can be done on You: going to the settings. */
export function meActions(ctx: Ctx): MenuItem[] {
  // The hub's first page of settings, else Settings.
  const first = () => ctx.ui.nav.childrenOf("settings").find((n) => n.id.startsWith(`${ctx.ns}.settings.`))?.id ?? "settings"
  return [{ label: "Open settings", icon: "sliders", run: () => ctx.ui.nav.go(first()) }]
}

export function MeView(p: { ctx: Ctx }) {
  if (!p.ctx.api.has("magpie.users")) return <Missing api={p.ctx.api} facet="magpie.users" what="Your profile" />
  return <MeInner ctx={p.ctx} />
}

/** The person's picture, with a button to choose a new one and one to take it away. */
function Picture(p: { ctx: Ctx; avatar?: string; onChange: () => void }) {
  const act = useAction(p.ctx)
  const inputRef = useRef<HTMLInputElement>(null)
  const upload = (f: File) => {
    const problem = avatarProblem(f)
    if (problem) {
      p.ctx.ui.toast({ title: problem, tone: "danger" })
      return
    }
    void act.run(
      "Saving your picture",
      async () => {
        const blob = await p.ctx.api.blobs.put(f.name, f.type, new Uint8Array(await f.arrayBuffer()))
        await p.ctx.api.users.updateMe({ avatar: blob.id })
        p.onChange()
      },
      "Saved",
    )
  }
  return (
    <div className="rk-row rk-row--loose">
      {p.avatar ? <Avatar key={p.avatar} ctx={p.ctx} id={p.avatar} /> : <NoPicture />}
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        hidden
        onChange={(e) => {
          const f = e.currentTarget.files?.[0]
          e.currentTarget.value = ""
          if (f) upload(f)
        }}
      />
      <Button size="sm" disabled={act.busy()} onClick={() => inputRef.current?.click()}>
        {p.avatar ? "Change" : "Choose a picture"}
      </Button>
      {p.avatar ? (
        <Button
          size="sm"
          variant="ghost"
          disabled={act.busy()}
          onClick={() =>
            void act.run(
              "Taking your picture away",
              async () => {
                await p.ctx.api.users.updateMe({ removeAvatar: true })
                p.onChange()
              },
              "Taken away",
            )
          }
        >
          Remove
        </Button>
      ) : null}
    </div>
  )
}

function NoPicture() {
  return <div className="sp-muted rk-picture rk-picture--none" aria-hidden="true" />
}

/** One picture, read once. */
function Avatar(p: { ctx: Ctx; id: string }) {
  const url = useLoad(() => avatarUrl(p.ctx.api, p.id), [p.id])
  const src = url.value()
  return src ? <img src={src} alt="You" className="rk-picture" /> : <NoPicture />
}
