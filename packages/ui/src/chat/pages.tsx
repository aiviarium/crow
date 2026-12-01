// The chat area's playground pages.

import { Avatar, Button, CodeBlock } from "@aiviarium/sparrow-client/ui"
import { createSignal, onCleanup } from "solid-js"
import { page } from "../playground/demo"
import { ChatMedia, MediaViewer } from "./ChatMedia"
import { ApprovalCard, type ApprovalDecision, ChatMessage, Token, ToolSteps } from "./ChatMessage"
import { ComposerChoice, type EffortLevel, EffortMenu } from "./EffortMenu"
import { ContextWidget, RateWidget } from "./LiveWidgets"
import { samplePicture, sampleScreenshot, sampleTone } from "./samples"

page({
  id: "pickers",
  title: "Composer pickers",
  about: "The choices of the composer's bottom row: effort, model and mode. Each opens a menu, a sheet on a phone.",
  demos: [
    {
      title: "Effort",
      render: () => {
        const [effort, setEffort] = createSignal<EffortLevel>("high")
        return <EffortMenu value={effort()} onChange={setEffort} />
      },
    },
    {
      title: "Model and mode",
      render: () => {
        const [model, setModel] = createSignal("opus")
        const [mode, setMode] = createSignal("ask")
        return (
          <div class="cr-pg__row">
            <ComposerChoice
              label="Model"
              value={model()}
              onChange={setModel}
              options={[
                { id: "opus", label: "Opus", description: "Most capable" },
                { id: "sonnet", label: "Sonnet", description: "Fast and capable" },
                { id: "haiku", label: "Haiku", description: "Fastest" },
              ]}
            />
            <ComposerChoice
              label="Mode"
              value={mode()}
              onChange={setMode}
              options={[
                { id: "ask", label: "Ask first" },
                { id: "edit", label: "Accept edits" },
                { id: "plan", label: "Plan" },
              ]}
            />
          </div>
        )
      },
    },
  ],
})

page({
  id: "chat",
  title: "Chat messages",
  about: "A conversation: the person writes in a bubble, the assistant on the page, with its tool steps, an approval and tokens.",
  demos: [
    {
      title: "Conversation",
      render: () => {
        const [decision, setDecision] = createSignal<ApprovalDecision>("pending")
        return (
          <div class="cr-chat-pg">
            <ChatMessage from="user">
              <Token kind="skill">$research-brief</Token> on onboarding drop-off, using{" "}
              <Token kind="ref" icon="file-text">
                Research notes
              </Token>
            </ChatMessage>
            <ChatMessage from="assistant" thought="Thought for 9s">
              <ToolSteps
                steps={[
                  { icon: "file-text", verb: "Read", arg: "src/hooks/useTasks.ts" },
                  { icon: "pencil", verb: "Edited", arg: "useTasks.ts, sortByDate.ts", meta: "+22 −44" },
                  {
                    icon: "terminal",
                    verb: "Ran",
                    arg: "npm test -- useTasks",
                    output: "✓ keeps original order within groups\n✓ moves completed tasks last\n\nTests  2 passed (2)",
                    defaultOpen: true,
                  },
                  { icon: "terminal", verb: "Running", arg: "npm run build", status: "running" },
                ]}
              />
              <span>
                Three patterns explain most of the drop-off. I drafted a brief with a proposed flow, and a change to the hook that
                keeps each group in its original order.
              </span>
              <CodeBlock
                language="ts"
                title="sortByDate.ts"
                code={"export const sortByDate = (xs: Task[]) =>\n  [...xs].sort((a, b) => b.at - a.at)"}
              />
              <ApprovalCard
                summary="Edit 2 files and delete 1"
                items={["src/hooks/useTasks.ts", "src/hooks/sortByDate.ts", "src/hooks/legacy.ts (delete)"]}
                decision={decision()}
                onAllow={() => setDecision("allowed")}
                onDeny={() => setDecision("denied")}
                extra={{ label: "Allow for this session", onClick: () => setDecision("allowed") }}
              />
            </ChatMessage>
          </div>
        )
      },
    },
    {
      title: "A named agent",
      render: () => (
        <div class="cr-chat-pg">
          <ChatMessage from="user">
            <Token kind="cmd">/review</Token> the branch, and ask{" "}
            <Token kind="person" name="Ada Lovelace">
              Ada
            </Token>{" "}
            if the API change is fine.
          </ChatMessage>
          <ChatMessage from="assistant" avatar={<Avatar name="Reviewer" kind="thing" size="sm" hue="orchid" />}>
            <span>Two findings, both in the retry loop. The rest reads well.</span>
          </ChatMessage>
        </div>
      ),
    },
    {
      title: "Tool step states",
      note: "Done shows no dot; a running, failed or waiting step does. A step with output opens it under its row.",
      render: () => (
        <ToolSteps
          steps={[
            { icon: "search", verb: "Searched", arg: "useTasks" },
            {
              icon: "terminal",
              verb: "Failed",
              arg: "npm test",
              status: "error",
              output: "FAIL useTasks.test.ts\n  ✕ moves completed tasks last",
            },
            { icon: "terminal", verb: "Running", arg: "npm run lint", status: "running" },
            { icon: "terminal", verb: "Queued", arg: "npm run build", status: "pending" },
            {
              icon: "file-text",
              verb: "Read",
              arg: "packages/ui/src/chat/a-very-long-path/that-goes-on/and-on/until-it-truncates/ChatMessage.tsx",
            },
          ]}
        />
      ),
    },
    {
      title: "Approvals",
      render: () => {
        const [decision, setDecision] = createSignal<ApprovalDecision>("pending")
        return (
          <div class="cr-chat-pg">
            <ApprovalCard
              summary="Create or overwrite src/callback.js"
              items={["src/auth/callback.js"]}
              decision={decision()}
              onAllow={() => setDecision("allowed")}
              onDeny={() => setDecision("denied")}
            />
            <ApprovalCard summary="Delete 3 sessions" decision="allowed" />
            <ApprovalCard summary="Force reboot build-01" decision="denied" />
            <div>
              <Button size="sm" variant="ghost" onClick={() => setDecision("pending")}>
                Reset the first card
              </Button>
            </div>
          </div>
        )
      },
    },
    {
      title: "Tokens",
      render: () => (
        <div class="cr-chat-pg__row">
          <Token kind="cmd">/review</Token>
          <Token kind="ref" icon="file-text">
            design.md
          </Token>
          <Token kind="ref" icon="folder">
            src/chat
          </Token>
          <Token kind="skill">$research-brief</Token>
          <Token kind="person" name="Ada Lovelace">
            Ada
          </Token>
        </div>
      ),
    },
  ],
})

const CSV = "step,visitors,left\nlanding,1200,0\nplan,980,220\ndetails,610,370\ndone,402,208\n"
const csvUrl = `data:text/csv;charset=utf-8,${encodeURIComponent(CSV)}`
const layouts = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    kind: "image" as const,
    src: samplePicture(800, 600, (i * 60 + 20) % 360),
    alt: `Layout ${i + 1}`,
    width: 800,
    height: 600,
  }))

page({
  id: "media",
  title: "Chat media",
  about:
    "Images, audio, video and files in a message. A click on an image opens the viewer: arrow keys or a swipe step, Escape closes.",
  demos: [
    {
      title: "In a reply",
      render: () => {
        const voice = sampleTone(4)
        onCleanup(() => URL.revokeObjectURL(voice))
        return (
          <div class="cr-chat-pg">
            <ChatMessage from="user">Check the sign-up page in the browser and send me what you see.</ChatMessage>
            <ChatMessage from="assistant">
              <span>The page loads, but the plan picker sits under the fold on a laptop screen.</span>
              <ChatMedia
                items={[
                  {
                    kind: "image",
                    src: sampleScreenshot(),
                    alt: "The sign-up page, with the plan picker below the fold",
                    width: 1280,
                    height: 800,
                  },
                ]}
              />
              <span>Here are the six layouts I tried, and a voice note from the review.</span>
              <ChatMedia
                items={[
                  ...layouts(6),
                  { kind: "audio", src: voice, name: "Review notes", duration: 4 },
                  { kind: "file", name: "signup-steps.csv", type: "text/csv", size: CSV.length, src: csvUrl },
                  { kind: "file", name: "review-notes.pdf", type: "application/pdf", size: 184_320, src: csvUrl },
                ]}
              />
              <span>Rendering the chart of drop-off by step.</span>
              <ChatMedia items={[{ kind: "image", pending: true, alt: "Drop-off by step", width: 1200, height: 500 }]} />
            </ChatMessage>
          </div>
        )
      },
    },
    {
      title: "Image layouts",
      note: "One large, two side by side, three in a row, and a grid of four with +N for the rest.",
      render: () => (
        <div class="cr-chat-pg">
          <ChatMedia items={layouts(2)} />
          <ChatMedia items={layouts(3)} />
          <ChatMedia items={layouts(4)} />
          <ChatMedia items={layouts(7)} />
        </div>
      ),
    },
    {
      title: "Failed, pending and files",
      render: () => (
        <div class="cr-chat-pg">
          <ChatMedia
            items={[
              { kind: "image", src: "data:image/png;base64,broken", alt: "The dashboard", width: 800, height: 600 },
              { kind: "image", pending: true, alt: "The chart", width: 800, height: 600 },
            ]}
          />
          <ChatMedia
            items={[
              { kind: "file", name: "build-logs.tar.gz", type: "application/gzip", size: 8_912_345, src: csvUrl },
              { kind: "file", name: "report.pdf", type: "application/pdf", size: 2_621_440 },
              { kind: "file", name: "upload.bin", pending: true },
              { kind: "audio", name: "Arriving voice note", pending: true, duration: 12 },
            ]}
            onOpen={() => {}}
          />
        </div>
      ),
    },
    {
      title: "Viewer",
      note: "The viewer alone, as a shell opens it. A sheet on a phone, where a sideways swipe steps.",
      render: () => {
        const [open, setOpen] = createSignal(false)
        const [index, setIndex] = createSignal(0)
        return (
          <>
            <Button onClick={() => setOpen(true)}>Open the viewer</Button>
            <MediaViewer
              open={open()}
              items={layouts(3)}
              index={index()}
              onIndexChange={setIndex}
              onClose={() => setOpen(false)}
            />
          </>
        )
      },
    },
  ],
})

const PARTS = [
  { label: "System", value: 9_000 },
  { label: "Tools", value: 21_000 },
  { label: "Files", value: 38_000 },
  { label: "Chat", value: 56_000 },
]
const RATE = [31, 35, 40, 38, 44, 52, 49, 47, 55, 58, 51, 46, 50, 54, 57, 53, 48, 52, 56, 59, 55, 50, 52, 54]

page({
  id: "live-widgets",
  title: "Live widgets",
  about: "An agent's session at a glance, beside a chat: its context window and how fast it writes, at each size.",
  demos: [
    {
      title: "Context",
      render: () => (
        <div class="cr-chat-pg__grid">
          <ContextWidget size="row" used={124_000} total={200_000} parts={PARTS} />
          <ContextWidget size="sm" used={124_000} total={200_000} parts={PARTS} />
          <ContextWidget used={124_000} total={200_000} parts={PARTS} />
          <ContextWidget size="lg" used={124_000} total={200_000} parts={PARTS} />
        </div>
      ),
    },
    {
      title: "Filling up",
      note: "Without parts it is one bar; the hue warns as the window fills.",
      render: () => (
        <div class="cr-chat-pg__grid">
          <ContextWidget used={50_000} total={200_000} />
          <ContextWidget used={172_000} total={200_000} hue="warn" />
          <ContextWidget size="sm" used={194_000} total={200_000} hue="danger" parts={PARTS.slice(0, 2)} />
        </div>
      ),
    },
    {
      title: "Rate",
      render: () => (
        <div class="cr-chat-pg__grid">
          <RateWidget size="row" title="Output" value="52" unit="tok/s" values={RATE} />
          <RateWidget
            title="Output"
            value="52"
            unit="tok/s"
            values={RATE}
            stats={[{ label: "p50", value: "48" }]}
            axis={["-5m", "now"]}
          />
          <RateWidget
            size="lg"
            title="Output"
            value="52"
            unit="tok/s"
            values={RATE}
            axis={["-5m", "now"]}
            stats={[
              { label: "p50", value: "48" },
              { label: "Peak", value: "59" },
              { label: "Total", value: "38k tok" },
            ]}
          />
        </div>
      ),
    },
  ],
})
