// Adding a host, as a flow (sparrow.flow@1): how it is reached (over SSH from the server, a command run on it
// with an invite, or cloud-init user data with the invite for a new VM at a provider), its name, type and labels, its features, then for SSH the address and how to log in and the
// host key to confirm; a review; then live progress until the host is online and, when its profile applies,
// applied. The SSH route is Hosts.add: the server logs in with its own key or a password given once, which goes
// to the server in that one call and nowhere else.

import { Badge, Button, Callout, Control, CopyBlock, Field, Flow, Props, State, useSteps } from "@crow/kit"
import { useEffect, useMemo, useRef, useState } from "react"
import type { Catalogue, HostAdded, HostInfo, HostInvited, HostType, PluginInfo, Problem, SshHostKey } from "../api"
import { hostTone, jobDone, joinCommands, labelsText, parseLabels, validHostName } from "../format"
import { useLoad } from "../load"
import { newHostName } from "../names"
import { describe } from "../rpc"
import { type Ctx, kinds, Lines } from "./common"
import { type FeatureDraft, FeaturePicker, featureDraft } from "./features"
import { Choice, JobProgress, useFollowJob, useWaitOnline } from "./flows"
import { HOST_TYPE_LABEL, HOST_TYPES } from "./hosttypes"

type Step = "how" | "host" | "features" | "connect" | "hostkey" | "review" | "progress"
type Route = "ssh" | "invite" | "cloud"
type Auth = "key" | "password"

const LABELS: Record<Step, string> = {
  how: "How",
  host: "Host",
  features: "Features",
  connect: "Connection",
  hostkey: "Host key",
  review: "Review",
  progress: "Adding it",
}

/** A text field of a flow's step. */
function Text(p: {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  help?: string
  error?: string
  required?: boolean
  mono?: boolean
  secret?: boolean
  placeholder?: string
}) {
  return (
    <Field label={p.label} required={p.required} error={p.error} help={p.help} for={p.id}>
      <Control
        id={p.id}
        spec={{
          key: p.id,
          kind: p.secret ? "secret" : "text",
          title: p.label,
          required: p.required,
          mono: p.mono,
          placeholder: p.placeholder,
        }}
        value={p.value}
        invalid={!!p.error}
        onChange={(v) => p.onChange(String(v ?? ""))}
      />
    </Field>
  )
}

/** The user data for a new VM at a cloud provider, which installs Rookery and joins with the invite. */
export function CloudInit(p: { ctx: Ctx; invited: HostInvited }) {
  return (
    <div className="rk-stack rk-stack--loose">
      {p.invited.cloudInit ? (
        <CopyBlock text={p.invited.cloudInit} label="User data" multiline />
      ) : (
        <Callout tone="warn">The server makes no cloud-init documents</Callout>
      )}
    </div>
  )
}

/** The commands that join a host with an invite. */
export function InviteCommands(p: { ctx: Ctx; invited: HostInvited }) {
  const cmds = joinCommands(p.invited.invite)
  return (
    <div className="rk-stack rk-stack--loose">
      <CopyBlock text={cmds.curl} label="Install command" />
      <CopyBlock text={cmds.shell} label="Join command" />
    </div>
  )
}

export function AddHostFlow(p: {
  ctx: Ctx
  open: boolean
  onClose: () => void
  onAdded: () => void
  /** The names hosts have, which a generated name avoids. */
  taken?: () => readonly string[]
}) {
  const k = kinds(p.ctx.ns)
  const api = p.ctx.api
  const hasProfiles = api.has("rookery.profiles")
  const [route, setRoute] = useState<Route | undefined>()
  // The name is generated until someone types one. A new one is made when it clashes, or the flow starts again.
  const [typed, setTyped] = useState<string | undefined>()
  const [round, setRound] = useState(0)
  const generatedRef = useRef("")
  const takenList = p.taken?.() ?? []
  const generatedName = (() => {
    void round
    if (!generatedRef.current || takenList.includes(generatedRef.current)) generatedRef.current = newHostName(takenList)
    return generatedRef.current
  })()
  const name = typed ?? generatedName
  const setName = (v: string) => setTyped(v)
  const [type, setType] = useState<HostType>("nest")
  const [labels, setLabels] = useState("")
  const [hostErrors, setHostErrors] = useState<{ name?: string; labels?: string }>({})
  const [features, setFeatures] = useState<FeatureDraft | undefined>()
  const [, bumpFeatures] = useState(0)
  useEffect(() => features?.subscribe(() => bumpFeatures((n) => n + 1)), [features])
  const [problems, setProblems] = useState<Problem[] | undefined>()
  const [address, setAddress] = useState("")
  const [port, setPort] = useState("")
  const [user, setUser] = useState("root")
  const [auth, setAuth] = useState<Auth>("key")
  const [password, setPassword] = useState("")
  const [connErrors, setConnErrors] = useState<{ address?: string; port?: string; user?: string; password?: string }>({})
  const [hostKey, setHostKey] = useState<SshHostKey | undefined>()
  const [trusted, setTrusted] = useState(false)
  const [added, setAdded] = useState<HostAdded | undefined>()
  const [invited, setInvited] = useState<HostInvited | undefined>()
  const [applyJob, setApplyJob] = useState<string | undefined>()
  const job = useFollowJob(p.ctx)
  const applying = useFollowJob(p.ctx)
  const online = useWaitOnline(p.ctx)

  const freshDraft = (c: Catalogue, t: HostType = type) => {
    const d = featureDraft(c, [], () => setProblems(undefined))
    d.recommend(t)
    return d
  }

  const catalogue = useLoad(async () => {
    if (!hasProfiles) return undefined
    const [c, plugins] = await Promise.all([
      api.profiles.catalogue(),
      api.has("rookery.plugins") ? api.plugins.list() : Promise.resolve([] as PluginInfo[]),
    ])
    setFeatures(freshDraft(c))
    return { catalogue: c, plugins }
  }, [])

  const chooseType = (x: HostType) => {
    setType(x)
    features?.recommend(x)
  }
  const takesFeatures = hasProfiles && type !== "managed"
  const steps = useMemo<Step[]>(
    () => [
      "how",
      "host",
      ...(takesFeatures ? (["features"] as const) : []),
      ...(route === "ssh" || !route ? (["connect", "hostkey"] as const) : []),
      "review",
      "progress",
    ],
    [takesFeatures, route],
  )
  const s = useSteps<Step>({ steps: () => steps, label: (x) => LABELS[x], final: ["progress"], describe })

  const reset = () => {
    job.stop()
    applying.stop()
    online.stop()
    setType("nest")
    const c = catalogue.value()
    setFeatures(c ? freshDraft(c.catalogue, "nest") : undefined)
    setRoute(undefined)
    setTyped(undefined)
    generatedRef.current = ""
    setRound((r) => r + 1)
    setLabels("")
    setHostErrors({})
    setProblems(undefined)
    setAddress("")
    setPort("")
    setUser("root")
    setAuth("key")
    setPassword("")
    setConnErrors({})
    setHostKey(undefined)
    setTrusted(false)
    setAdded(undefined)
    setInvited(undefined)
    setApplyJob(undefined)
    s.reset()
  }
  const hostId = added?.host.id ?? invited?.host.id
  const finished = (() => {
    if (route === "ssh") {
      const j = job.state()?.job
      return !!j && jobDone(j.state)
    }
    const h = online.host()
    if (!h || h.state !== "online") return false
    if (!applyJob) return type === "managed"
    const j = applying.state()?.job
    return !!j && jobDone(j.state)
  })()
  const close = () => {
    const id = added?.job.id ?? applyJob
    if (id && !finished)
      p.ctx.ui.toast({
        title: `Adding ${name}`,
        tone: "info",
        action: { label: "Follow", run: () => p.ctx.ui.nav.open({ kind: k.job, id, label: "hosts.add" }) },
      })
    reset()
    p.onClose()
  }

  const pick = (r: Route) => {
    setRoute(r)
    void s.next()
  }
  const checkHost = () => {
    const n = name.trim()
    const errs: { name?: string; labels?: string } = {}
    if (!validHostName(n)) errs.name = "1 to 63 letters, digits and -, not starting with -."
    try {
      parseLabels(labels)
    } catch (e) {
      errs.labels = describe(e)
    }
    setHostErrors(errs)
    setName(n)
    return Object.keys(errs).length === 0
  }
  const checkFeatures = async () => {
    if (!features) return true
    const found = await api.profiles.check({ type, features: features.uses(), settings: {} })
    setProblems(found)
    return found.length === 0
  }
  const checkConnection = async () => {
    const errs: { address?: string; port?: string; user?: string; password?: string } = {}
    const a = address.trim()
    if (!a || /[@\s/]/.test(a)) errs.address = "A name or IP address, without a user."
    const pt = port.trim()
    if (pt && !(/^\d+$/.test(pt) && Number(pt) >= 1 && Number(pt) <= 65535)) errs.port = "1 to 65535."
    const u = user.trim() || "root"
    if (/[@:\s/'"]/.test(u)) errs.user = "An account name."
    if (auth === "password" && !password) errs.password = "The password to log in with once."
    setConnErrors(errs)
    if (Object.keys(errs).length) return false
    setAddress(a)
    setUser(u)
    setTrusted(false)
    setHostKey(await api.hosts.probe(a, pt ? Number(pt) : undefined))
    return true
  }
  const featureUses = () => (takesFeatures ? (features?.uses() ?? []) : [])

  const afterOnline = (h: HostInfo) => {
    if (h.type === "managed" || type === "managed") return
    void s.run(async () => {
      const j = await api.hosts.apply(h.id)
      setApplyJob(j.id)
      applying.start(j.id)
    })
  }
  const submit = () =>
    s.run(async () => {
      const common = { name, type, labels: parseLabels(labels) }
      if (route !== "ssh") {
        const inv = await api.hosts.invite({ ...common, featureUses: featureUses() })
        setInvited(inv)
        p.onAdded()
        s.go("progress")
        const left = new Date(inv.invite.expiresAt).getTime() - Date.now()
        online.start(inv.host.id, afterOnline, Math.max(left, 60_000))
        return
      }
      const pw = auth === "password" ? new TextEncoder().encode(password) : undefined
      try {
        const r = await api.hosts.add({
          ...common,
          features: [],
          featureUses: featureUses().length ? featureUses() : undefined,
          target: { address, port: port ? Number(port) : undefined },
          user: user === "root" ? undefined : user,
          password: pw,
          hostKey: hostKey!.fingerprint,
        })
        setAdded(r)
        // The password went with that one call; it is not kept here either.
        setPassword("")
        p.onAdded()
        s.go("progress")
        job.start(r.job.id, (j) => {
          if (j.state === "succeeded") online.start(r.host.id, undefined, 10_000)
        })
      } finally {
        pw?.fill(0)
      }
    })
  const retry = () => {
    job.stop()
    online.stop()
    setAdded(undefined)
    s.go("connect")
  }

  const heading = (() => {
    switch (s.step()) {
      case "how":
        return "How does the server reach it?"
      case "host":
        return "Name it"
      case "features":
        return `What should the ${type} run?`
      case "connect":
        return "Log in over SSH"
      case "hostkey":
        return "Is this the host's key?"
      case "review":
        return route === "ssh" ? "Add it?" : "Make the invite?"
      case "progress": {
        if (route !== "ssh") {
          const h = online.host()
          if (h?.state === "online") return finished ? `${name} is ready` : `Applying ${name}`
          return `Waiting for ${name} to join`
        }
        const j = job.state()?.job
        if (!j || !jobDone(j.state)) return `Adding ${name}`
        return j.state === "succeeded" ? `${name} is ready` : `${name} was not added`
      }
    }
  })()
  const footer = (() => {
    switch (s.step()) {
      case "how":
        return undefined
      case "host":
        return (
          <Button variant="primary" onClick={() => void s.next(checkHost)}>
            Next
          </Button>
        )
      case "features":
        return (
          <Button variant="primary" busy={s.busy()} onClick={() => void s.next(checkFeatures)}>
            Next
          </Button>
        )
      case "connect":
        return (
          <Button variant="primary" busy={s.busy()} onClick={() => void s.next(checkConnection)}>
            Read its host key
          </Button>
        )
      case "hostkey":
        return (
          <Button
            variant="primary"
            disabled={!hostKey || hostKey.changed || (!hostKey.known && !trusted)}
            onClick={() => void s.next()}
          >
            Next
          </Button>
        )
      case "review":
        return (
          <Button variant="primary" busy={s.busy()} onClick={() => void submit()}>
            {route === "ssh" ? "Add it" : "Make the invite"}
          </Button>
        )
      case "progress": {
        const failed = route === "ssh" && job.state()?.job?.state === "failed"
        return (
          <>
            {failed ? <Button onClick={retry}>Change the connection</Button> : null}
            {added ? (
              <Button
                onClick={() => {
                  const jid = added.job.id
                  close()
                  p.ctx.ui.nav.open({ kind: k.job, id: jid, label: added.job.kind })
                }}
              >
                Open the job
              </Button>
            ) : null}
            {finished && !failed && hostId ? (
              <Button
                variant="primary"
                onClick={() => {
                  const n = name
                  const id = hostId
                  close()
                  p.ctx.ui.nav.open({ kind: k.host, id, label: n })
                }}
              >
                Open the host
              </Button>
            ) : null}
          </>
        )
      }
    }
  })()

  const cat = catalogue.value()
  const generalProblems = (problems ?? []).filter((x) => x.path[0] !== "features" || x.path.length < 2)
  const oh = online.host()

  return (
    <Flow
      open={p.open}
      onClose={close}
      title="Add a host"
      steps={s.flowSteps()}
      step={s.step()}
      heading={heading}
      onBack={s.onBack()}
      closeLabel={s.closeLabel()}
      footer={footer}
      size={s.is("features") ? "lg" : "md"}
    >
      {s.error() ? <Callout tone="danger">{s.error()}</Callout> : null}
      {s.is("how") ? (
        <>
          <Choice title="Over SSH, from the server" pressed={route === "ssh"} onPick={() => pick("ssh")} />
          <Choice title="Run a command on it" pressed={route === "invite"} onPick={() => pick("invite")} />
          <Choice title="Cloud-init, for a new VM" pressed={route === "cloud"} onPick={() => pick("cloud")} />
        </>
      ) : null}
      {s.is("host") ? (
        <>
          <Text id="add-host-name" label="Name" required value={name} onChange={setName} error={hostErrors.name} />
          <Field label="Type">
            <div className="rk-stack rk-stack--snug">
              {HOST_TYPES.map((x) => (
                <Choice
                  key={x}
                  title={
                    <>
                      {HOST_TYPE_LABEL[x]}
                      {x === "nest" ? (
                        <>
                          {" "}
                          <Badge tone="ok">Recommended</Badge>
                        </>
                      ) : null}
                    </>
                  }
                  pressed={type === x}
                  onPick={() => chooseType(x)}
                />
              ))}
            </div>
          </Field>
          <Text
            id="add-host-labels"
            label="Labels"
            mono
            value={labels}
            onChange={setLabels}
            error={hostErrors.labels}
            placeholder="key=value, key=value"
          />
        </>
      ) : null}
      {s.is("features") ? (
        <>
          {cat && features ? (
            <FeaturePicker draft={features} catalogue={cat.catalogue} plugins={cat.plugins} type={type} problems={problems} />
          ) : (
            <div className="sp-muted">Loading the features…</div>
          )}
          {generalProblems.length > 0 ? (
            <Callout tone="danger">
              <Lines items={generalProblems.map((x) => x.message)} />
            </Callout>
          ) : null}
        </>
      ) : null}
      {s.is("connect") ? (
        <>
          <Text
            id="add-host-address"
            label="Address"
            required
            mono
            value={address}
            onChange={setAddress}
            error={connErrors.address}
            placeholder="203.0.113.7 or web-1.example.net"
          />
          <Text id="add-host-port" label="Port" mono value={port} onChange={setPort} error={connErrors.port} placeholder="22" />
          <Text id="add-host-user" label="User" mono value={user} onChange={setUser} error={connErrors.user} placeholder="root" />
          <Field label="Log in with" for="add-host-auth">
            <Control
              id="add-host-auth"
              spec={{
                key: "auth",
                kind: "enum",
                title: "Log in with",
                required: true,
                segmented: true,
                options: [
                  { value: "key", label: "The server's key" },
                  { value: "password", label: "A password, once" },
                ],
              }}
              value={auth}
              onChange={(v) => setAuth(v as Auth)}
            />
          </Field>
          {auth === "password" ? (
            <Text
              id="add-host-password"
              label="Password"
              required
              secret
              value={password}
              onChange={setPassword}
              error={connErrors.password}
            />
          ) : (
            <ServerKey ctx={p.ctx} user={user.trim() || "root"} />
          )}
        </>
      ) : null}
      {s.is("hostkey") && hostKey ? (
        <>
          <Props
            items={[
              { label: "Host", value: hostKey.address, mono: true },
              { label: "Key", value: hostKey.algorithm, mono: true },
              { label: "Fingerprint", value: hostKey.fingerprint, mono: true },
            ]}
          />
          {hostKey.changed ? (
            <Callout tone="danger" title="The host answers with another key than the one recorded">
              Someone may be in the way, or the host was reinstalled. If it was, remove its line from {hostKey.knownHostsFile} on
              the server, then try again.
            </Callout>
          ) : !hostKey.known ? (
            <>
              <Callout tone="warn" title="The server has not seen this host before" />
              <Field label="It matches" for="add-host-trust" inline>
                <Control
                  id="add-host-trust"
                  spec={{ key: "trust", kind: "boolean", title: "It matches" }}
                  value={trusted}
                  onChange={(v) => setTrusted(v === true)}
                />
              </Field>
            </>
          ) : null}
        </>
      ) : null}
      {s.is("review") ? (
        <Props
          items={[
            { label: "Name", value: name },
            { label: "Type", value: type },
            { label: "Labels", value: labelsText(parseLabelsSafe(labels)) || "none" },
            ...(takesFeatures
              ? [
                  {
                    label: "Features",
                    value:
                      (features?.entries() ?? [])
                        .map((e) => cat?.catalogue.features.find((f) => f.feature === e.feature)?.label ?? e.feature)
                        .join(", ") || "none",
                  },
                ]
              : []),
            ...(route === "ssh"
              ? [
                  { label: "SSH", value: `${user}@${address}${port ? `:${port}` : ""}`, mono: true },
                  { label: "Logs in with", value: auth === "password" ? "a password, once" : "the server's key" },
                  { label: "Host key", value: hostKey?.fingerprint ?? "", mono: true },
                ]
              : [
                  {
                    label: "Joins with",
                    value: route === "cloud" ? "cloud-init user data, with a one-time invite" : "a one-time invite, for an hour",
                  },
                ]),
          ]}
        />
      ) : null}
      {s.is("progress") ? (
        <>
          {invited ? (
            <>
              {oh?.state !== "online" ? (
                route === "cloud" ? (
                  <CloudInit ctx={p.ctx} invited={invited} />
                ) : (
                  <InviteCommands ctx={p.ctx} invited={invited} />
                )
              ) : null}
              <div className="rk-row">
                <State tone={hostTone(oh?.state ?? "pending")}>{oh?.state ?? "pending"}</State>
                {online.gaveUp() ? <span className="sp-muted">The invite has expired</span> : null}
              </div>
              {applyJob ? <JobProgress job={applying.state()} extra={<Badge>apply</Badge>} /> : null}
            </>
          ) : null}
          {added ? (
            <JobProgress
              job={job.state()}
              waiting="Waiting for the job…"
              extra={oh ? <State tone={hostTone(oh.state)}>host {oh.state}</State> : null}
            />
          ) : null}
        </>
      ) : null}
    </Flow>
  )
}

const parseLabelsSafe = (s: string) => {
  try {
    return parseLabels(s)
  } catch {
    return {}
  }
}

/** The server's SSH key, to put in the host's authorized_keys before it logs in with it. */
function ServerKey(p: { ctx: Ctx; user: string }) {
  const key = useLoad(() => p.ctx.api.hosts.sshKey(), [])
  const k = key.value()
  if (k) {
    return (
      <div className="rk-stack">
        <CopyBlock text={k.publicKey} label="Public key" />
        <CopyBlock
          text={`mkdir -p ~/.ssh && chmod 700 ~/.ssh && echo '${k.publicKey}' >> ~/.ssh/authorized_keys`}
          label="Command"
        />
      </div>
    )
  }
  const err = key.error()
  if (err) {
    return (
      <Callout tone="warn" title="The server's key is not available">
        {err}
      </Callout>
    )
  }
  return <div className="sp-muted">Loading the server's key…</div>
}
