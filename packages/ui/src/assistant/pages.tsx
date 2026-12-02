// The writing assistant's playground page: the plugin on a real ProseMirror editor with a made-up streaming answer,
// and the panel's states drawn on their own. ProseMirror is loaded when the page draws (it stays out of Crow's
// bundle), so the page needs prosemirror-model, -state and -view in the import map.

import { Button, Callout, Kbd } from "@crow/kit"
import type { EditorView } from "prosemirror-view"
import { useEffect, useRef, useState } from "react"
import { page } from "../playground/demo"
import { makeAssistantPlugin, openAssistant } from "./assist-plugin"
import { fakeHandler } from "./fake"
import { WritingAssistantPanel } from "./WritingAssistant"

const SAMPLE = [
  "Teh writing assistant works on a selection: it can recieve a sentence and give back a better one.",
  "Select some text and press the shortcut, or put the cursor at the end of a paragraph and ask it to continue. It is really very useful for alot of small edits.",
]

/** ProseMirror, loaded on first use from the page's import map. */
const loadProsemirror = () => Promise.all([import("prosemirror-model"), import("prosemirror-state"), import("prosemirror-view")])

function EditorDemo() {
  const [problem, setProblem] = useState("")
  const hostRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<EditorView | undefined>(undefined)

  useEffect(() => {
    let gone = false
    loadProsemirror().then(
      ([model, state, pmView]) => {
        if (gone || !hostRef.current) return
        const schema = new model.Schema({
          nodes: {
            doc: { content: "paragraph+" },
            paragraph: { content: "text*", parseDOM: [{ tag: "p" }], toDOM: () => ["p", 0] },
            text: {},
          },
        })
        const doc = schema.node(
          "doc",
          null,
          SAMPLE.map((t) => schema.node("paragraph", null, [schema.text(t)])),
        )
        const plugin = makeAssistantPlugin(
          {
            Plugin: state.Plugin,
            PluginKey: state.PluginKey,
            TextSelection: state.TextSelection,
            Decoration: pmView.Decoration,
            DecorationSet: pmView.DecorationSet,
          },
          { handler: fakeHandler() },
        )
        viewRef.current = new pmView.EditorView(hostRef.current, {
          state: state.EditorState.create({ doc, plugins: [plugin] }),
          attributes: { "aria-label": "Text", role: "textbox", "aria-multiline": "true", spellcheck: "false" },
        })
      },
      (e) => setProblem(e instanceof Error ? e.message : String(e)),
    )
    return () => {
      gone = true
      viewRef.current?.destroy()
      viewRef.current = undefined
    }
  }, [])

  return (
    <div className="cr-assist-demo" data-demo="assistant-editor">
      {problem ? (
        <Callout tone="warn" title="ProseMirror isn't loaded on this page">
          {problem}
        </Callout>
      ) : (
        <>
          <div className="cr-assist-demo__bar">
            <Button
              size="sm"
              icon="sparkles"
              onClick={() => {
                if (viewRef.current) openAssistant(viewRef.current)
              }}
            >
              Assist
            </Button>
            <Kbd keys="mod+j" />
          </div>
          <div ref={hostRef} className="cr-assist-demo__editor" />
        </>
      )}
    </div>
  )
}

const noop = () => {}

page({
  id: "writing-assistant",
  title: "Writing assistant",
  about:
    "The editor's assistant: select text or put the cursor somewhere, open it, pick an action or say what to do, then accept or discard the answer. A sheet on a phone.",
  demos: [
    {
      title: "On an editor",
      note: "A made-up answer streams in; ask for anything with “fail” in it to see an error.",
      render: () => <EditorDemo />,
    },
    {
      title: "Asking",
      render: () => <WritingAssistantPanel status="idle" text="" hasSelection onAsk={noop} />,
    },
    {
      title: "Writing",
      render: () => (
        <WritingAssistantPanel
          status="streaming"
          text="The writing assistant works on a selection: it can receive a sentence and"
          asked={{ action: "improve", instruction: "", label: "Improve writing" }}
          hasSelection
        />
      ),
    },
    {
      title: "Suggested",
      render: () => (
        <WritingAssistantPanel
          status="done"
          text="The writing assistant works on a selection: it can receive a sentence and give back a better one."
          asked={{ action: "improve", instruction: "", label: "Improve writing" }}
          hasSelection
        />
      ),
    },
    {
      title: "Failed",
      render: () => (
        <WritingAssistantPanel
          status="error"
          text=""
          error="The model didn't answer. Try again in a moment."
          asked={{ action: "custom", instruction: "", label: "Make it formal" }}
          hasSelection
        />
      ),
    },
  ],
})
