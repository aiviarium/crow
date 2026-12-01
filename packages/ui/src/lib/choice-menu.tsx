// A menu of options, one of them chosen, behind a trigger of the caller's: the composer's model, mode and effort
// pickers are drawn with it. The menu is ui-sdk's, drawn with the kit's sp-menu classes, so it is a bottom sheet on a
// phone like every kit menu.

import { Icon, sheetOr } from "@aiviarium/sparrow-client/ui"
import type { JSX } from "@solidjs/web"
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@ui-sdk/solid/menu"
import { For, Show } from "solid-js"

export interface ChoiceOption {
  id: string
  label: string
  description?: string
  /** Drawn before the label, such as the effort meter. */
  leading?: JSX.Element
}

export function ChoiceMenu(props: {
  /** The menu's accessible name: "Effort". */
  label: string
  options: ChoiceOption[]
  value: string | undefined
  onChange?: (id: string) => void
  /** Draws the trigger from ui-sdk's trigger props, which it must spread on its button. */
  trigger: (t: Record<string, unknown>) => JSX.Element
}): JSX.Element {
  return (
    <Menu presentation={sheetOr("popover")}>
      <MenuTrigger render={props.trigger} />
      <MenuContent class="sp-ui sp-menu cr-choice" sideOffset={4} side="top" align="start" aria-label={props.label}>
        <MenuRadioGroup value={props.value ?? ""} onValueChange={(id: string) => props.onChange?.(id)}>
          <For each={props.options}>
            {(o) => (
              <MenuRadioItem value={o.id} label={o.label} class="sp-menu__item cr-choice__item">
                <Show when={o.leading}>{o.leading}</Show>
                <span class="cr-choice__text">
                  <span>{o.label}</span>
                  <Show when={o.description}>
                    <span class="cr-choice__desc">{o.description}</span>
                  </Show>
                </span>
                <span class="cr-choice__check" aria-hidden="true">
                  <Show when={o.id === props.value}>
                    <Icon name="check" size="sm" />
                  </Show>
                </span>
              </MenuRadioItem>
            )}
          </For>
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  )
}
