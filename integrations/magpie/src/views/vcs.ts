// What a repository's abilities mean for the screens: which views it has and what they are called, how statuses and
// changes look, and how a plugin's action becomes a form. Pure, so a Lore-like repository and a git-like one are both
// tested without drawing anything. Nothing here names a provider: revisions and branches are opaque, and every word
// follows the abilities the provider declares.

import type {
  Ability,
  ActionField,
  ChangeCategory,
  ChangeRequest,
  SourceAction,
  SourceEvent,
  SourceStatus,
  SourceTarget,
  StatusState,
  VcsLock,
  VcsPathChange,
  VcsRevision,
  VcsTreeEntry,
  Verdict,
  WorkingState,
} from "@crow/console/api"
import { fromValue } from "@crow/console/value"
import { type FieldSpec, type MenuItem, submenu, type Tone, type TreeNode } from "@crow/kit"

export type ViewId = "files" | "history" | "working" | "refs" | "locks" | "requests" | "activity"

export interface RepoView {
  id: ViewId
  label: string
  icon: string
}

/** The words and switches a repository's abilities give its screens. */
export interface Vocab {
  has: (a: Ability) => boolean
  /** What making a revision is called: a commit that stays local, or a submit that goes to the server. */
  commit: string
  /** What the working copy's changes are called. */
  pending: string
  /** What the list of revisions is called. */
  history: string
  /** A revision's one-word name for a person, where the list says what each is. */
  revision: string
  /** What a branch is called, for a provider that has them. */
  branch: string
}

export function vocabOf(abilities: readonly Ability[]): Vocab {
  const has = (a: Ability) => abilities.includes(a)
  const local = has("localCommits")
  const server = has("serverCommits")
  return {
    has,
    commit: server && !local ? "Submit" : "Commit",
    pending: has("staging") ? "Changes" : "Pending changes",
    history: local ? "Commits" : "History",
    revision: local ? "Commit" : "Revision",
    branch: "Branch",
  }
}

/**
 * The views of a repository, in order: only the ones its provider can fill. Locks come right after the files that
 * they lock, so a repository with them has them as a primary view and not as detail of a file.
 */
export function repoViews(abilities: readonly Ability[]): RepoView[] {
  const v = vocabOf(abilities)
  const out: RepoView[] = [{ id: "files", label: "Files", icon: "folder" }]
  if (v.has("locks")) out.push({ id: "locks", label: "Locks", icon: "lock" })
  if (v.has("workingCopy")) out.push({ id: "working", label: v.pending, icon: "pencil" })
  out.push({ id: "history", label: v.history, icon: "history" })
  if (v.has("branches") || v.has("tags"))
    out.push({
      id: "refs",
      label: v.has("branches") && v.has("tags") ? "Branches and tags" : v.has("branches") ? "Branches" : "Tags",
      icon: "git-branch",
    })
  out.push({ id: "requests", label: "Change requests", icon: "git-pull-request" })
  out.push({ id: "activity", label: "Activity", icon: "activity" })
  return out
}

// ---------- tones ----------

/** A status's tone from where it stands. */
export function statusTone(s: StatusState): Tone {
  switch (s) {
    case "success":
      return "ok"
    case "failure":
    case "error":
      return "danger"
    case "pending":
    case "running":
      return "warn"
    default:
      return "neutral"
  }
}

/** A status's word: its state as people say it. */
export const statusWord = (s: StatusState): string =>
  ({
    pending: "Pending",
    running: "Running",
    success: "Passed",
    failure: "Failed",
    error: "Errored",
    skipped: "Skipped",
    neutral: "Neutral",
  })[s]

const STATUS_RANK: Record<StatusState, number> = {
  error: 6,
  failure: 5,
  running: 4,
  pending: 3,
  success: 2,
  neutral: 1,
  skipped: 0,
}

/** The state that sums up several statuses: the worst of them. */
export function statusSummary(list: readonly Pick<SourceStatus, "state">[]): StatusState | undefined {
  let worst: StatusState | undefined
  for (const s of list) if (worst === undefined || STATUS_RANK[s.state] > STATUS_RANK[worst]) worst = s.state
  return worst
}

/** A status's name as a plugin's: its namespace and name. */
export const statusName = (s: Pick<SourceStatus, "namespace" | "name">) => `${s.namespace}/${s.name}`

/** A change request's tone from where it stands. */
export function changeTone(c: Pick<ChangeRequest, "category" | "draft">): Tone {
  if (c.category === "merged") return "ok"
  if (c.category === "closed") return "neutral"
  return c.draft ? "neutral" : "info"
}

/** A verdict's word, tone and icon. */
export const verdictOf = (v: Verdict | undefined): { label: string; tone: Tone; icon: string } =>
  v === "approved"
    ? { label: "Approved", tone: "ok", icon: "check" }
    : v === "changesRequested"
      ? { label: "Changes requested", tone: "warn", icon: "x" }
      : v === "commented"
        ? { label: "Commented", tone: "neutral", icon: "message-square" }
        : { label: "Waiting", tone: "neutral", icon: "clock" }

/** How a path changed: a short word and a tone. */
export const changeKindOf = (k: VcsPathChange["kind"]): { label: string; tone: Tone; icon: string } => {
  switch (k) {
    case "added":
    case "untracked":
      return { label: k === "untracked" ? "Untracked" : "Added", tone: "ok", icon: "plus" }
    case "deleted":
      return { label: "Deleted", tone: "danger", icon: "minus" }
    case "renamed":
      return { label: "Renamed", tone: "info", icon: "arrow-right" }
    case "copied":
      return { label: "Copied", tone: "info", icon: "copy" }
    case "conflicted":
      return { label: "Conflicted", tone: "danger", icon: "triangle-alert" }
    case "typeChanged":
      return { label: "Type changed", tone: "warn", icon: "file-cog" }
    default:
      return { label: "Modified", tone: "warn", icon: "pencil" }
  }
}

// ---------- changes of a working copy ----------

/** A working copy's changes under its groups, in the provider's order; changes in no group come last, or alone. */
export function groupedChanges(w: Pick<WorkingState, "changes" | "groups">): { group?: string; changes: VcsPathChange[] }[] {
  if (w.groups.length === 0) return w.changes.length ? [{ changes: w.changes }] : []
  const out = w.groups.map((g) => ({ group: g, changes: w.changes.filter((c) => c.group === g) }))
  const rest = w.changes.filter((c) => !c.group || !w.groups.includes(c.group))
  if (rest.length) out.push({ group: "Other", changes: rest })
  return out.filter((g) => g.changes.length)
}

/** The word of a group a provider names, as a heading: "staged" is "Staged". */
export const groupLabel = (g: string): string => g.charAt(0).toUpperCase() + g.slice(1)

/** The paths locked by someone, by path. */
export const locksByPath = (locks: readonly VcsLock[]): Map<string, VcsLock> => new Map(locks.map((l) => [l.path, l]))

// ---------- the tree of files ----------

const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1)

/** A folder's entries as tree nodes: folders as branches whose children load when opened, a lock as the file's mark. */
export function treeNodes(entries: readonly VcsTreeEntry[], locks?: ReadonlyMap<string, VcsLock>): TreeNode[] {
  return entries.map((e) => {
    const folder = e.kind === "folder"
    const holder = e.locked ?? locks?.get(e.path)?.holder
    return {
      id: e.path,
      label: e.name || baseName(e.path),
      icon: holder ? "lock" : folder ? "folder" : e.kind === "link" ? "arrow-right" : "file",
      ...(holder ? { meta: holder, tone: "warn" as const } : e.size !== undefined && !folder ? { meta: sizeText(e.size) } : {}),
      ...(folder ? { children: [] } : {}),
    }
  })
}

/** A byte count for people. */
export function sizeText(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

/** The language a file's name says, as the kit's highlighter knows it; undefined where it is plain. */
export function languageOf(path: string): string | undefined {
  const ext = baseName(path).toLowerCase().split(".").pop()
  const map: Record<string, string> = {
    ts: "ts",
    tsx: "tsx",
    js: "js",
    jsx: "jsx",
    mjs: "js",
    rs: "rust",
    py: "py",
    sh: "sh",
    go: "go",
    json: "json",
    css: "css",
    yml: "yaml",
    yaml: "yaml",
    toml: "toml",
  }
  return ext ? map[ext] : undefined
}

// ---------- the actions a plugin offers ----------

/** Whether an action is offered on this target for a provider with these abilities. */
export function actionApplies(
  a: Pick<SourceAction, "appliesTo" | "repositories" | "categories" | "abilities">,
  t: SourceTarget,
  o: { abilities: readonly string[]; category?: ChangeCategory },
): boolean {
  if (!a.appliesTo.includes(t.kind)) return false
  if (a.repositories.length && !a.repositories.includes(t.repository)) return false
  if (t.kind === "change" && a.categories.length && (!o.category || !a.categories.includes(o.category))) return false
  return a.abilities.every((x) => o.abilities.includes(x))
}

/** What an action's form can draw from: the branches and the people to choose among. */
export interface FormChoices {
  branches: readonly string[]
  people: readonly { value: string; label: string }[]
}

/** An action's form as the kit's fields, from the data the plugin declared. */
export function actionFields(a: Pick<SourceAction, "form">, choices: FormChoices): FieldSpec[] {
  return a.form.map((f) => fieldOf(f, choices))
}

function fieldOf(f: ActionField, choices: FormChoices): FieldSpec {
  const base: FieldSpec = {
    key: f.name,
    kind: "text",
    title: f.label,
    ...(f.help ? { help: f.help } : {}),
    ...(f.required ? { required: true } : {}),
  }
  const initial = f.default ? fromValue(f.default) : undefined
  const withDefault = (s: FieldSpec): FieldSpec => (initial === undefined || initial === null ? s : { ...s, default: initial })
  switch (f.kind) {
    case "multiline":
      return withDefault({ ...base, kind: "longtext" })
    case "number":
      return withDefault({ ...base, kind: "number" })
    case "boolean":
      return withDefault({ ...base, kind: "boolean" })
    case "choice":
      return withDefault({ ...base, kind: "enum", options: f.choices.map((c) => ({ value: c, label: c })) })
    case "principal":
      return choices.people.length
        ? withDefault({ ...base, kind: "enum", options: choices.people.map((p) => ({ value: p.value, label: p.label })) })
        : withDefault({ ...base, placeholder: "user:name" })
    case "branch":
      return choices.branches.length
        ? withDefault({ ...base, kind: "enum", options: choices.branches.map((b) => ({ value: b, label: b })) })
        : withDefault(base)
    default:
      return withDefault(base)
  }
}

/** The form's values as an action's input: empty ones are left out, and a number stays a number. */
export function actionInput(fields: readonly FieldSpec[], values: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const f of fields) {
    const v = values[f.key]
    if (v === undefined || v === null || v === "") continue
    out[f.key] = f.kind === "number" && typeof v === "string" ? Number(v) : v
  }
  return out
}

/** The actions as menu entries: grouped ones in a submenu of their group, in the order the actions came. */
export function actionMenu(actions: readonly SourceAction[], run: (a: SourceAction) => void): MenuItem[] {
  const groups = new Map<string, MenuItem[]>()
  const out: MenuItem[] = []
  for (const a of actions) {
    const item: MenuItem = { label: a.label, icon: "zap", run: () => run(a) }
    if (!a.group) {
      out.push(item)
      continue
    }
    let g = groups.get(a.group)
    if (!g) {
      g = []
      groups.set(a.group, g)
      out.push(submenu(a.group, g, { icon: "zap" }))
    }
    g.push(item)
  }
  return out
}

/** A key of an action: its namespace and id. */
export const actionKey = (a: Pick<SourceAction, "namespace" | "id">) => `${a.namespace}/${a.id}`

// ---------- targets and events ----------

/** What a target is, as a stable key. */
export const targetKey = (t: SourceTarget): string => `${t.repository}|${t.kind}|${t.change ?? t.ref ?? ""}`

/** A hub id as the hex an event's data carries it in. */
export const hexOf = (id: string) => id.replace(/-/g, "").toLowerCase()

/** A timeline event's icon: what Rookery records is told apart by kind, a plugin's by its namespace. */
export function eventIcon(e: Pick<SourceEvent, "kind">): string {
  if (e.kind.startsWith("magpie.change.opened")) return "git-pull-request"
  if (e.kind.startsWith("magpie.change.reviewed")) return "check"
  if (e.kind.startsWith("magpie.change.commented")) return "message-square"
  if (e.kind.startsWith("magpie.change")) return "git-pull-request"
  if (e.kind === "magpie.status") return "circle-dot"
  if (e.kind.startsWith("magpie.action")) return "zap"
  return "activity"
}

/** The run an event is about, and how it ended: the data of `magpie.action.*` events. */
export function runOf(e: Pick<SourceEvent, "kind" | "data">): { id: string; state?: string } | undefined {
  if (e.kind !== "magpie.action.invoked" && e.kind !== "magpie.action.resolved") return undefined
  const d = fromValue(e.data) as { invocation?: unknown; state?: unknown } | undefined
  if (!d || typeof d.invocation !== "string") return undefined
  return { id: hexOf(d.invocation), ...(typeof d.state === "string" ? { state: d.state } : {}) }
}

/** The revision's first line, for a row. */
export const subject = (r: Pick<VcsRevision, "message">) => r.message.split("\n", 1)[0]!.trim()

/** A revision's message after its first line, for its page. */
export const body = (r: Pick<VcsRevision, "message">) => r.message.split("\n").slice(1).join("\n").trim()

// ---------- a project's sources ----------

/** The source that moved between two orders of a list, and the place it went to. */
export function movedSource(before: readonly string[], after: readonly string[]): { id: string; to: number } | undefined {
  if (before.length !== after.length || before.every((x, i) => x === after[i])) return undefined
  for (const id of after) {
    const a = before.filter((x) => x !== id)
    const b = after.filter((x) => x !== id)
    if (a.length === b.length && a.every((x, i) => x === b[i])) return { id, to: after.indexOf(id) }
  }
  return undefined
}

/** A provider facet for people when no better name is known: a host's own is named by its first digits. */
export function providerLabel(facet: string): string {
  const m = /^host\.([0-9a-f]{32})\.vcs$/.exec(facet)
  return m ? `Host ${m[1]!.slice(0, 6)}` : facet
}
