// A host's file in the editor: saving with the read SHA-256, conflicts and watched changes. It runs on the text area
// fallback; Monaco itself is in e2e/code.ts.

import { afterEach, beforeEach, expect, describe as group, jest, test } from "bun:test"
import { createHash } from "node:crypto"
import type { FileInfo } from "@crow/console/api"
import { RpcError } from "@crow/console/rpc"
import { draw, setValue, until } from "@crow/console/test/render"
import { act } from "react"
import { FileEditor, type FileStore, sha256 } from "../src/views/fileeditor"

const enc = new TextEncoder()
/** The host's own digest of a file: it has one whether or not this page can hash. */
const hostSha = (data: Uint8Array) => new Uint8Array(createHash("sha256").update(data).digest())

/** A page that can't hash, as on an origin without crypto.subtle, until `restore`. */
function noHashing(): () => void {
  const was = crypto.subtle.digest
  crypto.subtle.digest = (async () => {
    throw new Error("no crypto.subtle here")
  }) as typeof crypto.subtle.digest
  return () => {
    crypto.subtle.digest = was
  }
}
const info = (n: number, at = 1): FileInfo => ({
  path: "/srv/a.txt",
  kind: "file",
  size: n,
  mode: 0o644,
  modifiedAt: new Date(at * 1000),
})

/** A host's file: its text, a version that moves on every write from elsewhere, and the writes it saw. */
function host(initial: string) {
  const f = { text: initial, at: 1, writes: [] as { text: string; ifMatch?: Uint8Array }[] }
  const store: FileStore = {
    read: async () => {
      const data = enc.encode(f.text)
      return { info: info(data.length, f.at), sha256: hostSha(data), data }
    },
    stat: async () => info(enc.encode(f.text).length, f.at),
    write: async (data, ifMatch) => {
      const now = hostSha(enc.encode(f.text))
      if (ifMatch && Buffer.compare(ifMatch, now) !== 0) throw new RpcError(10, "a.txt changed since it was read")
      f.text = new TextDecoder().decode(data)
      f.at++
      f.writes.push({ text: f.text, ifMatch })
      return info(data.length, f.at)
    },
  }
  return { f, store }
}

const area = (el: HTMLElement) => el.querySelector("textarea")!
const type = (el: HTMLElement, v: string) => {
  setValue(area(el), v)
}
const button = (el: HTMLElement, name: string) =>
  [...el.querySelectorAll("button")].find((b) => b.textContent?.trim() === name) as HTMLButtonElement | undefined

group("FileEditor", () => {
  test("opens the file, shows it dirty after an edit, and saves with the hash it read", async () => {
    const h = host("one")
    const d = draw((ctx) => () => <FileEditor ctx={ctx} store={h.store} path="/srv/a.txt" writable watch={0} />)
    await until(() => d.el.querySelector("textarea") !== null, "the editor")
    expect(area(d.el).value).toBe("one")
    expect(d.el.querySelector("[data-file=clean]")).not.toBeNull()
    type(d.el, "two")
    await until(() => d.el.querySelector("[data-file=dirty]") !== null, "the dirty state")
    button(d.el, "Save")!.click()
    await until(() => h.f.writes.length === 1, "the write")
    expect(h.f.text).toBe("two")
    expect(h.f.writes[0]!.ifMatch).toEqual(await sha256(enc.encode("one")))
    await until(() => d.el.querySelector("[data-file=clean]") !== null, "clean again")
    // The next save goes with the hash of what was saved.
    type(d.el, "three")
    await until(() => d.el.querySelector("[data-file=dirty]") !== null, "dirty again")
    button(d.el, "Save")!.click()
    await until(() => h.f.writes.length === 2, "the second write")
    expect(h.f.writes[1]!.ifMatch).toEqual(await sha256(enc.encode("two")))
    d.dispose()
  })

  test("a file changed on the host is a conflict, and Overwrite writes anyway", async () => {
    const h = host("one")
    const d = draw((ctx) => () => <FileEditor ctx={ctx} store={h.store} path="/srv/a.txt" writable watch={0} />)
    await until(() => d.el.querySelector("textarea") !== null, "the editor")
    type(d.el, "mine")
    h.f.text = "theirs"
    h.f.at++
    await until(() => button(d.el, "Save") !== undefined, "Save")
    button(d.el, "Save")!.click()
    await until(() => button(d.el, "Overwrite") !== undefined, "the conflict")
    expect(h.f.text).toBe("theirs")
    button(d.el, "Overwrite")!.click()
    await until(() => h.f.text === "mine", "the overwrite")
    expect(h.f.writes.at(-1)!.ifMatch).toBeUndefined()
    d.dispose()
  })

  test("the watch reloads a clean editor and warns a dirty one", async () => {
    const h = host("one")
    const d = draw((ctx) => () => <FileEditor ctx={ctx} store={h.store} path="/srv/a.txt" writable watch={20} />)
    await until(() => d.el.querySelector("textarea") !== null, "the editor")
    h.f.text = "two"
    h.f.at++
    await until(() => area(d.el).value === "two", "the reload")
    type(d.el, "mine")
    h.f.text = "three"
    h.f.at++
    await until(() => d.el.textContent?.includes("Changed on the host") ?? false, "the warning")
    expect(area(d.el).value).toBe("mine")
    button(d.el, "Reload")!.click()
    await until(() => area(d.el).value === "three", "the reload on request")
    d.dispose()
  })

  test("a file that can't be written has no Save, and a long one is read-only", async () => {
    const h = host("one")
    const d = draw((ctx) => () => <FileEditor ctx={ctx} store={h.store} path="/srv/a.txt" writable={false} watch={0} />)
    await until(() => d.el.querySelector("textarea") !== null, "the editor")
    expect(button(d.el, "Save")).toBeUndefined()
    d.dispose()
    const long: FileStore = {
      ...h.store,
      read: async () => ({ info: info(10), sha256: new Uint8Array(32), data: enc.encode("one") }),
    }
    const e = draw((ctx) => () => <FileEditor ctx={ctx} store={long} path="/srv/a.txt" writable watch={0} />)
    await until(() => e.el.textContent?.includes("Read-only") ?? false, "the notice")
    expect(button(e.el, "Save")).toBeUndefined()
    e.dispose()
  })
})

group("FileEditor, saving without a checksum from the host", () => {
  const given = (h: ReturnType<typeof host>, text: string) => ({
    info: info(enc.encode(text).length, h.f.at),
    data: enc.encode(text),
  })

  test("a file given with the host's digest saves against it, without hashing it again", async () => {
    const h = host("one")
    const sum = new Uint8Array(32).fill(7)
    // The host's digest is used as it is: a write is checked against it, not against one this page worked out.
    h.store.write = async (data, ifMatch) => {
      h.f.writes.push({ text: new TextDecoder().decode(data), ifMatch })
      return info(data.length, h.f.at)
    }
    const d = draw((ctx) => () => (
      <FileEditor ctx={ctx} store={h.store} path="/srv/a.txt" writable watch={0} initial={{ ...given(h, "one"), sha256: sum }} />
    ))
    await until(() => d.el.querySelector("textarea") !== null, "the editor")
    type(d.el, "two")
    await until(() => d.el.querySelector("[data-file=dirty]") !== null, "dirty")
    button(d.el, "Save")!.click()
    await until(() => h.f.writes.length === 1, "the write")
    expect(h.f.writes[0]!.ifMatch).toEqual(sum)
    d.dispose()
  })

  test("without any digest, a save asks the host what the file is, and goes on only if it is what was read", async () => {
    const h = host("one")
    // A page that can't hash (no crypto.subtle) and a file given without the host's digest.
    const restore = noHashing()
    try {
      const d = draw((ctx) => () => (
        <FileEditor ctx={ctx} store={h.store} path="/srv/a.txt" writable watch={0} initial={given(h, "one")} />
      ))
      await until(() => d.el.querySelector("textarea") !== null, "the editor")
      type(d.el, "two")
      // Someone else wrote meanwhile: the save must not overwrite it.
      h.f.text = "theirs"
      h.f.at++
      await until(() => button(d.el, "Save") !== undefined, "Save")
      button(d.el, "Save")!.click()
      await until(() => button(d.el, "Overwrite") !== undefined, "the conflict")
      expect(h.f.writes).toEqual([])
      expect(h.f.text).toBe("theirs")
      d.dispose()
    } finally {
      restore()
    }
  })

  test("no digest anywhere is no unchecked write", async () => {
    const h = host("one")
    const restore = noHashing()
    try {
      // The host sends no digest either.
      h.store.read = async () => ({ info: info(3, h.f.at), sha256: new Uint8Array(0), data: enc.encode(h.f.text) })
      const d = draw((ctx) => () => (
        <FileEditor ctx={ctx} store={h.store} path="/srv/a.txt" writable watch={0} initial={given(h, "one")} />
      ))
      await until(() => d.el.querySelector("textarea") !== null, "the editor")
      type(d.el, "two")
      await until(() => button(d.el, "Save") !== undefined, "Save")
      button(d.el, "Save")!.click()
      await until(() => d.el.textContent?.includes("can't be saved safely") ?? false, "the refusal")
      expect(h.f.writes).toEqual([])
      d.dispose()
    } finally {
      restore()
    }
  })

  test("the same file is saved with the host's digest once the save asked for it", async () => {
    const h = host("one")
    const restore = noHashing()
    try {
      const sum = new Uint8Array(32).fill(3)
      h.store.read = async () => ({ info: info(3, h.f.at), sha256: sum, data: enc.encode(h.f.text) })
      h.store.write = async (data, ifMatch) => {
        h.f.writes.push({ text: new TextDecoder().decode(data), ifMatch })
        return info(data.length, h.f.at)
      }
      const d = draw((ctx) => () => (
        <FileEditor ctx={ctx} store={h.store} path="/srv/a.txt" writable watch={0} initial={given(h, "one")} />
      ))
      await until(() => d.el.querySelector("textarea") !== null, "the editor")
      type(d.el, "two")
      await until(() => button(d.el, "Save") !== undefined, "Save")
      button(d.el, "Save")!.click()
      await until(() => h.f.writes.length === 1, "the write")
      expect(h.f.writes[0]!.ifMatch).toEqual(sum)
      d.dispose()
    } finally {
      restore()
    }
  })
})

group("FileEditor, watching the file", () => {
  // The watch runs on fake timers, so what it does in seconds takes no time and no test waits on a clock.
  const hide = (hidden: boolean) => Object.defineProperty(document, "hidden", { value: hidden, configurable: true })
  const unhide = () => {
    delete (document as { hidden?: boolean }).hidden
  }
  const look = () => document.dispatchEvent(new Event("visibilitychange"))
  /** Lets what is on its way land: promises, and what React draws for them. */
  const pump = async (n = 10) => {
    for (let i = 0; i < n; i++) await act(async () => {})
  }
  /** Moves the clock in steps, letting what each step started land before the next. */
  const advance = async (ms: number, step: number) => {
    for (let t = 0; t < ms; t += step) {
      await act(async () => {
        jest.advanceTimersByTime(step)
      })
      await pump(3)
    }
  }
  const opened = async (el: HTMLElement) => {
    await pump()
    expect(el.querySelector("textarea")).not.toBeNull()
  }
  beforeEach(() => {
    jest.useFakeTimers()
  })
  afterEach(() => {
    jest.useRealTimers()
    unhide()
  })

  test("a hidden tab doesn't look at the file, and one that comes back looks at once", async () => {
    const h = host("one")
    let stats = 0
    const stat = h.store.stat
    h.store.stat = async () => {
      stats++
      return stat()
    }
    hide(true)
    const d = draw((ctx) => () => <FileEditor ctx={ctx} store={h.store} path="/srv/a.txt" writable watch={20} />)
    await opened(d.el)
    await advance(120, 20)
    expect(stats).toBe(0)
    h.f.text = "two"
    h.f.at++
    hide(false)
    await act(async () => {
      look()
    })
    await pump()
    expect(area(d.el).value).toBe("two")
    d.dispose()
  })

  test("a look that hasn't been answered is not followed by another", async () => {
    const h = host("one")
    let open = 0
    let most = 0
    let stats = 0
    const stat = h.store.stat
    h.store.stat = async () => {
      stats++
      open++
      most = Math.max(most, open)
      await new Promise((r) => setTimeout(r, 60))
      open--
      return stat()
    }
    const d = draw((ctx) => () => <FileEditor ctx={ctx} store={h.store} path="/srv/a.txt" writable watch={10} />)
    await opened(d.el)
    await advance(250, 10)
    expect(stats).toBeGreaterThanOrEqual(2)
    expect(most).toBe(1)
    d.dispose()
  })

  test("a look the host never answers is given up, and the watch goes on", async () => {
    const h = host("one")
    let stats = 0
    const stat = h.store.stat
    h.store.stat = () => {
      stats++
      return stats === 1 ? new Promise<never>(() => {}) : stat()
    }
    const d = draw((ctx) => () => <FileEditor ctx={ctx} store={h.store} path="/srv/a.txt" writable watch={1000} />)
    await opened(d.el)
    h.f.text = "two"
    h.f.at++
    await advance(25_000, 1000)
    expect(stats).toBe(1)
    await advance(10_000, 1000)
    expect(stats).toBeGreaterThanOrEqual(2)
    expect(area(d.el).value).toBe("two")
    d.dispose()
  })
})
