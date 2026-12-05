// The chat beside the machine's Rookery host: its terminal, the checkout's branch and widgets, files in a prompt, and
// the start dialog's branch. The host is scripted in memory; the Parrot service is the real one on the fake provider.

import { afterEach, describe, expect, it } from "bun:test"
import { rmSync } from "node:fs"
import { forcePhone, type Ref } from "@crow/kit"
import { act } from "react"
import { registerAgents } from "../src/app"
import { nodeIds, sessionRef, TERMINAL_LABEL } from "../src/names"
import { FakeTerminals, FakeVcs, hostOf, repo } from "./hosts"
import { machine, TestHub } from "./machines"
import { button, draw, flush, NS, pageOf, send, testUi, text, type, until } from "./render"

const ids = nodeIds(NS)
const cleanup: (() => void)[] = []
afterEach(() => {
  forcePhone(null)
  for (const f of cleanup.splice(0).reverse()) f()
})

async function setup(host: { terminals?: FakeTerminals; vcs?: FakeVcs }) {
  localStorage.clear()
  const a = await machine("alpha")
  const hub = new TestHub([a])
  hub.access.set(a.facet, hostOf(host.terminals, host.vcs))
  const t = testUi()
  const stop = registerAgents(t.ui, hub, NS)
  cleanup.push(t.dispose, stop)
  return { a, hub, ...t }
}

async function chat(
  a: Awaited<ReturnType<typeof machine>>,
  ui: ReturnType<typeof testUi>["ui"],
  input: Record<string, unknown> = {},
) {
  const s = await a.client.call("Sessions.start", { provider: "fake", cwd: a.cwd, title: "Look around", ...input })
  const Render = pageOf(ui, ids.chat).render as (p: { target: Ref }) => React.ReactNode
  const view = draw(Render, { target: sessionRef(NS, a.facet, s) })
  cleanup.push(view.dispose)
  return { s, view }
}

describe("the terminal beside the chat", () => {
  it("offers a terminal in the session's folder, labelled with the session, and joins it", async () => {
    const terminals = new FakeTerminals()
    const { a, ui } = await setup({ terminals })
    localStorage.setItem("parrot.agents.terminal", "1")
    const { s, view } = await chat(a, ui)
    await until(() => text(view.el).includes("No terminal for this session"), "the empty pane")
    act(() => button(view.el, /Open a terminal in/).click())
    await until(() => !!view.el.querySelector("[data-terminal]"), "the joined terminal")
    expect(terminals.opened).toEqual([{ cwd: a.cwd, title: expect.any(String), labels: { [TERMINAL_LABEL]: s.id } }])
    expect(terminals.joined).toEqual(["t1"])
  })

  it("joins the terminal the session already has, the newest that runs", async () => {
    const terminals = new FakeTerminals()
    const { a, ui } = await setup({ terminals })
    localStorage.setItem("parrot.agents.terminal", "1")
    const s = await a.client.call("Sessions.start", { provider: "fake", cwd: a.cwd })
    const mine = { [TERMINAL_LABEL]: s.id }
    terminals.list_ = [
      { id: "old", title: "Old", labels: mine, running: false },
      { id: "other", title: "Other", labels: { [TERMINAL_LABEL]: "another" }, running: true },
      { id: "agent", title: "Agent", labels: mine, running: true, agent: "working" },
    ]
    const Render = pageOf(ui, ids.chat).render as (p: { target: Ref }) => React.ReactNode
    const view = draw(Render, { target: sessionRef(NS, a.facet, s) })
    cleanup.push(view.dispose)
    await until(() => !!view.el.querySelector("[data-terminal=agent]"), "the agent's terminal")
    expect(terminals.joined).toEqual(["agent"])
    expect(text(view.el)).toContain("Agent · working")
    view.dispose()
    expect(terminals.left).toEqual(["agent"])
  })

  it("says so when the terminals can't be listed, and tries again", async () => {
    const terminals = new FakeTerminals()
    terminals.failList = "the holder is down"
    const { a, ui } = await setup({ terminals })
    localStorage.setItem("parrot.agents.terminal", "1")
    const { view } = await chat(a, ui)
    await until(() => text(view.el).includes("Could not load the terminals"), "the failure")
    expect(text(view.el)).toContain("the holder is down")
    terminals.failList = undefined
    act(() => button(view.el, "Try again").click())
    await until(() => text(view.el).includes("No terminal for this session"), "the empty pane")
  })

  it("draws no terminal where the machine has no Rookery host", async () => {
    const { a, ui } = await setup({})
    localStorage.setItem("parrot.agents.terminal", "1")
    const { view } = await chat(a, ui)
    await flush(30)
    expect(view.el.querySelector(".pa-term")).toBeNull()
    expect(view.el.querySelector(".sp-split")).toBeNull()
  })

  it("is a view of its own on a phone, switched with the chat", async () => {
    const terminals = new FakeTerminals()
    const { a, ui } = await setup({ terminals })
    forcePhone(true)
    const { view } = await chat(a, ui)
    await flush(20)
    expect(view.el.querySelector(".pa-term")).toBeNull()
    const tab = [...view.el.querySelectorAll<HTMLElement>("[role=radio], button")].find(
      (b) => b.textContent?.trim() === "Terminal",
    )!
    act(() => tab.click())
    await until(() => !!view.el.querySelector(".pa-term"), "the terminal view")
    expect(view.el.querySelector("[data-part=composer-input]")).toBeNull()
  })
})

describe("the checkout and the widgets beside the chat", () => {
  it("shows the branch the host's provider says now, with its changes, in the head and as a widget", async () => {
    const vcs = new FakeVcs()
    const { a, ui } = await setup({ vcs })
    vcs.repos.set(a.cwd, repo({ current: "feature/x", changes: ["a.ts", "b.ts", "a.ts"] }))
    const { view } = await chat(a, ui)
    await until(() => text(view.el).includes("2 changed"), "the changes")
    const where = view.el.querySelector("[data-where=branch]")!
    expect(where.textContent).toContain("feature/x")
    expect(where.textContent).toContain("2 changed")
    expect(view.el.querySelector(".pa-chat__side")?.textContent).toContain("feature/x · 2 changed")
  })

  it("follows the branch when a turn has ended", async () => {
    const vcs = new FakeVcs()
    const { a, ui } = await setup({ vcs })
    vcs.repos.set(a.cwd, repo())
    const { s, view } = await chat(a, ui)
    await until(() => text(view.el).includes("main"), "the branch")
    vcs.repos.get(a.cwd)!.info.current = "other"
    await a.client.call("Sessions.prompt", { session: s.id, prompt: { text: "go" } })
    await until(() => text(view.el).includes("other"), "the new branch")
  })

  it("keeps to the session's own workspace where the machine has no provider", async () => {
    const { a, ui } = await setup({})
    const { view } = await chat(a, ui)
    await until(() => text(view.el).includes("main"), "the branch the session started on")
    expect(view.el.querySelector(".pa-where__changes")).toBeNull()
  })

  it("lists the widgets that fit a chat, and no dashboard's", async () => {
    const { ui } = await setup({})
    const ours = ui.registry.widgets.list().filter((w) => w.id.startsWith(`${NS}.chat.`))
    expect(ours.map((w) => w.id).sort()).toEqual(["checkout", "context", "queue", "rate", "usage"].map((k) => `${NS}.chat.${k}`))
    for (const w of ours) {
      expect(w.fits).toEqual([`${NS}.chat`])
      expect(w.needs).toEqual([`${NS}.session`])
    }
  })
})

describe("the widgets are edited in place", () => {
  it("offers Edit widgets in the head, and Done while editing", async () => {
    const { a, ui } = await setup({})
    const { view } = await chat(a, ui)
    const menu = async (label: string) => {
      act(() => button(view.el, "Look around actions").click())
      await until(
        () => [...document.querySelectorAll("[role=menuitem]")].some((x) => x.textContent?.includes(label)),
        `${label} in the menu`,
      )
      const item = [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((x) => x.textContent?.includes(label))!
      act(() => item.click())
      await flush()
    }
    await menu("Edit widgets")
    // Done is a labelled button where the head has room, an icon named Done where it doesn't.
    const done = () =>
      [...view.el.querySelectorAll("button")].some(
        (b) => b.textContent?.trim() === "Done" || b.getAttribute("aria-label") === "Done",
      )
    await until(done, "editing")
    // While editing, the head has Done as a button and Reset in its menu.
    act(() => button(view.el, "Done").click())
    await until(() => !view.el.textContent?.includes("Context0 / 0"), "done editing")
    expect(done()).toBe(false)
  })
})

const dialog = () => document.querySelector<HTMLElement>("[data-part=dialog]")

describe("starting on a branch", () => {
  async function startDialog(vcs: FakeVcs | undefined, abilities?: Parameters<typeof repo>[0]) {
    const { a, ui, opened } = await setup({ vcs })
    // A session the project had: its folder is a checkout to start in.
    await a.client.call("Sessions.start", { provider: "fake", cwd: a.cwd, title: "Earlier" })
    vcs?.repos.set(a.cwd, repo(abilities))
    const all = ui.registry.nodes.list().find((n) => n.id === ids.sessions) as import("@crow/kit").CollectionNode
    const layer = draw(all.layer!, {})
    cleanup.push(layer.dispose)
    await until(() => all.items({}).length === 1, "the earlier session")
    all.ops!.create!()
    await until(() => !!dialog()?.querySelector("textarea"), "the start dialog")
    return { a, opened }
  }

  it("makes a branch and switches to it before the agent starts, when the provider declares it", async () => {
    const vcs = new FakeVcs()
    const { a, opened } = await startDialog(vcs)
    await until(() => text(dialog()!).includes("Stay on main"), "the branch choice")
    const trigger = dialog()!.querySelector<HTMLElement>('[id$="-branch"]')!
    act(() => trigger.click())
    await until(() => !!document.querySelector("[role=option]"), "the options")
    act(() =>
      [...document.querySelectorAll<HTMLElement>("[role=option]")].find((o) => o.textContent?.includes("New branch"))!.click(),
    )
    await until(() => !!dialog()!.querySelector('input[id$="-branch-name"]'), "the name field")
    type(dialog()!.querySelector<HTMLInputElement>('input[id$="-branch-name"]')!, "feature/watering")
    type(dialog()!.querySelector("textarea")!, "Water the plants")
    act(() => button(dialog()!, "Start").click())
    await until(() => opened.length === 1, "the chat opened")
    expect(vcs.created).toEqual([{ repo: a.cwd, name: "feature/watering", switchTo: true }])
  })

  it("starts the agent in a new worktree, made by the provider, and leaves the checkout alone", async () => {
    const vcs = new FakeVcs()
    const game = repo()
    const { a, opened } = await startDialog(vcs, { info: { ...game.info, abilities: [...game.info.abilities, "worktrees"] } })
    // The worktree is a sibling of the checkout, outside the folder the test removes.
    cleanup.push(() => rmSync(`${a.cwd}-feature-watering`, { recursive: true, force: true }))
    await until(() => text(dialog()!).includes("Stay on main"), "the branch choice")
    act(() => dialog()!.querySelector<HTMLElement>('[id$="-branch"]')!.click())
    await until(() => !!document.querySelector("[role=option]"), "the options")
    act(() =>
      [...document.querySelectorAll<HTMLElement>("[role=option]")].find((o) => o.textContent?.includes("New worktree"))!.click(),
    )
    await until(() => !!dialog()!.querySelector('input[id$="-branch-name"]'), "the name field")
    type(dialog()!.querySelector<HTMLInputElement>('input[id$="-branch-name"]')!, "feature/watering")
    // Its folder follows the branch's name, beside the checkout.
    const folder = () => dialog()!.querySelector<HTMLInputElement>('input[id$="-worktree"]')!.value
    await until(() => folder() === `${a.cwd}-feature-watering`, "the folder")
    type(dialog()!.querySelector("textarea")!, "Water the plants")
    act(() => button(dialog()!, "Start").click())
    await until(() => opened.length === 1, "the chat opened")
    expect(vcs.worktrees).toEqual([{ repo: a.cwd, path: `${a.cwd}-feature-watering`, branch: "feature/watering", create: true }])
    // No branch was made or switched in the checkout, and the session works in the worktree.
    expect(vcs.created).toEqual([])
    const [started] = (await a.client.call("Sessions.list", {})) as {
      workspace: { root?: string; path: string }
      title: string
    }[]
    expect(started?.workspace.root ?? started?.workspace.path).toBe(`${a.cwd}-feature-watering`)
  })

  it("offers no worktree unless the provider declares them", async () => {
    const vcs = new FakeVcs()
    await startDialog(vcs)
    await until(() => text(dialog()!).includes("Stay on main"), "the branch choice")
    act(() => dialog()!.querySelector<HTMLElement>('[id$="-branch"]')!.click())
    await until(() => !!document.querySelector("[role=option]"), "the options")
    const options = [...document.querySelectorAll("[role=option]")].map((o) => o.textContent)
    expect(options.some((o) => o?.includes("worktree"))).toBe(false)
  })

  it("offers no branch where the provider can't make or switch branches", async () => {
    const vcs = new FakeVcs()
    await startDialog(vcs, { info: { label: "depot", abilities: ["serverCommits", "locks"], sparse: [] } })
    await flush(40)
    expect(dialog()!.querySelector('[id$="-branch"]')).toBeNull()
  })

  it("offers none on a machine without a provider", async () => {
    await startDialog(undefined)
    await flush(40)
    expect(dialog()!.querySelector('[id$="-branch"]')).toBeNull()
  })
})

describe("what the composer sends", () => {
  /** Records what the chat sends through Sessions.prompt. */
  function spy(a: Awaited<ReturnType<typeof machine>>) {
    const sent: unknown[] = []
    const client = a.client as unknown as { call: (m: string, i: unknown, o?: unknown) => Promise<unknown> }
    const call = client.call.bind(client)
    client.call = (m, i, o) => {
      if (m === "Sessions.prompt") sent.push(i)
      return call(m, i, o)
    }
    return sent
  }

  const paste = (el: HTMLElement, files: File[]) => {
    const ev = new Event("paste", { bubbles: true, cancelable: true })
    Object.defineProperty(ev, "clipboardData", { value: { files, getData: () => "" } })
    act(() => el.dispatchEvent(ev))
  }

  it("attaches a pasted image where the agent takes images, and sends its bytes", async () => {
    const { a, ui, toasts } = await setup({})
    const sent = spy(a)
    const { view } = await chat(a, ui)
    // The Attach button shows once the agent's features are read.
    await until(() => !!view.el.querySelector('[aria-label="Attach"]'), "the Attach button")
    const input = view.el.querySelector<HTMLElement>("[data-part=composer-input]")!
    paste(input, [new File([new Uint8Array([1, 2, 3])], "shot.png", { type: "image/png" })])
    await until(() => !!view.el.querySelector("[data-part=composer-attachments]"), "the attachment")
    expect(view.el.querySelector("[data-part=composer-attachments]")?.innerHTML).toContain("shot.png")
    expect(toasts).toEqual([])
    await send(view.el, "what is this")
    await until(() => sent.length === 1, "the prompt")
    const prompt = (
      sent[0] as { prompt: { text: string; attachments: { name: string; contentType: string; data: Uint8Array }[] } }
    ).prompt
    expect(prompt.text).toBe("what is this")
    expect(prompt.attachments.map((x) => [x.name, x.contentType, [...x.data]])).toEqual([["shot.png", "image/png", [1, 2, 3]]])
    // What was sent leaves the composer.
    await until(() => !view.el.querySelector("[data-part=composer-attachments]"), "the attachments gone")
  })

  it("sends an image alone, without any text, and clears it", async () => {
    const { a, ui } = await setup({})
    const sent = spy(a)
    const { view } = await chat(a, ui)
    await until(() => !!view.el.querySelector('[aria-label="Attach"]'), "the Attach button")
    paste(view.el.querySelector<HTMLElement>("[data-part=composer-input]")!, [
      new File([new Uint8Array([4, 5])], "only.png", { type: "image/png" }),
    ])
    await until(() => !!view.el.querySelector("[data-part=composer-attachments]"), "the attachment")
    // No text: Send is there all the same.
    await until(() => !view.el.querySelector<HTMLButtonElement>("button[aria-label=Send]")?.disabled, "Send enabled")
    act(() => view.el.querySelector<HTMLButtonElement>("button[aria-label=Send]")!.click())
    await until(() => sent.length === 1, "the prompt")
    const prompt = (sent[0] as { prompt: { text: string; attachments: { name: string }[] } }).prompt
    expect(prompt.text).toBe("")
    expect(prompt.attachments.map((x) => x.name)).toEqual(["only.png"])
    await until(() => !view.el.querySelector("[data-part=composer-attachments]"), "the attachment gone")
  })

  it("keeps a file added while the prompt is on its way", async () => {
    const { a, ui } = await setup({})
    const sent = spy(a)
    const client = a.client as unknown as { call: (m: string, i: unknown, o?: unknown) => Promise<unknown> }
    const call = client.call.bind(client)
    let release!: () => void
    const held = new Promise<void>((r) => (release = r))
    client.call = async (m, i, o) => {
      if (m === "Sessions.prompt") await held
      return call(m, i, o)
    }
    const { view } = await chat(a, ui)
    await until(() => !!view.el.querySelector('[aria-label="Attach"]'), "the Attach button")
    const input = view.el.querySelector<HTMLElement>("[data-part=composer-input]")!
    paste(input, [new File([new Uint8Array([1])], "first.png", { type: "image/png" })])
    await until(() => !!view.el.querySelector("[data-part=composer-attachments]"), "the attachment")
    act(() => view.el.querySelector<HTMLButtonElement>("button[aria-label=Send]")!.click())
    paste(input, [new File([new Uint8Array([2])], "second.png", { type: "image/png" })])
    await until(
      () => (view.el.querySelector("[data-part=composer-attachments]")?.innerHTML ?? "").includes("second.png"),
      "the second file",
    )
    await act(async () => release())
    await until(() => sent.length === 1, "the prompt")
    await until(
      () => !(view.el.querySelector("[data-part=composer-attachments]")?.innerHTML ?? "").includes("first.png"),
      "the first gone",
    )
    expect(view.el.querySelector("[data-part=composer-attachments]")?.innerHTML).toContain("second.png")
  })

  it("refuses files that are too much for one message", async () => {
    const { a, ui, toasts } = await setup({})
    const { view } = await chat(a, ui)
    await until(() => !!view.el.querySelector('[aria-label="Attach"]'), "the Attach button")
    const input = view.el.querySelector<HTMLElement>("[data-part=composer-input]")!
    const big = new File([new Uint8Array(1)], "huge.bin", { type: "application/octet-stream" })
    Object.defineProperty(big, "size", { value: 9 * 1024 * 1024 })
    paste(input, [big])
    await until(() => toasts.length === 1, "the refusal")
    expect(toasts[0]!.title).toBe("Too much to attach")
  })
})

describe("files mentioned with @", () => {
  it("lists the checkout's files through the provider, and sends the picked one's text with the prompt", async () => {
    const vcs = new FakeVcs()
    const { a, ui } = await setup({ vcs })
    vcs.repos.set(a.cwd, repo({ files: { "README.md": "# Game\nA small game.", "src/main.go": "package main" } }))
    const sent: { prompt: { text: string; context?: { uri: string; title?: string; text: string }[] } }[] = []
    const client = a.client as unknown as { call: (m: string, i: unknown, o?: unknown) => Promise<unknown> }
    const call = client.call.bind(client)
    client.call = (m, i, o) => {
      if (m === "Sessions.prompt") sent.push(i as never)
      return call(m, i, o)
    }
    const { view } = await chat(a, ui)
    await until(() => !!view.el.querySelector("[data-part=composer-input]:not([contenteditable=false])"), "the composer")
    const input = view.el.querySelector<HTMLElement>("[data-part=composer-input]")!
    act(() => {
      input.focus()
      input.textContent = "read @RE"
      const range = document.createRange()
      range.setStart(input.firstChild!, 8)
      range.collapse(true)
      const sel = window.getSelection()!
      sel.removeAllRanges()
      sel.addRange(range)
      input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: "E" }))
      document.dispatchEvent(new Event("selectionchange"))
    })
    await until(() => !!document.querySelector("[role=option]"), "the mention menu")
    expect([...document.querySelectorAll("[role=option]")].map((o) => o.textContent?.trim())).toEqual(["README.md"])
    act(() => document.querySelector<HTMLElement>("[role=option]")!.click())
    await flush()
    act(() => button(view.el, "Send").click())
    await until(() => sent.length === 1, "the prompt")
    expect(sent[0]!.prompt.text).toBe("read @README.md")
    expect(sent[0]!.prompt.context).toEqual([
      { uri: `file://${a.cwd}/README.md`, title: "README.md", text: "# Game\nA small game." },
    ])
    expect(vcs.reads).toEqual(["README.md"])
  })
})
