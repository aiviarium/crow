// A stand-in for rookery serve's rookery.server and rookery.web, with as much of rookery.console and rookery.plugins
// as the Settings pages read, as a node on Sparrow's reference hub (server.ts starts both). It answers from a small
// world in memory: a release newer than the server, a plugin it would break, and a web build fetched from a source.
// The dev hub serves a real rookery.server with no release to offer, so this is how the Server page meets one.
//
//   bun e2e/server-service.ts DOCS WS NODE   DOCS: the folder of interface documents server.ts wrote; WS: the hub;
//                                            NODE: the node's id. ROOKERY_STANDIN_LINK holds the link credential.

import { readFileSync } from "node:fs"
import { join } from "node:path"
import { cbor, connectWebSocket, Session, SparrowError, Status, schema } from "@aiviarium/sparrow"
import { BLOCKER } from "./server-blocker"

const [docs, ws, node] = process.argv.slice(2)
if (!docs || !ws || !node) throw new Error("usage: server-service.ts DOCS WS NODE")

/** A facet that implements an interface, from the interface's canonical document. */
function facetOf(id: number, name: string, doc: Uint8Array): schema.Facet {
  const i = schema.interfaceOf(cbor.decode(doc))
  return {
    id,
    name,
    version: i.version,
    types: i.types,
    services: i.services,
    sigils: i.sigils,
    implements: schema.interfaceHash(i),
    retired: [],
    annotations: {},
  }
}

const doc = (name: string) => readFileSync(join(docs, `${name}.cbor`))
const NAMES = ["rookery.console", "rookery.server", "rookery.web", "rookery.plugins"]


const hour = 3600_000
const at = (ago: number) => new Date(Date.now() - ago)

// The server runs 0.3.0; 0.4.0 is out and would break parrot.
const server = {
  version: "0.3.0",
  os: "linux",
  arch: "amd64",
  autoUpgrade: false,
  canUpgrade: true,
  release: {
    source: "github.com/aiviarium/rookery",
    latest: "0.4.0",
    notes: "https://github.com/aiviarium/rookery/releases/tag/v0.4.0",
    checkedAt: at(2 * hour),
    newer: true,
    blockers: [{ message: BLOCKER, plugin: "parrot", version: "0.12.0" }],
  },
  upgrade: undefined as undefined | Record<string, unknown>,
}

const digest = (c: string) => c.repeat(64)
const web = {
  source: { url: "https://github.com/aiviarium/crow/releases/download/v0.2.0/crow-web-0.2.0.tar.gz" },
  candidate: { digest: digest("b"), size: 2_400_000, checkedAt: at(hour / 2), verified: true, current: false } as
    | undefined
    | Record<string, unknown>,
  current: "aaaaaaaaaaaa",
  versions: [
    {
      id: "aaaaaaaaaaaa",
      digest: digest("a"),
      size: 2_300_000,
      files: 212,
      bytes: 9_800_000,
      at: at(30 * 24 * hour),
      origin: "https://github.com/aiviarium/crow/releases/download/v0.1.0/crow-web-0.1.0.tar.gz",
    },
  ] as Record<string, unknown>[],
}

const sources: Record<string, unknown>[] = [
  {
    id: "0190a0b0-0000-7000-8000-0000000000aa",
    kind: "git",
    location: "https://github.com/aiviarium/parrot",
    commit: "c".repeat(40),
    latest: "d".repeat(40),
    plugins: ["parrot"],
    releases: true,
    version: "0.12.0",
    latestVersion: "0.13.0",
  },
]

const handlers = {
  "rookery.console": {
    "Console.overview": () => ({ hosts: [], hostCounts: {}, running: [], failed: [], unread: 0 }),
  },
  "rookery.plugins": {
    "Sources.list": () => sources,
    "Plugins.list": () => [],
    "Sources.add": (r: Record<string, unknown>) => {
      const id = `0190a0b0-0000-7000-8000-0000000000${(0xab + sources.length).toString(16)}`
      sources.push({ id, kind: r.kind, location: r.location, commit: "", plugins: [], releases: r.releases })
      return { source: id, job: { id: "0190a0b0-0000-7000-8000-000000000002", kind: "plugins.source" } }
    },
  },
  "rookery.server": {
    "Server.status": () => server,
    "Server.checkRelease": () => ({ ...server, release: { ...server.release, checkedAt: new Date() } }),
    "Server.setAutoUpgrade": (on: boolean) => {
      server.autoUpgrade = on
      return server
    },
    "Server.upgrade": (r: { version?: string; force?: boolean }) => {
      if (server.release.blockers.length && !r.force)
        throw new SparrowError(Status.failed_precondition, server.release.blockers.map((b) => b.message).join(" "))
      server.upgrade = { id: "u1", state: "running", from: server.version, to: r.version ?? server.release.latest, at: new Date(), message: "fetching rookery-linux-amd64" }
      return { id: "0190a0b0-0000-7000-8000-000000000001", kind: "server.upgrade" }
    },
    "Server.backup": () => {
      throw new SparrowError(Status.unimplemented, "not in this stand-in")
    },
  },
  "rookery.web": {
    "Web.status": () => web,
    "Web.setSource": (s: { url: string }) => {
      web.source = s
      return web
    },
    "Web.removeSource": () => {
      ;(web as { source?: unknown }).source = undefined
      web.candidate = undefined
      return web
    },
    "Web.check": () => web,
    "Web.accept": (a: { digest: string }) => {
      const id = a.digest.slice(0, 12)
      web.versions.unshift({ id, digest: a.digest, size: 2_400_000, files: 214, bytes: 9_900_000, at: new Date(), origin: web.source?.url })
      web.current = id
      web.candidate = undefined
      return web
    },
    "Web.use": (u: { id: string }) => {
      web.current = u.id
      return web
    },
    "Web.upload": () => {
      throw new SparrowError(Status.unimplemented, "not in this stand-in")
    },
  },
}

const facets = NAMES.map((n, i) => facetOf(schema.FIRST_FREE_FACET_ID + i, n, doc(n)))
const session = await Session.connect(await connectWebSocket(ws), {
  schema: schema.makeSchema(node, "0.0.0", facets, { "sparrow.interfaceDocuments": NAMES.map(doc) }),
  handlers,
  auth: { scheme: "link", credentials: process.env.ROOKERY_STANDIN_LINK ?? "" },
})
await session.closed
