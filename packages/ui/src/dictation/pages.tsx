// The dictation playground page: crow.playground.dictation@1.

import { createSignal, For, onCleanup } from "solid-js"
import { Composer } from "../composer/Composer"
import { page } from "../playground/demo"
import { Dictation, type DictationState, demoTranscriber, TranscriberProvider } from "./Dictation"

/** A level that moves like speech, for the recording states. */
function speech() {
  const [level, setLevel] = createSignal(0.3)
  const timer = setInterval(() => setLevel(0.15 + 0.85 * Math.abs(Math.sin(Date.now() / 140) * Math.cos(Date.now() / 370))), 80)
  onCleanup(() => clearInterval(timer))
  return level
}

const STATES: Array<{ label: string; dictation: DictationState }> = [
  { label: "Idle", dictation: { state: "idle" } },
  {
    label: "Recording, with live text",
    dictation: { state: "recording", elapsed: 4, partial: "Summarise the open bugs and group them by" },
  },
  { label: "Transcribing", dictation: { state: "transcribing" } },
  { label: "Microphone blocked", dictation: { state: "blocked", onOpenSettings: () => {} } },
  { label: "Failed", dictation: { state: "idle", error: "no speech model is set up" } },
]

page({
  id: "dictation",
  title: "Dictation",
  about: "Speech to text from a transcriber the app supplies. Crow does no microphone or network work itself.",
  demos: [
    {
      title: "With a transcriber",
      note: "Click the mic, or hold Ctrl Shift Space in the field. A pretend transcriber hears a fixed sentence.",
      render: () => (
        <TranscriberProvider transcriber={demoTranscriber()}>
          <div data-demo="transcriber">
            <Composer placeholder="Dictate into the composer…" />
          </div>
        </TranscriberProvider>
      ),
    },
    {
      title: "States in the composer",
      render: () => {
        const level = speech()
        return (
          <div class="cr-composer-demo">
            <For each={STATES}>
              {(s) => (
                <div class="cr-composer-demo" data-state={s.dictation.state}>
                  <span class="cr-composer-demo__log">{s.label}</span>
                  <Composer dictation={s.dictation.state === "recording" ? { ...s.dictation, level: level() } : s.dictation} />
                </div>
              )}
            </For>
          </div>
        )
      },
    },
    {
      title: "The strip alone",
      note: "crow.dictation@1 draws each state; an input places its pieces where it likes.",
      render: () => {
        const level = speech()
        return (
          <div class="cr-composer-demo">
            <Dictation
              dictation={{ state: "recording", elapsed: 72, level: level(), partial: "Turn the meeting notes into tasks" }}
            />
            <Dictation dictation={{ state: "transcribing" }} />
            <Dictation dictation={{ state: "blocked", onOpenSettings: () => {} }} />
            <Dictation dictation={{ state: "idle", error: "the network went away" }} />
          </div>
        )
      },
    },
  ],
})
