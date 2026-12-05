// The parts the repository screens share: statuses and runs drawn from their data, the form of a plugin's action,
// diffs, and the locks of a repository.

import type { Repository, SourceAction, SourceStatus, SourceTarget, VcsFileDiff, VcsLock } from "@crow/console/api"
import { ago } from "@crow/console/format"
import { useLoad } from "@crow/console/load"
import { fromValueMap } from "@crow/console/value"
import { Badge, Button, CodeBlock, Dialog, Empty, Form, openWeb, type RowItem, Rows, State, webUrl } from "@crow/kit"
import { DiffFiles, parsePatch, type FileDiff as UiFileDiff } from "@crow/ui/code"
import { useMemo, useState } from "react"
import type { Ctx } from "../ctx"
import { usePeopleList } from "./issues"
import type { Run, SourcesStore } from "./sources-store"
import { actionFields, actionInput, locksByPath, statusName, statusTone, statusWord } from "./vcs"

/** What the repository screens work with: the console, the store, and running an action of a plugin. */
export interface Env {
  ctx: Ctx
  store: SourcesStore
  /** Asks to run an action on a target: its form (if it has one) is drawn by the console's layer. */
  run: (a: SourceAction, t: SourceTarget, category?: "open" | "merged" | "closed") => void
}

/** A status's output, in a dialog of its own. */
function OutputDialog(p: { status: SourceStatus | undefined; onClose: () => void }) {
  return (
    <Dialog open={!!p.status} onClose={p.onClose} title={p.status ? statusName(p.status) : ""} size="lg">
      {p.status ? <CodeBlock code={p.status.log ?? ""} title="Output" lineNumbers={false} maxHeight="60vh" /> : null}
    </Dialog>
  )
}

/**
 * Statuses of a target, as plugins set them: a name, its words, and where it stands. A plugin's check or queue needs
 * no code here: its tone follows its state, its summary is a line, and the output and details are what it supplied.
 */
export function Statuses(p: { statuses: readonly SourceStatus[]; label?: string }) {
  const [showing, setShowing] = useState<SourceStatus>()
  if (p.statuses.length === 0) return null
  const items: RowItem[] = p.statuses.map((s) => {
    const details = webUrl(s.detailsUrl)
    return {
      id: `${s.namespace}/${s.name}`,
      label: statusName(s),
      sub: s.summary || undefined,
      tone: statusTone(s.state),
      end: <State tone={statusTone(s.state)}>{statusWord(s.state)}</State>,
      menu: [
        ...(details ? [{ label: "Open details", icon: "external-link", run: () => void openWeb(details) }] : []),
        ...(s.log ? [{ label: "Show output", icon: "scroll-text", run: () => setShowing(s) }] : []),
      ],
      onOpen: s.log ? () => setShowing(s) : details ? () => void openWeb(details) : undefined,
    }
  })
  return (
    <>
      <Rows items={items} label={p.label ?? "Statuses"} />
      <OutputDialog status={showing} onClose={() => setShowing(undefined)} />
    </>
  )
}

/** The runs of actions this console asked for: pending until the plugin answers, then how it went. */
export function Runs(p: { runs: readonly Run[]; target?: SourceTarget }) {
  const shown = p.target
    ? p.runs.filter(
        (r) =>
          r.target.repository === p.target?.repository &&
          r.target.kind === p.target?.kind &&
          r.target.change === p.target?.change,
      )
    : p.runs
  if (shown.length === 0) return null
  const items: RowItem[] = shown.map((r) => ({
    id: r.id,
    label: r.label,
    sub: r.message || ago(r.resolvedAt ?? r.at),
    tone: r.state === "failed" ? "danger" : r.state === "succeeded" ? "ok" : "warn",
    end: (
      <State tone={r.state === "failed" ? "danger" : r.state === "succeeded" ? "ok" : "warn"}>
        {r.state === "pending" ? "Running" : r.state === "succeeded" ? "Done" : "Failed"}
      </State>
    ),
  }))
  return <Rows items={items} label="Runs" />
}

/** The form an action declared, drawn as any form is, and sent to its plugin on submit. */
export function ActionDialog(p: {
  env: Env
  running: { action: SourceAction; target: SourceTarget } | undefined
  branches: readonly string[]
  onClose: () => void
}) {
  const { ctx, store } = p.env
  const people = usePeopleList(ctx)
  const a = p.running?.action
  const fields = useMemo(
    () =>
      a
        ? actionFields(a, {
            branches: p.branches,
            people,
          })
        : [],
    [a, p.branches, people],
  )
  return (
    <Dialog open={!!p.running} onClose={p.onClose} title={a?.label ?? ""} description={a?.confirm ?? a?.help}>
      {p.running && a ? (
        <Form
          key={`${a.namespace}/${a.id}`}
          fields={fields}
          submit={a.label}
          onSubmit={async (v) => {
            await store.invoke(a, p.running!.target, actionInput(fields, v))
            p.onClose()
          }}
        />
      ) : null}
    </Dialog>
  )
}

/** A repository's file diffs in the shared diff view: unified or side by side, with what has no patch listed under it. */
export function Diff(p: { files: readonly VcsFileDiff[]; empty?: string }) {
  const parsed = useMemo(() => diffFilesOf(p.files), [p.files])
  const left = p.files.filter((f) => f.binary || f.truncated || !f.patch)
  if (p.files.length === 0) return <Empty icon="file" title={p.empty ?? "No changes"} />
  return (
    <div className="rk-src-diff">
      {parsed.length ? <DiffFiles files={parsed} /> : null}
      {left.length ? (
        <Rows
          label="Files without a diff"
          items={left.map((f) => ({
            id: f.path,
            label: f.path,
            icon: "file",
            end: <Badge>{f.binary ? "Binary" : f.truncated ? "Too big to show" : "No changes"}</Badge>,
          }))}
        />
      ) : null}
    </div>
  )
}

/** The diff view's files from a provider's: each patch parsed, the paths from the provider's data. */
export function diffFilesOf(files: readonly VcsFileDiff[]): UiFileDiff[] {
  const out: UiFileDiff[] = []
  for (const f of files) {
    if (!f.patch || f.binary) continue
    const hunks = parsePatch(
      f.patch.includes("@@") && !/^(diff |--- )/m.test(f.patch)
        ? `--- a/${f.from ?? f.path}\n+++ b/${f.path}\n${f.patch}`
        : f.patch,
    )
    for (const h of hunks)
      out.push({
        ...h,
        oldPath: f.kind === "added" ? "/dev/null" : (f.from ?? f.path),
        newPath: f.kind === "deleted" ? "/dev/null" : f.path,
      })
  }
  return out
}

/** The locks of a repository whose provider has them, by path; none otherwise. */
export function useLocks(env: Env, repo: Repository, has: boolean, rev: number) {
  const locks = useLoad(
    async (): Promise<VcsLock[]> => (has ? await env.ctx.api.vcs(repo.provider, repo.locator).locks() : []),
    [repo.id, has, rev],
  )
  const list = locks.value() ?? []
  return { list, byPath: locksByPath(list), reload: locks.reload, loading: locks.loading() }
}

/** The plain values of an event's data, for a link or a number a plugin gave. */
export const dataOf = (data: Parameters<typeof fromValueMap>[0]) => fromValueMap(data)

/** A button that runs something and is busy while it does. */
export function Act(p: {
  children: string
  icon?: string
  run: () => Promise<unknown>
  variant?: "primary" | "danger" | "default" | "ghost"
}) {
  const [busy, setBusy] = useState(false)
  return (
    <Button
      icon={p.icon}
      variant={p.variant}
      busy={busy}
      onClick={() => {
        setBusy(true)
        void p.run().finally(() => setBusy(false))
      }}
    >
      {p.children}
    </Button>
  )
}
