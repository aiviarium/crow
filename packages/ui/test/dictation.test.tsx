import { afterEach, describe, expect, test } from "bun:test"
import { cell, root, useCell } from "@crow/kit"
import { act } from "react"
import {
  Composer,
  type ComposerValue,
  Dictation,
  DictationBlockedError,
  formatElapsed,
  isBlocked,
  isDictationKey,
  joinDictated,
  pushLevel,
  quietWave,
  type Transcriber,
  TranscriberProvider,
  type TranscriberStartOptions,
} from "../src"
import { selectFlat } from "../src/composer/editor"
import { mount, tick } from "./util"

let cleanup: Array<() => void> = []
afterEach(() => {
  for (const c of cleanup) c()
  cleanup = []
  document.body.innerHTML = ""
})

function one<T extends Element = HTMLElement>(selector: string): T {
  const el = document.querySelector<T>(selector)
  if (!el) throw new Error(`no element for ${selector}`)
  return el
}
function click(el: Element): void {
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
  })
}
const pttKey = (el: Element, type: "keydown" | "keyup") =>
  act(() => {
    el.dispatchEvent(
      new KeyboardEvent(type, { code: "Space", key: " ", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }),
    )
  })

/** A transcriber that records nothing and answers with `text`, under the test's control. */
function fake(text = "hello world") {
  const available = cell(true)
  const calls: string[] = []
  let opts: TranscriberStartOptions | undefined
  let finish: ((t: string) => void) | undefined
  let blocked = false
  const t: Transcriber = {
    available: () => available.get(),
    subscribe: (listener) => available.subscribe(listener),
    async start(o) {
      calls.push("start")
      if (blocked) throw new DictationBlockedError()
      opts = o
      return {
        finish: () => {
          calls.push("finish")
          return new Promise<string>((r) => {
            finish = r
          })
        },
        cancel: () => calls.push("cancel"),
      }
    },
    openSettings: () => calls.push("settings"),
  }
  return {
    t,
    calls,
    setAvailable: (v: boolean) => act(() => available.set(v)),
    level: (l: number) => act(() => opts?.onLevel?.(l)),
    partial: (p: string) => act(() => opts?.onPartial?.(p)),
    answer: (over?: string) => act(() => finish?.(over ?? text)),
    block: () => {
      blocked = true
    },
  }
}

describe("dictation logic", () => {
  test("spaces join dictated text to its neighbours", () => {
    expect(joinDictated("Hello", "world", "")).toBe(" world")
    expect(joinDictated("Hello ", "world", "again")).toBe("world ")
    expect(joinDictated("", "Hi", ".")).toBe("Hi")
  })
  test("the timer reads m:ss", () => {
    expect(formatElapsed(7)).toBe("0:07")
    expect(formatElapsed(72.9)).toBe("1:12")
    expect(formatElapsed(-1)).toBe("0:00")
  })
  test("the waveform drops its oldest level and clamps the new one", () => {
    const w = quietWave(3)
    expect(pushLevel(w, 2)).toEqual([0.08, 0.08, 1])
    expect(pushLevel([0.5, 0.6], 0)).toEqual([0.6, 0.08])
  })
  test("the push-to-talk key and a blocked microphone are recognised", () => {
    expect(isDictationKey({ code: "Space", ctrlKey: true, shiftKey: true, altKey: false })).toBe(true)
    expect(isDictationKey({ code: "Space", ctrlKey: true, shiftKey: false, altKey: false })).toBe(false)
    expect(isBlocked(new DictationBlockedError())).toBe(true)
    expect(isBlocked({ name: "NotAllowedError" })).toBe(true)
    expect(isBlocked(new Error("offline"))).toBe(false)
  })
})

describe("crow.dictation@1", () => {
  test("is registered and draws each state", async () => {
    expect(root.parts.list().some((l) => l.name === "crow.dictation@1")).toBe(true)
    const state = cell<"recording" | "transcribing" | "blocked" | "idle">("recording")
    let settings = 0
    const m = mount(() => (
      <Dictation
        dictation={{
          state: useCell(state),
          elapsed: 65,
          level: 0.6,
          partial: "so far",
          error: "offline",
          onOpenSettings: () => settings++,
        }}
      />
    ))
    cleanup.push(m.dispose)
    expect(one("[data-part=dictation]").getAttribute("aria-label")).toBe("Recording")
    expect(one("[data-part=dictation]").textContent).toContain("1:05")
    expect(one("[data-part=dictation-live]").textContent).toBe("so far")
    act(() => state.set("transcribing"))
    await tick()
    expect(one("[data-part=dictation]").textContent).toContain("Transcribing")
    act(() => state.set("blocked"))
    await tick()
    click(one("[data-part=dictation] button"))
    expect(settings).toBe(1)
    act(() => state.set("idle"))
    await tick()
    expect(one("[data-part=dictation]").textContent).toContain("Dictation failed: offline")
  })
})

describe("dictation in the composer", () => {
  test("the composer dictates by itself under a TranscriberProvider and puts the text at the caret", async () => {
    const f = fake("brave new")
    const value = cell<ComposerValue>([{ type: "text", text: "Hello world" }])
    const m = mount(() => (
      <TranscriberProvider transcriber={f.t}>
        <Composer value={useCell(value)} onValueChange={(v) => value.set(v)} />
      </TranscriberProvider>
    ))
    cleanup.push(m.dispose)
    await tick()
    const editor = one<HTMLElement>("[data-part=composer-input]")
    act(() => {
      editor.focus()
      selectFlat(editor, 6)
      editor.dispatchEvent(new Event("keyup", { bubbles: true }))
    })
    click(one("button[aria-label='Start dictation']"))
    await tick()
    expect(one("[data-part=dictation]").getAttribute("aria-label")).toBe("Recording")
    f.level(0.9)
    f.partial("brave n")
    await tick()
    expect(one("[data-part=dictation-live]").textContent).toBe("brave n")
    click(one("button[aria-label='Finish dictation']"))
    await tick()
    expect(one("[data-part=dictation]").textContent).toContain("Transcribing")
    f.answer()
    await tick(4)
    expect(value.peek()).toEqual([{ type: "text", text: "Hello brave new world" }])
    expect(f.calls).toEqual(["start", "finish"])
  })

  test("live text is shown, never inserted; the final text goes in once", async () => {
    const said = "Please summarize the open bugs and group them by area."
    const f = fake(said)
    const value = cell<ComposerValue>([])
    const m = mount(() => (
      <TranscriberProvider transcriber={f.t}>
        <Composer value={useCell(value)} onValueChange={(v) => value.set(v)} />
      </TranscriberProvider>
    ))
    cleanup.push(m.dispose)
    await tick()
    click(one("button[aria-label='Start dictation']"))
    await tick()
    for (const p of ["Please", "Please summarize the open", said]) {
      f.partial(p)
      await tick()
    }
    expect(value.peek()).toEqual([])
    expect(one("[data-part=dictation-live]").textContent).toBe(said)
    // The dot, time and wave sit with Cancel and Finish in the bottom row.
    expect(one("[data-part=dictation][aria-label=Recording]").closest(".cr-composer__bar")).not.toBeNull()
    click(one("button[aria-label='Finish dictation']"))
    await tick()
    f.answer()
    await tick(4)
    expect((value.peek()[0] as { text: string } | undefined)?.text).toBe(said)
    expect(f.calls).toEqual(["start", "finish"])
  })

  test("the mic hides when the transcriber is unavailable or the caller turns it off", async () => {
    const f = fake()
    f.setAvailable(false)
    const m = mount(() => (
      <TranscriberProvider transcriber={f.t}>
        <Composer />
        <Composer dictation={false} />
      </TranscriberProvider>
    ))
    cleanup.push(m.dispose)
    await tick()
    expect(document.querySelectorAll("button[aria-label='Start dictation']").length).toBe(0)
    f.setAvailable(true)
    await tick()
    expect(document.querySelectorAll("button[aria-label='Start dictation']").length).toBe(1)
  })

  test("push-to-talk records while held and transcribes on letting go", async () => {
    const f = fake("dictated")
    const value = cell<ComposerValue>([{ type: "text", text: "Start end" }])
    const m = mount(() => (
      <TranscriberProvider transcriber={f.t}>
        <Composer value={useCell(value)} onValueChange={(v) => value.set(v)} />
      </TranscriberProvider>
    ))
    cleanup.push(m.dispose)
    await tick()
    const editor = one<HTMLElement>("[data-part=composer-input]")
    act(() => {
      editor.focus()
      selectFlat(editor, 5)
      document.dispatchEvent(new Event("selectionchange"))
    })
    pttKey(editor, "keydown")
    await tick()
    expect(one(".cr-composer__box").dataset.dictation).toBe("recording")
    await tick(450)
    pttKey(editor, "keyup")
    await tick()
    expect(f.calls).toEqual(["start", "finish"])
    f.answer()
    await tick(4)
    expect(value.peek()).toEqual([{ type: "text", text: "Start dictated end" }])
  })

  test("a tap of the key starts, a second tap finishes; cancel drops it", async () => {
    const f = fake()
    const m = mount(() => (
      <TranscriberProvider transcriber={f.t}>
        <Composer />
      </TranscriberProvider>
    ))
    cleanup.push(m.dispose)
    await tick()
    const editor = one<HTMLElement>("[data-part=composer-input]")
    pttKey(editor, "keydown")
    pttKey(editor, "keyup")
    await tick()
    expect(one(".cr-composer__box").dataset.dictation).toBe("recording")
    click(one("button[aria-label='Cancel dictation']"))
    await tick()
    expect(one(".cr-composer__box").dataset.dictation).toBe("idle")
    pttKey(one("[data-part=composer-input]"), "keydown")
    pttKey(one("[data-part=composer-input]"), "keyup")
    await tick()
    // The field is hidden while recording; the key still finishes from wherever focus is.
    pttKey(one("[data-part=composer-input]"), "keydown")
    await tick()
    expect(f.calls).toEqual(["start", "cancel", "start", "finish"])
  })

  test("a blocked microphone shows above the composer's box, with its notice, and offers the way to fix it", async () => {
    const f = fake()
    f.block()
    const m = mount(() => (
      <TranscriberProvider transcriber={f.t}>
        <Composer notice={<span>Rate limited until 14:00</span>} />
      </TranscriberProvider>
    ))
    cleanup.push(m.dispose)
    await tick()
    const notice = one("[data-part=composer-notice]")
    expect(notice.textContent).toContain("Rate limited")
    expect(notice.closest(".cr-composer__box")).toBeNull()
    click(one("button[aria-label='Start dictation']"))
    await tick(3)
    const strip = one("[data-part=dictation]")
    expect(strip.textContent).toContain("Microphone access is blocked.")
    expect(strip.closest("[data-part=composer-notice]")).not.toBeNull()
    expect(strip.getAttribute("role")).toBe("alert")
    click(one("[data-part=dictation] button"))
    await tick()
    expect(f.calls).toEqual(["start", "settings"])
    expect(one(".cr-composer__box").dataset.dictation).toBe("idle")
  })

  test("a failed transcription shows why", async () => {
    const f = fake()
    f.t.start = async () => ({
      finish: async () => {
        throw new Error("no model is set up")
      },
      cancel: () => {},
    })
    const m = mount(() => (
      <TranscriberProvider transcriber={f.t}>
        <Composer />
      </TranscriberProvider>
    ))
    cleanup.push(m.dispose)
    await tick()
    click(one("button[aria-label='Start dictation']"))
    await tick()
    click(one("button[aria-label='Finish dictation']"))
    await tick(3)
    expect(one("[data-part=dictation]").textContent).toContain("no model is set up")
  })
})
