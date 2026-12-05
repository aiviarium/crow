// Typed calls on Rookery's facets, using the types generated from its interfaces, so a changed interface fails here.

import type {
  access,
  audit,
  blobs,
  documents,
  entities,
  issues,
  jobs,
  Interfaces as MagpieInterfaces,
  messages,
  notify,
  secrets,
  settings,
  sources,
  spaces,
  users,
} from "@aiviarium/magpie-api"
import { descriptors as magpieDescriptors } from "@aiviarium/magpie-api"
import { compat } from "@aiviarium/sparrow"
import type {
  accounts,
  console,
  host,
  hosts,
  Level,
  machines,
  mesh,
  plugins,
  profiles,
  provisioners,
  Interfaces as RookeryInterfaces,
  release,
  server,
  services,
  Value,
  vcs,
  web,
} from "@rookery/api"
import { descriptors as rookeryDescriptors } from "@rookery/api"
import type { Call, Rpc } from "./rpc"
import { toValueMap } from "./value"

export type {
  Endpoint,
  Failure,
  Grant,
  JobRef,
  Level,
  LogItem,
  Precondition,
  Problem,
  Value,
  ValueMap,
} from "@rookery/api"

export type DocumentInfo = documents.DocumentInfo
export type DocumentContent = documents.Content
export type DocumentFormat = documents.Format
export type DocumentVersion = documents.Version
export type SyncStream = documents.SyncStream
export type EntityInfo = entities.EntityInfo
export type Reference = entities.Reference
export type SearchHit = entities.Hit

export type Setting = settings.Setting
export type SettingLayer = settings.SettingLayer
export type SettingScope = settings.Scope
export type SettingNamespace = settings.SettingNamespace
export type Space = spaces.SpaceInfo
export type Issue = issues.Issue
export type Conversation = messages.Conversation
export type ConversationKind = messages.ConversationKind
export type ConversationEvent = messages.ConversationEvent
export type ChatMessage = messages.Message
export type MessageReactions = messages.Reaction
export type MessageAttachment = messages.Attachment
export type MessagePage = messages.MessagePage
export type IssueComment = issues.Comment
export type IssueActivity = issues.Activity
export type IssueEvent = issues.IssueEvent
export type IssueFilter = issues.IssueFilter
export type IssueLabel = issues.Label
export type IssueCycle = issues.Cycle
export type IssuePriority = issues.Priority
export type IssueRelationKind = issues.RelationKind
export type StateCategory = issues.StateCategory
export type WorkflowState = issues.WorkflowState
export type SpaceKind = spaces.SpaceKind
export type Repository = sources.Repository
export type ChangeRequest = sources.Change
export type ChangeCategory = sources.ChangeCategory
export type ChangeComment = sources.Comment
export type Reviewer = sources.Reviewer
export type Verdict = sources.Verdict
/** A version control provider a repository can be registered with: a host's, found among the hub's rookery.vcs facets. */
export interface RepoProvider {
  /** Its rookery.vcs facet, which a repository is registered with. */
  id: string
  label: string
  help: string
  /** What its locators are, as a label for the field that takes one. */
  locator: string
}
export type SourceTarget = sources.Target
export type SourceStatus = sources.Status
export type StatusState = sources.StatusState
export type SourceAction = sources.Action
export type ActionField = sources.FormField
export type Invocation = sources.Invocation
export type SourceEvent = sources.Event
export type SpaceSource = sources.Source
export type SourceKind = sources.SourceKind
export type Ability = vcs.Ability
export type RepoInfo = vcs.RepoInfo
export type VcsBranch = vcs.Branch
export type VcsTag = vcs.Tag
export type VcsRevision = vcs.Revision
export type VcsFileDiff = vcs.FileDiff
export type VcsPathChange = vcs.PathChange
export type VcsTreeEntry = vcs.TreeEntry
export type VcsFile = vcs.FileContent
export type WorkingState = vcs.WorkingState
export type VcsLock = vcs.Lock
/** Where settings are read: in a space. */
export interface SettingPlace {
  space?: string
}
/** One layer to write at. */
export interface SettingLayerRef {
  scope: SettingScope
  space?: string
}

export type Tone = "neutral" | "info" | "ok" | "warn" | "danger"

export type ConsoleHostState = console.HostState
export type HostSummary = console.HostSummary
export type Overview = console.Overview
export type HostPage = console.HostPage

export type HostType = hosts.HostType
export type HostState = hosts.HostState
export type HostInfo = hosts.HostInfo
export type Invite = hosts.Invite
export type HostInvited = hosts.HostInvited
export type HostEvent = hosts.HostEvent
export type Release = release.Release
export type ServerSshKey = hosts.ServerSshKey
export type SshHostKey = hosts.SshHostKey
export type HostAddRequest = hosts.HostAddRequest
export type HostAdded = hosts.HostAdded

export type TermSize = host.TermSize
export type HostStatus = host.HostStatus
export type ForwardPort = host.ForwardPort
export type Memory = host.Memory
export type Stats = host.Stats
export type Session = host.Session
export type SessionEvent = host.SessionEvent
export type TerminalTemplate = host.TerminalTemplate
export type TerminalsStatus = host.TerminalsStatus
export type Screen = host.Screen
export type Output = host.Output
export type FileInfo = host.FileInfo
export type Listing = host.Listing
export type LocalAccount = host.LocalAccount
export type FileRoot = host.FileRoot
export type LspServer = host.LspServer
export type SystemUnit = host.SystemUnit
export type UnitVerb = host.UnitVerb
export type JournalEntry = host.JournalEntry

export type InviteInfo = mesh.InviteInfo
export type CaInfo = mesh.CaInfo
export type CaStatus = mesh.CaStatus
export type CertificateInfo = mesh.CertificateInfo
export type RevokeTarget = mesh.RevokeTarget

export type User = users.User
export type Me = users.Me
export type Group = users.Group
export type Account = accounts.Account
export type AccountState = accounts.AccountState
export type Invited = accounts.Invited
export type GrantList = access.GrantList

export type JobState = jobs.JobState
export type Job = jobs.Job
export type JobEvent = jobs.JobEvent
export type AuditEntry = audit.AuditEntry
export type AuditQuery = Partial<audit.AuditQuery>

export type PluginSource = plugins.PluginSource
export type PluginDefinition = plugins.PluginDefinition
export type FeatureDefinition = plugins.FeatureDefinition
export type PluginInfo = plugins.PluginInfo
export type PluginReview = plugins.PluginReview
export type AcceptedPlugin = plugins.AcceptedPlugin

export type ServerInfo = server.ServerInfo
export type ReleaseCheck = server.ReleaseCheck
export type ReleaseBlocker = server.ReleaseBlocker
export type ServerUpgrade = server.Upgrade
export type WebInfo = web.WebInfo
export type WebSource = web.WebSource
export type WebVersion = web.WebVersion

/** A plugin source to add: a folder on the server, or a git repository that follows a ref or its releases. */
export interface NewSource {
  kind: "folder" | "git"
  location: string
  /** A branch or tag to follow; not with releases. */
  ref?: string
  /** Follow the newest published release instead of a ref (a git source only). */
  releases?: boolean
  /** A mirror of the release files; without one, the repository's GitHub releases. */
  releaseUrl?: string
}

export type Profile = profiles.Profile
export type ProfileDraft = profiles.ProfileDraft
export type FeatureUse = profiles.FeatureUse
export type Catalogue = profiles.Catalogue

export type ServiceSpec = services.ServiceSpec
export type Service = services.Service
export type ServiceState = services.ServiceState
export type ServiceStatus = services.ServiceStatus
export type Revision = services.Revision
export type PortSpec = services.PortSpec
export type PortBind = services.PortBind
export type MountSpec = services.MountSpec
export type MountKind = services.MountKind
export type EnvVar = services.EnvVar
export type FileSpec = services.FileSpec
export type HealthSpec = services.HealthSpec
export type RestartPolicy = services.RestartPolicy
export type Container = services.Container
export type ContainerHealth = services.ContainerHealth
export type TerminalTarget = services.TerminalTarget
export type Volume = services.Volume
export type SecretInfo = secrets.SecretInfo
export type Notification = notify.Notification
export type NotificationPage = notify.NotificationPage
export type NotifyPreference = notify.Preference

export type Detail = provisioners.Detail
export type ProvisionerState = provisioners.ProvisionerState
export type Health = provisioners.Health
export type ProvisionerInfo = provisioners.ProvisionerInfo
export type MachineState = machines.MachineState
export type Machine = machines.Machine
export type NewHost = machines.NewHost
export type Created = machines.Created
export type ExecResult = machines.ExecResult

type Interfaces = RookeryInterfaces & MagpieInterfaces
export const descriptors = { ...rookeryDescriptors, ...magpieDescriptors }

/** Magpie's interfaces, for what its own pages say about the hub's versions of them. */
export const magpieIfaces = Object.keys(magpieDescriptors) as (keyof typeof magpieDescriptors)[]

/** An interface's name, as generated.ts has it. */
export type Iface = keyof Interfaces
/** A method of an interface, as Service.method. */
export type MethodOf<I extends Iface> = keyof Interfaces[I] & string
/** A method's input. */
export type In<I extends Iface, M extends MethodOf<I>> = Interfaces[I][M] extends { input: infer X } ? X : never
/** A method's output: a unary method's result, or one item of a stream. */
export type Out<I extends Iface, M extends MethodOf<I>> = Interfaces[I][M] extends { output: infer X } ? X : never

const hashes = new Map<string, Uint8Array>()

/** An interface's hash, as the bytes a facet's schema carries in `implements`. */
export function hashOf(iface: Iface): Uint8Array {
  let h = hashes.get(iface)
  if (!h) {
    h = Uint8Array.from(descriptors[iface].hash.match(/../g) ?? [], (x) => Number.parseInt(x, 16))
    hashes.set(iface, h)
  }
  return h
}

/** Whether a facet's schema says it implements the interface, by the exact hash of the version Crow ships. */
export function implementsIface(schema: { implements: Uint8Array | null } | undefined, iface: Iface): boolean {
  const h = schema?.implements
  const want = hashOf(iface)
  return !!h && h.length === want.length && h.every((b, i) => b === want[i])
}

/** The interface documents Crow is built with, for finding facets by name and range. */
const known: compat.KnownDocument[] = (Object.keys(descriptors) as Iface[]).map((i) => ({
  hash: hashOf(i),
  name: descriptors[i].name,
  version: descriptors[i].version,
}))

/** The range of an interface Crow needs: the version it is built with, up to the end of that major version. */
export const rangeOf = (iface: Iface) => `^${descriptors[iface].version}`

const isIface = (name: string): name is Iface => Object.hasOwn(descriptors, name)

/** "docker/engine" from "f2.docker.engine": the name under a host, without the segment that marks the feature's place. */
const featureOf = (rest: string) => rest.slice(rest.indexOf(".") + 1).replace(".", "/")

export const hostFacet = (id: string) => `host.${id.replace(/-/g, "")}`
/** The id of the host a host.<hex> facet belongs to, as a hub's own or a linked hub's; none for another facet. */
export const hostOfFacet = (facet: string): string | undefined => /(?:^|\/)host\.([0-9a-f]{32})$/.exec(facet)?.[1]

/** Whether a file call names an account other than the agent, which the methods ending in As take. */
function asAccount(account?: string): account is string {
  return !!account && account !== "agent"
}

const none = undefined

/** A filter with every list it leaves out empty, as the wire needs them. */
const issueFilter = (f: Partial<issues.IssueFilter>): issues.IssueFilter => ({
  spaces: [],
  states: [],
  categories: [],
  priorities: [],
  assignees: [],
  labels: [],
  cycles: [],
  ...f,
})

type JobFacet = "rookery.jobs" | "magpie.jobs"
const JOB_FACETS: readonly JobFacet[] = ["rookery.jobs", "magpie.jobs"]
const AUDIT_FACETS = ["rookery.audit", "magpie.audit"] as const

/** The access facet of a resource: Rookery's for its machines and services, Magpie's for the rest (spaces, documents, rows). */
export const accessFacet = (resource: string): "rookery.access" | "magpie.access" =>
  /^(host|service):\/\//.test(resource) ? "rookery.access" : "magpie.access"

/** The facets of Rookery and Magpie, typed by their interfaces. Each group checks nothing itself: errors come back as RpcError. */
export class Api {
  private readonly resolved = new Map<string, { name: string; all: string[]; problems: compat.Problem[] }>()

  constructor(readonly rpc: Rpc) {
    // The facets a name resolves to change with the hub's facets.
    rpc.onChange(() => this.resolved.clear())
  }

  /**
   * The facets that implement an interface, by its name and the range Crow needs (Sparrow's compat): a version Crow
   * ships by its hash, and a newer minor version by what the hub verified of it (the sparrow.interfaces annotation).
   * A facet of another major version is not taken, and is a problem.
   */
  private resolve(iface: Iface): { name: string; all: string[]; problems: compat.Problem[] } {
    const done = this.resolved.get(iface)
    if (done) return done
    const names = this.rpc.facets()
    const found = compat.facetsImplementing(
      {
        facets: names.map((n, id) => ({ id, implements: this.rpc.schema(n)?.implements ?? null })),
        annotations: this.rpc.annotations?.() ?? {},
      },
      iface,
      rangeOf(iface),
      known,
    )
    const all = found.matches
      .map((m) => names[m.id]!)
      .sort(
        (a, b) =>
          Number(a !== iface) - Number(b !== iface) ||
          Number(a.includes("/")) - Number(b.includes("/")) ||
          (a < b ? -1 : a > b ? 1 : 0),
      )
    const r = { name: all[0] ?? iface, all, problems: found.problems }
    this.resolved.set(iface, r)
    return r
  }

  /**
   * The name of the facet that implements an interface. Of several, the one named as the interface wins, then those
   * not reached through a link or mount (no "/"), then the first by name. With none, the interface's own name, so
   * a call fails as it would on a hub without it.
   */
  facetOf(iface: Iface): string {
    return this.resolve(iface).name
  }

  /** Every facet that implements an interface, in the order facetOf picks from: such as each host's version control. */
  facetsOf(iface: Iface): string[] {
    return this.resolve(iface).all
  }

  /**
   * What is wrong with the hub's facets for the interfaces Crow uses, or for some of them: a facet of another major
   * version (an error), or only older minor versions (a warning, as some calls fail). A hub without an interface is
   * no problem here, since many are optional: the views that need one say it is not available.
   */
  problems(ifaces: readonly Iface[] = Object.keys(descriptors) as Iface[]): compat.Problem[] {
    return ifaces.flatMap((i) => this.resolve(i).problems.filter((p) => p.kind !== "missing"))
  }

  /** Whether the hub offers a facet; an interface's name stands for the facet that implements it. */
  has(name: string): boolean {
    return this.rpc.has(isIface(name) ? this.facetOf(name) : name)
  }

  /** Makes a space current while one of its pages is open, for the calls to plugins; the result leaves it. */
  enterSpace(id: string): () => void {
    return this.rpc.enterSpace?.(id) ?? (() => {})
  }

  /** A unary call on the facet named as its interface. */
  call<I extends Iface, M extends MethodOf<I>>(facet: I, method: M, input: In<I, M>): Promise<Out<I, M>> {
    return this.rpc.call(this.facetOf(facet), method, input) as Promise<Out<I, M>>
  }

  /** A unary call on a facet that implements interface I under another name, such as host.<hex>. */
  callAs<I extends Iface, M extends MethodOf<I>>(iface: I, facet: string, method: M, input: In<I, M>): Promise<Out<I, M>> {
    return this.rpc.call(facet === iface ? this.facetOf(iface) : facet, method, input) as Promise<Out<I, M>>
  }

  /** A call left open, for a stream or byte tokens. */
  open<I extends Iface, M extends MethodOf<I>>(iface: I, facet: string, method: M, input: In<I, M>): Call {
    return this.rpc.open(facet === iface ? this.facetOf(iface) : facet, method, input)
  }

  readonly console = {
    overview: () => this.call("rookery.console", "Console.overview", null),
    hostPage: (id: string) => this.call("rookery.console", "Console.hostPage", id),
  }

  readonly hosts = {
    list: async (q: { text?: string; limit?: number } = {}) => {
      const out: HostInfo[] = []
      let after: Uint8Array | undefined
      for (;;) {
        const page = await this.call("rookery.hosts", "Hosts.list", {
          text: q.text || none,
          types: [],
          states: [],
          labels: {},
          limit: q.limit ?? 200,
          after,
        })
        out.push(...page.hosts)
        if (!page.next || (q.limit && out.length >= q.limit)) return out
        after = page.next
      }
    },
    get: (id: string) => this.call("rookery.hosts", "Hosts.get", id),
    invite: (r: {
      name: string
      type: HostType
      labels?: Record<string, string>
      expiresInMs?: number
      featureUses?: hosts.FeatureUse[]
    }) =>
      this.call("rookery.hosts", "Hosts.invite", {
        name: r.name,
        type: r.type,
        features: [],
        labels: r.labels ?? {},
        expiresInMs: r.expiresInMs,
        featureUses: r.featureUses?.length ? r.featureUses : undefined,
      }),
    /** The server's SSH key, for a host's authorized_keys. */
    sshKey: () => this.call("rookery.hosts", "Hosts.sshKey", null),
    /** A host's SSH host key, read by the server without logging in. */
    probe: (address: string, port?: number) => this.call("rookery.hosts", "Hosts.probe", { address, port }),
    /** Adds a host and enrols it over SSH from the server, as a job. */
    add: (r: HostAddRequest) => this.call("rookery.hosts", "Hosts.add", r),
    rollout: (r: { hosts?: string[]; types?: HostType[]; batch?: number; stopOnFailure?: boolean }) =>
      this.call("rookery.hosts", "Actions.rollout", {
        hosts: r.hosts ?? [],
        types: r.types ?? [],
        batch: r.batch ?? 1,
        stopOnFailure: r.stopOnFailure ?? false,
      }),
    update: (id: string, u: { name?: string; labels?: Record<string, string> }) =>
      this.call("rookery.hosts", "Hosts.update", { id, ...u }),
    remove: (id: string) => this.call("rookery.hosts", "Hosts.remove", { id, destroyMachine: false }),
    /** Every host the caller may view as it is, a synced event, then each change. */
    watch: (): Call => this.open("rookery.hosts", "rookery.hosts", "Hosts.watch", { ids: [] }),
    apply: (id: string, check = false) => this.call("rookery.hosts", "Actions.apply", { host: id, check, tags: [] }),
    /** Updates the rookeryd of these hosts to the server's build, as a job; none: every online host that is behind. */
    updateRookeryd: (ids: string[] = [], force = false) =>
      this.call("rookery.hosts", "Actions.updateRookeryd", { hosts: ids, force }),
  }

  readonly release = {
    current: () => this.call("rookery.release", "Release.current", null),
    setAutoUpdate: (on: boolean) => this.call("rookery.release", "Release.setAutoUpdate", on),
  }

  readonly server = {
    status: () => this.call("rookery.server", "Server.status", null),
    /** Reads the release source now. */
    checkRelease: () => this.call("rookery.server", "Server.checkRelease", null),
    /** The last warnings and errors the server logged, newest first. */
    problems: () => this.call("rookery.server", "Server.problems", null),
    setAutoUpgrade: (on: boolean) => this.call("rookery.server", "Server.setAutoUpgrade", on),
    /** Upgrades to a release (the newest without a version), as a job; `force` goes ahead despite its blockers. */
    upgrade: (o: { version?: string; force?: boolean } = {}) =>
      this.call("rookery.server", "Server.upgrade", { version: o.version || none, force: o.force || none }),
  }

  readonly web = {
    status: () => this.call("rookery.web", "Web.status", null),
    setSource: (s: WebSource) => this.call("rookery.web", "Web.setSource", s),
    removeSource: () => this.call("rookery.web", "Web.removeSource", null),
    /** Fetches the source's archive as the candidate. */
    check: () => this.call("rookery.web", "Web.check", null),
    accept: (digest: string) => this.call("rookery.web", "Web.accept", { digest }),
    /** Serves a build the server keeps (Web.use). */
    serveVersion: (id: string) => this.call("rookery.web", "Web.use", { id }),
    /** Puts a tar.gz of a web build on the hub and serves it. */
    upload: async (data: Uint8Array, sha256?: string): Promise<WebInfo> => {
      const call = this.open("rookery.web", "rookery.web", "Web.upload", { sha256, size: data.length, data: 1 })
      await call.sendBytes(1, data, true)
      return (await call.result()) as WebInfo
    },
  }

  readonly profiles = {
    get: (host: string) => this.call("rookery.profiles", "Profiles.get", host),
    put: (host: string, base: number, profile: ProfileDraft) =>
      this.call("rookery.profiles", "Profiles.put", { host, base, profile }),
    check: (profile: ProfileDraft, host?: string) => this.call("rookery.profiles", "Profiles.check", { host, profile }),
    catalogue: () => this.call("rookery.profiles", "Profiles.catalogue", null),
  }

  /** One host's own facet. */
  host(id: string) {
    const f = hostFacet(id)
    const c = <M extends MethodOf<"rookery.host">>(method: M, input: In<"rookery.host", M>) =>
      this.callAs("rookery.host", f, method, input)
    return {
      facet: f,
      reachable: () => this.rpc.has(f),
      /**
       * The host's applied features: the host's facets that implement rookery.feature, named host.<id>.f.<plugin>.<feature>
       * or, on newer hubs, host.<id>.f2.<plugin>.<feature>. The interface tells them apart, not the name's shape.
       */
      features: () =>
        this.rpc
          .facets()
          .filter((n) => n.startsWith(`${f}.`) && implementsIface(this.rpc.schema(n), "rookery.feature"))
          .sort()
          .map((n) => ({ facet: n, feature: featureOf(n.slice(f.length + 1)) })),
      status: () => c("Host.status", null),
      stats: () => c("Host.stats", null),
      update: () => c("Host.update", null),
      power: (verb: host.PowerVerb, force: boolean) => c("Host.power", { verb, force }),
      sessions: (all: boolean) => c(all ? "Sessions.listAll" : "Sessions.list", null),
      session: (id: string) => c("Sessions.get", id),
      open: (o: { kind: "terminal" | "process"; command?: string[]; size?: TermSize; title?: string }) =>
        c("Sessions.open", { kind: o.kind, command: o.command ?? [], env: {}, size: o.size, title: o.title }),
      openAs: (o: { account: string; size?: TermSize; title?: string }) =>
        c("Sessions.openPrivileged", {
          session: { kind: "terminal", command: [], env: {}, size: o.size, title: o.title },
          account: o.account,
        }),
      screen: (session: string) => c("Sessions.screen", { session, ansi: false }),
      output: (session: string, from?: number) => c("Sessions.output", { session, from }),
      /** Watches a session's output from an offset: the call's result says where it starts and which token it comes on. */
      attach: (session: string, from?: number): Call =>
        this.open("rookery.host", f, "Sessions.attach", { session, from, readOnly: true, input: 2 }),
      write: (session: string, data: Uint8Array) => c("Sessions.write", { session, data }),
      resize: (session: string, size: TermSize) => c("Sessions.resize", { session, size }),
      close: (session: string) => c("Sessions.close", session),
      /** Whether the host's rookeryd has the file methods that act as another account; an older one has not. */
      filesAs: () =>
        !!this.rpc.schema(f)?.services.some((s) => s.name === "Files" && s.methods.some((m) => m.name === "accounts")),
      /** The accounts the file methods may act as, with their roots; needs manage. */
      fileAccounts: () => c("Files.accounts", null),
      // The file methods act as the agent, or with an account other than the agent through the methods ending in As.
      list: (path: string, account?: string) =>
        asAccount(account) ? c("Files.listAs", { account, path, limit: 500 }) : c("Files.list", { path, limit: 500 }),
      read: async (path: string, length = 1 << 20, account?: string) => {
        const call = asAccount(account)
          ? this.open("rookery.host", f, "Files.readAs", { account, path, length })
          : this.open("rookery.host", f, "Files.read", { path, length })
        const out = (await call.result()) as host.FileData
        const data = await call.bytes(out.data)
        return { info: out.info, sha256: out.sha256, data }
      },
      /** What a path is, without its content; null when nothing is there. */
      stat: (path: string, account?: string) =>
        asAccount(account) ? c("Files.statAs", { account, path }) : c("Files.stat", path),
      /** Writes a file. With `ifMatch` (the SHA-256 it was read at) only while it still is that: else Aborted. */
      write_: async (path: string, data: Uint8Array, overwrite: boolean, account?: string, ifMatch?: Uint8Array) => {
        const call = asAccount(account)
          ? this.open("rookery.host", f, "Files.writeAs", { account, path, data: 1, overwrite, ifMatch })
          : this.open("rookery.host", f, "Files.write", { path, data: 1, overwrite, ifMatch })
        await call.sendBytes(1, data, true)
        return (await call.result()) as FileInfo
      },
      remove: (path: string, recursive: boolean, account?: string) =>
        asAccount(account) ? c("Files.removeAs", { account, path, recursive }) : c("Files.remove", { path, recursive }),
      /** Renames a file, a folder or a link in one step within its root; a taken name is AlreadyExists. */
      rename: (from: string, to: string, account?: string) =>
        asAccount(account) ? c("Files.renameAs", { account, from, to }) : c("Files.rename", { from, to }),
      /** The language servers the host offers, with whether each is installed. */
      lspServers: () => c("Lsp.servers", null),
      /** A language server in a workspace as a call: its stdout is byte token 0, what goes to its stdin token 1. */
      lspConnect: (server: string, workspace: string): Call =>
        this.open("rookery.host", f, "Lsp.connect", { server, workspace, data: 1 }),
      /** Joins a terminal: output on the token its result names, typing on INPUT, control frames on CONTROL. */
      join: (session: string, o: { readOnly?: boolean; size?: TermSize } = {}): Call =>
        this.open("rookery.host", f, "Sessions.attach", {
          session,
          readOnly: !!o.readOnly,
          input: 2,
          control: 3,
          size: o.size,
        }),
      /** The sessions, then each change: a snapshot first, and again after falling behind. */
      watch: (): Call => this.open("rookery.host", f, "Sessions.watch", null),
      terminals: {
        status: () => c("Terminals.status", null),
        templates: () => c("Terminals.templates", null),
        run: (o: { template?: string; command?: string[]; task?: string; title?: string; cwd?: string; size?: TermSize }) =>
          c("Terminals.run", {
            template: o.template || undefined,
            command: o.command ?? [],
            task: o.task || undefined,
            title: o.title || undefined,
            cwd: o.cwd || undefined,
            env: {},
            labels: {},
            keep: false,
            size: o.size,
          }),
        send: (session: string, text: string) => c("Terminals.send", { session, text, force: false, wait: false }),
        keys: (session: string, keys: string[]) => c("Terminals.keys", { session, keys }),
        interrupt: (session: string) => c("Terminals.interrupt", { session }),
        label: (session: string, labels: Record<string, string>) => c("Terminals.label", { session, labels }),
        keep: (session: string, keep: boolean) => c("Terminals.keep", { session, keep }),
        kill: (session: string) => c("Terminals.kill", session),
        put: async (session: string, name: string, data: Uint8Array) => {
          const call = this.open("rookery.host", f, "Terminals.put", { session, name, data: 1 })
          await call.sendBytes(1, data, true)
          return (await call.result()) as host.TerminalPlaced
        },
      },
      units: () => c("Units.list", null),
      unit: (name: string) => c("Units.get", name),
      unitAct: (unit: string, verb: UnitVerb) => c("Units.act", { unit, verb }),
      logs: (q: { unit?: string; priority?: number; limit?: number }) =>
        c("Logs.read", { unit: q.unit || none, priority: q.priority, limit: q.limit ?? 200 }),
      /** The ports on the host's loopback its features declare, which Network.connect reaches. */
      ports: () => c("Network.ports", null),
      /** A TCP connection to a declared port, as a call: its output is byte token 0, what it sends goes on token 1. */
      connect: (port: number): Call => this.open("rookery.host", f, "Network.connect", { port, data: 1 }),
    }
  }

  readonly mesh = {
    status: () => this.call("rookery.mesh", "Ca.status", null),
    certificates: (q: { expired?: boolean } = {}) =>
      this.call("rookery.mesh", "Ca.certificates", { expired: !!q.expired, limit: 200 }),
    revoke: (target: RevokeTarget, reason?: string) => this.call("rookery.mesh", "Ca.revoke", { target, reason: reason || none }),
    invites: () => this.call("rookery.mesh", "Invites.list", null),
    invite: (r: { name?: string; expiresInMs?: number; uses?: number }) => this.call("rookery.mesh", "Invites.invite", r),
    revokeInvite: (id: string) => this.call("rookery.mesh", "Invites.revoke", id),
  }

  readonly blobs = {
    /** Keeps bytes as a blob the caller put. */
    put: async (name: string, contentType: string, data: Uint8Array): Promise<blobs.BlobInfo> => {
      const call = this.open("magpie.blobs", "magpie.blobs", "Blobs.put", { name, contentType, size: data.length, data: 1 })
      await call.sendBytes(1, data, true)
      return (await call.result()) as blobs.BlobInfo
    },
    get: (id: string) => this.call("magpie.blobs", "Blobs.get", id),
    read: async (id: string): Promise<Uint8Array> => {
      // The data comes on token 1. It is read alongside the result, which waits for the call's end: a blob larger
      // than the credit window would otherwise hold the call open.
      const call = this.open("magpie.blobs", "magpie.blobs", "Blobs.read", { id })
      const [data] = await Promise.all([call.bytes(1), call.result()])
      return data
    },
  }

  readonly users = {
    me: () => this.call("magpie.users", "Users.me", null),
    updateMe: (r: { handle?: string; pronouns?: string; avatar?: string; removeAvatar?: boolean }) =>
      this.call("magpie.users", "Users.updateMe", r),
    search: (text: string, limit = 10) => this.call("magpie.users", "Users.search", { text, limit }),
    list: async (includeDisabled = true) =>
      (await this.call("magpie.users", "Users.list", { includeDisabled, limit: 500 })).users,
    setDisabled: (id: string, disabled: boolean) => this.call("magpie.users", "Users.setDisabled", { id, disabled }),
    /** Records a person before they first sign in, such as one just invited, so they can be put in groups. */
    ensure: (r: { principal: string; name?: string; email?: string }) => this.call("magpie.users", "Users.ensure", r),
    groups: () => this.call("magpie.users", "Groups.groups", null),
    createGroup: (name: string, description?: string) =>
      this.call("magpie.users", "Groups.createGroup", { name, description: description || none }),
    deleteGroup: (id: string) => this.call("magpie.users", "Groups.deleteGroup", id),
    members: (id: string) => this.call("magpie.users", "Groups.members", id),
    addMember: (group: string, user: string) => this.call("magpie.users", "Groups.addMember", { group, user }),
    removeMember: (group: string, user: string) => this.call("magpie.users", "Groups.removeMember", { group, user }),
  }

  /**
   * The identity provider's accounts, for administrators, on the hub's accounts facet; the one place that picks it.
   * Present only while the hub has one: the views hide account administration otherwise.
   */
  readonly accounts = {
    available: () => this.has("rookery.accounts"),
    list: async () => {
      const out: accounts.Account[] = []
      let after: Uint8Array | undefined
      for (;;) {
        const page = await this.call("rookery.accounts", "Accounts.list", { limit: 500, after })
        out.push(...page.accounts)
        if (!page.next) return out
        after = page.next
      }
    },
    invite: (email: string, name: string, mail: boolean) =>
      this.call("rookery.accounts", "Accounts.invite", { email, name, mail }),
    deactivate: (subject: string) => this.call("rookery.accounts", "Accounts.deactivate", subject),
    reactivate: (subject: string) => this.call("rookery.accounts", "Accounts.reactivate", subject),
    remove: (subject: string) => this.call("rookery.accounts", "Accounts.remove", subject),
    reset: (subject: string, mail: boolean) => this.call("rookery.accounts", "Accounts.reset", { subject, mail }),
  }

  /** Whether the hub has the access facet that serves a resource. */
  hasAccess(resource: string): boolean {
    return this.has(accessFacet(resource))
  }

  readonly access = {
    grants: (resource: string) => this.call(accessFacet(resource), "Access.grants", resource),
    grant: (resource: string, principal: string, level: Level) =>
      this.call(accessFacet(resource), "Access.grant", { resource, principal, level }),
    revoke: (resource: string, principal: string) => this.call(accessFacet(resource), "Access.revoke", { resource, principal }),
  }

  /** Which facet each job listed came from; a job not listed is Rookery's, which starts the jobs a flow follows. */
  private readonly jobFacets = new Map<string, JobFacet>()
  private jobFacet = (id: string): JobFacet => this.jobFacets.get(id) ?? "rookery.jobs"

  /** Rookery's jobs and Magpie's, those of the facets the hub has, newest first. */
  readonly jobs = {
    list: async (q: { states?: JobState[]; subject?: string; kinds?: string[]; limit?: number } = {}) => {
      const limit = q.limit ?? 100
      const lists = await Promise.all(
        JOB_FACETS.filter((f) => this.has(f)).map(async (f) => {
          const { jobs } = await this.call(f, "Jobs.list", {
            kinds: q.kinds ?? [],
            subject: q.subject || none,
            states: q.states ?? [],
            limit,
          })
          for (const j of jobs) this.jobFacets.set(j.id, f)
          return jobs
        }),
      )
      return lists
        .flat()
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, limit)
    },
    get: (id: string) => this.call(this.jobFacet(id), "Jobs.get", id),
    log: async (id: string, after?: number) => (await this.call(this.jobFacet(id), "Jobs.log", { id, after, limit: 1000 })).items,
    watch: (id: string): Call => this.open(this.jobFacet(id), this.jobFacet(id), "Jobs.watch", { id, log: true }),
    cancel: (id: string) => this.call(this.jobFacet(id), "Jobs.cancel", id),
    retry: (id: string) => this.call(this.jobFacet(id), "Jobs.retry", id),
  }

  /** The audit logs of Rookery and of Magpie, those of the facets the hub has, newest first. */
  readonly audit = {
    list: async (q: AuditQuery = {}) => {
      const limit = q.limit ?? 200
      const lists = await Promise.all(
        AUDIT_FACETS.filter((f) => this.has(f)).map(async (f) => {
          const { entries } = await this.call(f, "Audit.list", {
            actor: q.actor || none,
            actions: q.actions ?? [],
            subject: q.subject || none,
            failedOnly: !!q.failedOnly,
            limit,
          })
          return entries
        }),
      )
      return lists
        .flat()
        .sort((a, b) => b.at.getTime() - a.at.getTime())
        .slice(0, limit)
    },
  }

  readonly plugins = {
    sources: () => this.call("rookery.plugins", "Sources.list", null),
    addSource: (s: NewSource) =>
      this.call("rookery.plugins", "Sources.add", {
        kind: s.kind,
        location: s.location,
        ref: s.ref || none,
        releases: s.releases || none,
        releaseUrl: s.releaseUrl || none,
      }),
    removeSource: (id: string) => this.call("rookery.plugins", "Sources.remove", id),
    trust: (source: string, keys: string[]) => this.call("rookery.plugins", "Sources.trust", { source, keys }),
    /** Switch a git source between a ref and its releases in place; its plugins stay until the commit it finds is accepted. */
    setSource: (source: string, follow: { ref?: string; releases?: boolean; releaseUrl?: string }) =>
      this.call("rookery.plugins", "Sources.set", { source, ...follow }),
    check: (source?: string) => this.call("rookery.plugins", "Sources.check", { source }),
    accept: (source: string, commit: string, plugins: AcceptedPlugin[]) =>
      this.call("rookery.plugins", "Sources.accept", { source, commit, plugins }),
    list: () => this.call("rookery.plugins", "Plugins.list", null),
    get: (id: string) => this.call("rookery.plugins", "Plugins.get", id),
    review: (source: string, plugins: string[], commit?: string) =>
      this.call("rookery.plugins", "Plugins.review", { source, plugins, commit: commit || none }),
    install: (source: string, plugins: AcceptedPlugin[]) => this.call("rookery.plugins", "Plugins.install", { source, plugins }),
    uninstall: (id: string) => this.call("rookery.plugins", "Plugins.uninstall", id),
    setEnabled: (plugin: string, enabled: boolean) => this.call("rookery.plugins", "Plugins.setEnabled", { plugin, enabled }),
  }

  readonly provisioners = {
    list: () => this.call("rookery.provisioners", "Provisioners.list", null),
    check: (facet: string) => this.call("rookery.provisioners", "Provisioners.check", facet),
    /** A provisioner facet's schema, as the hub gave it to this session. */
    schema: (facet: string) => this.rpc.schema(facet),
  }

  readonly machines = {
    list: async (q: { provisioner?: string; host?: string } = {}) => {
      const out: Machine[] = []
      let after: Uint8Array | undefined
      for (;;) {
        const page = await this.call("rookery.machines", "Machines.list", {
          provisioner: q.provisioner || none,
          host: q.host || none,
          limit: 200,
          after,
        })
        out.push(...page.machines)
        if (!page.next || page.machines.length === 0) return out
        after = page.next
      }
    },
    get: (id: string) => this.call("rookery.machines", "Machines.get", id),
    create: (r: { name: string; provisioner: string; arguments: Record<string, unknown>; host?: NewHost }) =>
      this.call("rookery.machines", "Machines.create", {
        name: r.name,
        provisioner: r.provisioner,
        arguments: toValueMap(r.arguments),
        host: r.host,
      }),
    destroy: (id: string) => this.call("rookery.machines", "Machines.destroy", id),
    setPower: (id: string, state: "running" | "stopped") => this.call("rookery.machines", "Machines.setPower", { id, state }),
    refresh: (id: string) => this.call("rookery.machines", "Machines.refresh", id),
    exec: (id: string, command: string[]) => this.call("rookery.machines", "Machines.exec", { id, command }),
  }

  readonly services = {
    list: async (q: { host?: string; text?: string } = {}) => {
      const out: Service[] = []
      let after: Uint8Array | undefined
      for (;;) {
        const page = await this.call("rookery.services", "Services.list", {
          host: q.host || none,
          text: q.text || none,
          limit: 200,
          after,
        })
        out.push(...page.services)
        if (!page.next || page.services.length === 0) return out
        after = page.next
      }
    },
    get: (id: string) => this.call("rookery.services", "Services.get", id),
    create: (name: string, host: string, spec: ServiceSpec) =>
      this.call("rookery.services", "Services.create", { name, host, spec }),
    rename: (id: string, name: string) => this.call("rookery.services", "Services.update", { id, name }),
    put: (id: string, base: number, spec: ServiceSpec, note?: string) =>
      this.call("rookery.services", "Services.put", { id, base, spec, note: note || none }),
    revision: (id: string, revision: number) => this.call("rookery.services", "Services.revision", { id, revision }),
    revisions: (id: string, limit = 100) => this.call("rookery.services", "Services.revisions", { id, limit }),
    remove: (id: string, keepVolumes?: boolean) => this.call("rookery.services", "Services.remove", { id, keepVolumes }),
    deploy: (id: string, revision?: number, pull = false) =>
      this.call("rookery.services", "Deploys.deploy", { id, revision, pull }),
    rollback: (id: string, revision?: number) => this.call("rookery.services", "Deploys.rollback", { id, revision }),
    start: (id: string) => this.call("rookery.services", "Deploys.start", id),
    stop: (id: string) => this.call("rookery.services", "Deploys.stop", id),
    restart: (id: string) => this.call("rookery.services", "Deploys.restart", id),
    status: (id: string) => this.call("rookery.services", "Deploys.status", id),
    /** A service's container logs as a stream of LogItem: the tail, then new lines with follow. */
    logs: (id: string, tail: number, follow: boolean): Call =>
      this.open("rookery.services", "rookery.services", "Deploys.logs", { id, tail, follow }),
    terminal: (id: string, container?: string) =>
      this.call("rookery.services", "Deploys.terminal", { id, container: container || none }),
  }

  readonly volumes = {
    list: (host: string, sizes = false) => this.call("rookery.services", "Volumes.list", { host, all: false, sizes }),
    get: (host: string, name: string) => this.call("rookery.services", "Volumes.get", { host, name }),
    create: (host: string, name: string, owner?: string, keep?: boolean) =>
      this.call("rookery.services", "Volumes.create", { host, name, owner: owner || none, labels: {}, keep }),
    setKeep: (host: string, name: string, keep: boolean) => this.call("rookery.services", "Volumes.update", { host, name, keep }),
    remove: (host: string, name: string) => this.call("rookery.services", "Volumes.remove", { host, name }),
    prune: (host: string, dryRun: boolean) => this.call("rookery.services", "Volumes.prune", { host, dryRun }),
  }

  /** The global secrets of a namespace, by name, without their values. */
  readonly secrets = {
    list: (namespace: string) => this.call("rookery.secrets", "Secrets.list", { namespace, scope: "global" }),
    set: (namespace: string, name: string, value: string) =>
      this.call("rookery.secrets", "Secrets.set", {
        key: { namespace, name, scope: "global" },
        value: new TextEncoder().encode(value),
      }),
  }

  /** Settings, read at a place (a space) and written at one of its layers; global without one. */
  readonly settings = {
    get: (namespace: string, key: string, at: SettingPlace = {}) =>
      this.call("magpie.settings", "Settings.get", { namespace, key, space: at.space }),
    list: (namespace: string, at: SettingPlace = {}) =>
      this.call("magpie.settings", "Settings.list", { namespace, space: at.space }),
    namespaces: () => this.call("magpie.settings", "Settings.namespaces", null),
    set: (namespace: string, key: string, value: Value, layer: SettingLayerRef = { scope: "global" }, locked?: boolean) =>
      this.call("magpie.settings", "Settings.set", {
        namespace,
        key,
        scope: layer.scope,
        space: layer.space,
        value,
        locked,
      }),
    reset: (namespace: string, key: string, layer: SettingLayerRef = { scope: "global" }) =>
      this.call("magpie.settings", "Settings.reset", {
        namespace,
        key,
        scope: layer.scope,
        space: layer.space,
      }),
  }

  readonly documents = {
    create: (r: { parent: string; space?: string; title: string; content?: documents.Content }) =>
      this.call("magpie.documents", "Documents.create", r),
    get: (id: string) => this.call("magpie.documents", "Documents.get", id),
    /** The documents attached to an entity: a space's top pages (space://<hex>), or a page's own (document://<hex>). */
    list: (parent: string) => this.call("magpie.documents", "Documents.list", parent),
    rename: (id: string, title: string) => this.call("magpie.documents", "Documents.update", { id, title }),
    /** Moves a page next to a sibling (`after`, `before`), or under another space or page (`parent`). */
    move: (id: string, to: { parent?: string; after?: string; before?: string }) =>
      this.call("magpie.documents", "Documents.update", { id, ...to }),
    remove: (id: string) => this.call("magpie.documents", "Documents.delete", id),
    read: (id: string, format: documents.Format, version?: string) =>
      this.call("magpie.documents", "Documents.read", { id, format, ...(version ? { version } : {}) }),
    edit: (id: string, ops: documents.EditOp[]) => this.call("magpie.documents", "Documents.edit", { id, ops }),
    versions: (id: string) => this.call("magpie.documents", "Documents.versions", id),
    saveVersion: (id: string, name: string) => this.call("magpie.documents", "Documents.saveVersion", { id, name }),
    restore: (id: string, version: string) => this.call("magpie.documents", "Documents.restore", { id, version }),
    convert: (content: documents.Content, to: documents.Format) =>
      this.call("magpie.documents", "Documents.convert", { content, to }),
    /** Opens a document for live editing: the call, whose input data is byte token 1. */
    sync: (id: string) => this.open("magpie.documents", "magpie.documents", "Documents.sync", { id, data: 1 }),
  }

  readonly entities = {
    search: (text: string, opts: { schemes?: string[]; spaces?: string[]; limit?: number } = {}) =>
      this.call("magpie.entities", "Entities.search", {
        text,
        schemes: opts.schemes ?? [],
        spaces: opts.spaces ?? [],
        limit: opts.limit ?? 20,
      }),
    resolve: (uris: string[]) => this.call("magpie.entities", "Entities.resolve", uris),
    references: (uri: string, direction: entities.Direction) =>
      this.call("magpie.entities", "Entities.references", { uri, direction }),
  }

  /** The caller's notifications: their inbox, answers, the kinds they muted, and new ones as they come. */
  readonly notify = {
    list: (q: { unreadOnly?: boolean; limit?: number; after?: Uint8Array } = {}) =>
      this.call("magpie.notify", "Notify.list", {
        unreadOnly: q.unreadOnly ?? false,
        ...(q.limit ? { limit: q.limit } : {}),
        ...(q.after ? { after: q.after } : {}),
      }),
    /** No ids: all of them. */
    markRead: (ids: string[]) => this.call("magpie.notify", "Notify.markRead", { ids }),
    answer: (id: string, action: string) => this.call("magpie.notify", "Notify.answer", { id, action }),
    setPreference: (p: notify.Preference) => this.call("magpie.notify", "Notify.setPreference", p),
    preferences: () => this.call("magpie.notify", "Notify.preferences", null),
    watch: (): Call => this.open("magpie.notify", "magpie.notify", "Notify.watch", null),
  }

  /** Issues of the spaces with a key, their comments, labels and cycles, and a live watch of those that match. */
  readonly issues = {
    create: (r: Omit<issues.CreateIssue, "assignees" | "labels"> & { assignees?: string[]; labels?: string[] }) =>
      this.call("magpie.issues", "Issues.create", { ...r, assignees: r.assignees ?? [], labels: r.labels ?? [] }),
    get: (id: string) => this.call("magpie.issues", "Issues.get", { variant: "id", value: id }),
    byKey: (key: string) => this.call("magpie.issues", "Issues.get", { variant: "key", value: key }),
    update: (r: Omit<issues.UpdateIssue, "clear"> & { clear?: string[] }) =>
      this.call("magpie.issues", "Issues.update", { ...r, clear: r.clear ?? [] }),
    move: (r: issues.MoveIssue) => this.call("magpie.issues", "Issues.move", r),
    remove: (id: string) => this.call("magpie.issues", "Issues.delete", id),
    /** Those that match, then each change to them, as IssueEvent. */
    watch: (f: Partial<issues.IssueFilter>): Call => this.open("magpie.issues", "magpie.issues", "Issues.watch", issueFilter(f)),
    relate: (r: issues.Relate) => this.call("magpie.issues", "Issues.relate", r),
    unrelate: (r: issues.Relate) => this.call("magpie.issues", "Issues.unrelate", r),
    subscribe: (id: string, on: boolean) => this.call("magpie.issues", on ? "Issues.subscribe" : "Issues.unsubscribe", id),
    history: async (issue: string) => {
      const out: issues.Activity[] = []
      let after: Uint8Array | undefined
      for (;;) {
        const page = await this.call("magpie.issues", "Issues.history", { issue, limit: 200, after })
        out.push(...page.activity)
        if (!page.next || page.activity.length === 0) return out
        after = page.next
      }
    },
    states: (space: string) => this.call("magpie.issues", "Issues.states", space),
    comments: (issue: string) => this.call("magpie.issues", "Comments.comments", issue),
    comment: (r: issues.AddComment) => this.call("magpie.issues", "Comments.comment", r),
    editComment: (id: string, body: string) => this.call("magpie.issues", "Comments.editComment", { id, body }),
    deleteComment: (id: string) => this.call("magpie.issues", "Comments.deleteComment", id),
    labels: (space: string) => this.call("magpie.issues", "Labels.labels", space),
    createLabel: (r: issues.CreateLabel) => this.call("magpie.issues", "Labels.createLabel", r),
    cycles: (space: string) => this.call("magpie.issues", "Cycles.cycles", space),
  }

  /** Channels of spaces, direct and group conversations, their messages and read state, and a live watch of them. */
  readonly messages = {
    conversations: (q: Partial<messages.ConversationQuery> = {}) =>
      this.call("magpie.messages", "Conversations.conversations", { kinds: [], spaces: [], archived: false, ...q }),
    conversation: (id: string) => this.call("magpie.messages", "Conversations.conversation", id),
    /** The direct conversation with these people, or the unnamed group of them; a name always makes a new group. */
    open: (members: string[], name?: string) =>
      this.call("magpie.messages", "Conversations.open", { members, ...(name ? { name } : {}) }),
    createChannel: (r: messages.CreateChannel) => this.call("magpie.messages", "Conversations.createChannel", r),
    update: (r: messages.UpdateConversation) => this.call("magpie.messages", "Conversations.updateConversation", r),
    addMembers: (conversation: string, members: string[]) =>
      this.call("magpie.messages", "Conversations.addMembers", { conversation, members }),
    removeMembers: (conversation: string, members: string[]) =>
      this.call("magpie.messages", "Conversations.removeMembers", { conversation, members }),
    markRead: (conversation: string, seq: number) =>
      this.call("magpie.messages", "Conversations.markRead", { conversation, seq }),
    remove: (id: string) => this.call("magpie.messages", "Conversations.deleteConversation", id),
    post: (r: Omit<messages.PostMessage, "attachments"> & { attachments?: string[] }) =>
      this.call("magpie.messages", "Messages.post", { ...r, attachments: r.attachments ?? [] }),
    edit: (id: string, body: string) => this.call("magpie.messages", "Messages.editMessage", { id, body }),
    delete: (id: string) => this.call("magpie.messages", "Messages.deleteMessage", id),
    react: (message: string, emoji: string) => this.call("magpie.messages", "Messages.react", { message, emoji }),
    unreact: (message: string, emoji: string) => this.call("magpie.messages", "Messages.unreact", { message, emoji }),
    page: (q: messages.MessageQuery) => this.call("magpie.messages", "Messages.messages", q),
    message: (id: string) => this.call("magpie.messages", "Messages.message", id),
    /** Each change in these conversations after the version given (from now when none), as ConversationEvent. */
    watch: (from: { conversation: string; version?: number }[]): Call =>
      this.open("magpie.messages", "magpie.messages", "Messages.watch", from),
  }

  /** Repositories registered as providers' locators, their change requests, statuses, actions and timelines. */
  readonly sources = {
    repositories: (spaceIds: string[] = []) => this.call("magpie.sources", "Repositories.repositories", { spaces: spaceIds }),
    repository: (id: string) => this.call("magpie.sources", "Repositories.repository", id),
    /** What a repository can be registered with, as far as the caller may use it. */
    providers: async (): Promise<RepoProvider[]> => {
      const facets = this.facetsOf("rookery.vcs")
      if (!facets.length) return []
      const hosts = this.has("rookery.hosts") ? await this.hosts.list() : []
      return facets.map((id) => {
        const hex = /(?:^|\/)host\.([0-9a-f]{32})\.vcs$/.exec(id)?.[1]
        const name = hosts.find((h) => h.id.replace(/-/g, "") === hex)?.name ?? id
        return { id, label: name, help: `Working copies in the files of ${name}.`, locator: "Folder" }
      })
    },
    register: (r: sources.RegisterRepository) => this.call("magpie.sources", "Repositories.register", r),
    updateRepository: (r: sources.UpdateRepository) => this.call("magpie.sources", "Repositories.updateRepository", r),
    removeRepository: (id: string) => this.call("magpie.sources", "Repositories.removeRepository", id),
    /** A repository's change requests, the most recently changed first, up to `limit`. */
    changes: async (repository: string, categories: ChangeCategory[] = [], limit = 200) => {
      const out: ChangeRequest[] = []
      let after: Uint8Array | undefined
      for (;;) {
        const page = await this.call("magpie.sources", "Changes.changes", {
          repository,
          categories,
          limit: Math.min(100, limit - out.length),
          after,
        })
        out.push(...page.changes)
        if (!page.next || page.changes.length === 0 || out.length >= limit) return out
        after = page.next
      }
    },
    change: (id: string) => this.call("magpie.sources", "Changes.change", id),
    createChange: (r: Omit<sources.CreateChange, "reviewers" | "draft"> & { reviewers?: string[]; draft?: boolean }) =>
      this.call("magpie.sources", "Changes.createChange", { reviewers: [], draft: false, ...r }),
    updateChange: (r: sources.UpdateChange) => this.call("magpie.sources", "Changes.updateChange", r),
    review: (change: string, verdict: Verdict, body?: string) =>
      this.call("magpie.sources", "Changes.review", { change, verdict, ...(body ? { body } : {}) }),
    comment: (r: sources.PostComment) => this.call("magpie.sources", "Changes.comment", r),
    comments: (change: string) => this.call("magpie.sources", "Changes.comments", change),
    statuses: (target: SourceTarget) => this.call("magpie.sources", "Statuses.statuses", target),
    actions: (target: SourceTarget) => this.call("magpie.sources", "Actions.actions", target),
    invoke: (namespace: string, action: string, target: SourceTarget, input: Record<string, unknown>) =>
      this.call("magpie.sources", "Actions.invoke", { namespace, action, target, input: toValueMap(input) }),
    /** One run of an action by its id: where it stands and what its plugin said. */
    run: (id: string) => this.call("magpie.sources", "Actions.get", id),
    events: (q: sources.EventQuery) => this.call("magpie.sources", "Timeline.events", q),
    /** A space's sources in its order: repositories, folders on hosts and documents. */
    spaceSources: (space: string) => this.call("magpie.sources", "Spaces.sources", space),
    addSource: (r: sources.AddSource) => this.call("magpie.sources", "Spaces.addSource", r),
    updateSource: (r: sources.UpdateSource) => this.call("magpie.sources", "Spaces.updateSource", r),
    removeSource: (id: string) => this.call("magpie.sources", "Spaces.removeSource", id),
    /** The timeline after a seq, then each new event, as SourceEvent. */
    watchEvents: (q: sources.EventQuery): Call => this.open("magpie.sources", "magpie.sources", "Timeline.watchEvents", q),
  }

  /** A repository at its provider: any facet that implements rookery.vcs, told apart by the repository's locator. */
  vcs(provider: string, repo: string) {
    const c = <M extends MethodOf<"rookery.vcs">>(method: M, input: In<"rookery.vcs", M>) =>
      this.callAs("rookery.vcs", provider, method, input)
    return {
      info: () => c("Repository.info", { repo }),
      branches: () => c("Repository.branches", { repo }),
      tags: () => c("Repository.tags", { repo }),
      log: (q: { from?: string; path?: string; limit?: number; after?: Uint8Array } = {}) => c("Repository.log", { repo, ...q }),
      revision: (revision: string) => c("Repository.revision", { repo, revision }),
      diff: (q: { from?: string; to?: string; paths?: string[]; group?: string; maxBytes?: number } = {}) =>
        c("Repository.diff", { repo, paths: [], ...q }),
      tree: (revision?: string, path?: string) =>
        c("Repository.tree", { repo, ...(revision ? { revision } : {}), ...(path ? { path } : {}) }),
      read: (path: string, revision?: string, limit?: number) =>
        c("Repository.read", { repo, path, ...(revision ? { revision } : {}), ...(limit ? { limit } : {}) }),
      status: () => c("WorkingCopy.status", { repo }),
      stage: (paths: string[] = []) => c("WorkingCopy.stage", { repo, paths }),
      unstage: (paths: string[] = []) => c("WorkingCopy.unstage", { repo, paths }),
      commit: (message: string, paths: string[] = []) => c("WorkingCopy.commit", { repo, message, paths }),
      amend: (message: string, paths: string[] = []) => c("WorkingCopy.amend", { repo, message, paths }),
      push: (branch?: string) => c("WorkingCopy.push", { repo, ...(branch ? { branch } : {}) }),
      switchBranch: (branch: string) => c("WorkingCopy.switchBranch", { repo, branch }),
      createBranch: (name: string, from?: string, switchTo = false) =>
        c("WorkingCopy.createBranch", { repo, name, ...(from ? { from } : {}), switch: switchTo }),
      deleteBranch: (branch: string) => c("WorkingCopy.deleteBranch", { repo, branch }),
      merge: (source: string, target: string, message?: string) =>
        c("WorkingCopy.merge", { repo, source, target, ...(message ? { message } : {}) }),
      stack: () => c("WorkingCopy.stack", { repo }),
      locks: () => c("WorkingCopy.locks", { repo }),
      lock: (paths: string[]) => c("WorkingCopy.lock", { repo, paths }),
      unlock: (paths: string[]) => c("WorkingCopy.unlock", { repo, paths }),
      setSparse: (paths: string[]) => c("WorkingCopy.setSparse", { repo, paths }),
    }
  }

  readonly spaces = {
    personal: () => this.call("magpie.spaces", "Spaces.get", { variant: "personal", value: null }),
    list: () => this.call("magpie.spaces", "Spaces.list", null),
    get: (id: string) => this.call("magpie.spaces", "Spaces.get", { variant: "id", value: id }),
    kinds: () => this.call("magpie.spaces", "Spaces.kinds", null),
    create: (r: { name: string; kind: string; parent?: string; description?: string; slug?: string; key?: string }) =>
      this.call("magpie.spaces", "Spaces.create", r),
    update: (r: spaces.UpdateSpace) => this.call("magpie.spaces", "Spaces.update", r),
  }
}
