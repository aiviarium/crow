// The server: the version of Rookery it runs, the newest release and what would stop an upgrade to it, the upgrade
// itself with its log and how it came out, and the web build the hub serves.

import type { ReleaseBlocker, ServerInfo, ServerUpgrade, WebInfo } from "@crow/console/api"
import { CompatNotes, type Ctx, crow, Lines, Loading, Missing, Page, Section, useAction } from "@crow/console/common"
import { ago, bytes, when } from "@crow/console/format"
import { useLoad } from "@crow/console/load"
import { asRpcError, Code } from "@crow/console/rpc"
import type { ActionItem, Tone } from "@crow/kit"
import { Actions, Badge, Button, Callout, Empty, LogViewer, Props, Rows, Switch } from "@crow/kit"
import { useEffect, useRef } from "react"
import { useFollowJob } from "./flows"

/** How often the page reads the server again while an upgrade runs: the server restarts, and the hub comes back. */
export const UPGRADE_POLL_MS = 3_000

/** Where Crow's releases keep their web builds, as `crow-web-<version>.tar.gz` with a `.sha256` beside it. */
export const CROW_RELEASES = "https://github.com/aiviarium/crow/releases/download"

/** A release version: three numbers and an optional pre-release, not a dev build's `0.0.0-dev+<commit>`. */
const isRelease = (v: string) => /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(v) && !v.startsWith("0.0.0-")

/** The web build of a Crow release, for a hub's web source; undefined for a build that is not a release. */
export function crowWebUrl(version: string): string | undefined {
  const v = version.replace(/^v/, "")
  return isRelease(v) ? `${CROW_RELEASES}/v${v}/crow-web-${v}.tar.gz` : undefined
}

/** The Crow release a web build came from, by the name of its archive; undefined for any other origin. */
export function crowOf(origin: string | undefined): string | undefined {
  return origin?.match(/crow-web-(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\.tar\.gz$/)?.[1]
}

const upgradeTone = (s: ServerUpgrade["state"]): Tone =>
  s === "done" ? "ok" : s === "running" || s === "restarting" ? "info" : s === "rolledBack" ? "warn" : "danger"

const upgradeWords: Record<string, string> = {
  running: "running",
  restarting: "restarting",
  done: "done",
  rolledBack: "rolled back",
  failed: "failed",
}

/** Whether an upgrade is still going on. A state the console does not know counts as failed, so as over. */
const going = (u: ServerUpgrade | undefined) => u?.state === "running" || u?.state === "restarting"

/** What stops an upgrade to a release, as the title over its blockers. */
export function blockedTitle(latest: string, blockers: readonly ReleaseBlocker[]): string {
  const plugins = new Set(blockers.filter((b) => b.plugin).map((b) => b.plugin))
  if (!plugins.size) return `Rookery ${latest} can't be checked against the installed plugins`
  return plugins.size === 1
    ? `Rookery ${latest} would break an installed plugin`
    : `Rookery ${latest} would break ${plugins.size} installed plugins`
}

/** The server's page, under the hub's heading in Settings. */
export function serverPage(ctx: Ctx) {
  function UpgradeLog(p: { job: string }) {
    const follow = useFollowJob(ctx)
    const { start } = follow
    useEffect(() => start(p.job), [p.job, start])
    const log = follow.state()?.log ?? []
    return (
      <LogViewer
        label="Upgrade log"
        title="Log"
        entries={log.map((l) => ({ id: l.seq, text: l.text, at: l.at, level: l.level }))}
        timestamps
        empty="No log lines yet"
      />
    )
  }

  function LastUpgrade(p: { upgrade: ServerUpgrade }) {
    const u = p.upgrade
    return (
      <Section
        title="Last upgrade"
        sub={`${u.from} to ${u.to}`}
        end={<Badge tone={upgradeTone(u.state)}>{upgradeWords[u.state] ?? u.state}</Badge>}
      >
        {u.state === "rolledBack" ? (
          <Callout tone="warn" title={`Rolled back to ${u.from}`}>
            {u.message}
          </Callout>
        ) : u.state !== "done" && !going(u) ? (
          <Callout tone="danger" title={`The upgrade to ${u.to} failed`}>
            {u.message}
          </Callout>
        ) : null}
        <Props
          items={[
            { label: "When", value: `${when(u.at)} (${ago(u.at)})` },
            ...(u.message && (u.state === "done" || going(u)) ? [{ label: "Last step", value: u.message }] : []),
          ]}
        />
        {going(u) && u.job ? <UpgradeLog job={u.job} /> : null}
      </Section>
    )
  }

  function Server(p: { info: ServerInfo; admin: boolean; reload: () => Promise<void>; set: (i: ServerInfo) => void }) {
    const act = useAction(ctx)
    const i = p.info
    const r = i.release
    const blockers = r.newer ? (r.blockers ?? []) : []
    const canGo = p.admin && r.newer && !!i.canUpgrade && !going(i.upgrade)
    const upgrade = (force: boolean) =>
      act.run("Upgrading", async () => {
        try {
          // Rookery picks the newest release; going ahead despite blockers names the release they were found for.
          await ctx.api.server.upgrade(force ? { version: r.latest, force } : {})
        } finally {
          await p.reload()
        }
      })
    const upgradeAnyway = async () => {
      const ok = await ctx.ui.confirm({
        title: `Upgrade to ${r.latest} anyway?`,
        body: "The plugins above stop working until their sources offer a release that works with it.",
        confirm: "Upgrade anyway",
        danger: true,
      })
      if (ok) await upgrade(true)
    }
    const actions: ActionItem[] = p.admin
      ? [
          ...(canGo && !blockers.length
            ? [{ label: `Upgrade to ${r.latest}`, icon: "download", primary: true, run: () => void upgrade(false) }]
            : []),
          {
            label: "Check for a release",
            icon: "refresh",
            run: () => void act.run("Checking for a release", async () => p.set(await ctx.api.server.checkRelease())),
          },
        ]
      : []
    return (
      <Section
        title="Rookery"
        sub={`${i.os}/${i.arch}`}
        end={actions.length ? <Actions label="Server actions" items={actions} /> : null}
      >
        {r.problem ? (
          <Callout tone="warn" title="The last release check failed">
            {r.problem}
          </Callout>
        ) : null}
        {r.newer && blockers.length ? (
          <Callout
            tone="danger"
            title={blockedTitle(r.latest ?? "", blockers)}
            actions={
              canGo ? (
                <Button variant="danger" busy={act.busy()} onClick={() => void upgradeAnyway()}>
                  Upgrade anyway
                </Button>
              ) : null
            }
          >
            <Lines items={blockers.map((b) => b.message)} />
          </Callout>
        ) : r.newer ? (
          <Callout tone="info" title={`Rookery ${r.latest} is available`}>
            {i.canUpgrade ? null : "This server was installed by an earlier release and can't upgrade itself yet."}
          </Callout>
        ) : null}
        <Props
          items={[
            { label: "Version", value: i.version, mono: true },
            {
              label: "Newest release",
              value: r.latest ? (
                r.notes ? (
                  <a href={r.notes} target="_blank" rel="noreferrer">
                    {r.latest}
                  </a>
                ) : (
                  r.latest
                )
              ) : (
                "not known yet"
              ),
              help: r.checkedAt ? `Checked ${ago(r.checkedAt)} at ${r.source}` : r.source,
            },
            {
              label: "Upgrade by itself",
              value: (
                <Switch
                  checked={i.autoUpgrade}
                  disabled={!p.admin || act.busy()}
                  label={i.autoUpgrade ? "On" : "Off"}
                  onChange={(on) => void act.run("Changing it", async () => p.set(await ctx.api.server.setAutoUpgrade(on)))}
                />
              ),
            },
          ]}
        />
      </Section>
    )
  }

  function WebBuild(p: { admin: boolean }) {
    // A server that keeps no web builds (its hub serves a folder of its own, or none) refuses with failed_precondition.
    const web = useLoad(async (): Promise<WebInfo | null> => {
      try {
        return await ctx.api.web.status()
      } catch (e) {
        if (asRpcError(e).code === Code.failedPrecondition) return null
        throw e
      }
    }, [])
    const act = useAction(ctx)
    const picker = useRef<HTMLInputElement>(null)
    const ours = crowWebUrl(crow.version)
    const put = (w: WebInfo) => web.set(w)
    const serveOurs = () =>
      act.run(
        "Fetching the build",
        async () => {
          if (!ours) return
          await ctx.api.web.setSource({ url: ours })
          const w = await ctx.api.web.check()
          put(w.candidate && !w.candidate.current ? await ctx.api.web.accept(w.candidate.digest) : w)
        },
        `The hub serves Crow ${crow.version}`,
      )
    const upload = (f: File) =>
      act.run(
        "Uploading the build",
        async () => put(await ctx.api.web.upload(new Uint8Array(await f.arrayBuffer()))),
        "The hub serves the uploaded build",
      )
    return (
      <Loading data={web} what="the web build">
        {(w) => {
          if (w === null)
            return (
              <Section title="Web build">
                <Empty icon="info" title="This server keeps no web builds" />
              </Section>
            )
          const current = w.versions.find((v) => v.id === w.current)
          const from = crowOf(current?.origin)
          const actions: ActionItem[] = p.admin
            ? [
                ...(ours && from !== crow.version.replace(/^v/, "")
                  ? [{ label: `Use Crow ${crow.version}`, icon: "download", primary: true, run: () => void serveOurs() }]
                  : []),
                ...(w.source
                  ? [
                      {
                        label: "Check the source",
                        icon: "refresh",
                        run: () => void act.run("Checking", async () => put(await ctx.api.web.check())),
                      },
                    ]
                  : []),
                { label: "Upload a build", icon: "upload", run: () => picker.current?.click() },
                ...(w.source
                  ? [
                      {
                        label: "Remove the source",
                        icon: "trash",
                        danger: true,
                        run: () => void act.run("Removing the source", async () => put(await ctx.api.web.removeSource())),
                      },
                    ]
                  : []),
              ]
            : []
          const candidate = w.candidate && !w.candidate.current ? w.candidate : undefined
          return (
            <Section title="Web build" end={actions.length ? <Actions label="Web build actions" items={actions} /> : null}>
              {w.webDir ? (
                <Callout tone="neutral" title={`The hub serves the folder ${w.webDir}`}>
                  The builds below are kept but not served.
                </Callout>
              ) : null}
              {candidate ? (
                <Callout
                  tone={candidate.verified ? "info" : "warn"}
                  title={candidate.verified ? "A newer build was fetched" : "A build was fetched without a checksum"}
                  actions={
                    p.admin ? (
                      <Actions
                        label="Fetched build actions"
                        items={[
                          {
                            label: "Serve it",
                            primary: true,
                            run: () =>
                              void act.run("Serving the build", async () => put(await ctx.api.web.accept(candidate.digest))),
                          },
                        ]}
                      />
                    ) : null
                  }
                >
                  <span className="sp-mono">{candidate.digest.slice(0, 12)}</span> · {bytes(candidate.size)}
                </Callout>
              ) : null}
              <Props
                items={[
                  {
                    label: "Serves",
                    value: current ? (from ? `Crow ${from}` : current.id) : "nothing yet",
                    mono: !!current && !from,
                    help: current ? `${current.origin ?? "uploaded"} · ${ago(current.at)}` : undefined,
                  },
                  { label: "Source", value: w.source?.url ?? "none", mono: !!w.source },
                  { label: "This app", value: `Crow ${crow.version}`, mono: !ours },
                ]}
              />
              {w.versions.length > 1 ? (
                <Rows
                  items={w.versions.map((v) => ({
                    id: v.id,
                    label: crowOf(v.origin) ? `Crow ${crowOf(v.origin)}` : v.id,
                    sub: `${v.origin ?? "uploaded"} · ${bytes(v.size)} · ${ago(v.at)}`,
                    end: v.id === w.current ? <Badge tone="ok">served</Badge> : undefined,
                    menu:
                      p.admin && v.id !== w.current
                        ? [
                            {
                              label: "Serve this build",
                              run: () => void act.run("Switching builds", async () => put(await ctx.api.web.serveVersion(v.id))),
                            },
                          ]
                        : undefined,
                  }))}
                />
              ) : null}
              {p.admin ? (
                <input
                  ref={picker}
                  type="file"
                  accept=".tar.gz,.tgz,application/gzip"
                  hidden
                  aria-label="Web build to upload"
                  onChange={(ev) => {
                    const input = ev.currentTarget
                    const f = input.files?.[0]
                    input.value = ""
                    if (f) void upload(f)
                  }}
                />
              ) : null}
            </Section>
          )
        }}
      </Loading>
    )
  }

  function ServerInner() {
    const info = useLoad(() => ctx.api.server.status(), [])
    const admin = useLoad(async () => (ctx.api.has("magpie.users") ? (await ctx.api.users.me()).admin : true), [])
    const running = going(info.value()?.upgrade)
    // While an upgrade runs the server restarts: read it again on a timer, and as soon as the hub is back.
    useEffect(() => {
      if (!running) return
      const timer = setInterval(() => void info.reload(), UPGRADE_POLL_MS)
      const off = ctx.api.rpc.onChange(() => void info.reload())
      return () => {
        clearInterval(timer)
        off()
      }
    }, [running, info])
    // A refusal for blockers is a toast; the status read after it lists them.
    const reload = () => info.reload()
    return (
      <Page label="Server">
        <CompatNotes api={ctx.api} ifaces={["rookery.server", "rookery.web"]} />
        <Loading data={info} what="the server">
          {(i) => (
            <>
              <Server info={i} admin={admin.value() === true} reload={reload} set={(x) => info.set(x)} />
              {i.upgrade ? <LastUpgrade upgrade={i.upgrade} /> : null}
            </>
          )}
        </Loading>
        {ctx.api.has("rookery.web") ? <WebBuild admin={admin.value() === true} /> : null}
      </Page>
    )
  }

  return function ServerPage() {
    if (!ctx.api.has("rookery.server"))
      return (
        <Page label="Server">
          <Missing api={ctx.api} facet="rookery.server" what="The server's version and upgrades" />
        </Page>
      )
    return <ServerInner />
  }
}
