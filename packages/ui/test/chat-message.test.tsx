import { afterEach, describe, expect, test } from "bun:test"
import { Avatar, root } from "@aiviarium/sparrow-client/ui"
import { createSignal, flush } from "solid-js"
import { ApprovalCard, type ApprovalDecision, ChatMessage, Token, ToolStep, ToolSteps } from "../src"
import { mount, press } from "./util"

let mounted: Array<{ dispose: () => void }> = []
const track = <T extends { dispose: () => void }>(m: T): T => {
  mounted.push(m)
  return m
}
afterEach(() => {
  for (const m of mounted) m.dispose()
  mounted = []
})

const one = <T extends Element = HTMLElement>(sel: string, in_: ParentNode = document): T => {
  const el = in_.querySelector<T>(sel)
  if (!el) throw new Error(`no ${sel}`)
  return el
}

test("the chat parts are registered", () => {
  const names = root.parts.list().map((l) => l.name)
  for (const n of ["chat-message", "tool-step", "tool-steps", "approval-card", "token"]) expect(names).toContain(`crow.${n}@1`)
})

describe("crow.chat-message@1", () => {
  test("a user message is a bubble with no mark", () => {
    const m = track(mount(() => <ChatMessage from="user">Hello</ChatMessage>))
    const msg = one("[data-part=chat-message]", m.el)
    expect(msg.dataset.role).toBe("user")
    expect(msg.textContent).toBe("Hello")
    expect(msg.querySelector("[data-part=assistant-mark]")).toBeNull()
  })

  test("an assistant reply has the mark and the thought over its body", () => {
    const m = track(
      mount(() => (
        <ChatMessage from="assistant" thought="Thought for 9s">
          Here it is.
        </ChatMessage>
      )),
    )
    const msg = one("[data-part=chat-message]", m.el)
    expect(msg.dataset.role).toBe("assistant")
    expect(one("[data-part=assistant-mark]", msg).getAttribute("aria-label")).toBe("Assistant")
    expect(one(".cr-msg__head", msg).textContent).toBe("Thought for 9s")
    expect(one(".cr-msg__body", msg).textContent).toBe("Here it is.")
  })

  test("an avatar replaces the mark", () => {
    const m = track(
      mount(() => (
        <ChatMessage from="assistant" avatar={<Avatar name="Reviewer" kind="thing" />}>
          Done.
        </ChatMessage>
      )),
    )
    expect(m.el.querySelector("[data-part=assistant-mark]")).toBeNull()
    expect(one("[data-part=avatar]", m.el).dataset.kind).toBe("thing")
  })
})

describe("crow.tool-step@1 and crow.tool-steps@1", () => {
  test("a step with output opens and closes it", () => {
    const m = track(mount(() => <ToolStep verb="Running" arg="bun test" status="running" output="12 pass" />))
    const step = one("[data-part=tool-step]", m.el)
    expect(step.dataset.status).toBe("running")
    expect(step.querySelector("[data-part=status-dot][data-pulse]")).not.toBeNull()
    const button = one<HTMLButtonElement>("button", step)
    expect(button.getAttribute("aria-expanded")).toBe("false")
    const output = one<HTMLPreElement>("pre", step)
    expect(output.textContent).toBe("12 pass")
    expect(button.getAttribute("aria-controls")).toBe(output.parentElement?.id ?? "")
    press(button)
    flush()
    expect(button.getAttribute("aria-expanded")).toBe("true")
    press(button)
    flush()
    expect(button.getAttribute("aria-expanded")).toBe("false")
  })

  test("a finished step without output is a plain row with no dot", () => {
    const m = track(mount(() => <ToolStep verb="Read" arg="src/index.ts" />))
    const step = one("[data-part=tool-step]", m.el)
    expect(step.dataset.status).toBe("ok")
    expect(step.querySelector("button")).toBeNull()
    expect(step.querySelector("[data-part=status-dot]")).toBeNull()
    expect(step.textContent).toContain("done")
  })

  test("defaultOpen is read once: later data leaves the step as the person set it", () => {
    const [status, setStatus] = createSignal<"error" | "ok">("error")
    const m = track(
      mount(() => <ToolStep verb="Ran" arg="tests" status={status()} output="1 failed" defaultOpen={status() === "error"} />),
    )
    const button = one("[aria-expanded]", m.el)
    expect(button.getAttribute("aria-expanded")).toBe("true")
    setStatus("ok")
    flush()
    expect(button.getAttribute("aria-expanded")).toBe("true")
    press(button)
    flush()
    expect(button.getAttribute("aria-expanded")).toBe("false")
  })

  test("the list has a row per step under its label", () => {
    const m = track(
      mount(() => (
        <ToolSteps
          label="What it did"
          steps={[
            { verb: "Read", arg: "a.ts" },
            { verb: "Edited", arg: "b.ts", status: "error" },
          ]}
        />
      )),
    )
    const list = one("[data-part=tool-steps]", m.el)
    expect(list.getAttribute("role")).toBe("group")
    expect(list.getAttribute("aria-label")).toBe("What it did")
    expect([...list.querySelectorAll<HTMLElement>("[data-part=tool-step]")].map((s) => s.dataset.status)).toEqual(["ok", "error"])
  })
})

describe("crow.approval-card@1", () => {
  test("a pending card shows the items and calls back on each choice", () => {
    const calls: string[] = []
    const m = track(
      mount(() => (
        <ApprovalCard
          summary="Edit 2 files and delete 1"
          items={["src/a.ts", "src/b.ts"]}
          onAllow={() => calls.push("allow")}
          onDeny={() => calls.push("deny")}
          extra={{ label: "Allow for this session", onClick: () => calls.push("session") }}
        />
      )),
    )
    const card = one("[data-part=approval-card]", m.el)
    expect(card.dataset.decision).toBe("pending")
    expect(card.textContent).toContain("Needs your approval")
    expect(card.textContent).toContain("Edit 2 files and delete 1")
    expect([...card.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["src/a.ts", "src/b.ts"])
    const button = (text: string) => [...card.querySelectorAll("button")].find((b) => b.textContent === text)
    press(button("Allow"))
    press(button("Deny"))
    press(button("Allow for this session"))
    expect(calls).toEqual(["allow", "deny", "session"])
  })

  test("a decided card shows the outcome and no buttons", () => {
    const [decision, setDecision] = createSignal<ApprovalDecision>("allowed")
    const m = track(mount(() => <ApprovalCard summary="Run tests" decision={decision()} />))
    const card = one("[data-part=approval-card]", m.el)
    expect(card.dataset.decision).toBe("allowed")
    expect(one("[data-part=state]", card).dataset.tone).toBe("ok")
    expect(card.textContent).toContain("Allowed")
    expect(card.querySelector("button")).toBeNull()
    setDecision("denied")
    flush()
    expect(card.dataset.decision).toBe("denied")
    expect(card.textContent).toContain("Denied")
  })
})

describe("crow.token@1", () => {
  test("carries its kind; a ref shows its icon and a person an avatar", () => {
    const m = track(
      mount(() => (
        <>
          <Token kind="cmd">/review</Token>
          <Token kind="ref" icon="file-text">
            notes.md
          </Token>
          <Token kind="person" name="Ada Lovelace">
            Ada
          </Token>
        </>
      )),
    )
    const [cmd, ref, person] = [...m.el.querySelectorAll<HTMLElement>("[data-part=token]")]
    expect(cmd?.dataset.kind).toBe("cmd")
    expect(cmd?.textContent).toBe("/review")
    expect(cmd?.querySelector("[data-part=icon], [data-part=avatar]")).toBeNull()
    expect(ref?.querySelector("[data-part=icon]")?.getAttribute("data-icon")).toBe("file-text")
    expect(person?.querySelector("[data-part=avatar]")).not.toBeNull()
    expect(person?.textContent).toContain("Ada")
  })
})
