// Project sources: what a project works from (repositories, folders on hosts, and documents) as the project's list,
// and a repository's own screens, whichever version control system holds it. What a repository's screens offer and
// call things follows the abilities its provider declares (vcs.ts); statuses and actions are drawn from their data.

import { hostOfFacet, type Repository, type SourceAction, type SourceTarget, type SpaceSource } from "@crow/console/api"
import { drawnOnce, kinds, Loading, Page } from "@crow/console/common"
import { atLeast } from "@crow/console/format"
import { useLoad } from "@crow/console/load"
import { describe } from "@crow/console/rpc"
import {
  Badge,
  Button,
  type Column,
  cell,
  Dialog,
  Empty,
  Form,
  type Item,
  LoadState,
  type MenuItem,
  openWeb,
  type Ref,
  Segmented,
  State,
  Tabs,
  useCell,
  useVersion,
  webUrl,
} from "@crow/kit"
import { type ReactNode, useEffect, useState } from "react"
import type { Ctx } from "../ctx"
import { linkTarget } from "./notify"
import { ActivityView, ChangeView, RequestsView } from "./sources-changes"
import { FilesView, HistoryView, LocksView, RefsView, RevisionView, type ViewProps, WorkingView } from "./sources-code"
import type { SourcesStore } from "./sources-store"
import { ActionDialog, type Env, Statuses, useLocks } from "./sources-ui"
import { actionMenu, movedSource, providerLabel, repoViews, statusSummary, statusTone, statusWord, type ViewId } from "./vcs"

const kindWord = (k: SpaceSource["kind"]) => (k === "repository" ? "Repository" : k === "folder" ? "Folder" : "Document")

export function sourcesPlace(ctx: Ctx, store: SourcesStore) {
  const k = kinds
  const running = cell<{ action: SourceAction; target: SourceTarget } | undefined>(undefined)
  const linking = cell<{ space: string; mode: "link" | "register" } | undefined>(undefined)
  const spaceLevels = new Map<string, Repository["level"]>()
  const targets = new Map<string, Ref>()
  const fail = (title: string) => (e: unknown) => void ctx.ui.toast({ title, description: describe(e), tone: "danger" })

  /** Asks the hub to run an action: a form, when it has fields; else straight away, after its question. */
  const run = (a: SourceAction, t: SourceTarget) => {
    if (a.form.length) return running.set({ action: a, target: t })
    void (async () => {
      if (a.confirm && !(await ctx.ui.confirm({ title: a.label, body: a.confirm, confirm: a.label }))) return
      try {
        await store.invoke(a, t, {})
        ctx.ui.toast({ title: `${a.label} started`, tone: "info" })
      } catch (e) {
        fail(`${a.label} wasn't started`)(e)
      }
    })()
  }
  const env: Env = { ctx, store, run }

  const repoRef = (r: Pick<Repository, "id" | "name">): Ref => ({ kind: k.repository, id: r.id, label: r.name })

  const canUse = (space: string) => {
    if (!spaceLevels.has(space)) {
      spaceLevels.set(space, undefined)
      void ctx.api.spaces
        .get(space)
        .then((s) => {
          spaceLevels.set(space, s.level)
          store.hub.notify()
        })
        .catch(() => {})
    }
    return atLeast(spaceLevels.get(space), "use")
  }

  // ---------- a project's sources ----------

  const unlink = async (space: string, s: SpaceSource) => {
    try {
      await ctx.api.sources.removeSource(s.id)
      await store.loadSpace(space)
    } catch (e) {
      fail("It wasn't unlinked")(e)
    }
  }

  const sourceItem = (space: string, s: SpaceSource): Item => {
    const menu: MenuItem[] = canUse(space) ? [{ label: "Unlink", icon: "x", danger: true, run: () => void unlink(space, s) }] : []
    if (!s.visible) {
      return {
        id: s.id,
        label: s.label || "A source you can't reach",
        icon: "lock",
        meta: kindWord(s.kind),
        status: { tone: "neutral", label: "No access" },
        menu,
        fields: { kind: kindWord(s.kind), where: "" },
      }
    }
    const repo = store.repositoryOf(s)
    const title = s.label || s.title
    if (s.kind === "repository") {
      const name = title || repo?.name || "Repository"
      return {
        id: s.id,
        label: name,
        icon: "layers",
        meta: kindWord(s.kind),
        ...(repo ? { ref: repoRef({ id: repo.id, name }) } : {}),
        menu: [...(repo ? [{ label: "Open", icon: "external-link", run: () => ctx.ui.nav.open(repoRef(repo)) }] : []), ...menu],
        fields: { kind: kindWord(s.kind), where: repo ? `${providerLabel(repo.provider)}` : "" },
      }
    }
    if (s.kind === "folder") {
      const path = s.path ?? ""
      const host = s.facet ? hostOfFacet(s.facet) : undefined
      const ref: Ref | undefined = host
        ? {
            kind: k.folder,
            id: `${host}:${path}`,
            label: path.split("/").filter(Boolean).pop() || "/",
            params: { host, path },
          }
        : undefined
      return {
        id: s.id,
        label: title || path.split("/").filter(Boolean).pop() || "/",
        icon: "folder",
        meta: path,
        ...(ref ? { ref } : {}),
        menu,
        fields: { kind: kindWord(s.kind), where: path },
      }
    }
    const t = linkTarget(ctx, s.uri)
    return {
      id: s.id,
      label: title || "Untitled",
      icon: "file-text",
      meta: kindWord(s.kind),
      ...(t ? { ref: t.ref } : {}),
      menu,
      fields: { kind: kindWord(s.kind), where: "" },
    }
  }

  const spaceCollection = {
    has: store.has,
    items: (_q: unknown, target?: Ref): Item[] => {
      if (!target) return []
      targets.set(target.id, target)
      store.ensureSpace(target.id)
      for (const s of store.sources(target.id))
        if (s.kind === "repository" && s.visible && s.repository) store.ensureRepo(s.repository)
      return store.sources(target.id).map((s) => sourceItem(target.id, s))
    },
    loading: (target?: Ref) => (target ? !!store.spaceState(target.id)?.loading || !store.spaceState(target.id) : false),
    error: (target?: Ref) => {
      const e = target ? store.spaceState(target.id)?.error : undefined
      return e ? { title: "Could not load the sources", detail: e, retry: () => void store.loadSpace(target!.id) } : undefined
    },
    empty: () => ({ icon: "layers", title: "Nothing linked yet" }),
    columns: [
      { key: "label", title: "Source", render: (it: Item) => <span>{it.label}</span>, sortable: false, list: "title" },
      { key: "kind", title: "Kind", value: (it: Item) => String(it.fields?.kind ?? ""), sortable: false, list: "meta" },
      { key: "where", title: "Where", value: (it: Item) => String(it.fields?.where ?? ""), sortable: false, list: "hide" },
    ] as Column<Item>[],
    actions: (target?: Ref): MenuItem[] =>
      target && canUse(target.id)
        ? [
            { label: "Link a source", icon: "link", primary: true, run: () => linking.set({ space: target.id, mode: "link" }) },
            { label: "Register a repository", icon: "plus", run: () => linking.set({ space: target.id, mode: "register" }) },
          ]
        : [],
    ops: {
      /** The moved source goes where the list now has it. */
      reorder: (ids: string[]) => {
        for (const t of targets.values()) {
          const now = store.sources(t.id).map((s) => s.id)
          const moved = movedSource(now, ids)
          if (moved) void store.moveSource(t.id, moved.id, moved.to).catch(fail("It wasn't moved"))
        }
      },
      rename: async (item: Item, label: string) => {
        try {
          await ctx.api.sources.updateSource({ id: item.id, label })
          for (const t of targets.values()) await store.loadSpace(t.id)
        } catch (e) {
          fail("It wasn't renamed")(e)
        }
      },
      remove: async (items: Item[]) => {
        for (const t of targets.values()) {
          for (const it of items) {
            const s = store.sources(t.id).find((x) => x.id === it.id)
            if (s) await unlink(t.id, s)
          }
        }
      },
    },
  }

  // ---------- the dialogs ----------

  function LinkSource(p: { space: string; onClose: () => void }) {
    const [mode, setMode] = useState("repository")
    const have = store.sources(p.space)
    const repos = useLoad(async () => (store.has() ? await ctx.api.sources.repositories([]) : []), [])
    const hosts = useLoad(async () => (ctx.api.has("rookery.hosts") ? await ctx.api.hosts.list() : []), [])
    const [find, setFind] = useState("")
    const docs = useLoad(
      async () =>
        find.trim().length > 1 ? (await ctx.api.entities.search(find.trim(), { schemes: ["document"], limit: 10 })).hits : [],
      [find],
    )
    const free = (repos.value() ?? []).filter((r) => !have.some((s) => s.repository === r.id))
    const done = async (input: Parameters<typeof ctx.api.sources.addSource>[0]) => {
      await ctx.api.sources.addSource({ ...input, space: p.space })
      await store.loadSpace(p.space)
      p.onClose()
    }
    const label = { key: "label", kind: "text", title: "Name in the project" } as const
    return (
      <Dialog open onClose={p.onClose} title="Link a source">
        <Segmented
          label="Kind"
          value={mode}
          onChange={setMode}
          options={[
            { value: "repository", label: "Repository" },
            { value: "folder", label: "Folder" },
            { value: "document", label: "Document" },
          ]}
        />
        {mode === "repository" ? (
          <Form
            key="repository"
            fields={[
              {
                key: "repository",
                kind: "enum",
                title: "Repository",
                required: true,
                options: free.map((r) => ({ value: r.id, label: r.name })),
              },
              label,
            ]}
            submit="Link it"
            onSubmit={(v) =>
              done({
                space: p.space,
                kind: "repository",
                repository: String(v.repository),
                ...(v.label ? { label: String(v.label) } : {}),
              })
            }
          />
        ) : mode === "folder" ? (
          <Form
            key="folder"
            fields={[
              {
                key: "facet",
                kind: "enum",
                title: "Host",
                required: true,
                options: ctx.api.facetsOf("rookery.host").map((f) => ({
                  value: f,
                  label: (hosts.value() ?? []).find((h) => hostOfFacet(f) === h.id.replace(/-/g, ""))?.name ?? f,
                })),
              },
              { key: "path", kind: "text", title: "Folder", required: true, placeholder: "/home/agent/work", mono: true },
              label,
            ]}
            submit="Link it"
            onSubmit={(v) =>
              done({
                space: p.space,
                kind: "folder",
                facet: String(v.facet),
                path: String(v.path),
                ...(v.label ? { label: String(v.label) } : {}),
              })
            }
          />
        ) : (
          <Form
            key="document"
            fields={[
              { key: "find", kind: "text", title: "Find a page", placeholder: "Words in its title" },
              {
                key: "uri",
                kind: "enum",
                title: "Page",
                required: true,
                options: (docs.value() ?? []).map((h) => ({ value: h.entity.uri, label: h.entity.title })),
              },
              label,
            ]}
            onChange={(v) => setFind(String(v.find ?? ""))}
            submit="Link it"
            onSubmit={(v) =>
              done({ space: p.space, kind: "document", uri: String(v.uri), ...(v.label ? { label: String(v.label) } : {}) })
            }
          />
        )}
      </Dialog>
    )
  }

  function RegisterRepository(p: { space: string; onClose: () => void }) {
    const found = useLoad(async () => (store.has() ? await ctx.api.sources.providers() : []), [])
    return (
      <Dialog open onClose={p.onClose} title="Register a repository">
        <Loading data={found} what="where a repository can be kept">
          {(providers) => {
            if (providers.length === 0)
              return (
                <Empty icon="layers" title="Nowhere to keep a repository">
                  Keeping a repository on a host needs use on that host.
                </Empty>
              )
            // Where a locator is a folder, its field says so; with several kinds, it says only what it is.
            const words = [...new Set(providers.map((x) => x.locator))]
            return (
              <Form
                fields={[
                  { key: "name", kind: "text", title: "Name", required: true },
                  {
                    key: "provider",
                    kind: "enum",
                    title: "Where it is kept",
                    required: true,
                    options: providers.map((x) => ({ value: x.id, label: x.label, ...(x.help ? { help: x.help } : {}) })),
                  },
                  { key: "locator", kind: "text", title: words.length === 1 ? words[0]! : "Locator", required: true, mono: true },
                  { key: "description", kind: "longtext", title: "Description" },
                ]}
                value={{ provider: providers[0]?.id ?? "" }}
                submit="Register it"
                onSubmit={async (v) => {
                  const made = await ctx.api.sources.register({
                    name: String(v.name).trim(),
                    provider: String(v.provider),
                    locator: String(v.locator).trim(),
                    space: p.space,
                    ...(v.description ? { description: String(v.description) } : {}),
                  })
                  store.takeRepository(made)
                  await store.loadSpace(p.space)
                  p.onClose()
                }}
              />
            )
          }}
        </Loading>
      </Dialog>
    )
  }

  const Dialogs = drawnOnce(function SourceDialogs() {
    const link = useCell(linking)
    const act = useCell(running)
    useVersion(store.hub)
    const branches = useLoad(async () => {
      const t = act?.target
      const r = t ? store.repoState(t.repository)?.repository : undefined
      const has = t ? store.repoState(t.repository)?.info?.abilities.includes("branches") : false
      return r && has ? (await ctx.api.vcs(r.provider, r.locator).branches()).map((b) => b.name) : []
    }, [act?.target.repository])
    return (
      <>
        {link?.mode === "link" ? <LinkSource space={link.space} onClose={() => linking.set(undefined)} /> : null}
        {link?.mode === "register" ? <RegisterRepository space={link.space} onClose={() => linking.set(undefined)} /> : null}
        <ActionDialog env={env} running={act} branches={branches.value() ?? []} onClose={() => running.set(undefined)} />
      </>
    )
  })

  // ---------- a repository ----------

  const repoTarget = (id: string): SourceTarget => ({ repository: id, kind: "repository" })

  const repoActions = (target?: Ref): MenuItem[] => {
    if (!target) return []
    const t = repoTarget(target.id)
    store.ensureActions(t)
    const web = webUrl(store.repoState(target.id)?.info?.webUrl)
    return [
      { label: "Refresh", icon: "refresh-cw", run: () => void store.refresh(target.id) },
      ...(web ? [{ label: "Open on the web", icon: "external-link", run: () => void openWeb(web) }] : []),
      ...actionMenu(store.actionsOn(t), (a) => run(a, t)),
    ]
  }

  function RepositoryPage(p: { target: Ref }) {
    useVersion(store.hub)
    const id = p.target.id
    const params = p.target.params
    useEffect(() => {
      store.ensureRepo(id)
      return store.follow(id)
    }, [id])
    const st = store.repoState(id)
    const [view, setView] = useState<ViewId>("files")
    const [at, setAt] = useState<string | undefined>(params?.at)
    const [file, setFile] = useState<string | undefined>(params?.file)
    const [adding, setAdding] = useState(false)
    const [source, setSource] = useState<string>()
    const repo = st?.repository
    const info = st?.info
    const has = !!info?.abilities.includes("locks")
    const locks = useLocks(env, repo ?? ({ id, provider: "", locator: "" } as Repository), has && !!repo, st?.rev ?? 0)
    useEffect(() => {
      if (repo) store.ensureStatuses(repoTarget(id))
    }, [repo, id])
    if (!st || (!repo && !st.error)) {
      return (
        <Page label="Repository">
          <div className="sp-muted sp-pad" role="status">
            Loading the repository…
          </div>
        </Page>
      )
    }
    if (!repo || !info) {
      return (
        <Page label={p.target.label ?? "Repository"}>
          <Empty icon="layers" title={st.error ? "Could not load the repository" : "The repository's provider can't be reached"}>
            {st.error ?? st.providerError}
          </Empty>
          <Button onClick={() => void store.loadRepo(id)}>Try again</Button>
        </Page>
      )
    }
    const props: ViewProps = {
      env,
      repo,
      info,
      rev: st.rev,
      at,
      locks,
      file,
      openFile: (path, to) => {
        if (to !== undefined) setAt(to || undefined)
        setFile(path || undefined)
        setView("files")
      },
      openRevision: (r) => ctx.ui.nav.open({ kind: k.revision, id, label: r.label, params: { revision: r.id } }),
    }
    const views = repoViews(info.abilities)
    const open = (st.changes ?? []).filter((c) => c.category === "open").length
    const summary = statusSummary(store.statuses(repoTarget(id)))
    const content = (v: ViewId): ReactNode => {
      switch (v) {
        case "files":
          return <FilesView {...props} />
        case "locks":
          return <LocksView {...props} />
        case "working":
          return <WorkingView {...props} />
        case "history":
          return <HistoryView {...props} />
        case "refs":
          return (
            <RefsView
              {...props}
              newRequest={(source) => {
                setSource(source)
                setAdding(true)
                setView("requests")
              }}
            />
          )
        case "requests":
          return (
            <RequestsView env={env} repo={repo} info={info} rev={st.rev} adding={adding} setAdding={setAdding} source={source} />
          )
        default:
          return <ActivityView env={env} repo={repo} />
      }
    }
    return (
      <Page label={repo.name}>
        <div className="rk-src-head">
          <span className="rk-src-head__name">{repo.name}</span>
          {info.current ? <Badge tone="info">{info.current}</Badge> : null}
          {summary ? <State tone={statusTone(summary)}>{statusWord(summary)}</State> : null}
          {at ? (
            <Button size="sm" icon="x" onClick={() => setAt(undefined)}>
              {`At ${at.length > 14 ? at.slice(0, 12) : at}`}
            </Button>
          ) : null}
        </div>
        <Statuses statuses={store.statuses(repoTarget(id))} label="Repository statuses" />
        <Tabs
          label="Repository"
          value={view}
          onChange={(v) => setView(v as ViewId)}
          tabs={views.map((v) => ({
            id: v.id,
            label: v.label,
            icon: v.icon,
            ...(v.id === "requests" ? { count: open } : v.id === "locks" ? { count: locks.list.length } : {}),
            render: () => <div className="rk-src-view">{content(v.id)}</div>,
          }))}
        />
      </Page>
    )
  }

  function ChangePage(p: { target: Ref }) {
    return (
      <ChangeView
        env={env}
        target={p.target}
        actions={(t, c) => {
          store.ensureActions(t)
          return actionMenu(store.actionsOn(t, c.category), (a) => run(a, t))
        }}
      />
    )
  }

  function RevisionPage(p: { target: Ref }) {
    useVersion(store.hub)
    const id = p.target.id
    const revision = p.target.params?.revision ?? ""
    useEffect(() => {
      store.ensureRepo(id)
    }, [id])
    const st = store.repoState(id)
    const [at] = useState<string>()
    const has = !!st?.info?.abilities.includes("locks")
    const locks = useLocks(
      env,
      st?.repository ?? ({ id, provider: "", locator: "" } as Repository),
      has && !!st?.repository,
      st?.rev ?? 0,
    )
    useEffect(() => {
      if (st?.repository && revision) {
        store.ensureStatuses({ repository: id, kind: "revision", ref: revision })
        store.ensureActions({ repository: id, kind: "revision", ref: revision })
      }
    }, [st?.repository, id, revision])
    if (!st?.repository || !st.info) {
      // Neither the repository nor what its provider says is there yet: loading, or why it can't be.
      const why = st?.error ?? st?.providerError
      return (
        <Page label="Revision">
          <LoadState what="the revision" loading={why === undefined} error={why} retry={() => void store.loadRepo(id)} />
        </Page>
      )
    }
    const t: SourceTarget = { repository: id, kind: "revision", ref: revision }
    const props: ViewProps = {
      env,
      repo: st.repository,
      info: st.info,
      rev: st.rev,
      at,
      locks,
      openFile: (path, to) =>
        ctx.ui.nav.open({
          kind: k.repository,
          id,
          label: st.repository?.name,
          params: { at: to ?? revision, ...(path ? { file: path } : {}) },
        }),
      openRevision: (r) => ctx.ui.nav.open({ kind: k.revision, id, label: r.label, params: { revision: r.id } }),
    }
    return (
      <Page label="Revision">
        <Statuses statuses={store.statuses(t)} label="Revision statuses" />
        <RevisionView {...props} revision={revision} target={p.target} />
      </Page>
    )
  }

  const revisionActions = (target?: Ref): MenuItem[] => {
    if (!target?.params?.revision) return []
    const t: SourceTarget = { repository: target.id, kind: "revision", ref: target.params.revision }
    store.ensureActions(t)
    return actionMenu(store.actionsOn(t), (a) => run(a, t))
  }

  const changeActions = (): MenuItem[] => []

  return {
    has: store.has,
    spaceCollection,
    targets: () => [...targets.values()],
    Layer: Dialogs,
    repository: { render: RepositoryPage, actions: repoActions },
    change: { render: ChangePage, actions: changeActions },
    revision: { render: RevisionPage, actions: revisionActions },
    env,
    run,
  }
}

export type SourcesPlace = ReturnType<typeof sourcesPlace>
