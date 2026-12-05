// A host's profile: its type and features. Save checks the draft with rookery.profiles, stores a new revision, then
// offers to apply it.

import type { Catalogue, HostType, JobRef, PluginInfo, Problem, Profile, ProfileDraft } from "@crow/console/api"
import {
  type Ctx,
  kinds,
  Lines,
  Loading,
  Missing,
  Page,
  pluginsIfAny,
  Section,
  jobStarted as started,
  useAction,
} from "@crow/console/common"
import { atLeast, jobDone } from "@crow/console/format"
import { useLoad } from "@crow/console/load"
import type { FieldSpec } from "@crow/kit"
import { Actions, Button, Callout, Control, Dialog, Field, useVersion } from "@crow/kit"
import { useEffect, useState } from "react"
import { FeaturePicker, featureDraft } from "./features"
import { JobProgress, useFollowJob } from "./flows"
import { HOST_TYPE_LABEL, HOST_TYPES } from "./hosttypes"

const TYPES = HOST_TYPES.map((x) => ({ value: x, label: HOST_TYPE_LABEL[x] }))

/**
 * Applying the saved revision: first the offer (Apply now or Later), then the job, followed until it ends.
 * again says it re-runs a revision already applied rather than one just saved.
 */
export function ApplyDialog(p: {
  ctx: Ctx
  host: string
  revision: number
  again: boolean
  /** Applies at once, with no offer first: the person already asked for it. */
  now?: boolean
  /** Called when the job ends, however it ended. */
  onDone?: () => void
  onClose: () => void
}) {
  const k = kinds
  const act = useAction(p.ctx)
  const job = useFollowJob(p.ctx)
  const [startedRef, setStarted] = useState<JobRef | undefined>()
  const apply = () =>
    act.run("Applying", async () => {
      const j = await p.ctx.api.hosts.apply(p.host)
      setStarted(j)
      job.start(j.id, () => p.onDone?.())
    })
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when the dialog opens
  useEffect(() => {
    if (p.now) void apply()
  }, [])
  const jState = job.state()?.job
  const running = !!startedRef && !(jState && jobDone(jState.state))
  const close = () => {
    if (startedRef && running) started(p.ctx, "Applying the profile", startedRef)
    p.onClose()
  }
  const title = (() => {
    if (!startedRef)
      return p.now ? "Applying" : p.again ? `Apply revision ${p.revision} again?` : `Saved revision ${p.revision}. Apply it now?`
    if (!jState || !jobDone(jState.state)) return `Applying revision ${p.revision}`
    return jState.state === "succeeded" ? `Revision ${p.revision} is applied` : `Revision ${p.revision} was not applied`
  })()
  return (
    <Dialog
      open
      size={startedRef ? "md" : "sm"}
      title={title}
      onClose={close}
      footer={
        startedRef ? (
          <>
            <Button onClick={() => p.ctx.ui.nav.open({ kind: k.job, id: startedRef.id, label: startedRef.kind })}>
              Open the job
            </Button>
            <Button variant="primary" onClick={close}>
              Close
            </Button>
          </>
        ) : (
          <>
            <Button onClick={close}>Later</Button>
            <Button variant="primary" busy={act.busy()} onClick={() => void apply()}>
              Apply now
            </Button>
          </>
        )
      }
    >
      {startedRef ? <JobProgress job={job.state()} /> : null}
    </Dialog>
  )
}

/** The editor, once the profile, the catalogue and the plugins are loaded. */
function Editor(p: { ctx: Ctx; host: string; profile: Profile; catalogue: Catalogue; plugins: PluginInfo[]; level?: string }) {
  const act = useAction(p.ctx)
  const [base, setBase] = useState(p.profile.revision)
  const [type, setType] = useState<HostType>(p.profile.type)
  const [problems, setProblems] = useState<Problem[] | undefined>()
  const [dirty, setDirty] = useState(false)
  const [offer, setOffer] = useState<{ revision: number; again: boolean } | undefined>()
  const changed = () => {
    setProblems(undefined)
    setDirty(true)
  }
  // Made once for this editor, so a reload of the profile doesn't drop the changes being made.
  const [features] = useState(() => featureDraft(p.catalogue, p.profile.features, changed))
  useVersion(features)
  const draft = (): ProfileDraft => ({ type, features: features.uses(), settings: p.profile.settings })
  const check = () =>
    act.run("Checking", async () => {
      setProblems(await p.ctx.api.profiles.check(draft(), p.host))
    })
  const save = () =>
    act.run("Saving the profile", async () => {
      const d = draft()
      const found = await p.ctx.api.profiles.check(d, p.host)
      if (found.length) {
        setProblems(found)
        return
      }
      const saved = await p.ctx.api.profiles.put(p.host, base, d)
      setBase(saved.revision)
      setProblems(undefined)
      setDirty(false)
      setOffer({ revision: saved.revision, again: false })
    })
  const general = (problems ?? []).filter((x) => x.path[0] !== "features" || x.path.length < 2)
  const manage = atLeast(p.level as never, "manage")
  const typeSpec: FieldSpec = { key: "type", kind: "enum", segmented: true, required: true, options: TYPES }
  return (
    <>
      <Section
        title={`Revision ${base}`}
        end={
          <>
            {dirty ? <span className="sp-muted">Unsaved changes</span> : null}
            <Actions
              label="Profile actions"
              max={1}
              items={[
                ...(dirty ? [{ label: "Save", primary: true, busy: act.busy(), disabled: !manage, run: () => void save() }] : []),
                { label: "Check", icon: "check", disabled: act.busy(), run: () => void check() },
                {
                  label: "Apply again",
                  icon: "refresh",
                  disabled: !manage || base === 0,
                  run: () => setOffer({ revision: base, again: true }),
                },
              ]}
            />
          </>
        }
      >
        <Field label="Type" for="profile-type">
          <Control
            id="profile-type"
            spec={typeSpec}
            value={type}
            onChange={(v) => {
              const next = v as HostType
              setType(next)
              features.recommend(next)
              changed()
            }}
          />
        </Field>
        {problems ? (
          problems.length > 0 ? (
            <Callout tone="danger" title={`${problems.length} problem${problems.length === 1 ? "" : "s"}`}>
              <Lines items={general.map((x) => x.message)} />
            </Callout>
          ) : (
            <Callout tone="ok">The profile is valid.</Callout>
          )
        ) : null}
      </Section>
      {type !== "managed" || features.entries().length > 0 ? (
        <FeaturePicker draft={features} catalogue={p.catalogue} plugins={p.plugins} type={type} problems={problems} />
      ) : null}
      {offer ? (
        <ApplyDialog
          ctx={p.ctx}
          host={p.host}
          revision={offer.revision}
          again={offer.again}
          onClose={() => setOffer(undefined)}
        />
      ) : null}
    </>
  )
}

export function profileView(ctx: Ctx) {
  function HostProfileInner(p: { target: { id: string } }) {
    const id = p.target.id
    const data = useLoad(async () => {
      const [profile, catalogue, plugins, host] = await Promise.all([
        ctx.api.profiles.get(id),
        ctx.api.profiles.catalogue(),
        pluginsIfAny(ctx.api),
        ctx.api.hosts.get(id),
      ])
      return { profile, catalogue, plugins, level: host.level }
    }, [id])
    return (
      <Page label="Host profile">
        <Loading data={data} what="the profile">
          {(d) => <Editor ctx={ctx} host={id} profile={d.profile} catalogue={d.catalogue} plugins={d.plugins} level={d.level} />}
        </Loading>
      </Page>
    )
  }
  return function HostProfile(p: { target: { id: string } }) {
    if (!ctx.api.has("rookery.profiles")) return <Missing api={ctx.api} facet="rookery.profiles" what="Profiles" />
    return <HostProfileInner target={p.target} />
  }
}
