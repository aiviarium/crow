// The code stack without React: editors, their settings and menus, and language servers over a fake channel.

import { describe, expect, test } from "bun:test"
import { attachLanguageServer, createDiffEditor, createEditor, type LspChannel, languageId } from "../src/code/cm"
import { withoutReserved } from "../src/code/cm/keys"

const at = () => {
  const el = document.createElement("div")
  document.body.appendChild(el)
  return el
}

/** A language server's end of a channel: it answers initialize and records the rest. */
function fakeServer() {
  const seen: { method?: string; params?: unknown }[] = []
  let deliver: (m: string) => void = () => {}
  let closed: (code: number, reason: string) => void = () => {}
  let open = true
  const channel: LspChannel = {
    send(content) {
      const m = JSON.parse(content) as { id?: number; method?: string; params?: unknown }
      seen.push(m)
      if (m.method === "initialize")
        queueMicrotask(() =>
          deliver(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { capabilities: { renameProvider: true } } })),
        )
    },
    onMessage: (cb) => {
      deliver = cb
    },
    onError: () => {},
    onClose: (cb) => {
      closed = cb
    },
    dispose() {
      open = false
    },
  }
  return { channel, seen, drop: () => closed(1006, "gone"), isOpen: () => open }
}

describe("the editor", () => {
  test("shows and changes its text, reports edits, and follows read-only", async () => {
    const seen: string[] = []
    const e = await createEditor(at(), { value: "a", label: "Code", onChange: (v) => seen.push(v), path: "x.ts" })
    expect(e.value()).toBe("a")
    e.setValue("b")
    expect(e.value()).toBe("b")
    expect(seen).toEqual(["b"])
    e.setReadOnly(true)
    const menu = e.menu()
    expect(menu.find((i) => i.label === "Paste")?.disabled).toBe(true)
    expect(menu.find((i) => i.label === "Rename symbol")?.disabled).toBe(true)
    e.destroy()
  })

  test("settings change on the editor shown", async () => {
    const mount = at()
    const e = await createEditor(mount, { value: "a\nb", label: "Code" })
    expect(mount.querySelector(".cm-lineNumbers")).not.toBeNull()
    e.setOptions({ lineNumbers: false, wordWrap: "on" })
    expect(mount.querySelector(".cm-lineNumbers")).toBeNull()
    expect(mount.querySelector(".cm-lineWrapping")).not.toBeNull()
    e.destroy()
  })

  test("the keys the shell owns are not the editor's", () => {
    const kept = withoutReserved([{ key: "Mod-k" }, { key: "F1" }, { key: "Mod-Shift-p" }, { key: "Mod-f" }])
    expect(kept.map((b) => b.key)).toEqual(["Mod-f"])
  })

  test("language ids come from the file name", () => {
    expect([languageId("a/b.tsx"), languageId("main.go"), languageId("x.rs"), languageId("x", "heron")]).toEqual([
      "typescriptreact",
      "go",
      "rust",
      "heron",
    ])
  })
})

describe("the diff", () => {
  test("counts the changes and switches layout in place", async () => {
    const mount = at()
    const d = await createDiffEditor(mount, { original: "a\nb\n", modified: "a\nc\n", label: "Diff", sideBySide: false })
    expect(d.changes()).toBe(1)
    expect(mount.querySelector(".cm-mergeView")).toBeNull()
    d.setSideBySide(true)
    expect(mount.querySelector(".cm-mergeView")).not.toBeNull()
    expect(d.changes()).toBe(1)
    d.setSides("a\n", "a\n")
    expect(d.changes()).toBe(0)
    d.destroy()
  })
})

describe("language servers", () => {
  test("a server serves the editors of its languages, open before and after it", async () => {
    const early = await createEditor(at(), { value: "package a", label: "a", path: "/w/a.go" })
    const other = await createEditor(at(), { value: "x", label: "x", path: "/w/x.rs" })
    const server = fakeServer()
    const states: string[] = []
    const running = await attachLanguageServer({
      name: "gopls",
      languages: ["go"],
      workspace: "/w",
      open: async () => server.channel,
      onState: (s) => states.push(s),
    })
    expect(states).toEqual(["ready"])
    const init = server.seen.find((m) => m.method === "initialize")?.params as { rootUri?: string }
    expect(init.rootUri).toBe("file:///w")
    const later = await createEditor(at(), { value: "package b", label: "b", path: "/w/b.go" })
    const opened = server.seen
      .filter((m) => m.method === "textDocument/didOpen")
      .map((m) => (m.params as { textDocument: { uri: string } }).textDocument.uri)
    expect(opened.sort()).toEqual(["file:///w/a.go", "file:///w/b.go"])
    expect(later.menu().find((i) => i.label === "Rename symbol")?.disabled).toBe(false)
    expect(other.menu().find((i) => i.label === "Rename symbol")?.disabled).toBe(true)
    await running.dispose()
    expect(server.isOpen()).toBe(false)
    await running.closed
    expect(later.menu().find((i) => i.label === "Rename symbol")?.disabled).toBe(true)
    for (const e of [early, other, later]) e.destroy()
  })

  test("a dropped connection is opened again, and the files sent again", async () => {
    const e = await createEditor(at(), { value: "package a", label: "a", path: "/w/a.go" })
    const servers = [fakeServer(), fakeServer()]
    const states: string[] = []
    let reopened: () => void = () => {}
    const again = new Promise<void>((r) => {
      reopened = r
    })
    let n = 0
    const running = await attachLanguageServer({
      name: "gopls",
      languages: ["go"],
      open: async () => (servers[n++] as ReturnType<typeof fakeServer>).channel,
      reconnect: { delayMs: 1, maxAttempts: 3 },
      onState: (s) => {
        states.push(s)
        if (states.length === 3) reopened()
      },
    })
    ;(servers[0] as ReturnType<typeof fakeServer>).drop()
    await again
    expect(states).toEqual(["ready", "reconnecting", "ready"])
    expect((servers[1] as ReturnType<typeof fakeServer>).seen.some((m) => m.method === "textDocument/didOpen")).toBe(true)
    await running.dispose()
    e.destroy()
  })
})
