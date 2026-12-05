// A repository's code: its files at a revision with their locks, the locks themselves, the working copy, the log and its
// stack, branches and tags, and one revision with its changes. Every view is drawn only where the provider declared
// the ability it needs.

import type { RepoInfo, Repository, VcsPathChange, VcsRevision, VcsTreeEntry } from "@crow/console/api"
import { Loading, Section } from "@crow/console/common"
import { ago } from "@crow/console/format"
import { useLoad } from "@crow/console/load"
import { describe } from "@crow/console/rpc"
import {
  Badge,
  Button,
  CodeBlock,
  Empty,
  type MenuItem,
  type Ref,
  type RowItem,
  Rows,
  State,
  Tree,
  type TreeNode,
} from "@crow/kit"
import { useEffect, useMemo, useRef, useState } from "react"
import { Diff, type Env, type useLocks } from "./sources-ui"
import { body, changeKindOf, groupedChanges, groupLabel, languageOf, sizeText, subject, treeNodes, vocabOf } from "./vcs"

/** What each of a repository's views is given. */
export interface ViewProps {
  env: Env
  repo: Repository
  info: RepoInfo
  /** Counts up when the provider's state may have changed. */
  rev: number
  /** The revision or branch the files and the log are shown at; none: the provider's own default. */
  at?: string
  locks: ReturnType<typeof useLocks>
  /** Goes to a file in the Files view, at a revision. */
  openFile: (path: string, at?: string) => void
  openRevision: (r: VcsRevision) => void
  /** The file Files shows first. */
  file?: string
}

const fail = (env: Env, title: string) => (e: unknown) =>
  void env.ctx.ui.toast({ title, description: describe(e), tone: "danger" })

const providerOf = (p: Pick<ViewProps, "env" | "repo">) => p.env.ctx.api.vcs(p.repo.provider, p.repo.locator)

/** A person as a revision names them. */
const authorOf = (r: VcsRevision) => r.author.name || r.author.email || "Unknown"

/** A revision as a row of the log. */
export function revisionRow(r: VcsRevision, open: (r: VcsRevision) => void, menu?: MenuItem[]): RowItem {
  return {
    id: r.id,
    label: subject(r) || r.label,
    sub: `${authorOf(r)} · ${ago(r.at)}`,
    end: (
      <>
        {r.draft ? <Badge tone="info">Draft</Badge> : null}
        <code className="rk-src-label">{r.label}</code>
      </>
    ),
    onOpen: () => open(r),
    menu,
  }
}

// ---------- files ----------

/** A file, at a revision, drawn with the shared token-coloured code view; its lock is a mark of its own. */
function FileContentView(p: ViewProps & { path: string; entry?: VcsTreeEntry }) {
  const { env } = p
  const vcs = providerOf(p)
  const file = useLoad(() => vcs.read(p.path, p.at), [p.repo.id, p.path, p.at, p.rev])
  const lock = p.locks.byPath.get(p.path)
  const holder = lock?.holder ?? p.entry?.locked
  const vocab = vocabOf(p.info.abilities)
  const toggle = async () => {
    try {
      if (holder) await vcs.unlock([p.path])
      else await vcs.lock([p.path])
      await env.store.refresh(p.repo.id)
    } catch (e) {
      fail(env, holder ? "It wasn't unlocked" : "It wasn't locked")(e)
    }
  }
  return (
    <div className="rk-src-file">
      <div className="rk-src-file__head">
        <span className="rk-src-file__path">{p.path}</span>
        {holder ? <State tone="warn">{`Locked by ${holder}`}</State> : null}
        {vocab.has("locks") ? (
          <Button size="sm" icon={holder ? "lock-open" : "lock"} onClick={() => void toggle()}>
            {holder ? "Unlock" : "Lock"}
          </Button>
        ) : null}
      </div>
      <Loading data={file} what="the file">
        {(f) => {
          if (f.binary)
            return (
              <Empty icon="file" title="Binary file">
                {sizeText(f.size)}
              </Empty>
            )
          const text = new TextDecoder().decode(f.data)
          return (
            <>
              <CodeBlock code={text} language={languageOf(p.path)} title={p.path} bare lineNumbers />
              {f.truncated ? (
                <Badge tone="warn">{`Showing the first ${sizeText(f.data.length)} of ${sizeText(f.size)}`}</Badge>
              ) : null}
            </>
          )
        }}
      </Loading>
    </div>
  )
}

export function FilesView(p: ViewProps) {
  const vcs = providerOf(p)
  const [entries, setEntries] = useState<Record<string, VcsTreeEntry[]>>({})
  const [expanded, setExpanded] = useState<string[]>([])
  const [selected, setSelected] = useState<string | null>(p.file ?? null)
  const root = useLoad(() => vcs.tree(p.at), [p.repo.id, p.at, p.rev])
  const first = useRef(true)
  // biome-ignore lint/correctness/useExhaustiveDependencies: what was read is dropped when the revision or the provider's state changes
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    setEntries({})
    setExpanded([])
  }, [p.at, p.rev, p.repo.id])
  useEffect(() => {
    if (p.file) setSelected(p.file)
  }, [p.file])
  const top = root.value()
  const all = useMemo(() => {
    const m = new Map<string, VcsTreeEntry>()
    for (const e of top ?? []) m.set(e.path, e)
    for (const list of Object.values(entries)) for (const e of list) m.set(e.path, e)
    return m
  }, [top, entries])
  const build = (list: readonly VcsTreeEntry[]): TreeNode[] =>
    treeNodes(list, p.locks.byPath).map((n) => (n.children ? { ...n, children: build(entries[n.id] ?? []) } : n))
  const picked = selected ? all.get(selected) : undefined
  return (
    <div className="rk-src-files">
      <Loading data={root} what="the files">
        {(list) =>
          list.length ? (
            <Tree
              items={build(list)}
              label="Files"
              selected={selected}
              onSelect={setSelected}
              expanded={expanded}
              onExpandedChange={setExpanded}
              onLoad={async (path) => {
                const got = await vcs.tree(p.at, path)
                setEntries((cur) => ({ ...cur, [path]: got }))
              }}
            />
          ) : (
            <Empty icon="folder-open" title="No files" />
          )
        }
      </Loading>
      <div className="rk-src-files__view">
        {selected && picked?.kind !== "folder" ? (
          <FileContentView {...p} path={selected} entry={picked} />
        ) : (
          <Empty icon="file" title="Pick a file" />
        )}
      </div>
    </div>
  )
}

// ---------- locks ----------

export function LocksView(p: ViewProps) {
  const { env } = p
  const vcs = providerOf(p)
  const lockPath = async () => {
    const path = await env.ctx.ui.prompt({
      title: "Lock a file",
      field: { key: "path", kind: "text", required: true, placeholder: "path/to/file" },
      confirm: "Lock",
    })
    if (typeof path !== "string" || !path.trim()) return
    try {
      await vcs.lock([path.trim()])
      await env.store.refresh(p.repo.id)
    } catch (e) {
      fail(env, "It wasn't locked")(e)
    }
  }
  const unlock = async (path: string) => {
    try {
      await vcs.unlock([path])
      await env.store.refresh(p.repo.id)
    } catch (e) {
      fail(env, "It wasn't unlocked")(e)
    }
  }
  const items: RowItem[] = p.locks.list.map((l) => ({
    id: l.path,
    label: l.path,
    sub: `${l.holder} · since ${ago(l.since)}`,
    icon: "lock",
    end: <State tone="warn">Locked</State>,
    onOpen: () => p.openFile(l.path),
    menu: [
      { label: "Open", icon: "file", run: () => p.openFile(l.path) },
      { label: "Unlock", icon: "lock-open", run: () => void unlock(l.path) },
    ],
  }))
  return (
    <Section
      title="Locks"
      end={
        <Button size="sm" icon="lock" onClick={() => void lockPath()}>
          Lock a file
        </Button>
      }
    >
      <Rows items={items} label="Locks" loading={p.locks.loading} empty={<Empty icon="lock-open" title="Nothing is locked" />} />
    </Section>
  )
}

// ---------- the working copy ----------

const changeId = (c: VcsPathChange) => `${c.group ?? ""}|${c.path}`

export function WorkingView(p: ViewProps) {
  const { env } = p
  const vcs = providerOf(p)
  const vocab = vocabOf(p.info.abilities)
  const status = useLoad(() => vcs.status(), [p.repo.id, p.rev])
  const [pick, setPick] = useState<string>()
  const groups = groupedChanges(status.value() ?? { changes: [], groups: [] })
  const flat = groups.flatMap((g) => g.changes)
  const shown = flat.find((c) => changeId(c) === pick) ?? flat[0]
  const diff = useLoad(
    async () => (shown ? await vcs.diff({ paths: [shown.path], ...(shown.group ? { group: shown.group } : {}) }) : []),
    [p.repo.id, p.rev, shown ? changeId(shown) : ""],
  )
  const act = async (title: string, f: () => Promise<unknown>) => {
    try {
      await f()
      await env.store.refresh(p.repo.id)
    } catch (e) {
      fail(env, title)(e)
    }
  }
  const staged = (g: string | undefined) => g === "staged"
  const rowOf = (c: VcsPathChange): RowItem => {
    const k = changeKindOf(c.kind)
    const lock = p.locks.byPath.get(c.path)
    const menu: MenuItem[] = [{ label: "Open file", icon: "file", run: () => p.openFile(c.path) }]
    if (vocab.has("staging"))
      menu.push(
        staged(c.group)
          ? { label: "Unstage", icon: "minus", run: () => void act("It wasn't unstaged", () => vcs.unstage([c.path])) }
          : { label: "Stage", icon: "plus", run: () => void act("It wasn't staged", () => vcs.stage([c.path])) },
      )
    if (vocab.has("locks"))
      menu.push(
        lock
          ? { label: "Unlock", icon: "lock-open", run: () => void act("It wasn't unlocked", () => vcs.unlock([c.path])) }
          : { label: "Lock", icon: "lock", run: () => void act("It wasn't locked", () => vcs.lock([c.path])) },
      )
    return {
      id: changeId(c),
      label: c.path,
      sub: c.from ? `from ${c.from}` : undefined,
      icon: k.icon,
      tone: k.tone,
      end: (
        <>
          {lock ? <State tone="warn">{`Locked by ${lock.holder}`}</State> : null}
          <Badge tone={k.tone}>{k.label}</Badge>
        </>
      ),
      onOpen: () => setPick(changeId(c)),
      menu,
    }
  }
  const message = async (verb: string) => {
    const msg = await env.ctx.ui.prompt({
      title: verb,
      field: { key: "message", kind: "longtext", required: true, title: "Message" },
      confirm: verb,
    })
    return typeof msg === "string" && msg.trim() ? msg.trim() : undefined
  }
  const commit = async () => {
    const msg = await message(vocab.commit)
    if (msg) await act("It wasn't made", () => vcs.commit(msg))
  }
  const amend = async () => {
    const msg = await message("Amend")
    if (msg) await act("It wasn't amended", () => vcs.amend(msg))
  }
  const hasStaged = groups.some((g) => staged(g.group))
  return (
    <>
      <Section
        title={vocab.pending}
        end={
          <>
            {vocab.has("staging") && flat.length ? (
              <Button size="sm" onClick={() => void act("It wasn't staged", () => vcs.stage([]))}>
                Stage all
              </Button>
            ) : null}
            {vocab.has("localCommits") || vocab.has("serverCommits") ? (
              <Button
                size="sm"
                variant="primary"
                disabled={vocab.has("staging") ? !hasStaged : flat.length === 0}
                onClick={() => void commit()}
              >
                {vocab.commit}
              </Button>
            ) : null}
            {vocab.has("rewrite") ? (
              <Button size="sm" onClick={() => void amend()}>
                Amend
              </Button>
            ) : null}
            {vocab.has("localCommits") ? (
              <Button size="sm" icon="upload" onClick={() => void act("It wasn't pushed", () => vcs.push())}>
                Push
              </Button>
            ) : null}
          </>
        }
      >
        <Loading data={status} what="the changes">
          {() =>
            groups.length ? (
              <Rows
                label={vocab.pending}
                items={groups.flatMap((g) =>
                  g.changes.map((c) => ({ ...rowOf(c), ...(g.group ? { group: groupLabel(g.group) } : {}) })),
                )}
              />
            ) : (
              <Empty icon="check" title="Nothing has changed" />
            )
          }
        </Loading>
      </Section>
      {shown ? (
        <Section title={shown.path}>
          <Loading data={diff} what="the diff">
            {(files) => <Diff files={files} />}
          </Loading>
        </Section>
      ) : null}
    </>
  )
}

// ---------- history ----------

export function HistoryView(p: ViewProps) {
  const vcs = providerOf(p)
  const vocab = vocabOf(p.info.abilities)
  const [more, setMore] = useState<VcsRevision[]>([])
  const [next, setNext] = useState<Uint8Array | undefined>()
  const [busy, setBusy] = useState(false)
  const first = useLoad(async () => {
    const page = await vcs.log({ ...(p.at ? { from: p.at } : {}), limit: 50 })
    setMore([])
    setNext(page.next)
    return page.revisions
  }, [p.repo.id, p.at, p.rev])
  const stack = useLoad(async () => (vocab.has("stacks") ? await vcs.stack() : []), [p.repo.id, p.rev])
  const menuOf = (r: VcsRevision): MenuItem[] => [
    { label: "Open", icon: "external-link", run: () => p.openRevision(r) },
    { label: "Browse files here", icon: "folder", run: () => p.openFile("", r.id) },
  ]
  const rows = [...(first.value() ?? []), ...more].map((r) => revisionRow(r, p.openRevision, menuOf(r)))
  return (
    <>
      {(stack.value() ?? []).length ? (
        <Section title="Stack">
          <Rows label="Stack" items={(stack.value() ?? []).map((r) => revisionRow(r, p.openRevision, menuOf(r)))} />
        </Section>
      ) : null}
      <Section title={vocab.history}>
        <Loading data={first} what="the history">
          {() => (
            <>
              <Rows items={rows} label={vocab.history} empty={<Empty icon="history" title="No history yet" />} />
              {next ? (
                <Button
                  busy={busy}
                  onClick={() => {
                    setBusy(true)
                    void vcs
                      .log({ ...(p.at ? { from: p.at } : {}), limit: 50, after: next })
                      .then((page) => {
                        setMore((m) => [...m, ...page.revisions])
                        setNext(page.next)
                      })
                      .catch(fail(p.env, "The history wasn't read"))
                      .finally(() => setBusy(false))
                  }}
                >
                  Show more
                </Button>
              ) : null}
            </>
          )}
        </Loading>
      </Section>
    </>
  )
}

// ---------- branches and tags ----------

export function RefsView(p: ViewProps & { newRequest: (source?: string) => void }) {
  const { env } = p
  const vcs = providerOf(p)
  const vocab = vocabOf(p.info.abilities)
  const branches = useLoad(async () => (vocab.has("branches") ? await vcs.branches() : []), [p.repo.id, p.rev])
  const tags = useLoad(async () => (vocab.has("tags") ? await vcs.tags() : []), [p.repo.id, p.rev])
  const act = async (title: string, f: () => Promise<unknown>) => {
    try {
      await f()
      await env.store.refresh(p.repo.id)
    } catch (e) {
      fail(env, title)(e)
    }
  }
  const create = async () => {
    const name = await env.ctx.ui.prompt({
      title: "New branch",
      field: { key: "name", kind: "text", required: true },
      confirm: "Make it",
    })
    if (typeof name === "string" && name.trim())
      await act("It wasn't made", () => vcs.createBranch(name.trim(), p.at, vocab.has("workingCopy")))
  }
  const current = p.info.current
  const items: RowItem[] = (branches.value() ?? []).map((b) => ({
    id: b.name,
    label: b.label || b.name,
    sub: b.upstream
      ? `${b.upstream}${b.ahead ? ` · ${b.ahead} ahead` : ""}${b.behind ? ` · ${b.behind} behind` : ""}`
      : undefined,
    icon: "git-branch",
    end: b.current || b.name === current ? <Badge tone="info">Current</Badge> : undefined,
    onOpen: () => p.openFile("", b.name),
    menu: [
      { label: "Browse files", icon: "folder", run: () => p.openFile("", b.name) },
      { label: "New change request", icon: "git-pull-request", run: () => p.newRequest(b.name) },
      ...(vocab.has("workingCopy") && !b.current
        ? [
            {
              label: "Switch to it",
              icon: "arrow-right",
              run: () => void act("It wasn't switched", () => vcs.switchBranch(b.name)),
            },
          ]
        : []),
      ...(vocab.has("merge") && current && b.name !== current
        ? [
            {
              label: `Merge into ${current}`,
              icon: "git-branch",
              run: () => void act("It wasn't merged", () => vcs.merge(b.name, current)),
            },
          ]
        : []),
      ...(!b.current
        ? [
            {
              label: "Delete",
              icon: "trash-2",
              danger: true,
              run: () => void act("It wasn't deleted", () => vcs.deleteBranch(b.name)),
            },
          ]
        : []),
    ],
  }))
  const tagRows: RowItem[] = (tags.value() ?? []).map((t) => ({
    id: t.name,
    label: t.name,
    sub: t.message || undefined,
    icon: "tag",
    onOpen: () => p.openFile("", t.name),
    menu: [{ label: "Browse files", icon: "folder", run: () => p.openFile("", t.name) }],
  }))
  return (
    <>
      {vocab.has("branches") ? (
        <Section
          title="Branches"
          end={
            <Button size="sm" icon="plus" onClick={() => void create()}>
              New branch
            </Button>
          }
        >
          <Loading data={branches} what="the branches">
            {() => <Rows items={items} label="Branches" empty={<Empty icon="git-branch" title="No branches" />} />}
          </Loading>
        </Section>
      ) : null}
      {vocab.has("tags") ? (
        <Section title="Tags">
          <Loading data={tags} what="the tags">
            {() => <Rows items={tagRows} label="Tags" empty={<Empty icon="tag" title="No tags" />} />}
          </Loading>
        </Section>
      ) : null}
    </>
  )
}

// ---------- one revision ----------

/** A revision's changes as rows, locks marked. */
export function ChangedPaths(p: {
  changes: readonly VcsPathChange[]
  locks?: ReadonlyMap<string, { holder: string }>
  open?: (path: string) => void
}) {
  return (
    <Rows
      label="Changed files"
      items={p.changes.map((c) => {
        const k = changeKindOf(c.kind)
        const lock = p.locks?.get(c.path)
        return {
          id: `${c.group ?? ""}|${c.path}`,
          label: c.path,
          sub: c.from ? `from ${c.from}` : undefined,
          icon: k.icon,
          tone: k.tone,
          end: (
            <>
              {lock ? <State tone="warn">{`Locked by ${lock.holder}`}</State> : null}
              <Badge tone={k.tone}>{k.label}</Badge>
            </>
          ),
          onOpen: p.open ? () => p.open?.(c.path) : undefined,
        }
      })}
    />
  )
}

/** A revision: who wrote it and what it says, the files it changed with their locks, and its diff. */
export function RevisionView(p: ViewProps & { revision: string; at?: string; target: Ref }) {
  const vcs = providerOf(p)
  const data = useLoad(async () => {
    const [revision, files] = await Promise.all([vcs.revision(p.revision), vcs.diff({ to: p.revision })])
    return { revision, files }
  }, [p.repo.id, p.revision, p.rev])
  const vocab = vocabOf(p.info.abilities)
  return (
    <Loading data={data} what="the revision">
      {({ revision: r, files }) => (
        <>
          <Section
            title={subject(r) || r.label}
            sub={`${authorOf(r)} · ${ago(r.at)}`}
            end={
              <>
                {r.draft ? <Badge tone="info">Draft</Badge> : null}
                <code className="rk-src-label">{r.label}</code>
                <Button size="sm" icon="folder" onClick={() => p.openFile("", r.id)}>
                  Browse files
                </Button>
              </>
            }
          >
            {body(r) ? <p className="rk-src-body">{body(r)}</p> : null}
            {r.parents.length ? (
              <div className="rk-src-parents">
                {r.parents.map((x) => (
                  <code key={x}>{x.slice(0, 12)}</code>
                ))}
              </div>
            ) : null}
          </Section>
          <Section title={`${r.changes?.length ?? files.length} changed`}>
            <ChangedPaths
              changes={r.changes ?? []}
              locks={vocab.has("locks") ? p.locks.byPath : undefined}
              open={(path) => p.openFile(path, r.id)}
            />
          </Section>
          <Section title="Diff">
            <Diff files={files} />
          </Section>
        </>
      )}
    </Loading>
  )
}
