// A host's remote desktop: workstation/desktop's VNC through Network.connect in noVNC (vnc.ts), then the RDP login
// for native clients and the ports the host's features declare.

import type { ForwardPort } from "@crow/console/api"
import { type Ctx, kinds, Loading, Page, Section, useAction, useImmersive } from "@crow/console/common"
import { useLoad } from "@crow/console/load"
import type { ActionItem, FieldSpec, Ref } from "@crow/kit"
import {
  Button,
  Callout,
  Control,
  CopyBlock,
  copyText,
  Dialog,
  Empty,
  Flow,
  PageHead,
  Props,
  RailButton,
  State,
  submenu,
  ViewRail,
} from "@crow/kit"
import { useEffect, useRef, useState } from "react"
import { DesktopViewer, type FitMode, loadNovnc, type RfbFactory, type ViewerState } from "../vnc"

/** Where workstation/remote-desktop keeps its username and password, below the agent's home. */
export const DESKTOP_CREDENTIAL = ".config/rookery/remote-desktop"
/** Where workstation/desktop keeps the shared desktop's VNC password. */
export const VNC_PASSWORD = ".config/tigervnc/password"
/** The feature whose VNC server the viewer shows. */
export const DESKTOP_FEATURE = "workstation/desktop"

/** The username= and password= lines of the credential file. */
export function parseCredential(text: string): { username: string; password: string } | undefined {
  const m: Record<string, string> = {}
  for (const l of text.split(/\r?\n/)) {
    const i = l.indexOf("=")
    if (i > 0) m[l.slice(0, i)] = l.slice(i + 1)
  }
  return m.username && m.password ? { username: m.username, password: m.password } : undefined
}

const FIT_KEY = "rookery.desktop.fit"
const FIT_OPTIONS: { value: FitMode; label: string }[] = [
  { value: "fit", label: "Scale to fit" },
  { value: "remote", label: "Resize desktop" },
  { value: "actual", label: "1:1" },
]
const FIT: FieldSpec = { key: "fit", kind: "enum", segmented: true, options: FIT_OPTIONS }

function savedFit(): FitMode {
  try {
    const v = localStorage.getItem(FIT_KEY)
    return v === "remote" || v === "actual" ? v : "fit"
  } catch {
    return "fit"
  }
}

function saveFit(v: FitMode): void {
  try {
    localStorage.setItem(FIT_KEY, v)
  } catch {
    // a per-viewer convenience only
  }
}

const STATE: Record<ViewerState, { tone: "ok" | "neutral" | "warn" | "danger"; text: string }> = {
  idle: { tone: "neutral", text: "Disconnected" },
  connecting: { tone: "neutral", text: "Connecting…" },
  connected: { tone: "ok", text: "Connected" },
  password: { tone: "warn", text: "Needs the password" },
  reconnecting: { tone: "warn", text: "Reconnecting…" },
  failed: { tone: "danger", text: "Not connected" },
}

/**
 * Adds workstation/desktop to the host's profile, when it is not there yet, and applies it. A managed host takes no
 * features, so its profile has to change first.
 */
export async function addDesktop(ctx: Ctx, host: string): Promise<{ id: string; kind: string }> {
  const p = await ctx.api.profiles.get(host)
  if (p.type === "managed") throw new Error("a managed host takes no features: make it a workstation in its profile first")
  if (!p.features.some((f) => f.feature === DESKTOP_FEATURE)) {
    await ctx.api.profiles.put(host, p.revision, {
      type: p.type,
      features: [...p.features, { feature: DESKTOP_FEATURE, config: {} }],
      settings: p.settings,
    })
  }
  return ctx.api.hosts.apply(host)
}

/** The viewer: the desktop's canvas, its controls, and a mode that gives it the whole window. */
const FIT_NEXT: Record<FitMode, FitMode> = { fit: "remote", remote: "actual", actual: "fit" }
const FIT_TEXT: Record<FitMode, string> = { fit: "Scaled to fit", remote: "Desktop resized to the view", actual: "1:1" }

/**
 * A host's shared desktop, filling what it is given. Its controls are a column of icons on its right in the immersive
 * layout (`compact`), else the page's head, with the page's `more` after them.
 */
export function DesktopView(p: {
  ctx: Ctx
  host: string
  name: string
  port: number
  rfb?: () => Promise<RfbFactory>
  compact?: boolean
  more?: ActionItem[]
}) {
  const h = p.ctx.api.host(p.host)
  const [, setTick] = useState(0)
  const [immersive, setImmersive] = useState(false)
  const [, setFocused] = useState(false)

  // RFB draws into this element. It moves between the tab and the full window, and the connection stays.
  const stageRef = useRef<HTMLDivElement | null>(null)
  if (!stageRef.current) {
    const el = document.createElement("div")
    el.dataset.desktop = p.host
    Object.assign(el.style, { width: "100%", height: "100%", background: "var(--sp-raised)" })
    el.addEventListener("focusin", () => setFocused(true))
    el.addEventListener("focusout", () => setFocused(false))
    stageRef.current = el
  }
  const stage = stageRef.current

  // The agent's home is the host's first file root; Files.read acts as the agent.
  const viewerRef = useRef<DesktopViewer | null>(null)
  if (!viewerRef.current) {
    const readPassword = async () => {
      const base = (await h.status()).roots[0]?.path
      if (!base) return undefined
      return new TextDecoder().decode((await h.read(`${base}/${VNC_PASSWORD}`)).data).trim() || undefined
    }
    viewerRef.current = new DesktopViewer(stage, {
      open: () => h.connect(p.port),
      password: readPassword,
      rfb: p.rfb ?? loadNovnc,
      onChange: () => setTick((t) => t + 1),
    })
  }
  const viewer = viewerRef.current

  useEffect(() => {
    viewer.mode = savedFit()
    void viewer.connect()
    return () => viewer.disconnect()
  }, [viewer])

  const slotRef = useRef<HTMLDivElement | null>(null)
  const fullSlotRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const slot = immersive ? fullSlotRef.current : slotRef.current
    if (slot && stage.parentNode !== slot) slot.appendChild(stage)
    if (immersive) queueMicrotask(() => viewer.focus())
  }, [immersive, stage, viewer])

  const state = viewer.state
  const live = state === "connected"
  const enter = () => setImmersive(true)
  const leave = () => {
    const slot = slotRef.current
    if (slot && stage.parentNode !== slot) slot.appendChild(stage)
    setImmersive(false)
    queueMicrotask(() => viewer.focus())
  }
  const askPassword = async () => {
    const pw = await p.ctx.ui.prompt({
      title: "VNC password",
      body: `The shared desktop's password is in the agent's ~/${VNC_PASSWORD} on the host.`,
      field: { key: "password", kind: "secret", required: true },
      confirm: "Connect",
    })
    if (typeof pw === "string" && pw) viewer.sendPassword(pw)
  }
  const paste = async () => {
    let text: string | undefined
    try {
      text = await navigator.clipboard.readText()
    } catch {
      text = undefined
    }
    if (text === undefined) {
      const typed = await p.ctx.ui.prompt({
        title: "Send text to the desktop's clipboard",
        field: { key: "text", kind: "longtext" },
        confirm: "Send",
      })
      text = typeof typed === "string" ? typed : undefined
    }
    if (text) {
      viewer.paste(text)
      p.ctx.ui.toast({ title: "On the desktop's clipboard", tone: "ok", duration: 2000 })
    }
  }
  const remoteClipboard = viewer.clipboard

  const controls = () => (
    <div className="rk-row">
      <State tone={STATE[state].tone}>{STATE[state].text}</State>
      <span className="rk-grow" />
      <Control
        id={`desktop-fit-${p.host}`}
        spec={FIT}
        value={viewer.mode}
        onChange={(m) => {
          viewer.setMode(m as FitMode)
          saveFit(m as FitMode)
        }}
      />
      {state !== "idle" && state !== "failed" ? (
        <Button size="sm" onClick={() => viewer.disconnect()}>
          Disconnect
        </Button>
      ) : (
        <Button size="sm" variant="primary" icon="refresh" onClick={() => void viewer.connect()}>
          {state === "failed" ? "Reconnect" : "Connect"}
        </Button>
      )}
      <Button size="sm" disabled={!live} onClick={() => viewer.ctrlAltDel()}>
        Ctrl+Alt+Del
      </Button>
      <Button size="sm" disabled={!live} onClick={() => void paste()}>
        Paste
      </Button>
      <Button
        size="sm"
        icon="copy"
        disabled={!remoteClipboard}
        onClick={() => void copyText(remoteClipboard ?? "", "The desktop's clipboard is on yours")}
      >
        Copy
      </Button>
      {!immersive ? (
        <Button size="sm" icon="external" onClick={enter}>
          Full window
        </Button>
      ) : null}
    </div>
  )
  const notice = () => (
    <>
      {state === "password" ? (
        <Callout
          tone="warn"
          title="The desktop asks for its password"
          actions={
            <Button size="sm" onClick={() => void askPassword()}>
              Enter it
            </Button>
          }
        />
      ) : null}
      {(state === "failed" || state === "reconnecting") && viewer.message ? (
        <Callout tone={state === "failed" ? "danger" : "warn"}>{viewer.message}</Callout>
      ) : null}
    </>
  )

  const setFit = (m: FitMode) => {
    viewer.setMode(m)
    saveFit(m)
  }
  // In the immersive renderer the controls are tiles on its rail, beside the host's actions.
  const rail = () => (
    <ViewRail>
      <RailButton
        icon="fit"
        label={`${FIT_TEXT[viewer.mode]}; next: ${FIT_TEXT[FIT_NEXT[viewer.mode]]}`}
        onClick={() => setFit(FIT_NEXT[viewer.mode])}
      />
      {state !== "idle" && state !== "failed" ? (
        <RailButton icon="power" label={`${STATE[state].text}: disconnect`} pressed={live} onClick={() => viewer.disconnect()} />
      ) : (
        <RailButton icon="refresh" label={`${STATE[state].text}: connect`} onClick={() => void viewer.connect()} />
      )}
      <RailButton icon="keyboard" label="Send Ctrl+Alt+Del" disabled={!live} onClick={() => viewer.ctrlAltDel()} />
      <RailButton icon="clipboard" label="Paste your clipboard to the desktop" disabled={!live} onClick={() => void paste()} />
      <RailButton
        icon="copy"
        label="Copy the desktop's clipboard"
        disabled={!remoteClipboard}
        onClick={() => void copyText(remoteClipboard ?? "", "The desktop's clipboard is on yours")}
      />
      <RailButton icon="expand" label="Full window" onClick={enter} />
    </ViewRail>
  )
  // In the workbench they are the page's head: connecting and the full window as icons, the rest in its menu.
  const copyRemote = () => void copyText(remoteClipboard ?? "", "The desktop's clipboard is on yours")
  const actions: ActionItem[] = [
    state !== "idle" && state !== "failed"
      ? { label: "Disconnect", icon: "power", group: "connection", run: () => viewer.disconnect() }
      : { label: state === "failed" ? "Reconnect" : "Connect", icon: "refresh", primary: true, run: () => void viewer.connect() },
    { label: "Full window", icon: "expand", primary: true, run: enter },
    { label: "Send Ctrl+Alt+Del", icon: "keyboard", group: "input", disabled: !live, run: () => viewer.ctrlAltDel() },
    { label: "Paste your clipboard", icon: "clipboard", group: "input", disabled: !live, run: () => void paste() },
    { label: "Copy the desktop's clipboard", icon: "copy", group: "input", disabled: !remoteClipboard, run: copyRemote },
    submenu(
      "Scale",
      FIT_OPTIONS.map((o) => ({ label: o.label, checked: viewer.mode === o.value, run: () => setFit(o.value) })),
      { icon: "fit", group: "view" },
    ),
    ...(p.more ?? []),
  ]

  return (
    <>
      {p.compact ? null : (
        <PageHead actions={actions} label="Desktop actions">
          {state !== "connected" ? <State tone={STATE[state].tone}>{STATE[state].text}</State> : null}
        </PageHead>
      )}
      <div className={p.compact ? "rk-desk" : "rk-desk rk-desk--edge"}>
        <div className="rk-desk__stage">
          <div className="rk-desk__notice">{notice()}</div>
          <div ref={slotRef} role="application" aria-label={`The desktop of ${p.name}`} className="rk-full" hidden={immersive} />
        </div>
        {p.compact ? rail() : null}
      </div>
      <Flow open={immersive} onClose={leave} closeLabel="Leave full window" title={`${p.name}: desktop`} size={"full" as never}>
        <div className="rk-stack rk-fill">
          {controls()}
          {notice()}
          <div ref={fullSlotRef} role="application" aria-label={`The desktop of ${p.name}`} className="rk-desk__full" />
        </div>
      </Flow>
    </>
  )
}

export function remoteDesktopView(ctx: Ctx, opts: { rfb?: () => Promise<RfbFactory> } = {}) {
  return function HostDesktop(p: { target: Ref }) {
    const id = p.target.id
    const h = ctx.api.host(id)
    const name = p.target.label ?? id
    const reachable = h.reachable()
    const inImmersive = useImmersive(ctx)
    const ports = useLoad(() => (reachable ? h.ports() : Promise.resolve([] as ForwardPort[])), [id, reachable])
    const readText = async (rel: string) => {
      try {
        const base = (await h.status()).roots[0]?.path
        return base ? new TextDecoder().decode((await h.read(`${base}/${rel}`)).data) : undefined
      } catch {
        return undefined
      }
    }
    const credential = useLoad(
      async () => (reachable ? parseCredential((await readText(DESKTOP_CREDENTIAL)) ?? "") : undefined),
      [id, reachable],
    )
    const act = useAction(ctx)
    const add = () =>
      act.run("Adding the shared desktop", async () => {
        const ok = await ctx.ui.confirm({
          title: `Add the shared desktop to ${name}?`,
          body: `This adds ${DESKTOP_FEATURE} to the host's profile and applies it.`,
          confirm: "Add and apply",
        })
        if (!ok) return
        const j = await addDesktop(ctx, id)
        ctx.ui.toast({
          title: "Applying the profile",
          tone: "info",
          action: { label: "Follow", run: () => ctx.ui.nav.open({ kind: kinds.job, id: j.id, label: j.kind }) },
        })
      })

    const cred = credential.value()
    const [details, setDetails] = useState(false)

    return (
      <Page label="Remote desktop" fill>
        <Loading data={ports} what="the host's ports">
          {(list) => {
            const vnc = list.find((x) => x.protocol === "vnc")
            const rdp = list.find((x) => x.protocol === "rdp")
            // RDP and the ports are the console's detail, behind the head's menu: the immersive renderer shows the
            // desktop only.
            const more: ActionItem[] =
              (rdp || list.length > 0) && !inImmersive
                ? [{ label: "Connection details", icon: "info", group: "details", run: () => setDetails(true) }]
                : []
            return (
              <>
                {vnc ? (
                  inImmersive ? (
                    <DesktopView ctx={ctx} host={id} name={name} port={vnc.port} rfb={opts.rfb} compact />
                  ) : (
                    <DesktopView ctx={ctx} host={id} name={name} port={vnc.port} rfb={opts.rfb} more={more} />
                  )
                ) : (
                  <Empty icon="overview" title="No shared desktop">
                    <div className="rk-row rk-row--center">
                      <Button variant="primary" busy={act.busy()} disabled={!reachable} onClick={() => void add()}>
                        Add it to the profile
                      </Button>
                      <Button onClick={() => ctx.ui.nav.setPage(`${ctx.ns}.host.profile`)}>Open the profile</Button>
                    </div>
                  </Empty>
                )}
                {!vnc && more.length > 0 ? <PageHead actions={more} label="Desktop actions" /> : null}
                <Dialog open={details} onClose={() => setDetails(false)} title="Connection details" size="md">
                  <div className="rk-stack rk-stack--loose">
                    {rdp ? (
                      <Section title="RDP">
                        {cred ? (
                          <Props
                            items={[
                              { label: "Username", value: cred.username, mono: true },
                              { label: "Password", value: `in the agent's ~/${DESKTOP_CREDENTIAL}` },
                            ]}
                          />
                        ) : null}
                        <CopyBlock text={`rookery desktop ${name}`} label="Command" />
                      </Section>
                    ) : null}
                    {list.length > 0 ? (
                      <Section title="Ports">
                        <Props
                          items={list.map((x) => ({
                            label: String(x.port),
                            value: `${x.label} (${x.protocol}${x.feature ? `, ${x.feature}` : ""})`,
                          }))}
                        />
                        {list.slice(0, 1).map((x) => (
                          <CopyBlock key={x.port} text={`rookery forward ${name} ${x.name}`} label="Command" />
                        ))}
                      </Section>
                    ) : null}
                  </div>
                </Dialog>
              </>
            )
          }}
        </Loading>
      </Page>
    )
  }
}
