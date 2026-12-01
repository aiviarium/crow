// crow.effort-menu@1: the composer's effort picker, a four-step meter and the level's name that opens a menu of the
// levels. crow.composer-choice@1 is the same for any other choice of the composer's bottom row (model, mode).

import { Icon } from "@aiviarium/sparrow-client/ui"
import type { JSX } from "@solidjs/web"
import { For } from "solid-js"
import { ChoiceMenu } from "../lib/choice-menu"
import { part } from "../part"
import { ensureCrowStyles } from "../styles"

export type EffortLevel = "low" | "medium" | "high" | "max"

export const EFFORTS: ReadonlyArray<{ id: EffortLevel; label: string; description: string }> = [
  { id: "low", label: "Low", description: "Quick answers, least thinking" },
  { id: "medium", label: "Medium", description: "Balanced for everyday work" },
  { id: "high", label: "High", description: "Thinks longer on hard problems" },
  { id: "max", label: "Max", description: "Most thorough, slowest and costliest" },
]

/** The meter: four bars, the first `level + 1` of them filled. */
export function EffortBars(props: { level: number }): JSX.Element {
  return (
    <span class="cr-effort__bars" aria-hidden="true">
      <For each={[0, 1, 2, 3]}>{(i) => <i class={{ "cr-effort__bar--on": i <= props.level }} />}</For>
    </span>
  )
}

export interface EffortMenuProps {
  /** The chosen level. Default medium. */
  value?: EffortLevel
  onChange?: (effort: EffortLevel) => void
}

export const EffortMenu = part<EffortMenuProps>("crow.effort-menu@1", (props) => {
  ensureCrowStyles()
  const index = () =>
    Math.max(
      0,
      EFFORTS.findIndex((e) => e.id === (props.value ?? "medium")),
    )
  return (
    <ChoiceMenu
      label="Effort"
      value={EFFORTS[index()]?.id}
      options={EFFORTS.map((e, i) => ({
        id: e.id,
        label: e.label,
        description: e.description,
        leading: <EffortBars level={i} />,
      }))}
      onChange={(id) => props.onChange?.(id as EffortLevel)}
      trigger={(t) => (
        <button
          {...t}
          type="button"
          class="sp-btn sp-btn--ghost sp-btn--sm cr-effort"
          data-part="effort-menu"
          aria-label={`Effort: ${EFFORTS[index()]?.label}`}
        >
          <EffortBars level={index()} />
          {EFFORTS[index()]?.label}
        </button>
      )}
    />
  )
})

export interface ComposerOption {
  id: string
  label: string
  description?: string
}

export interface ComposerChoiceProps {
  /** What is chosen, as the menu's and the button's accessible name: "Model". */
  label: string
  options: ComposerOption[]
  /** The chosen id. Default the first option. */
  value?: string
  onChange?: (id: string) => void
}

export const ComposerChoice = part<ComposerChoiceProps>("crow.composer-choice@1", (props) => {
  ensureCrowStyles()
  const current = () => props.options.find((o) => o.id === props.value) ?? props.options[0]
  return (
    <ChoiceMenu
      label={props.label}
      value={current()?.id}
      options={props.options}
      onChange={(id) => props.onChange?.(id)}
      trigger={(t) => (
        <button
          {...t}
          type="button"
          class="sp-btn sp-btn--ghost sp-btn--sm cr-choice-btn"
          data-part="composer-choice"
          aria-label={`${props.label}: ${current()?.label ?? ""}`}
        >
          {current()?.label}
          <Icon name="chevron-down" size="sm" />
        </button>
      )}
    />
  )
})
