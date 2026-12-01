// The chat area's playground pages.

import { createSignal } from "solid-js"
import { page } from "../playground/demo"
import { ComposerChoice, type EffortLevel, EffortMenu } from "./EffortMenu"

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
