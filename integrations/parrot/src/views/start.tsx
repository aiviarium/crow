// Starting a session: the machine, the folder, the agent with its model, effort and mode, and a first message. Opened
// from a sessions list (a project's starts it in that project) and drawn in the list's layer.

import type { Provider, Session } from "@aiviarium/parrot-api"
import {
  Button,
  Callout,
  type Cell,
  Combobox,
  cell,
  Dialog,
  Field,
  type HubPrefs,
  LoadState,
  type Ref,
  Select,
  StoreHub,
  Switch,
  TextArea,
  TextField,
  useCell,
  useVersion,
} from "@crow/kit"
import { type ReactNode, useEffect, useId, useState } from "react"
import { accountOf, automationFor, automationTerms, ownerOf } from "../accounts"
import { type Checkouts, hasAbility } from "../checkout"
import { busy as working } from "../format"
import { asParrotError, compatNote, describe } from "../hub"
import { folderName, PROJECT_LABEL, sessionRef } from "../names"
import { effortsFor, type Providers, pick } from "../providers"
import type { SessionsCtx } from "./sessions"

/** What the dialog starts: from which list, and in which project. */
export interface StartAsk {
  from: string
  project?: Ref
  /** The machine's facet and the agent to begin with, when the start comes from a place that picked them. */
  machine?: string
  provider?: string
}

/** What the views share: the sessions, each machine's agents, and the start asked for. */
export interface AgentsCtx extends SessionsCtx {
  providers: Providers
  checkouts: Checkouts
  /** The hub's keeper of a person's preferences, once the shell offers it. */
  prefs: () => HubPrefs | undefined
  starting: Cell<StartAsk | undefined>
  drawn: Drawn
  /** Opens the machine's host page where its agents are fixed, when the console that has it is on the page. */
  openAgents(machine: string): (() => void) | undefined
  /** The person's principal, once the console that knows them is on the page. */
  me(): string | undefined
  /** A person's name from their principal, as far as it is known. */
  person(principal: string): string
}

export const startCell = () => cell<StartAsk | undefined>(undefined)

/** What the person picked last, so the next start begins there. Kept per device; a browser may refuse storage. */
interface Last {
  machine?: string
  provider?: string
  model?: string
  effort?: string
  mode?: string
  /** The folder last started in, by machine and project (folderKey). */
  folders?: Record<string, string>
}

const LAST_KEY = "parrot.agents.start"

function readLast(): Last {
  try {
    return JSON.parse(localStorage.getItem(LAST_KEY) ?? "{}") as Last
  } catch {
    return {}
  }
}

function writeLast(l: Last) {
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify(l))
  } catch {
    // Only a convenience.
  }
}

/** The folders sessions worked in on a machine, the most recent first; a project's own first when there is one. */
export function knownFolders(ctx: SessionsCtx, facet: string, project?: Ref): string[] {
  const listed = ctx.directory.all().filter((l) => l.machine.facet === facet)
  const inProject = project ? listed.filter((l) => l.session.labels[PROJECT_LABEL] === project.id) : []
  const out: string[] = []
  for (const l of [...inProject, ...listed]) {
    const f = l.session.workspace.root ?? l.session.workspace.path
    if (!out.includes(f)) out.push(f)
  }
  return out
}

/**
 * Where a new worktree of a checkout goes by default: beside it, named for the branch (`/srv/game` and
 * `feature/water` give `/srv/game-feature-water`). The person can type another.
 */
export function worktreePath(folder: string, branch: string): string {
  const slug = branch
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[-.]+|-+$/g, "")
  return `${folder.trim().replace(/\/+$/, "")}${slug ? `-${slug}` : ""}`
}

/** Where the last folder is kept: a machine's, or a project's on a machine. */
export const folderKey = (machine: string, project?: Ref) => (project ? `${machine}#${project.id}` : machine)

/** The values the dialog starts with: what was picked last where it still fits. */
export function startDefaults(ctx: SessionsCtx, ask: StartAsk, last: Last = readLast()) {
  const machines = ctx.directory.machines()
  const machine =
    machines.find((m) => m.facet === ask.machine)?.facet ??
    machines.find((m) => m.facet === last.machine)?.facet ??
    machines[0]?.facet ??
    ""
  const folders = machine ? knownFolders(ctx, machine, ask.project) : []
  const folder = last.folders?.[folderKey(machine, ask.project)] ?? folders[0] ?? ""
  return { machine, folder }
}

interface Settings {
  provider?: string
  model?: string
  effort?: string
  mode?: string
}

/** The agent's settings, kept where the agent offers them and its defaults elsewhere. */
export function settingsFor(p: Provider, want: Settings): Settings {
  const model = pick(p.models, want.model, p.defaultModel)
  return {
    provider: p.id,
    model,
    effort: pick(effortsFor(p, model), want.effort, p.defaultEffort),
    mode: pick(p.modes, want.mode, p.defaultMode),
  }
}

/** Why an agent can't start sessions, in words a person acts on. */
export function notReady(p: Pick<Provider, "status" | "detail">): string {
  switch (p.status) {
    case "signedOut":
      return "Signed out"
    case "missing":
      return "Not installed"
    default:
      return p.detail ?? String(p.status)
  }
}

const choicesOf = (list: readonly { id: string; label: string }[]) => list.map((c) => ({ value: c.id, label: c.label }))

const askKey = (from: string, project?: Ref) => `${from}\u0000${project?.id ?? ""}`

/**
 * The layers that could draw the dialog. A list may be drawn twice at once (the side bar and an editor), each with its
 * layer: the first drawn for the ask draws the dialog, so it opens once.
 */
export class Drawn {
  private readonly hub = new StoreHub()
  private list: { token: symbol; key: string }[] = []
  readonly subscribe = this.hub.subscribe
  readonly version = this.hub.version

  add(token: symbol, key: string): () => void {
    this.list = [...this.list, { token, key }]
    this.hub.notify()
    return () => {
      this.list = this.list.filter((x) => x.token !== token)
      this.hub.notify()
    }
  }

  first(key: string): symbol | undefined {
    return this.list.find((x) => x.key === key)?.token
  }
}

/** The dialog, drawn in a sessions list's layer: open while that list asked for it. */
export function StartDialog(p: { ctx: AgentsCtx; from: string; project?: Ref }): ReactNode {
  const { ctx } = p
  const ask = useCell(ctx.starting)
  const key = askKey(p.from, p.project)
  const [token] = useState(() => Symbol("start"))
  useEffect(() => ctx.drawn.add(token, key), [ctx.drawn, token, key])
  useVersion(ctx.drawn)
  const open = !!ask && askKey(ask.from, ask.project) === key && ctx.drawn.first(key) === token
  return (
    <Dialog
      open={open}
      onClose={() => ctx.starting.set(undefined)}
      title={ask?.project?.label ? `New session in ${ask.project.label}` : "New session"}
    >
      {open ? <StartForm ctx={ctx} ask={ask} /> : null}
    </Dialog>
  )
}

/** What a manager does to fix an account that is another person's: the Agents page of the machine, where a key is set up. */
function useFixAccount(ctx: AgentsCtx, machine: string, wanted: boolean): (() => void) | undefined {
  const [fix, setFix] = useState<(() => void) | undefined>()
  useEffect(() => {
    setFix(undefined)
    if (!wanted || !machine || !ctx.fixAccount) return
    let live = true
    ctx
      .fixAccount(machine)
      .then((f) => live && setFix(() => f))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [ctx, machine, wanted])
  return fix
}

/** The button that closes the dialog and opens where an API key is set up, for a manager. */
function keyButton(ctx: AgentsCtx, fix: (() => void) | undefined): ReactNode {
  if (!fix) return undefined
  return (
    <Button
      size="sm"
      onClick={() => {
        ctx.starting.set(undefined)
        fix()
      }}
    >
      Set up an API key
    </Button>
  )
}

function StartForm(p: { ctx: AgentsCtx; ask: StartAsk }): ReactNode {
  const { ctx, ask } = p
  useVersion(ctx.directory)
  useVersion(ctx.providers)
  const id = useId()
  const [last] = useState(readLast)
  const [start] = useState(() => startDefaults(ctx, ask, last))
  const [machine, setMachine] = useState(start.machine)
  const [folder, setFolder] = useState(start.folder)
  const [want, setWant] = useState<Settings>({
    provider: ask.provider ?? last.provider,
    model: last.model,
    effort: last.effort,
    mode: last.mode,
  })
  const [message, setMessage] = useState("")
  const [problem, setProblem] = useState<string>()
  // What fixes a refusal that comes from the account: set when a manager may open the Agents page for it.
  const [denied, setDenied] = useState(false)
  // No one watches the session; on a subscription that its owner may choose to use, they say so.
  const [unattended, setUnattended] = useState(false)
  const [chosen, setChosen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [branch, setBranch] = useState<"current" | "new" | "worktree">("current")
  const [branchName, setBranchName] = useState("")
  // The worktree's folder as typed; until then it follows the folder and the branch name.
  const [worktreeTyped, setWorktreeTyped] = useState<string>()

  const machines = ctx.directory.machines()
  const entry = machine ? ctx.providers.of(machine) : undefined
  const ready = (entry?.list ?? []).filter((x) => x.status === "ready")
  const waiting = (entry?.list ?? []).filter((x) => x.status !== "ready")
  const openAgents = machine ? ctx.openAgents(machine) : undefined
  const fixAgents = openAgents ? (
    <Button
      size="sm"
      onClick={() => {
        ctx.starting.set(undefined)
        openAgents()
      }}
    >
      Fix on the Agents page
    </Button>
  ) : undefined
  const provider = ready.find((x) => x.id === want.provider) ?? ready[0]
  const settings = provider ? settingsFor(provider, want) : {}
  const owner = ownerOf(provider)
  const me = ctx.me()
  const automation = unattended ? automationFor(provider, me) : "free"
  // A start that the terms or the account rule out is not offered: the service would refuse it.
  const blocked = automation === "blocked" || (automation === "choice" && !chosen)
  const fixKey = useFixAccount(ctx, machine, denied || automation === "blocked")
  const folders = machine ? knownFolders(ctx, machine, ask.project) : []
  const folderBad = folder.trim() !== "" && !folder.trim().startsWith("/")
  // Only a checkout a session worked in is asked about: a folder typed on the way is not read for each key.
  const known = folders.includes(folder.trim())
  const checkout = ctx.checkouts.of(machine, known ? folder.trim() : undefined)
  const canBranch = hasAbility(checkout.info, "branches") && hasAbility(checkout.info, "workingCopy")
  const canWorktree = hasAbility(checkout.info, "worktrees")
  const newBranch = canBranch && branch === "new"
  const newWorktree = canWorktree && branch === "worktree"
  const worktreeFolder = worktreeTyped ?? worktreePath(folder, branchName)
  const sharing = ctx.directory
    .all()
    .filter((l) => l.machine.facet === machine && (l.session.workspace.root ?? l.session.workspace.path) === folder.trim())
    .some((l) => working(l.session))

  const submit = async () => {
    if (busy || !provider || !machine) return
    const cwd = folder.trim()
    if (!cwd.startsWith("/")) {
      setProblem("The folder must be an absolute path.")
      return
    }
    if ((newBranch || newWorktree) && !branchName.trim()) {
      setProblem("The new branch needs a name.")
      return
    }
    if (newWorktree && !worktreeFolder.trim().startsWith("/")) {
      setProblem("The worktree's folder must be an absolute path.")
      return
    }
    setBusy(true)
    setProblem(undefined)
    setDenied(false)
    try {
      // A worktree is a checkout of its own: the session works there, and the folder it was made from is left as it is.
      let where = cwd
      if (newWorktree) {
        const vcs = ctx.hub.host(machine).vcs
        if (!vcs) throw new Error("The machine has no version control provider")
        const made = await vcs.addWorktree(cwd, { path: worktreeFolder.trim(), branch: branchName.trim(), create: true })
        where = made.path
        ctx.checkouts.refresh(machine, cwd)
      }
      if (newBranch) {
        const vcs = ctx.hub.host(machine).vcs
        if (!vcs) throw new Error("The machine has no version control provider")
        await vcs.createBranch(cwd, branchName.trim(), { switchTo: true })
        ctx.checkouts.refresh(machine, cwd)
      }
      const s: Session = await ctx.hub.client(machine).call("Sessions.start", {
        provider: provider.id,
        cwd: where,
        model: settings.model,
        effort: settings.effort,
        mode: settings.mode,
        labels: ask.project ? { [PROJECT_LABEL]: ask.project.id } : undefined,
        prompt: message.trim() ? { text: message.trim() } : undefined,
        ...(unattended ? { unattended: true, ...(automation === "choice" && chosen ? { accountChosen: true } : {}) } : {}),
      })
      writeLast({ ...settings, machine, folders: { ...last.folders, [folderKey(machine, ask.project)]: cwd } })
      ctx.starting.set(undefined)
      ctx.ui.nav.open(sessionRef(ctx.ns, machine, s), { from: ask.from })
    } catch (e) {
      const err = asParrotError(e)
      // An account that is another person's is refused in the service's words, which name whose it is.
      setProblem(err.code === "permission_denied" ? err.message : describe(e))
      setDenied(err.code === "permission_denied")
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="pa-start"
      onSubmit={(ev) => {
        ev.preventDefault()
        void submit()
      }}
    >
      {ctx.directory.problems().map((p) => {
        const note = compatNote(p)
        return (
          <Callout key={`${p.contract} ${p.have}`} tone={note.tone}>
            {note.text}
          </Callout>
        )
      })}
      {machines.length > 1 ? (
        <Field label="Machine" for={`${id}-machine`}>
          <Select
            id={`${id}-machine`}
            value={machine}
            onChange={(m) => {
              // Another machine has folders of its own: start in the one used there.
              setMachine(m)
              setFolder(startDefaults(ctx, { ...ask, machine: undefined }, { ...last, machine: m }).folder)
            }}
            options={machines.map((m) => ({ value: m.facet, label: m.label }))}
          />
        </Field>
      ) : null}
      <Field label="Folder" for={`${id}-folder`} required error={folderBad ? "An absolute path." : undefined}>
        <Combobox
          id={`${id}-folder`}
          value={folder}
          onChange={setFolder}
          allowCustom
          placeholder="/home/you/project"
          options={folders.map((f) => ({ value: f, label: f }))}
          invalid={folderBad}
        />
      </Field>
      {canBranch || canWorktree ? (
        <Field label="Branch" for={`${id}-branch`}>
          <Select
            id={`${id}-branch`}
            value={branch}
            onChange={(v) => setBranch(v as "current" | "new" | "worktree")}
            options={[
              { value: "current", label: checkout.branch ? `Stay on ${checkout.branch}` : "Stay on the current branch" },
              ...(canBranch ? [{ value: "new", label: "New branch…" }] : []),
              ...(canWorktree ? [{ value: "worktree", label: "New worktree…" }] : []),
            ]}
          />
        </Field>
      ) : null}
      {newBranch || newWorktree ? (
        <Field label="Branch name" for={`${id}-branch-name`} required>
          <TextField id={`${id}-branch-name`} value={branchName} onChange={setBranchName} placeholder="feature/name" />
        </Field>
      ) : null}
      {newWorktree ? (
        <Field label="Worktree folder" for={`${id}-worktree`} required>
          <TextField
            id={`${id}-worktree`}
            value={worktreeFolder}
            onChange={setWorktreeTyped}
            placeholder="/home/you/project-feature"
          />
        </Field>
      ) : null}
      {newBranch && sharing ? (
        <Callout tone="warn" title="Another session works in this folder">
          The checkout switches to the new branch under it too.
        </Callout>
      ) : null}
      {entry?.error && !entry.list ? (
        <LoadState what="the agents" error={entry.error} retry={machine ? () => void ctx.providers.reload(machine) : undefined} />
      ) : entry?.list && !ready.length ? (
        <Callout tone="warn" title="No agent can start here" actions={fixAgents}>
          {(entry.list ?? []).map((x) => `${x.label}: ${notReady(x)}`).join("\n") || "None is installed."}
        </Callout>
      ) : waiting.length ? (
        <Callout tone="info" title="Not ready" actions={fixAgents}>
          {waiting.map((x) => `${x.label}: ${notReady(x)}`).join("\n")}
        </Callout>
      ) : null}
      {provider && (ready.length > 1 || owner) ? (
        <Field
          label="Agent"
          for={`${id}-agent`}
          help={owner ? `Runs on ${accountOf(owner, me, ctx.person)}. Only they run sessions on it.` : undefined}
        >
          {ready.length > 1 ? (
            <Select
              id={`${id}-agent`}
              value={provider.id}
              onChange={(v) => setWant({ ...want, provider: v })}
              options={ready.map((x) => ({ value: x.id, label: x.label }))}
            />
          ) : (
            <span id={`${id}-agent`}>{provider.label}</span>
          )}
        </Field>
      ) : null}
      {provider ? (
        <div className="pa-start__row">
          {provider.models.length ? (
            <Field label="Model" for={`${id}-model`}>
              <Select
                id={`${id}-model`}
                value={settings.model ?? ""}
                onChange={(v) => setWant({ ...want, model: v })}
                options={choicesOf(provider.models)}
              />
            </Field>
          ) : null}
          {effortsFor(provider, settings.model).length ? (
            <Field label="Effort" for={`${id}-effort`}>
              <Select
                id={`${id}-effort`}
                value={settings.effort ?? ""}
                onChange={(v) => setWant({ ...want, effort: v })}
                options={choicesOf(effortsFor(provider, settings.model))}
              />
            </Field>
          ) : null}
          {provider.modes.length ? (
            <Field label="Mode" for={`${id}-mode`}>
              <Select
                id={`${id}-mode`}
                value={settings.mode ?? ""}
                onChange={(v) => setWant({ ...want, mode: v })}
                options={choicesOf(provider.modes)}
              />
            </Field>
          ) : null}
        </div>
      ) : null}
      {provider ? (
        <Switch
          id={`${id}-unattended`}
          checked={unattended}
          onChange={(v) => {
            setUnattended(v)
            setChosen(false)
          }}
          label="Unattended: no one watches it, and it runs on an API key"
        />
      ) : null}
      {provider && automation !== "free" ? (
        <Callout
          tone="warn"
          title={automation === "choice" ? `Run on your ${provider.label} subscription?` : "Unattended needs an API key here"}
          actions={automation === "blocked" ? keyButton(ctx, fixKey) : undefined}
        >
          {automationTerms(provider)}
        </Callout>
      ) : null}
      {automation === "choice" ? (
        <Switch id={`${id}-chosen`} checked={chosen} onChange={setChosen} label="Run it on my subscription" />
      ) : null}
      <Field label="First message" for={`${id}-message`}>
        <TextArea
          id={`${id}-message`}
          value={message}
          onChange={setMessage}
          rows={3}
          autoResize
          placeholder={folder ? `What to do in ${folderName(folder)}` : undefined}
          onSubmit={() => void submit()}
        />
      </Field>
      {problem ? (
        <Callout tone="danger" title="The session did not start" actions={denied ? keyButton(ctx, fixKey) : undefined}>
          {problem}
        </Callout>
      ) : null}
      <div className="pa-start__actions">
        <Button onClick={() => ctx.starting.set(undefined)}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={busy || !provider || !folder.trim() || blocked}>
          {busy ? "Starting…" : "Start"}
        </Button>
      </div>
    </form>
  )
}
