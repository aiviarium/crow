// Documents: the sync framing, the provider against a fake of the hub's replica, the store and collections of pages,
// and the editor's pieces for pages ([[ links, code colours, outline). Two real browsers editing one page against the
// real hub are in e2e/documents.ts.

import { afterEach, expect, describe as group, test } from "bun:test"
import { Api, type DocumentInfo } from "@crow/console/api"
import { spaceResource } from "@crow/console/common"
import { Code, RpcError } from "@crow/console/rpc"
import { FakeRpc } from "@crow/console/test/fake"
import { flush, NS, testUi, until } from "@crow/console/test/render"
import { highlight } from "@crow/kit/highlight.js"
import * as decoding from "lib0/decoding"
import * as encoding from "lib0/encoding"
import { EditorState } from "prosemirror-state"
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import * as authProtocol from "y-protocols/auth"
import * as awarenessProtocol from "y-protocols/awareness"
import * as syncProtocol from "y-protocols/sync"
import * as Y from "yjs"
import { frame, syncRefused, Unframer } from "../src/docsync"
import { codeColour, headingsOf, type Tokenizer } from "../src/editor/docs"
import { createField, type Features } from "../src/editor/field"
import { parseMarkdown, toMarkdown } from "../src/editor/markdown"
import { textOf } from "../src/editor/plain"
import { type DocCache, DocProvider, type SyncConnection, type SyncState } from "../src/editor/provider"
import { buildSchema } from "../src/editor/schema"
import {
  docIdOf,
  docUri,
  documentsPlace,
  documentsStore,
  fileNameOf,
  markdownTitle,
  statusText,
  UNTITLED,
} from "../src/views/documents"

const MSG = { sync: 0, awareness: 1, auth: 2 }
const message = (type: number, write: (e: encoding.Encoder) => void) => {
  const e = encoding.createEncoder()
  encoding.writeVarUint(e, type)
  write(e)
  return encoding.toUint8Array(e)
}

/** Messages one way, in order, until the pipe ends or breaks. */
class Pipe implements AsyncIterable<Uint8Array> {
  private items: Uint8Array[] = []
  private wake: (() => void) | undefined
  private done = false
  private error: unknown

  push(m: Uint8Array) {
    if (this.done) return
    this.items.push(m)
    this.wake?.()
  }
  end(error?: unknown) {
    this.done = true
    this.error = error
    this.wake?.()
  }
  async *[Symbol.asyncIterator]() {
    for (;;) {
      const m = this.items.shift()
      if (m) {
        yield m
        continue
      }
      if (this.done) {
        if (this.error) throw this.error
        return
      }
      await new Promise<void>((ok) => (this.wake = ok))
      this.wake = undefined
    }
  }
}

/**
 * The hub's replica as the documents facet runs it: on joining it sends a viewer the read-only notice, then its step 1
 * and who is here; it answers a step 1 with a step 2, applies an editor's updates and passes them to the others.
 */
class Replica {
  readonly doc = new Y.Doc()
  readonly awareness = new awarenessProtocol.Awareness(this.doc)
  readonly subs = new Set<{ out: Pipe; write: boolean; clients: Set<number> }>()
  /** Messages from the clients go nowhere while it is false: the network is down. */
  up = true

  constructor() {
    this.awareness.setLocalState(null)
    this.doc.on("update", (u: Uint8Array, origin: unknown) => {
      const msg = message(MSG.sync, (e) => syncProtocol.writeUpdate(e, u))
      for (const s of this.subs) if (s !== origin) s.out.push(msg)
    })
    this.awareness.on("update", ({ added, updated, removed }: Record<string, number[]>, origin: unknown) => {
      const clients = [...added!, ...updated!, ...removed!]
      const msg = message(MSG.awareness, (e) =>
        encoding.writeVarUint8Array(e, awarenessProtocol.encodeAwarenessUpdate(this.awareness, clients)),
      )
      for (const s of this.subs) if (s !== origin) s.out.push(msg)
    })
  }

  /** A connection as docConnection gives one; `connects` counts them. */
  connects = 0
  connect = (write = true): SyncConnection => {
    this.connects++
    const out = new Pipe()
    const sub = { out, write, clients: new Set<number>() }
    if (!this.up) {
      const e = new Error("unreachable")
      out.end(e)
      return { ready: Promise.reject(e), messages: out, send() {}, close() {} }
    }
    this.subs.add(sub)
    if (!write) out.push(message(MSG.auth, (e) => authProtocol.writePermissionDenied(e, "read-only")))
    out.push(message(MSG.sync, (e) => syncProtocol.writeSyncStep1(e, this.doc)))
    const states = [...this.awareness.getStates().keys()]
    if (states.length)
      out.push(
        message(MSG.awareness, (e) =>
          encoding.writeVarUint8Array(e, awarenessProtocol.encodeAwarenessUpdate(this.awareness, states)),
        ),
      )
    return {
      ready: Promise.resolve({ readOnly: false }),
      messages: out,
      // As over the network: later, and not at all once it is down.
      send: (m) => queueMicrotask(() => this.subs.has(sub) && this.up && this.receive(sub, m)),
      close: () => this.leave(sub),
    }
  }

  /** Drops every connection, as when the network goes. */
  drop() {
    for (const s of [...this.subs]) {
      this.leave(s)
      s.out.end(new Error("connection lost"))
    }
  }

  private leave(sub: { out: Pipe; clients: Set<number> }) {
    if (!this.subs.delete(sub as never)) return
    if (sub.clients.size) awarenessProtocol.removeAwarenessStates(this.awareness, [...sub.clients], sub)
    sub.out.end()
  }

  private receive(sub: { out: Pipe; write: boolean; clients: Set<number> }, m: Uint8Array) {
    const d = decoding.createDecoder(m)
    const type = decoding.readVarUint(d)
    if (type === MSG.sync) {
      const e = encoding.createEncoder()
      encoding.writeVarUint(e, MSG.sync)
      const kind = decoding.readVarUint(d)
      if (kind === syncProtocol.messageYjsSyncStep1) syncProtocol.readSyncStep1(d, e, this.doc)
      else {
        if (!sub.write) return
        Y.applyUpdate(this.doc, decoding.readVarUint8Array(d), sub)
      }
      if (encoding.length(e) > 1) sub.out.push(encoding.toUint8Array(e))
    } else if (type === MSG.awareness) {
      const update = decoding.readVarUint8Array(d)
      const ud = decoding.createDecoder(update)
      const n = decoding.readVarUint(ud)
      for (let i = 0; i < n; i++) {
        const client = decoding.readVarUint(ud)
        decoding.readVarUint(ud)
        if (JSON.parse(decoding.readVarString(ud)) === null) sub.clients.delete(client)
        else sub.clients.add(client)
      }
      awarenessProtocol.applyAwarenessUpdate(this.awareness, update, sub)
    }
  }

  stop() {
    this.drop()
    this.awareness.destroy()
  }
}

/** A cache in memory, as IndexedDB keeps one. */
function memoryCache(): DocCache & { kept: Map<string, Uint8Array> } {
  const kept = new Map<string, Uint8Array>()
  return {
    kept,
    load: async (k) => kept.get(k),
    save: async (k, s) => void kept.set(k, s),
    drop: async (k) => void kept.delete(k),
  }
}

const live: { stop(): void }[] = []
afterEach(() => {
  for (const x of live.splice(0)) x.stop()
})

function replica() {
  const r = new Replica()
  live.push(r)
  return r
}

/** A client of the replica: its own document, presence and provider. */
function client(r: Replica, o: { write?: boolean; cache?: DocCache; key?: string; doc?: Y.Doc } = {}) {
  const doc = o.doc ?? new Y.Doc()
  const awareness = new awarenessProtocol.Awareness(doc)
  const states: SyncState[] = []
  const p = new DocProvider({
    doc,
    awareness,
    key: o.key ?? "page",
    connect: () => r.connect(o.write ?? true),
    ...(o.cache ? { cache: o.cache } : {}),
    fatal: syncRefused,
    retry: { first: 5, most: 20 },
    settleMs: 5,
  })
  p.subscribe((s) => states.push(s))
  live.push({
    stop: () => {
      p.destroy()
      awareness.destroy()
    },
  })
  return { doc, awareness, p, states, text: doc.getText("t") }
}

const status = (c: { p: DocProvider }) => c.p.state().status

group("framing", () => {
  test("a message goes through with its length in front, short and long", () => {
    const u = new Unframer()
    const long = new Uint8Array(300).fill(7)
    expect(frame(new Uint8Array([1, 2]))).toEqual(new Uint8Array([2, 1, 2]))
    expect([...frame(long).slice(0, 2)]).toEqual([0xac, 0x02])
    const got = u.push(new Uint8Array([...frame(new Uint8Array([1, 2])), ...frame(long), ...frame(new Uint8Array(0))]))
    expect(got.map((m) => m.length)).toEqual([2, 300, 0])
  })

  test("a message cut between chunks waits for the rest, even inside its length", () => {
    const u = new Unframer()
    const bytes = [...frame(new Uint8Array(200).fill(3)), ...frame(new Uint8Array([9]))]
    const got: Uint8Array[] = []
    for (const b of bytes) got.push(...u.push(new Uint8Array([b])))
    expect(got.map((m) => m.length)).toEqual([200, 1])
    expect(got[1]).toEqual(new Uint8Array([9]))
  })

  test("a length past the limit fails the stream", () => {
    const u = new Unframer()
    // 32 MB, in four bytes of length.
    expect(() => u.push(new Uint8Array([0x80, 0x80, 0x80, 0x10]))).toThrow(/bytes/)
  })

  test("a refusal stops the tries, a dropped connection doesn't", () => {
    expect(syncRefused(new RpcError(Code.notFound, "gone"))).toBe(true)
    expect(syncRefused(new RpcError(Code.permissionDenied, "no"))).toBe(true)
    expect(syncRefused(new RpcError(Code.unavailable, "down"))).toBe(false)
    expect(syncRefused(new Error("connection lost"))).toBe(false)
  })
})

group("provider", () => {
  test("two clients converge, each seeing the other's edits, and say saved once the replica has them", async () => {
    const r = replica()
    r.doc.getText("t").insert(0, "hello")
    const a = client(r)
    const b = client(r)
    await a.p.ready
    await b.p.ready
    expect(a.text.toString()).toBe("hello")
    a.text.insert(5, " world")
    expect(status(a)).toBe("saving")
    await until(() => b.text.toString() === "hello world", "b sees a's edit")
    await until(() => status(a) === "synced", "a is saved")
    expect(a.p.state().unsaved).toBe(false)
    b.text.insert(0, ">")
    await until(() => a.text.toString() === ">hello world", "a sees b's edit")
    expect(r.doc.getText("t").toString()).toBe(">hello world")
  })

  test("edits made at once in the same place come out the same on every side", async () => {
    const r = replica()
    const a = client(r)
    const b = client(r)
    await Promise.all([a.p.ready, b.p.ready])
    a.text.insert(0, "aaa")
    b.text.insert(0, "bbb")
    a.text.insert(1, "-")
    await until(() => a.text.toString().length === 7 && b.text.toString() === a.text.toString(), "both converge")
    expect(r.doc.getText("t").toString()).toBe(a.text.toString())
    await until(() => status(a) === "synced" && status(b) === "synced", "both saved")
  })

  test("edits made offline are kept on the device and sent when the connection is back", async () => {
    const r = replica()
    const cache = memoryCache()
    const a = client(r)
    const b = client(r, { cache })
    await Promise.all([a.p.ready, b.p.ready])
    r.up = false
    r.drop()
    await until(() => status(b) === "offline", "b is offline")
    b.text.insert(0, "kept")
    expect(b.p.state().unsaved).toBe(true)
    expect(statusText(b.p.state())).toBe("Offline · edits kept on this device")
    await until(() => cache.kept.has("page"), "the cache keeps the edit")
    r.up = true
    await until(() => a.text.toString() === "kept", "a gets the offline edit", 3000)
    await until(() => status(b) === "synced", "b is saved again", 3000)
    await until(() => !cache.kept.has("page"), "the cache lets the confirmed edit go")
  })

  test("an edit lost on its way is sent again on the next connection", async () => {
    const r = replica()
    const a = client(r)
    const b = client(r)
    await Promise.all([a.p.ready, b.p.ready])
    // The update leaves b, but the network goes before the replica takes it.
    r.up = false
    b.text.insert(0, "in flight")
    await flush()
    r.drop()
    r.up = true
    await until(() => a.text.toString() === "in flight", "a gets it after b reconnects", 3000)
    await until(() => status(b) === "synced", "b is saved", 3000)
  })

  test("a page kept on the device opens from the cache when the hub can't be reached, and merges when it can", async () => {
    const r = replica()
    r.doc.getText("t").insert(0, "server ")
    const earlier = new Y.Doc()
    earlier.getText("t").insert(0, "mine")
    const cache = memoryCache()
    cache.kept.set("page", Y.encodeStateAsUpdate(earlier))
    r.up = false
    const c = client(r, { cache })
    await c.p.ready
    expect(c.text.toString()).toBe("mine")
    expect(c.p.state().unsaved).toBe(true)
    r.up = true
    await until(() => status(c) === "synced", "it syncs", 3000)
    expect(c.text.toString()).toContain("server ")
    expect(c.text.toString()).toContain("mine")
    expect(r.doc.getText("t").toString()).toBe(c.text.toString())
  })

  test("a viewer is told it can't edit, and its own changes don't wait to be saved", async () => {
    const r = replica()
    r.doc.getText("t").insert(0, "read me")
    const v = client(r, { write: false })
    await v.p.ready
    expect(v.p.state().readOnly).toBe(true)
    v.text.insert(0, "x")
    await flush(20)
    expect(v.p.state().unsaved).toBe(false)
    expect(r.doc.getText("t").toString()).toBe("read me")
  })

  test("a refused document isn't tried again", async () => {
    let tries = 0
    const doc = new Y.Doc()
    const awareness = new awarenessProtocol.Awareness(doc)
    const err = new RpcError(Code.notFound, "no such document")
    const p = new DocProvider({
      doc,
      awareness,
      key: "gone",
      fatal: syncRefused,
      retry: { first: 1, most: 1 },
      connect: () => {
        tries++
        const out = new Pipe()
        out.end(err)
        return { ready: Promise.reject(err), messages: out, send() {}, close() {} }
      },
    })
    live.push({
      stop: () => {
        p.destroy()
        awareness.destroy()
      },
    })
    await until(() => !!p.state().refused, "refused")
    await flush(20)
    expect(tries).toBe(1)
    expect(statusText(p.state())).toBe("no such document")
  })

  test("each sees who else is here, and someone leaving goes at once", async () => {
    const r = replica()
    const a = client(r)
    const b = client(r)
    await Promise.all([a.p.ready, b.p.ready])
    a.awareness.setLocalStateField("user", { name: "Ada", color: "#0a7" })
    await until(
      () => (b.awareness.getStates().get(a.doc.clientID) as { user?: { name: string } })?.user?.name === "Ada",
      "b sees Ada",
    )
    const c = client(r)
    await c.p.ready
    await until(() => c.awareness.getStates().has(a.doc.clientID), "a newcomer sees Ada")
    a.p.destroy()
    await until(() => !b.awareness.getStates().has(a.doc.clientID), "Ada left")
  })

  test("a dropped connection forgets the others until it is back", async () => {
    const r = replica()
    const a = client(r)
    const b = client(r)
    await Promise.all([a.p.ready, b.p.ready])
    a.awareness.setLocalStateField("user", { name: "Ada" })
    await until(() => b.awareness.getStates().has(a.doc.clientID), "b sees Ada")
    r.up = false
    r.drop()
    await until(() => !b.awareness.getStates().has(a.doc.clientID), "b forgets Ada while offline")
    r.up = true
    await until(() => b.awareness.getStates().has(a.doc.clientID), "b sees Ada again", 3000)
  })

  test("a long page syncs in one go", async () => {
    const r = replica()
    const t = r.doc.getText("t")
    for (let i = 0; i < 2000; i++) t.insert(t.length, `Line ${i} of a long page, with some words in it.\n`)
    const a = client(r)
    // The page arrives as one update, not a line at a time.
    let updates = 0
    a.doc.on("update", () => updates++)
    await a.p.ready
    expect(a.text.length).toBe(t.length)
    expect(updates).toBe(1)
  })
})

group("page names", () => {
  test("a document's URI and id go both ways", () => {
    const id = "0f7c2a9e-1b3d-4c5e-8f60-123456789abc"
    expect(docUri(id)).toBe("document://0f7c2a9e1b3d4c5e8f60123456789abc")
    expect(docIdOf(docUri(id))).toBe(id)
    expect(docIdOf("user://0f7c2a9e1b3d4c5e8f60123456789abc")).toBeUndefined()
    expect(docIdOf("document://xyz")).toBeUndefined()
  })

  test("a Markdown file's title is its first heading, else its name; a file name has no slashes", () => {
    expect(markdownTitle("intro\n\n## Plan  ##\n\n# Later", "notes.md")).toBe("Plan")
    expect(markdownTitle("no heading", "Field notes.markdown")).toBe("Field notes")
    expect(fileNameOf("a/b: c?")).toBe("a-b- c-.md")
    expect(fileNameOf("  ")).toBe(`${UNTITLED}.md`)
  })

  test("the status says what is unusual", () => {
    expect(statusText({ status: "synced", readOnly: false, unsaved: false })).toBe("Saved")
    expect(statusText({ status: "saving", readOnly: false, unsaved: true })).toBe("Saving…")
    expect(statusText({ status: "offline", readOnly: false, unsaved: false })).toBe("Offline")
  })
})

group("editor for pages", () => {
  const s = buildSchema({ formatting: true, mentions: true, blocks: true })

  test("the editor holds every node and mark the hub's documents keep", () => {
    // The names the hub's schema keeps; a node the editor doesn't know is dropped when the page syncs.
    const nodes = [
      "paragraph",
      "heading",
      "code_block",
      "blockquote",
      "callout",
      "toggle",
      "horizontal_rule",
      "image",
      "file",
      "plugin_block",
    ]
    const lists = ["bullet_list", "ordered_list", "task_list", "list_item", "task_item", "mention", "hard_break"]
    for (const n of [...nodes, ...lists]) expect(s.nodes[n], n).toBeDefined()
    for (const m of ["strong", "em", "underline", "strike", "code", "link"]) expect(s.marks[m], m).toBeDefined()
  })

  test("Markdown keeps underline, files and links to pages", () => {
    const text = "Read <u>this</u> and [Launch notes](document://0f7c2a9e1b3d4c5e8f60123456789abc)"
    const doc = parseMarkdown(s, text)
    expect(doc.firstChild!.child(1).marks[0]!.type.name).toBe("underline")
    const link = doc.firstChild!.lastChild!
    expect(link.type.name).toBe("mention")
    expect(toMarkdown(doc)).toBe(text)
    expect(textOf(parseMarkdown(s, "a <u>b"))).toBe("a <u>b")
    const file = s.nodes.file!.create({ src: "https://example.com/a.pdf", name: "a.pdf" })
    expect(toMarkdown(s.node("doc", null, [file]))).toBe("[a.pdf](https://example.com/a.pdf)")
  })

  test("a toggle is <details> in Markdown, as the documents write it, and reads back on one line, nested and in quotes", () => {
    const text = "<details open>\n<summary>Plan **now**</summary>\n\n- one\n- two\n\n</details>\n\nafter"
    const doc = parseMarkdown(s, text)
    const t = doc.firstChild!
    expect(t.type.name).toBe("toggle")
    expect(t.attrs.open).toBe(true)
    expect(t.firstChild!.textContent).toBe("Plan now")
    expect(t.child(1).type.name).toBe("bullet_list")
    expect(toMarkdown(doc)).toBe(text)

    const one = parseMarkdown(s, "<details><summary>One line</summary>Body here</details>").firstChild!
    expect([one.type.name, one.attrs.open, one.childCount, one.lastChild!.textContent]).toEqual(["toggle", false, 2, "Body here"])
    const quoted = parseMarkdown(s, "> <details>\n> <summary>In a quote</summary>\n>\n> inside\n>\n> </details>")
    expect(quoted.firstChild!.firstChild!.type.name).toBe("toggle")
    const nested = parseMarkdown(
      s,
      "<details>\n<summary>Outer</summary>\n\n<details>\n<summary>Inner</summary>\n\ndeep\n\n</details>\n\n</details>",
    )
    expect(nested.firstChild!.child(1).type.name).toBe("toggle")
    expect(nested.childCount).toBe(1)
    // An empty toggle still closes after a blank line; one never closed stays text.
    const empty = s.node("doc", null, [s.nodes.toggle!.create(null, s.nodes.paragraph!.create(null, s.text("Empty")))])
    expect(toMarkdown(empty)).toBe("<details>\n<summary>Empty</summary>\n\n</details>")
    expect(parseMarkdown(s, "<details>\nno close").firstChild!.type.name).toBe("paragraph")
    expect(textOf(doc)).toContain("Plan now")
  })

  test("a toggle folds from its button, in the document for an editor and for themselves for a reader", async () => {
    const md = "<details open>\n<summary>Plan</summary>\n\nhidden part\n\n</details>"
    for (const readOnly of [false, true]) {
      const host = document.createElement("div")
      document.body.appendChild(host)
      const f = createField(host, { features: { formatting: true, blocks: true, markdown: true }, value: md, readOnly })
      const box = host.querySelector<HTMLElement>(".rk-toggle")!
      const button = box.querySelector<HTMLButtonElement>(".rk-toggle__button")!
      expect(box.dataset.toggle).toBe("open")
      expect(button.getAttribute("aria-expanded")).toBe("true")
      button.click()
      expect(box.dataset.toggle).toBe("closed")
      expect(button.getAttribute("aria-label")).toBe("Unfold")
      expect(f.value().startsWith("<details>\n")).toBe(!readOnly)
      f.destroy()
      host.remove()
    }
  })

  test("the outline lists the headings in quotes and callouts too, and skips empty ones", () => {
    const doc = parseMarkdown(s, "# One\n\ntext\n\n## \n\n> ### Two\n\n- # not in a list")
    expect(headingsOf(doc).map((h) => [h.level, h.text])).toEqual([
      [1, "One"],
      [3, "Two"],
    ])
  })

  const md: Features = { formatting: true, markdown: true, mentions: true, links: true, code: true }
  const pages = [
    { uri: "document://0f7c2a9e1b3d4c5e8f60123456789abc", label: "Launch notes" },
    { uri: "document://fedcba98765432100123456789abcdef", label: "Retro" },
  ]
  const links = {
    search: async (q: string) => pages.filter((p) => p.label.toLowerCase().includes(q.toLowerCase())),
    name: "Pages",
  }

  function field(value: string, more: Parameters<typeof createField>[1] = {}) {
    const el = document.createElement("div")
    document.body.append(el)
    const f = createField(el, { value, features: md, onChange: () => {}, links, ...more })
    return {
      f,
      done: () => {
        f.destroy()
        el.remove()
      },
    }
  }

  function type(f: ReturnType<typeof createField>, text: string) {
    const view = f.view
    for (const ch of text) {
      const { from, to } = view.state.selection
      const handled = view.someProp("handleTextInput", (h) => h(view, from, to, ch, () => view.state.tr.insertText(ch, from, to)))
      if (!handled) view.dispatch(view.state.tr.insertText(ch, from, to))
    }
  }

  test("[[ offers pages by title, with spaces, and Enter links the one picked", async () => {
    const { f, done } = field("")
    type(f, "See [[launch no")
    await flush()
    const opts = [...document.querySelectorAll(".rk-suggest [role=option]")].map((o) => o.textContent)
    expect(opts.length).toBe(1)
    expect(opts[0]).toContain("Launch notes")
    f.view.someProp("handleKeyDown", (h) => h(f.view, new KeyboardEvent("keydown", { key: "Enter" })))
    expect(f.value()).toBe(`See [Launch notes](${pages[0]!.uri}) `)
    done()
  })

  test("a click on a link to a page opens it; a person's mention stays put", async () => {
    const opened: string[] = []
    const { f, done } = field(`Go to [Retro](${pages[1]!.uri}) or ask [Ada](user://0123456789abcdef0123456789abcdef)`, {
      openLink: (u) => opened.push(u),
    })
    const [doc, person] = [...f.view.dom.querySelectorAll<HTMLElement>(".rk-mention")]
    expect(doc!.classList.contains("rk-mention--doc")).toBe(true)
    expect(doc!.textContent).toBe("Retro")
    const at = (el: HTMLElement) => f.view.posAtDOM(el, 0)
    for (const el of [doc!, person!]) {
      const pos = at(el)
      f.view.someProp("handleClickOn", (h) =>
        h(f.view, pos, f.view.state.doc.nodeAt(pos)!, pos, new MouseEvent("click", { button: 0 }), true),
      )
    }
    await flush(5)
    expect(opened).toEqual([pages[1]!.uri])
    done()
  })

  test("an edit on a long page colours only the code block it touched", () => {
    const parts: string[] = []
    for (let i = 0; i < 400; i++) parts.push(`## Part ${i}`, `Some **text** for part ${i}.`, "```ts\nconst x = 1\n```")
    const { f, done } = field(parts.join("\n\n"))
    expect(f.headings().length).toBe(400)
    let calls = 0
    const counting: Tokenizer = (code, language) => {
      calls++
      return highlight(code, language)
    }
    let state = EditorState.create({ doc: f.view.state.doc, plugins: [codeColour(counting)] })
    expect(calls).toBe(400)
    // Text in a heading touches no code block: nothing is coloured again, however many edits.
    for (let i = 0; i < 20; i++) state = state.apply(state.tr.insertText("x", 4))
    expect(calls).toBe(400)
    // An edit inside a block colours that block again, and no other.
    let block = -1
    state.doc.descendants((n, pos) => {
      if (block < 0 && n.type.name === "code_block") block = pos
      return block < 0
    })
    state = state.apply(state.tr.insertText("y", block + 1))
    expect(calls).toBe(401)
    done()
  })

  test("a code block naming its language is coloured, and again after an edit", async () => {
    const { f, done } = field("```js\nconst a = 1\n```")
    const kinds = () => [...f.view.dom.querySelectorAll("[class^=sp-syn-]")].map((e) => e.className)
    expect(kinds().length).toBeGreaterThan(0)
    const before = kinds().length
    const end = f.view.state.doc.firstChild!.nodeSize - 1
    f.view.dispatch(f.view.state.tr.insertText("\nreturn 2", end))
    expect(kinds().length).toBeGreaterThan(before)
    done()
  })
})

group("pages", () => {
  const SPACE = "11111111-2222-4333-8444-555555555555"
  const OTHER_SPACE = "66666666-7777-4888-9999-aaaaaaaaaaaa"
  const parent = spaceResource(SPACE)
  const at = new Date("2026-11-01T10:00:00Z")
  let n = 0
  const page = (title: string, under = parent): DocumentInfo => {
    const id = `0f7c2a9e-1b3d-4c5e-8f60-${String(++n).padStart(12, "0")}`
    return {
      id,
      uri: docUri(id),
      title,
      parent: under,
      space: SPACE,
      createdAt: at,
      createdBy: "user:ada",
      updatedAt: at,
      level: "manage",
    } as DocumentInfo
  }

  function setup(answers: { prompt?: unknown } = {}) {
    localStorage.clear()
    const fake = new FakeRpc()
    fake.facetNames.push("magpie.documents", "magpie.spaces", "magpie.entities")
    const docs: DocumentInfo[] = [page("Launch notes"), page("")]
    docs.push(page("Checklist", docs[0]!.uri))
    fake.on("magpie.documents", "Documents.list", async (p: string) => docs.filter((d) => d.parent === p))
    fake.on("magpie.documents", "Documents.create", async (r: { parent: string; title: string }) => {
      const d = page(r.title, r.parent)
      docs.push(d)
      return d
    })
    // The fake keeps the hub's order in the array: a move takes a page out and puts it by its new neighbours.
    fake.on(
      "magpie.documents",
      "Documents.update",
      async (r: { id: string; title?: string; parent?: string; after?: string; before?: string }) => {
        const d = docs.find((x) => x.id === r.id)!
        d.title = r.title ?? d.title
        if (r.parent || r.after || r.before) {
          docs.splice(docs.indexOf(d), 1)
          d.parent = r.parent ?? d.parent
          const a = docs.findIndex((x) => x.id === r.after)
          const b = docs.findIndex((x) => x.id === r.before)
          docs.splice(a >= 0 ? a + 1 : b >= 0 ? b : docs.length, 0, d)
        }
        return { ...d }
      },
    )
    fake.on("magpie.documents", "Documents.delete", async (id: string) => {
      docs.splice(
        docs.findIndex((d) => d.id === id),
        1,
      )
      return null
    })
    fake.on("magpie.spaces", "Spaces.get", async () => ({ id: SPACE, name: "Ada" }) as never)
    fake.on(
      "magpie.spaces",
      "Spaces.list",
      async () =>
        [
          { id: SPACE, name: "Ada" },
          { id: OTHER_SPACE, name: "Studio" },
        ] as never,
    )
    const t = testUi(answers)
    const ctx = { api: new Api(fake), ui: t.ui, ns: NS }
    const store = documentsStore(ctx)
    const place = documentsPlace(ctx, store)
    live.push({
      stop: () => {
        place.stop()
        store.stop()
        t.dispose()
      },
    })
    return { fake, docs, store, place, ctx, toasts: t.toasts }
  }

  test("a space's pages list with their subpages, untitled ones as Untitled", async () => {
    const { place, store } = setup()
    const target = { kind: `${NS}.space`, id: SPACE, label: "Studio" }
    expect(place.spaceCollection.items({}, target)).toEqual([])
    await until(() => (store.children(parent)?.length ?? 0) === 2, "the top pages")
    await until(() => !!store.children(store.children(parent)![0]!.uri), "the subpages")
    const items = place.spaceCollection.items({}, target)
    expect(items.map((i) => i.label)).toEqual(["Launch notes", UNTITLED])
    expect(items[0]!.children?.map((c) => c.label)).toEqual(["Checklist"])
    expect(place.targets()).toEqual([target])
  })

  test("the person's own pages are their personal space's, with favourites from elsewhere pinned first", async () => {
    const { place, store } = setup()
    await until(() => place.ownCollection.items({}).length === 2, "own pages")
    store.setFavourite({ id: "0f7c2a9e-1b3d-4c5e-8f60-999999999999", title: "Elsewhere" }, true)
    const items = place.ownCollection.items({})
    expect(items[0]).toMatchObject({ label: "Elsewhere", pinned: true })
    expect(items.slice(1).map((i) => i.label)).toEqual(["Launch notes", UNTITLED])
    expect(JSON.parse(localStorage.getItem(`crow.${NS}.documents.favourites`)!)[0].title).toBe("Elsewhere")
  })

  test("a new page is made in its parent and opened; the tree has it", async () => {
    const { place, store, fake } = setup()
    await until(() => !!store.children(parent), "the top pages")
    const changes: number[] = []
    store.onChange(() => changes.push(1))
    await place.newPage(parent, SPACE)
    const made = fake.called("Documents.create").at(-1)!.input as { title: string; content: { variant: string } }
    expect(made.title).toBe("")
    expect(made.content.variant).toBe("prosemirror")
    expect(store.children(parent)!.length).toBe(3)
    expect(changes.length).toBeGreaterThan(0)
  })

  test("a page's new title reaches the tree, the favourites and the recent pages", async () => {
    const { store } = setup()
    await until(() => !!store.children(parent), "the top pages")
    const d = store.children(parent)![1]!
    store.setFavourite({ id: d.id, title: UNTITLED }, true)
    store.visited(d)
    store.learn({ ...d, title: "Retro" })
    expect(store.children(parent)![1]!.title).toBe("Retro")
    expect(store.favourites()[0]!.title).toBe("Retro")
    expect(store.recent()[0]!.title).toBe("Retro")
    expect(store.find("ret").map((x) => x.title)).toEqual(["Retro"])
  })

  test("a page moves by its neighbours and under another page, drawn there before the hub answers", async () => {
    const { store, fake } = setup()
    await until(() => (store.children(parent)?.length ?? 0) === 2, "the top pages")
    const [launch, untitled] = store.children(parent)!
    const moving = store.move(untitled!, { before: launch!.id })
    // At once, before the hub answers.
    expect(store.children(parent)!.map((d) => d.id)).toEqual([untitled!.id, launch!.id])
    await moving
    expect(fake.called("Documents.update").at(-1)!.input).toEqual({ id: untitled!.id, before: launch!.id })
    expect(store.children(parent)!.map((d) => d.id)).toEqual([untitled!.id, launch!.id])

    await until(() => !!store.children(launch!.uri), "the subpages")
    const checklist = store.children(launch!.uri)![0]!
    await store.move(untitled!, { parent: launch!.uri, after: checklist.id })
    expect(fake.called("Documents.update").at(-1)!.input).toEqual({ id: untitled!.id, parent: launch!.uri, after: checklist.id })
    expect(store.children(parent)!.map((d) => d.title)).toEqual(["Launch notes"])
    expect(store.children(launch!.uri)!.map((d) => d.title)).toEqual(["Checklist", ""])
    expect(store.get(untitled!.id)!.parent).toBe(launch!.uri)
  })

  test("a refused move goes back to where the hub has it", async () => {
    const { store, fake } = setup()
    await until(() => (store.children(parent)?.length ?? 0) === 2, "the top pages")
    fake.on("magpie.documents", "Documents.update", async () => {
      throw new RpcError(Code.permissionDenied, "no use on the parent")
    })
    const [launch, untitled] = store.children(parent)!
    await expect(store.move(untitled!, { before: launch!.id })).rejects.toThrow()
    expect(store.children(parent)!.map((d) => d.id)).toEqual([launch!.id, untitled!.id])
  })

  test("the page tree arranges in place: Arrange marks it, Alt and the arrows move a page, Done ends it", async () => {
    const { store, place, fake } = setup()
    const target = { kind: `${NS}.space`, id: SPACE, label: "Ada" }
    const el = document.createElement("div")
    el.className = "sp-ui"
    document.body.appendChild(el)
    const r = createRoot(el)
    const Page = place.spaceCollection.page
    act(() => r.render(createElement(Page, { collection: {} as never, target })))
    try {
      await until(() => el.querySelectorAll("[role=treeitem]").length === 2, "the tree")
      const tree = el.querySelector<HTMLElement>("[role=tree]")!
      expect(tree.hasAttribute("data-arranging")).toBe(false)
      const button = (name: string) => [...el.querySelectorAll("button")].find((b) => b.textContent === name)
      act(() => button("Arrange")!.click())
      expect(tree.hasAttribute("data-arranging")).toBe(true)
      expect(tree.querySelectorAll(".sp-tree__grip").length).toBe(2)
      const [launch, untitled] = store.children(parent)!
      const item = tree.querySelector(`[data-value="${untitled!.id}"]`)!
      act(() => {
        item.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", altKey: true, bubbles: true, cancelable: true }))
      })
      await until(() => fake.called("Documents.update").length === 1, "the move")
      expect(fake.called("Documents.update")[0]!.input).toEqual({ id: untitled!.id, before: launch!.id })
      await until(() => tree.querySelector("[role=treeitem]")?.getAttribute("data-value") === untitled!.id, "drawn first")
      act(() => button("Done")!.click())
      expect(tree.hasAttribute("data-arranging")).toBe(false)
    } finally {
      act(() => r.unmount())
      el.remove()
    }
  })

  test("Move to offers the space's top, its pages and other spaces, and moves the page to the one picked", async () => {
    const { store, place, fake, ctx } = setup()
    await until(() => !!store.children(parent) && !!store.children(store.children(parent)![0]!.uri), "the tree")
    const [launch] = store.children(parent)!
    const checklist = store.children(launch!.uri)![0]!
    let asked: { field: { options: { value: string; label?: string }[] } } | undefined
    ctx.ui.prompt = (async (o: typeof asked) => {
      asked = o
      return parent
    }) as never
    place
      .pageMenu(checklist)
      .find((m) => m.label === "Move to…")!
      .run?.()
    await until(() => store.children(parent)!.length === 3, "moved to the top")
    expect(asked!.field.options.map((o) => o.label)).toEqual(["Ada", expect.stringContaining("Untitled"), "Studio"])
    expect(fake.called("Documents.update").at(-1)!.input).toEqual({ id: checklist.id, parent })
  })

  test("searching pages asks the hub's index, in the space, and lists what matched", async () => {
    const { store, place, fake } = setup()
    const target = { kind: `${NS}.space`, id: SPACE, label: "Ada" }
    await until(() => (store.children(parent)?.length ?? 0) === 2, "the top pages")
    const hit = store.children(parent)![0]!
    fake.on("magpie.entities", "Entities.search", async () => ({
      hits: [
        {
          entity: { uri: hit.uri, scheme: "document", title: hit.title, private: false, updatedAt: at },
          score: 1,
          snippet: "the rollout on Friday",
        },
      ],
      counts: { document: 1 },
    }))
    // Until the hub answers: the titles read so far.
    expect(place.spaceCollection.items({ text: "launch" }, target).map((i) => i.label)).toEqual(["Launch notes"])
    await until(() => place.spaceCollection.items({ text: "launch" }, target)[0]?.description !== undefined, "the hits")
    const items = place.spaceCollection.items({ text: "launch" }, target)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ id: hit.id, label: "Launch notes", description: "the rollout on Friday" })
    expect(fake.called("Entities.search").at(-1)!.input).toEqual({
      text: "launch",
      schemes: ["document"],
      spaces: [SPACE],
      limit: 30,
    })
    // The person's own pages search every space.
    place.ownCollection.items({ text: "rollout" })
    await until(() => fake.called("Entities.search").length === 2, "a search of every space")
    expect(fake.called("Entities.search").at(-1)!.input).toMatchObject({ text: "rollout", spaces: [] })
  })

  test("deleting a page takes it from the tree and the marks", async () => {
    const { store, place } = setup()
    await until(() => !!store.children(parent), "the top pages")
    const d = store.children(parent)![0]!
    store.setFavourite({ id: d.id, title: d.title }, true)
    store.visited(d)
    const del = place.pageMenu(d).find((m) => m.label === "Delete")!
    del.run?.()
    await until(() => store.children(parent)!.length === 1, "it is gone")
    expect(store.favourites()).toEqual([])
    expect(store.recent()).toEqual([])
  })
})
