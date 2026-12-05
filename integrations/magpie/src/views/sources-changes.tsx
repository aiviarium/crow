// Change requests: a repository's list, one change request with its reviewers, comments, statuses, actions, timeline and
// diff, and a repository's activity. Change requests are generic: states are the words a workflow uses, mirrors of
// another system's are marked as such, and a plugin's queue or checks appear through statuses and actions.

import type {
  ChangeCategory,
  ChangeComment,
  ChangeRequest,
  RepoInfo,
  Repository,
  SourceEvent,
  SourceTarget,
} from "@crow/console/api"
import { Loading, Page, Section, usePeople } from "@crow/console/common"
import { ago, atLeast } from "@crow/console/format"
import { useLoad } from "@crow/console/load"
import { describe } from "@crow/console/rpc"
import {
  Actions,
  Badge,
  Button,
  Callout,
  Dialog,
  Empty,
  Form,
  type MenuItem,
  openWeb,
  Props,
  type Ref,
  type RowItem,
  Rows,
  Segmented,
  State,
  TextArea,
  useVersion,
  webUrl,
} from "@crow/kit"
import { useEffect, useState } from "react"
import { MessageText } from "./message-text"
import { Diff, type Env, Runs, Statuses } from "./sources-ui"
import { changeTone, eventIcon, verdictOf, vocabOf } from "./vcs"

const NO_LINKS = { open: () => false, opens: () => false }

const fail = (env: Env, title: string) => (e: unknown) =>
  void env.ctx.ui.toast({ title, description: describe(e), tone: "danger" })

/** What a change request is as a ref. */
export const changeRef = (env: Env, c: Pick<ChangeRequest, "id" | "number" | "title">): Ref => ({
  kind: `${env.ctx.ns}.change`,
  id: c.id,
  label: `#${c.number} ${c.title}`,
})

/** A change request's state as a mark: the words its workflow uses, toned by where it stands. */
export function ChangeState(p: { change: Pick<ChangeRequest, "state" | "category" | "draft"> }) {
  const word = p.change.draft && p.change.category === "open" ? "Draft" : p.change.state
  return <State tone={changeTone(p.change)}>{word}</State>
}

// ---------- the list ----------

const FILTERS: { value: string; label: string; categories: ChangeCategory[] }[] = [
  { value: "open", label: "Open", categories: ["open"] },
  { value: "merged", label: "Merged", categories: ["merged"] },
  { value: "closed", label: "Closed", categories: ["closed"] },
  { value: "all", label: "All", categories: [] },
]

/** A change request as a row. */
export function changeRow(env: Env, c: ChangeRequest, who: (p: string) => string): RowItem {
  const approved = c.reviewers.some((r) => r.verdict === "changesRequested")
    ? "changesRequested"
    : c.approvals > 0
      ? "approved"
      : undefined
  return {
    id: c.id,
    label: `#${c.number} ${c.title}`,
    sub: `${who(c.author)} · ${c.source} → ${c.target} · ${ago(c.updatedAt)}`,
    icon: "git-pull-request",
    tone: changeTone(c),
    end: (
      <>
        {c.external ? <Badge>{c.external.system}</Badge> : null}
        {approved ? (
          <Badge tone={verdictOf(approved).tone}>{c.approvals > 0 ? `${c.approvals} approved` : verdictOf(approved).label}</Badge>
        ) : null}
        <ChangeState change={c} />
      </>
    ),
    onOpen: () => env.ctx.ui.nav.open(changeRef(env, c)),
    menu: [{ label: "Open", icon: "external-link", run: () => env.ctx.ui.nav.open(changeRef(env, c)) }],
  }
}

/** The form that proposes a change request. */
function NewChange(p: { env: Env; repo: Repository; info: RepoInfo; source?: string; branches: string[]; onClose: () => void }) {
  const { env } = p
  const named = p.branches.length > 0
  return (
    <Dialog open onClose={p.onClose} title="New change request">
      <Form
        fields={[
          { key: "title", kind: "text", title: "Title", required: true },
          named
            ? {
                key: "source",
                kind: "enum",
                title: "From",
                required: true,
                options: p.branches.map((b) => ({ value: b, label: b })),
              }
            : { key: "source", kind: "text", title: "From", required: true, help: "A branch or revision" },
          named
            ? {
                key: "target",
                kind: "enum",
                title: "Into",
                required: true,
                options: p.branches.map((b) => ({ value: b, label: b })),
              }
            : { key: "target", kind: "text", title: "Into", required: true },
          { key: "description", kind: "longtext", title: "Description" },
          { key: "draft", kind: "boolean", title: "Draft" },
        ]}
        value={{ source: p.source ?? p.info.current ?? "", target: p.info.defaultBranch ?? "", draft: false }}
        submit="Open it"
        onSubmit={async (v) => {
          const made = await env.ctx.api.sources.createChange({
            repository: p.repo.id,
            title: String(v.title).trim(),
            source: String(v.source),
            target: String(v.target),
            ...(v.description ? { description: String(v.description) } : {}),
            draft: !!v.draft,
          })
          env.store.takeChange(made)
          p.onClose()
          env.ctx.ui.nav.open(changeRef(env, made))
        }}
      />
    </Dialog>
  )
}

export function RequestsView(p: {
  env: Env
  repo: Repository
  info: RepoInfo
  rev: number
  adding: boolean
  setAdding: (on: boolean) => void
  source?: string
}) {
  const { env } = p
  const who = usePeople(env.ctx)
  const [filter, setFilter] = useState("open")
  useVersion(env.store.hub)
  const st = env.store.repoState(p.repo.id)
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again when the provider's state changed
  useEffect(() => {
    void env.store.loadChanges(p.repo.id)
  }, [env.store, p.repo.id, p.rev])
  const list = st?.changes
  const cats = FILTERS.find((f) => f.value === filter)?.categories ?? []
  const shown = (list ?? []).filter((c) => cats.length === 0 || cats.includes(c.category))
  const branches = useLoad(
    async () =>
      vocabOf(p.info.abilities).has("branches")
        ? (await env.ctx.api.vcs(p.repo.provider, p.repo.locator).branches()).map((b) => b.name)
        : [],
    [p.repo.id, p.rev],
  )
  const can = atLeast(p.repo.level, "use")
  return (
    <Section
      title="Change requests"
      end={
        <>
          <Segmented
            size="sm"
            label="Show"
            value={filter}
            onChange={setFilter}
            options={FILTERS.map((f) => ({ value: f.value, label: f.label }))}
          />
          {can ? (
            <Button size="sm" variant="primary" icon="plus" onClick={() => p.setAdding(true)}>
              New
            </Button>
          ) : null}
        </>
      }
    >
      <Rows
        label="Change requests"
        loading={!list}
        items={shown.map((c) => changeRow(env, c, who))}
        empty={<Empty icon="git-pull-request" title={filter === "all" ? "No change requests" : `No ${filter} change requests`} />}
      />
      {p.adding ? (
        <NewChange
          env={env}
          repo={p.repo}
          info={p.info}
          source={p.source}
          branches={branches.value() ?? []}
          onClose={() => p.setAdding(false)}
        />
      ) : null}
    </Section>
  )
}

// ---------- activity ----------

/** An event of a timeline as a row: what happened, who did it, and where to read more. */
export function eventRow(e: SourceEvent, who: (p: string) => string): RowItem {
  const link = webUrl(e.link)
  return {
    id: String(e.seq),
    label: e.summary,
    sub: `${who(e.actor)} · ${ago(e.at)}${e.namespace && e.namespace !== "magpie" ? ` · ${e.namespace}` : ""}`,
    icon: eventIcon(e),
    onOpen: link ? () => void openWeb(link) : undefined,
  }
}

export function ActivityView(p: { env: Env; repo: Repository }) {
  const who = usePeople(p.env.ctx)
  useVersion(p.env.store.hub)
  const events = [...p.env.store.events(p.repo.id)].reverse()
  return (
    <>
      <Runs runs={p.env.store.runs().filter((r) => r.target.repository === p.repo.id)} />
      <Section title="Activity">
        <Rows
          label="Activity"
          items={events.map((e) => eventRow(e, who))}
          empty={<Empty icon="activity" title="Nothing has happened yet" />}
        />
      </Section>
    </>
  )
}

// ---------- one change request ----------

function CommentRow(p: { c: ChangeComment; who: (p: string) => string }) {
  const v = p.c.verdict ? verdictOf(p.c.verdict) : undefined
  return (
    <div className="rk-src-comment">
      <div className="rk-src-comment__head">
        <strong>{p.who(p.c.author)}</strong>
        {v ? <Badge tone={v.tone}>{v.label}</Badge> : null}
        {p.c.path ? <code>{`${p.c.path}${p.c.line ? `:${p.c.line}` : ""}`}</code> : null}
        <span className="sp-muted">{ago(p.c.createdAt)}</span>
      </div>
      {p.c.body ? <MessageText text={p.c.body} links={NO_LINKS} /> : null}
    </div>
  )
}

/** A change request's page. */
export function ChangeView(p: { env: Env; target: Ref; actions: (t: SourceTarget, c: ChangeRequest) => MenuItem[] }) {
  const { env } = p
  const { ctx, store } = env
  const who = usePeople(ctx)
  useVersion(store.hub)
  const [draft, setDraft] = useState("")
  const c = store.change(p.target.id)
  useEffect(() => {
    if (!c) void store.loadChange(p.target.id)
  }, [store, p.target.id, c])
  const repoId = c?.repository
  useEffect(() => {
    if (!repoId) return
    store.ensureRepo(repoId)
    return store.follow(repoId)
  }, [store, repoId])
  const repo = repoId ? store.repoState(repoId) : undefined
  const target: SourceTarget | undefined = c ? { repository: c.repository, kind: "change", change: c.id } : undefined
  const revTarget: SourceTarget | undefined = c?.sourceRevision
    ? { repository: c.repository, kind: "revision", ref: c.sourceRevision }
    : undefined
  const changeId = c?.id
  const changeRepo = c?.repository
  const sourceRev = c?.sourceRevision
  useEffect(() => {
    if (!changeId || !changeRepo) return
    const t: SourceTarget = { repository: changeRepo, kind: "change", change: changeId }
    store.ensureStatuses(t)
    store.ensureActions(t)
    if (sourceRev) store.ensureStatuses({ repository: changeRepo, kind: "revision", ref: sourceRev })
  }, [store, changeId, changeRepo, sourceRev])
  const comments = useLoad(async () => (c ? await ctx.api.sources.comments(c.id) : []), [c?.id, repo?.events.length])
  const diff = useLoad(async () => {
    if (!c || !repo?.repository) return []
    return await ctx.api
      .vcs(repo.repository.provider, repo.repository.locator)
      .diff({ from: c.target, to: c.sourceRevision ?? c.source })
  }, [c?.id, c?.sourceRevision, repo?.repository?.id, repo?.rev])
  if (!c || !target)
    return (
      <Page label="Change request">
        <div className="sp-muted sp-pad" role="status">
          Loading the change request…
        </div>
      </Page>
    )
  const level = repo?.repository?.level
  const can = atLeast(level, "use")
  const vcs = repo?.repository ? ctx.api.vcs(repo.repository.provider, repo.repository.locator) : undefined
  const vocab = vocabOf(repo?.info?.abilities ?? [])
  const update = (r: Parameters<typeof ctx.api.sources.updateChange>[0]) =>
    ctx.api.sources
      .updateChange(r)
      .then((x) => store.takeChange(x))
      .catch(fail(env, "It wasn't changed"))
  const review = (verdict: "approved" | "changesRequested") =>
    ctx.api.sources
      .review(c.id, verdict, draft.trim() || undefined)
      .then((x) => {
        store.takeChange(x)
        setDraft("")
      })
      .catch(fail(env, "The review wasn't sent"))
  const comment = () =>
    ctx.api.sources
      .comment({ change: c.id, body: draft.trim() })
      .then(() => {
        setDraft("")
        void comments.reload()
      })
      .catch(fail(env, "The comment wasn't posted"))
  const merge = async () => {
    if (!vcs) return
    try {
      const made = await vcs.merge(c.source, c.target, c.title)
      store.takeChange(
        await ctx.api.sources.updateChange({ id: c.id, category: "merged", state: "merged", mergedRevision: made.id }),
      )
    } catch (e) {
      fail(env, "It wasn't merged")(e)
    }
  }
  const menu: MenuItem[] = [
    ...(c.category === "open" && can && vocab.has("merge")
      ? [{ label: "Merge", icon: "git-branch", primary: true, run: () => void merge() }]
      : []),
    ...(c.category === "open" && c.draft && can
      ? [{ label: "Ready for review", icon: "check", run: () => void update({ id: c.id, draft: false }) }]
      : []),
    ...(c.category === "open" && can
      ? [{ label: "Close", icon: "x", group: "state", run: () => void update({ id: c.id, category: "closed", state: "closed" }) }]
      : []),
    ...(c.category === "closed" && can
      ? [
          {
            label: "Reopen",
            icon: "refresh-cw",
            group: "state",
            run: () => void update({ id: c.id, category: "open", state: "open" }),
          },
        ]
      : []),
    ...p.actions(target, c),
  ]
  const timeline = [...(repo?.events ?? [])].filter((e) => e.target.change === c.id).reverse()
  const statuses = [...store.statuses(target), ...(revTarget ? store.statuses(revTarget) : [])]
  return (
    <Page label={`Change request ${c.number}`}>
      <Section
        title={`#${c.number} ${c.title}`}
        sub={`${c.source} → ${c.target}`}
        end={
          <>
            {webUrl(c.external?.url) ? (
              <Button size="sm" icon="external-link" onClick={() => void openWeb(c.external?.url)}>
                {c.external!.system}
              </Button>
            ) : c.external ? (
              <Badge>{`${c.external.system} ${c.external.id}`}</Badge>
            ) : null}
            <ChangeState change={c} />
            <Actions items={menu} label="Change request actions" max={2} />
          </>
        }
      >
        <Props
          label="Change request"
          items={[
            { label: "Author", value: who(c.author) },
            { label: "Opened", value: ago(c.createdAt) },
            ...(c.closedAt ? [{ label: c.category === "merged" ? "Merged" : "Closed", value: ago(c.closedAt) }] : []),
            ...(c.mergedRevision
              ? [
                  {
                    label: "Landed as",
                    value: (
                      <button
                        type="button"
                        className="sp-link"
                        onClick={() =>
                          env.ctx.ui.nav.open({
                            kind: `${ctx.ns}.revision`,
                            id: c.repository,
                            label: c.mergedRevision!.slice(0, 8),
                            params: { revision: c.mergedRevision! },
                          })
                        }
                      >
                        {c.mergedRevision.slice(0, 12)}
                      </button>
                    ),
                    mono: true,
                  },
                ]
              : []),
          ]}
        />
        {c.description ? <MessageText text={c.description} links={NO_LINKS} /> : null}
      </Section>
      {c.reviewers.length ? (
        <Section title="Reviewers">
          <Rows
            label="Reviewers"
            items={c.reviewers.map((r) => {
              const v = verdictOf(r.verdict)
              return {
                id: r.principal,
                label: who(r.principal),
                avatar: { name: who(r.principal) },
                sub: r.at ? ago(r.at) : undefined,
                end: <Badge tone={v.tone}>{v.label}</Badge>,
              }
            })}
          />
        </Section>
      ) : null}
      {statuses.length ? (
        <Section title="Checks">
          <Statuses statuses={statuses} label="Checks" />
        </Section>
      ) : null}
      <Runs runs={store.runs()} target={target} />
      <Section title="Conversation">
        <Loading data={comments} what="the comments">
          {(list) =>
            list.length ? (
              <div className="rk-src-comments">
                {list.map((x) => (
                  <CommentRow key={x.id} c={x} who={who} />
                ))}
              </div>
            ) : (
              <div className="sp-muted">No comments yet</div>
            )
          }
        </Loading>
        {can && c.category === "open" ? (
          <div className="rk-src-review">
            <TextArea label="Comment" value={draft} onChange={setDraft} placeholder="Leave a comment" />
            <div className="rk-src-review__buttons">
              <Button disabled={!draft.trim()} onClick={() => void comment()}>
                Comment
              </Button>
              <Button onClick={() => void review("changesRequested")}>Request changes</Button>
              <Button variant="primary" onClick={() => void review("approved")}>
                Approve
              </Button>
            </div>
          </div>
        ) : null}
      </Section>
      <Section title="Changes">
        <Loading data={diff} what="the changes">
          {(files) => <Diff files={files} empty="Nothing differs" />}
        </Loading>
      </Section>
      {timeline.length ? (
        <Section title="Timeline">
          <Rows label="Timeline" items={timeline.map((e) => eventRow(e, who))} />
        </Section>
      ) : null}
    </Page>
  )
}

/** The callout for a repository that can't be read. */
export function Unreachable(p: { what: string; detail: string; retry: () => void }) {
  return (
    <Callout
      tone="danger"
      title={p.what}
      actions={
        <Button size="sm" onClick={p.retry}>
          Try again
        </Button>
      }
    >
      {p.detail}
    </Callout>
  )
}
