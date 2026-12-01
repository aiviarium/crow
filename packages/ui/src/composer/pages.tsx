// The composer's playground page: crow.playground.composer@1.

import { createSignal, onCleanup } from "solid-js"
import type { ComposerOption, EffortLevel } from "../chat/EffortMenu"
import { ComposerChoice } from "../chat/EffortMenu"
import type { DictationState } from "../dictation"
import { page } from "../playground/demo"
import { Composer, type ComposerAttachment, type ComposerItem } from "./Composer"
import type { ComposerValue } from "./editor"

export const COMMANDS: ComposerItem[] = [
  {
    id: "review",
    label: "review",
    description: "Review the current changes",
    icon: "git-branch",
    meta: "Ctrl R",
    group: "Workspace",
  },
  { id: "refactor", label: "refactor", description: "Restructure the selected code", icon: "layers", group: "Workspace" },
  { id: "reproduce", label: "reproduce", description: "Write a failing test for a bug", icon: "zap", group: "Workspace" },
  { id: "research", label: "research", description: "Research a question across sources", icon: "search", group: "Workspace" },
  { id: "reset", label: "reset", description: "Clear the conversation", icon: "trash-2", meta: "Built-in", group: "Built-in" },
]

export const MENTIONS: ComposerItem[] = [
  { id: "f1", label: "useTasks.ts", description: "app/src/hooks", icon: "file", meta: "File", kind: "file", group: "Files" },
  { id: "f2", label: "useTasks.test.ts", description: "app/src/hooks", icon: "file", meta: "File", kind: "file", group: "Files" },
  { id: "f3", label: "users", description: "app/src/features", icon: "folder", meta: "Folder", kind: "folder", group: "Files" },
  {
    id: "d1",
    label: "User research notes",
    description: "Edited yesterday",
    icon: "file-text",
    meta: "Doc",
    kind: "doc",
    group: "Docs",
  },
  { id: "p1", label: "Sarah Chen", description: "sarah · Design", meta: "Person", kind: "person", group: "People" },
]

export const SKILLS: ComposerItem[] = [
  { id: "s1", label: "release-notes", description: "Turn merged changes into notes", icon: "list", meta: "Team", group: "Team" },
  { id: "s2", label: "report-weekly", description: "Weekly metrics summary", icon: "chart-column", meta: "Team", group: "Team" },
  {
    id: "s3",
    label: "review-style",
    description: "Check copy against the style guide",
    icon: "file-text",
    meta: "Personal",
    group: "Personal",
  },
]

export const MODELS: ComposerOption[] = [
  { id: "opus", label: "Opus", description: "Most capable, slower" },
  { id: "sonnet", label: "Sonnet", description: "Fast and balanced" },
  { id: "haiku", label: "Haiku", description: "Quickest, lowest cost" },
]

export const MODES: ComposerOption[] = [
  { id: "ask", label: "Ask" },
  { id: "plan", label: "Plan" },
  { id: "edit", label: "Edit" },
]

/** A small screenshot-like picture for the image attachment, drawn as SVG so the page needs no file. */
function screenshot(): string {
  const svg =
    "<svg xmlns='http://www.w3.org/2000/svg' width='96' height='96'><rect width='96' height='96' fill='%23263040'/>" +
    "<rect x='10' y='12' width='76' height='10' rx='3' fill='%235a6b85'/><rect x='10' y='30' width='50' height='6' rx='3' fill='%23465469'/>" +
    "<rect x='10' y='42' width='60' height='6' rx='3' fill='%23465469'/><rect x='10' y='66' width='34' height='16' rx='4' fill='%239ccf4a'/></svg>"
  return `data:image/svg+xml,${svg}`
}

function Live() {
  const [text, setText] = createSignal<ComposerValue>([])
  const [model, setModel] = createSignal("sonnet")
  const [mode, setMode] = createSignal("ask")
  const [effort, setEffort] = createSignal<EffortLevel>("high")
  const [running, setRunning] = createSignal(false)
  const [attachments, setAttachments] = createSignal<ComposerAttachment[]>([{ id: "a1", name: "release-plan.md" }])
  const [log, setLog] = createSignal("")
  let timer: ReturnType<typeof setTimeout> | undefined
  onCleanup(() => clearTimeout(timer))
  return (
    <div class="cr-composer-demo" data-demo="live">
      <Composer
        value={text()}
        onValueChange={setText}
        commands={COMMANDS}
        mentions={MENTIONS}
        skills={SKILLS}
        models={MODELS}
        model={model()}
        onModelChange={setModel}
        modes={MODES}
        mode={mode()}
        onModeChange={setMode}
        effort={effort()}
        onEffortChange={setEffort}
        attachments={attachments()}
        onAttach={() => setAttachments((a) => [...a, { id: `a${a.length + 1}`, name: `notes-${a.length + 1}.md` }])}
        onRemoveAttachment={(id) => setAttachments((a) => a.filter((x) => x.id !== id))}
        running={running()}
        runningLabel="Running tests…"
        onStop={() => {
          clearTimeout(timer)
          setRunning(false)
        }}
        onSubmit={(s) => {
          setLog(`Sent: ${s.text}`)
          setText([])
          setRunning(true)
          timer = setTimeout(() => setRunning(false), 3000)
        }}
      />
      <output class="cr-composer-demo__log" data-part="composer-log">
        {log() || "Nothing sent yet."}
      </output>
    </div>
  )
}

function Attachments() {
  const start: ComposerAttachment[] = [
    { id: "shot", name: "signup-page.png", kind: "image", preview: screenshot() },
    { id: "notes", name: "release-plan.md" },
  ]
  const [attachments, setAttachments] = createSignal<ComposerAttachment[]>(start)
  return (
    <Composer
      placeholder="Ask about the screenshot"
      attachments={attachments()}
      onRemoveAttachment={(id) => setAttachments((list) => list.filter((a) => a.id !== id))}
      onAttach={() => setAttachments(start)}
      onAttachFiles={(files) =>
        setAttachments((list) => [
          ...list,
          ...files.map((f, i) => {
            const image = f.type.startsWith("image/")
            return {
              id: `${f.name}-${Date.now()}-${i}`,
              name: f.name,
              kind: image ? ("image" as const) : ("file" as const),
              preview: image ? URL.createObjectURL(f) : undefined,
            }
          }),
        ])
      }
      commands={COMMANDS}
      mentions={MENTIONS}
      skills={SKILLS}
    />
  )
}

function Working() {
  const [working, setWorking] = createSignal(true)
  const [log, setLog] = createSignal("")
  return (
    <div class="cr-composer-demo">
      <Composer
        working={working()}
        placeholder="Steer the run…"
        onStop={() => {
          setWorking(false)
          setLog("Stopped")
        }}
        onSubmit={(s) => setLog(`Steered: ${s.text}`)}
        commands={COMMANDS}
      />
      <output class="cr-composer-demo__log">{log() || "Nothing typed: the round button stops the run."}</output>
    </div>
  )
}

const blocked: DictationState = { state: "blocked", onOpenSettings: () => {} }

page({
  id: "composer",
  title: "Composer",
  about:
    "The AI input: / commands, @ mentions and $ skills as chips in the text, attachments, model, mode and effort, dictation and send or stop.",
  demos: [
    {
      title: "Live",
      note: "Try “/re”, “look at @use”, “then $re”. Enter sends, Shift+Enter adds a line. Sending starts a pretend run.",
      render: () => <Live />,
    },
    { title: "Empty", render: () => <Composer commands={COMMANDS} mentions={MENTIONS} skills={SKILLS} /> },
    {
      title: "Chips in the text",
      note: "Each chip is one unit: one backspace removes it, the caret never enters it.",
      render: () => (
        <div data-demo="chips">
          <Composer
            defaultValue={[
              { type: "chip", trigger: "/", id: "review", label: "review" },
              { type: "text", text: " the changes in " },
              { type: "chip", trigger: "@", id: "f1", label: "useTasks.ts", kind: "file", icon: "file" },
              { type: "text", text: " with " },
              { type: "chip", trigger: "@", id: "p1", label: "Sarah Chen", kind: "person" },
              { type: "text", text: ", then " },
              { type: "chip", trigger: "$", id: "s1", label: "release-notes" },
              { type: "text", text: " " },
            ]}
            commands={COMMANDS}
            mentions={MENTIONS}
            skills={SKILLS}
          />
        </div>
      ),
    },
    { title: "Attachments", note: "Paste or drop a file to add it.", render: () => <Attachments /> },
    {
      title: "Disabled, with a notice",
      render: () => (
        <Composer
          disabled
          notice={<span>Rate limited until 14:00</span>}
          defaultValue={[{ type: "text", text: "Draft kept while blocked" }]}
        />
      ),
    },
    {
      title: "Microphone blocked",
      render: () => <Composer dictation={blocked} models={MODELS} effort="medium" onEffortChange={() => {}} />,
    },
    { title: "Running", render: () => <Composer running runningLabel="Running tests…" onStop={() => {}} /> },
    { title: "Working, takes a steer", render: () => <Working /> },
    {
      title: "Tools in the bottom row",
      note: "The app's own controls at the row's start and end: where a widget zone goes.",
      render: () => {
        const [scope, setScope] = createSignal("repo")
        return (
          <Composer
            tools={
              <ComposerChoice
                label="Scope"
                value={scope()}
                onChange={setScope}
                options={[
                  { id: "repo", label: "Whole repo" },
                  { id: "dir", label: "This folder" },
                ]}
              />
            }
            toolsEnd={<span class="cr-composer-demo__log">2.1k tokens</span>}
          />
        )
      },
    },
  ],
})
